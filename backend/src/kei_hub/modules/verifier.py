"""Queue, run and read a diagnosis for a frozen regression."""

from base64 import b64decode, b64encode
from contextlib import contextmanager
from datetime import timedelta
from typing import Annotated, Literal, NotRequired, TypedDict
from uuid import UUID, uuid4

from langgraph.checkpoint.base import (
    WRITES_IDX_MAP,
    BaseCheckpointSaver,
    CheckpointTuple,
    get_checkpoint_id,
    get_serializable_checkpoint_metadata,
    writes_sort_key,
)
from langgraph.checkpoint.serde.jsonplus import JsonPlusSerializer
from langgraph.graph import END, START, StateGraph
from langsmith import tracing_context
from pydantic import AwareDatetime, Field
from sqlalchemy import (
    CheckConstraint,
    Column,
    DateTime,
    ForeignKeyConstraint,
    Index,
    Integer,
    String,
    Table,
    Uuid,
    func,
    or_,
    select,
)
from sqlalchemy.dialects.postgresql import JSONB, insert
from sqlalchemy.engine import Connection, Engine, RowMapping

from kei_hub.modules.attempt_evidence import (
    AttemptReference,
    AvailableEvidence,
    EvidenceReadback,
    ExecutionStep,
    get_evidence,
)
from kei_hub.modules.experiment_comparison import (
    AttemptNumber,
    CaseComparison,
    Judgment,
    compare_experiment,
    judge_case,
    output_attempts,
)
from kei_hub.modules.experiments import (
    Criterion,
    EvaluationCase,
    EvaluationNotFound,
    SourceLocation,
)
from kei_hub.modules.projects import (
    Digest,
    EnrollmentConflict,
    Key,
    Record,
    metadata,
    permitted_projects,
    projects,
)

diagnoses = Table(
    "evaluation_diagnoses",
    metadata,
    Column("project_id", String(64), primary_key=True),
    Column("id", Uuid, primary_key=True),
    Column("experiment_id", Uuid, nullable=False),
    Column("version_id", String(64), nullable=False),
    Column("case_id", String(64), nullable=False),
    Column("attempt", Integer, nullable=False),
    Column("max_rechecks", Integer, nullable=False),
    Column("submitted_by", String(64), nullable=True),
    Column("created_at", DateTime(timezone=True), server_default=func.now(), nullable=False),
    Column("snapshot", JSONB, nullable=False),
    Column("report", JSONB),
    Column("claimed_by", String(64)),
    Column("claimed_at", DateTime(timezone=True)),
    Column("lease_expires_at", DateTime(timezone=True)),
    Column("attempt_count", Integer, nullable=False, server_default="0"),
    ForeignKeyConstraint(
        ("project_id", "experiment_id", "version_id", "case_id", "attempt"),
        tuple(output_attempts.primary_key.columns),
    ),
    CheckConstraint("max_rechecks BETWEEN 0 AND 1", name="ck_evaluation_diagnoses_rechecks"),
)
Index(
    "ix_evaluation_diagnoses_pending",
    diagnoses.c.lease_expires_at,
    diagnoses.c.created_at,
    diagnoses.c.id,
    postgresql_where=diagnoses.c.report.is_(None),
)

diagnosis_checkpoints = Table(
    "diagnosis_checkpoints",
    metadata,
    Column("thread_id", String(128), primary_key=True),
    Column("checkpoint_ns", String, primary_key=True),
    Column("checkpoint_id", String, primary_key=True),
    Column("parent_checkpoint_id", String),
    Column("checkpoint", JSONB),
    Column("metadata", JSONB),
    Column("pending_writes", JSONB, nullable=False, server_default="{}"),
    Column("created_at", DateTime(timezone=True), nullable=False, server_default=func.now()),
)


class DiagnosisSubmission(Record):
    id: UUID | None = None
    experiment_id: UUID
    version_id: Key
    case_id: Key
    attempt: Annotated[AttemptNumber, Field(strict=True)]
    max_rechecks: Annotated[int, Field(strict=True, ge=0, le=1)] = 0


class DiagnosisRequest(DiagnosisSubmission):
    id: UUID = Field()


class RuleVerification(Record):
    status: Literal["budget_exhausted", "confirmed", "different"]
    calls_used: Literal[0, 1]
    observed_status: Judgment | None = None


class DiagnosisReport(Record):
    verifier: Literal["kei-verifier-v1"] = "kei-verifier-v1"
    manifest_sha256: Digest
    comparison: CaseComparison
    comparison_path: str
    source: SourceLocation | None
    evidence_status: Literal["available", "missing", "damaged"]
    evidence_path: str
    evidence_sha256: Digest | None
    trace_id: Key | None
    finding: Literal["failed_step_observed", "insufficient_evidence"]
    failed_steps: list[ExecutionStep]
    next_check: str
    verification: RuleVerification


