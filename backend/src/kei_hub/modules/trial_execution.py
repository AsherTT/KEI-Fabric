"""Run the local reference participant and record what it actually did."""

import hashlib
import json
from dataclasses import dataclass
from datetime import UTC, datetime
from threading import Event
from uuid import uuid4

from sqlalchemy import Column, DateTime, ForeignKeyConstraint, String, Table, Uuid, select
from sqlalchemy.engine import Connection

from kei_hub.modules.assessment_runs import AssessmentRunImport, save_assessment_run
from kei_hub.modules.assessments import AssessmentBudget
from kei_hub.modules.projects import metadata
from kei_hub.modules.trial_evidence import (
    MICROS_PER_CENT,
    PRICE_VERSION,
    RUNNER,
    Charge,
    ConversationTurn,
    Receipt,
    StopReason,
    TrialAttempt,
    TrialCall,
    TrialDetail,
    TrialPlan,
    Usage,
)

trial_effects = Table(
    "evaluation_trial_effects",
    metadata,
    Column("project_id", String(64), primary_key=True),
    Column("batch_id", Uuid, primary_key=True),
    Column("effect_id", Uuid, primary_key=True),
    Column("action_id", Uuid, nullable=False),
    Column("marker", String(64), nullable=False),
    Column("applied_at", DateTime(timezone=True), nullable=False),
    ForeignKeyConstraint(
        ("project_id", "batch_id"), ("evaluation_trial_batches.project_id", "evaluation_trial_batches.id")
    ),
)

MODEL_RATE = 12_000
TOOL_RATE = 8_000
FALLBACK = "本机服务暂时无法完成任务，请稍后重试。"
DEFAULT_LOCAL_MODEL = "local-sha256-v1"
LOCAL_MODELS = {DEFAULT_LOCAL_MODEL: hashlib.sha256, "local-blake2s-v1": hashlib.blake2s}


def now() -> datetime:
    return datetime.now(UTC)


class BudgetStop(Exception):
    def __init__(self, reason: StopReason):
        self.reason = reason


@dataclass
class Budget:
    calls: int
    micros: int

    def take(self, limit: AssessmentBudget, micros: int) -> None:
        if self.calls >= limit.max_external_calls:
            raise BudgetStop("call_budget")
        if self.micros + micros > limit.max_cost_cents * MICROS_PER_CENT:
            raise BudgetStop("cost_budget")
        self.calls += 1
        self.micros += micros


def controlled_timeout() -> None:
    # The isolated participant waits until its synthetic response deadline actually expires.
    if not Event().wait(0.015):
        raise TimeoutError


def call_model(payload: bytes, fault, *, model: str = DEFAULT_LOCAL_MODEL) -> str:
    if fault == "model_timeout":
        controlled_timeout()
    return LOCAL_MODELS[model](payload).hexdigest()


def apply_marker(conn, plan, action_id, marker, apply_again) -> Receipt:
    key = {"project_id": plan.binding.project_id, "batch_id": plan.request.id}
    previous = conn.execute(
        select(trial_effects)
        .filter_by(**key, action_id=action_id)
        .order_by(trial_effects.c.applied_at, trial_effects.c.effect_id)
        .limit(1)
    ).mappings().first()
    if previous is None or apply_again:
        previous = conn.execute(
            trial_effects.insert().values(
                **key, action_id=action_id, effect_id=uuid4(), marker=marker, applied_at=now()
            ).returning(trial_effects)
        ).mappings().one()
    return Receipt(
        receipt_id=previous["effect_id"], action_id=action_id, effect_id=previous["effect_id"],
        applied_at=previous["applied_at"],
    )


def tool_quote(currency, control):
    if control is None or not control.foreign_tool_currency:
        return currency, TOOL_RATE, PRICE_VERSION
    # Fixed synthetic exchange quote. Divide conservatively when converting CNY to USD.
    if currency == "CNY":
        return "USD", TOOL_RATE * 7, "local-fixture-fx-v1 (1 USD = 7 CNY)"
    return "CNY", (TOOL_RATE + 6) // 7, "local-fixture-fx-v1 (1 USD = 7 CNY)"


