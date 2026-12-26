"""Persist and execute batches against a specific frozen assessment."""

from datetime import datetime
from typing import Literal
from uuid import UUID

from sqlalchemy import func, literal_column, select, true
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.engine import Connection, Engine

from kei_hub.modules.assessment_batch_plan import (
    ExecutionRequest,
    ExecutionTrialPlan,
    preview_execution,
)
from kei_hub.modules.assessment_batch_queue import (
    ARCHIVED,
    CANCELLED,
    CANCELLING,
    COMPLETED,
    QUEUED,
    RUNNING,
    STOPPED,
    ExecutionStopReason,
    active_evidence,
    batch_active_calls,
    trial_batches,
)
from kei_hub.modules.assessment_runs import assessment_runs, bind_assessment_run, get_assessment_run
from kei_hub.modules.assessments import assessments, get_assessment
from kei_hub.modules.experiments import EvaluationNotFound, ManifestIntegrityError, snapshot_digest
from kei_hub.modules.holdout_access import has_holdout_table, restricted_evidence
from kei_hub.modules.projects import (
    Digest,
    EnrollmentConflict,
    Record,
    local_run_available,
    versions,
)
from kei_hub.modules.trial_evidence import (
    BatchSummary,
    TrialCall,
    TrialDetail,
    TrialPlan,
    TrialReport,
    TrialRequest,
    TrialSummary,
    milliseconds,
    summarize_cohort,
    summarize_cost,
    summarize_trial,
)
from kei_hub.modules.trial_execution import Budget, run_trial, session_history

ExecutionState = Literal[
    "queued", "running", "recoverable", "cancelling", "cancelled", "completed", "stopped", "archived"
]


class ExecutionBatchSummary(BatchSummary):
    execution_state: ExecutionState
    plan_sha256: Digest
    batch_path: str


class ExecutionProgress(Record):
    state: ExecutionState
    stop_reason: ExecutionStopReason | None
    lease_number: int
    lease_until: datetime | None
    confirmed_calls: int
    unconfirmed_reservations: int
    active_calls: list[TrialCall]


class ExecutionBatchReport(TrialReport):
    batch: ExecutionBatchSummary
    plan: ExecutionTrialPlan
    execution: ExecutionProgress


class TrialUnavailable(ValueError):
    """The selected registered version has no local participant."""


class TrialPreviewChanged(ValueError):
    """The submitted preview digest differs from the frozen execution plan."""


def checked_plan(row) -> TrialPlan:
    if snapshot_digest(row["plan"]) != row["plan_sha256"]:
        raise ManifestIntegrityError
    model = ExecutionTrialPlan if "selection" in row["plan"] else TrialPlan
    plan = model.model_validate(row["plan"])
    if (plan.binding.project_id, plan.binding.assessment_id, plan.request.id) != (
        row["project_id"], row["assessment_id"], row["id"],
    ):
        raise ManifestIntegrityError
    return plan


def execution_batch_path(plan: ExecutionTrialPlan) -> str:
    binding = plan.binding
    return (
        f"/api/v1/projects/{binding.project_id}/assessments/{binding.assessment_id}"
        f"/trial-batches/{plan.request.id}"
    )


def summary(conn, row, plan) -> BatchSummary:
    if isinstance(plan, ExecutionTrialPlan):
        status = row["status"]
        state = status.removeprefix("exec_")
        if status == RUNNING and conn.scalar(select(func.clock_timestamp())) >= row["lease_until"]:
            state = "recoverable"
        return ExecutionBatchSummary(
            id=row["id"], case_id=plan.binding.case_id, mode=plan.request.mode,
            status={QUEUED: "queued", RUNNING: "running", CANCELLING: "running",
                    COMPLETED: "completed", CANCELLED: "stopped", STOPPED: "stopped",
                    ARCHIVED: "stopped"}[status],
            planned=plan.request.planned, created_at=row["created_at"], execution_state=state,
            plan_sha256=row["plan_sha256"], batch_path=execution_batch_path(plan),
        )
    return BatchSummary(
        id=row["id"], case_id=plan.binding.case_id, mode=plan.request.mode,
        status=row["status"], planned=plan.request.planned, created_at=row["created_at"],
    )


