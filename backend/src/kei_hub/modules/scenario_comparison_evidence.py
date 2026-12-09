"""Collect only project-visible, frozen sources for scenario comparisons."""

from collections import defaultdict
from dataclasses import dataclass
from functools import cache, partial

from kei_hub.modules.assessment_batch_plan import ExecutionTrialPlan
from kei_hub.modules.assessment_reports import (
    combine,
    evaluate,
    permission_judgment,
    workflow_judgment,
)
from kei_hub.modules.assessment_runs import FrozenAssessmentRun, load_run_basis
from kei_hub.modules.assessment_trials import (
    ExecutionBatchReport,
    build_batch_report,
    load_batch,
    read_trial,
)
from kei_hub.modules.assessments import AssessmentScenario, FrozenAssessment, get_assessment
from kei_hub.modules.calibration import frozen_calibration_standard
from kei_hub.modules.calibration_scoring import (
    SCENARIO_SCORER,
    standard_reference,
    workflow_available,
)
from kei_hub.modules.experiments import EvaluationNotFound, ManifestIntegrityError, snapshot_digest
from kei_hub.modules.scenario_comparison_results import (
    CalibratedComparisonStandard,
    CheckCountsInComparison,
    ComparedCase,
    ComparedVariant,
    CompareReportSource,
    ComparisonAttempt,
    ComparisonCheckResult,
    ComparisonFee,
    ComparisonReevaluation,
    ComparisonRound,
    ConditionStamp,
    IndependentAggregate,
    counts,
    independent_success,
)
from kei_hub.modules.scenario_library import get_version
from kei_hub.modules.scenario_reports import FrozenScenarioReport, get_scenario_report
from kei_hub.modules.scenario_scoring import score_case
from kei_hub.modules.trial_evidence import TrialDetail, TrialPlan, TrialReport, milliseconds


class ComparisonSourceConflict(ValueError):
    """A reference cannot be bound to the selected comparison slot."""


def stamp(value, *, basis="frozen", **facts):
    return ConditionStamp(
        sha256=snapshot_digest(value) if value is not None else None,
        basis=basis if value is not None else "unavailable",
        facts=facts,
    )


def resolve_standard(conn, subject, project_id, scenario_id, selection):
    calibration = None
    if isinstance(selection, CalibratedComparisonStandard):
        calibration = frozen_calibration_standard(conn, subject, project_id, selection.calibration_id)
        if calibration.scenario_id != scenario_id:
            raise ComparisonSourceConflict("冻结校准须对应本次比较的场景")
        version = calibration.version
    else:
        version = selection.version
    standard = get_version(conn, subject, project_id, scenario_id, version)
    if calibration and standard_reference(standard) != calibration:
        raise ManifestIntegrityError
    return standard


def collector_stamp(record, plan=None):
    if record is None:
        return stamp({"runner": plan.runner}, runner=plan.runner) if plan else stamp(None)
    capture = record.framework_capture
    if not capture and not record.collector:
        return stamp(None, origin=record.source)
    labels = {
        "origin": record.source,
        "collector": record.collector,
        "framework": capture.framework if capture else None,
        "framework_version": capture.version if capture else None,
        "capture_method": capture.capture_method if capture else None,
    }
    return stamp(labels, basis="observed", **labels)


