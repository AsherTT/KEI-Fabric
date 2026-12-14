"""Frozen inputs and deterministic deltas for a multi-version scenario comparison."""

from collections import Counter, defaultdict
from typing import Annotated, Literal
from uuid import UUID

from pydantic import Field, model_validator

from kei_hub.modules.assessment_inputs import EvidenceId
from kei_hub.modules.calibration_scoring import CalibrationStandard
from kei_hub.modules.projects import Digest, Key, Record
from kei_hub.modules.scenario_library import Revision
from kei_hub.modules.scenario_scoring import ScoreStatus
from kei_hub.modules.trial_evidence import Currency, FeeKind, Outcome, Scope

Condition = Literal[
    "build", "model", "prompt", "parameters", "input", "as_of", "initial_state", "scenario",
    "rules", "scorer", "data", "collector", "tools", "environment", "permissions",
    "trial_design", "price_list",
]
Mode = Literal["single", "independent", "session"]
Comparability = Literal["comparable", "limited", "incomparable"]
Transition = Literal["critical_regression", "regression", "fix", "unchanged", "pending", "incomparable"]


class PublishedComparisonStandard(Record):
    kind: Literal["published"]
    version: Revision


class CalibratedComparisonStandard(Record):
    kind: Literal["calibrated"]
    calibration_id: UUID


StandardSelection = Annotated[
    PublishedComparisonStandard | CalibratedComparisonStandard, Field(discriminator="kind"),
]


class CompareReportSource(Record):
    kind: Literal["report"]
    report_id: UUID


class CompareBatchSource(Record):
    kind: Literal["batch"]
    assessment_id: UUID
    batch_id: UUID


CaseSource = Annotated[CompareReportSource | CompareBatchSource, Field(discriminator="kind")]


class ComparisonVariantRequest(Record):
    id: Key
    standard: StandardSelection
    cases: Annotated[dict[Key, CaseSource], Field(max_length=20)]


class ScenarioComparisonRequest(Record):
    scenario_id: UUID
    baseline: ComparisonVariantRequest
    candidates: Annotated[list[ComparisonVariantRequest], Field(min_length=2, max_length=5)]
    allowed_changes: Annotated[list[Condition], Field(max_length=17)] = Field(default_factory=list)

    @model_validator(mode="after")
    def validate_scope(self):
        variants = [self.baseline, *self.candidates]
        if len({variant.id for variant in variants}) != len(variants):
            raise ValueError("比较中的版本编号须互不相同")
        if not self.baseline.cases or any(
            not variant.cases.keys() <= self.baseline.cases.keys() for variant in self.candidates
        ):
            raise ValueError("基线须明确题目范围，候选只能选择这些题目")
        if len(set(self.allowed_changes)) != len(self.allowed_changes):
            raise ValueError("允许变更项不能重复")
        self.allowed_changes.sort()
        return self


class ConditionStamp(Record):
    sha256: Digest | None
    basis: Literal["frozen", "registered", "observed", "unavailable"]
    facts: dict[str, str | int | bool | None] = Field(default_factory=dict)


class ComparisonReevaluation(Record):
    standard_path: str
    run_path: str
    step_ids: list[EvidenceId]


class ComparisonCheckResult(Record):
    id: str
    status: ScoreStatus
    reason: str
    critical: bool
    required: bool
    evidence_path: str | None
    reevaluation: ComparisonReevaluation | None = Field(
        default=None, exclude_if=lambda value: value is None,
        description="Selected standard and original trace for the verdict recalculated in this comparison.",
    )


class ComparisonAttempt(Record):
    number: int
    status: str
    recorded_id: EvidenceId | None = None
    duration_ms: float | None
    call_ids: list[EvidenceId]
    retries: dict[EvidenceId, EvidenceId]


class ComparisonRound(Record):
    number: int
    status: ScoreStatus
    checks: list[ComparisonCheckResult]
    run_id: EvidenceId | None = None
    run_sha256: Digest | None = None
    run_path: str | None = None
    diagnostics_path: str | None = None
    trial_path: str | None = None
    trial_number: int | None = None
    result_scorer: str | None = None
    diagnostic_scorer: str | None = None
    attempts: list[ComparisonAttempt] = Field(default_factory=list)
    execution_outcome: Outcome | None = None
    prior_turns_sha256: Digest | None = None
    prior_turns: int | None = None
    duration_ms: float | None = None
    collector: ConditionStamp | None = None
    reason: str | None = None


