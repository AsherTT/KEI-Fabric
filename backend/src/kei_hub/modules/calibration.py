"""Blind expert review, sealed sample cohorts, and replay of published standards."""

from collections import defaultdict
from collections.abc import Callable
from datetime import UTC, datetime
from typing import Annotated, Literal
from uuid import UUID

from pydantic import AwareDatetime, Field, StringConstraints, field_validator
from sqlalchemy import (
    Column,
    ForeignKeyConstraint,
    String,
    Table,
    Uuid,
    func,
    or_,
    select,
)
from sqlalchemy.dialects.postgresql import JSONB, insert
from sqlalchemy.engine import Connection

from kei_hub.modules.assessment_inputs import EvidenceId, RecordedAnswer, SummaryText
from kei_hub.modules.assessment_runs import (
    AssessmentRunBinding,
    AssessmentRunImport,
    Coverage,
    Status,
    assessment_runs,
    load_run_basis,
)
from kei_hub.modules.auth import users
from kei_hub.modules.calibration_scoring import (
    Agreement,
    CalibrationConflict,
    CalibrationCounts,
    CalibrationPrediction,
    CalibrationStandard,
    ResultReviewTarget,
    ReviewTarget,
    check_scope,
    classify,
    count_agreement,
    replay_prediction,
    standard_reference,
)
from kei_hub.modules.experiments import (
    CaseText,
    EvaluationNotFound,
    ManifestIntegrityError,
    ResultMethod,
    SnapshotRetryRequired,
    can_access_project,
    snapshot_digest,
)
from kei_hub.modules.framework_observations import FrameworkAttempt
from kei_hub.modules.holdout_access import calibrations, holdout_evidence, require_visible_evidence
from kei_hub.modules.projects import (
    Digest,
    EnrollmentConflict,
    Key,
    Record,
    Ref,
    memberships,
    metadata,
    projects,
)
from kei_hub.modules.scenario_library import Revision, get_version
from kei_hub.modules.scenario_reports import (
    ImportScenarioReport,
    create_scenario_report,
    get_scenario_report,
)
from kei_hub.modules.scenario_scoring import ScoreStatus, match_published_case

samples = Table(
    "evaluation_calibration_samples",
    metadata,
    Column("project_id", String(64), primary_key=True),
    Column("calibration_id", Uuid, primary_key=True),
    Column("id", Uuid, primary_key=True),
    Column("purpose", String(16), nullable=False),
    Column("source_group", String(64), nullable=False),
    Column("source_key", String(64), nullable=False),
    Column("trace_key", String(64), nullable=False),
    Column("run_id", String(96), nullable=False),
    Column("target_key", String(72), nullable=False),
    Column("report_id", Uuid, nullable=False),
    Column("snapshot", JSONB, nullable=False),
    Column("sha256", String(64), nullable=False),
    Column("adjudication", JSONB),
    ForeignKeyConstraint(
        ("project_id", "calibration_id"), ("evaluation_calibrations.project_id", "evaluation_calibrations.id")
    ),
    ForeignKeyConstraint(
        ("project_id", "report_id"), ("evaluation_scenario_reports.project_id", "evaluation_scenario_reports.id")
    ),
)
votes = Table(
    "evaluation_calibration_votes",
    metadata,
    Column("project_id", String(64), primary_key=True),
    Column("calibration_id", Uuid, primary_key=True),
    Column("sample_id", Uuid, primary_key=True),
    Column("subject", String(64), primary_key=True),
    Column("vote", JSONB, nullable=False),
    ForeignKeyConstraint(
        ("project_id", "calibration_id", "sample_id"),
        ("evaluation_calibration_samples.project_id", "evaluation_calibration_samples.calibration_id",
         "evaluation_calibration_samples.id"),
    ),
)

Purpose = Literal["development", "calibration", "holdout"]
EvidenceBasis = Annotated[SummaryText, StringConstraints(strip_whitespace=True, min_length=1)]
MAX_SAMPLES = 100


class CalibrationRequest(Record):
    scenario_id: UUID
    baseline_version: Revision
    holdout_curator: Key
    reviewers: Annotated[list[Key], Field(min_length=2, max_length=10)]

    @field_validator("reviewers")
    @classmethod
    def distinct_reviewers(cls, reviewers):
        if len(set(reviewers)) != len(reviewers):
            raise ValueError("评审账号须互不相同")
        return sorted(reviewers)


class CalibrationHeader(Record):
    id: UUID
    project_id: Key
    created_by: Key
    created_at: AwareDatetime
    setup: CalibrationRequest
    baseline: CalibrationStandard


class CalibrationSource(Record):
    group: Key
    reference: Ref
    version: EvidenceId
    item: EvidenceId
    origin: Literal["synthetic", "project_record"]


class CalibrationSampleRequest(Record):
    purpose: Purpose
    source: CalibrationSource
    report_id: UUID
    target: ReviewTarget


class HoldoutReportIntake(Record):
    agent_id: Key
    version_id: Key
    case_id: Key
    record: AssessmentRunImport