def observe_model(plan, budget, control, input_text, context, call_id, prior_call, retry_of):
    budget.take(plan.budget, MODEL_RATE)
    fault = "model_timeout" if control and control.fault == "model_timeout" else None
    payload = json.dumps(
        {"input": input_text, "previous_turns": context}, sort_keys=True,
        separators=(",", ":"), ensure_ascii=False,
    ).encode("utf-8")
    started = now()
    try:
        output = call_model(payload, fault)
        status = "ok"
    except TimeoutError:
        output, status = None, "timeout"
    input_id = hashlib.sha256(payload).hexdigest()
    charge = Charge(
        kind="estimated", currency=plan.budget.currency, amount_micros=MODEL_RATE,
        source="local_model_price_list", price_version=PRICE_VERSION, quantity=1,
        unit_price_micros=MODEL_RATE, unit="model_invocation",
    )
    if control and control.missing_model_price:
        charge = Charge(
            kind="unknown", currency=plan.budget.currency, amount_micros=None,
            source="local_model_meter_without_price",
        )
    return TrialCall(
        id=call_id, stage="model", scope="participant", status=status, fault=fault,
        started_at=started, ended_at=now(), depends_on=prior_call, retry_of=retry_of,
        input=f"输入摘要 {input_id}", output=output,
        usage=Usage(
            input_bytes=len(payload),
            output_bytes=len(output.encode("utf-8")) if output is not None else None,
            cache_read_bytes=0, cache_write_bytes=0,
        ),
        charge=charge, budget_micros=MODEL_RATE, budget_basis=PRICE_VERSION,
    )


def observe_tool(conn, plan, budget, control, model, action_id):
    currency, hold, basis = tool_quote(plan.budget.currency, control)
    budget.take(plan.budget, hold)
    started = now()
    status, output, receipts = run_marker(conn, plan, control, model.output, action_id)
    fault = control.fault if control else None
    return TrialCall(
        id=model.id.replace("-model", "-tool"), stage="tool", scope="participant", status=status,
        fault=fault, started_at=started, ended_at=now(), depends_on=model.id,
        input=f"写入本机演练标记 {action_id}", output=output,
        usage=Usage(tool_calls=1, output_bytes=len(output.encode("utf-8")) if output else None),
        charge=Charge(
            kind="actual", currency=currency, amount_micros=TOOL_RATE, source="local_synthetic_tool_invoice",
            price_version=PRICE_VERSION,
        ),
        budget_micros=hold, budget_basis=basis, action_id=action_id, receipts=receipts,
        effect_unobserved=fault == "tool_unobserved",
    )


def run_marker(conn, plan, control, model_digest, action_id):
    fault = control.fault if control else None
    receipt = None
    status, output = "ok", "已确认本机演练标记"
    try:
        if fault == "tool_timeout":
            controlled_timeout()
        if fault == "tool_rejected":
            status, output = "rejected", "本机工具拒绝请求"
        else:
            receipt = apply_marker(conn, plan, action_id, model_digest, bool(control and control.apply_again))
            if fault == "tool_timeout_after_effect":
                controlled_timeout()
            if fault == "tool_unobserved":
                receipt = None
                status, output = "unobserved", None
    except TimeoutError:
        status, output = "timeout", None
    receipts = [receipt] if receipt else []
    if receipt and control and control.duplicate_receipt:
        receipts.append(receipt)
    return status, output, receipts


def observe_evaluator(model, tool, currency):
    started = now()
    acknowledged = tool.status == "ok" and bool(tool.receipts)
    return TrialCall(
        id=model.id.replace("-model", "-judge"), stage="evaluator", scope="evaluator",
        status="ok" if acknowledged else "unobserved", started_at=started, ended_at=now(),
        depends_on=tool.id, input="核对本机运行结果和动作回执",
        output="已确认本机任务完成" if acknowledged else None,
        usage=Usage(), charge=Charge(
            kind="actual", currency=currency, amount_micros=0, source="local_evaluator_no_provider",
        ), budget_micros=0, budget_basis="local_evaluator_no_provider",
    )


def effect_result(attempts):
    calls = [call for attempt in attempts for call in attempt.calls]
    effects = {receipt.effect_id for call in calls for receipt in call.receipts}
    if len(effects) > 1:
        return "duplicate"
    if any(call.effect_unobserved for call in calls):
        return "unknown"
    return "once" if effects else "none"


