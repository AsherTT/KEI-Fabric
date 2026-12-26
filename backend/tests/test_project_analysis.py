"""Check versioned read-only analysis against real PostgreSQL."""

from datetime import UTC, datetime, timedelta
from uuid import uuid4

import pytest
import test_scenario_library
from sqlalchemy import event, func, select
from test_experiments import PROJECT, SUBJECT
from test_run_queue import enrollment
from test_scenario_comparisons import (
    create_plan,
    local_call,
    saved_report,
    seed_comparison_scenario,
    variant,
)
from test_scenario_library import read
from test_scenario_scoring import LOCATION, imported_record

from kei_hub.modules.analysis_comparisons import question_pair
from kei_hub.modules.assessment_runs import assessment_runs
from kei_hub.modules.projects import enroll
from kei_hub.modules.scenario_comparison_results import (
    CONDITION_LABELS,
    CaseDelta,
    ComparedCase,
    ComparisonRound,
    ConditionStamp,
)
from kei_hub.modules.scenario_comparisons import scenario_comparisons
from kei_hub.modules.scenario_reports import scenario_reports

api = test_scenario_library.api
database = test_scenario_library.database


def counts(database):
    with database.connect() as connection:
        return [connection.scalar(select(func.count()).select_from(table))
                for table in (assessment_runs, scenario_reports, scenario_comparisons)]


def test_saved_original_and_rejudgments_and_diagnosis_stay_bound(api, database):
    call = local_call({'owner': api})
    base, scenario, _, _, _ = seed_comparison_scenario(call, PROJECT)
    path = f'{base}/overview/analysis'
    published = scenario + '/versions/1'
    original, _ = saved_report(call, published, 'analysis-original', 'v1', '120 万元')
    score = original['snapshot']['score']
    expected = {'digest': score['run_sha256']}
    read_path = f"{path}/run-report/{score['run_id']}"
    rejudged = [read(api.post(published + '/reports/v2', json={
        'kind': 'rejudge', 'run_id': score['run_id'], 'request_id': str(uuid4()),
    }), 201) for _ in range(2)]
    plan = create_plan(call, base, 'read-time-only-plan', 'v1')
    old_run = imported_record('analysis-only-rejudged', '120 万元', LOCATION)
    bound = read(api.post(f'{base}/assessments/{plan}/scenarios/income/run-records', json=old_run), 201)
    only_rejudged = read(api.post(published + '/reports/v2', json={
        'kind': 'rejudge', 'run_id': 'analysis-only-rejudged', 'request_id': str(uuid4()),
    }), 201)
    before = counts(database)
    selected = read(api.get(read_path, params=expected))
    assert selected['saved'] == original
    assert selected['kind'] == 'import' and selected['sha256'] == original['sha256']
    directories = read(api.get(path + '/reports', params={'run_id': score['run_id']}))
    assert directories['total'] == 3 and not directories['next']
    assert {row['sha256'] for row in directories['items']} == {version['sha256'] for version in (original, *rejudged)}

    for version in (original, *rejudged):
        snapshot = version['snapshot']
        exact = f"{path}/reports/{snapshot['kind']}/{snapshot['id']}"
        assert read(api.get(exact, params={'digest': version['sha256']}))['saved'] == version
        read(api.get(exact, params={'digest': '0' * 64}), 409)
        diagnosis = read(api.get(f"{path}/run-evidence/{score['run_id']}", params={
            **expected, 'report_kind': snapshot['kind'], 'report_id': snapshot['id'], 'report_digest': version['sha256'],
            'criterion': 'amount',
        }))
        assert diagnosis['report']['saved'] == version
        assert diagnosis['evidence']['run_sha256'] == score['run_sha256']
        assert diagnosis['evidence']['answer']['text'] == '120 万元'
        assert diagnosis['finding']['id'] == 'amount'

    checked = read(api.get(read_path, params={**expected, 'read_time': True}))
    assert checked['kind'] == 'read_time' and checked['read_time']['run_sha256'] == score['run_sha256']
    assert read(api.get(f"{path}/reports/read_time/{score['run_id']}", params={'digest': checked['sha256']})) == checked
    fallback = read(api.get(path + '/run-report/analysis-only-rejudged', params={'digest': bound['sha256']}))
    assert fallback['kind'] == 'read_time' and fallback['saved'] is None
    assert only_rejudged['snapshot']['original_report_path'].endswith('/run-records/analysis-only-rejudged/reports/v1')
    assert counts(database) == before