class HoldoutSampleIntake(Record):
    purpose: Literal["holdout"]
    source: CalibrationSource
    target: ReviewTarget
    report: HoldoutReportIntake


CalibrationIntake = CalibrationSampleRequest | HoldoutSampleIntake


class CalibrationSample(Record):
    id: UUID
    registration: CalibrationSampleRequest
    registered_by: Key
    registered_at: AwareDatetime
    binding: AssessmentRunBinding
    run_id: EvidenceId
    run_sha256: Digest
    run_path: str
    original_report_path: str
    original_report_sha256: Digest
    before: CalibrationPrediction


class ExpertVoteRequest(Record):
    verdict: ScoreStatus
    basis: EvidenceBasis
    source: Literal["synthetic", "expert"]


class ExpertVote(Record):
    subject: Key
    submitted_at: AwareDatetime
    ballot: ExpertVoteRequest


class AdjudicationRequest(Record):
    verdict: ScoreStatus
    basis: EvidenceBasis


class ExpertAdjudication(Record):
    subject: Key
    submitted_at: AwareDatetime
    decision: AdjudicationRequest


class ExpertResolution(Record):
    verdict: ScoreStatus
    method: Literal["unanimous", "adjudication"]


class SampleReview(Record):
    sample: CalibrationSample
    sample_sha256: Digest
    question: CaseText
    actual_answer: RecordedAnswer | None = None
    votes: list[ExpertVote]
    adjudication: ExpertAdjudication | None
    resolution: ExpertResolution | None
    holdout_origin: Literal["protected_intake", "legacy_public"] | None = Field(
        default=None, exclude_if=lambda value: value is None,
    )


class BlindReviewStep(Record):
    id: EvidenceId
    kind: Literal["node", "model", "tool", "retrieval", "rerank"]
    status: Status
    attempt_id: EvidenceId | None
    action: Key | None
    depends_on: list[EvidenceId]
    started_at: AwareDatetime | None
    ended_at: AwareDatetime | None


class BlindReviewEvidence(Record):
    target: ResultMethod | Literal["workflow"]
    question: CaseText
    actual_answer: RecordedAnswer | None
    coverage: Coverage
    run_status: Status
    attempts: list[FrameworkAttempt]
    steps: list[BlindReviewStep]
    missing_step_ids: list[EvidenceId]


class BlindReviewSample(Record):
    id: UUID
    purpose: Literal["calibration", "holdout"]
    evidence: BlindReviewEvidence
    voting_open: bool
    my_vote: ExpertVote | None


class SampleSnapshot(Record):
    sample: CalibrationSample
    blind: BlindReviewEvidence


class SampleComparison(Record):
    sample_id: UUID
    source: CalibrationSource
    run_id: EvidenceId
    run_sha256: Digest
    original_report_path: str
    original_report_sha256: Digest
    reference: ExpertResolution | None
    before: CalibrationPrediction
    after: CalibrationPrediction
    before_agreement: Agreement
    after_agreement: Agreement


class CalibrationComparison(Record):
    purpose: Literal["calibration", "holdout"]
    baseline: CalibrationStandard
    candidate: CalibrationStandard
    before: CalibrationCounts
    after: CalibrationCounts
    cases: list[SampleComparison]
    execution_performed: Literal[False] = False
    external_model_calls: Literal[0] = 0


class FreezeCalibrationRequest(Record):
    candidate_version: Revision
    basis: EvidenceBasis


class FrozenCalibration(Record):
    request: FreezeCalibrationRequest
    frozen_at: AwareDatetime
    calibration_sha256: Digest
    holdout_sha256: Digest
    comparison: CalibrationComparison


class HoldoutValidation(Record):
    validated_at: AwareDatetime
    holdout_sha256: Digest
    comparison: CalibrationComparison


class CalibrationDetail(Record):
    header: CalibrationHeader
    samples: list[SampleReview]
    preview: CalibrationComparison | None
    frozen: FrozenCalibration | None
    validation: HoldoutValidation | None


CalibrationAccessRole = Literal[
    "owner", "holdout_curator", "reviewer", "project_member", "project_readonly",
]
CalibrationPhase = Literal["calibrating", "frozen", "validated"]


class BlindReviewProgress(Record):
    visible_samples: int
    voted_samples: int
    open_samples: int


class CalibrationSummary(Record):
    id: UUID
    project_id: Key
    created_at: AwareDatetime
    access_role: CalibrationAccessRole
    phase: CalibrationPhase
    can_view_detail: bool
    can_blind_review: bool
    can_manage: bool
    restricted_reason: str | None = None
    created_by: Key | None = None
    holdout_curator: Key | None = None
    reviewer_count: int
    baseline: CalibrationStandard | None = None
    candidate: CalibrationStandard | None = None
    calibration_sample_count: int | None = None
    calibration_resolved_count: int | None = None
    calibration_disagreement_count: int | None = None
    holdout_sample_count: int | None = None
    holdout_resolved_count: int | None = None
    holdout_disagreement_count: int | None = None
    calibration_before: CalibrationCounts | None = None
    calibration_after: CalibrationCounts | None = None
    validation_before: CalibrationCounts | None = None
    validation_after: CalibrationCounts | None = None
    frozen_at: AwareDatetime | None = None
    validated_at: AwareDatetime | None = None
    blind_review: BlindReviewProgress | None = None


