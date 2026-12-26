"""Read saved report versions and their bound run without changing either object."""

from typing import Literal
from uuid import UUID

from pydantic import AwareDatetime
from sqlalchemy import DateTime, Text, and_, cast, func, or_, select, tuple_

from kei_hub.modules.assessment_reports import AssessmentReport, evaluate
from kei_hub.modules.assessment_runs import assessment_runs, load_run_basis
from kei_hub.modules.experiments import EvaluationNotFound, ManifestIntegrityError, snapshot_digest
from kei_hub.modules.holdout_access import has_holdout_table, visible_evidence
from kei_hub.modules.project_overview import require_project
from kei_hub.modules.projects import Digest, Key, Record
from kei_hub.modules.run_board import ambiguous_round_sources, original_results
from kei_hub.modules.run_evidence import read_attempt_evidence
from kei_hub.modules.scenario_library import get_version
from kei_hub.modules.scenario_reports import (
    FrozenScenarioReport,
    get_scenario_report,
    scenario_reports,
)
from kei_hub.modules.scenario_scoring import match_published_case

ANALYSIS_PAGE_SIZE = 8
ReportKind = Literal['import', 'rejudge', 'read_time']


class AnalysisCursor(Record):
    recorded_at: AwareDatetime
    id: UUID


class ReportEntry(Record):
    id: UUID
    sha256: Digest
    kind: Literal['import', 'rejudge']
    recorded_at: AwareDatetime
    run_id: str
    run_sha256: Digest
    case_id: Key
    scenario_id: UUID
    scenario_version: int
    version: Key


class DirectoryPosition(Record):
    total: int
    start: int
    previous: AnalysisCursor | None
    next: AnalysisCursor | None


class ReportDirectory(DirectoryPosition):
    items: list[ReportEntry]


class ReportDetail(Record):
    kind: ReportKind
    sha256: Digest
    question: str
    critical: bool
    read_time: AssessmentReport | None = None
    saved: FrozenScenarioReport | None = None


class UnavailableRunReport(Record):
    kind: Literal['unlinked', 'inconsistent']


def visible_report_entries(conn, subject, project):
    report, run = scenario_reports.c, assessment_runs.c
    snapshot = report.snapshot
    score = snapshot['score']
    binding = score['binding']
    has_table = has_holdout_table(conn)
    return select(
        report.id, report.sha256, snapshot['kind'].astext.label('kind'),
        cast(snapshot['created_at'].astext, DateTime(timezone=True)).label('recorded_at'),
        report.run_id, run.sha256.label('run_sha256'), binding['case_id'].astext.label('case_id'),
        report.scenario_id, report.scenario_version, binding['version_id'].astext.label('version'),
    ).select_from(scenario_reports.join(assessment_runs, and_(
        report.project_id == run.project_id, report.run_id == run.run_id,
    ))).where(
        report.project_id == project,
        visible_evidence(conn, subject, project, run_id=run.run_id, has_table=has_table),
        visible_evidence(conn, subject, project, assessment_id=run.assessment_id, has_table=has_table),
        score['run_sha256'].astext == run.sha256, binding == run.snapshot['binding'],
        snapshot['id'].astext == cast(report.id, Text),
        snapshot['kind'].astext.in_(('import', 'rejudge')),
    )


def read_report_directory(conn, subject, project, after, search, run_id, *, before=False):
    require_project(conn, subject, project)
    report = scenario_reports.c
    binding = report.snapshot['score']['binding']
    choices = visible_report_entries(conn, subject, project)
    if run_id is not None:
        choices = choices.where(report.run_id == run_id)
    if search:
        choices = choices.where(or_(*(
            value.icontains(search, autoescape=True)
            for value in (report.run_id, cast(report.id, Text), binding['case_id'].astext)
        )))
    directory = choices.subquery()
    items, position = read_directory_page(conn, directory, after, ReportEntry, before=before)
    return ReportDirectory(items=items, **position)


