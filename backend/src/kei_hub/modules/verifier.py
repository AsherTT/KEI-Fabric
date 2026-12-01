"""Queue, run and read a diagnosis for a frozen regression."""

from typing import Annotated, Literal, NotRequired, TypedDict
from uuid import UUID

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
    Column("created_at", DateTime(timezone=True), server_default=func.now(), nullable=False),
    Column("snapshot", JSONB, nullable=False),
    Column("report", JSONB),
    ForeignKeyConstraint(
        ("project_id", "experiment_id", "version_id", "case_id", "attempt"),
        tuple(output_attempts.primary_key.columns),
    ),
    CheckConstraint("max_rechecks BETWEEN 0 AND 1", name="ck_evaluation_diagnoses_rechecks"),
)
Index(
    "ix_evaluation_diagnoses_pending",
    diagnoses.c.created_at,
    diagnoses.c.id,
    postgresql_where=diagnoses.c.report.is_(None),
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
    state: Literal["queued", "completed"]
    created_at: AwareDatetime
    report: DiagnosisReport | None


class DiagnosisSnapshot(Record):
    manifest_sha256: Digest
    comparison: CaseComparison
    case: EvaluationCase
    criterion: Criterion
    evidence: EvidenceReadback


class DiagnosisNotApplicable(ValueError):
    """The selected attempt is not the experiment's current candidate regression."""


class DiagnosisState(TypedDict):
    snapshot: DiagnosisSnapshot
    comparison_path: str
    evidence_path: str
    max_rechecks: int
    report: NotRequired[DiagnosisReport]


def _inspect_evidence(state: DiagnosisState) -> dict:
    snapshot = state["snapshot"]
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
        )
    }


def _verification_route(state: DiagnosisState) -> Literal["replay_rule", "done"]:
    return "replay_rule" if state["max_rechecks"] else "done"


def _replay_rule(state: DiagnosisState) -> dict:
    snapshot = state["snapshot"]
    original = snapshot.comparison.candidate
    judgment = judge_case(snapshot.case, snapshot.criterion.method, original.attempt)
    verification = RuleVerification(
        status="confirmed" if judgment == original else "different",
        calls_used=1,
        observed_status=judgment.status,
    )
    return {"report": state["report"].model_copy(update={"verification": verification})}


graph = StateGraph(DiagnosisState)
graph.add_node("inspect_evidence", _inspect_evidence)
graph.add_node("replay_rule", _replay_rule)
graph.add_edge(START, "inspect_evidence")
graph.add_conditional_edges(
    "inspect_evidence", _verification_route, {"replay_rule": "replay_rule", "done": END}
)
graph.add_edge("replay_rule", END)
verifier = graph.compile()


def _view(row: RowMapping) -> Diagnosis:
    report = row["report"]
    return Diagnosis(
        **{field: row[field] for field in DiagnosisRequest.model_fields},
        project_id=row["project_id"],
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
    comparison = compare_experiment(connection, subject, project_id, body.experiment_id)
    pair = next(item for item in comparison.cases if item.case_id == body.case_id)
    candidate = pair.candidate.attempt
    if (
        body.version_id != comparison.manifest.candidate.id
        or pair.change != "regressed"
        or candidate is None
        or candidate.attempt != body.attempt
    ):
        raise DiagnosisNotApplicable
    suite = comparison.manifest.suite
    case = next(case for case in suite.cases if case.id == body.case_id)
    snapshot = DiagnosisSnapshot(
        manifest_sha256=comparison.manifest_sha256,
        comparison=pair,
        case=case,
        criterion=next(rule for rule in suite.rule.criteria if rule.id == case.criterion_id),
        evidence=evidence,
    )
    statement = (
        insert(diagnoses)
        .values(
            project_id=project_id, snapshot=snapshot.model_dump(mode="json"), **body.model_dump()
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


def execute_diagnosis_once(engine: Engine) -> UUID | None:
    with engine.begin() as connection:
        row = (
            connection.execute(
                select(diagnoses)
                .where(diagnoses.c.report.is_(None))
                .order_by(diagnoses.c.created_at, diagnoses.c.id)
                .limit(1)
                .with_for_update(skip_locked=True)
            )
            .mappings()
            .one_or_none()
        )
        if row is None:
            return None
        experiment_path = f"/api/v1/projects/{row['project_id']}/experiments/{row['experiment_id']}"
        evidence_path = (
            f"{experiment_path}/outputs/{row['version_id']}/{row['case_id']}/{row['attempt']}"
            "/evidence"
        )
        with tracing_context(enabled=False):
            result = verifier.invoke(
                {
                    "snapshot": DiagnosisSnapshot.model_validate(row["snapshot"]),
                    "comparison_path": f"{experiment_path}/comparison",
                    "evidence_path": evidence_path,
                    "max_rechecks": row["max_rechecks"],
                }
            )
        connection.execute(
            diagnoses.update()
            .where(diagnoses.c.project_id == row["project_id"], diagnoses.c.id == row["id"])
            .values(report=result["report"].model_dump(mode="json"))
        )
        return row["id"]