def _study(conn: Connection, project_id, calibration_id, *, lock=False, required=True):
    keys = calibrations.c
    query = select(calibrations).where(keys.project_id == project_id, keys.id == calibration_id)
    if lock:
        query = query.with_for_update()
    row = conn.execute(query).mappings().one_or_none()
    if row is None:
        if required:
            raise EvaluationNotFound
        return None, None
    header = CalibrationHeader.model_validate(row["header"])
    if (header.project_id, header.id) != (project_id, calibration_id):
        raise ManifestIntegrityError
    return row, header


def _owner(header, subject):
    if header.created_by != subject:
        raise EvaluationNotFound


def frozen_calibration_standard(conn, subject, project_id, calibration_id) -> CalibrationStandard:
    study, header = _study(conn, project_id, calibration_id)
    _owner(header, subject)
    if study["frozen"] is None or not conn.scalar(select(can_access_project(subject, project_id))):
        raise EvaluationNotFound
    return FrozenCalibration.model_validate(study["frozen"]).comparison.candidate


def _reviewer(conn, header, subject):
    # An ordinary project membership can open reports and would defeat this blind role.
    if subject not in header.setup.reviewers or conn.scalar(
        select(can_access_project(subject, header.project_id))
    ):
        raise EvaluationNotFound


def create_calibration(conn: Connection, subject, project_id, calibration_id, setup):
    row, header = _study(conn, project_id, calibration_id, required=False)
    if row is None:
        curator = setup.holdout_curator
        reviewers = set(setup.reviewers)
        actors = reviewers | {curator}
        if subject in actors or curator in reviewers:
            raise CalibrationConflict("维护人、留出登记人和评审须使用不同账号")
        active = set(conn.scalars(select(users.c.subject).where(
            users.c.subject.in_(actors), users.c.is_active,
        )))
        roles = dict(conn.execute(select(memberships.c.subject, memberships.c.role).where(
            memberships.c.project_id == project_id, memberships.c.subject.in_(actors),
        )).all())
        if active != actors or roles.get(curator) not in ("member", "admin") or reviewers.intersection(roles):
            raise CalibrationConflict("请使用具有项目写权限的留出登记人和无本项目普通成员权限的有效评审")
        baseline = get_version(conn, subject, project_id, setup.scenario_id, setup.baseline_version)
        header = CalibrationHeader(
            id=calibration_id, project_id=project_id, created_by=subject, created_at=datetime.now(UTC),
            setup=setup, baseline=standard_reference(baseline),
        )
        saved = conn.scalar(insert(calibrations).values(
            project_id=project_id, id=calibration_id, header=header.model_dump(mode="json"),
        ).on_conflict_do_nothing().returning(calibrations.c.id))
        if saved is not None:
            return header
        _, header = _study(conn, project_id, calibration_id)
    _owner(header, subject)
    if header.setup != setup:
        raise EnrollmentConflict
    return header


def _cohort_rows(conn, header, purposes):
    cols = samples.c
    return conn.execute(select(samples).where(
        cols.project_id == header.project_id, cols.calibration_id == header.id, cols.purpose.in_(purposes),
    ).order_by(cols.id)).mappings().all()


def _sample_row(conn, header, sample_id):
    cols = samples.c
    return conn.execute(select(samples).where(
        cols.project_id == header.project_id, cols.calibration_id == header.id, cols.id == sample_id,
    )).mappings().one_or_none()


def _snapshot(row) -> SampleSnapshot:
    data = row["snapshot"]
    if snapshot_digest(data) != row["sha256"]:
        raise ManifestIntegrityError
    value = SampleSnapshot.model_validate(data)
    item = value.sample
    request = item.registration
    if (item.id, item.run_id, request.purpose, request.report_id, request.source.group) != (
        row["id"], row["run_id"], row["purpose"], row["report_id"], row["source_group"]
    ):
        raise ManifestIntegrityError
    return value


def _baseline(conn, header, subject):
    ref = header.baseline
    baseline = get_version(conn, subject, header.project_id, ref.scenario_id, ref.version)
    if standard_reference(baseline) != ref:
        raise ManifestIntegrityError
    return baseline


