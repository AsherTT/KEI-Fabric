"""Project-scoped discovery of frozen results and recent persisted activity."""

from typing import Literal
from uuid import UUID

from pydantic import AwareDatetime
from sqlalchemy import (
    DateTime,
    String,
    Text,
    and_,
    case,
    cast,
    false,
    func,
    literal,
    literal_column,
    or_,
    select,
    tuple_,
    union_all,
)
from sqlalchemy.dialects.postgresql import JSONB, aggregate_order_by, array

from kei_hub.modules.assessment_batch_queue import trial_batches
from kei_hub.modules.assessment_runs import assessment_runs, load_run_basis, run_origin
from kei_hub.modules.assessment_trials import visible_batch_trials
from kei_hub.modules.assessments import assessments
from kei_hub.modules.experiments import (
    EvaluationNotFound,
    ManifestIntegrityError,
    can_access_project,
    snapshot_digest,
    suite_versions,
)
from kei_hub.modules.holdout_access import (
    calibrations,
    has_holdout_table,
    restricted_evidence,
    visible_evidence,
)
from kei_hub.modules.projects import Digest, Key, Record
from kei_hub.modules.run_queue import runs
from kei_hub.modules.scenario_comparison_results import (
    Comparability,
    ConditionDifference,
    case_delta,
)
from kei_hub.modules.scenario_comparisons import (
    ScenarioComparisonSnapshot,
    read_scenario_comparison,
)
from kei_hub.modules.scenario_comparisons import scenario_comparisons as comparisons
from kei_hub.modules.scenario_library import get_version, scenario_versions
from kei_hub.modules.scenario_reports import (
    ScenarioReportSnapshot,
    get_scenario_report,
    scenario_reports,
)

ResultSource = Literal["comparison", "report"]
Verdict = Literal["passed", "failed", "pending"]
RunKind = Literal["record", "trial", "queue"]
TREND_LIMIT = 12
RECENT_RESULT_LIMIT = 3
RUN_LIMIT = 30
UNRECORDED = false()
FROZEN_RUN_IDS = ".cases[*].rounds[*] ? (@.run_id != null && @.run_sha256 != null).run_id"


class OverviewCounts(Record):
    total: int
    passed: int
    failed: int
    pending: int


class OverviewStandard(Record):
    suite_id: Key
    suite_version_id: Key
    suite_title: str | None
    rule_id: Key
    rule_version_id: Key
    scenario_version: int


class OverviewPoint(Record):
    source: ResultSource
    id: UUID
    sha256: Digest
    variant: Key | None
    version: Key | None
    recorded_at: AwareDatetime
    standard: OverviewStandard
    counts: OverviewCounts


class OverviewResults(Record):
    latest: OverviewPoint | None
    trend: list[OverviewPoint]
    recent: list[OverviewPoint]
    baseline: OverviewPoint | None
    regressions: int | None
    scope_unavailable: bool


class OverviewCheck(Record):
    id: str
    verdict: Verdict
    reason: str
    evidence_path: str | None


class OverviewRound(Record):
    number: int
    verdict: Verdict
    reason: str | None
    run_id: str | None
    run_sha256: Digest | None
    execution_outcome: str | None
    attempts: int
    checks: list[OverviewCheck]


class OverviewCase(Record):
    id: Key
    verdict: Verdict
    reason: Literal["missing_case", "no_single_verdict", "pending_evidence"] | None
    report_path: str | None
    report_sha256: Digest | None
    batch_path: str | None
    rounds: list[OverviewRound]


class OverviewComparisonCase(Record):
    baseline: OverviewCase
    candidate: OverviewCase
    comparability: Comparability
    differences: list[ConditionDifference]
    regressed: bool


class OverviewComparison(Record):
    baseline: OverviewPoint
    comparability: Comparability
    cases: list[OverviewComparisonCase]


class OverviewDetail(Record):
    result: OverviewPoint
    cases: list[OverviewCase]
    variants: list[OverviewPoint]
    baseline: OverviewPoint | None
    regression_cases: list[Key] | None
    comparison: OverviewComparison | None


class OverviewRun(Record):
    id: str
    kind: RunKind
    assessment_id: UUID | None
    case_id: Key | None
    agent_id: Key | None
    version: Key | None
    origin: Literal["product_execution", "import_declaration", "unverified_record", "trial", "queue"]
    status: str
    time: AwareDatetime | None