def initial_conditions(manifest, scenario, standard, target, rounds, plan, record=None, trial=None, *, single=False):
    registration = manifest.version
    execution = plan if isinstance(plan, ExecutionTrialPlan) else None
    settings = execution.connection.snapshot if execution else None
    # Immutable registration gives the declared model/prompt; imported records may supply observed parameters.
    answer = record.delivered_answer() if record else None
    model = next((step for step in record.steps if step.kind == "model" and answer and step.id == answer.step_id), None) if record else None
    parameters = model.parameters if model else None
    configuration = (
        {
            "model": [settings.model, settings.scoring_model],
            "prompt": [settings.participant_prompt.sha256, settings.scoring_prompt.sha256],
            "parameters": [settings.parameters.sha256, settings.scoring_parameters.sha256],
        } if settings else {
            "model": [registration.model_ref, model.model_name if model else None],
            "prompt": registration.prompt_ref,
            "parameters": parameters,
        }
    )
    initial = execution.initial.model_dump(mode="json", exclude={"input_sha256", "as_of"}) if execution else None
    if not execution and plan:
        initial = {"conversation": "empty", "marker": "absent", "runner": plan.runner}
    if trial and plan.request.mode == "session":
        initial = {"initial": initial, "prior_turns": [turn.model_dump(mode="json") for turn in trial.prior_turns]}
    cutoff = execution.initial.as_of if execution else manifest.as_of
    sources = {(item.key(), item.sha256) for item in manifest.sources if item.key() in (
        scenario.case.source_keys() | {check.source.key() for check in scenario.checks if check.source}
    )}
    if execution:
        sources.add((execution.source.key(), execution.source.sha256))
    source_stamps = {f"{source}@{version}:{page}": digest
                     for (source, version, page), digest in sorted(sources)}
    tools = {
        "tool_ref": registration.tool_ref,
        "configured": execution.tool.model_dump(mode="json") if execution else None,
        "lookup": execution.selection.lookup.model_dump(mode="json") if execution else None,
        "actions": execution.actions if execution else None,
    }
    if record:
        tools["observed_versions"] = sorted({
            (step.tool_name or "", step.tool_version or "")
            for step in record.steps if step.kind == "tool"
        })
    diagnostic_scorers = sorted({item.diagnostic_scorer for item in rounds if item.diagnostic_scorer})
    result_scorers = sorted({item.result_scorer for item in rounds if item.result_scorer})
    scorer = {
        "result": result_scorers,
        "diagnostics": diagnostic_scorers,
        "runner": plan.runner if plan else None,
    }
    trial_design = {
        "mode": plan.request.mode if plan else "single",
        "planned": plan.request.planned if plan else 1,
        "retries": plan.request.max_retries if plan else None,
        "controls": [control.model_dump(mode="json", exclude={"missing_model_price"}) for control in plan.request.controls]
        if plan else [],
        "budget": manifest.budget.model_dump(mode="json") if plan else None,
    }
    rules = {
        "original_rule": manifest.rule.model_dump(mode="json"),
        "scenario_rule": standard.snapshot.rule.model_dump(mode="json"),
        "result_checks": [check.model_dump(mode="json") for check in target.result_checks or ()],
        "workflow": target.workflow.model_dump(mode="json") if target.workflow else None,
        "checks": [check.model_dump(mode="json") for check in sorted(scenario.checks, key=lambda item: item.id)],
    }
    build = {"agent_id": registration.agent_id, "version_id": registration.id,
             "build_sha256": registration.build_sha256, "source_commit": registration.source_commit}
    condition = {
        "build": stamp(build, **build),
        "model": stamp(configuration["model"], basis="frozen" if settings else "registered",
                       participant=settings.model if settings else registration.model_ref,
                       evaluator=settings.scoring_model if settings else None),
        "prompt": stamp(configuration["prompt"], basis="frozen" if settings else "registered",
                        participant=settings.participant_prompt.sha256 if settings else registration.prompt_ref,
                        evaluator=settings.scoring_prompt.sha256 if settings else None),
        "parameters": stamp(configuration["parameters"], basis="frozen" if settings else "observed",
                            participant=settings.parameters.sha256 if settings else None,
                            evaluator=settings.scoring_parameters.sha256 if settings else None),
        "input": stamp(scenario.case.input_text),
        "as_of": stamp(cutoff.isoformat() if cutoff else None, as_of=cutoff.isoformat() if cutoff else None),
        "initial_state": stamp(initial, conversation=initial.get("conversation") if initial else None,
                               marker=initial.get("marker") if initial else None),
        "scenario": stamp(standard.snapshot_sha256, version=standard.version, suite=standard.snapshot.suite_id,
                          suite_version=standard.snapshot.suite_version_id, snapshot_sha256=standard.snapshot_sha256),
        "rules": stamp(rules, rule=standard.snapshot.rule.id, version=standard.snapshot.rule.version_id),
        "scorer": stamp(scorer if diagnostic_scorers or result_scorers else None,
                        result=", ".join(result_scorers) or None,
                        diagnostics=", ".join(diagnostic_scorers) or None, runner=scorer["runner"]),
        "data": stamp(source_stamps, source_versions=len(sources), **source_stamps),
        "collector": collector_stamp(record, plan),
        "tools": stamp(tools, tool_ref=registration.tool_ref, contract=execution.tool.name if execution else None,
                       version=execution.tool.version if execution else None),
        "environment": stamp(manifest.environment.model_dump(mode="json"), environment_id=manifest.environment.id),
        "permissions": stamp(manifest.access.model_dump(mode="json")),
        "trial_design": stamp(trial_design, mode=trial_design["mode"], planned=trial_design["planned"]),
        "price_list": stamp(execution.pricing.model_dump(mode="json") if execution else (
            {"price_version": plan.price_version} if plan else None
        )),
    }
    # A report for one executed round carries its original settings, but is still one report in this comparison.
    if single:
        condition["trial_design"] = stamp({"mode": "single", "planned": 1}, mode="single", planned=1)
    return condition