def _bind_sample(conn, header, subject, sample_id, request):
    baseline = _baseline(conn, header, subject)
    report = get_scenario_report(conn, subject, header.project_id, request.report_id)
    score = report.snapshot.score
    if (score.scenario_id, score.scenario_version, score.scenario_sha256) != (
        header.baseline.scenario_id, header.baseline.version, header.baseline.sha256
    ):
        raise CalibrationConflict("原报告须对应本次校准的基准场景版本")
    run, plan, selected = load_run_basis(conn, subject, header.project_id, score.run_id)
    if (run.snapshot.binding, run.sha256) != (score.binding, score.run_sha256):
        raise ManifestIntegrityError
    case = match_published_case(baseline, plan, selected.case)
    target = request.target
    if isinstance(target, ResultReviewTarget):
        check = next((item for item in score.checks if item.criterion_id == target.criterion_id), None)
        if check is None:
            raise CalibrationConflict("原报告缺少指定的结果判据")
        target_type, target_key = check.method, f"result:{target.criterion_id}"
        before = CalibrationPrediction(
            verdict=check.status, reason=check.reason, scorer_version=score.scorer_version,
            basis="saved_report", check=check,
        )
    else:
        target_type = target_key = "workflow"
        before = replay_prediction(baseline, case, target, run)
    record = run.snapshot.evidence
    blind = BlindReviewEvidence(
        target=target_type, question=case.input_text, actual_answer=record.delivered_answer(),
        coverage=record.coverage, run_status=record.status, missing_step_ids=record.missing_step_ids,
        attempts=record.framework_capture.attempts if record.framework_capture else [],
        steps=[BlindReviewStep(
            id=step.id, kind=step.kind, status=step.status,
            attempt_id=step.trace.attempt_id if step.trace else None,
            action=step.trace.action if step.trace else None,
            depends_on=step.trace.depends_on if step.trace else [],
            started_at=step.started_at, ended_at=step.ended_at,
        ) for step in record.steps],
    )
    sample = CalibrationSample(
        id=sample_id, registration=request, registered_by=subject, registered_at=datetime.now(UTC),
        binding=score.binding, run_id=score.run_id, run_sha256=score.run_sha256, run_path=score.run_path,
        original_report_path=report.snapshot.report_path, original_report_sha256=report.sha256, before=before,
    )
    trace_key = snapshot_digest(record.model_dump(mode="json", exclude={"run_id", "collector"}))
    return SampleSnapshot(sample=sample, blind=blind), trace_key, target_key


def _reserve_source(conn, header, request, source_key, trace_key, run_id, target_key):
    # Updating the guard row also makes stale REPEATABLE READ callers retry intake.
    conn.execute(projects.update().where(
        projects.c.id == header.project_id,
    ).values(name=projects.c.name).returning(projects.c.id)).scalar_one()
    cols = samples.c
    rows = conn.execute(select(
        cols.source_group, cols.purpose, cols.calibration_id, cols.run_id, cols.trace_key, cols.target_key,
    ).where(cols.project_id == header.project_id, or_(
        cols.source_group == request.source.group,
        cols.source_key == source_key,
        cols.run_id == run_id,
        cols.trace_key == trace_key,
    )))
    for row in rows:
        if (
            (row.source_group, row.purpose) != (request.source.group, request.purpose)
            or (row.purpose == "holdout" and row.calibration_id != header.id)
        ):
            raise CalibrationConflict("此来源或同一轨迹已登记在不相容的样本用途或分组")
        if (
            row.calibration_id == header.id and row.target_key == target_key
            and (row.run_id == run_id or row.trace_key == trace_key)
        ):
            raise CalibrationConflict("本次校准已登记同一轨迹和判据")


def _holdout_scope(conn, header, run_id):
    cols = holdout_evidence.c
    return conn.execute(select(holdout_evidence).where(
        cols.project_id == header.project_id, cols.calibration_id == header.id, cols.run_id == run_id,
    )).mappings().one_or_none()


def _prepare_holdout(conn, header, subject, intake):
    saved = create_scenario_report(
        conn, subject, header.project_id, header.baseline.scenario_id, header.baseline.version,
        ImportScenarioReport(kind="import", **intake.report.model_dump()), require_new=True,
    )
    run_id = saved.snapshot.score.run_id
    cols = assessment_runs.c
    observation = intake.report.record.model_dump(mode="json", exclude={"run_id", "collector"})
    recorded = cols.snapshot["evidence"].delete_path(["run_id"]).delete_path(["collector"])
    already_saved = select(1).where(
        cols.project_id == header.project_id, cols.run_id != run_id, recorded == observation,
    ).exists()
    if conn.scalar(select(already_saved)):
        raise CalibrationConflict("此轨迹已登记，请使用未公开的独立留出材料")
    conn.execute(holdout_evidence.insert().values(
        project_id=header.project_id, run_id=run_id, calibration_id=header.id,
        private_assessment_id=saved.snapshot.score.binding.assessment_id,
        intake_sha256=snapshot_digest(intake.model_dump(mode="json")), legacy=False,
    ))
    return CalibrationSampleRequest(
        purpose="holdout", source=intake.source, target=intake.target, report_id=saved.snapshot.id,
    )