def queue_batch(conn, subject, project_id, assessment_id, body: TrialRequest) -> BatchSummary:
    frozen = get_assessment(conn, subject, project_id, assessment_id)
    key = {"project_id": project_id, "id": body.id}
    query = select(trial_batches).filter_by(**key)
    previous = conn.execute(query).mappings().one_or_none()
    if previous is not None:
        return _replay(conn, frozen, previous, body)

    values = {"status": "queued"}
    if isinstance(body, ExecutionRequest):
        preview = preview_execution(conn, subject, frozen, body)
        plan = preview.plan
        if body.expected_plan_sha256 not in (None, preview.plan_sha256):
            raise TrialPreviewChanged
        values = {"status": QUEUED, "submitted_by": subject}
    else:
        version = frozen.manifest.version
        if not any(s.case.id == body.case_id for s in frozen.manifest.scenarios):
            raise EvaluationNotFound
        if not conn.scalar(select(local_run_available()).where(
            versions.c.project_id == project_id, versions.c.agent_id == version.agent_id,
            versions.c.id == version.id,
        )):
            raise TrialUnavailable
        plan = TrialPlan(
            request=body, binding=bind_assessment_run(frozen, body.case_id), budget=frozen.manifest.budget,
        )
    data = plan.model_dump(mode="json")
    digest = snapshot_digest(data)
    row = conn.execute(
        insert(trial_batches).values(
            **key, **values, assessment_id=assessment_id, plan=data,
            plan_sha256=digest, trials=[], calls_used=0, reserved_micros=0,
        ).on_conflict_do_nothing().returning(trial_batches)
    ).mappings().one_or_none()
    if row is None:
        return _replay(conn, frozen, conn.execute(query).mappings().one(), body)
    return summary(conn, row, plan)


def _replay(conn, frozen, row, body) -> BatchSummary:
    if row["assessment_id"] != frozen.manifest.id:
        raise EnrollmentConflict
    plan = plan_for_assessment(row, frozen.manifest_sha256)
    if isinstance(plan, ExecutionTrialPlan):
        if not isinstance(body, ExecutionRequest) or (
            body.trial_request() != plan.request or body.execution != plan.selection
            or body.expected_plan_sha256 not in (None, row["plan_sha256"])
        ):
            raise EnrollmentConflict
    elif body != plan.request:
        raise EnrollmentConflict
    return summary(conn, row, plan)


def visible_batch_trials(conn, subject, project_id, *, has_table=None):
    if not (has_holdout_table(conn) if has_table is None else has_table):
        return true()
    held = restricted_evidence(subject, project_id).subquery()
    run = assessment_runs.c
    trial_ids = func.jsonb_path_query_array(
        trial_batches.c.trials, literal_column("'$[*].run_id'"),
    )
    restricted_trial = select(1).select_from(held.join(
        assessment_runs, (run.project_id == project_id)
        & ((run.run_id == held.c.run_id) | (run.assessment_id == held.c.private_assessment_id)),
    )).where(func.jsonb_exists(trial_ids, run.run_id)).correlate(trial_batches)
    return ~restricted_trial.exists()


def list_batches(conn, subject, project_id, assessment_id) -> list[BatchSummary]:
    frozen = get_assessment(conn, subject, project_id, assessment_id)
    cols = trial_batches.c
    rows = conn.execute(
        select(*(col for col in cols if col.name != "trials"))
        .filter_by(project_id=project_id, assessment_id=assessment_id)
        .where(visible_batch_trials(conn, subject, project_id))
        .order_by(cols.created_at.desc(), cols.id.desc())
        .limit(50)
    ).mappings()
    return [summary(conn, row, plan_for_assessment(row, frozen.manifest_sha256)) for row in rows]


def plan_for_assessment(row, plan_sha256):
    plan = checked_plan(row)
    if plan.binding.plan_sha256 != plan_sha256:
        raise ManifestIntegrityError
    return plan


def load_batch(
    conn: Connection, subject: str, project_id: str, assessment_id: UUID, batch_id: UUID,
    *, lock: bool = False, require_visible_trials: bool = False,
):
    frozen = get_assessment(conn, subject, project_id, assessment_id)
    query = select(trial_batches).filter_by(
        project_id=project_id, assessment_id=assessment_id, id=batch_id,
    )
    if require_visible_trials:
        query = query.where(visible_batch_trials(conn, subject, project_id))
    if lock:
        query = query.with_for_update(of=trial_batches, key_share=True)
    row = conn.execute(query).mappings().one_or_none()
    if row is None:
        raise EvaluationNotFound
    return row, plan_for_assessment(row, frozen.manifest_sha256)


def cancel_batch(conn, subject, project_id, assessment_id, batch_id) -> ExecutionBatchSummary:
    row, plan = load_batch(conn, subject, project_id, assessment_id, batch_id, lock=True)
    if not isinstance(plan, ExecutionTrialPlan):
        raise EvaluationNotFound
    status = row["status"]
    if status in (QUEUED, RUNNING):
        values = (
            {"status": CANCELLED, "execution_stop": "cancelled"}
            if status == QUEUED else {"status": CANCELLING}
        )
        row = conn.execute(
            trial_batches.update().filter_by(project_id=project_id, id=batch_id)
            .values(**values).returning(trial_batches)
        ).mappings().one()
    return summary(conn, row, plan)


def read_report(conn, subject, project_id, assessment_id, batch_id) -> TrialReport:
    row, plan = load_batch(conn, subject, project_id, assessment_id, batch_id, require_visible_trials=True)
    return build_batch_report(conn, row, plan)