def _attempts(record, trial):
    if trial:
        return [ComparisonAttempt(
            number=attempt.number, status=attempt.status, duration_ms=milliseconds(attempt.started_at, attempt.ended_at),
            call_ids=[call.id for call in attempt.calls],
            retries={call.id: call.retry_of for call in attempt.calls if call.retry_of},
        ) for attempt in trial.attempts]
    if not record.framework_capture:
        return []
    groups = defaultdict(list)
    for step in record.steps:
        groups[step.trace.attempt_id].append(step)
    found = []
    for number, attempt in enumerate(record.framework_capture.attempts, 1):
        steps = groups[attempt.id]
        duration = (
            milliseconds(min(step.started_at for step in steps), max(step.ended_at for step in steps))
            if steps and all(step.started_at and step.ended_at for step in steps) else None
        )
        found.append(ComparisonAttempt(
            number=number, status=attempt.status, recorded_id=attempt.id, duration_ms=duration,
            call_ids=[step.id for step in steps], retries={step.id: step.retry_of for step in steps if step.retry_of},
        ))
    return found


def define_checks(scene, target):
    result_checks = target.result_checks or ()
    objectives = [
        ComparisonCheckResult(
            id=f"result:{check.criterion_id}", status="pending", reason="等待该轮实际答复",
            critical=target.critical and check.required, required=check.required, evidence_path=None,
        ) for check in result_checks
    ]
    if workflow_available(target):
        objectives.append(ComparisonCheckResult(
            id="workflow", status="pending", critical=target.critical, required=True,
            reason="等待该轮路径证据", evidence_path=None,
        ))
    explicit_readonly = False
    for check in scene.checks:
        kind = check.basis.kind if check.basis else None
        if kind == "readonly":
            explicit_readonly = True
            continue
        if kind == "case_result" and result_checks:
            continue
        required = kind not in (None, "retrieval_not_applicable")
        objectives.append(ComparisonCheckResult(
            id=f"diagnostic:check-{check.id}", status="pending", reason="等待该轮逐项证据",
            critical=target.critical and required, required=required, evidence_path=None,
        ))
    if not objectives and not explicit_readonly:
        objectives.append(ComparisonCheckResult(
            id="diagnostic:result", status="pending", reason="等待该轮结果",
            critical=target.critical, required=True, evidence_path=None,
        ))
    if explicit_readonly or (target.workflow and target.workflow.readonly):
        objectives.append(ComparisonCheckResult(
            id="diagnostic:readonly", status="pending", reason="等待该轮权限证据",
            critical=target.critical, required=True, evidence_path=None,
        ))
    return objectives


def _standard_path(standard):
    return (
        f"/api/v1/projects/{standard.snapshot.project_id}/scenarios/{standard.snapshot.id}"
        f"/versions/{standard.version}"
    )


