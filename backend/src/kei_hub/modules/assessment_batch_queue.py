"""Lease local scenario work and journal each invocation before publishing a round."""

from collections.abc import Callable
from dataclasses import dataclass
from typing import Literal
from uuid import UUID

from sqlalchemy import (
    BigInteger,
    Column,
    DateTime,
    ForeignKeyConstraint,
    Integer,
    String,
    Table,
    Uuid,
    and_,
    func,
    or_,
    select,
)
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.engine import Connection, Engine, RowMapping

from kei_hub.modules.assessments import AssessmentBudget, assessments
from kei_hub.modules.experiments import ManifestIntegrityError, snapshot_digest
from kei_hub.modules.projects import memberships, metadata
from kei_hub.modules.run_queue import LEASE_DURATION, lock_next_job
from kei_hub.modules.trial_evidence import StopReason, TrialCall, TrialCallEvidence
from kei_hub.modules.trial_execution import Budget

QUEUED = "exec_queued"
RUNNING = "exec_running"
CANCELLING = "exec_cancelling"
CANCELLED = "exec_cancelled"
COMPLETED = "exec_completed"
STOPPED = "exec_stopped"
ARCHIVED = "exec_archived"

ExecutionStopReason = Literal[
    "call_budget", "cost_budget", "cancelled", "execution_unknown", "access_revoked",
]

trial_batches = Table(
    "evaluation_trial_batches", metadata,
    Column("project_id", String(64), primary_key=True),
    Column("id", Uuid, primary_key=True),
    Column("assessment_id", Uuid, nullable=False),
    Column("plan", JSONB, nullable=False),
    Column("plan_sha256", String(64), nullable=False),
    Column("status", String(16), nullable=False),
    Column("trials", JSONB, nullable=False),
    Column("calls_used", Integer, nullable=False),
    Column("reserved_micros", BigInteger, nullable=False),
    Column("created_at", DateTime(timezone=True), server_default=func.now(), nullable=False),
    Column("submitted_by", String(64)),
    Column("lease_number", Integer, server_default="0", nullable=False),
    Column("lease_until", DateTime(timezone=True)),
    Column("execution_stop", String(24)),
    ForeignKeyConstraint(("project_id", "assessment_id"), tuple(assessments.primary_key.columns)),
)
trial_calls = Table(
    "evaluation_trial_calls", metadata,
    Column("project_id", String(64), primary_key=True),
    Column("batch_id", Uuid, primary_key=True),
    Column("round_number", Integer, primary_key=True, autoincrement=False),
    Column("call_id", String(96), primary_key=True),
    Column("attempt_number", Integer, nullable=False),
    Column("reservation", JSONB, nullable=False),
    Column("result", JSONB(none_as_null=True)),
    Column("result_sha256", String(64)),
    ForeignKeyConstraint(("project_id", "batch_id"), tuple(trial_batches.primary_key.columns)),
)


class LeaseLost(Exception):
    """A worker no longer has permission to advance the batch."""


class ExecutionStopped(Exception):
    def __init__(self, reason: ExecutionStopReason):
        self.reason = reason


@dataclass(frozen=True)
class BatchLease:
    project_id: str
    batch_id: UUID
    number: int
    turn: int

    def batch(self):
        return trial_batches.c.id == self.batch_id, trial_batches.c.project_id == self.project_id

    def calls(self):
        return {
            "project_id": self.project_id, "batch_id": self.batch_id, "round_number": self.turn,
        }


def claim_batch(engine: Engine) -> tuple[BatchLease, RowMapping] | None:
    cols = trial_batches.c
    with engine.begin() as conn:
        row = lock_next_job(conn, trial_batches, or_(
            cols.status == QUEUED,
            and_(cols.status.in_((RUNNING, CANCELLING)), cols.lease_until <= func.clock_timestamp()),
        ))
        if row is None:
            return None
        lease = BatchLease(row["project_id"], row["id"], row["lease_number"] + 1, len(row["trials"]) + 1)
        conn.execute(
            trial_batches.update().where(*lease.batch()).values(
                status=CANCELLING if row["status"] == CANCELLING else RUNNING,
                lease_number=lease.number, lease_until=func.clock_timestamp() + LEASE_DURATION,
            )
        )
        return lease, row


