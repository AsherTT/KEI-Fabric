"""Authorized discovery and question-level reads of existing frozen comparisons."""

import re
from datetime import datetime
from typing import Literal
from uuid import UUID

from sqlalchemy import Text, case, cast, func, or_, select, tuple_
from sqlalchemy.dialects.postgresql import JSONB, JSONPATH

from kei_hub.modules.analysis_reports import DirectoryPosition, read_directory_page
from kei_hub.modules.assessment_batch_queue import trial_batches
from kei_hub.modules.assessment_runs import assessment_runs
from kei_hub.modules.assessment_trials import visible_batch_trials
from kei_hub.modules.experiments import EvaluationNotFound, ManifestIntegrityError, snapshot_digest
from kei_hub.modules.holdout_access import restricted_evidence, visible_evidence
from kei_hub.modules.project_overview import (
    comparison_catalog,
    contains_restricted,
    json_values,
    require_project,
)
from kei_hub.modules.projects import Digest, Key, Record
from kei_hub.modules.scenario_comparison_results import (
    CONDITION_LABELS,
    CompareBatchSource,
    ComparedCase,
    ComparedVariant,
    ConditionDifference,
    case_delta,
    condition_difference,
)
from kei_hub.modules.scenario_comparisons import read_scenario_comparison
from kei_hub.modules.scenario_reports import scenario_reports
from kei_hub.modules.trial_evidence import TrialDetail

PairState = Literal['effective', 'pending', 'unpaired', 'different', 'missing', 'unverified']
PairVerdict = Literal['passed', 'failed', 'pending']
BUILD_CHANGES = {'build', 'model', 'prompt', 'parameters', 'tools'}


class ComparisonEntry(Record):
    id: UUID
    sha256: Digest
    recorded_at: datetime
    baseline: Key
    candidates: list[Key]


class ComparisonDirectory(DirectoryPosition):
    items: list[ComparisonEntry]


class QuestionPair(Record):
    case_id: Key
    state: PairState
    critical: bool
    baseline_result: PairVerdict | None
    candidate_result: PairVerdict | None
    differences: list[ConditionDifference]


class RoundCoverage(Record):
    case_id: Key
    number: int
    cohort: Literal['normal', 'controlled', 'unknown']
    executed: bool
    judged: bool
    independent: bool


class ComparisonDetail(Record):
    id: UUID
    sha256: Digest
    recorded_at: datetime
    scenario_id: UUID
    allowed: list[str]
    candidates: list[Key]
    baseline: ComparedVariant
    candidate: ComparedVariant
    pairs: list[QuestionPair]
    baseline_rounds: list[RoundCoverage]
    candidate_rounds: list[RoundCoverage]


def discovery_query(conn, subject, project):
    private = restricted_evidence(subject, project).cte('analysis_holdout')
    catalog = comparison_catalog(project, subject, private)
    data = catalog.c.snapshot
    scope = data['request']
    report, run, batch = scenario_reports.c, assessment_runs.c, trial_batches.c
    hidden_plan_reports = select(report.id).select_from(scenario_reports.join(
        assessment_runs, (report.project_id == run.project_id) & (report.run_id == run.run_id),
    ).join(private, private.c.private_assessment_id == run.assessment_id)).where(run.project_id == project)
    hidden_batch_trials = select(batch.id).where(batch.project_id == project,
                                               ~visible_batch_trials(conn, subject, project))
    requested = json_values(scope, '$.baseline.cases.*.report_id').op('||')(
        json_values(scope, '$.candidates[*].cases.*.report_id'),
    )
    sources = json_values(data, '$.baseline.cases[*].source.report_id').op('||')(
        json_values(data, '$.candidates[*].cases[*].source.report_id'),
    )
    batches = json_values(data, '$.baseline.cases[*].source.batch_id').op('||')(
        json_values(data, '$.candidates[*].cases[*].source.batch_id'),
    )
    return select(catalog).where(
        ~contains_restricted(sources.op('||')(requested), hidden_plan_reports.subquery().c.id),
        ~contains_restricted(batches, hidden_batch_trials.subquery().c.id),
    ).subquery('analysis_visible_comparisons')


