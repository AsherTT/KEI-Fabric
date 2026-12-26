"""Project feedback intake, human triage and approval history."""

from datetime import UTC, datetime
from typing import Annotated, Literal
from uuid import UUID, uuid4

from pydantic import AwareDatetime, Field, field_validator
from sqlalchemy import (
    Column,
    DateTime,
    ForeignKey,
    ForeignKeyConstraint,
    Index,
    Integer,
    String,
    Table,
    UniqueConstraint,
    Uuid,
    func,
    select,
)
from sqlalchemy.dialects.postgresql import JSONB, insert

from kei_hub.modules.case_candidate_evidence import (
    FeedbackEvidence,
    FeedbackSource,
    authorize_feedback,
    feedback_event_key,
    feedback_source_key,
    resolve_feedback_evidence,
)
from kei_hub.modules.case_candidate_promotions import (
    FeedbackDestination,
    FeedbackLink,
    FeedbackTarget,
    promote_feedback,
)
from kei_hub.modules.experiments import (
    CaseText,
    EvaluationNotFound,
    ManifestIntegrityError,
    SnapshotRetryRequired,
    can_access_project,
    get_suite,
    snapshot_digest,
)
from kei_hub.modules.issues import QualityActionConflict
from kei_hub.modules.projects import Digest, EnrollmentConflict, Key, Record, memberships, metadata
from kei_hub.modules.scenario_library import MAX_SCENARIO_REVISION, Revision

case_candidates = Table(
    "evaluation_case_candidates",
    metadata,
    Column("project_id", ForeignKey("projects.id"), primary_key=True),
    Column("id", Uuid, primary_key=True),
    Column("event_key", String(64), nullable=False),
    Column("run_id", String(96)),
    Column("assignee", String(64), nullable=False),
    Column("created_at", DateTime(timezone=True), server_default=func.clock_timestamp(), nullable=False),
    Column("state", String(16), nullable=False),
    Column("revision", Integer, nullable=False),
    Column("triage_history", JSONB, nullable=False),
    Column("approvals", JSONB, nullable=False),
    Column("dispositions", JSONB, nullable=False),
    UniqueConstraint("project_id", "event_key", name="uq_case_candidates_event"),
    ForeignKeyConstraint(("project_id", "run_id"), ("evaluation_assessment_runs.project_id", "evaluation_assessment_runs.run_id")),
)
case_candidate_sources = Table(
    "evaluation_case_candidate_sources",
    metadata,
    Column("project_id", String(64), primary_key=True),
    Column("source_key", String(64), primary_key=True),
    Column("candidate_id", Uuid, nullable=False),
    Column("revision", Integer, nullable=False),
    Column("request_sha256", String(64), nullable=False),
    Column("snapshot", JSONB, nullable=False),
    Column("sha256", String(64), nullable=False),
    ForeignKeyConstraint(("project_id", "candidate_id"), ("evaluation_case_candidates.project_id", "evaluation_case_candidates.id")),
    Index("ix_case_candidate_sources_candidate", "project_id", "candidate_id", "revision"),
)

Attribution = Literal["assistant_error", "case_error", "capture_error", "environment_change"]
FeedbackState = Literal["pending", "triaged", "held", "promoted", "rejected"]


class FeedbackAuthorization(Record):
    subject: Key
    scope: Annotated[list[Literal["triage"] | FeedbackDestination], Field(min_length=1, max_length=4)]

    @field_validator("scope")
    @classmethod
    def normalize_scope(cls, values):
        if len(set(values)) != len(values):
            raise ValueError("反馈授权范围不能重复")
        return sorted(values)


class FeedbackSubmission(Record):
    source: FeedbackSource
    authorization: FeedbackAuthorization
    assignee: Key | None = None


class FeedbackSourceEntry(Record):
    source_key: Digest
    reference: FeedbackSource
    authorization: FeedbackAuthorization
    evidence: FeedbackEvidence
    submitted_by: Key
    submitted_at: AwareDatetime


class FeedbackTriageRequest(Record):
    expected_revision: Revision
    attribution: Attribution
    reason: CaseText
    targets: Annotated[list[FeedbackDestination], Field(max_length=3)] = Field(default_factory=list)

    @field_validator("targets")
    @classmethod
    def normalize_targets(cls, values):
        if len(set(values)) != len(values):
            raise ValueError("拟晋级去向不能重复")
        return sorted(values)


class FeedbackAction(Record):
    operator: Key
    recorded_at: AwareDatetime
    revision: Revision
    reason: CaseText


class FeedbackTriage(FeedbackAction):
    attribution: Attribution
    targets: list[FeedbackDestination]


class FeedbackApprovalRequest(Record):
    expected_revision: Revision
    reason: CaseText
    target: FeedbackTarget


class FeedbackApproval(FeedbackAction):
    request_sha256: Digest
    evidence_sha256: Digest
    result: FeedbackLink