class OverviewRunCursor(Record):
    id: str
    kind: RunKind
    time: AwareDatetime | None


class OverviewRunPage(Record):
    items: list[OverviewRun]
    next: OverviewRunCursor | None


def require_project(conn, subject, project_id):
    if not conn.scalar(select(can_access_project(subject, project_id))):
        raise EvaluationNotFound


def json_values(value, path):
    return cast(func.jsonb_path_query_array(value, literal_column(f"'{path}'")), JSONB)


def contains_restricted(value, identifiers):
    keys = select(func.array_agg(cast(identifiers, Text))).where(identifiers.is_not(None)).scalar_subquery()
    return func.jsonb_exists_any(value, func.coalesce(keys, array([], type_=Text)))


def comparison_catalog(project_id, subject, private):
    cols = comparisons.c
    data = cols.snapshot
    candidates = data["candidates"]
    variants = cast(func.jsonb_build_array(data["baseline"]), JSONB).op("||")(candidates)
    all_runs = json_values(variants, "$[*].cases[*].rounds[*].run_id ? (@ != null)")
    batch_plans = json_values(variants, "$[*].cases[*].source.assessment_id")
    report_ids = json_values(variants, "$[*].cases[*].source.report_id")
    calibration_ids = json_values(variants, "$[*].calibration_id ? (@ != null)")
    run, report, cal = assessment_runs.c, scenario_reports.c, calibrations.c

    # Frozen comparison access depends on every participating variant and standard.
    # Apply the same retained-evidence and calibration-owner rules before ordering or limiting.
    # Build project-scoped restricted identities once so comparison and review
    # pagination do not repeatedly expand the same snapshot for every held run.
    held_runs = select(private.c.run_id).union_all(select(run.run_id).select_from(
        assessment_runs.join(private, private.c.private_assessment_id == run.assessment_id),
    ).where(run.project_id == project_id)).subquery("held_comparison_runs")
    held_reports = select(report.id).select_from(
        scenario_reports.join(private, private.c.run_id == report.run_id),
    ).where(report.project_id == project_id).subquery("held_comparison_reports")
    held_standards = select(cal.id).where(
        cal.project_id == project_id,
        (cal.frozen.is_(None) | (cal.header["created_by"].astext != subject)),
    ).subquery("held_comparison_standards")
    return select(
        cols.id, cols.sha256, data, all_runs.label("all_runs"),
        cast(data["created_at"].astext, DateTime(timezone=True)).label("recorded_at"),
    ).where(
        cols.project_id == project_id,
        ~contains_restricted(all_runs, held_runs.c.run_id),
        ~contains_restricted(batch_plans, private.c.private_assessment_id),
        ~contains_restricted(report_ids, held_reports.c.id),
        ~contains_restricted(calibration_ids, held_standards.c.id),
    ).cte("visible_comparisons")


def standalone_results(project_id, private):
    report, run, plan, scene = scenario_reports.c, assessment_runs.c, assessments.c, scenario_versions.c
    score = report.snapshot["score"]
    execution = cast(func.jsonb_build_array(run.run_id), JSONB)
    return select(
        literal("report").label("source"), report.id, report.sha256, report.snapshot,
        cast(report.snapshot["created_at"].astext, DateTime(timezone=True)).label("recorded_at"),
        execution.label("candidate_runs"), execution.label("all_runs"),
        cast(func.jsonb_build_array(
            "report",
            score["binding"]["agent_id"], score["scenario_sha256"], score["binding"]["case_id"],
            plan.manifest["rule"], plan.manifest["sources"], plan.manifest["scenarios"][0]["case"],
            plan.manifest["as_of"], plan.manifest["version"], plan.manifest["environment"],
            plan.manifest["access"], score["scorer_version"],
        ), JSONB).label("report_scope"),
    ).select_from(scenario_reports.join(
        assessment_runs, (run.project_id == report.project_id) & (run.run_id == report.run_id),
    ).join(
        assessments, (plan.project_id == run.project_id) & (plan.id == run.assessment_id),
    ).join(
        scenario_versions, (scene.project_id == report.project_id)
        & (scene.scenario_id == report.scenario_id) & (scene.version == report.scenario_version),
    )).where(
        report.project_id == project_id, report.snapshot["kind"].astext == "import",
        score["run_sha256"].astext == run.sha256,
        score["scenario_sha256"].astext == scene.snapshot_sha256,
        report.snapshot["original_report_path"].astext.is_(None),
        func.jsonb_array_length(plan.manifest["scenarios"]) == 1,
        scene.snapshot["case_ids"] == func.jsonb_build_array(score["binding"]["case_id"]),
        plan.manifest["scenarios"][0]["case"]["id"].astext == score["binding"]["case_id"].astext,
        ~select(1).select_from(private).where(
            (private.c.run_id == run.run_id) | (private.c.private_assessment_id == run.assessment_id),
        ).exists(),
    )