class Diagnosis(DiagnosisRequest):
    project_id: Key
    submitted_by: str | None = None
    state: Literal["queued", "completed"]
    created_at: AwareDatetime
    report: DiagnosisReport | None


class DiagnosisSnapshot(Record):
    manifest_sha256: Digest
    comparison_candidate_id: Key | None = None
    comparison: CaseComparison
    case: EvaluationCase
    criterion: Criterion
    evidence: EvidenceReadback


class DiagnosisNotApplicable(ValueError):
    """The selected attempt is not the experiment's current candidate regression."""


class DiagnosisState(TypedDict):
    snapshot: dict
    comparison_path: str
    evidence_path: str
    max_rechecks: int
    report: NotRequired[dict]


def _inspect_evidence(state: DiagnosisState) -> dict:
    snapshot = DiagnosisSnapshot.model_validate(state["snapshot"])
    evidence = snapshot.evidence
    sha256 = trace_id = None
    failed_steps = []
    if isinstance(evidence, AvailableEvidence):
        sha256 = evidence.sha256
        trace_id = evidence.evidence.trace_id
        failed_steps = [step for step in evidence.evidence.steps if step.status == "failed"]
    return {
        "report": DiagnosisReport(
            manifest_sha256=snapshot.manifest_sha256,
            comparison=snapshot.comparison,
            comparison_path=state["comparison_path"],
            source=snapshot.case.source,
            evidence_status=evidence.status,
            evidence_path=state["evidence_path"],
            evidence_sha256=sha256,
            trace_id=trace_id,
            finding="failed_step_observed" if failed_steps else "insufficient_evidence",
            failed_steps=failed_steps,
            next_check=(
                "核对失败步骤的输出和作答输入，验证它是否影响了原答案。"
                if failed_steps
                else "补采同一尝试的失败步骤和回执，再判断故障位置。"
            ),
            verification=RuleVerification(status="budget_exhausted", calls_used=0),
        ).model_dump(mode="json")
    }


def _verification_route(state: DiagnosisState) -> Literal["replay_rule", "done"]:
    return "replay_rule" if state["max_rechecks"] else "done"


def _replay_rule(state: DiagnosisState) -> dict:
    snapshot = DiagnosisSnapshot.model_validate(state["snapshot"])
    original = snapshot.comparison.candidate
    judgment = judge_case(snapshot.case, snapshot.criterion.method, original.attempt)
    verification = RuleVerification(
        status="confirmed" if judgment == original else "different",
        calls_used=1,
        observed_status=judgment.status,
    )
    return {"report": {**state["report"], "verification": verification.model_dump(mode="json")}}


graph = StateGraph(DiagnosisState)
graph.add_node("inspect_evidence", _inspect_evidence)
graph.add_node("replay_rule", _replay_rule)
graph.add_edge(START, "inspect_evidence")
graph.add_conditional_edges(
    "inspect_evidence", _verification_route, {"replay_rule": "replay_rule", "done": END}
)
graph.add_edge("replay_rule", END)


def _view(row: RowMapping) -> Diagnosis:
    report = row["report"]
    return Diagnosis(
        **{field: row[field] for field in DiagnosisRequest.model_fields},
        project_id=row["project_id"],
        submitted_by=row["submitted_by"],
        created_at=row["created_at"],
        state="queued" if report is None else "completed",
        report=report,
    )


def _visible_diagnosis(connection: Connection, subject: str, project_id: str, diagnosis_id: UUID):
    access = permitted_projects(subject).where(projects.c.id == project_id).exists()
    return (
        connection.execute(
            select(diagnoses).where(
                diagnoses.c.project_id == project_id, diagnoses.c.id == diagnosis_id, access
            )
        )
        .mappings()
        .one_or_none()
    )


def _submitted(row: RowMapping, body: DiagnosisRequest) -> Diagnosis:
    if any(row[field] != value for field, value in body.model_dump().items()):
        raise EnrollmentConflict
    return _view(row)