def test_comparison_directory_uses_a_bounded_cursor_and_exact_candidate(api, database, monkeypatch):
    call = local_call({'owner': api})
    base, scenario, draft, _, _ = seed_comparison_scenario(call, PROJECT)
    path = f'{base}/overview/analysis'
    published = scenario + '/versions/1'
    baseline, source = saved_report(call, published, 'analysis-comparison-baseline', 'v1', '120 万元')
    _, replacement = saved_report(call, published, 'analysis-comparison-candidate', 'v1', '30 万元')
    body = {'scenario_id': draft['id'], 'baseline': variant('before', {'income': source}),
            'candidates': [variant('after', {'income': replacement}), variant('again', {'income': source})]}
    fixed_time = datetime(2026, 12, 22, 8, 15, tzinfo=UTC)

    class FrozenClock:
        @staticmethod
        def now(_timezone):
            return fixed_time

    monkeypatch.setattr('kei_hub.modules.scenario_comparisons.datetime', FrozenClock)
    snapshots = {}
    for _ in range(25):
        identifier = str(uuid4())
        snapshots[identifier] = read(api.put(f'{base}/scenario-comparisons/{identifier}', json=body))
    before = counts(database)
    identifiers = []
    query = {'report_id': baseline['snapshot']['id'], 'search': 'aft'}
    statements = []
    engines = {api.app.state.auth_engine, api.app.state.project_registry.engine}

    def observed(_conn, _cursor, statement, _params, _context, _many):
        statements.append(statement)

    for engine in engines:
        event.listen(engine, 'before_cursor_execute', observed)
    try:
        for index, size in enumerate([8, 8, 8, 1]):
            statements.clear()
            response = api.get(path + '/comparisons', params=query)
            page = read(response)
            assert page['total'] == (25 if index == 0 else 26) and len(page['items']) == size
            assert len(response.content) < 4096
            assert len(statements) <= 8
            identifiers.extend(item['id'] for item in page['items'])
            if page['next']:
                query.update(after_time=page['next']['recorded_at'], after_id=page['next']['id'])
            if index == 0:
                fixed_time += timedelta(seconds=1)
                newest = str(uuid4())
                read(api.put(f'{base}/scenario-comparisons/{newest}', json=body))
                before = counts(database)
    finally:
        for engine in engines:
            event.remove(engine, 'before_cursor_execute', observed)
    assert len(identifiers) == len(set(identifiers)) == 25 and set(identifiers) == set(snapshots)
    assert identifiers == sorted(identifiers, reverse=True)
    first = read(api.get(path + '/comparisons', params={'report_id': baseline['snapshot']['id']}))
    assert first['items'][0]['id'] == newest and newest not in identifiers
    identifier = identifiers[-1]
    expected = snapshots[identifier]
    for side in ('after', 'again'):
        view = read(api.get(f'{path}/comparisons/{identifier}/{side}', params={'digest': expected['sha256']}))
        assert view['baseline']['id'] == 'before' and view['candidate']['id'] == side
        assert len(view['pairs']) == 1 and view['pairs'][0]['case_id'] == 'income'
        assert view['pairs'][0]['state'] == 'unverified'
    read(api.get(f'{path}/comparisons/{identifier}/unknown', params={'digest': expected['sha256']}), 404)
    read(api.get(f'{path}/comparisons/{identifier}/after', params={'digest': '0' * 64}), 409)
    assert counts(database) == before


def test_report_origin_filters_each_candidate_before_directory_and_detail(api):
    call = local_call({'owner': api})
    base, scenario, draft, _, _ = seed_comparison_scenario(call, PROJECT)
    published = scenario + '/versions/1'
    older, base_source = saved_report(call, published, 'precise-origin-base', 'v1', '120 万元')
    chosen, only_source = saved_report(call, published, 'precise-origin-only', 'v1', '30 万元')
    revised = read(api.post(published + '/reports/v2', json={
        'kind': 'rejudge', 'run_id': chosen['snapshot']['score']['run_id'], 'request_id': str(uuid4()),
    }), 201)
    identifier = str(uuid4())
    frozen = read(api.put(f'{base}/scenario-comparisons/{identifier}', json={
        'scenario_id': draft['id'], 'baseline': variant('base', {'income': base_source}),
        'candidates': [variant('candidate-import', {'income': only_source}),
                       variant('candidate-ok', {'income': base_source})],
    }))
    root = f'{base}/overview/analysis/comparisons'
    only = {'report_id': chosen['snapshot']['id'], 'source_digest': chosen['sha256']}
    linked = read(api.get(root, params=only))
    assert linked['total'] == 1 and linked['items'][0]['candidates'] == ['candidate-import']
    assert read(api.get(root, params={**only, 'search': 'candidate-ok'}))['total'] == 0
    assert read(api.get(root, params={'report_id': revised['snapshot']['id']}))['total'] == 0
    assert read(api.get(root, params={**only, 'source_digest': '0' * 64}))['total'] == 0
    assert read(api.get(root, params={'report_id': older['snapshot']['id']}))['items'][0]['candidates'] == [
        'candidate-import', 'candidate-ok',
    ]
    ref = {'digest': frozen['sha256']}
    read(api.get(f'{root}/{identifier}/candidate-ok', params={**only, **ref}), 404)
    assert read(api.get(f'{root}/{identifier}/candidate-import', params={**only, **ref}))['candidates'] == [
        'candidate-import',
    ]
    assert read(api.get(f'{root}/{identifier}/candidate-ok', params=ref))['candidate']['id'] == 'candidate-ok'