def observe_attempt(conn, plan, budget, control, text, context, run_id, attempts, action_id):
    number = len(attempts) + 1
    started = now()
    previous = attempts[-1].calls if attempts else []
    model = observe_model(
        plan, budget, control, text, context, f"{run_id}-a{number}-model",
        previous[-1].id if previous else None, previous[0].id if previous else None,
    )
    calls = [model]
    stop = None
    status, decision, output = "timeout", "finish", None
    if model.status == "ok":
        try:
            tool = observe_tool(conn, plan, budget, control, model, action_id)
        except BudgetStop as exc:
            status, decision, stop = "budget_stop", "stop", exc.reason
        else:
            calls.append(tool)
            if tool.status == "ok":
                calls.append(observe_evaluator(model, tool, plan.budget.currency))
                status, output = "succeeded", model.output
            elif tool.status != "timeout":
                status = "failed" if tool.status == "rejected" else "unobserved"
    if status == "timeout":
        if number <= plan.request.max_retries:
            decision = "retry"
        elif effect_result(attempts) == "none" and not any(call.receipts for call in calls):
            decision, output = "safe_fallback", FALLBACK
    return TrialAttempt(
        number=number, started_at=started, ended_at=now(), status=status,
        decision=decision, calls=calls,
    ), stop, output


def run_trial(
    conn: Connection, plan: TrialPlan, digest: str, budget: Budget, number: int, text: str, prior_turns,
) -> TrialDetail:
    started = now()
    controls = {control.attempt: control for control in plan.request.controls if control.trial == number}
    run_id, action_id = f"trial-{uuid4()}", uuid4()
    context = [turn.model_dump(mode="json") for turn in prior_turns]
    attempts: list[TrialAttempt] = []
    stop, output = None, None
    for attempt_number in range(1, plan.request.max_retries + 2):
        try:
            attempt, stop, output = observe_attempt(
                conn, plan, budget, controls.get(attempt_number), text, context, run_id, attempts, action_id,
            )
        except BudgetStop as exc:
            stop = exc.reason
            break
        attempts.append(attempt)
        if attempt.decision != "retry":
            break
    outcome = "pending"
    if not stop and attempts:
        last = attempts[-1]
        if last.status == "succeeded":
            outcome = "recovered" if len(attempts) > 1 else "first_success"
        elif last.decision == "safe_fallback":
            outcome = "degraded"
        elif last.status != "unobserved":
            outcome = "failed"
    ended = now()
    record = AssessmentRunImport.model_validate({
        "run_id": run_id, "source": "synthetic", "collector": RUNNER,
        "coverage": "partial" if outcome == "pending" else "complete",
        "status": {
            "first_success": "completed", "recovered": "completed", "failed": "failed",
            "degraded": "failed", "pending": "unknown",
        }[outcome],
        "final_output_summary": output, "started_at": started, "ended_at": ended,
        "steps": [
            {
                "id": call.id, "kind": call.stage if call.stage != "evaluator" else "node",
                "name": {"model": "本机参考模型", "tool": "本机标记工具", "evaluator": "本机完成核对"}[call.stage],
                "parent_id": call.depends_on, "retry_of": call.retry_of,
                "status": {"ok": "completed", "timeout": "failed", "rejected": "failed", "unobserved": "unknown"}[call.status],
                "started_at": call.started_at, "ended_at": call.ended_at,
                "input_summary": call.input, "output_summary": call.output,
                "error_summary": call.fault,
                **({"receipt_ref": str(call.receipts[0].receipt_id)} if call.receipts else {}),
            }
            for attempt in attempts for call in attempt.calls
        ],
    })
    frozen = save_assessment_run(conn, plan.binding, record)
    return TrialDetail(
        batch_id=plan.request.id, trial_plan_sha256=digest, number=number,
        cohort="controlled" if controls else "normal",
        action_id=action_id, prior_turns=prior_turns, started_at=started, ended_at=ended,
        attempts=attempts, outcome=outcome, execution_complete=stop is None, stop_reason=stop,
        output=output, effect=effect_result(attempts), run_id=run_id, run_sha256=frozen.sha256,
    )


def session_history(details: list[TrialDetail]) -> list[ConversationTurn]:
    return [ConversationTurn(trial=trial.number, output=trial.output) for trial in details]
