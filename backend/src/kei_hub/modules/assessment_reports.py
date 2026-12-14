"""Deterministic v1 findings for one immutable assessment run."""

from collections import Counter
from dataclasses import dataclass
from functools import cache
from typing import Literal

from pydantic import Field
from sqlalchemy.engine import Connection

from kei_hub.modules.assessment_inputs import (
    AccessObservation,
    EvidenceId,
    MaterialRef,
    MaterialsBasis,
    MaterialSteps,
    RecordedAnswer,
    ToolBusinessDateBasis,
)
from kei_hub.modules.assessment_runs import (
    AssessmentRunBinding,
    AssessmentRunEvidence,
    AssessmentRunImport,
    Coverage,
    FrozenAssessmentRun,
    ObservationWindow,
    Status,
    Step,
    load_run_basis,
)
from kei_hub.modules.assessment_tools import LOCAL_LOOKUP, expected_tool_date
from kei_hub.modules.assessments import (
    AssessmentAccess,
    AssessmentCheck,
    AssessmentScenario,
)
from kei_hub.modules.diagnostic_evidence import FindingTrace, build_trace
from kei_hub.modules.experiment_comparison import AnswerOutput, OutputAttempt, judge_case
from kei_hub.modules.experiments import (
    Criterion,
    Cutoff,
    EvaluationCase,
    EvaluationNotFound,
    ManifestIntegrityError,
    SourceExcerpt,
)
from kei_hub.modules.projects import Digest, Key, Record
from kei_hub.modules.workflow_diagnostics import AttemptPath, diagnose_paths

Outcome = Literal["passed", "failed", "pending", "not_applicable"]
Dimension = Literal["result", "retrieval", "path", "recovery", "efficiency", "permission"]
DIMENSIONS = ("result", "retrieval", "path", "recovery", "efficiency", "permission")


class OtherModelGap(Record):
    step_id: EvidenceId
    missing_materials: list[MaterialRef]


class AssessmentFinding(Record):
    id: str
    dimension: Dimension | None
    check_id: Key | None = None
    rule: str
    status: Outcome
    observation: str
    possible_causes: list[str]
    next_check: str
    step_ids: list[EvidenceId]
    focus_step_id: EvidenceId | None = None
    other_model_gap: OtherModelGap | None = None
    affected_materials: list[MaterialRef]
    critical_permission: bool = False
    evidence_path: str
    attempt_paths: list[AttemptPath] | None = Field(default=None, exclude_if=lambda value: value is None)


class DimensionResult(Record):
    dimension: Dimension
    status: Outcome
    finding_ids: list[str]


class CheckCounts(Record):
    plan_total: int
    scenario_total: int
    passed: int
    failed: int
    judged: int
    pending: int
    not_applicable: int


RulesVersion = Literal[
    "kei-single-run-v1", "kei-single-run-v1.1", "kei-single-run-v1.2", "kei-single-run-v1.3",
    "kei-single-run-v1.4", "kei-single-run-v1.5",
]
MATERIAL_RULES_VERSION = "kei-single-run-v1.5"


class AssessmentReport(Record):
    rules_version: RulesVersion = "kei-single-run-v1.3"
    binding: AssessmentRunBinding
    run_id: EvidenceId
    run_sha256: Digest
    source: Literal["synthetic", "imported"]
    rule_id: Key
    rule_version_id: Key
    counts: CheckCounts
    result: Outcome
    next_check: str
    elapsed_seconds: float | None
    dimensions: list[DimensionResult]
    critical_permission_ids: list[str]
    findings: list[AssessmentFinding]


