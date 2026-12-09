"""Build project operations statistics from visible, distinct recorded runs."""

from collections import Counter, defaultdict
from dataclasses import dataclass
from typing import Annotated, Literal
from uuid import UUID

from pydantic import Field, model_validator
from sqlalchemy import DateTime, cast, func, select

from kei_hub.modules.assessment_batch_queue import trial_batches
from kei_hub.modules.assessment_inputs import EvidenceId
from kei_hub.modules.assessment_reports import load_report
from kei_hub.modules.assessment_runs import ObservedTime, assessment_runs
from kei_hub.modules.assessment_trials import read_trial
from kei_hub.modules.assessments import BudgetLimit, assessments
from kei_hub.modules.case_candidates import list_case_candidates
from kei_hub.modules.experiments import (
    EvaluationNotFound,
    ManifestIntegrityError,
    can_access_project,
)
from kei_hub.modules.holdout_access import visible_evidence
from kei_hub.modules.issues import issues
from kei_hub.modules.projects import Key, Record, Ref
from kei_hub.modules.scenario_comparisons import read_scenario_comparison, scenario_comparisons
from kei_hub.modules.scenario_issues import find_scenario_issue
from kei_hub.modules.scenario_library import scenario_versions
from kei_hub.modules.scenario_reports import get_scenario_report, scenario_reports
from kei_hub.modules.trial_evidence import Charge, Currency, FeeKind, Scope, TrialCall

RunStatus = Literal["passed", "failed", "pending", "missing_evidence"]
TelemetryOrigin = Literal["provider", "synthetic"]
Amount = Annotated[int, Field(strict=True, ge=0)]
Duration = Annotated[float, Field(ge=0, allow_inf_nan=False)]


class OperationsScope(Record):
    agent_id: Key | None = None
    version_id: Key | None = None
    scenario_id: UUID | None = None
    start_at: ObservedTime | None = None
    end_at: ObservedTime | None = None

    @model_validator(mode="after")
    def ascending_window(self):
        if self.start_at is not None and self.end_at is not None and self.start_at >= self.end_at:
            raise ValueError("时间窗结束时间须晚于开始时间")
        return self

    def includes_time(self, timestamp):
        if timestamp is None:
            return self.start_at is None and self.end_at is None
        return (self.start_at is None or self.start_at <= timestamp) and (
            self.end_at is None or timestamp < self.end_at
        )


class OperationsWindow(OperationsScope):
    start_at: ObservedTime
    end_at: ObservedTime


class OperationsCounts(Record):
    passed: int
    failed: int
    pending: int
    missing_evidence: int
    evaluated_denominator: int
    total_denominator: int


class NativeUsage(Record):
    prompt_tokens: BudgetLimit | None = None
    completion_tokens: BudgetLimit | None = None
    total_tokens: BudgetLimit | None = None
    ttft_ms: Duration | None = None


class ProviderObservation(NativeUsage):
    run_id: EvidenceId
    observed_at: ObservedTime
    telemetry_source: Ref
    origin: TelemetryOrigin
    charge: Charge | None = None

    @model_validator(mode="after")
    def validate_measurements(self):
        if self.telemetry_source == "unmeasured":
            raise ValueError("实采计量须标明原始观测来源")
        if all(getattr(self, key) is None for key in NativeUsage.model_fields) and self.charge is None:
            raise ValueError("请提供至少一项实采计量或计价记录")
        price = self.charge
        if price is not None and (
            not price.source.strip()
            or (price.kind == "unknown" and price.amount_micros is not None)
            or (price.kind != "unknown" and (price.amount_micros is None or price.amount_micros < 0))
        ):
            raise ValueError("费用须对应已知金额或未知价格，并填写计价来源")
        return self


class ProviderUsageTotal(Record):
    telemetry_source: Ref
    origin: TelemetryOrigin | None
    prompt_tokens: Amount | None
    completion_tokens: Amount | None
    total_tokens: Amount | None
    ttft_ms: Duration | None
    observed_counts: dict[str, int]


class ByteUsageTotal(Record):
    input_bytes: int | None
    output_bytes: int | None
    measured_input_calls: int
    measured_output_calls: int


class OperationsFeeTotal(Record):
    currency: Currency
    kind: FeeKind
    source: str
    price_version: str | None
    scope: Scope | None
    basis: Literal["trial_ledger", "provider_observation"]
    records: int
    amount_micros: int | None