class ComparisonFee(Record):
    scope: Scope
    currency: Currency
    kind: FeeKind
    source: str
    price_version: str | None
    billing_basis: Literal["local_fixture"]
    amount_micros: int | None
    calls: int


class Counts(Record):
    planned: int
    judged: int
    passed: int
    failed: int
    pending: int


def counts(statuses) -> Counts:
    totals = Counter(statuses)
    return Counts(
        planned=sum(totals.values()), judged=totals["passed"] + totals["failed"],
        passed=totals["passed"], failed=totals["failed"], pending=totals["pending"],
    )


class IndependentSuccess(Record):
    k: int
    rounds: Counts
    pass_at_k: ScoreStatus
    pass_all_k: ScoreStatus


def independent_success(mode, rounds) -> IndependentSuccess | None:
    if mode != "independent" or not rounds or any(item.prior_turns for item in rounds):
        return None
    total = counts(item.status for item in rounds)
    return IndependentSuccess(
        k=len(rounds), rounds=total,
        pass_at_k="passed" if total.passed else "pending" if total.pending else "failed",
        pass_all_k="failed" if total.failed else "pending" if total.pending else "passed",
    )


class CheckCountsInComparison(Record):
    id: str
    counts: Counts


class IndependentAggregate(Record):
    k: int
    pass_at_k: Counts
    pass_all_k: Counts


class ComparedCase(Record):
    case_id: Key
    source: CaseSource | None
    mode: Mode
    plan_path: str | None
    report_path: str | None
    report_sha256: Digest | None
    batch_path: str | None
    batch_plan_sha256: Digest | None
    conditions: dict[Condition, ConditionStamp]
    rounds: list[ComparisonRound]
    counts: Counts
    checks: list[CheckCountsInComparison]
    independent: IndependentSuccess | None
    elapsed_ms: float | None
    fees: list[ComparisonFee]
    fee_state: Literal["known", "partial", "unknown"]


class ComparedVariant(Record):
    id: Key
    agent_id: Key | None
    agent_version_id: Key | None
    standard: CalibrationStandard
    standard_path: str
    calibration_id: UUID | None
    cases: list[ComparedCase]
    counts: Counts
    independent_by_k: list[IndependentAggregate]
    known_elapsed_ms: float | None
    timed_cases: int
    fees: list[ComparisonFee]
    fee_state: Literal["known", "partial", "unknown"]


class ConditionDifference(Record):
    field: Condition
    baseline: ConditionStamp | None
    candidate: ConditionStamp | None
    disposition: Literal["allowed", "unexpected", "unverified"]
    reason: str
    round: int | None = None


class ChangeCounts(Record):
    critical_regressions: int
    regressions: int
    fixes: int
    unchanged: int
    pending: int
    incomparable: int


def transitions(values) -> ChangeCounts:
    total = Counter(values)
    return ChangeCounts(
        critical_regressions=total["critical_regression"],
        regressions=total["critical_regression"] + total["regression"], fixes=total["fix"],
        unchanged=total["unchanged"], pending=total["pending"], incomparable=total["incomparable"],
    )


class CheckDelta(Record):
    round: int
    status: Transition
    baseline: ComparisonCheckResult | None
    candidate: ComparisonCheckResult | None


class ComparedCheckDelta(Record):
    id: str
    counts: ChangeCounts
    rounds: list[CheckDelta]


class CaseDelta(Record):
    case_id: Key
    comparability: Comparability
    differences: list[ConditionDifference]
    counts: ChangeCounts
    checks: list[ComparedCheckDelta]


class VariantDelta(Record):
    candidate_id: Key
    comparability: Comparability
    counts: ChangeCounts
    cases: list[CaseDelta]


CONDITION_LABELS: dict[Condition, str] = {
    "build": "Agent 版本或构建", "model": "模型配置", "prompt": "提示词", "parameters": "参数",
    "input": "题目输入", "as_of": "业务截点", "initial_state": "初态", "scenario": "场景版本",
    "rules": "冻结规则", "scorer": "评分器", "data": "资料版本或摘要", "collector": "采集口径",
    "tools": "工具版本或设置", "environment": "运行环境", "permissions": "权限声明",
    "trial_design": "轮次模式、额度、重试或控制设置", "price_list": "价目来源",
}