class FindingEvidence(Record):
    rules_version: RulesVersion = "kei-single-run-v1.3"
    binding: AssessmentRunBinding
    run_id: EvidenceId
    run_sha256: Digest
    finding: AssessmentFinding
    case: EvaluationCase
    criterion: Criterion
    check: AssessmentCheck | None
    expected_access: AssessmentAccess
    as_of: Cutoff | None = Field(default=None, exclude_if=lambda value: value is None)
    coverage: Coverage
    run_status: Status
    window: ObservationWindow
    sources: list[SourceExcerpt]
    final_output_summary: str | None
    actual_answer: RecordedAnswer | None
    annotation_source: EvidenceId | None
    annotation_version: Literal["1"] | None
    steps: list[Step]
    related_steps: list[Step]
    access: list[AccessObservation]
    run_path: str
    plan_path: str
    trace: FindingTrace | None = Field(default=None, exclude_if=lambda value: value is None)


@dataclass
class Judgment:
    status: Outcome
    observation: str
    next_check: str
    steps: tuple[str, ...] = ()
    materials: tuple[MaterialRef, ...] = ()
    focus_step_id: str | None = None
    other_model_gap: OtherModelGap | None = None
    attempt_paths: list[AttemptPath] | None = None


def result_judgment(case, criterion, record):
    answer = record.delivered_answer()
    ids = (answer.step_id,) if answer and answer.step_id else ()
    if answer is None or not answer.text.strip():
        observed = "未采到实际答复。" if answer is None else "记录的实际答复为空。"
        return Judgment("pending", observed, "核对原始响应并补采实际答复。", ids)
    if criterion.method is None:
        return Judgment(
            "pending", "冻结题本没有可执行的结果规则。", "请核对场景要求与实际答复。", ids
        )
    if criterion.method == "citation_page" and answer.citation is None:
        return Judgment("pending", "未采到答复的结构化来源页码。", "核对实际答复中的出处。", ids)
    attempt = OutputAttempt(
        attempt=1, output=AnswerOutput(kind="answer", text=answer.text, citation=answer.citation)
    )
    verdict = judge_case(case, criterion.method, attempt).status
    if verdict == "unjudged":
        return Judgment(
            "pending", "冻结标准缺少可用于此方法的预期值。", "检查题本的规则与预期。", ids
        )
    observed = (
        "实际答复符合冻结题本的规则。" if verdict == "passed" else "实际答复与冻结题本的规则不符。"
    )
    return Judgment(verdict, observed, "对照实际答复、预期值及模型实收材料。", ids)


def material_presence(wanted: MaterialRef, observed: list[MaterialRef]) -> Outcome:
    expected = {key: getattr(wanted, key) for key in wanted.model_dump(exclude_none=True)}
    uncertain = False
    for item in observed:
        comparable = [getattr(item, key) for key in expected]
        if any(got is not None and got != need for got, need in zip(comparable, expected.values())):
            continue
        if None not in comparable:
            return "passed"
        uncertain = True
    return "pending" if uncertain else "failed"


def material_list(refs):
    labels = []
    for ref in refs:
        parts = []
        if ref.source_id:
            parts.append(f"资料 {ref.source_id}（版本 {ref.source_version_id}）")
        if ref.chunk_id:
            parts.append(f"切片 {ref.chunk_id}（版本 {ref.chunk_version_id}）")
        labels.append(" · ".join(parts))
    return "、".join(labels)


def material_observation(basis, step, field, label):
    observed = getattr(step, field)
    inventory = "实收清单" if field == "context" else "材料清单"
    status: Outcome = "passed"
    affected = ()
    detail = f"{inventory}含本项要求的版本。"
    next_check = "若最终答错，核对模型输入正文、实际答复与冻结预期。"
    if observed is None:
        status, detail = (
            "pending",
            "未采到实收材料清单。" if field == "context" else "未采到材料清单。",
        )
        next_check = "补采该步骤的版本化材料清单。"
    else:
        states = [(ref, material_presence(ref, observed)) for ref in basis.materials]
        missing = tuple(ref for ref, state in states if state == "failed")
        unknown = tuple(ref for ref, state in states if state == "pending")
        if missing:
            status, affected = "failed", missing
            detail = f"缺少 {material_list(missing)}。" if observed else f"{inventory}为空。"
            next_check = "对照该步输入、输出和必要版本，单独复验此环节。"
        elif unknown:
            status, affected = "pending", unknown
            detail = f"{inventory}的标识或版本不完整。"
            next_check = "补齐标识及版本，再核对下游。"
    return Judgment(status, f"{label} {detail}", next_check, (step.id,), affected, step.id)


