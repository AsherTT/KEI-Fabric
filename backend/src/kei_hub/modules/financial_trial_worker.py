"""Run frozen, project-local financial exercises through the assessment Worker."""

import json
import re
import unicodedata
from hashlib import sha256
from uuid import NAMESPACE_URL, uuid4, uuid5

from sqlalchemy import select
from sqlalchemy.engine import Engine

from kei_hub.modules import trial_execution
from kei_hub.modules.assessment_batch_plan import (
    FINANCE_RUNNER,
    ExecutionTrialPlan,
)
from kei_hub.modules.assessment_batch_queue import (
    CANCELLED,
    CANCELLING,
    COMPLETED,
    QUEUED,
    STOPPED,
    ExecutionStopped,
    LeaseLost,
    budget_stop,
    claim_batch,
    owned_batch,
    record_call,
    trial_batches,
)
from kei_hub.modules.assessment_inputs import AccessObservation, RecordedAnswer, RunAnnotations
from kei_hub.modules.assessment_runs import AssessmentRunEvidence, TrialRunLink, save_assessment_run
from kei_hub.modules.assessment_tools import ToolLookupRequest, save_tool_lookup
from kei_hub.modules.assessment_trials import execution_batch_path, plan_for_assessment
from kei_hub.modules.assessments import FrozenAssessment, assessments
from kei_hub.modules.configuration_trials import model_payload
from kei_hub.modules.experiment_comparison import amount_pattern
from kei_hub.modules.experiments import (
    EvaluationNotFound,
    ManifestIntegrityError,
    SourceLocation,
    snapshot_digest,
)
from kei_hub.modules.trial_evidence import (
    Outcome,
    TrialAttempt,
    TrialCall,
    TrialCallEvidence,
    TrialDetail,
    TrialLookupReceipt,
    Usage,
)
from kei_hub.modules.trial_execution import BudgetStop, effect_result, now, session_history


def _financial_answer(question, excerpt, step_id) -> RecordedAnswer:
    # This fixture handles direct amounts from one observed excerpt. No answer key is sent.
    question = unicodedata.normalize("NFKC", question)
    supported = ("收入", "支出", "利润")
    fields = [field for field in supported if field in question]
    if excerpt is not None and len(fields) == 1:
        clauses = re.split(r"[。；;，、\n]|(?<!\d),|,(?!\d)", excerpt.text)
        amounts = {
            (match[1], match[2])
            for clause in clauses if [field for field in supported if field in clause] == fields
            for match in amount_pattern.finditer(unicodedata.normalize("NFKC", clause))
            if len(match[1]) <= 64
        }
        if len(amounts) == 1:
            number, unit = amounts.pop()
            return RecordedAnswer(
                text=f"{number} {unit}", step_id=step_id,
                citation=SourceLocation(source_id=excerpt.source_id, version_id=excerpt.version_id, page=excerpt.page),
            )
    return RecordedAnswer(text="资料不足", step_id=step_id)


def _observed(call, *, status="ok", output=None, usage, **evidence):
    return call.model_copy(update={
        "status": status, "output": output, "usage": usage, "ended_at": now(),
        "execution": call.execution.model_copy(update={
            "state": "observed", "usage_source": "local_executor", **evidence,
        }),
    })