def add_sample(conn: Connection, subject, project_id, calibration_id, sample_id, request, *, require_unfrozen=False):
    study, header = _study(conn, project_id, calibration_id, lock=True)
    expected = header.setup.holdout_curator if request.purpose == "holdout" else header.created_by
    if subject != expected:
        raise EvaluationNotFound
    if require_unfrozen and study["frozen"] is not None:
        raise CalibrationConflict("标准已冻结，样本名单已锁定")
    existing = _sample_row(conn, header, sample_id)
    if existing is not None:
        sample = _snapshot(existing).sample
        if isinstance(request, HoldoutSampleIntake):
            scope = _holdout_scope(conn, header, sample.run_id)
            matches = scope and scope["intake_sha256"] == snapshot_digest(request.model_dump(mode="json"))
        else:
            matches = sample.registration == request
        if not matches or sample.registered_by != subject:
            raise EnrollmentConflict
        return sample
    if study["frozen"] is not None:
        raise CalibrationConflict("标准已冻结，样本名单已锁定")
    if conn.scalar(select(func.count()).select_from(samples).where(
        samples.c.project_id == project_id, samples.c.calibration_id == calibration_id,
    )) >= MAX_SAMPLES:
        raise CalibrationConflict("每次校准最多登记 100 个样本判据")
    if isinstance(request, HoldoutSampleIntake):
        request = _prepare_holdout(conn, header, subject, request)
    elif request.purpose == "holdout":
        raise CalibrationConflict("新留出须直接登记独立轨迹与报告")
    value, trace_key, target_key = _bind_sample(conn, header, subject, sample_id, request)
    source_key = snapshot_digest({"reference": request.source.reference, "item": request.source.item})
    _reserve_source(conn, header, request, source_key, trace_key, value.sample.run_id, target_key)
    snapshot = value.model_dump(mode="json")
    conn.execute(samples.insert().values(
        project_id=project_id, calibration_id=calibration_id, id=sample_id,
        purpose=request.purpose, source_group=request.source.group, source_key=source_key,
        trace_key=trace_key, run_id=value.sample.run_id, report_id=request.report_id, target_key=target_key,
        snapshot=snapshot, sha256=snapshot_digest(snapshot),
    ))
    return value.sample


def read_sample(conn, subject, project_id, calibration_id, sample_id):
    study, header = _study(conn, project_id, calibration_id)
    _owner(header, subject)
    if not conn.scalar(select(can_access_project(subject, project_id))):
        raise EvaluationNotFound
    row = _sample_row(conn, header, sample_id)
    if row is None or (row["purpose"] == "holdout" and study["frozen"] is None):
        raise EvaluationNotFound
    require_visible_evidence(conn, subject, project_id, run_id=row["run_id"])
    return _snapshot(row).sample


def _votes(conn, header, rows, subject=None):
    by_sample = defaultdict(list)
    if rows:
        cols = votes.c
        query = select(cols.sample_id, cols.vote).where(
            cols.project_id == header.project_id, cols.calibration_id == header.id,
            cols.sample_id.in_([row["id"] for row in rows]),
        )
        if subject is not None:
            query = query.where(cols.subject == subject)
        for row in conn.execute(query.order_by(cols.subject)):
            by_sample[row.sample_id].append(ExpertVote.model_validate(row.vote))
    return by_sample


def _open_for_voting(study, purpose):
    if purpose == "calibration":
        return study["frozen"] is None
    return study["frozen"] is not None and study["validation"] is None


def blind_samples(conn: Connection, subject, project_id, calibration_id):
    study, header = _study(conn, project_id, calibration_id)
    _reviewer(conn, header, subject)
    purposes = ("calibration", "holdout") if study["frozen"] is not None else ("calibration",)
    rows = _cohort_rows(conn, header, purposes)
    own = _votes(conn, header, rows, subject)
    return [BlindReviewSample(
        id=row["id"], purpose=row["purpose"], evidence=_snapshot(row).blind,
        voting_open=_open_for_voting(study, row["purpose"]),
        my_vote=next(iter(own[row["id"]]), None),
    ) for row in rows]


def cast_vote(
    conn: Connection, subject, project_id, calibration_id, sample_id, request,
    *, authorize_writer: Callable[[Connection], None],
):
    study, header = _study(conn, project_id, calibration_id)
    _reviewer(conn, header, subject)
    row = _sample_row(conn, header, sample_id)
    if row is None or row["purpose"] == "development" or (
        row["purpose"] == "holdout" and study["frozen"] is None
    ):
        raise EvaluationNotFound
    # Use the same lock order as calibration maintenance: project policy, then study.
    authorize_writer(conn)
    study, _ = _study(conn, project_id, calibration_id, lock=True)
    current = _votes(conn, header, [row], subject)[sample_id]
    if current:
        if current[0].ballot != request:
            raise EnrollmentConflict
        return current[0]
    if not _open_for_voting(study, row["purpose"]):
        raise CalibrationConflict("该批次评审已关闭")
    vote = ExpertVote(subject=subject, submitted_at=datetime.now(UTC), ballot=request)
    saved = conn.scalar(insert(votes).values(
        project_id=project_id, calibration_id=calibration_id, sample_id=sample_id, subject=subject,
        vote=vote.model_dump(mode="json"),
    ).on_conflict_do_nothing().returning(votes.c.subject))
    if saved is None:
        raise SnapshotRetryRequired
    return vote


