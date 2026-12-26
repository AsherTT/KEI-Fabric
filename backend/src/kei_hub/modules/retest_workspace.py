"""Discover existing issues and save narrowly scoped retest snapshots."""

from typing import Literal
from uuid import UUID

from pydantic import AwareDatetime
from sqlalchemy import Text, and_, case, cast, func, or_, select

from kei_hub.api.projects import require_cutover_writer, require_project_write
from kei_hub.modules.analysis_reports import (
    DirectoryPosition,
    ReportDirectory,
    ReportEntry,
    read_directory_page,
    visible_report_entries,
)
from kei_hub.modules.assessment_runs import assessment_runs
from kei_hub.modules.cutover_guard import get_cutover
from kei_hub.modules.experiments import EvaluationNotFound
from kei_hub.modules.holdout_access import calibrations, restricted_evidence
from kei_hub.modules.issues import (
    Issue,
    QualityActionConflict,
    Retest,
    UnlinkedIssue,
    get_issue,
    get_retest,
    issues,
    retest_row,
    retests,
)
from kei_hub.modules.project_overview import comparison_catalog, contains_restricted, json_values
from kei_hub.modules.projects import Digest, EnrollmentConflict, Key, Record, projects
from kei_hub.modules.scenario_comparison_evidence import resolve_standard
from kei_hub.modules.scenario_issue_evidence import (
    ScenarioRetestSubmission,
    retest_pair_has_missing_evidence,
)
from kei_hub.modules.scenario_issues import (
    ScenarioIssue,
    ScenarioRetest,
    find_scenario_issue,
    open_scenario_retest,
    read_scenario_retest,
)
from kei_hub.modules.scenario_reports import scenario_reports
from kei_hub.modules.verifier import diagnoses

SourceKind = Literal["report", "diagnostic", "comparison"]
HistoricalChoice = Literal["hold", "adoptable"]


class IssueEntry(Record):
    id: UUID
    recorded_at: AwareDatetime
    kind: Literal["scenario", "legacy"]
    case_id: Key | None
    source_sha256: Digest | None
    reference_kind: SourceKind | None


class IssueDirectory(DirectoryPosition):
    items: list[IssueEntry]


class IssueDetail(Record):
    scenario: ScenarioIssue | None
    legacy: Issue | UnlinkedIssue | None
    can_save: bool


class RetestEntry(Record):
    id: UUID
    recorded_at: AwareDatetime
    sha256: Digest | None
    repair_version: Key
    decision: HistoricalChoice | None


class RetestDirectory(DirectoryPosition):
    items: list[RetestEntry]


class RetestGates(Record):
    batch: Literal["unlinked"] = "unlinked"
    normal_control: Literal["passed", "regressed", "missing", "incomparable"]
    critical: Literal["unlinked"] = "unlinked"
    scorer_use: Literal["unlinked", "purpose_unconfirmed"]


class WorkspaceRetestDetail(Record):
    scenario: ScenarioRetest | None
    legacy: Retest | None
    created_by_me: bool | None
    gates: RetestGates | None


class IdentifiedRetest(ScenarioRetestSubmission):
    id: UUID


class LocalRetestSubmission(Record):
    issue_sha256: Digest
    confirmed: Literal[True]
    source: IdentifiedRetest


def restricted_sources(project, subject):
    private = restricted_evidence(subject, project).cte("retest_held_evidence")
    runs = assessment_runs.c
    held_runs = select(private.c.run_id).union(select(runs.run_id).join(
        private, private.c.private_assessment_id == runs.assessment_id,
    ).where(runs.project_id == project)).cte("retest_held_runs")
    report = scenario_reports.c
    held_reports = select(report.id).join(held_runs, held_runs.c.run_id == report.run_id).where(
        report.project_id == project,
    ).cte("retest_held_reports")
    return private, held_runs, held_reports


def visible_cases(cases, private, runs, reports):
    return and_(
        ~contains_restricted(json_values(cases, "$[*].rounds[*].run_id ? (@ != null)"), runs.c.run_id),
        ~contains_restricted(json_values(cases, "$[*].source.assessment_id"), private.c.private_assessment_id),
        ~contains_restricted(json_values(cases, "$[*].source.report_id"), reports.c.id),
    )