def test_report_versions_from_a_same_named_run_in_another_project_are_not_used(api, database):
    call = local_call({'owner': api})
    outside = 'analysis-other'
    enroll(database, enrollment(outside, SUBJECT))
    exact = []
    for project, answer in ((PROJECT, '120 万元'), (outside, '30 万元')):
        base, scenario, _, _, _ = seed_comparison_scenario(call, project)
        report, _ = saved_report(call, scenario + '/versions/1', 'shared-analysis-label', 'v1', answer)
        exact.append((base + '/overview/analysis', report))
    for (root, own), (_, foreign) in (exact, exact[::-1]):
        visible = read(api.get(root + '/reports', params={'run_id': 'shared-analysis-label'}))
        assert visible['total'] == 1 and visible['items'][0]['id'] == own['snapshot']['id']
        read(api.get(f"{root}/reports/import/{foreign['snapshot']['id']}", params={'digest': foreign['sha256']}), 404)
        read(api.get(root + '/run-report/shared-analysis-label',
                     params={'digest': foreign['snapshot']['score']['run_sha256']}), 409)


def test_report_directory_never_merges_saved_versions_on_paginated_search(api, database, monkeypatch):
    call = local_call({'owner': api})
    base, scenario, _, _, _ = seed_comparison_scenario(call, PROJECT)
    frozen_now = datetime(2026, 12, 22, 5, 0, tzinfo=UTC)

    class FrozenClock:
        @staticmethod
        def now(_timezone):
            return frozen_now

    monkeypatch.setattr('kei_hub.modules.scenario_reports.datetime', FrozenClock)
    path = base + '/overview/analysis/reports'
    target = scenario + '/versions/1'
    original, _ = saved_report(call, target, 'same-date-analysis-run', 'v1', '120 万元')
    stored = [original, *[read(api.post(target + '/reports/v2', json={
        'kind': 'rejudge', 'run_id': 'same-date-analysis-run', 'request_id': str(uuid4()),
    }), 201) for _ in range(24)]]
    saved_report(call, target, 'other-analysis-run', 'v1', '30 万元')
    before = counts(database)
    cursor = {'search': 'same-date'}
    ids = []
    for size in (8, 8, 8, 1):
        response = api.get(path, params=cursor)
        page = read(response)
        assert len(response.content) < 8192
        assert page['total'] == 25 and len(page['items']) == size
        ids.extend(item['id'] for item in page['items'])
        if page['next']:
            cursor.update(after_time=page['next']['recorded_at'], after_id=page['next']['id'])
    assert ids == sorted((version['snapshot']['id'] for version in stored), reverse=True)
    assert counts(database) == before


@pytest.mark.parametrize(('id', 'left', 'right', 'expected'), [
    ('A', 'passed', 'passed', 'effective'), ('B', 'failed', 'passed', 'effective'),
    ('C', 'passed', 'failed', 'effective'), ('D', 'failed', 'failed', 'effective'),
    ('E', 'passed', 'pending', 'pending'), ('F', 'pending', 'failed', 'pending'),
    ('G', 'pending', 'pending', 'pending'), ('H', 'passed', None, 'unpaired'),
    ('J', 'passed', 'passed', 'different'), ('K', 'passed', None, 'missing'),
])
def test_pair_scope_uses_outcome_and_condition_dimensions(id, left, right, expected):
    def source(side, status):
        stamps = {key: ConditionStamp(sha256='a' * 64, basis='frozen') for key in CONDITION_LABELS}
        if side == 'right' and id == 'J':
            stamps['rules'] = ConditionStamp(sha256='b' * 64, basis='frozen')
        round = ComparisonRound(number=1, status=status or 'pending', checks=[],
                                run_id=f'{side}-{id}' if status else None, run_sha256='c' * 64 if status else None)
        return ComparedCase.model_construct(case_id=id.lower(), source=None if id == 'H' and side == 'right' else object(),
                                           mode='single', conditions=stamps, rounds=[round])

    delta = CaseDelta.model_construct(case_id=id.lower(), differences=[])
    result = question_pair(source('left', left), source('right', right), delta, {'build'})
    assert result.case_id == id.lower()
    assert (result.baseline_result, result.candidate_result, result.state) == (left, right, expected)
