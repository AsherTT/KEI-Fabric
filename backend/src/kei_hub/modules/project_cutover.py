"""Inspect outstanding project work and record versioned, reversible cutovers."""

from datetime import UTC, datetime
from typing import Annotated, Literal
from uuid import UUID

from pydantic import AwareDatetime, Field
from sqlalchemy import (
    BigInteger,
    Column,
    ForeignKey,
    ForeignKeyConstraint,
    String,
    Table,
    UniqueConstraint,
    Uuid,
    func,
    select,
)
from sqlalchemy.dialects.postgresql import JSONB, insert

from kei_hub.modules.assessment_batch_queue import trial_batches
from kei_hub.modules.case_candidates import case_candidates, read_case_candidate
from kei_hub.modules.configuration_trials import configuration_trials, get_configuration_trial
from kei_hub.modules.cutover_guard import (
    CutoverConfig,
    CutoverMode,
    CutoverPolicy,
    Writer,
    cutovers,
    get_cutover,
    lock_cutover,
)
from kei_hub.modules.experiments import (
    EvaluationNotFound,
    ManifestIntegrityError,
    snapshot_digest,
)
from kei_hub.modules.holdout_access import visible_evidence
from kei_hub.modules.issues import QualityActionConflict, get_issue, issues, retests
from kei_hub.modules.projects import (
    Digest,
    EnrollmentConflict,
    Key,
    Label,
    Record,
    Ref,
    memberships,
    metadata,
)
from kei_hub.modules.run_queue import runs
from kei_hub.modules.scenario_issues import find_scenario_issue

transitions = Table(
    "evaluation_cutover_transitions",
    metadata,
    Column("project_id", String(64), ForeignKey("projects.id"), primary_key=True),
    Column("id", Uuid, primary_key=True),
    Column("version", BigInteger, nullable=False),
    Column("request_sha256", String(64), nullable=False),
    Column("snapshot", JSONB, nullable=False),
    Column("sha256", String(64), nullable=False),
    UniqueConstraint("project_id", "version", name="uq_cutover_transition_version"),
)

preferences = Table(
    "evaluation_cutover_view_preferences",
    metadata,
    Column("project_id", String(64), ForeignKey("projects.id"), primary_key=True),
    Column("subject", String(64), primary_key=True),
    Column("preferred_view", String(8), nullable=False),
)

trial_settlements = Table(
    "evaluation_cutover_trial_settlements",
    metadata,
    Column("project_id", String(64), primary_key=True),
    Column("trial_id", Uuid, primary_key=True),
    Column("trial_sha256", String(64), nullable=False),
    Column("snapshot", JSONB, nullable=False),
    Column("sha256", String(64), nullable=False),
    ForeignKeyConstraint(
        ("project_id", "trial_id"), tuple(configuration_trials.primary_key.columns)
    ),
)

CloseoutKind = Literal[
    "legacy_runs",
    "legacy_trial_batches",
    "scenario_batches",
    "configuration_trials",
    "open_issues",
    "pending_case_candidates",
]


class CloseoutItem(Record):
    kind: CloseoutKind
    id: str
    status: str
    api_read_path: str


class CloseoutCounts(Record):
    legacy_runs: int = 0
    legacy_trial_batches: int = 0
    scenario_batches: int = 0
    configuration_trials: int = 0
    open_issues: int = 0
    pending_case_candidates: int = 0


class Closeout(Record):
    counts: CloseoutCounts
    blocking_count: int
    in_flight: list[CloseoutItem]
    governance: list[CloseoutItem]
    protected_blocking_count: int
    protected_governance_count: int


class CutoverChange(Record):
    id: UUID
    expected_version: Annotated[int, Field(ge=0, lt=2**63 - 1)]
    reason: Label


class ConfigureCutover(CutoverChange, CutoverPolicy):
    mode: CutoverMode = Field()
    authoritative_writer: Writer = Field()
    enforce_single_writer: bool = Field()