def submit_diagnosis(
    connection: Connection, subject: str, project_id: str, body: DiagnosisRequest
) -> Diagnosis:
    existing = _visible_diagnosis(connection, subject, project_id, body.id)
    if existing is not None:
        return _submitted(existing, body)

    target = AttemptReference(
        project_id, body.experiment_id, body.version_id, body.case_id, body.attempt
    )
    evidence = get_evidence(connection, subject, target)
    try:
        comparison = compare_experiment(
            connection, subject, project_id, body.experiment_id, body.version_id
        )
    except EvaluationNotFound:
        # get_evidence already established an existing attempt (possibly the baseline).
        raise DiagnosisNotApplicable from None
    pair = next(item for item in comparison.cases if item.case_id == body.case_id)
    candidate = pair.candidate.attempt
    if pair.change != "regressed" or candidate is None or candidate.attempt != body.attempt:
        raise DiagnosisNotApplicable
    suite = comparison.manifest.suite
    case = next(case for case in suite.cases if case.id == body.case_id)
    snapshot = DiagnosisSnapshot(
        manifest_sha256=comparison.manifest_sha256,
        comparison_candidate_id=(
            body.version_id if body.version_id != comparison.manifest.candidate.id else None
        ),
        comparison=pair,
        case=case,
        criterion=next(rule for rule in suite.rule.criteria if rule.id == case.criterion_id),
        evidence=evidence,
    )
    statement = (
        insert(diagnoses)
        .values(
            project_id=project_id,
            submitted_by=subject,
            snapshot=snapshot.model_dump(mode="json"),
            **body.model_dump(),
        )
        .on_conflict_do_nothing()
        .returning(diagnoses)
    )
    row = connection.execute(statement).mappings().one_or_none()
    if row is not None:
        return _view(row)
    row = _visible_diagnosis(connection, subject, project_id, body.id)
    if row is None:
        raise EvaluationNotFound
    return _submitted(row, body)


def get_diagnosis(
    connection: Connection, subject: str, project_id: str, diagnosis_id: UUID
) -> Diagnosis:
    row = _visible_diagnosis(connection, subject, project_id, diagnosis_id)
    if row is None:
        raise EvaluationNotFound
    return _view(row)


def find_case_diagnosis(
    connection: Connection, project_id: str, experiment_id: UUID, version_id: str, case_id: str
) -> Diagnosis | None:
    """Find the latest diagnosis after the caller has authorized the frozen case."""
    row = (
        connection.execute(
            select(diagnoses)
            .filter_by(
                project_id=project_id,
                experiment_id=experiment_id,
                version_id=version_id,
                case_id=case_id,
            )
            .order_by(diagnoses.c.created_at.desc(), diagnoses.c.id.desc())
            .limit(1)
        )
        .mappings()
        .one_or_none()
    )
    return _view(row) if row is not None else None


DIAGNOSIS_LEASE = timedelta(seconds=30)


def claim_diagnosis(engine: Engine, worker_id: str) -> RowMapping | None:
    with engine.begin() as connection:
        c = diagnoses.c
        row = (
            connection.execute(
                select(c.project_id, c.id)
                .where(
                    c.report.is_(None),
                    or_(c.lease_expires_at.is_(None), c.lease_expires_at <= func.now()),
                )
                .order_by(c.created_at, c.id, c.project_id)
                .limit(1)
                .with_for_update(skip_locked=True)
            )
            .mappings()
            .one_or_none()
        )
        if row is None:
            return None
        return (
            connection.execute(
                diagnoses.update()
                .filter_by(**row)
                .values(
                    claimed_by=worker_id,
                    claimed_at=func.now(),
                    lease_expires_at=func.now() + DIAGNOSIS_LEASE,
                    attempt_count=c.attempt_count + 1,
                )
                .returning(diagnoses)
            )
            .mappings()
            .one()
        )


def _owns_claim(row: RowMapping):
    c = diagnoses.c
    return (
        c.project_id == row["project_id"],
        c.id == row["id"],
        c.claimed_by == row["claimed_by"],
        c.attempt_count == row["attempt_count"],
        c.report.is_(None),
        c.lease_expires_at > func.now(),
    )


def finish_diagnosis(engine: Engine, claim: RowMapping, report: DiagnosisReport) -> bool:
    with engine.begin() as conn:
        return (
            conn.scalar(
                diagnoses.update()
                .where(*_owns_claim(claim))
                .values(
                    report=report.model_dump(mode="json"),
                    claimed_by=None,
                    claimed_at=None,
                    lease_expires_at=None,
                )
                .returning(diagnoses.c.id)
            )
            is not None
        )


class DiagnosisLeaseLost(Exception):
    """Another attempt owns this diagnosis or its lease expired."""