def _reviews(conn, header, rows):
    by_sample = _votes(conn, header, rows)
    result = []
    for row in rows:
        original = by_sample[row["id"]]
        final = None
        adjudication = ExpertAdjudication.model_validate(row["adjudication"]) if row["adjudication"] else None
        if adjudication:
            final = ExpertResolution(verdict=adjudication.decision.verdict, method="adjudication")
        elif len(original) == len(header.setup.reviewers) and len({vote.ballot.verdict for vote in original}) == 1:
            final = ExpertResolution(verdict=original[0].ballot.verdict, method="unanimous")
        origin = None
        if row["purpose"] == "holdout":
            scope = _holdout_scope(conn, header, row["run_id"])
            if scope is None:
                raise ManifestIntegrityError
            origin = "legacy_public" if scope["legacy"] else "protected_intake"
        snapshot = _snapshot(row)
        result.append(SampleReview(
            sample=snapshot.sample, sample_sha256=row["sha256"],
            question=snapshot.blind.question, actual_answer=snapshot.blind.actual_answer,
            votes=original, adjudication=adjudication, resolution=final, holdout_origin=origin,
        ))
    return result


def adjudicate(conn: Connection, subject, project_id, calibration_id, sample_id, request):
    study, header = _study(conn, project_id, calibration_id, lock=True)
    _owner(header, subject)
    row = _sample_row(conn, header, sample_id)
    if row is None or row["purpose"] == "development" or (
        row["purpose"] == "holdout" and study["frozen"] is None
    ):
        raise EvaluationNotFound
    if row["adjudication"]:
        current = ExpertAdjudication.model_validate(row["adjudication"])
        if current.decision != request:
            raise EnrollmentConflict
        return current
    original = _votes(conn, header, [row])[sample_id]
    if not _open_for_voting(study, row["purpose"]) or len(original) != len(header.setup.reviewers):
        raise CalibrationConflict("须在评审阶段收到全部原票后仲裁")
    if len({vote.ballot.verdict for vote in original}) == 1:
        raise CalibrationConflict("原票一致，无需仲裁")
    decision = ExpertAdjudication(subject=subject, submitted_at=datetime.now(UTC), decision=request)
    conn.execute(samples.update().where(
        samples.c.project_id == project_id, samples.c.calibration_id == calibration_id, samples.c.id == sample_id,
    ).values(adjudication=decision.model_dump(mode="json")))
    return decision


def _compare(conn, subject, header, candidate, reviews, purpose):
    cases = {case.id: case for case in candidate.snapshot.cases}
    comparisons = []
    for review in reviews:
        sample = review.sample
        run, _, _ = load_run_basis(conn, subject, header.project_id, sample.run_id)
        if (run.snapshot.binding, run.sha256) != (sample.binding, sample.run_sha256):
            raise ManifestIntegrityError
        check = replay_prediction(candidate, cases[sample.binding.case_id], sample.registration.target, run)
        reference = review.resolution.verdict if review.resolution else None
        comparisons.append(SampleComparison(
            sample_id=sample.id, source=sample.registration.source,
            run_id=sample.run_id, run_sha256=sample.run_sha256,
            original_report_path=sample.original_report_path, original_report_sha256=sample.original_report_sha256,
            reference=review.resolution, before=sample.before, after=check,
            before_agreement=classify(reference, sample.before.verdict),
            after_agreement=classify(reference, check.verdict),
        ))
    return CalibrationComparison(
        purpose=purpose, baseline=header.baseline, candidate=standard_reference(candidate), cases=comparisons,
        before=count_agreement([item.before_agreement for item in comparisons]),
        after=count_agreement([item.after_agreement for item in comparisons]),
    )


def _candidate(conn, subject, header, version):
    baseline = _baseline(conn, header, subject)
    candidate = get_version(conn, subject, header.project_id, header.setup.scenario_id, version)
    check_scope(baseline, candidate)
    return candidate


def _roster_sha(rows):
    return snapshot_digest([(str(row["id"]), row["sha256"]) for row in rows])


def _update_study(conn, header, **values):
    conn.execute(calibrations.update().where(
        calibrations.c.project_id == header.project_id, calibrations.c.id == header.id,
    ).values(**values))


def _resolved_reviews(conn, header, rows):
    reviews = _reviews(conn, header, rows)
    if not reviews or any(item.resolution is None for item in reviews):
        raise CalibrationConflict("须有样本且每个样本均有一致原票或仲裁")
    return reviews


def _require_independent_holdout(conn, header, rows):
    for row in rows:
        scope = _holdout_scope(conn, header, row["run_id"])
        if scope is None:
            raise ManifestIntegrityError
        if scope["legacy"]:
            raise CalibrationConflict("旧版留出曾按普通项目权限保存，请用新校准和新留出材料进行独立验证")