class CutoverTransition(Record):
    id: UUID
    project_id: Key
    action: Literal["configure", "rollback"]
    before: CutoverConfig
    after: CutoverConfig
    actor: Key
    reason: Label
    closed_at: AwareDatetime
    closeout_counts: CloseoutCounts


class FrozenCutoverTransition(Record):
    snapshot: CutoverTransition
    sha256: Digest


class SetCutoverView(Record):
    preferred_view: Writer


class CutoverView(Record):
    preferred_view: Writer | None
    effective_view: Writer


class SettleConfigurationTrial(Record):
    trial_sha256: Digest
    evidence_ref: Ref
    reason: Label


class ConfigurationTrialSettlement(SettleConfigurationTrial):
    project_id: Key
    assessment_id: UUID
    trial_id: UUID
    actor: Key
    settled_at: AwareDatetime


class FrozenTrialSettlement(Record):
    snapshot: ConfigurationTrialSettlement
    sha256: Digest


class CutoverVersionConflict(QualityActionConflict):
    code = "CUTOVER_VERSION_CONFLICT"


class TrialNotReadyForSettlement(QualityActionConflict):
    code = "CUTOVER_TRIAL_NOT_SETTLEABLE"


class InFlightWorkActive(ValueError):
    def __init__(self, closeout: Closeout):
        self.closeout = closeout


def require_cutover_member(conn, subject, project_id, *, lock=False):
    query = select(memberships.c.subject).filter_by(project_id=project_id, subject=subject)
    if lock:
        query = query.with_for_update(read=True)
    if conn.scalar(query) is None:
        raise EvaluationNotFound


def readable_issue(conn, subject, project, issue_id):
    return find_scenario_issue(conn, subject, project, issue_id) or get_issue(
        conn,
        subject,
        project,
        issue_id,
    )


def closeout_project(conn, subject, project_id) -> Closeout:
    prefix = f"/api/v1/projects/{project_id}"
    counts = CloseoutCounts()
    in_flight, governance = [], []

    def add(kind, row, path, *, visible=True, is_blocking=True):
        setattr(counts, kind, getattr(counts, kind) + 1)
        if visible:
            destination = in_flight if is_blocking else governance
            destination.append(
                CloseoutItem(
                    kind=kind,
                    id=str(row.id),
                    status=row.status,
                    api_read_path=prefix + path,
                )
            )

    run = runs.c
    for row in conn.execute(
        select(run.id, run.status)
        .where(
            run.project_id == project_id,
            run.status.in_(("queued", "running")),
        )
        .order_by(run.id)
    ):
        add("legacy_runs", row, f"/runs/{row.id}")

    batch = trial_batches.c
    batch_visible = visible_evidence(conn, subject, project_id, assessment_id=batch.assessment_id)
    for row in conn.execute(
        select(batch.id, batch.assessment_id, batch.status, batch_visible)
        .where(
            batch.project_id == project_id,
            batch.status.in_(
                ("queued", "running", "exec_queued", "exec_running", "exec_cancelling")
            ),
        )
        .order_by(batch.id)
    ):
        kind = "scenario_batches" if row.status.startswith("exec_") else "legacy_trial_batches"
        add(kind, row, f"/assessments/{row.assessment_id}/trial-batches/{row.id}", visible=row[3])

    trial = configuration_trials.c
    trial_status = func.coalesce(
        trial.snapshot["status"].astext, trial.checkpoint["status"].astext, "pending"
    )
    trial_visible = visible_evidence(conn, subject, project_id, assessment_id=trial.assessment_id)
    settled = (
        select(1)
        .where(
            trial_settlements.c.project_id == project_id,
            trial_settlements.c.trial_id == trial.id,
            trial_settlements.c.trial_sha256 == trial.sha256,
        )
        .exists()
    )
    for row in conn.execute(
        select(trial.id, trial.assessment_id, trial_status.label("status"), trial_visible)
        .where(
            trial.project_id == project_id,
            trial_status.in_(("pending", "unknown")),
            ~settled,
        )
        .order_by(trial.id)
    ):
        add(
            "configuration_trials",
            row,
            f"/assessments/{row.assessment_id}/configuration-trials/{row.id}",
            visible=row[3],
        )

    issue = issues.c
    has_adopted = (
        select(1)
        .where(
            retests.c.project_id == project_id,
            retests.c.issue_id == issue.id,
            retests.c.decision["record"]["choice"].astext == "adoptable",
        )
        .exists()
    )
    for row in conn.execute(
        select(issue.id, func.cast("open", String).label("status"), (~has_adopted).label("unresolved"))
        .where(
            issue.project_id == project_id,
            issue.scenario_source_key.is_not(None) | ~has_adopted,
        )
        .order_by(issue.id)
    ):
        visible = True
        try:
            open_issue = readable_issue(conn, subject, project_id, row.id).state == "open"
        except EvaluationNotFound:
            visible = False
            open_issue = row.unresolved
        if open_issue:
            add("open_issues", row, f"/issues/{row.id}", visible=visible, is_blocking=False)

    candidate = case_candidates.c
    for row in conn.execute(
        select(candidate.id, candidate.state.label("status"))
        .where(
            candidate.project_id == project_id,
            candidate.state.in_(("pending", "triaged", "held")),
        )
        .order_by(candidate.id)
    ):
        visible = True
        try:
            read_case_candidate(conn, subject, project_id, row.id)
        except EvaluationNotFound:
            visible = False
        add(
            "pending_case_candidates",
            row,
            f"/case-candidates/{row.id}",
            visible=visible,
            is_blocking=False,
        )

    blocking = (
        counts.legacy_runs
        + counts.legacy_trial_batches
        + counts.scenario_batches
        + counts.configuration_trials
    )
    return Closeout(
        counts=counts,
        blocking_count=blocking,
        in_flight=in_flight,
        governance=governance,
        protected_blocking_count=blocking - len(in_flight),
        protected_governance_count=counts.open_issues
        + counts.pending_case_candidates
        - len(governance),
    )