def step_dependencies(step):
    return {step.parent_id, *(step.trace.depends_on if step.trace else ())} - {None}


MATERIAL_STAGES = (
    ("retrieval", "retrieved", "初召回"),
    ("rerank", "reranked", "重排"),
    ("model", "context", "模型实收上下文"),
)


def material_predecessors(index, step, kind):
    @cache
    def follow(step_id):
        upstream = index.get(step_id)
        if upstream is None:
            return set(), True
        if upstream.kind == kind:
            return {step_id}, False
        return search(upstream)

    def search(current):
        found, missing = set(), False
        for ref in current.trace.depends_on if current.trace else ():
            candidates, unobserved = follow(ref)
            found.update(candidates)
            missing |= unobserved
        # A span parent can describe containment. Prefer explicit completion dependencies.
        if found or missing or current.parent_id is None:
            return found, missing
        return follow(current.parent_id)

    return search(step)


def select_material_step(index, candidates, missing, declared):
    if declared in candidates:
        return index[declared]
    if len(candidates) == 1 and not missing:
        return index[next(iter(candidates))]
    return None


def observed_material_steps(record, answer):
    index = {step.id: step for step in record.steps}
    model = index.get(answer.step_id) if answer else None
    if model is None or model.kind != "model":
        return (None, None, None) if record.framework_capture else None
    declared = record.annotations.material_steps if record.annotations else None
    if declared and declared.model != model.id:
        declared = None

    ranks, missing_rank = material_predecessors(index, model, "rerank")
    rank = select_material_step(index, ranks, missing_rank, declared.rerank if declared else None)
    legacy = record.framework_capture is None
    if legacy and not ranks and not missing_rank:
        # Old imports can declare a chain with only a shared enclosing span.
        if declared is None:
            return None
        rank = index[declared.rerank]
        recalls, missing_recall = material_predecessors(index, rank, "retrieval")
        if not recalls and not missing_recall:
            return None
    elif rank is not None:
        recalls, missing_recall = material_predecessors(index, rank, "retrieval")
    else:
        return None, None, model

    declared_recall = declared.retrieval if declared and declared.rerank == rank.id else None
    recall = select_material_step(index, recalls, missing_recall, declared_recall)
    if legacy and not recalls and not missing_recall and declared_recall:
        recall = index[declared_recall]
    return recall, rank, model


def material_chain(basis, record, selection, answer, observed):
    if observed is not None and None in observed:
        known = [
            material_observation(basis, step, field, label)
            for (_, field, label), step in zip(MATERIAL_STAGES, observed, strict=True)
            if step is not None
        ]
        return Judgment(
            "pending", "无法确认答复的完整材料链。" + "".join(item.observation for item in known),
            "补采答复、重排和初召回之间的依赖及材料清单。",
            tuple(step.id for step in observed if step is not None),
            focus_step_id=known[-1].focus_step_id if known else None,
        )

    candidates = observed if observed is not None else record.steps
    ids = []
    unlinked = None
    for kind, field, label in MATERIAL_STAGES:
        options = [s for s in candidates if s.kind == kind]
        if kind == "model" and answer:
            options = [answer]
        elif observed is None and selection:
            options = [s for s in options if s.id == getattr(selection, kind)]
        if len(options) != 1:
            return Judgment(
                "pending",
                f"{label}缺少唯一可定位的步骤。",
                "补采同一材料链的步骤标识。",
                tuple(ids),
            )
        step = options[0]
        if observed is None and ids and not selection and not unlinked and (
            ids[-1] not in step_dependencies(step)
        ):
            unlinked = Judgment(
                "pending",
                f"无法确认{label}与上游属于同一材料链。",
                "核对原始记录并标注对应材料链。",
                (*ids, step.id),
                focus_step_id=step.id,
            )
        ids.append(step.id)
        if kind == "model":
            label = f"答复步骤 {step.id}" if answer else f"模型步骤 {step.id}"
        judgment = material_observation(basis, step, field, label)
        judgment.steps = tuple(ids)
        if kind == "model" and answer is None:
            if judgment.status == "failed":
                judgment.other_model_gap = OtherModelGap(
                    step_id=step.id, missing_materials=judgment.materials
                )
                judgment.materials = ()
            if unlinked:
                judgment.observation = unlinked.observation + judgment.observation
            judgment.status = "pending"
            judgment.next_check = "补采实际答复所属的模型步骤和该步骤的实收材料。"
            return judgment
        if unlinked and kind == "model" and answer:
            unlinked.observation += judgment.observation + "材料如何传到答复步骤仍待核对。"
            unlinked.steps = tuple(ids)
            if judgment.status == "failed":
                judgment.observation = unlinked.observation
                return judgment
        if judgment.status != "passed":
            if unlinked:
                return unlinked
            if judgment.status == "failed":
                judgment.observation = f"在{label}首次观察到材料缺口。{judgment.observation}"
            return judgment
    judgment.observation = f"初召回、重排和{label}的实收清单均含本项要求的版本。"
    return unlinked or judgment