def comparison_scope(row):
    primary = row.primary
    items = func.jsonb_array_elements(primary["cases"]).table_valued("value", joins_implicitly=True)
    item = cast(items.c.value, JSONB)
    conditions = item["conditions"]
    allowed = cast(row.snapshot["request"]["allowed_changes"], JSONB)

    def condition(field, value):
        return case(
            (and_(value.is_not(None), allowed.contains(func.jsonb_build_array(field))), literal("allowed")),
            else_=value,
        )

    # Scope uses the selected candidate's inputs, including the actual cutoff. For
    # session runs the prior turns also form part of the frozen initial conditions.
    fixed_fields = (
        "scenario", "rules", "data", "input", "as_of", "scorer", "initial_state",
        "prompt", "environment", "permissions", "trial_design", "price_list", "collector", "build",
    )
    digests = [condition(field, conditions[field]["sha256"].astext) for field in fixed_fields]
    model = conditions["model"]
    model_scope = case((model["basis"].astext == "registered", model["facts"]["participant"].astext),
                       else_=model["sha256"].astext)
    parameters = conditions["parameters"]
    parameter_scope = case((parameters["basis"].astext == "frozen", parameters["sha256"].astext))
    tools = conditions["tools"]
    tool_scope = case((tools["facts"]["contract"].astext.is_not(None), tools["sha256"].astext),
                      else_=tools["facts"]["tool_ref"].astext)
    prior_turns = case((item["mode"].astext == "session",
                        cast(json_values(item, "$.rounds[*].prior_turns_sha256"), String)))
    missing_basis = and_(item["source"]["kind"].astext.is_not(None), or_(*(
        conditions[field]["sha256"].astext.is_(None) for field in ("scenario", "rules", "data", "input")
    )))
    case_scope = func.jsonb_build_array(
        item["case_id"], item["source"]["kind"], item["mode"], func.jsonb_array_length(item["rounds"]),
        *digests, condition("model", model_scope), condition("parameters", parameter_scope),
        condition("tools", tool_scope), condition("initial_state", prior_turns), case((missing_basis, row.id)),
    )
    cases = select(func.jsonb_agg(aggregate_order_by(case_scope, item["case_id"].astext))).scalar_subquery()
    return cast(func.jsonb_build_array(
        "comparison", primary["agent_id"], primary["standard"]["sha256"], cases,
    ), JSONB)