class FeedbackDispositionRequest(Record):
    expected_revision: Revision
    choice: Literal["held", "rejected"]
    reason: CaseText


class FeedbackDisposition(FeedbackAction):
    choice: Literal["held", "rejected"]


class CaseCandidate(Record):
    id: UUID
    project_id: Key
    event_key: Digest
    run_id: str | None
    assignee: Key
    created_at: AwareDatetime
    state: FeedbackState
    revision: Revision
    evidence_sha256: Digest
    sources: list[FeedbackSourceEntry]
    triage_history: list[FeedbackTriage]
    approvals: list[FeedbackApproval]
    dispositions: list[FeedbackDisposition]

    @field_validator("created_at")
    @classmethod
    def utc_timestamp(cls, value):
        return value.astimezone(UTC)


class FeedbackPermissionError(ValueError):
    pass


class FeedbackRevisionConflict(QualityActionConflict):
    code = "FEEDBACK_REVISION_CONFLICT"


def _role(conn, project, subject):
    return conn.scalar(select(memberships.c.role).filter_by(project_id=project, subject=subject))


def _candidate_row(conn, project, identifier, *, lock=False):
    query = select(case_candidates).filter_by(project_id=project, id=identifier)
    if lock:
        query = query.with_for_update()
    row = conn.execute(query).mappings().one_or_none()
    if row is None:
        raise EvaluationNotFound
    return row


def _view(conn, subject, row, *, require_visible_plan=False):
    project = row["project_id"]
    query = select(case_candidate_sources).filter_by(project_id=project, candidate_id=row["id"])
    sources, digests = [], []
    for saved in conn.execute(query.order_by(case_candidate_sources.c.revision)).mappings():
        if snapshot_digest(saved["snapshot"]) != saved["sha256"]:
            raise ManifestIntegrityError
        entry = FeedbackSourceEntry.model_validate(saved["snapshot"])
        if (
            entry.source_key != saved["source_key"]
            or feedback_source_key(entry.reference) != entry.source_key
            or feedback_event_key(entry.reference, entry.evidence) != row["event_key"]
            or entry.evidence.run_id != row["run_id"]
        ):
            raise ManifestIntegrityError
        authorize_feedback(conn, subject, project, entry.reference, require_visible_plan=require_visible_plan)
        sources.append(entry)
        digests.append(saved["sha256"])
    if not sources:
        raise ManifestIntegrityError
    return CaseCandidate(**row, sources=sources, evidence_sha256=snapshot_digest({"sources": digests}))


def _require_reader(conn, subject, project):
    if not conn.scalar(select(can_access_project(subject, project))):
        raise EvaluationNotFound


def read_case_candidate(conn, subject, project, identifier):
    _require_reader(conn, subject, project)
    return _view(conn, subject, _candidate_row(conn, project, identifier), require_visible_plan=True)


def _visible_cases(conn, subject, query):
    cols = case_candidates.c
    visible = []
    for row in conn.execute(query.order_by(cols.created_at.desc(), cols.id)).mappings():
        try:
            visible.append(_view(conn, subject, row, require_visible_plan=True))
        except EvaluationNotFound:
            continue
    return visible


def list_case_candidates(conn, subject, project):
    _require_reader(conn, subject, project)
    return _visible_cases(conn, subject, select(case_candidates).filter_by(project_id=project))


def suite_case_candidates(conn, subject, project, suite_id, suite_version_id):
    get_suite(conn, subject, project, suite_id, suite_version_id)
    link = {"kind": "suite", "suite_id": suite_id, "suite_version_id": suite_version_id}
    query = select(case_candidates).filter_by(project_id=project).where(
        case_candidates.c.approvals.contains([{"result": link}]),
    )
    return _visible_cases(conn, subject, query)


def _collision_view(conn, subject, row):
    try:
        return _view(conn, subject, row)
    except EvaluationNotFound:
        raise EnrollmentConflict from None