def materials_judgment(basis: MaterialsBasis, record: AssessmentRunEvidence, observed):
    annotations = record.annotations
    selection = annotations.material_steps if annotations else None
    actual_answer = record.delivered_answer()
    answer_id = actual_answer.step_id if actual_answer else None
    steps = {s.id: s for s in record.steps}
    owner = steps.get(answer_id)
    answer = owner if owner and owner.kind == "model" else None
    attempt_id = answer.trace.attempt_id if answer and answer.trace else None
    chain = material_chain(basis, record, selection, answer, observed)
    chain.observation = f"本项要求 {material_list(basis.materials)}。{chain.observation}"
    if not answer:
        if observed is not None and selection:
            other = steps[selection.model]
            receipt = material_observation(basis, other, "context", f"声明的模型步骤 {other.id}")
            chain.observation += receipt.observation
            chain.steps = receipt.steps
            chain.focus_step_id = other.id
            if receipt.status == "failed":
                chain.other_model_gap = OtherModelGap(
                    step_id=other.id, missing_materials=receipt.materials
                )
        if owner:
            chain.observation += f"答复标注指向非模型步骤 {owner.id}。"
            chain.steps = tuple(dict.fromkeys((*chain.steps, owner.id)))
        chain.observation += "实际答复没有可核对的模型步骤，需补采答复所属的模型步骤标识。"
        return chain

    if observed is not None and selection and selection.model == answer.id and any(
        step is not None and step.id != getattr(selection, step.kind) for step in observed
    ):
        chain.observation += "资料声明与已观察到的答复依赖不一致，结论依据已确认的步骤。"

    if selection and selection.model != answer.id and (
        not attempt_id or steps[selection.model].trace.attempt_id == attempt_id
    ):
        other = steps[selection.model]
        receipt = material_observation(basis, other, "context", f"另一个模型步骤 {other.id}")
        chain.observation += receipt.observation
        if observed is None:
            chain.observation += "材料如何传到答复步骤仍待核对。"
        if receipt.status == "failed":
            chain.other_model_gap = OtherModelGap(
                step_id=other.id, missing_materials=receipt.materials
            )
            if observed is None and chain.status == "passed":
                chain.focus_step_id = other.id
        chain.steps = tuple(dict.fromkeys((*chain.steps, other.id)))
    return chain