def result_query(subject, project_id, pinned=()):
    private = restricted_evidence(subject, project_id).cte("restricted_overview_evidence")
    visible = comparison_catalog(project_id, subject, private)
    snapshot = visible.c.snapshot
    candidates = snapshot["candidates"]
    candidate_runs = json_values(candidates, "$[*]" + FROZEN_RUN_IDS)
    baseline_runs = json_values(snapshot["baseline"], "$" + FROZEN_RUN_IDS)
    comparisons_with_results = select(
        literal("comparison").label("source"), visible.c.id, visible.c.sha256, snapshot,
        visible.c.recorded_at,
        candidate_runs.label("candidate_runs"), baseline_runs.op("||")(candidate_runs).label("all_runs"),
        cast(literal(None), JSONB).label("report_scope"),
    ).where(func.jsonb_array_length(candidate_runs) > 0)
    catalog = union_all(comparisons_with_results, standalone_results(project_id, private)).cte("overview_result_catalog")
    execution = func.jsonb_array_elements_text(catalog.c.all_runs).table_valued("value", joins_implicitly=True)
    # A run ID is immutable within this project. Rank each authorized execution's
    # references once, across all variants and independent reports. Old baseline
    # evidence establishes precedence, but only a new candidate can add a result.
    ranked = select(
        catalog.c.source, catalog.c.id, execution.c.value.label("run_id"),
        catalog.c.candidate_runs.contains(func.jsonb_build_array(execution.c.value)).label("counts"),
        func.row_number().over(
            partition_by=execution.c.value,
            order_by=(catalog.c.recorded_at, catalog.c.source, catalog.c.id),
        ).label("first_reference"),
    ).cte("overview_execution_references")
    originals = select(ranked.c.source, ranked.c.id, func.array_agg(ranked.c.run_id).label("new_runs")).where(
        ranked.c.first_reference == 1, ranked.c.counts,
    ).group_by(ranked.c.source, ranked.c.id).cte("overview_original_ids")
    candidate_entries = func.jsonb_array_elements(catalog.c.snapshot["candidates"]).table_valued(
        "value", with_ordinality="ordinality",
    )
    candidate = cast(candidate_entries.c.value, JSONB)
    # A result represents the first candidate in frozen order that contributed
    # an execution to this point. Its complete snapshot still supplies the score.
    primary = select(candidate).where(func.jsonb_exists_any(
        json_values(candidate, "$" + FROZEN_RUN_IDS), originals.c.new_runs,
    )).order_by(candidate_entries.c.ordinality).limit(1).correlate(catalog, originals).scalar_subquery()
    selected = select(
        catalog.c.source, catalog.c.id, catalog.c.sha256, catalog.c.snapshot, catalog.c.recorded_at,
        primary.label("primary"), catalog.c.report_scope,
    ).select_from(catalog.join(
        originals, and_(originals.c.id == catalog.c.id, originals.c.source == catalog.c.source),
    )).cte("overview_selected_results").c
    columns = (selected.source, selected.id, selected.sha256, selected.snapshot, selected.recorded_at,
               selected.primary["id"].astext.label("variant"))
    canonical = select(*columns).cte("overview_originals")
    order = (canonical.c.recorded_at.desc(), canonical.c.source, canonical.c.id)
    recent = select(canonical, literal("recent").label("section")).order_by(*order).limit(RECENT_RESULT_LIMIT)
    scoped = select(*columns, func.coalesce(selected.report_scope, comparison_scope(selected)).label("scope"))
    latest = select(canonical.c.source, canonical.c.id).order_by(*order).limit(1)
    if pinned:
        scoped = scoped.where(tuple_(selected.source, selected.id).in_(pinned))
    results = scoped.cte("overview_scoped_results")
    anchor = results.alias("anchor").c
    anchor_key = tuple_(anchor.source, anchor.id)
    anchor_filter = anchor_key == tuple_(*pinned[-1]) if pinned else anchor_key.in_(latest)
    anchor_scope = select(anchor.scope).where(anchor_filter).scalar_subquery()
    trend = select(*(results.c[column.key] for column in canonical.c), literal("trend").label("section")).where(
        results.c.scope == anchor_scope,
    ).order_by(results.c.recorded_at.desc(), results.c.source, results.c.id).limit(TREND_LIMIT)
    both = union_all(trend, recent).subquery()
    return select(both).order_by(both.c.recorded_at.desc(), both.c.source, both.c.id)


def case_verdict(case) -> tuple[Verdict, str | None]:
    if case.source is None:
        return "pending", "missing_case"
    if len(case.rounds) != 1:
        return "pending", "no_single_verdict"
    status = case.rounds[0].status
    return status, "pending_evidence" if status == "pending" else None


def count_verdicts(verdicts):
    statuses = list(verdicts)
    return OverviewCounts(
        total=len(statuses), passed=statuses.count("passed"),
        failed=statuses.count("failed"), pending=statuses.count("pending"),
    )


def suite_titles(conn, project_id, standards):
    keys = {(item.suite_id, item.suite_version_id) for item in standards}
    if not keys:
        return {}
    c = suite_versions.c
    rows = conn.execute(select(c.suite_id, c.version_id, c.definition["title"].astext).where(
        c.project_id == project_id, tuple_(c.suite_id, c.version_id).in_(sorted(keys)),
    ))
    return {(suite_id, version_id): title for suite_id, version_id, title in rows}