def related_candidates(data, project, report_id, run_id, source_digest):
    candidates = json_values(data, '$.candidates[*].id')
    if report_id is None and run_id is None:
        return candidates
    if report_id is not None:
        source = scenario_reports.c
        identifier = str(report_id)
        stored = select(source.sha256).where(source.project_id == project, source.id == report_id)
        match = '.cases[*] ? (@.source.kind == "report" && @.source.report_id == $id && @.report_sha256 == $digest)'
    else:
        source = assessment_runs.c
        identifier = run_id
        stored = select(source.sha256).where(source.project_id == project, source.run_id == run_id)
        match = '.cases[*].rounds[*] ? (@.run_id == $id && @.run_sha256 != null && @.run_sha256 == $digest)'
    if source_digest is not None:
        stored = stored.where(source.sha256 == source_digest)
    variables = func.jsonb_build_object('id', identifier, 'digest', stored.scalar_subquery())
    baseline = func.jsonb_path_exists(data['baseline'], cast('$' + match, JSONPATH), variables)
    matching = func.jsonb_path_query_array(
        data, cast('$.candidates[*] ? (exists (@' + match + ')).id', JSONPATH), variables,
    )
    return cast(case((baseline, candidates), else_=matching), JSONB)


def read_comparison_directory(conn, subject, project, after, search, report_id, run_id, *, source_digest=None, before=False):
    require_project(conn, subject, project)
    visible = discovery_query(conn, subject, project).c
    data = visible.snapshot
    candidates = related_candidates(data, project, report_id, run_id, source_digest)
    directory = select(visible.id, visible.sha256, visible.recorded_at,
                       data['baseline']['id'].astext.label('baseline'),
                       candidates.label('candidates'))
    if report_id is not None or run_id is not None:
        directory = directory.where(func.jsonb_array_length(candidates) > 0)
    if search:
        directory = directory.where(or_(
            cast(visible.id, Text).icontains(search, autoescape=True),
            data['baseline']['id'].astext.icontains(search, autoescape=True),
            cast(candidates, Text).icontains(search, autoescape=True),
        ))
    items, position = read_directory_page(conn, directory.subquery(), after, ComparisonEntry, before=before)
    return ComparisonDirectory(items=items, **position)


def retained_result(case: ComparedCase) -> PairVerdict | None:
    if len(case.rounds) != 1 or case.rounds[0].run_id is None or case.rounds[0].run_sha256 is None:
        return None
    return case.rounds[0].status


def question_pair(left, right, delta, allowed, controlled=False):
    before, after = retained_result(left), retained_result(right)
    differences = [
        change for name in CONDITION_LABELS if name != 'price_list'
        if (change := condition_difference(name, left.conditions.get(name), right.conditions.get(name), allowed))
        is not None
    ]
    differences.extend(change for change in delta.differences if change.round is not None)
    critical = any(check.critical for side in (left, right) for item in side.rounds for check in item.checks)
    if not left.source or not right.source:
        state = 'unpaired'
    elif any(not any(item.run_id for item in side.rounds) for side in (left, right)):
        state = 'missing'
    elif any(change.disposition == 'unexpected' for change in differences) or left.mode != right.mode:
        state = 'different'
    elif controlled or any(change.disposition == 'unverified' for change in differences) or before is None or after is None:
        state = 'unverified'
    else:
        state = 'pending' if 'pending' in (before, after) else 'effective'
    return QuestionPair(case_id=left.case_id, state=state, critical=critical,
                        baseline_result=before, candidate_result=after, differences=differences)


def _batch_reference(project, case, item):
    if isinstance(case.source, CompareBatchSource):
        return case.source.assessment_id, case.source.batch_id
    path = item.trial_path or ''
    match = re.fullmatch(
        rf'/api/v1/projects/{re.escape(project)}/assessments/([a-f0-9-]{{36}})/trial-batches/([a-f0-9-]{{36}})/trials/(\d+)',
        path,
    )
    if match and int(match[3]) == item.trial_number:
        return UUID(match[1]), UUID(match[2])
    return None