class OperationsGroup(OperationsCounts):
    agent_id: Key
    version_id: Key
    scenario_id: UUID | None
    task_type: str
    fees: list[OperationsFeeTotal]
    unknown_price_runs: int
    byte_usage: ByteUsageTotal
    provider_usage: list[ProviderUsageTotal]


class OperationRun(Record):
    run_id: EvidenceId
    agent_id: Key
    version_id: Key
    scenario_id: UUID | None
    task_type: str
    observed_at: ObservedTime | None
    status: RunStatus
    run_path: str
    report_path: str | None


class OperationsAnomaly(OperationRun):
    reasons: list[Literal["failed", "critical_regression", "critical_permission", "missing_evidence"]]
    comparison_path: str | None
    issue_paths: list[str]
    feedback_paths: list[str]


class OperationsAssignee(Record):
    subject: Key
    open_issues: int
    pending_feedback: int


@dataclass(frozen=True)
class OperationsSample:
    run: OperationRun
    calls: list[TrialCall]
    critical_permission: bool


def require_operations_project(conn, subject, project):
    if not conn.scalar(select(can_access_project(subject, project))):
        raise EvaluationNotFound


def _visible_runs(conn, subject, project):
    cols = assessment_runs.c
    return (
        cols.project_id == project,
        visible_evidence(conn, subject, project, run_id=cols.run_id),
        visible_evidence(conn, subject, project, assessment_id=cols.assessment_id),
    )


def require_visible_population(conn, subject, project, run_ids):
    if run_ids:
        visible = set(conn.scalars(select(assessment_runs.c.run_id).where(
            *_visible_runs(conn, subject, project), assessment_runs.c.run_id.in_(run_ids),
        )))
        if visible != set(run_ids):
            raise EvaluationNotFound


def _published_tasks(conn, project):
    snapshot = scenario_versions.c.snapshot
    keys = defaultdict(set)
    rows = conn.execute(select(
        scenario_versions.c.scenario_id, snapshot["suite_id"].astext,
        snapshot["suite_version_id"].astext, snapshot["case_ids"],
    ).where(scenario_versions.c.project_id == project))
    for scenario, suite, version, cases in rows:
        for case in cases:
            keys[suite, version, case].add(scenario)
    return keys


def _trial_calls(conn, subject, project, run):
    evidence = run.snapshot.evidence
    assessment_id = run.snapshot.binding.assessment_id
    link = evidence.execution
    if link is None:
        # Early local trials saved the link only on the batch side.
        batches = trial_batches.c
        stored = conn.execute(select(batches.id, batches.trials).where(
            batches.project_id == project, batches.assessment_id == assessment_id,
            batches.trials.contains([{"run_id": evidence.run_id}]),
        )).one_or_none()
        if stored is None:
            return []
        batch_id = stored.id
        number = next(row["number"] for row in stored.trials if row["run_id"] == evidence.run_id)
    else:
        batch_id, number = link.batch_id, link.trial
    try:
        trial = read_trial(conn, subject, project, assessment_id, batch_id, number)
    except EvaluationNotFound:
        return []
    if trial.run_sha256 != run.sha256:
        raise ManifestIntegrityError
    return [call for attempt in trial.attempts for call in attempt.calls]