def _regraded(standard, run_path, steps):
    return ComparisonReevaluation(
        standard_path=_standard_path(standard), run_path=run_path, step_ids=list(steps),
    )


def grade_round(standard, target, run, plan, scene, number, *, saved=None, trial=None, trial_path=None):
    record = run.snapshot.evidence
    root = f"/api/v1/projects/{run.snapshot.binding.project_id}/run-records/{record.run_id}"
    diagnostic_path = root + "/reports/v1"
    matching_source = saved is None or saved.snapshot.score.run_sha256 == run.sha256
    matching_question = target.input_text == scene.case.input_text
    reuse_saved = saved and matching_source and saved.snapshot.score.scenario_sha256 == standard.snapshot_sha256
    item_status = {}
    reason = None
    diagnostic_scorer = result_scorer = None
    if matching_source and matching_question:
        criterion = next((c for c in plan.manifest.rule.criteria if c.id == scene.case.criterion_id), None)
        if criterion is None:
            raise ManifestIntegrityError
        diagnostics = evaluate(plan, scene, run, criterion)
        diagnostic_scorer = diagnostics.rules_version
        for item in diagnostics.findings:
            identifier = "readonly" if item.rule == "readonly" else item.id
            item_status.setdefault(f"diagnostic:{identifier}", {
                "status": "pending" if item.status == "not_applicable" else item.status,
                "reason": item.observation, "evidence_path": item.evidence_path,
                "critical": item.critical_permission,
            })
        answer = record.delivered_answer()
        scored = saved.snapshot.score.checks if reuse_saved else score_case(
            target, standard.snapshot.rule, answer,
        )
        result_scorer = saved.snapshot.score.scorer_version if reuse_saved else SCENARIO_SCORER
        links = saved.snapshot.evidence_links if reuse_saved else None
        target_path = None
        if (plan.manifest.suite_id, plan.manifest.suite_version_id, plan.manifest.rule, scene.case) == (
            standard.snapshot.suite_id, standard.snapshot.suite_version_id, standard.snapshot.rule, target,
        ):
            target_path = f"{_standard_path(standard)}/run-records/{record.run_id}/score"
        for check in scored:
            evidence = links.checks.get(check.criterion_id, target_path) if links else target_path
            item_status[f"result:{check.criterion_id}"] = {
                "status": check.status, "reason": check.reason, "evidence_path": evidence,
                "reevaluation": None if evidence else _regraded(
                    standard, root, (answer.step_id,) if answer and answer.step_id else (),
                ),
            }
        if workflow_available(target):
            if target.workflow == scene.case.workflow:
                item_status["workflow"] = item_status["diagnostic:workflow"]
            else:
                workflow = workflow_judgment(target.workflow, record)
                item_status["workflow"] = {
                    "status": workflow.status, "reason": workflow.observation,
                    "reevaluation": _regraded(standard, root, workflow.steps),
                }
        if target.workflow and target.workflow.readonly and "diagnostic:readonly" not in item_status:
            permission = permission_judgment(record)
            item_status["diagnostic:readonly"] = {
                "status": permission.status, "reason": permission.observation,
                "critical": permission.status == "failed",
                "reevaluation": _regraded(standard, root, permission.steps),
            }
    elif not matching_source:
        reason = "原报告与当前轨迹摘要不同，待补原证据"
    else:
        reason = "轨迹题面与所选标准的题面不同"
    checks = []
    for check in define_checks(scene, target):
        entry = item_status.get(check.id)
        if entry:
            check = check.model_copy(update={**entry, "critical": check.critical or entry.get("critical", False)})
        elif reason:
            check = check.model_copy(update={"reason": reason, "evidence_path": root})
        checks.append(check)
    verdict = combine([check.status for check in checks if check.required])
    elapsed = (
        milliseconds(trial.started_at, trial.ended_at) if trial else
        milliseconds(record.started_at, record.ended_at) if record.started_at and record.ended_at else None
    )
    if trial and trial.outcome == "pending":
        verdict, reason = "pending", reason or "缺少试验完成证据"
    return ComparisonRound(
        number=number, status=verdict, checks=checks, run_id=record.run_id, run_sha256=run.sha256,
        run_path=root, diagnostics_path=diagnostic_path, trial_path=trial_path,
        trial_number=trial.number if trial else None, attempts=_attempts(record, trial),
        result_scorer=result_scorer, diagnostic_scorer=diagnostic_scorer,
        execution_outcome=trial.outcome if trial else None,
        prior_turns_sha256=snapshot_digest([turn.model_dump(mode="json") for turn in trial.prior_turns]) if trial else None,
        prior_turns=len(trial.prior_turns) if trial else None, duration_ms=elapsed,
        collector=collector_stamp(record), reason=reason,
    )