def point(snapshot, sha256, titles, variant=None):
    if isinstance(snapshot, ScenarioReportSnapshot):
        score = snapshot.score
        return OverviewPoint(
            source="report", id=snapshot.id, sha256=sha256, variant=None,
            version=score.binding.version_id, recorded_at=snapshot.created_at,
            standard=OverviewStandard(
                suite_id=score.suite_id, suite_version_id=score.suite_version_id,
                suite_title=titles.get((score.suite_id, score.suite_version_id)),
                rule_id=score.rule_id, rule_version_id=score.rule_version_id,
                scenario_version=score.scenario_version,
            ),
            counts=count_verdicts([score.result]),
        )
    standard = variant.standard
    return OverviewPoint(
        source="comparison", id=snapshot.id, sha256=sha256, variant=variant.id,
        version=variant.agent_version_id, recorded_at=snapshot.created_at,
        standard=OverviewStandard(
            suite_id=standard.suite_id, suite_version_id=standard.suite_version_id,
            suite_title=titles.get((standard.suite_id, standard.suite_version_id)),
            rule_id=standard.rule_id, rule_version_id=standard.rule_version_id,
            scenario_version=standard.version,
        ),
        counts=count_verdicts(case_verdict(case)[0] for case in variant.cases),
    )


def comparable_baseline(snapshot, variant, deltas=None):
    # A missing submission says nothing about a regression. For percentage
    # deltas, require all pairs to be comparable and both sides to use the same standard.
    if variant.id == snapshot.baseline.id or variant.standard != snapshot.baseline.standard:
        return False, None
    if deltas is None:
        allowed = set(snapshot.request.allowed_changes)
        deltas = [case_delta(left, right, allowed) for left, right in zip(
            snapshot.baseline.cases, variant.cases, strict=True,
        )]
    comparable = True
    regressions = []
    for left, right, delta in zip(snapshot.baseline.cases, variant.cases, deltas, strict=True):
        if (left.case_id != right.case_id or right.source is None
                or delta.comparability != "comparable"):
            comparable = False
            continue
        if case_verdict(left)[0] == "passed" and case_verdict(right)[0] == "failed":
            regressions.append(right.case_id)
    return comparable, regressions if comparable or regressions else None


def stored_overview_point(row, project_id):
    data = row["snapshot"]
    digest = row["sha256"]
    if snapshot_digest(data) != digest:
        raise ManifestIntegrityError
    if row["source"] == "report":
        snapshot = ScenarioReportSnapshot.model_validate(data)
        if (snapshot.id, snapshot.score.binding.project_id) != (row["id"], project_id):
            raise ManifestIntegrityError
        return snapshot, digest, None
    snapshot = ScenarioComparisonSnapshot.model_validate(data)
    if (snapshot.id, snapshot.project_id) != (row["id"], project_id):
        raise ManifestIntegrityError
    variant = next((item for item in snapshot.candidates if item.id == row["variant"]), None)
    if variant is None:
        raise ManifestIntegrityError
    return snapshot, digest, variant


def overview_results(conn, subject, project_id, pinned=()):
    require_project(conn, subject, project_id)
    trend, recent = [], []
    for row in conn.execute(result_query(subject, project_id, pinned)).mappings():
        (trend if row["section"] == "trend" else recent).append(stored_overview_point(row, project_id))
    standards = [snapshot.score if selected is None else selected.standard
                 for snapshot, _, selected in (*trend, *recent)]
    baseline, regressions = None, None
    if trend and trend[0][2] is not None:
        snapshot, digest, selected = trend[0]
        comparable, changes = comparable_baseline(snapshot, selected)
        if comparable:
            standards.append(snapshot.baseline.standard)
            baseline = (snapshot, digest, snapshot.baseline)
        regressions = len(changes) if changes is not None else None
    titles = suite_titles(conn, project_id, standards)
    series = [point(snapshot, digest, titles, selected) for snapshot, digest, selected in trend]
    return OverviewResults(
        latest=series[0] if series else None, trend=series[::-1],
        recent=[point(snapshot, digest, titles, selected) for snapshot, digest, selected in recent],
        baseline=point(baseline[0], baseline[1], titles, baseline[2]) if baseline else None,
        regressions=regressions, scope_unavailable=bool(pinned and not series),
    )


