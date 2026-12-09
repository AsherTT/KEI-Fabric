"""Authorized operations snapshots and contemporaneous outcome comparison."""

from collections import defaultdict
from datetime import UTC, datetime
from fractions import Fraction
from typing import Annotated, Literal
from uuid import UUID

from pydantic import Field, StrictBool, model_validator
from sqlalchemy import Column, ForeignKey, ForeignKeyConstraint, String, Table, Uuid, select
from sqlalchemy.dialects.postgresql import JSONB, insert

from kei_hub.modules.assessment_runs import ObservedTime
from kei_hub.modules.experiments import (
    EvaluationNotFound,
    ManifestIntegrityError,
    SnapshotRetryRequired,
    snapshot_digest,
)
from kei_hub.modules.issues import QualityActionConflict
from kei_hub.modules.operations_metrics import (
    NativeUsage,
    OperationRun,
    OperationsAnomaly,
    OperationsAssignee,
    OperationsCounts,
    OperationsGroup,
    OperationsScope,
    OperationsWindow,
    ProviderObservation,
    TelemetryOrigin,
    collect_operations_samples,
    operations_counts,
    operations_followup,
    operations_groups,
    require_operations_project,
    require_visible_population,
)
from kei_hub.modules.projects import Digest, EnrollmentConflict, Key, Record, Ref, metadata
from kei_hub.modules.trial_evidence import Charge

operations_patrols = Table(
    "evaluation_operations_patrols", metadata,
    Column("project_id", String(64), ForeignKey("projects.id"), primary_key=True),
    Column("id", Uuid, primary_key=True),
    Column("request_sha256", String(64), nullable=False),
    Column("payload", JSONB, nullable=False),
    Column("sha256", String(64), nullable=False),
)
operations_patrol_runs = Table(
    "evaluation_operations_patrol_runs", metadata,
    Column("project_id", String(64), primary_key=True),
    Column("id", Uuid, primary_key=True),
    Column("patrol_id", Uuid, nullable=False),
    Column("request_sha256", String(64), nullable=False),
    Column("payload", JSONB, nullable=False),
    Column("sha256", String(64), nullable=False),
    ForeignKeyConstraint(("project_id", "patrol_id"), tuple(operations_patrols.primary_key.columns)),
)
operations_comparisons = Table(
    "evaluation_operations_comparisons", metadata,
    Column("project_id", String(64), ForeignKey("projects.id"), primary_key=True),
    Column("id", Uuid, primary_key=True),
    Column("request_sha256", String(64), nullable=False),
    Column("payload", JSONB, nullable=False),
    Column("sha256", String(64), nullable=False),
)


class SamplingRule(Record):
    method: Literal["stable_hash"] = "stable_hash"
    percent: Annotated[int, Field(strict=True, ge=1, le=100)] = 100
    limit: Annotated[int, Field(strict=True, ge=1, le=500)] = 100


class PatrolConfiguration(Record):
    authorized_subject: Key
    scope: OperationsWindow
    sampling: SamplingRule
    read_only: Literal[True] = True


class PatrolDefinition(PatrolConfiguration):
    id: UUID
    project_id: Key
    created_at: ObservedTime


class PatrolRunRequest(Record):
    id: UUID
    patrol_id: UUID
    provider_observations: Annotated[list[ProviderObservation], Field(max_length=500)] = Field(default_factory=list)

    @model_validator(mode="after")
    def unique_observations(self):
        if len({item.run_id for item in self.provider_observations}) != len(self.provider_observations):
            raise ValueError("同次巡检每条运行最多接收一份供应方观测")
        self.provider_observations.sort(key=lambda item: item.run_id)
        return self


class PatrolCapability(Record):
    capability: Literal["auto_build_trigger", "write_isolated_shadow", "online_ab_rollout"]
    status: Literal["deferred"] = "deferred"
    prerequisites: list[str]


class PatrolObservation(OperationRun, NativeUsage):
    telemetry_source: Ref
    origin: TelemetryOrigin | None
    measured_at: ObservedTime | None
    charge: Charge | None


class PatrolCounts(Record):
    population_count: int
    sampled_count: int
    evaluated_count: int
    missing_evidence_count: int


class PatrolSnapshot(PatrolCounts):
    id: UUID
    project_id: Key
    patrol_id: UUID
    authorized_subject: Key
    recorded_at: ObservedTime
    read_only: Literal[True] = True
    scope: OperationsWindow
    sampling: SamplingRule
    observations: list[PatrolObservation]
    capabilities: list[PatrolCapability]


class FrozenPatrol(Record):
    snapshot: PatrolSnapshot
    sha256: Digest


class PatrolSummary(PatrolCounts):
    id: UUID
    patrol_id: UUID
    recorded_at: ObservedTime