def fees_for_calls(calls):
    grouped = {}
    for call in {item.id: item for item in calls}.values():
        charge = call.charge
        kind = charge.kind if charge.amount_micros is not None else "unknown"
        key = (call.scope, charge.currency, kind, charge.source, charge.price_version or "")
        fee = grouped.setdefault(key, ComparisonFee(
            scope=call.scope, currency=charge.currency, kind=kind, source=charge.source,
            price_version=charge.price_version, billing_basis="local_fixture",
            amount_micros=None if kind == "unknown" else 0, calls=0,
        ))
        fee.calls += 1
        if fee.amount_micros is not None:
            fee.amount_micros += charge.amount_micros
    return [grouped[key] for key in sorted(grouped)]


def summarize_fees(cases):
    grouped = {}
    states = {case.fee_state for case in cases}
    for case in cases:
        for fee in case.fees:
            key = (fee.scope, fee.currency, fee.kind, fee.source, fee.price_version or "")
            total = grouped.get(key)
            if total is None:
                grouped[key] = fee.model_copy()
                continue
            total.calls += fee.calls
            if total.amount_micros is not None:
                total.amount_micros += fee.amount_micros
    state = next(iter(states)) if len(states) == 1 else "partial"
    return [grouped[key] for key in sorted(grouped)], state


def fee_state(fees, *, incomplete=False):
    known = any(item.amount_micros is not None for item in fees)
    if not known:
        return "unknown"
    return "partial" if incomplete or any(item.amount_micros is None for item in fees) else "known"


def case_totals(mode, rounds):
    checks = defaultdict(list)
    for round_ in rounds:
        for check in round_.checks:
            checks[check.id].append(check.status)
    return {
        "counts": counts(item.status for item in rounds),
        "checks": [CheckCountsInComparison(id=key, counts=counts(values)) for key, values in sorted(checks.items())],
        "independent": independent_success(mode, rounds),
    }


@dataclass(frozen=True)
class CaseCollection:
    case: ComparedCase
    agent: tuple[str, str]


@dataclass(frozen=True)
class RunEvidence:
    run: FrozenAssessmentRun
    assessment: FrozenAssessment
    scene: AssessmentScenario
    batch_plan: TrialPlan | ExecutionTrialPlan | None
    trial: TrialDetail | None


@dataclass(frozen=True)
class BatchEvidence:
    assessment: FrozenAssessment
    report: TrialReport
    rounds: dict[int, tuple[TrialDetail, FrozenAssessmentRun]]


def _scene(plan, case_id):
    return next(scene for scene in plan.manifest.scenarios if scene.case.id == case_id)


def _paths(binding, batch_id=None):
    plan = f"/api/v1/projects/{binding.project_id}/assessments/{binding.assessment_id}"
    return plan, f"{plan}/trial-batches/{batch_id}" if batch_id else None


def load_run_evidence(conn, subject, project_id, run_id):
    run, frozen, scene = load_run_basis(conn, subject, project_id, run_id)
    assessment_id = run.snapshot.binding.assessment_id
    trial = batch_plan = None
    link = run.snapshot.evidence.execution
    if link:
        _, batch_plan = load_batch(conn, subject, project_id, assessment_id, link.batch_id)
        trial = read_trial(conn, subject, project_id, assessment_id, link.batch_id, link.trial)
    return RunEvidence(run, frozen, scene, batch_plan, trial)