def calibration_detail(conn: Connection, subject, project_id, calibration_id, preview_version):
    study, header = _study(conn, project_id, calibration_id)
    _owner(header, subject)
    if not conn.scalar(select(can_access_project(subject, project_id))):
        raise EvaluationNotFound
    frozen = FrozenCalibration.model_validate(study["frozen"]) if study["frozen"] is not None else None
    purposes = ("development", "calibration", "holdout") if frozen else ("development", "calibration")
    reviews = _reviews(conn, header, _cohort_rows(conn, header, purposes))
    preview = None
    if preview_version is not None:
        if frozen:
            raise CalibrationConflict("标准已冻结，请读取已保存的校准对照")
        candidate = _candidate(conn, subject, header, preview_version)
        preview = _compare(conn, subject, header, candidate, [
            item for item in reviews if item.sample.registration.purpose == "calibration"
        ], "calibration")
    return CalibrationDetail(
        header=header, samples=reviews, preview=preview, frozen=frozen,
        validation=HoldoutValidation.model_validate(study["validation"]) if study["validation"] is not None else None,
    )


def freeze_calibration(conn: Connection, subject, project_id, calibration_id, request):
    study, header = _study(conn, project_id, calibration_id, lock=True)
    _owner(header, subject)
    if study["frozen"] is not None:
        frozen = FrozenCalibration.model_validate(study["frozen"])
        if frozen.request != request:
            raise EnrollmentConflict
        return frozen
    rows = _cohort_rows(conn, header, ("calibration",))
    holdout = _cohort_rows(conn, header, ("holdout",))
    if not holdout:
        raise CalibrationConflict("须在冻结前由独立登记人登记留出样本")
    _require_independent_holdout(conn, header, holdout)
    reviews = _resolved_reviews(conn, header, rows)
    candidate = _candidate(conn, subject, header, request.candidate_version)
    frozen = FrozenCalibration(
        request=request, frozen_at=datetime.now(UTC), calibration_sha256=_roster_sha(rows),
        holdout_sha256=_roster_sha(holdout),
        comparison=_compare(conn, subject, header, candidate, reviews, "calibration"),
    )
    _update_study(conn, header, frozen=frozen.model_dump(mode="json"))
    return frozen


def validate_holdout(conn: Connection, subject, project_id, calibration_id):
    study, header = _study(conn, project_id, calibration_id, lock=True)
    _owner(header, subject)
    if study["frozen"] is None:
        raise CalibrationConflict("先冻结校准标准，再验证留出样本")
    if study["validation"] is not None:
        return HoldoutValidation.model_validate(study["validation"])
    frozen = FrozenCalibration.model_validate(study["frozen"])
    rows = _cohort_rows(conn, header, ("holdout",))
    if _roster_sha(rows) != frozen.holdout_sha256:
        raise ManifestIntegrityError
    _require_independent_holdout(conn, header, rows)
    candidate = _candidate(conn, subject, header, frozen.request.candidate_version)
    if standard_reference(candidate) != frozen.comparison.candidate:
        raise ManifestIntegrityError
    validation = HoldoutValidation(
        validated_at=datetime.now(UTC), holdout_sha256=frozen.holdout_sha256,
        comparison=_compare(conn, subject, header, candidate, _resolved_reviews(conn, header, rows), "holdout"),
    )
    _update_study(conn, header, validation=validation.model_dump(mode="json"))
    return validation


def _cohort_progress(conn: Connection, header: CalibrationHeader, rows) -> tuple[int, int, int]:
    if not rows:
        return 0, 0, 0
    by_sample = _votes(conn, header, rows)
    total = len(rows)
    resolved = 0
    disagreements = 0
    needed = len(header.setup.reviewers)
    for row in rows:
        if row["adjudication"]:
            resolved += 1
            continue
        ballots = by_sample[row["id"]]
        if len(ballots) == needed:
            if len({vote.ballot.verdict for vote in ballots}) == 1:
                resolved += 1
            else:
                disagreements += 1
    return total, resolved, disagreements