def visible_standard(selection, project, subject):
    study = calibrations.c
    return or_(selection["kind"].astext == "published", and_(selection["kind"].astext == "calibrated",
        select(study.id).where(
            study.project_id == project, cast(study.id, Text) == selection["calibration_id"].astext,
            study.frozen.is_not(None), study.header["created_by"].astext == subject,
        ).exists(),
    ))


def list_workspace_issues(conn, subject, project, *, source, source_id, source_sha, check, variant, case_id,
                          round_, after, before):
    private, held_runs, held_reports = restricted_sources(project, subject)
    compare = comparison_catalog(project, subject, private).c
    issue, legacy = issues.c, diagnoses.c
    data = issue.scenario_source
    reference, original = data["reference"], data["original"]
    kind = reference["kind"].astext
    binding = case(
        (kind == "report", reference["report_id"].astext),
        (kind == "diagnostic", reference["run_id"].astext),
        else_=reference["comparison_id"].astext,
    )
    check_id = case(
        (kind == "report", reference["criterion_id"].astext),
        (kind == "diagnostic", reference["finding_id"].astext),
        else_=reference["check_id"].astext,
    )
    directory = select(
        issue.id, issue.created_at.label("recorded_at"), issue.scenario_source_sha256.label("source_sha256"),
        case((issue.scenario_source_key.is_(None), "legacy"), else_="scenario").label("kind"),
        func.coalesce(original["case_id"].astext, legacy.case_id).label("case_id"),
        kind.label("reference_kind"),
    ).select_from(issues.outerjoin(diagnoses, and_(legacy.project_id == issue.project_id, legacy.id == issue.diagnosis_id))).where(
        issue.project_id == project,
        or_(issue.scenario_source_key.is_(None), and_(
            visible_standard(data["standard"], project, subject),
            or_(
                and_(kind == "comparison", select(compare.id).where(
                    cast(compare.id, Text) == binding, compare.sha256 == data["source_sha256"].astext,
                ).correlate(issues).exists()),
                and_(kind.in_(("report", "diagnostic")),
                     visible_cases(func.jsonb_build_array(original), private, held_runs, held_reports)),
            ),
        )),
    )
    if source:
        directory = directory.where(kind == source, binding == source_id, data["source_sha256"].astext == source_sha)
    if check:
        directory = directory.where(check_id == check)
    if case_id:
        directory = directory.where(func.coalesce(original["case_id"].astext, legacy.case_id) == case_id)
    if variant:
        directory = directory.where(reference["variant_id"].astext == variant)
    if round_:
        directory = directory.where(reference["round"].astext == str(round_))
    entries, position = read_directory_page(conn, directory.subquery(), after, IssueEntry, before=before)
    return IssueDirectory(items=entries, **position)


def workspace_issue(conn, subject, project, issue_id, role, *, issue_sha=None):
    scenario = find_scenario_issue(conn, subject, project, issue_id)
    if scenario is None:
        if issue_sha is not None:
            raise EvaluationNotFound
        return IssueDetail(scenario=None, legacy=get_issue(conn, subject, project, issue_id), can_save=False)
    if issue_sha is not None and issue_sha != scenario.source_sha256:
        raise EvaluationNotFound
    policy = get_cutover(conn, project)
    can_save = role in ("admin", "member") and (not policy.enforce_single_writer or policy.authoritative_writer == "scenario")
    return IssueDetail(scenario=scenario, legacy=None, can_save=can_save)


def workspace_retest_history(conn, subject, project, issue, *, after, before):
    retest = retests.c
    scenario = issue.scenario is not None
    issue_id = issue.scenario.id if scenario else issue.legacy.id
    directory = select(
        retest.id, retest.created_at.label("recorded_at"), retest.repair_version_id.label("repair_version"),
        retest.scenario_sha256.label("sha256"), retest.decision["record"]["choice"].astext.label("decision"),
    ).where(retest.project_id == project, retest.issue_id == issue_id)
    if scenario:
        private, runs, reports = restricted_sources(project, subject)
        data = retest.scenario_snapshot
        result = data["results"]
        cases = func.jsonb_build_array(result["wrong_case"]["repaired"], result["control_case"]["original"],
                                      result["control_case"]["repaired"])
        directory = directory.where(data.is_not(None), visible_standard(data["repair_standard"], project, subject),
                                    visible_cases(cases, private, runs, reports))
    else:
        directory = directory.where(retest.scenario_snapshot.is_(None))
    entries, position = read_directory_page(conn, directory.subquery(), after, RetestEntry, before=before)
    return RetestDirectory(items=entries, **position)