def load_report_evidence(conn, subject, project_id, report_id):
    saved = get_scenario_report(conn, subject, project_id, report_id)
    evidence = load_run_evidence(conn, subject, project_id, saved.snapshot.score.run_id)
    if evidence.run.snapshot.binding != saved.snapshot.score.binding:
        raise ManifestIntegrityError
    return saved, evidence


def collect_saved_report(standard, target, source, evidence):
    saved, loaded = evidence
    score = saved.snapshot.score
    if score.scenario_id != standard.snapshot.id or score.binding.case_id != target.id:
        raise ComparisonSourceConflict("原报告须对应本次比较的场景和题目")
    return collect_single_run(standard, target, loaded, source=source, saved=saved)


def collect_single_run(standard, target, evidence, *, source=None, saved: FrozenScenarioReport | None = None):
    run, trial = evidence.run, evidence.trial
    frozen, scene, batch_plan = evidence.assessment, evidence.scene, evidence.batch_plan
    binding = run.snapshot.binding
    link = run.snapshot.evidence.execution
    plan_path, batch_path = _paths(binding, link.batch_id if link else None)
    rounds = [grade_round(
        standard, target, run, frozen, scene, 1, saved=saved, trial=trial,
        trial_path=f"{batch_path}/trials/{trial.number}" if trial else None,
    )]
    fees = fees_for_calls(call for attempt in trial.attempts for call in attempt.calls) if trial else []
    metrics = case_totals("single", rounds)
    return CaseCollection(ComparedCase(
        case_id=target.id, source=source, mode="single", plan_path=plan_path,
        report_path=saved.snapshot.report_path if saved else None,
        report_sha256=saved.sha256 if saved else None, batch_path=batch_path,
        batch_plan_sha256=link.trial_plan_sha256 if link else None,
        conditions=initial_conditions(frozen.manifest, scene, standard, target, rounds, batch_plan,
                                      run.snapshot.evidence, trial, single=True),
        rounds=rounds, elapsed_ms=rounds[0].duration_ms, fees=fees, fee_state=fee_state(fees), **metrics,
    ), (binding.agent_id, binding.version_id))


def load_batch_evidence(conn, subject, project_id, assessment_id, batch_id):
    row, batch_plan = load_batch(conn, subject, project_id, assessment_id, batch_id)
    frozen = get_assessment(conn, subject, project_id, assessment_id)
    report = build_batch_report(conn, row, batch_plan)
    rounds = {}
    for trial_summary in report.trials:
        if trial_summary.run_id is not None:
            trial = read_trial(conn, subject, project_id, assessment_id, batch_id, trial_summary.number)
            run, _, _ = load_run_basis(conn, subject, project_id, trial.run_id)
            if trial.run_sha256 != run.sha256:
                raise ManifestIntegrityError
            rounds[trial.number] = (trial, run)
    return BatchEvidence(frozen, report, rounds)