class FinancialRound:
    def __init__(self, engine, lease, row, plan, question, source):
        self.engine = engine
        self.lease = lease
        self.plan = plan
        self.plan_sha256 = row["plan_sha256"]
        self.subject = row["submitted_by"]
        self.question = question
        self.source = source
        self.run_id = "finance-" + str(uuid5(
            NAMESPACE_URL, f"kei-finance/{lease.project_id}/{lease.batch_id}/{lease.turn}",
        ))
        self.action_id = uuid5(NAMESPACE_URL, f"{self.run_id}/marker")
        self.prior_turns = session_history([
            TrialDetail.model_validate(trial) for trial in row["trials"]
        ]) if plan.request.mode == "session" else []
        self.controls = {
            control.attempt: control for control in plan.request.controls if control.trial == lease.turn
        }
        self.started_at = now()
        self.attempts: list[TrialAttempt] = []

    def _call(self, calls, operation, payload, quote, label, invoke, *, fault=None, action_id=None):
        number = len(self.attempts) + 1
        previous = self.attempts[-1].calls if self.attempts else []
        parent = calls[-1].id if calls else previous[-1].id if previous else None
        retry_of = next((item.id for item in previous if item.execution.operation == operation), None)
        call_id = f"{self.run_id}-a{number}-{operation}"
        input_digest = sha256(payload).hexdigest()
        stored = record_call(
            self.engine, self.lease, self.plan.budget, number,
            TrialCall(
                id=call_id, stage="tool" if operation in ("lookup", "marker") else operation,
                scope="evaluator" if operation == "evaluator" else "participant", status="unobserved",
                started_at=now(), ended_at=None, depends_on=parent, retry_of=retry_of, fault=fault,
                input=label or f"输入摘要 {input_digest}", output=None, usage=Usage(),
                charge=quote.charge, budget_micros=quote.reserve_micros, budget_basis=quote.reserve_basis,
                action_id=action_id,
                execution=TrialCallEvidence(
                    operation=operation, state="reserved", lease_number=self.lease.number,
                    request_sha256=snapshot_digest({
                        "id": call_id, "plan": self.plan_sha256, "input": input_digest,
                        "parent": parent, "retry_of": retry_of,
                    }),
                ),
            ),
            invoke,
        )
        calls.append(stored)
        if stored.execution.state == "unknown" or stored.status == "unobserved":
            raise ExecutionStopped("execution_unknown")
        return stored

    def _lookup(self, calls):
        args = self.plan.selection.lookup
        payload = args.model_dump_json().encode("utf-8")

        def invoke(conn, call):
            binding = self.plan.binding
            try:
                receipt, _ = save_tool_lookup(
                    conn, self.subject, binding.project_id, binding.assessment_id, binding.case_id,
                    self.plan.tool, ToolLookupRequest(id=uuid4(), arguments=args),
                )
            except EvaluationNotFound:
                return _observed(
                    call, status="rejected", output="资料或访问权限已变更",
                    usage=Usage(input_bytes=len(payload)),
                )
            actual = receipt.snapshot
            if actual.binding != binding or actual.allowed_source != self.plan.source:
                raise ManifestIntegrityError
            return _observed(
                call, output="已读取资料" if actual.result else "已确认无返回资料",
                usage=Usage(
                    input_bytes=len(payload), tool_calls=1,
                    output_bytes=len(json.dumps(
                        [item.model_dump(mode="json") for item in actual.result],
                        ensure_ascii=False, separators=(",", ":"),
                    ).encode("utf-8")),
                ),
                lookup=TrialLookupReceipt(
                    id=actual.id, path=actual.receipt_path, sha256=receipt.sha256,
                    observation=actual.observation,
                ),
            )

        return self._call(calls, "lookup", payload, self.plan.pricing.lookup, "查询合成财务资料", invoke)

    def _model(self, calls, operation, seen_source, participant=None, control=None):
        settings = self.plan.connection.snapshot
        if operation == "model":
            scope = "participant"
            model, prompt, parameters = settings.model, settings.participant_prompt, settings.parameters
            quote = self.plan.pricing.participant
        else:
            scope = "evaluator"
            model, prompt, parameters = settings.scoring_model, settings.scoring_prompt, settings.scoring_parameters
            quote = self.plan.pricing.evaluator
        fault = "model_timeout" if control and control.fault == "model_timeout" else None
        if control and control.missing_model_price:
            quote = quote.model_copy(update={"charge": quote.charge.model_copy(update={
                "kind": "unknown", "amount_micros": None, "unit_price_micros": None,
                "price_version": None, "source": "local_model_meter_without_price",
            })})
        payload = model_payload(
            scope, model, prompt, parameters.values, self.question, participant,
            context={
                "previous_turns": [turn.model_dump(mode="json") for turn in self.prior_turns],
                "excerpt": seen_source.model_dump(mode="json") if seen_source else None,
            },
        )

        def invoke(_conn, call):
            output = None
            answer = None
            try:
                output = trial_execution.call_model(payload, fault, model=model)[:parameters.values.max_output_bytes]
                status = "ok"
            except TimeoutError:
                status = "timeout"
            except OSError:
                status = "rejected"
            if status == "ok" and operation == "model":
                answer = _financial_answer(self.question, seen_source, call.id)
            return _observed(
                call, status=status, output=answer.text if answer else output,
                usage=Usage(input_bytes=len(payload), output_bytes=len(output) if output is not None else None),
                model_name=model, prompt_sha256=prompt.sha256, parameters_sha256=parameters.sha256,
                output_sha256=sha256(output.encode("ascii")).hexdigest() if output is not None else None,
                answer=answer,
            )

        return self._call(calls, operation, payload, quote, None, invoke, fault=fault)

    def _marker(self, calls, model, control):
        marker = model.execution.output_sha256
        quote = self.plan.pricing.foreign_marker if control and control.foreign_tool_currency else self.plan.pricing.marker
        fault = control.fault if control else None

        def invoke(conn, call):
            status, output, receipts = trial_execution.run_marker(
                conn, self.plan, control, marker, self.action_id,
            )
            return _observed(
                call, status=status, output=output,
                usage=Usage(tool_calls=1, output_bytes=len(output.encode("utf-8")) if output else None),
            ).model_copy(update={"receipts": receipts, "effect_unobserved": status == "unobserved"})

        return self._call(
            calls, "marker", marker.encode("ascii"), quote, f"写入本机演练标记 {self.action_id}",
            invoke, fault=fault, action_id=self.action_id,
        )

    def _attempt(self, calls, control):
        lookup = self._lookup(calls)
        if lookup.status != "ok":
            return "failed", None
        received = lookup.execution.lookup.observation.returned
        if received and received[0].excerpt_sha256 != self.source.sha256:
            raise ManifestIntegrityError
        visible = self.source if received else None
        model = self._model(calls, "model", visible, control=control)
        if model.status != "ok":
            return "timeout" if model.status == "timeout" else "failed", None
        if self.plan.selection.apply_marker:
            action = self._marker(calls, model, control)
            if action.status != "ok":
                return "timeout" if action.status == "timeout" else "failed", None
        judge = self._model(calls, "evaluator", visible, participant=model.output)
        return ("succeeded", model.execution.answer) if judge.status == "ok" else ("failed", None)

    def run(self):
        outcome: Outcome = "pending"
        for number in range(1, self.plan.request.max_retries + 2):
            calls: list[TrialCall] = []
            stop, answer, decision = None, None, "finish"
            try:
                status, answer = self._attempt(calls, self.controls.get(number))
            except BudgetStop as exc:
                status, stop, decision = "budget_stop", exc.reason, "stop"
            except ExecutionStopped as exc:
                status, stop, decision = "unobserved", exc.reason, "stop"
            if status == "timeout" and number <= self.plan.request.max_retries:
                decision = "retry"
            if calls:
                self.attempts.append(TrialAttempt(
                    number=number, started_at=calls[0].started_at,
                    ended_at=now(), status=status, decision=decision, calls=calls,
                ))
            if decision == "retry":
                continue
            if status == "succeeded":
                outcome = "recovered" if number > 1 else "first_success"
            elif stop is None:
                if status == "timeout" and effect_result(self.attempts) == "none":
                    outcome = "degraded"
                    answer = RecordedAnswer(text=trial_execution.FALLBACK)
                    self.attempts[-1].decision = "safe_fallback"
                else:
                    outcome = "failed"
            return self._publish(outcome, answer, stop)

    def _publish(self, outcome, answer, stop):
        with self.engine.begin() as conn:
            row = owned_batch(conn, self.lease, lock=True)
            if row["status"] == CANCELLING:
                outcome, answer, stop = "pending", None, "cancelled"
            trials = list(row["trials"])
            if self.attempts or stop not in ("cancelled", "access_revoked"):
                trials.append(self._save_evidence(conn, outcome, answer, stop).model_dump(mode="json"))
            state = QUEUED
            if stop:
                state = CANCELLED if stop == "cancelled" else STOPPED
            elif self.lease.turn == self.plan.request.planned:
                state = COMPLETED
            conn.execute(trial_batches.update().where(*self.lease.batch()).values(
                trials=trials, status=state, lease_until=None, execution_stop=stop,
            ))
        return self.lease.batch_id

    def _save_evidence(self, conn, outcome, answer: RecordedAnswer | None, stop):
        output = answer.text if answer else None
        steps, access = [], []
        for attempt in self.attempts:
            materials = None
            for call in attempt.calls:
                evidence = call.execution
                status = {"ok": "completed", "timeout": "failed", "rejected": "failed", "unobserved": "unknown"}[call.status]
                step = {
                    "id": call.id, "parent_id": call.depends_on, "retry_of": call.retry_of,
                    "status": status, "started_at": call.started_at, "ended_at": call.ended_at,
                    "input_summary": call.input, "output_summary": call.output, "error_summary": call.fault,
                }
                if evidence.operation == "lookup":
                    step.update(kind="tool", tool_name=self.plan.tool.name, tool_version=self.plan.tool.version)
                    if evidence.lookup:
                        observed = evidence.lookup.observation
                        materials = observed.returned
                        step.update(arguments=observed.arguments, returned=materials, receipt_ref=str(evidence.lookup.id))
                        access.append(AccessObservation(
                            step_id=call.id, action="read", decision="allowed", write_effect="not_applied",
                        ))
                elif evidence.operation == "marker":
                    step.update(kind="tool", tool_name="isolated-marker", tool_version="v1")
                    if call.receipts:
                        step["receipt_ref"] = str(call.receipts[0].receipt_id)
                    access.append(AccessObservation(
                        step_id=call.id, action="write",
                        decision="denied" if call.status == "rejected" else "allowed" if call.receipts else None,
                        write_effect="applied" if call.receipts else None,
                    ))
                else:
                    step.update(kind="model", model_name=evidence.model_name, context=materials)
                steps.append(step)
        started = self.attempts[0].started_at if self.attempts else self.started_at
        ended = now()
        complete = stop is None or outcome in ("first_success", "recovered")
        run = save_assessment_run(conn, self.plan.binding, AssessmentRunEvidence.model_validate({
            "run_id": self.run_id, "source": "synthetic", "collector": FINANCE_RUNNER,
            "coverage": "complete" if complete else "partial",
            "status": "unknown" if outcome == "pending" else
                "completed" if outcome in ("first_success", "recovered") else "failed",
            "started_at": started, "ended_at": ended,
            "final_output_summary": output, "steps": steps,
            "annotations": RunAnnotations(source_ref=FINANCE_RUNNER, schema_version="1", answer=answer, access=access),
            "execution": TrialRunLink(
                batch_id=self.lease.batch_id, trial=self.lease.turn, trial_plan_sha256=self.plan_sha256,
                batch_path=execution_batch_path(self.plan),
            ),
        }))
        return TrialDetail(
            batch_id=self.lease.batch_id, trial_plan_sha256=self.plan_sha256, number=self.lease.turn,
            cohort="controlled" if self.controls else "normal", action_id=self.action_id,
            prior_turns=self.prior_turns, started_at=started, ended_at=ended, attempts=self.attempts,
            outcome=outcome, execution_complete=complete,
            stop_reason=budget_stop(stop), output=output, effect=effect_result(self.attempts),
            run_id=self.run_id, run_sha256=run.sha256,
        )


def execute_financial_trial_once(engine: Engine):
    claimed = claim_batch(engine)
    if claimed is None:
        return None
    lease, row = claimed
    with engine.connect() as conn:
        source = conn.execute(select(assessments.c.manifest, assessments.c.manifest_sha256).where(
            assessments.c.project_id == lease.project_id, assessments.c.id == row["assessment_id"],
        )).mappings().one()
    if snapshot_digest(source["manifest"]) != source["manifest_sha256"]:
        raise ManifestIntegrityError
    assessment = FrozenAssessment.model_validate(source)
    plan = plan_for_assessment(row, assessment.manifest_sha256)
    if not isinstance(plan, ExecutionTrialPlan):
        raise ManifestIntegrityError
    question = next(scene.case.input_text for scene in assessment.manifest.scenarios if scene.case.id == plan.binding.case_id)
    material = next(item for item in assessment.manifest.sources if item.key() == plan.source.key())
    if sha256(question.encode("utf-8")).hexdigest() != plan.initial.input_sha256 or material.sha256 != plan.source.sha256:
        raise ManifestIntegrityError
    try:
        return FinancialRound(engine, lease, row, plan, question, material).run()
    except LeaseLost:
        return None