def comparison_case(case):
    verdict, reason = case_verdict(case)
    return OverviewCase(
        id=case.case_id, verdict=verdict, reason=reason,
        report_path=case.report_path, report_sha256=case.report_sha256, batch_path=case.batch_path,
        rounds=[OverviewRound(
            number=item.number, verdict=item.status, reason=item.reason, run_id=item.run_id,
            run_sha256=item.run_sha256, execution_outcome=item.execution_outcome,
            attempts=len(item.attempts), checks=[OverviewCheck(
                id=check.id, verdict=check.status, reason=check.reason, evidence_path=check.evidence_path,
            ) for check in item.checks],
        ) for item in case.rounds],
    )


def overview_detail(conn, subject, project_id, source, identifier, digest, selected):
    require_project(conn, subject, project_id)
    if source == "report":
        report = get_scenario_report(conn, subject, project_id, identifier)
        score = report.snapshot.score
        if report.sha256 != digest or selected is not None:
            raise EvaluationNotFound
        run, plan, scenario = load_run_basis(conn, subject, project_id, score.run_id)
        if run.sha256 != score.run_sha256:
            raise ManifestIntegrityError
        standard = get_version(conn, subject, project_id, score.scenario_id, score.scenario_version)
        if (len(plan.manifest.scenarios) != 1 or standard.snapshot.case_ids != [scenario.case.id]
                or score.scenario_sha256 != standard.snapshot_sha256
                or report.snapshot.kind != "import" or report.snapshot.original_report_path is not None):
            raise EvaluationNotFound
        return OverviewDetail(
            result=point(report.snapshot, digest, {(score.suite_id, score.suite_version_id): standard.snapshot.suite_title}),
            variants=[], baseline=None, regression_cases=None, comparison=None,
            cases=[OverviewCase(
                id=score.binding.case_id, verdict=score.result,
                reason="pending_evidence" if score.result == "pending" else None,
                report_path=report.snapshot.report_path, report_sha256=digest, batch_path=None,
                rounds=[OverviewRound(
                    number=1, verdict=score.result, reason=score.reason, run_id=score.run_id,
                    run_sha256=score.run_sha256, execution_outcome=None, attempts=0,
                    checks=[OverviewCheck(
                        id=check.criterion_id, verdict=check.status, reason=check.reason,
                        evidence_path=(report.snapshot.evidence_links.checks.get(check.criterion_id)
                                       if report.snapshot.evidence_links else None),
                    ) for check in score.checks],
                )],
            )],
        )
    comparison = read_scenario_comparison(conn, subject, project_id, identifier)
    snapshot = comparison.snapshot
    variants = (snapshot.baseline, *snapshot.candidates)
    variant = next((item for item in variants if item.id == selected), None)
    if variant is None or digest != comparison.sha256:
        raise EvaluationNotFound
    delta = next((entry for entry in comparison.deltas if entry.candidate_id == variant.id), None)
    comparable, changes = comparable_baseline(snapshot, variant, delta.cases if delta else None)
    titles = suite_titles(conn, project_id, (item.standard for item in variants))
    reference = point(snapshot, digest, titles, snapshot.baseline)
    cases = [comparison_case(case) for case in variant.cases]
    paired = None
    if delta is not None:
        paired = OverviewComparison(
            baseline=reference, comparability=delta.comparability,
            cases=[OverviewComparisonCase(
                baseline=comparison_case(left), candidate=right,
                comparability=conditions.comparability, differences=conditions.differences,
                regressed=right.id in (changes or ()),
            ) for left, right, conditions in zip(snapshot.baseline.cases, cases, delta.cases, strict=True)],
        )
    return OverviewDetail(
        result=point(snapshot, digest, titles, variant), cases=cases,
        variants=[point(snapshot, digest, titles, item) for item in variants],
        baseline=reference if comparable else None, regression_cases=changes, comparison=paired,
    )