def read_directory_page(conn, directory, after, model, *, before=False):
    # Rank the authorized directory once, before limiting either seek direction.
    # Counting it separately repeats the frozen comparisons' source authorization.
    ranked = select(
        directory,
        func.row_number().over(order_by=(directory.c.recorded_at.desc(), directory.c.id.desc())).label('position'),
        func.count().over().label('scope_total'),
    ).subquery()
    cols = ranked.c
    key = tuple_(cols.recorded_at, cols.id)
    page = select(ranked)
    reverse = before and after is not None
    if after:
        boundary = tuple_(after.recorded_at, after.id)
        page = page.where(key > boundary if reverse else key < boundary)
    order = (cols.recorded_at, cols.id) if reverse else (cols.recorded_at.desc(), cols.id.desc())
    rows = list(conn.execute(page.order_by(*order).limit(ANALYSIS_PAGE_SIZE)).mappings())
    if not rows:
        total = conn.scalar(select(func.count()).select_from(directory)) if after else 0
        return [], {'total': total, 'start': 0, 'previous': after if total and not reverse else None,
                    'next': after if total and reverse else None}
    if reverse:
        rows.reverse()
    fields = tuple(directory.c.keys())
    items = [model.model_validate({field: row[field] for field in fields}) for row in rows]
    first, last = (AnalysisCursor(recorded_at=item.recorded_at, id=item.id) for item in (items[0], items[-1]))
    total, start = rows[0]['scope_total'], rows[0]['position']
    return items, {'total': total, 'start': start, 'previous': first if start > 1 else None,
                   'next': last if rows[-1]['position'] < total else None}


def _read_time(run, plan, scenario):
    criterion = next((item for item in plan.manifest.rule.criteria if item.id == scenario.case.criterion_id), None)
    if criterion is None:
        raise ManifestIntegrityError
    judgment = evaluate(plan, scenario, run, criterion)
    return ReportDetail(kind='read_time', sha256=snapshot_digest(judgment.model_dump(mode='json')),
                        question=scenario.case.input_text, critical=scenario.case.critical, read_time=judgment)


def _saved_detail(conn, subject, project, saved, run, plan, scenario):
    score = saved.snapshot.score
    published = get_version(conn, subject, project, score.scenario_id, score.scenario_version)
    if (score.run_sha256, score.binding, score.scenario_sha256, score.suite_id, score.suite_version_id,
        score.rule_id, score.rule_version_id) != (
        run.sha256, run.snapshot.binding, published.snapshot_sha256, plan.manifest.suite_id,
        plan.manifest.suite_version_id, plan.manifest.rule.id, plan.manifest.rule.version_id,
    ):
        raise ManifestIntegrityError
    match_published_case(published, plan, scenario.case)
    return ReportDetail(kind=saved.snapshot.kind, sha256=saved.sha256, question=scenario.case.input_text,
                        critical=scenario.case.critical, saved=saved)


def read_report_version(conn, subject, project, kind, identifier, digest):
    if kind == 'read_time':
        detail = _read_time(*load_run_basis(conn, subject, project, identifier))
    else:
        try:
            report_id = UUID(identifier)
        except ValueError as exc:
            raise EvaluationNotFound from exc
        saved = get_scenario_report(conn, subject, project, report_id, require_visible_plan=True)
        detail = _saved_detail(conn, subject, project, saved,
                               *load_run_basis(conn, subject, project, saved.snapshot.score.run_id))
    if detail.kind != kind or detail.sha256 != digest:
        raise ManifestIntegrityError
    return detail


class DiagnosisAttempt(Record):
    assessment: UUID
    batch: UUID
    round: int
    attempt: int


def exact_attempt(conn, subject, project, located: DiagnosisAttempt, run_id, run_sha256):
    evidence = read_attempt_evidence(conn, subject, project, located.assessment, located.batch,
                                     located.round, located.attempt)
    if (evidence.id, evidence.run_sha256) != (run_id, run_sha256):
        raise ManifestIntegrityError
    return evidence


def resolve_run_report(conn, subject, project, run_id, run_sha256, located, *, read_time=False):
    run, plan, scenario = load_run_basis(conn, subject, project, run_id)
    if run_sha256 != run.sha256:
        raise ManifestIntegrityError
    if located and exact_attempt(conn, subject, project, located, run_id, run.sha256).verdict is None:
        return UnavailableRunReport(kind='unlinked')
    if ambiguous_round_sources(conn, subject, project, {run_id}):
        return UnavailableRunReport(kind='inconsistent')
    if read_time:
        return _read_time(run, plan, scenario)
    originals = conn.execute(original_results(project, {run_id}).limit(2)).mappings().all()
    if not originals:
        return _read_time(run, plan, scenario)
    if len(originals) != 1 or not originals[0]['bound']:
        return UnavailableRunReport(kind='inconsistent')
    row = originals[0]
    saved = FrozenScenarioReport(snapshot=row['snapshot'], sha256=row['sha256'])
    if snapshot_digest(row['snapshot']) != saved.sha256:
        raise ManifestIntegrityError
    return _saved_detail(conn, subject, project, saved, run, plan, scenario)