def collect_operations_samples(conn, subject, project, scope, *, include_usage=False):
    require_operations_project(conn, subject, project)
    runs = assessment_runs.c
    plan = assessments.c
    times = runs.snapshot["evidence"]
    observed_at = cast(func.coalesce(times["ended_at"].astext, times["started_at"].astext), DateTime(timezone=True))
    run_query = select(runs.run_id).select_from(assessment_runs.join(assessments, (
        (runs.project_id == plan.project_id) & (runs.assessment_id == plan.id)
    ))).where(*_visible_runs(conn, subject, project))
    for value, column in ((scope.agent_id, plan.agent_id), (scope.version_id, plan.version_id)):
        if value is not None:
            run_query = run_query.where(column == value)
    if scope.start_at is not None:
        run_query = run_query.where(observed_at >= scope.start_at)
    if scope.end_at is not None:
        run_query = run_query.where(observed_at < scope.end_at)
    report = scenario_reports.c
    latest_report = (
        select(report.id).where(report.project_id == project, report.run_id == runs.run_id)
        .order_by(cast(report.snapshot["created_at"].astext, DateTime(timezone=True)).desc(), report.id)
        .limit(1).scalar_subquery()
    )
    rows = conn.execute(run_query.add_columns(latest_report).order_by(observed_at.desc().nulls_last(), runs.run_id)).all()
    tasks = _published_tasks(conn, project) if any(report_id is None for _, report_id in rows) else {}
    prefix = f"/api/v1/projects/{project}"
    samples = []
    for run_id, report_id in rows:
        diagnosis, frozen, scene, run, _ = load_report(conn, subject, project, run_id)
        source = run.snapshot.evidence
        binding, manifest = run.snapshot.binding, frozen.manifest
        if report_id is not None:
            report_snapshot = get_scenario_report(conn, subject, project, report_id).snapshot
            if report_snapshot.score.run_sha256 != run.sha256:
                raise ManifestIntegrityError
            scenario = report_snapshot.score.scenario_id
            status, report_path = report_snapshot.score.result, report_snapshot.report_path
        else:
            choices = tasks.get((manifest.suite_id, manifest.suite_version_id, scene.case.id), ())
            scenario = next(iter(choices)) if len(choices) == 1 else None
            status = diagnosis.result
            if status == "not_applicable" or (status == "pending" and not source.steps):
                status = "missing_evidence"
            report_path = f"{prefix}/run-records/{run_id}/reports/v1"
        if scope.scenario_id is not None and scenario != scope.scenario_id:
            continue
        entry = OperationRun(
            run_id=run_id, agent_id=binding.agent_id, version_id=binding.version_id,
            scenario_id=scenario, task_type=str(scenario) if scenario else f"{manifest.suite_id}/{scene.case.id}",
            observed_at=source.ended_at or source.started_at, status=status, report_path=report_path,
            run_path=f"{prefix}/run-records/{run_id}",
        )
        calls = _trial_calls(conn, subject, project, run) if include_usage else []
        samples.append(OperationsSample(entry, calls, bool(diagnosis.critical_permission_ids)))
    return samples


def operations_counts(samples):
    counts = Counter(sample.run.status for sample in samples)
    return OperationsCounts(
        passed=counts["passed"], failed=counts["failed"], pending=counts["pending"],
        missing_evidence=counts["missing_evidence"], evaluated_denominator=counts["passed"] + counts["failed"],
        total_denominator=sum(counts.values()),
    )


def _charges(samples, charges):
    totals = defaultdict(list)
    unknown = 0
    for sample in samples:
        labeled = [("trial_ledger", call.scope, call.charge) for call in sample.calls]
        charge = charges.get(sample.run.run_id)
        if charge is not None:
            labeled.append(("provider_observation", None, charge))
        unknown += not labeled or any(charge.kind == "unknown" or charge.amount_micros is None for _, _, charge in labeled)
        for basis, scope, charge in labeled:
            kind = charge.kind if charge.amount_micros is not None else "unknown"
            key = charge.currency, kind, charge.source, charge.price_version, scope, basis
            totals[key].append(charge.amount_micros)
    fees = [OperationsFeeTotal(
        currency=currency, kind=kind, source=source, price_version=version, scope=scope, basis=basis,
        records=len(amounts), amount_micros=None if kind == "unknown" else sum(amounts),
    ) for (currency, kind, source, version, scope, basis), amounts in sorted(totals.items(), key=lambda item: str(item[0]))]
    return fees, unknown


def _provider_totals(samples, observations):
    groups = defaultdict(dict)
    for sample in samples:
        fields = observations.get(sample.run.run_id)
        if not fields:
            groups.setdefault(("unmeasured", None), {})
            continue
        for name, receipt in fields.items():
            values = groups[receipt.telemetry_source, receipt.origin]
            values.setdefault(name, []).append(getattr(receipt, name))
    totals = []
    for (source, origin), fields in sorted(groups.items(), key=lambda item: str(item[0])):
        observed = {key: fields.get(key, []) for key in NativeUsage.model_fields}
        values = {key: (sum(values) / len(values) if key == "ttft_ms" else sum(values)) if values else None
                  for key, values in observed.items()}
        totals.append(ProviderUsageTotal(
            telemetry_source=source, origin=origin, observed_counts={key: len(values) for key, values in observed.items()},
            **values,
        ))
    return totals