def build_batch_report(conn, row, plan) -> TrialReport:
    details = [TrialDetail.model_validate(trial) for trial in row["trials"]]
    trials = [summarize_trial(trial) for trial in details]
    controlled = {control.trial for control in plan.request.controls}
    for number in range(len(trials) + 1, plan.request.planned + 1):
        trials.append(TrialSummary(
            number=number, cohort="controlled" if number in controlled else "normal",
            outcome="pending", state="not_started", attempts=0,
        ))
    cohorts = [
        summarize_cohort(
            cohort, [item for item in trials if item.cohort == cohort],
            [item for item in details if item.cohort == cohort],
        )
        for cohort in ("normal", "controlled") if any(item.cohort == cohort for item in trials)
    ]
    batch = summary(conn, row, plan)
    extra = {}
    active = []
    if isinstance(batch, ExecutionBatchSummary):
        if batch.execution_state in ("running", "recoverable", "cancelling", "archived"):
            active = [active_evidence(call) for call in batch_active_calls(conn, row)]
        confirmed = sum(
            call.execution.state == "observed"
            for trial in details for attempt in trial.attempts for call in attempt.calls
        ) + sum(call.execution.state == "observed" for call in active)
        extra["execution"] = ExecutionProgress(
            state=batch.execution_state, lease_number=row["lease_number"],
            stop_reason=row["execution_stop"], lease_until=row["lease_until"],
            confirmed_calls=confirmed, unconfirmed_reservations=row["calls_used"] - confirmed,
            active_calls=active,
        )
    fees, success_cost = summarize_cost(details, active=active)
    completed = sum(trial.execution_complete for trial in details)
    last = details[-1] if details else None
    model = ExecutionBatchReport if isinstance(batch, ExecutionBatchSummary) else TrialReport
    return model(
        batch=batch, plan=plan, plan_sha256=row["plan_sha256"],
        completed=completed, remaining=plan.request.planned - completed,
        attempts=sum(trial.attempts for trial in trials), stop_reason=last.stop_reason if last else None,
        duration_ms=milliseconds(details[0].started_at, last.ended_at)
        if last and batch.status in {"completed", "stopped"} else None,
        calls_used=row["calls_used"], reserved_micros=row["reserved_micros"],
        cohorts=cohorts, trials=trials, fees=fees, success_cost=success_cost, **extra,
    )


def read_trial(conn, subject, project_id, assessment_id, batch_id, number) -> TrialDetail:
    row, plan = load_batch(conn, subject, project_id, assessment_id, batch_id, require_visible_trials=True)
    if number > len(row["trials"]):
        raise EvaluationNotFound
    trial = TrialDetail.model_validate(row["trials"][number - 1])
    source = get_assessment_run(conn, subject, project_id, trial.run_id)
    verify_trial_source(row, plan, trial, source, number)
    return trial


def verify_trial_source(row, plan, trial, source, number):
    batch_id = row["id"]
    if (trial.number, trial.batch_id, trial.trial_plan_sha256, trial.run_sha256) != (
        number, batch_id, row["plan_sha256"], source.sha256,
    ) or source.snapshot.binding != plan.binding:
        raise ManifestIntegrityError
    if isinstance(plan, ExecutionTrialPlan):
        link = source.snapshot.evidence.execution
        if link is None or (link.trial, link.batch_id, link.trial_plan_sha256, link.batch_path) != (
            number, batch_id, row["plan_sha256"], execution_batch_path(plan),
        ):
            raise ManifestIntegrityError


def execute_trial_once(engine: Engine) -> UUID | None:
    # Only local work runs under this lock. A process loss rolls back both physical effects and
    # the checkpoint. Multiple workers can handle different batches without leasing the same turn.
    with engine.begin() as conn:
        cols = trial_batches.c
        row = conn.execute(
            select(trial_batches).where(cols.status.in_(("queued", "running")))
            .order_by(cols.created_at, cols.id).limit(1)
            .with_for_update(of=trial_batches, skip_locked=True)
        ).mappings().first()
        if row is None:
            return None
        plan = checked_plan(row)
        current = conn.execute(select(assessments.c.manifest, assessments.c.manifest_sha256).where(
            assessments.c.project_id == row["project_id"], assessments.c.id == row["assessment_id"],
        )).mappings().one()
        if current["manifest_sha256"] != plan.binding.plan_sha256 or (
            snapshot_digest(current["manifest"]) != current["manifest_sha256"]
        ):
            raise ManifestIntegrityError
        scene = next(s for s in current["manifest"]["scenarios"] if s["case"]["id"] == plan.binding.case_id)
        details = [TrialDetail.model_validate(trial) for trial in row["trials"]]
        number = len(details) + 1
        budget = Budget(row["calls_used"], row["reserved_micros"])
        result = run_trial(
            conn, plan, row["plan_sha256"], budget, number, scene["case"]["input_text"],
            session_history(details) if plan.request.mode == "session" else [],
        )
        status = "stopped" if result.stop_reason else "completed" if number == plan.request.planned else "running"
        conn.execute(
            trial_batches.update().filter_by(project_id=row["project_id"], id=row["id"]).values(
                trials=[*row["trials"], result.model_dump(mode="json")], status=status,
                calls_used=budget.calls, reserved_micros=budget.micros,
            )
        )
        return row["id"]
