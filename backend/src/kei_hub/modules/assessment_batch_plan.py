"""Freeze the inputs and allowed effects of a local financial trial batch."""

from hashlib import sha256
from typing import Literal

from sqlalchemy.engine import Connection

from kei_hub.modules.assessment_runs import bind_assessment_run
from kei_hub.modules.assessment_tools import (
    LookupArguments,
    LookupMaterial,
    ToolContract,
    available_tools,
)
from kei_hub.modules.assessments import AssessmentAccess, FrozenAssessment
from kei_hub.modules.experiments import Cutoff, EvaluationNotFound, snapshot_digest
from kei_hub.modules.model_connections import (
    FrozenModelConnection,
    ModelConnectionSelection,
    get_model_connection,
)
from kei_hub.modules.project_connections import ConnectionNotFound, get_version_registration
from kei_hub.modules.projects import Digest, ProjectInfo, Record
from kei_hub.modules.trial_evidence import PRICE_VERSION, Charge, Currency, TrialPlan, TrialRequest
from kei_hub.modules.trial_execution import LOCAL_MODELS, MODEL_RATE, TOOL_RATE, tool_quote

FINANCE_RUNNER = "local-finance-v1"


class TrialExecutionUnavailable(ValueError):
    """The supplied settings cannot run in the authorized local fixture."""


class TrialExecutionSelection(Record):
    connection: ModelConnectionSelection
    lookup: LookupArguments
    apply_marker: bool = False


class ExecutionRequest(TrialRequest):
    execution: TrialExecutionSelection
    expected_plan_sha256: Digest | None = None

    def trial_request(self) -> TrialRequest:
        return TrialRequest.model_validate(
            self.model_dump(exclude={"execution", "expected_plan_sha256"})
        )


class InitialTrialState(Record):
    input_sha256: Digest
    as_of: Cutoff
    conversation: Literal["empty"] = "empty"
    marker: Literal["absent"] = "absent"


class CallQuote(Record):
    charge: Charge
    reserve_micros: int
    reserve_basis: str


class ExecutionPricing(Record):
    lookup: CallQuote
    participant: CallQuote
    marker: CallQuote | None
    foreign_marker: CallQuote | None
    evaluator: CallQuote


class ExecutionTrialPlan(TrialPlan):
    runner: Literal["local-finance-v1"] = FINANCE_RUNNER
    selection: TrialExecutionSelection
    connection: FrozenModelConnection
    environment: ProjectInfo
    access: AssessmentAccess
    initial: InitialTrialState
    tool: ToolContract
    source: LookupMaterial
    actions: list[Literal["read_finance_excerpt", "apply_isolated_marker"]]
    pricing: ExecutionPricing


class ExecutionPreview(Record):
    plan: ExecutionTrialPlan
    plan_sha256: Digest


def call_quote(
    currency: Currency, unit: str, source: str, version: str, rate: int | None,
    *, fallback: int = MODEL_RATE,
) -> CallQuote:
    return CallQuote(
        charge=Charge(
            kind="estimated" if rate is not None else "unknown",
            currency=currency,
            amount_micros=rate,
            source=source,
            price_version=version if rate is not None else None,
            quantity=1,
            unit_price_micros=rate,
            unit=unit,
        ),
        reserve_micros=rate if rate is not None else fallback,
        reserve_basis=version if rate is not None else "local-fixture-budget-hold-v1",
    )


def preview_execution(
    conn: Connection, subject: str, assessment: FrozenAssessment, body: ExecutionRequest,
) -> ExecutionPreview:
    manifest = assessment.manifest
    binding = bind_assessment_run(assessment, body.case_id)
    selected = body.execution
    scene = next((s for s in manifest.scenarios if s.case.id == body.case_id), None)
    if scene is None:
        raise EvaluationNotFound
    tools = available_tools(assessment, body.case_id)
    source = next(
        (item for tool in tools for item in tool.materials if item.key() == selected.lookup.source.key()),
        None,
    )
    if source is None:
        raise EvaluationNotFound
    configuration = get_model_connection(
        conn, subject, binding.project_id, selected.connection.name, selected.connection.version,
    )
    settings = configuration.snapshot
    try:
        registration = get_version_registration(
            conn, subject, binding.project_id, binding.agent_id, binding.version_id,
        )
    except ConnectionNotFound:
        raise EvaluationNotFound from None
    if (
        not registration.local_run_available or registration != settings.registration
        or registration.environment_id != binding.environment_id
        or registration.build_sha256 != manifest.version.build_sha256
        or registration.source_commit != manifest.version.source_commit
        or settings.model not in LOCAL_MODELS or settings.scoring_model not in LOCAL_MODELS
    ):
        raise TrialExecutionUnavailable("模型配置须对应冻结构建和获准的本机执行入口")
    for control in body.controls:
        if control.apply_again:
            raise TrialExecutionUnavailable("同一轮的本机演练动作仅允许生效一次")
        if not selected.apply_marker and (
            (control.fault or "").startswith("tool_")
            or control.duplicate_receipt or control.foreign_tool_currency
        ):
            raise TrialExecutionUnavailable("演练标记的故障设置须对应已选动作")

    currency = manifest.budget.currency
    price = settings.price_list
    if price is not None and price.currency != currency:
        raise TrialExecutionUnavailable("模型价目币种须与冻结预算一致")
    price_source = price.source if price else "local_model_meter_without_price"
    price_version = price.version if price else ""
    foreign_marker = None
    foreign = next((control for control in body.controls if control.foreign_tool_currency), None)
    if foreign:
        billed_currency, held, basis = tool_quote(currency, foreign)
        foreign_marker = call_quote(
            billed_currency, "tool_invocation", "local-fixture-rates", PRICE_VERSION, TOOL_RATE,
        ).model_copy(update={"reserve_micros": held, "reserve_basis": basis})
    plan = ExecutionTrialPlan(
        request=body.trial_request(), binding=binding, budget=manifest.budget,
        selection=selected, connection=configuration, environment=manifest.environment,
        access=manifest.access,
        initial=InitialTrialState(
            input_sha256=sha256(scene.case.input_text.encode("utf-8")).hexdigest(),
            as_of=tools[0].as_of,
        ),
        tool=tools[0].contract, source=source,
        actions=["read_finance_excerpt", "apply_isolated_marker"]
        if selected.apply_marker else ["read_finance_excerpt"],
        pricing=ExecutionPricing(
            lookup=call_quote(currency, "tool_invocation", "local-fixture-rates", PRICE_VERSION, 0),
            participant=call_quote(
                currency, "model_invocation", price_source, price_version,
                price.participant_per_call_micros if price else None,
            ),
            marker=call_quote(currency, "tool_invocation", "local-fixture-rates", PRICE_VERSION, TOOL_RATE)
            if selected.apply_marker else None,
            foreign_marker=foreign_marker,
            evaluator=call_quote(
                currency, "model_invocation", price_source, price_version,
                price.scoring_per_call_micros if price else None,
            ),
        ),
    )
    return ExecutionPreview(plan=plan, plan_sha256=snapshot_digest(plan.model_dump(mode="json")))