def _coverage(conn, subject, project, variants):
    references = {_batch_reference(project, case, item) for variant in variants for case in variant.cases for item in case.rounds}
    references.discard(None)
    sites = {}
    if references:
        cols = trial_batches.c
        rows = conn.execute(select(cols.id, cols.assessment_id, cols.plan, cols.plan_sha256, cols.trials).where(
            cols.project_id == project, tuple_(cols.assessment_id, cols.id).in_(references),
            visible_evidence(conn, subject, project, assessment_id=cols.assessment_id),
            visible_batch_trials(conn, subject, project),
        )).mappings()
        for row in rows:
            if snapshot_digest(row['plan']) != row['plan_sha256']:
                raise ManifestIntegrityError
            request = row['plan']['request']
            trials = {item.number: item for value in row['trials'] if (item := TrialDetail.model_validate(value))}
            controls = {control['trial'] for control in request.get('controls', ())}
            sites[row['assessment_id'], row['id']] = trials, controls, request['mode']

    def coverage(case, item):
        cohort = 'unknown'
        executed = independent = False
        pointer = _batch_reference(project, case, item)
        if pointer in sites:
            trials, controls, mode = sites[pointer]
            number = item.trial_number or item.number
            trial = trials.get(number)
            if trial is None and not item.run_id or trial is not None and (
                trial.run_id, trial.run_sha256,
            ) == (item.run_id, item.run_sha256):
                cohort = 'controlled' if number in controls else 'normal'
                executed = trial is not None and trial.execution_complete
                independent = bool(executed and trial and not trial.prior_turns and cohort == 'normal' and mode == 'independent'
                                   and item.status in ('passed', 'failed'))
        return RoundCoverage(case_id=case.case_id, number=item.number, cohort=cohort, executed=executed,
                             judged=bool(item.run_id and item.status in ('passed', 'failed')), independent=independent)

    return [[coverage(case, item) for case in variant.cases for item in case.rounds] for variant in variants]


def read_comparison_variant(conn, subject, project, identifier, digest, candidate_id, *,
                            report_id=None, run_id=None, source_digest=None):
    require_project(conn, subject, project)
    visible = discovery_query(conn, subject, project).c
    related = related_candidates(visible.snapshot, project, report_id, run_id, source_digest)
    candidates = conn.scalar(select(related).where(visible.id == identifier))
    if not candidates or candidate_id not in candidates:
        raise EvaluationNotFound
    view = read_scenario_comparison(conn, subject, project, identifier)
    if digest != view.sha256:
        raise ManifestIntegrityError
    snapshot = view.snapshot
    candidate = next((item for item in snapshot.candidates if item.id == candidate_id), None)
    if candidate is None:
        raise EvaluationNotFound
    baseline = snapshot.baseline
    others = {case.case_id: case for case in candidate.cases}
    if len(others) != len(baseline.cases) or set(others) != {case.case_id for case in baseline.cases}:
        raise ManifestIntegrityError
    allowed = set(snapshot.request.allowed_changes) & BUILD_CHANGES
    baseline_rounds, candidate_rounds = _coverage(conn, subject, project, (baseline, candidate))
    controlled = {item.case_id for item in baseline_rounds + candidate_rounds if item.cohort == 'controlled'}
    pairs = [question_pair(case, others[case.case_id], case_delta(case, others[case.case_id], allowed), allowed,
                           controlled=case.case_id in controlled) for case in baseline.cases]
    return ComparisonDetail(id=identifier, sha256=digest, recorded_at=snapshot.created_at,
                            scenario_id=snapshot.request.scenario_id, allowed=sorted(allowed),
                            candidates=candidates, baseline=baseline,
                            candidate=candidate, pairs=pairs, baseline_rounds=baseline_rounds, candidate_rounds=candidate_rounds)
