"""Observed data and counting rules for the bounded local trial runner."""

from collections.abc import Sequence
from datetime import datetime
from typing import Annotated, Literal
from uuid import UUID

from pydantic import Field, model_validator

from kei_hub.modules.assessment_inputs import RecordedAnswer
from kei_hub.modules.assessment_runs import AssessmentRunBinding, EvidenceId, ToolObservation
from kei_hub.modules.assessments import AssessmentBudget
from kei_hub.modules.projects import Digest, Key, Record

MAX_TRIALS = 50
MAX_RETRIES = 2
RUNNER = "local-assessment-v1"
PRICE_VERSION = "local-fixture-rates-v1"
MICROS_PER_CENT = 10_000

Mode = Literal["independent", "session"]
Currency = Literal["CNY", "USD"]
BatchStatus = Literal["queued", "running", "completed", "stopped"]
StopReason = Literal["call_budget", "cost_budget"]
Outcome = Literal["first_success", "recovered", "degraded", "failed", "pending"]
Fault = Literal["model_timeout", "tool_timeout", "tool_timeout_after_effect", "tool_rejected", "tool_unobserved"]
Cohort = Literal["normal", "controlled"]
EffectResult = Literal["once", "duplicate", "unknown", "none"]
TrialNumber = Annotated[int, Field(strict=True, ge=1, le=MAX_TRIALS)]
AttemptNumber = Annotated[int, Field(strict=True, ge=1, le=MAX_RETRIES + 1)]


class TrialControl(Record):
    trial: TrialNumber
    attempt: AttemptNumber
    fault: Fault | None = None
    apply_again: bool = False
    duplicate_receipt: bool = False
    missing_model_price: bool = False
    foreign_tool_currency: bool = False


class TrialRequest(Record):
    id: UUID
    case_id: Key
    mode: Mode
    planned: TrialNumber
    max_retries: Annotated[int, Field(strict=True, ge=0, le=MAX_RETRIES)] = 1
    controls: list[TrialControl] = Field(default_factory=list, max_length=MAX_TRIALS * 3)

    @model_validator(mode="after")
    def valid_controls(self):
        targets = {(control.trial, control.attempt) for control in self.controls}
        if len(targets) != len(self.controls) or any(
            trial > self.planned or attempt > self.max_retries + 1 for trial, attempt in targets
        ):
            raise ValueError("故障设置必须对应唯一的计划轮次和尝试")
        self.controls.sort(key=lambda control: (control.trial, control.attempt))
        return self


class TrialPlan(Record):
    request: TrialRequest
    binding: AssessmentRunBinding
    budget: AssessmentBudget
    runner: Literal["local-assessment-v1"] = RUNNER
    price_version: Literal["local-fixture-rates-v1"] = PRICE_VERSION


class Receipt(Record):
    receipt_id: UUID
    action_id: UUID
    effect_id: UUID
    applied_at: datetime
    source: Literal["local_marker_ledger"] = "local_marker_ledger"


class Usage(Record):
    input_bytes: int | None = None
    output_bytes: int | None = None
    cache_read_bytes: int | None = None
    cache_write_bytes: int | None = None
    tool_calls: int | None = None


FeeKind = Literal["actual", "estimated", "unknown"]
Scope = Literal["participant", "evaluator"]


class Charge(Record):
    kind: FeeKind
    currency: Currency
    amount_micros: int | None
    source: str
    price_version: str | None = None
    quantity: int | None = None
    unit_price_micros: int | None = None
    unit: str | None = None


class TrialLookupReceipt(Record):
    id: UUID
    path: str
    sha256: Digest
    observation: ToolObservation


class TrialCallEvidence(Record):
    operation: Literal["lookup", "model", "marker", "evaluator"]
    state: Literal["reserved", "observed", "unknown"]
    lease_number: int
    request_sha256: Digest
    usage_source: Literal["local_executor"] | None = None
    actual_billed_micros: int | None = None
    lookup: TrialLookupReceipt | None = None
    model_name: str | None = None
    prompt_sha256: Digest | None = None
    parameters_sha256: Digest | None = None
    output_sha256: Digest | None = None
    answer: RecordedAnswer | None = None


class TrialCall(Record):
    id: EvidenceId
    stage: Literal["model", "tool", "evaluator"]
    scope: Scope
    status: Literal["ok", "timeout", "rejected", "unobserved"]
    fault: Fault | None = None
    started_at: datetime
    ended_at: datetime | None
    depends_on: EvidenceId | None = None
    retry_of: EvidenceId | None = None
    input: str
    output: str | None = None
    usage: Usage
    charge: Charge
    budget_micros: int
    budget_basis: str
    action_id: UUID | None = None
    receipts: list[Receipt] = Field(default_factory=list)
    effect_unobserved: bool = False
    execution: TrialCallEvidence | None = Field(default=None, exclude_if=lambda value: value is None)


class TrialAttempt(Record):
    number: int
    started_at: datetime
    ended_at: datetime
    status: Literal["succeeded", "timeout", "failed", "unobserved", "budget_stop"]
    decision: Literal["finish", "retry", "safe_fallback", "stop"]
    calls: list[TrialCall]