def _frozen_transition(row) -> FrozenCutoverTransition:
    snapshot = CutoverTransition.model_validate(row["snapshot"])
    if snapshot_digest(row["snapshot"]) != row["sha256"] or (
        snapshot.project_id,
        snapshot.id,
        snapshot.after.version,
    ) != (row["project_id"], row["id"], row["version"]):
        raise ManifestIntegrityError
    return FrozenCutoverTransition(snapshot=snapshot, sha256=row["sha256"])


def list_transitions(conn, project_id) -> list[FrozenCutoverTransition]:
    query = select(transitions).filter_by(project_id=project_id).order_by(transitions.c.version)
    return [_frozen_transition(row) for row in conn.execute(query).mappings()]


def change_cutover(conn, subject, project_id, body: CutoverChange) -> FrozenCutoverTransition:
    before = lock_cutover(conn, project_id, advance=True)
    action = "configure" if isinstance(body, ConfigureCutover) else "rollback"
    request_sha = snapshot_digest({"action": action, "body": body.model_dump(mode="json")})
    existing = (
        conn.execute(select(transitions).filter_by(project_id=project_id, id=body.id))
        .mappings()
        .one_or_none()
    )
    if existing is not None:
        if existing["request_sha256"] != request_sha:
            raise EnrollmentConflict
        return _frozen_transition(existing)
    if before.version != body.expected_version:
        raise CutoverVersionConflict("切换配置版本已变化，请重新读取项目配置")

    closeout = closeout_project(conn, subject, project_id)
    if closeout.blocking_count:
        raise InFlightWorkActive(closeout)
    policy = (
        body.model_dump(include=set(CutoverPolicy.model_fields))
        if isinstance(body, ConfigureCutover)
        else {"enforce_single_writer": True}
    )
    after = CutoverConfig(project_id=project_id, version=before.version + 1, **policy)
    snapshot = CutoverTransition(
        id=body.id,
        project_id=project_id,
        action=action,
        before=before,
        after=after,
        actor=subject,
        reason=body.reason,
        closed_at=datetime.now(UTC),
        closeout_counts=closeout.counts,
    )
    raw = snapshot.model_dump(mode="json")
    digest = snapshot_digest(raw)
    conn.execute(
        cutovers.update()
        .filter_by(project_id=project_id)
        .values(**after.model_dump(exclude={"project_id"}))
    )
    conn.execute(
        transitions.insert().values(
            project_id=project_id,
            id=body.id,
            version=after.version,
            request_sha256=request_sha,
            snapshot=raw,
            sha256=digest,
        )
    )
    return FrozenCutoverTransition(snapshot=snapshot, sha256=digest)