class OperationsOverview(Record):
    scope: OperationsScope
    verification_status: Literal["observed", "no_traffic", "not_conclusive"]
    verification_detail: str
    totals: OperationsCounts
    groups: list[OperationsGroup]
    anomalies: list[OperationsAnomaly]
    assignees: list[OperationsAssignee]
    patrol_runs: list[PatrolSummary]


class ComparisonSlice(OperationsWindow):
    agent_id: Key
    version_id: Key


class OperationsComparisonRequest(Record):
    id: UUID
    baseline: ComparisonSlice
    candidate: ComparisonSlice
    concurrent_control: StrictBool = False


class TaskSliceMetrics(OperationsCounts):
    weight: float | None
    pass_rate: float | None


class OperationsStratum(Record):
    task_type: str
    scenario_id: UUID | None
    baseline: TaskSliceMetrics
    candidate: TaskSliceMetrics


class OperationsComparison(Record):
    id: UUID
    project_id: Key
    created_by: Key
    created_at: ObservedTime
    request: OperationsComparisonRequest
    effective_baseline: ComparisonSlice
    effective_candidate: ComparisonSlice
    baseline_numerator: int
    baseline_denominator: int
    baseline_total: int
    candidate_numerator: int
    candidate_denominator: int
    candidate_total: int
    overall_rate_delta: float | None
    within_type_quality_delta: float | None
    sample_mix_shift_delta: float | None
    classification: Literal["sample_mix_shift", "quality_regression", "no_regression", "not_conclusive"]
    verification_status: Literal["concurrent_control", "not_conclusive", "missing_concurrent_control", "no_traffic"]
    verification_detail: str
    strata: list[OperationsStratum]


class FrozenOperationsComparison(Record):
    snapshot: OperationsComparison
    sha256: Digest


class PatrolPermissionError(ValueError):
    """The operator and recorded authorization must identify the same subject."""


def _deferred_capabilities():
    return [
        PatrolCapability(capability="auto_build_trigger", prerequisites=["经授权的构建入口和发布审批"]),
        PatrolCapability(capability="write_isolated_shadow", prerequisites=["隔离的写入环境和副作用核对"]),
        PatrolCapability(capability="online_ab_rollout", prerequisites=["流量分组授权、同期对照和回退方案"]),
    ]


def _lookup(conn, table, project, identifier):
    return conn.execute(select(table).filter_by(project_id=project, id=identifier)).mappings().one_or_none()


def _unpack(conn, subject, row, model):
    if row is None:
        raise EvaluationNotFound
    payload = row["payload"]
    if snapshot_digest(payload) != row["sha256"]:
        raise ManifestIntegrityError
    record = model.model_validate(payload["snapshot"])
    if (record.project_id, record.id) != (row["project_id"], row["id"]):
        raise ManifestIntegrityError
    require_visible_population(conn, subject, record.project_id, payload["population_run_ids"])
    return record


def _write_snapshot(conn, subject, project, table, identifier, request, model, build, **identity):
    request_sha = snapshot_digest(request.model_dump(mode="json"))
    existing = _lookup(conn, table, project, identifier)
    if existing is not None:
        if existing["request_sha256"] != request_sha:
            raise EnrollmentConflict
        try:
            record = _unpack(conn, subject, existing, model)
        except EvaluationNotFound:
            raise EnrollmentConflict from None
        operator = record.created_by if isinstance(record, OperationsComparison) else record.authorized_subject
        if operator != subject:
            raise EnrollmentConflict
        return record
    record, population = build()
    payload = {"snapshot": record.model_dump(mode="json"), "population_run_ids": sorted(population)}
    claimed = conn.scalar(insert(table).values(
        project_id=project, id=identifier, request_sha256=request_sha,
        payload=payload, sha256=snapshot_digest(payload), **identity,
    ).on_conflict_do_nothing(index_elements=[table.c.project_id, table.c.id]).returning(table.c.id))
    if claimed is None:
        raise SnapshotRetryRequired
    return record


def configure_patrol(conn, subject, project, identifier, request):
    if request.authorized_subject != subject:
        raise PatrolPermissionError("巡检授权主体须为当前操作人")
    return _write_snapshot(conn, subject, project, operations_patrols, identifier, request, PatrolDefinition, lambda: (
        PatrolDefinition(id=identifier, project_id=project, created_at=datetime.now(UTC), **request.model_dump()), set(),
    ))


def read_patrol(conn, subject, project, identifier):
    require_operations_project(conn, subject, project)
    return _unpack(conn, subject, _lookup(conn, operations_patrols, project, identifier), PatrolDefinition)