def list_calibrations(conn: Connection, subject: str, project_id: str) -> list[CalibrationSummary]:
    member_role = conn.scalar(
        select(memberships.c.role).where(
            memberships.c.project_id == project_id,
            memberships.c.subject == subject,
        )
    )
    rows = conn.execute(
        select(calibrations).where(calibrations.c.project_id == project_id)
    ).mappings().all()
    parsed = []
    for row in rows:
        header = CalibrationHeader.model_validate(row["header"])
        if (header.project_id, header.id) != (project_id, row["id"]):
            raise ManifestIntegrityError
        parsed.append((row, header))
    parsed.sort(key=lambda item: (item[1].created_at, item[1].id), reverse=True)

    if member_role is None:
        assigned = [(row, header) for row, header in parsed if subject in header.setup.reviewers]
        if not assigned:
            raise EvaluationNotFound
        summaries: list[CalibrationSummary] = []
        for row, header in assigned:
            frozen_obj = FrozenCalibration.model_validate(row["frozen"]) if row["frozen"] is not None else None
            validation_obj = HoldoutValidation.model_validate(row["validation"]) if row["validation"] is not None else None
            purposes = ("calibration", "holdout") if frozen_obj is not None else ("calibration",)
            visible_rows = _cohort_rows(conn, header, purposes)
            own_votes = _votes(conn, header, visible_rows, subject)
            voted_count = sum(1 for item in visible_rows if own_votes[item["id"]])
            open_count = sum(1 for item in visible_rows if _open_for_voting(row, item["purpose"]))
            phase: CalibrationPhase = "validated" if validation_obj else "frozen" if frozen_obj else "calibrating"
            summaries.append(CalibrationSummary(
                id=header.id,
                project_id=header.project_id,
                created_at=header.created_at,
                access_role="reviewer",
                phase=phase,
                can_view_detail=False,
                can_blind_review=True,
                can_manage=False,
                restricted_reason="当前账号为独立盲评专家，仅展示分配给本人的盲评样本，不显示机器判定、规则标准或他人投票。",
                reviewer_count=len(header.setup.reviewers),
                frozen_at=frozen_obj.frozen_at if frozen_obj else None,
                validated_at=validation_obj.validated_at if validation_obj else None,
                blind_review=BlindReviewProgress(
                    visible_samples=len(visible_rows),
                    voted_samples=voted_count,
                    open_samples=open_count,
                ),
            ))
        return summaries

    can_write = member_role in {"admin", "member"}
    summaries = []
    for row, header in parsed:
        frozen_obj = FrozenCalibration.model_validate(row["frozen"]) if row["frozen"] is not None else None
        validation_obj = HoldoutValidation.model_validate(row["validation"]) if row["validation"] is not None else None
        phase = "validated" if validation_obj else "frozen" if frozen_obj else "calibrating"
        is_owner = header.created_by == subject
        is_curator = header.setup.holdout_curator == subject
        if is_owner:
            access_role: CalibrationAccessRole = "owner"
        elif is_curator:
            access_role = "holdout_curator"
        elif member_role == "readonly":
            access_role = "project_readonly"
        else:
            access_role = "project_member"

        cal_rows = _cohort_rows(conn, header, ("calibration",))
        cal_total, cal_resolved, cal_disagreements = _cohort_progress(conn, header, cal_rows)

        hold_total: int | None = None
        hold_resolved: int | None = None
        hold_disagreements: int | None = None
        val_before: CalibrationCounts | None = None
        val_after: CalibrationCounts | None = None
        if is_owner and frozen_obj is not None:
            hold_rows = _cohort_rows(conn, header, ("holdout",))
            hold_total, hold_resolved, hold_disagreements = _cohort_progress(conn, header, hold_rows)
            if validation_obj is not None:
                val_before = validation_obj.comparison.before
                val_after = validation_obj.comparison.after
        elif is_curator:
            hold_rows = _cohort_rows(conn, header, ("holdout",))
            hold_total = len(hold_rows)

        restricted_reason: str | None = None
        if is_owner and not can_write:
            restricted_reason = "当前项目成员角色为只读，仅可查看校准详情与留出结果，无权执行裁定、冻结或留出验证。"
        elif is_curator:
            restricted_reason = "当前账号为留出登记人，仅可核对留出样本登记数量，不能查看校准维护明细或参与盲评。"
        elif not is_owner:
            restricted_reason = (
                "当前账号为只读成员且非本项校准维护人，仅可查看公开校准概要；留出材料、样本明细与写入操作均受限。"
                if member_role == "readonly"
                else "当前账号非本项校准维护人，仅可查看公开校准概要；完整样本明细、留出材料与裁定/冻结仅限维护人。"
            )

        summaries.append(CalibrationSummary(
            id=header.id,
            project_id=header.project_id,
            created_at=header.created_at,
            access_role=access_role,
            phase=phase,
            can_view_detail=is_owner,
            can_blind_review=False,
            can_manage=is_owner and can_write,
            restricted_reason=restricted_reason,
            created_by=header.created_by,
            holdout_curator=header.setup.holdout_curator,
            reviewer_count=len(header.setup.reviewers),
            baseline=header.baseline,
            candidate=frozen_obj.comparison.candidate if frozen_obj else None,
            calibration_sample_count=cal_total,
            calibration_resolved_count=cal_resolved,
            calibration_disagreement_count=cal_disagreements,
            holdout_sample_count=hold_total,
            holdout_resolved_count=hold_resolved,
            holdout_disagreement_count=hold_disagreements,
            calibration_before=frozen_obj.comparison.before if frozen_obj else None,
            calibration_after=frozen_obj.comparison.after if frozen_obj else None,
            validation_before=val_before,
            validation_after=val_after,
            frozen_at=frozen_obj.frozen_at if frozen_obj else None,
            validated_at=validation_obj.validated_at if validation_obj else None,
            blind_review=None,
        ))
    return summaries