def get_cutover_view(conn, subject, project_id, *, config=None) -> CutoverView:
    config = config or get_cutover(conn, project_id)
    preferred = conn.scalar(
        select(preferences.c.preferred_view).filter_by(project_id=project_id, subject=subject)
    )
    effective = preferred or ("scenario" if config.mode == "scenario_primary" else "legacy")
    return CutoverView(
        preferred_view=preferred,
        effective_view="legacy" if config.mode == "legacy_only" else effective,
    )


def save_cutover_view(conn, subject, project_id, body: SetCutoverView) -> CutoverView:
    key = {"project_id": project_id, "subject": subject}
    conn.execute(
        insert(preferences)
        .values(**key, preferred_view=body.preferred_view)
        .on_conflict_do_update(
            index_elements=[preferences.c.project_id, preferences.c.subject],
            set_=body.model_dump(),
        )
    )
    return get_cutover_view(conn, subject, project_id)


def _settlement(conn, project_id, trial_id):
    query = select(trial_settlements).filter_by(project_id=project_id, trial_id=trial_id)
    return conn.execute(query).mappings().one_or_none()


def _frozen_settlement(row, assessment_id):
    snapshot = ConfigurationTrialSettlement.model_validate(row["snapshot"])
    if snapshot_digest(row["snapshot"]) != row["sha256"] or (
        snapshot.project_id,
        snapshot.trial_id,
        snapshot.assessment_id,
        snapshot.trial_sha256,
    ) != (row["project_id"], row["trial_id"], assessment_id, row["trial_sha256"]):
        raise ManifestIntegrityError
    return FrozenTrialSettlement(snapshot=snapshot, sha256=row["sha256"])


def read_trial_settlement(
    conn, subject, project_id, assessment_id, trial_id
) -> FrozenTrialSettlement:
    get_configuration_trial(conn, subject, project_id, assessment_id, trial_id)
    row = _settlement(conn, project_id, trial_id)
    if row is None:
        raise EvaluationNotFound
    return _frozen_settlement(row, assessment_id)


def settle_configuration_trial(
    conn, subject, project_id, assessment_id, trial_id, body
) -> FrozenTrialSettlement:
    lock_cutover(conn, project_id, advance=True)
    trial = get_configuration_trial(conn, subject, project_id, assessment_id, trial_id)
    row = _settlement(conn, project_id, trial_id)
    if row is not None:
        saved = _frozen_settlement(row, assessment_id)
        if body.model_dump() != saved.snapshot.model_dump(
            include=set(SettleConfigurationTrial.model_fields)
        ):
            raise EnrollmentConflict
        return saved

    final_sha = conn.scalar(
        select(configuration_trials.c.sha256).filter_by(project_id=project_id, id=trial_id)
    )
    if trial.snapshot.status != "unknown" or final_sha is None or final_sha != body.trial_sha256:
        raise TrialNotReadyForSettlement("请先完成试跑收据固化，再按未知试跑的最终校验值登记结算")
    snapshot = ConfigurationTrialSettlement(
        **body.model_dump(),
        project_id=project_id,
        assessment_id=assessment_id,
        trial_id=trial_id,
        actor=subject,
        settled_at=datetime.now(UTC),
    )
    raw = snapshot.model_dump(mode="json")
    digest = snapshot_digest(raw)
    conn.execute(
        trial_settlements.insert().values(
            project_id=project_id,
            trial_id=trial_id,
            trial_sha256=body.trial_sha256,
            snapshot=raw,
            sha256=digest,
        )
    )
    return FrozenTrialSettlement(snapshot=snapshot, sha256=digest)