def collect_batch(standard, target, source, evidence):
    frozen, report = evidence.assessment, evidence.report
    batch_plan = report.plan
    binding = batch_plan.binding
    if binding.case_id != target.id:
        raise ComparisonSourceConflict("批次须对应本次比较的题目")
    scene = _scene(frozen, target.id)
    # Scenario versions point at published suites. A batch for another suite is unrelated evidence.
    if frozen.manifest.suite_id != standard.snapshot.suite_id:
        raise ComparisonSourceConflict("批次须对应本次场景的题本")
    plan_path, batch_path = _paths(binding, source.batch_id)
    rounds = []
    calls = []
    for trial_summary in report.trials:
        number = trial_summary.number
        if trial_summary.run_id is None:
            rounds.append(ComparisonRound(
                number=number, status="pending", checks=define_checks(scene, target), reason="该轮尚无已保存试验",
            ))
            continue
        trial, run = evidence.rounds[number]
        rounds.append(grade_round(
            standard, target, run, frozen, scene, number, trial=trial, trial_path=f"{batch_path}/trials/{number}",
        ))
        calls.extend(call for attempt in trial.attempts for call in attempt.calls)
    if isinstance(report, ExecutionBatchReport):
        calls.extend(report.execution.active_calls)
    fees = fees_for_calls(calls)
    return CaseCollection(ComparedCase(
        case_id=target.id, source=source, mode=batch_plan.request.mode, plan_path=plan_path,
        report_path=None, report_sha256=None, batch_path=batch_path, batch_plan_sha256=report.plan_sha256,
        conditions=initial_conditions(frozen.manifest, scene, standard, target, rounds, batch_plan),
        rounds=rounds, elapsed_ms=report.duration_ms, fees=fees, fee_state=fee_state(
            fees, incomplete=report.batch.status in {"queued", "running"} or (
                isinstance(report, ExecutionBatchReport) and report.execution.unconfirmed_reservations > 0
            ),
        ), **case_totals(batch_plan.request.mode, rounds),
    ), (binding.agent_id, binding.version_id))


def comparison_sources(conn, subject, project_id):
    # Keep one authorized copy of each source for all standards in this transaction.
    report = cache(partial(load_report_evidence, conn, subject, project_id))
    batch = cache(partial(load_batch_evidence, conn, subject, project_id))

    def collect(standard, target, source):
        if isinstance(source, CompareReportSource):
            return collect_saved_report(standard, target, source, report(source.report_id))
        return collect_batch(standard, target, source, batch(source.assessment_id, source.batch_id))

    return collect


def missing_case(baseline):
    rounds = [ComparisonRound(
        number=round_.number, status="pending", reason="候选未提供同题证据",
        checks=[check.model_copy(update={
            "status": "pending", "reason": "候选未提供同题证据", "evidence_path": None, "reevaluation": None,
        }) for check in round_.checks],
    ) for round_ in baseline.rounds]
    return ComparedCase(
        case_id=baseline.case_id, source=None, mode=baseline.mode, plan_path=None, report_path=None,
        report_sha256=None, batch_path=None, batch_plan_sha256=None, conditions={}, rounds=rounds,
        elapsed_ms=None, fees=[], fee_state="unknown", **case_totals(baseline.mode, rounds),
    )


def collect_variant(conn, subject, project_id, scenario_id, request, order, collect, baseline=None):
    standard = resolve_standard(conn, subject, project_id, scenario_id, request.standard)
    by_id = {case.id: case for case in standard.snapshot.cases}
    cases = []
    agents = set()
    for key in order:
        source = request.cases.get(key)
        if source is None:
            cases.append(missing_case(baseline[key]))
            continue
        if key not in by_id:
            raise EvaluationNotFound
        result = collect(standard, by_id[key], source)
        cases.append(result.case)
        agents.add(result.agent)
    if len(agents) > 1:
        raise ComparisonSourceConflict("每个参与方须使用同一 Agent 版本")
    agent, version = next(iter(agents)) if agents else (None, None)
    fees, cost_basis = summarize_fees(cases)
    elapsed = [case.elapsed_ms for case in cases if case.elapsed_ms is not None]
    by_k = defaultdict(list)
    for case in cases:
        if case.independent:
            by_k[case.independent.k].append(case.independent)
    return ComparedVariant(
        id=request.id, agent_id=agent, agent_version_id=version, standard=standard_reference(standard),
        standard_path=_standard_path(standard),
        calibration_id=request.standard.calibration_id
        if isinstance(request.standard, CalibratedComparisonStandard) else None,
        cases=cases, counts=counts(round_.status for case in cases for round_ in case.rounds),
        independent_by_k=[
            IndependentAggregate(k=k, pass_at_k=counts(item.pass_at_k for item in group),
                                 pass_all_k=counts(item.pass_all_k for item in group))
            for k, group in sorted(by_k.items())
        ],
        known_elapsed_ms=round(sum(elapsed), 3) if elapsed else None, timed_cases=len(elapsed),
        fees=fees, fee_state=cost_basis,
    )