def condition_difference(field, left, right, allowed, *, round_number=None):
    if left and right and left.sha256 is not None and left.sha256 == right.sha256:
        return None
    if not left or not right or left.sha256 is None or right.sha256 is None:
        disposition, detail = "unverified", "至少一侧缺少可核对记录"
    elif field in allowed:
        disposition, detail = "allowed", "存在已声明的变更"
    else:
        disposition, detail = "unexpected", "存在未声明的变更"
    return ConditionDifference(
        field=field, baseline=left, candidate=right, disposition=disposition,
        reason=f"{CONDITION_LABELS[field]}{detail}。", round=round_number,
    )


def comparability(differences) -> Comparability:
    if any(item.disposition == "unexpected" for item in differences):
        return "incomparable"
    if any(item.disposition == "unverified" for item in differences):
        return "limited"
    return "comparable"


def check_transition(before, after, scope: Comparability) -> Transition:
    if scope == "incomparable":
        return "incomparable"
    if before is None or after is None or "pending" in (before.status, after.status):
        return "pending"
    if before.status == after.status:
        return "unchanged"
    if before.status == "failed":
        return "fix"
    return "critical_regression" if before.critical or after.critical else "regression"


def case_delta(left, right, allowed):
    differences = [
        change for field in CONDITION_LABELS
        if (change := condition_difference(
            field, left.conditions.get(field), right.conditions.get(field), allowed,
        )) is not None
    ]
    scope = comparability(differences)
    if left.mode != right.mode or len(left.rounds) != len(right.rounds):
        scope = "incomparable"
        if not any(item.field == "trial_design" and item.disposition == "unexpected" for item in differences):
            differences.append(ConditionDifference(
                field="trial_design", baseline=left.conditions.get("trial_design"),
                candidate=right.conditions.get("trial_design"), disposition="unexpected",
                reason="轮次模式或计划数不同，无法逐轮对齐。",
            ))
    left_rounds = {item.number: item for item in left.rounds}
    right_rounds = {item.number: item for item in right.rounds}
    checks = defaultdict(list)
    for number in sorted(left_rounds.keys() | right_rounds.keys()):
        first, second = left_rounds.get(number), right_rounds.get(number)
        specific = []
        if first and second and first.collector and second.collector:
            specific.append(condition_difference(
                "collector", first.collector, second.collector, allowed, round_number=number,
            ))
        if first and second and left.mode == right.mode == "session":
            specific.append(condition_difference(
                "initial_state", ConditionStamp(sha256=first.prior_turns_sha256, basis="observed"),
                ConditionStamp(sha256=second.prior_turns_sha256, basis="observed"),
                allowed, round_number=number,
            ))
        round_changes = [item for item in specific if item is not None]
        differences.extend(round_changes)
        round_scope = scope if scope == "incomparable" else comparability(round_changes)
        before = {check.id: check for check in first.checks} if first else {}
        after = {check.id: check for check in second.checks} if second else {}
        for identifier in sorted(before.keys() | after.keys()):
            previous, current = before.get(identifier), after.get(identifier)
            checks[identifier].append(CheckDelta(
                round=number, baseline=previous, candidate=current,
                status=check_transition(previous, current, round_scope),
            ))
    return CaseDelta(
        case_id=left.case_id, comparability="incomparable" if scope == "incomparable" else comparability(differences),
        differences=differences,
        counts=transitions(row.status for rows in checks.values() for row in rows),
        checks=[
            ComparedCheckDelta(id=identifier, counts=transitions(row.status for row in rows), rounds=rows)
            for identifier, rows in sorted(checks.items())
        ],
    )


def compare_variants(baseline, candidate, allowed) -> VariantDelta:
    cases = [case_delta(left, right, allowed)
             for left, right in zip(baseline.cases, candidate.cases, strict=True)]
    states = {case.comparability for case in cases}
    return VariantDelta(
        candidate_id=candidate.id,
        comparability="incomparable" if "incomparable" in states else "limited" if "limited" in states else "comparable",
        counts=transitions(row.status for case in cases for check in case.checks for row in check.rounds),
        cases=cases,
    )