def _patrol_snapshot(conn, subject, project, config, request):
    population = collect_operations_samples(conn, subject, project, config.scope)
    ranked = sorted(population, key=lambda sample: snapshot_digest({
        "patrol_id": str(config.id), "run_id": sample.run.run_id,
    }))
    size = min(config.sampling.limit, (len(population) * config.sampling.percent + 99) // 100)
    sample = ranked[:size]
    run_ids = {item.run.run_id for item in population}
    measurements = {item.run_id: item for item in request.provider_observations}
    if not measurements.keys() <= run_ids:
        raise EvaluationNotFound
    if not measurements.keys() <= {item.run.run_id for item in sample} or any(
        not config.scope.includes_time(item.observed_at) for item in measurements.values()
    ):
        raise QualityActionConflict("供应方观测须对应窗内实际采样的运行")
    observations = []
    for item in sample:
        measurement = measurements.get(item.run.run_id)
        usage = {field: getattr(measurement, field, None) for field in NativeUsage.model_fields}
        observations.append(PatrolObservation(
            **item.run.model_dump(), **usage,
            telemetry_source=measurement.telemetry_source if any(value is not None for value in usage.values()) else "unmeasured",
            origin=measurement.origin if measurement else None,
            measured_at=measurement.observed_at if measurement else None,
            charge=measurement.charge if measurement else None,
        ))
    counts = operations_counts(sample)
    return PatrolSnapshot(
        id=request.id, project_id=project, patrol_id=config.id, authorized_subject=subject,
        recorded_at=datetime.now(UTC), scope=config.scope, sampling=config.sampling, observations=observations,
        capabilities=_deferred_capabilities(), population_count=len(population), sampled_count=len(sample),
        evaluated_count=counts.evaluated_denominator, missing_evidence_count=counts.pending + counts.missing_evidence,
    ), run_ids


def run_patrol(conn, subject, project, request):
    def build():
        config = read_patrol(conn, subject, project, request.patrol_id)
        if config.authorized_subject != subject:
            raise PatrolPermissionError("巡检仅可由配置的授权主体执行")
        return _patrol_snapshot(conn, subject, project, config, request)

    value = _write_snapshot(conn, subject, project, operations_patrol_runs, request.id, request, PatrolSnapshot,
                            build, patrol_id=request.patrol_id)
    return FrozenPatrol(snapshot=value, sha256=snapshot_digest(value.model_dump(mode="json")))


def read_patrol_run(conn, subject, project, identifier):
    require_operations_project(conn, subject, project)
    value = _unpack(conn, subject, _lookup(conn, operations_patrol_runs, project, identifier), PatrolSnapshot)
    return FrozenPatrol(snapshot=value, sha256=snapshot_digest(value.model_dump(mode="json")))


def operations_overview(conn, subject, project, scope):
    samples = collect_operations_samples(conn, subject, project, scope, include_usage=True)
    run_ids = {item.run.run_id for item in samples}
    patrols, readings, charges = [], defaultdict(dict), {}
    query = select(operations_patrol_runs).filter_by(project_id=project).order_by(operations_patrol_runs.c.id)
    for row in conn.execute(query).mappings():
        try:
            patrol = _unpack(conn, subject, row, PatrolSnapshot)
        except EvaluationNotFound:
            continue
        population = set(row["payload"]["population_run_ids"])
        if population and population <= run_ids:
            patrols.append(PatrolSummary(**{key: getattr(patrol, key) for key in PatrolSummary.model_fields}))
        for observed in patrol.observations:
            if observed.run_id not in run_ids or observed.origin is None:
                continue
            order = observed.origin == "provider", observed.measured_at, patrol.recorded_at, str(patrol.id)
            fields = readings[observed.run_id]
            for name in NativeUsage.model_fields:
                if getattr(observed, name) is not None and (name not in fields or order > fields[name][0]):
                    fields[name] = order, observed
            prior = charges.get(observed.run_id)
            if observed.charge is not None and (prior is None or order > prior[0]):
                charges[observed.run_id] = order, observed.charge
    totals = operations_counts(samples)
    status, detail = "observed", "汇总当前可读运行，每次运行只计一次"
    if not samples:
        status, detail = "no_traffic", "所选范围暂无可读运行，使用效果留待验证"
    elif not totals.evaluated_denominator:
        status, detail = "not_conclusive", "已有运行，但尚无已判样本"
    anomalies, assignees = operations_followup(conn, subject, project, scope, samples)
    return OperationsOverview(
        scope=scope, verification_status=status, verification_detail=detail, totals=totals,
        groups=operations_groups(
            samples, {run_id: {name: item for name, (_, item) in fields.items()} for run_id, fields in readings.items()},
            {run_id: value for run_id, (_, value) in charges.items()},
        ),
        anomalies=anomalies, assignees=assignees,
        patrol_runs=sorted(patrols, key=lambda item: (item.recorded_at, item.id), reverse=True),
    )


def _rate(counts):
    return Fraction(counts.passed, counts.evaluated_denominator) if counts.evaluated_denominator else None


def _judged_observation_days(samples):
    # Run observation times are normalized to UTC. Sequential runs on one day can be controls.
    return {run.observed_at.date() for run in (sample.run for sample in samples)
            if run.observed_at is not None and run.status in ("passed", "failed")}


def _comparison_result(conn, subject, project, request):
    baseline, candidate = request.baseline, request.candidate
    start, end = max(baseline.start_at, candidate.start_at), min(baseline.end_at, candidate.end_at)
    aligned = request.concurrent_control and start < end
    if aligned:
        span = {"start_at": start, "end_at": end}
        baseline, candidate = (part.model_copy(update=span) for part in (baseline, candidate))
    before, after = (collect_operations_samples(conn, subject, project, part) for part in (baseline, candidate))
    left, right = operations_counts(before), operations_counts(after)
    left_ids, right_ids = ({item.run.run_id for item in rows} for rows in (before, after))
    groups = []
    for samples in (before, after):
        by_type = defaultdict(list)
        for sample in samples:
            by_type[sample.run.task_type, sample.run.scenario_id].append(sample)
        groups.append(by_type)
    common = True
    within = mix = Fraction(0)
    strata = []
    for task, scenario in sorted(groups[0].keys() | groups[1].keys()):
        before_type, after_type = (operations_counts(group.get((task, scenario), [])) for group in groups)
        b, c = _rate(before_type), _rate(after_type)
        w_b, w_c = (Fraction(part.evaluated_denominator, total.evaluated_denominator) if total.evaluated_denominator else None
                    for part, total in ((before_type, left), (after_type, right)))
        if b is None or c is None:
            common = False
        else:
            within += (w_b + w_c) * (c - b) / 2
            mix += (b + c) * (w_c - w_b) / 2
        strata.append(OperationsStratum(
            task_type=task, scenario_id=scenario,
            baseline=TaskSliceMetrics(**before_type.model_dump(), weight=w_b, pass_rate=b),
            candidate=TaskSliceMetrics(**after_type.model_dump(), weight=w_c, pass_rate=c),
        ))
    p_b, p_c = _rate(left), _rate(right)
    overall = p_c - p_b if p_c is not None and p_b is not None else None
    split = overall is not None and common
    classification = "not_conclusive"
    if split:
        classification = "quality_regression" if within < 0 else "sample_mix_shift" if overall < 0 else "no_regression"
    status, detail = "concurrent_control", "同一时间窗内的独立切片已具备有效对照，结果待结合真实流量复核"
    if not before or not after:
        status, detail = "no_traffic", "至少一个切片无可读运行，使用效果留待验证"
    elif not aligned:
        status, detail = "missing_concurrent_control", "缺少声明并实际重叠的同期对照，差异仅供描述"
    elif left_ids & right_ids:
        status, detail = "not_conclusive", "两个切片包含相同运行，须使用独立对照"
    elif not split:
        status, detail = "not_conclusive", "缺少双方均有已判样本的同类覆盖，使用效果留待验证"
    elif _judged_observation_days(before).isdisjoint(_judged_observation_days(after)):
        status, detail = "missing_concurrent_control", "两个切片的已判运行没有共同 UTC 观察日，差异仅供描述"
    return OperationsComparison(
        id=request.id, project_id=project, created_by=subject, created_at=datetime.now(UTC), request=request,
        effective_baseline=baseline, effective_candidate=candidate,
        baseline_numerator=left.passed, baseline_denominator=left.evaluated_denominator, baseline_total=left.total_denominator,
        candidate_numerator=right.passed, candidate_denominator=right.evaluated_denominator, candidate_total=right.total_denominator,
        overall_rate_delta=overall, within_type_quality_delta=within if split else None,
        sample_mix_shift_delta=mix if split else None, classification=classification,
        verification_status=status, verification_detail=detail, strata=strata,
    ), left_ids | right_ids


def save_operations_comparison(conn, subject, project, request):
    result = _write_snapshot(conn, subject, project, operations_comparisons, request.id, request,
                             OperationsComparison, lambda: _comparison_result(conn, subject, project, request))
    return FrozenOperationsComparison(snapshot=result, sha256=snapshot_digest(result.model_dump(mode="json")))


def read_operations_comparison(conn, subject, project, identifier):
    require_operations_project(conn, subject, project)
    result = _unpack(conn, subject, _lookup(conn, operations_comparisons, project, identifier), OperationsComparison)
    return FrozenOperationsComparison(snapshot=result, sha256=snapshot_digest(result.model_dump(mode="json")))