class DiagnosisCheckpointer(BaseCheckpointSaver):
    """Synchronous LangGraph persistence scoped to one project's leased diagnosis."""

    def __init__(self, engine: Engine, claim: RowMapping):
        super().__init__(serde=JsonPlusSerializer(allowed_msgpack_modules=None))
        self.engine = engine
        self.claim = claim
        self.thread_id = f"{claim['project_id']}:{claim['id']}"

    @contextmanager
    def _write(self):
        with self.engine.begin() as conn:
            # Fence checkpoint writers as well as final reports. The next claimant
            # can resume this thread without a late write from a previous attempt.
            if (
                conn.scalar(
                    select(diagnoses.c.id)
                    .where(*_owns_claim(self.claim))
                    .with_for_update(read=True)
                )
                is None
            ):
                raise DiagnosisLeaseLost
            yield conn

    def _pack(self, value):
        kind, payload = self.serde.dumps_typed(value)
        return [kind, b64encode(payload).decode("ascii")]

    def _unpack(self, packed):
        return self.serde.loads_typed((packed[0], b64decode(packed[1])))

    def _key(self, config, checkpoint_id):
        return {
            "thread_id": self.thread_id,
            "checkpoint_ns": config["configurable"].get("checkpoint_ns", ""),
            "checkpoint_id": checkpoint_id,
        }

    def list(self, config, *, filter=None, before=None, limit=None):
        c = diagnosis_checkpoints.c
        query = select(diagnosis_checkpoints).where(
            c.thread_id == self.thread_id, c.checkpoint.is_not(None)
        )
        if config is not None:
            scope = config["configurable"]
            if scope["thread_id"] != self.thread_id:
                return
            if "checkpoint_ns" in scope:
                query = query.where(c.checkpoint_ns == scope["checkpoint_ns"])
            if checkpoint_id := get_checkpoint_id(config):
                query = query.where(c.checkpoint_id == checkpoint_id)
        if before is not None and (cutoff := get_checkpoint_id(before)):
            query = query.where(c.checkpoint_id < cutoff)
        if filter:
            query = query.where(c.metadata.contains(filter))
        with self.engine.connect() as conn:
            rows = (
                conn.execute(query.order_by(c.checkpoint_id.desc()).limit(limit)).mappings().all()
            )
        for row in rows:
            key = {name: row[name] for name in ("thread_id", "checkpoint_ns", "checkpoint_id")}
            parent = row["parent_checkpoint_id"]
            writes = sorted(row["pending_writes"].values(), key=lambda w: writes_sort_key(*w[:3]))
            yield CheckpointTuple(
                config={"configurable": key},
                checkpoint=self._unpack(row["checkpoint"]),
                metadata=row["metadata"],
                parent_config={"configurable": {**key, "checkpoint_id": parent}}
                if parent
                else None,
                pending_writes=[
                    (task, channel, self._unpack(value)) for _, task, _, channel, value in writes
                ],
            )

    def get_tuple(self, config):
        return next(self.list(config, limit=1), None)

    def put(self, config, checkpoint, metadata, new_versions):
        key = self._key(config, checkpoint["id"])
        values = {
            "parent_checkpoint_id": get_checkpoint_id(config),
            "checkpoint": self._pack(checkpoint),
            "metadata": get_serializable_checkpoint_metadata(config, metadata),
        }
        with self._write() as conn:
            conn.execute(
                insert(diagnosis_checkpoints)
                .values(**key, **values)
                .on_conflict_do_update(
                    index_elements=list(key),
                    set_=values,
                )
            )
        return {"configurable": key}

    def put_writes(self, config, writes, task_id, task_path=""):
        if not writes:
            return
        key = self._key(config, get_checkpoint_id(config))
        with self._write() as conn:
            # A task's pending writes may arrive before the corresponding checkpoint.
            conn.execute(insert(diagnosis_checkpoints).values(**key).on_conflict_do_nothing())
            pending = conn.scalar(
                select(diagnosis_checkpoints.c.pending_writes).filter_by(**key).with_for_update()
            )
            for index, (channel, value) in enumerate(writes):
                index = WRITES_IDX_MAP.get(channel, index)
                slot = f"{task_id}:{index}"
                if index < 0 or slot not in pending:
                    pending[slot] = [task_path, task_id, index, channel, self._pack(value)]
            conn.execute(
                diagnosis_checkpoints.update().filter_by(**key).values(pending_writes=pending)
            )


def execute_diagnosis_once(engine: Engine) -> UUID | None:
    row = claim_diagnosis(engine, str(uuid4()))
    if row is None:
        return None
    saver = DiagnosisCheckpointer(engine, row)
    config = {"configurable": {"thread_id": saver.thread_id, "checkpoint_ns": ""}}
    experiment_path = f"/api/v1/projects/{row['project_id']}/experiments/{row['experiment_id']}"
    comparison_path = f"{experiment_path}/comparison"
    if candidate := row["snapshot"].get("comparison_candidate_id"):
        comparison_path += f"?candidate_version_id={candidate}"
    initial_state = {
        "snapshot": row["snapshot"],
        "max_rechecks": row["max_rechecks"],
        "comparison_path": comparison_path,
        "evidence_path": f"{experiment_path}/outputs/{row['version_id']}/{row['case_id']}/{row['attempt']}/evidence",
    }
    try:
        with tracing_context(enabled=False):
            result = graph.compile(checkpointer=saver).invoke(
                None if saver.get_tuple(config) else initial_state,
                config,
                durability="sync",
            )
    except DiagnosisLeaseLost:
        return None
    return (
        row["id"]
        if finish_diagnosis(engine, row, DiagnosisReport.model_validate(result["report"]))
        else None
    )