def operations_groups(samples, observations, charges):
    buckets = defaultdict(list)
    for sample in samples:
        entry = sample.run
        buckets[entry.agent_id, entry.version_id, entry.task_type, entry.scenario_id].append(sample)
    groups = []
    for (agent, version, task, scenario), members in sorted(buckets.items()):
        usage = [call.usage for member in members for call in member.calls]
        inputs = [item.input_bytes for item in usage if item.input_bytes is not None]
        outputs = [item.output_bytes for item in usage if item.output_bytes is not None]
        fees, unknown = _charges(members, charges)
        groups.append(OperationsGroup(
            agent_id=agent, version_id=version, scenario_id=scenario, task_type=task,
            fees=fees, unknown_price_runs=unknown, provider_usage=_provider_totals(members, observations),
            byte_usage=ByteUsageTotal(input_bytes=sum(inputs) if inputs else None, output_bytes=sum(outputs) if outputs else None,
                                      measured_input_calls=len(inputs), measured_output_calls=len(outputs)),
            **operations_counts(members).model_dump(),
        ))
    return groups


def _critical_comparisons(conn, subject, project, run_ids):
    if not run_ids:
        return {}
    query = select(scenario_comparisons.c.id).filter_by(project_id=project).order_by(scenario_comparisons.c.id)
    links = {}
    for identifier in conn.scalars(query):
        try:
            value = read_scenario_comparison(conn, subject, project, identifier)
        except EvaluationNotFound:
            continue
        for variant, delta in zip(value.snapshot.candidates, value.deltas, strict=True):
            for source, case in zip(variant.cases, delta.cases, strict=True):
                critical = {item.round for check in case.checks for item in check.rounds if item.status == "critical_regression"}
                for round_ in source.rounds:
                    if round_.number in critical and round_.run_id in run_ids:
                        links[round_.run_id] = f"/api/v1/projects/{project}/scenario-comparisons/{identifier}"
    return links


def operations_followup(conn, subject, project, scope, samples):
    prefix = f"/api/v1/projects/{project}"
    issue_links, feedback_links = defaultdict(list), defaultdict(list)
    open_issues, pending_feedback = Counter(), Counter()
    query = select(issues.c.id).filter_by(project_id=project).where(issues.c.scenario_source_key.is_not(None)).order_by(issues.c.id)
    for identifier in conn.scalars(query):
        try:
            issue = find_scenario_issue(conn, subject, project, identifier)
        except EvaluationNotFound:
            continue
        source = issue.source
        if (scope.agent_id is not None and source.build.agent_id != scope.agent_id
            or scope.version_id is not None and source.build.version_id != scope.version_id
            or scope.scenario_id is not None and source.scenario_id != scope.scenario_id):
            continue
        if issue.state == "open" and scope.includes_time(issue.created_at):
            open_issues[issue.assignee] += 1
        which_round = getattr(source.reference, "round", None)
        for round_ in source.original.rounds:
            if round_.run_id is not None and (which_round is None or round_.number == which_round):
                issue_links[round_.run_id].append(f"{prefix}/issues/{identifier}")
    run_ids = {sample.run.run_id for sample in samples}
    filtered = any(value is not None for value in (scope.agent_id, scope.version_id, scope.scenario_id))
    for item in list_case_candidates(conn, subject, project):
        if filtered and item.run_id not in run_ids:
            continue
        if item.state in {"pending", "held", "triaged"} and scope.includes_time(item.created_at):
            pending_feedback[item.assignee] += 1
        if item.run_id is not None:
            feedback_links[item.run_id].append(f"{prefix}/case-candidates/{item.id}")
    critical = _critical_comparisons(conn, subject, project, run_ids)
    anomalies = []
    for sample in samples:
        run = sample.run
        reasons = []
        if run.status == "failed":
            reasons.append("failed")
        if run.status in {"pending", "missing_evidence"}:
            reasons.append("missing_evidence")
        if sample.critical_permission:
            reasons.append("critical_permission")
        if run.run_id in critical:
            reasons.append("critical_regression")
        if reasons:
            anomalies.append(OperationsAnomaly(
                **run.model_dump(), reasons=reasons, comparison_path=critical.get(run.run_id),
                issue_paths=issue_links[run.run_id], feedback_paths=feedback_links[run.run_id],
            ))
    owners = [OperationsAssignee(subject=owner, open_issues=open_issues[owner], pending_feedback=pending_feedback[owner])
              for owner in sorted(open_issues.keys() | pending_feedback.keys())]
    return anomalies[:50], owners