def retest_view(conn, retest, subject):
    snapshot = retest.snapshot
    result = snapshot.results
    control = result.control_case
    if control.difference.comparability == "incomparable":
        status = "incomparable"
    elif "control_regressed" in result.blockers:
        status = "regressed"
    elif (retest_pair_has_missing_evidence(conn, subject, snapshot.project_id, control) or control.repaired.counts.planned == 0
          or control.repaired.counts.passed != control.repaired.counts.planned):
        status = "missing"
    else:
        status = "passed"
    return WorkspaceRetestDetail(
        scenario=retest, legacy=None, created_by_me=snapshot.created_by == subject,
        gates=RetestGates(normal_control=status, scorer_use=(
            "purpose_unconfirmed" if snapshot.repair_standard.kind == "calibrated" else "unlinked"
        )),
    )


def workspace_retest(conn, subject, project, issue, retest_id, *, sha=None):
    if issue.scenario is None:
        if sha is not None or issue.legacy.diagnosis is None:
            raise EvaluationNotFound
        legacy = get_retest(conn, subject, project, issue.legacy.id, retest_id)
        return WorkspaceRetestDetail(legacy=legacy, scenario=None, created_by_me=None, gates=None)
    retest = read_scenario_retest(conn, subject, issue.scenario, retest_id)
    if sha is not None and retest.sha256 != sha:
        raise EvaluationNotFound
    return retest_view(conn, retest, subject)


def workspace_retest_reports(conn, subject, project, issue, *, control, case_id, version, after, before):
    if issue.scenario is None:
        raise EvaluationNotFound
    source = issue.scenario.source
    standard = resolve_standard(conn, subject, project, source.scenario_id, source.standard)
    report = scenario_reports.c
    score = report.snapshot["score"]
    binding = score["binding"]
    directory = visible_report_entries(conn, subject, project).where(
        report.scenario_id == source.scenario_id, report.scenario_version == standard.version,
        score["scenario_sha256"].astext == source.standard_sha256, binding["agent_id"].astext == source.build.agent_id,
    )
    if control:
        directory = directory.where(
            binding["version_id"].astext == source.build.version_id, binding["case_id"].astext != source.original.case_id,
            score["result"].astext == "passed",
        )
    else:
        directory = directory.where(binding["version_id"].astext != source.build.version_id)
    if case_id:
        directory = directory.where(binding["case_id"].astext == case_id)
    if version:
        directory = directory.where(binding["version_id"].astext == version)
    entries, position = read_directory_page(conn, directory.subquery(), after, ReportEntry, before=before)
    return ReportDirectory(items=entries, **position)


def save_local_retest(conn, subject, project, issue_id, body):
    require_project_write(conn, project, subject)
    require_cutover_writer(conn, project, "scenario")
    # Order the source permission snapshot with holdout intake, like the review writer.
    conn.execute(select(projects.c.id).where(projects.c.id == project).with_for_update(read=True)).scalar_one()
    issue = find_scenario_issue(conn, subject, project, issue_id)
    if issue is None or issue.source_sha256 != body.issue_sha256:
        raise EvaluationNotFound
    data = body.source
    if data.allowed_changes != ["build"]:
        raise QualityActionConflict("局部复测只接受构建变更")
    if retest_row(conn, project, data.id) is not None:
        read_scenario_retest(conn, subject, issue, data.id)
    try:
        result = open_scenario_retest(conn, subject, issue, data.id, data)
    except EnrollmentConflict:
        # A concurrent request may have committed after the first lookup. Recheck that
        # both the problem and every saved source can still be read before a conflict.
        read_scenario_retest(conn, subject, issue, data.id)
        raise
    return retest_view(conn, result, subject)