def submit_case_feedback(conn, subject, project, body):
    source = body.source
    key = feedback_source_key(source)
    request_sha = snapshot_digest(body.model_dump(mode="json"))
    table = case_candidate_sources
    existing = conn.execute(select(table).filter_by(project_id=project, source_key=key)).mappings().one_or_none()
    if existing is not None:
        if existing["request_sha256"] != request_sha or body.authorization.subject != subject:
            raise EnrollmentConflict
        return _collision_view(conn, subject, _candidate_row(conn, project, existing["candidate_id"]))
    if body.authorization.subject != subject:
        raise FeedbackPermissionError("请使用当前提交人的反馈授权声明")

    evidence = resolve_feedback_evidence(conn, subject, project, source)
    event_key = feedback_event_key(source, evidence)
    assignee = body.assignee or subject
    if _role(conn, project, assignee) not in ("member", "admin"):
        raise EvaluationNotFound
    cols = case_candidates.c
    query = select(case_candidates).filter_by(project_id=project, event_key=event_key)
    identifier = conn.scalar(insert(case_candidates).values(
        project_id=project, id=uuid4(), event_key=event_key, run_id=evidence.run_id,
        assignee=assignee, state="pending", revision=1, triage_history=[], approvals=[], dispositions=[],
    ).on_conflict_do_nothing(index_elements=[cols.project_id, cols.event_key]).returning(cols.id))
    revision = 1
    if identifier is None:
        row = conn.execute(query.with_for_update()).mappings().one_or_none()
        if row is None:
            raise SnapshotRetryRequired
        candidate = _collision_view(conn, subject, row)
        if body.assignee is not None and body.assignee != candidate.assignee:
            raise EnrollmentConflict
        identifier = candidate.id
        revision = _next_revision(candidate, candidate.revision)
        conn.execute(case_candidates.update().filter_by(project_id=project, id=identifier).values(revision=revision))

    entry = FeedbackSourceEntry(
        source_key=key, reference=source, authorization=body.authorization, evidence=evidence,
        submitted_by=subject, submitted_at=datetime.now(UTC),
    ).model_dump(mode="json")
    inserted = conn.scalar(insert(table).values(
        project_id=project, source_key=key, candidate_id=identifier, revision=revision,
        request_sha256=request_sha, snapshot=entry, sha256=snapshot_digest(entry),
    ).on_conflict_do_nothing(index_elements=list(table.primary_key.columns)).returning(table.c.source_key))
    if inserted is None:
        # The source was absent when this transaction checked for an idempotent replay.
        raise SnapshotRetryRequired
    return _view(conn, subject, _candidate_row(conn, project, identifier))


def _manager_view(conn, subject, project, identifier):
    candidate = _view(conn, subject, _candidate_row(conn, project, identifier, lock=True))
    if subject != candidate.assignee and _role(conn, project, subject) != "admin":
        raise FeedbackPermissionError("请由候选案例负责人或项目管理员处理")
    return candidate


def _next_revision(candidate, expected):
    if candidate.revision != expected or candidate.revision == MAX_SCENARIO_REVISION:
        raise FeedbackRevisionConflict("请重新读取候选案例的最新修订号")
    return candidate.revision + 1


def _save_action(conn, subject, candidate, version, state, field, action):
    values = [record.model_dump(mode="json") for record in (*getattr(candidate, field), action)]
    project, identifier = candidate.project_id, candidate.id
    conn.execute(case_candidates.update().filter_by(project_id=project, id=identifier).values(
        state=state, revision=version, **{field: values},
    ))
    return _view(conn, subject, _candidate_row(conn, project, identifier))


def triage_case_candidate(conn, subject, project, identifier, body):
    candidate = _manager_view(conn, subject, project, identifier)
    if candidate.state in ("promoted", "rejected"):
        raise QualityActionConflict("已晋级或拒绝的候选案例保留原分诊")
    revision = _next_revision(candidate, body.expected_revision)
    record = FeedbackTriage(
        operator=subject, recorded_at=datetime.now(UTC), revision=revision,
        attribution=body.attribution, reason=body.reason, targets=body.targets,
    )
    return _save_action(conn, subject, candidate, revision, "triaged", "triage_history", record)


def approve_case_candidate(conn, subject, project, identifier, body):
    candidate = _manager_view(conn, subject, project, identifier)
    target = body.target
    request_sha = snapshot_digest(body.model_dump(mode="json", exclude={"expected_revision"}))
    previous = next((item for item in candidate.approvals if item.result.kind == target.kind), None)
    if previous is not None:
        if previous.operator == subject and previous.request_sha256 == request_sha:
            return candidate
        raise EnrollmentConflict
    if candidate.state not in ("triaged", "promoted") or target.kind not in candidate.triage_history[-1].targets:
        raise QualityActionConflict("请先在分诊中选定拟晋级去向")
    revision = _next_revision(candidate, body.expected_revision)
    if any(target.kind not in item.authorization.scope for item in candidate.sources):
        raise QualityActionConflict("当前全部反馈出处须授权本次晋级用途")
    result = promote_feedback(conn, subject, candidate, target)
    approval = FeedbackApproval(
        operator=subject, recorded_at=datetime.now(UTC), revision=revision, reason=body.reason,
        request_sha256=request_sha, evidence_sha256=candidate.evidence_sha256, result=result,
    )
    return _save_action(conn, subject, candidate, revision, "promoted", "approvals", approval)


def dispose_case_candidate(conn, subject, project, identifier, body):
    candidate = _manager_view(conn, subject, project, identifier)
    if candidate.state in ("rejected", "promoted"):
        raise QualityActionConflict("已晋级或拒绝的候选案例保留原记录")
    revision = _next_revision(candidate, body.expected_revision)
    disposition = FeedbackDisposition(
        operator=subject, recorded_at=datetime.now(UTC), revision=revision, choice=body.choice, reason=body.reason,
    )
    return _save_action(conn, subject, candidate, revision, body.choice, "dispositions", disposition)