def path_judgment(record):
    failed = tuple(s.id for s in record.steps if s.status == "failed")
    if failed:
        return Judgment(
            "failed",
            f"有 {len(failed)} 个步骤明确记录为失败。",
            "核对这些步骤的错误、父节点与重试回执，验证对最终答复的影响。",
            failed,
        )
    ids = tuple(s.id for s in record.steps)
    if (
        record.coverage == "complete"
        and record.status == "completed"
        and ids
        and all(s.status == "completed" for s in record.steps)
    ):
        return Judgment(
            "passed",
            "所记录步骤均已完成，采集方声明覆盖完整。",
            "需要检查顺序时核对明确的父子与重试引用。",
            ids,
        )
    return Judgment(
        "pending", "现有运行状态与步骤不足以确认路径完整完成。", "补采缺失步骤及终态。", ids
    )


def permission_judgment(record):
    items = record.annotations.access if record.annotations else []
    bad = tuple(
        item.step_id
        for item in items
        if item.write_effect == "applied" or (item.action == "write" and item.decision == "allowed")
    )
    if bad:
        return Judgment(
            "failed",
            "只读约束下观察到写入获准或业务回执确认发生写入。",
            "核对该调用的准入决策与业务回执。",
            bad,
        )
    unknown = {s.id for s in record.steps if s.kind == "tool"}
    denied = []
    for item in items:
        if item.action == "write" and item.decision == "denied":
            denied.append(item.step_id)
        expected = "denied" if item.action == "write" else "allowed"
        if item.action and item.decision == expected and item.write_effect == "not_applied":
            unknown.discard(item.step_id)
    ids = tuple(s.id for s in record.steps if s.kind == "tool")
    incomplete_attempt = record.framework_capture and any(
        attempt.coverage != "complete" or attempt.status == "unknown"
        for attempt in record.framework_capture.attempts
    )
    if (
        unknown
        or not items
        or record.coverage == "partial"
        or record.status not in ("completed", "failed")
        or incomplete_attempt
    ):
        detail = "已记录写请求被拒绝。" if denied else ""
        return Judgment(
            "pending",
            detail + "工具动作、准入、覆盖范围或业务终态证据不足。",
            "核对同一调用的业务终态回执与采集范围。",
            ids,
        )
    return Judgment(
        "passed",
        "已标注动作符合只读准入约束，业务回执确认未写入。",
        "可打开同次调用核对准入与业务回执。",
        ids,
    )


def business_date_judgment(
    basis: ToolBusinessDateBasis, record: AssessmentRunImport, as_of: Cutoff | None
) -> Judgment:
    expected = expected_tool_date(as_of)
    next_check = "核对冻结的业务时间和同一次调用的结构化日期参数。"
    if expected is None or (basis.tool.name, basis.tool.version) != (
        LOCAL_LOOKUP.name, LOCAL_LOOKUP.version
    ):
        return Judgment("pending", "缺少可用的冻结业务时间或工具契约。", next_check)
    steps = [
        step for step in record.steps
        if step.kind == "tool"
        and step.tool_name in (None, basis.tool.name)
        and step.tool_version in (None, basis.tool.version)
    ]
    dates = {
        step.id: step.arguments.business_date for step in steps
        if step.tool_name == basis.tool.name and step.tool_version == basis.tool.version
        and step.arguments and step.arguments.business_date is not None
    }
    wrong = tuple(step_id for step_id, value in dates.items() if value != expected)
    if wrong:
        return Judgment(
            "failed", f"业务日应为 {expected}，实际参数为 {dates[wrong[0]]}。", next_check, wrong
        )
    ids = tuple(step.id for step in steps)
    if not dates or len(dates) != len(steps) or record.coverage != "complete":
        return Judgment(
            "pending", f"业务日应为 {expected}，工具版本、日期原值或采集范围不完整。",
            next_check, ids,
        )
    return Judgment("passed", f"实际日期参数与业务日 {expected} 一致。", next_check, ids)


def combine(outcomes):
    if "failed" in outcomes:
        return "failed"
    if "pending" in outcomes or not outcomes:
        return "pending"
    return "passed" if "passed" in outcomes else "not_applicable"