def overview_run_sources(conn, subject, project_id, *, board=False):
    def activity(kind, identifier, assessment, case, agent, version, source, status, time,
                 executed=UNRECORDED, captured=UNRECORDED):
        return select(
            literal(kind).label("kind"), cast(identifier, String).label("id"),
            assessment.label("assessment_id"), case.label("case_id"), agent.label("agent_id"),
            version.label("version"), source.label("origin"), status.label("status"),
            time.label("time"), executed.label("executed"), captured.label("captured"),
        )

    record, batch, job, plan = assessment_runs.c, trial_batches.c, runs.c, assessments.c
    binding, evidence = record.snapshot["binding"], record.snapshot["evidence"]
    stored = activity(
        "record", record.run_id, record.assessment_id, binding["case_id"].astext,
        binding["agent_id"].astext, binding["version_id"].astext, evidence["source"].astext,
        evidence["status"].astext, cast(func.coalesce(evidence["ended_at"].astext,
                                                    evidence["started_at"].astext), DateTime(timezone=True)),
        evidence["execution"].astext.is_not(None), evidence["framework_capture"].astext.is_not(None),
    ).where(record.project_id == project_id,
            visible_evidence(conn, subject, project_id, run_id=record.run_id),
            visible_evidence(conn, subject, project_id, assessment_id=record.assessment_id))
    has_holdout = has_holdout_table(conn)
    trials = activity(
        "trial", batch.id, batch.assessment_id, batch.plan["request"]["case_id"].astext,
        plan.manifest["version"]["agent_id"].astext, plan.manifest["version"]["id"].astext,
        literal("trial"), batch.status, batch.created_at,
    ).select_from(trial_batches.join(
        assessments, (plan.project_id == batch.project_id) & (plan.id == batch.assessment_id),
    )).where(batch.project_id == project_id,
             visible_evidence(conn, subject, project_id, assessment_id=batch.assessment_id, has_table=has_holdout),
             visible_batch_trials(conn, subject, project_id, has_table=has_holdout))
    queued = activity(
        "queue", job.id, literal(None), literal(None), job.agent_id, job.version_id,
        literal("queue"), job.status, job.created_at,
    ).where(job.project_id == project_id)
    if board:
        stored = stored.select_from(assessment_runs.join(
            assessments, (plan.project_id == record.project_id) & (plan.id == record.assessment_id),
        )).add_columns(
            plan.manifest["goal"].astext.label("title"),
            literal(None, type_=DateTime(timezone=True)).label("lease_until"),
            literal(None, type_=Text).label("stop_reason"),
        )
        trials = trials.add_columns(
            plan.manifest["goal"].astext.label("title"),
            batch.lease_until.label("lease_until"),
            func.coalesce(batch.execution_stop, batch.trials[-1]["stop_reason"].astext).label("stop_reason"),
        )
        queued = queued.add_columns(
            job.agent_id.label("title"), job.lease_until.label("lease_until"),
            literal(None, type_=Text).label("stop_reason"),
        )
    return stored, trials, queued


def overview_runs(conn, subject, project_id, after):
    require_project(conn, subject, project_id)
    stored, trials, queued = overview_run_sources(conn, subject, project_id)
    activity_rows = union_all(stored, trials, queued).subquery()
    query = select(activity_rows)
    if after:
        cols = activity_rows.c
        tie = tuple_(cols.kind, cols.id) > tuple_(after.kind, after.id)
        later = cols.time.is_(None) & tie
        if after.time is not None:
            later = (cols.time < after.time) | ((cols.time == after.time) & tie) | cols.time.is_(None)
        query = query.where(later)
    rows = conn.execute(query.order_by(
        activity_rows.c.time.desc().nulls_last(), activity_rows.c.kind, activity_rows.c.id,
    ).limit(RUN_LIMIT + 1)).mappings().all()
    result = []
    for row in rows[:RUN_LIMIT]:
        fields = dict(row)
        executed, captured = fields.pop("executed"), fields.pop("captured")
        if fields["kind"] == "record":
            fields["origin"] = run_origin(fields["origin"], has_execution=executed,
                                          has_framework_capture=captured)
        result.append(OverviewRun.model_validate(fields))
    cursor = None
    if len(rows) > RUN_LIMIT:
        last = result[-1]
        cursor = OverviewRunCursor(id=last.id, kind=last.kind, time=last.time)
    return OverviewRunPage(items=result, next=cursor)