def owned_batch(conn: Connection, lease: BatchLease, *, lock: bool) -> RowMapping:
    cols = trial_batches.c
    query = select(trial_batches).where(
        *lease.batch(), cols.status.in_((RUNNING, CANCELLING)), cols.lease_number == lease.number,
    )
    if lock:
        query = query.with_for_update(of=trial_batches, key_share=True)
    else:
        query = query.where(cols.lease_until > func.clock_timestamp())
    row = conn.execute(query).mappings().one_or_none()
    if row is None or (lock and row["lease_until"] <= conn.scalar(select(func.clock_timestamp()))):
        raise LeaseLost
    return row


def _recorded_call(row: RowMapping) -> TrialCall:
    if row["result"] is None:
        return TrialCall.model_validate(row["reservation"])
    if snapshot_digest(row["result"]) != row["result_sha256"]:
        raise ManifestIntegrityError
    return TrialCall.model_validate(row["result"])


def batch_active_calls(conn: Connection, row: RowMapping) -> list[TrialCall]:
    entries = conn.execute(
        select(trial_calls).filter_by(
            project_id=row["project_id"], batch_id=row["id"], round_number=len(row["trials"]) + 1,
        ).order_by(trial_calls.c.reservation["started_at"].astext, trial_calls.c.call_id)
    ).mappings()
    return [_recorded_call(entry) for entry in entries]


def _unknown_result(call: TrialCall, *, state: Literal["reserved", "unknown"]) -> TrialCall:
    return call.model_copy(update={
        "charge": call.charge.model_copy(update={
            "kind": "unknown", "amount_micros": None, "quantity": None,
            "unit_price_micros": None, "price_version": None,
            "source": "local_executor_result_unconfirmed",
        }),
        "execution": call.execution.model_copy(update={"state": state}),
        "effect_unobserved": call.action_id is not None,
    })


def active_evidence(call: TrialCall) -> TrialCall:
    if call.execution and call.execution.state == "reserved":
        return _unknown_result(call, state="reserved")
    return call


def record_call(
    engine: Engine, lease: BatchLease, budget_limit: AssessmentBudget, attempt: int,
    reservation: TrialCall, invoke: Callable[[Connection, TrialCall], TrialCall],
) -> TrialCall:
    key = {**lease.calls(), "call_id": reservation.id}
    query = select(trial_calls).filter_by(**key)
    evidence: TrialCallEvidence = reservation.execution
    with engine.begin() as conn:
        batch = owned_batch(conn, lease, lock=True)
        exists = conn.execute(query).mappings().one_or_none() is not None
        if not exists:
            if batch["status"] == CANCELLING:
                raise ExecutionStopped("cancelled")
            role = conn.scalar(select(memberships.c.role).where(
                memberships.c.project_id == lease.project_id,
                memberships.c.subject == batch["submitted_by"],
            ).with_for_update(read=True))
            if role not in ("admin", "member"):
                raise ExecutionStopped("access_revoked")
            budget = Budget(batch["calls_used"], batch["reserved_micros"])
            budget.take(budget_limit, reservation.budget_micros)
            conn.execute(trial_calls.insert().values(
                **key, attempt_number=attempt, reservation=reservation.model_dump(mode="json"),
            ))
            conn.execute(trial_batches.update().where(*lease.batch()).values(
                calls_used=budget.calls, reserved_micros=budget.micros,
                lease_until=func.clock_timestamp() + LEASE_DURATION,
            ))

    # The local executor owns this call row, never the batch row. Cancellation can be
    # recorded while a call settles. Its receipt and any local effect commit together.
    with engine.begin() as conn:
        entry = conn.execute(query.with_for_update(of=trial_calls)).mappings().one()
        saved = TrialCall.model_validate(entry["reservation"])
        if saved.execution.request_sha256 != evidence.request_sha256:
            raise ManifestIntegrityError
        owned_batch(conn, lease, lock=False)
        if entry["result"] is not None:
            return _recorded_call(entry)
        result = _unknown_result(saved, state="unknown") if exists else invoke(conn, saved)
        data = result.model_dump(mode="json")
        conn.execute(trial_calls.update().filter_by(**key).values(
            result=data, result_sha256=snapshot_digest(data),
        ))
        return result


def budget_stop(reason: ExecutionStopReason | None) -> StopReason | None:
    return reason if reason in ("call_budget", "cost_budget") else None