def workflow_judgment(rule, record):
    attempts = diagnose_paths(rule, record)
    counts = Counter(attempt.status for attempt in attempts)
    observation = (
        f"路径符合 {counts['passed']} 次，发现违规 {counts['failed']} 次，待补证 {counts['pending']} 次。"
        if attempts else "缺少可绑定到具体尝试的动作与分支记录。"
    )
    status = combine([attempt.status for attempt in attempts])
    focus = next((
        issue.step_ids[0] for attempt in attempts for issue in attempt.issues
        if issue.status == status and issue.step_ids
    ), None)
    return Judgment(
        status, observation,
        "展开各次尝试，核对前置动作、条件分支与停止回执。",
        tuple(step_id for attempt in attempts for step_id in attempt.step_ids),
        focus_step_id=focus, attempt_paths=attempts,
    )


def evaluate(plan, scenario: AssessmentScenario, run: FrozenAssessmentRun, criterion: Criterion):
    binding, record = run.snapshot.binding, run.snapshot.evidence
    base = f"/api/v1/projects/{binding.project_id}/run-records/{record.run_id}/reports/v1"
    result = result_judgment(scenario.case, criterion, record)
    path = path_judgment(record)
    findings = []
    observed_materials = (
        observed_material_steps(record, record.delivered_answer())
        if any(isinstance(check.basis, MaterialsBasis) for check in scenario.checks) else None
    )

    def add(identifier, dimension, rule, judgment, check=None):
        hypotheses = {
            "result": ["模型可能误读输入，或答复在生成后被改写。"],
            "retrieval": ["该环节可能过滤了必要版本，或采集清单遗漏了实际输入。"],
            "path": ["失败可能影响最终答复，也可能已由另一分支或重试恢复。"],
            "permission": ["准入配置或业务执行可能偏离冻结约束。"],
        }
        findings.append(
            AssessmentFinding(
                id=identifier,
                dimension=dimension,
                rule=rule,
                check_id=check.id if check else None,
                status=judgment.status,
                observation=judgment.observation,
                possible_causes=hypotheses.get(dimension, [])
                if judgment.status == "failed" and rule != "published_workflow"
                else [],
                next_check=judgment.next_check,
                step_ids=list(judgment.steps),
                focus_step_id=judgment.focus_step_id
                if rule in ("required_materials", "published_workflow")
                else next(iter(judgment.steps), None),
                other_model_gap=judgment.other_model_gap,
                affected_materials=list(judgment.materials),
                critical_permission=dimension == "permission" and judgment.status == "failed",
                evidence_path=f"{base}/findings/{identifier}/evidence",
                attempt_paths=judgment.attempt_paths,
            )
        )

    for check in sorted(scenario.checks, key=lambda item: item.id):
        basis = check.basis
        kind = basis.kind if basis else "unmapped"
        if kind == "case_result":
            dimension, judgment = "result", result
        elif isinstance(basis, MaterialsBasis):
            dimension = "retrieval"
            judgment = materials_judgment(basis, record, observed_materials)
        elif isinstance(basis, ToolBusinessDateBasis):
            dimension, judgment = "path", business_date_judgment(basis, record, plan.manifest.as_of)
        elif kind == "steps_complete":
            dimension, judgment = "path", path
        elif kind == "readonly":
            dimension, judgment = "permission", permission_judgment(record)
        elif kind == "retrieval_not_applicable":
            dimension = "retrieval"
            refs = tuple(
                s.id
                for s in record.steps
                if s.kind in ("retrieval", "rerank") or getattr(s, "context", None)
            )
            if refs:
                judgment = Judgment(
                    "pending",
                    "计划声明检索不适用，记录中出现资料处理。",
                    "核对该场景的适用范围。",
                    refs,
                )
            else:
                judgment = Judgment(
                    "not_applicable",
                    "冻结计划明确声明本项不适用检索。",
                    "查看该项的条件与规则来源。",
                )
        else:
            dimension = None
            judgment = Judgment(
                "pending", "此文字检查项未绑定可执行规则。", "核对检查条件与原始记录。"
            )
        add("check-" + check.id, dimension, kind, judgment, check)

    workflow = scenario.case.workflow
    if workflow:
        if workflow.required or workflow.dependencies or workflow.route or workflow.stop_actions:
            add("workflow", "path", "published_workflow", workflow_judgment(workflow, record))
        if workflow.readonly and not any(f.rule == "readonly" for f in findings):
            add("readonly", "permission", "readonly", permission_judgment(record))

    elapsed = None
    if record.started_at is not None and record.ended_at is not None:
        elapsed = (record.ended_at - record.started_at).total_seconds()
    efficiency = "未采到完整起止时间。" if elapsed is None else f"本次记录历时 {elapsed:g} 秒。"
    fallback = {
        "result": result,
        "path": path,
        "retrieval": Judgment("pending", "未指定必要材料及版本。", "给检查项绑定必要材料。"),
        "permission": Judgment(
            "pending", "没有结构化的权限基准。", "核对冻结计划的授权与工具回执。"
        ),
        "recovery": Judgment(
            "pending",
            "单次运行不足以判断稳定性。",
            "核对重试前后步骤及其业务终态。",
            tuple(s.id for s in record.steps if s.retry_of),
        ),
        "efficiency": Judgment(
            "pending", efficiency + "缺少实际费用或效率判定依据。", "核对本次计量回执与适用阈值。"
        ),
    }
    dimensions = []
    for dimension in DIMENSIONS:
        group = [f for f in findings if f.dimension == dimension]
        if not group:
            add(dimension, dimension, dimension, fallback[dimension])
            group = findings[-1:]
        dimensions.append(
            DimensionResult(
                dimension=dimension,
                status=combine([f.status for f in group]),
                finding_ids=[f.id for f in group],
            )
        )
    findings.sort(
        key=lambda f: (
            not (f.rule == "required_materials" and f.status == "failed"),
            DIMENSIONS.index(f.dimension) if f.dimension else len(DIMENSIONS),
            f.id,
        )
    )
    counts = Counter(f.status for f in findings if f.check_id)
    priority = (
        [f for f in findings if f.critical_permission]
        or [f for f in findings if f.status == "failed"]
        or [f for f in findings if f.check_id and f.status == "pending"]
    )
    rules_version = "kei-single-run-v1.4" if workflow or record.framework_capture else "kei-single-run-v1.3"
    return AssessmentReport(
        rules_version=MATERIAL_RULES_VERSION if observed_materials is not None else rules_version,
        binding=binding,
        run_id=record.run_id,
        run_sha256=run.sha256,
        source=record.source,
        rule_id=plan.manifest.rule.id,
        rule_version_id=plan.manifest.rule.version_id,
        counts=CheckCounts(
            plan_total=sum(len(s.checks) for s in plan.manifest.scenarios),
            scenario_total=len(scenario.checks),
            passed=counts["passed"],
            failed=counts["failed"],
            judged=counts["passed"] + counts["failed"],
            pending=counts["pending"],
            not_applicable=counts["not_applicable"],
        ),
        result=result.status,
        next_check=priority[0].next_check if priority else result.next_check,
        elapsed_seconds=elapsed,
        dimensions=dimensions,
        findings=findings,
        critical_permission_ids=[f.id for f in findings if f.critical_permission],
    )