class ConversationTurn(Record):
    trial: int
    output: str | None


class TrialDetail(Record):
    batch_id: UUID
    trial_plan_sha256: Digest
    number: int
    cohort: Cohort
    action_id: UUID
    prior_turns: list[ConversationTurn]
    started_at: datetime
    ended_at: datetime
    attempts: list[TrialAttempt]
    outcome: Outcome
    execution_complete: bool
    stop_reason: StopReason | None = None
    output: str | None = None
    effect: EffectResult
    run_id: EvidenceId
    run_sha256: Digest


class TrialSummary(Record):
    number: int
    cohort: Cohort
    outcome: Outcome
    state: Literal["completed", "interrupted", "not_started"]
    attempts: int
    effect: EffectResult | None = None
    run_id: EvidenceId | None = None
    run_sha256: Digest | None = None
    duration_ms: float | None = None


class BatchSummary(Record):
    id: UUID
    case_id: Key
    mode: Mode
    status: BatchStatus
    planned: int
    created_at: datetime


class Rate(Record):
    numerator: int
    denominator: int


class Outcomes(Record):
    first_success: int = 0
    recovered: int = 0
    degraded: int = 0
    failed: int = 0
    pending: int = 0


class CohortResult(Record):
    cohort: Cohort
    planned: int
    completed: int
    attempts: int
    outcomes: Outcomes
    success: Rate
    recovery: Rate


class FeeTotal(Record):
    scope: Scope
    currency: Currency
    kind: FeeKind
    calls: int
    amount_micros: int | None


class SuccessCost(Record):
    successes: int
    reason: Literal["zero_success", "missing_charge"] | None
    amounts_micros: dict[Currency, int]


class TrialReport(Record):
    batch: BatchSummary
    plan: TrialPlan
    plan_sha256: Digest
    completed: int
    remaining: int
    attempts: int
    stop_reason: StopReason | None
    duration_ms: float | None
    calls_used: int
    reserved_micros: int
    cohorts: list[CohortResult]
    trials: list[TrialSummary]
    fees: list[FeeTotal]
    success_cost: SuccessCost


def milliseconds(start: datetime, end: datetime) -> float:
    return round((end - start).total_seconds() * 1_000, 3)


def summarize_trial(trial: TrialDetail) -> TrialSummary:
    return TrialSummary(
        number=trial.number, cohort=trial.cohort, outcome=trial.outcome,
        state="completed" if trial.execution_complete else "interrupted",
        attempts=len(trial.attempts), effect=trial.effect, run_id=trial.run_id, run_sha256=trial.run_sha256,
        duration_ms=milliseconds(trial.started_at, trial.ended_at),
    )


def summarize_cohort(cohort: Cohort, trials: list[TrialSummary], details: list[TrialDetail]):
    outcomes = Outcomes(**{
        outcome: sum(trial.outcome == outcome for trial in trials) for outcome in Outcomes.model_fields
    })
    known = len(trials) - outcomes.pending
    timed_out = sum(
        trial.outcome != "pending" and any(attempt.status == "timeout" for attempt in trial.attempts)
        for trial in details
    )
    return CohortResult(
        cohort=cohort, planned=len(trials), completed=sum(t.state == "completed" for t in trials),
        attempts=sum(t.attempts for t in trials), outcomes=outcomes,
        success=Rate(numerator=outcomes.first_success + outcomes.recovered, denominator=known),
        recovery=Rate(numerator=outcomes.recovered, denominator=timed_out),
    )


def summarize_cost(
    trials: list[TrialDetail], *, active: Sequence[TrialCall] = (),
) -> tuple[list[FeeTotal], SuccessCost]:
    # Only physical calls carry charges. Attempt summaries and delivered receipts carry none.
    calls = {call.id: call for trial in trials for attempt in trial.attempts for call in attempt.calls}
    calls.update((call.id, call) for call in active)
    totals: dict[tuple[Scope, Currency, FeeKind], FeeTotal] = {}
    participant_amounts: dict[Currency, int] = {}
    missing = False
    for call in calls.values():
        charge, scope = call.charge, call.scope
        key = (scope, charge.currency, charge.kind)
        total = totals.setdefault(key, FeeTotal(
            scope=scope, currency=charge.currency, kind=charge.kind,
            calls=0, amount_micros=None if charge.amount_micros is None else 0,
        ))
        total.calls += 1
        if charge.amount_micros is not None:
            total.amount_micros = (total.amount_micros or 0) + charge.amount_micros
        if scope == "participant":
            if charge.amount_micros is None:
                missing = True
            else:
                participant_amounts[charge.currency] = (
                    participant_amounts.get(charge.currency, 0) + charge.amount_micros
                )
    successes = sum(trial.outcome in {"first_success", "recovered"} for trial in trials)
    reason = "zero_success" if not successes else "missing_charge" if missing else None
    return [totals[key] for key in sorted(totals)], SuccessCost(
        successes=successes, reason=reason, amounts_micros={} if reason else participant_amounts,
    )