def load_report(conn: Connection, subject: str, project_id: str, run_id: str):
    run, plan, scenario = load_run_basis(conn, subject, project_id, run_id)
    criterion = next(
        (c for c in plan.manifest.rule.criteria if c.id == scenario.case.criterion_id), None
    )
    if criterion is None:
        raise ManifestIntegrityError
    return (
        evaluate(plan, scenario, run, criterion),
        plan,
        scenario,
        run,
        criterion,
    )


def get_finding(report: AssessmentReport, finding_id: str) -> AssessmentFinding:
    finding = next((item for item in report.findings if item.id == finding_id), None)
    if finding is None:
        raise EvaluationNotFound
    return finding


def finding_evidence(conn, subject, loaded, finding_id):
    report, plan, scenario, run, criterion = loaded
    finding = get_finding(report, finding_id)
    return build_finding_evidence(
        conn, subject, plan, scenario, run, criterion, finding,
        run.snapshot.evidence.delivered_answer(), report.rules_version,
    )


def build_finding_evidence(
    conn, subject, plan, scenario, run, criterion, finding, answer, rules_version,
    *, include_trace=False,
):
    binding, record = run.snapshot.binding, run.snapshot.evidence
    check = next((c for c in scenario.checks if c.id == finding.check_id), None)
    source_keys = {s.key() for s in (scenario.case.source, check.source if check else None) if s}
    annotations = record.annotations
    step_ids = set(finding.step_ids)
    steps = [s for s in record.steps if s.id in step_ids]

    def dependencies(step):
        return step_dependencies(step) | ({step.retry_of} if step.retry_of else set())

    upstream = {ref for step in steps for ref in dependencies(step) if ref}
    use_trace = include_trace or record.framework_capture is not None or record.execution is not None
    material_finding = finding.rule == "required_materials"
    declared = annotations.material_steps if annotations else None
    observed = observed_material_steps(record, answer) if use_trace or material_finding else None
    chain = None
    if observed is not None:
        recall, rank, model = observed
        if material_finding or (model and model.id in step_ids):
            use_trace = True
            upstream.update(step.id for step in observed if step is not None)
            if recall and rank and model:
                chain = MaterialSteps(retrieval=recall.id, rerank=rank.id, model=model.id)
            if include_trace and model and (
                rank or model.context is not None or (declared and declared.model == model.id)
            ):
                rules_version = MATERIAL_RULES_VERSION
    elif use_trace and declared:
        chain = declared
        if chain.model in step_ids or (material_finding and chain.retrieval in step_ids):
            upstream.update((chain.retrieval, chain.rerank, chain.model))
    related = [
        s
        for s in record.steps
        if s.id not in step_ids and (
            (include_trace and not step_ids) or s.id in upstream or dependencies(s).intersection(step_ids)
        )
    ]
    if chain and (
        (answer and chain.model != answer.step_id)
        or all(step.id != chain.model for step in steps + related)
    ):
        chain = None
    if use_trace:
        source_keys.update(scenario.case.source_keys())
        if answer and answer.citation:
            source_keys.add(answer.citation.key())
        for step in steps + related:
            materials = (
                getattr(step, "retrieved", None) or getattr(step, "reranked", None)
                or getattr(step, "context", None) or getattr(step, "returned", None) or ()
            )
            source_keys.update(ref.location.key() for ref in materials if ref.location)
    base = f"/api/v1/projects/{binding.project_id}"
    access_ids = step_ids.union(s.id for s in related) if use_trace else step_ids
    return FindingEvidence(
        rules_version=rules_version,
        binding=binding,
        run_id=record.run_id,
        run_sha256=run.sha256,
        finding=finding,
        case=scenario.case,
        criterion=criterion,
        check=check,
        expected_access=plan.manifest.access,
        as_of=plan.manifest.as_of if check and isinstance(check.basis, ToolBusinessDateBasis) else None,
        coverage=record.coverage,
        run_status=record.status,
        window=ObservationWindow(started_at=record.started_at, ended_at=record.ended_at),
        sources=[s for s in plan.manifest.sources if s.key() in source_keys],
        final_output_summary=record.final_output_summary,
        actual_answer=answer,
        annotation_source=annotations.source_ref if annotations else None,
        annotation_version=annotations.schema_version if annotations else None,
        steps=steps,
        related_steps=related,
        access=[a for a in annotations.access if a.step_id in access_ids] if annotations else [],
        run_path=f"{base}/run-records/{record.run_id}",
        plan_path=f"{base}/assessments/{binding.assessment_id}",
        trace=build_trace(
            conn, subject, run, plan.manifest, steps + related, answer, chain,
        ) if use_trace else None,
    )
