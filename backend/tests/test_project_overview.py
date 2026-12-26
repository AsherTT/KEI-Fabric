"""Frozen overview counts, source identity, and authorization on PostgreSQL."""

import json
import os
from contextlib import ExitStack
from copy import deepcopy
from datetime import UTC, datetime
from pathlib import Path
from unittest.mock import patch
from urllib.parse import urlencode
from uuid import uuid4

import pytest
import test_scenario_library
from fastapi.testclient import TestClient
from sqlalchemy import event, select
from test_auth import account
from test_experiment_comparison import answer, missing, request_for
from test_experiments import PROJECT, SUBJECT, plan_body
from test_run_queue import enrollment
from test_scenario_comparisons import (
    LOOKUP,
    create_plan,
    exercise_batches,
    exercise_reports,
    local_call,
    saved_report,
    seed_comparison_scenario,
    variant,
)
from test_scenario_scoring import LOCATION, financial_suite

from kei_hub.modules import financial_trial_worker
from kei_hub.modules.assessment_runs import assessment_runs
from kei_hub.modules.assessments import assessments
from kei_hub.modules.experiments import snapshot_digest
from kei_hub.modules.projects import enroll, memberships
from kei_hub.modules.run_worker import execute_once
from kei_hub.modules.scenario_comparisons import scenario_comparisons

api = test_scenario_library.api
database = test_scenario_library.database


def seed_result(call, project, suffix, answers=("120 万元", "资料不足")):
    base, scenario, draft, _, _ = seed_comparison_scenario(call, project)
    sources = []
    for version, values in (("v1", ("120 万元", "资料不足")), ("v2", answers)):
        source = {}
        for case, value in zip(("income", "profit"), values, strict=True):
            _, source[case] = saved_report(
                call, scenario + "/versions/1", f"{suffix}-{version}-{case}", version, value,
                case=case, **({"source": None} if case == "profit" else {}),
            )
        sources.append(source)
    baseline, candidate = sources
    request = {
        "scenario_id": draft["id"], "allowed_changes": ["build"],
        "baseline": variant("base", baseline),
        "candidates": [variant("current", candidate), variant("missing", {"income": candidate["income"]})],
    }
    identifier = str(uuid4())
    record = call("owner", "compare", "PUT", base + "/scenario-comparisons/" + identifier, 200, request)
    return base, identifier, record, request


def test_overview_reads_frozen_candidate_and_denies_outsiders(api, database):
    for version in ("v2", "v3"):
        enroll(database, enrollment(PROJECT, SUBJECT, version))
    raw = {}
    with TestClient(api.app) as anon:
        call = local_call({"owner": api, "anonymous": anon}, raw)
        path = f"/api/v1/projects/{PROJECT}/overview"
        empty = call("owner", "empty", "GET", path + "/results")
        assert empty == {
            "latest": None, "trend": [], "recent": [], "baseline": None, "regressions": None,
            "scope_unavailable": False,
        }
        assert call("owner", "empty-runs", "GET", path + "/runs") == {"items": [], "next": None}
        _, identifier, frozen, request = seed_result(call, PROJECT, "overview", ("120 万元", "今天晴朗"))
        view = call("owner", "results", "GET", path + "/results")
        latest = view["latest"]
        assert (latest["id"], latest["sha256"], latest["variant"], latest["version"]) == (
            identifier, frozen["sha256"], "current", "v2",
        )
        counts = {"total": 2, "passed": 1, "failed": 1, "pending": 0}
        assert latest["counts"] == counts and view["trend"] == view["recent"] == [latest]
        assert latest["standard"]["suite_title"] == financial_suite()["title"]
        detail_url = path + "/results/comparison/" + identifier + "?sha256=" + frozen["sha256"]
        detail = call("owner", "details", "GET", detail_url + "&variant=current")
        assert detail["result"] == latest
        paired = detail["comparison"]
        assert paired["baseline"]["variant"] == "base"
        assert [case["candidate"]["id"] for case in paired["cases"]] == ["income", "profit"]
        assert paired["cases"][1]["baseline"]["verdict"] == "passed"
        assert paired["cases"][1]["candidate"]["verdict"] == "failed"
        assert paired["cases"][1]["differences"]
        assert [(case["id"], case["verdict"]) for case in detail["cases"]] == [
            ("income", "passed"), ("profit", "failed"),
        ]
        source = detail["cases"][0]["rounds"][0]
        run_url = path + "/records/" + source["run_id"]
        record = call("owner", "frozen-run-source", "GET", run_url + "?sha256=" + source["run_sha256"])
        assert record["sha256"] == source["run_sha256"]
        call("owner", "different-run-version", "GET", run_url + "?sha256=" + "0" * 64, 404)
        alternate = call("owner", "alternate", "GET", detail_url + "&variant=missing")
        assert alternate["result"]["counts"] == {"total": 2, "passed": 1, "failed": 0, "pending": 1}
        assert alternate["cases"][1]["reason"] == "missing_case"
        call("owner", "unknown-variant", "GET", detail_url + "&variant=absent", 404)
        call("anonymous", "unauthenticated", "GET", path + "/results", 401)
        call("owner", "outside", "GET", "/api/v1/projects/p01-denied/overview/results", 404)
        duplicate = f"/api/v1/projects/{PROJECT}/scenario-comparisons/{uuid4()}"
        call("owner", "duplicate-reference", "PUT", duplicate, 200, deepcopy(request))
        assert call("owner", "deduplicated", "GET", path + "/results") == view
        rejudge = call("owner", "rejudge", "POST",
                      f"/api/v1/projects/{PROJECT}/scenarios/{request['scenario_id']}/versions/1/reports/v2", 201,
                      {"kind": "rejudge", "request_id": str(uuid4()),
                       "run_id": detail["cases"][1]["rounds"][0]["run_id"]})
        rejudged_request = deepcopy(request)
        rejudged_request["candidates"][0]["cases"]["profit"]["report_id"] = rejudge["snapshot"]["id"]
        call("owner", "same-execution-after-rejudge", "PUT",
             f"/api/v1/projects/{PROJECT}/scenario-comparisons/{uuid4()}", 200, rejudged_request)
        assert call("owner", "no-new-history-after-rejudge", "GET", path + "/results") == view
        assert call("owner", "stable-detail", "GET", detail_url + "&variant=current") == detail
        activity = call("owner", "runs", "GET", path + "/runs")["items"]
        assert len(activity) == 4
        assert {row["kind"] for row in activity} == {"record"}
        # The repository helper labels these synthetic records and saves no framework capture.
        assert {row["origin"] for row in activity} == {"unverified_record"}


def publish_four(call, project):
    base = f"/api/v1/projects/{project}"
    suite = financial_suite()
    suite["title"] = "年度财报问答"
    suite["cases"].extend([
        {**deepcopy(suite["cases"][0]), "id": "income-two", "input_text": "分部收入是多少？"},
        {**deepcopy(suite["cases"][1]), "id": "profit-two", "input_text": "分部利润是多少？"},
    ])
    call("owner", "four-suite", "PUT", base + "/suites/finance/versions/overview-four", 200, suite)
    draft = call("owner", "four-draft", "POST", base + "/scenarios", 201, {
        "name": "财报问答", "goal": "四题对照", "suite_id": "finance", "suite_version_id": "overview-four",
        "case_ids": [case["id"] for case in suite["cases"]],
    })
    path = f"{base}/scenarios/{draft['id']}/versions"
    call("owner", "four-publish", "POST", path, 201, {"expected_revision": 1})
    return base, draft["id"], path + "/1"


def make_four(call, state, suffix, candidate=("120 万元", "120 万元", "今天晴朗", None), baseline=None, version="v2"):
    base, scene_id, scene = state
    case_ids = ("income", "income-two", "profit", "profit-two")

    def sources(version, values):
        result = {}
        for case, value in zip(case_ids, values, strict=True):
            _, result[case] = saved_report(
                call, scene, f"{suffix}-{version}-{case}", version, value, case=case,
                **({"source": None} if case.startswith("profit") else {}),
            )
        return result

    if baseline is None:
        baseline = sources("v1", ("120 万元", "120 万元", "资料不足", "资料不足"))
    selected = sources(version, candidate)
    identifier = str(uuid4())
    record = call("owner", "compare-four-" + suffix, "PUT", base + "/scenario-comparisons/" + identifier, 200, {
        "scenario_id": scene_id, "allowed_changes": ["build"],
        "baseline": variant("baseline", baseline),
        "candidates": [variant("current", selected), variant("subset", {"income": selected["income"]})],
    })
    return identifier, record, baseline


def test_four_question_scope_and_twelve_independent_result_versions(api, database):
    enroll(database, enrollment(PROJECT, SUBJECT, "v2"))
    call = local_call({"owner": api})
    state = publish_four(call, PROJECT)
    path = state[0] + "/overview"
    baseline = None
    identifiers = []
    for number in range(13):
        values = ("30 万元", "30 万元", "错误答案", "错误答案") if number == 9 else (
            ("120 万元", "120 万元", "资料不足", "资料不足") if number == 10 else
            ("120 万元", "120 万元", "错误答案", None)
        )
        identifier, frozen, baseline = make_four(call, state, str(number), values, baseline)
        identifiers.append(identifier)
    # Two timestamp ties spanning the 6 and 12 display boundaries.
    exact = identifiers.copy()
    with database.begin() as conn:
        cols = scenario_comparisons.c
        for first, second in ((0, 1), (6, 7)):
            later = conn.scalar(select(cols.snapshot).filter_by(project_id=PROJECT, id=identifiers[second]))
            earlier = conn.scalar(select(cols.snapshot).filter_by(project_id=PROJECT, id=identifiers[first]))
            earlier["created_at"] = later["created_at"]
            conn.execute(scenario_comparisons.update().filter_by(
                project_id=PROJECT, id=identifiers[first],
            ).values(snapshot=earlier, sha256=snapshot_digest(earlier)))
            exact[first:second + 1] = sorted(identifiers[first:second + 1], reverse=True)
    view = call("owner", "twelve", "GET", path + "/results")
    latest = view["latest"]
    assert [item["id"] for item in view["trend"]] == exact[-12:]
    assert [item["id"] for item in view["recent"]] == exact[-3:][::-1]
    assert latest == view["trend"][-1]
    assert latest["counts"] == {"total": 4, "passed": 2, "failed": 1, "pending": 1}
    assert view["trend"][-4]["counts"]["passed"] == 0
    assert view["trend"][-3]["counts"]["passed"] == 4
    assert view["baseline"] is None
    detail_url = path + "/results/comparison/" + identifier + "?variant=current&sha256=" + frozen["sha256"]
    detail = call("owner", "four-rows", "GET", detail_url)
    assert [item["verdict"] for item in detail["cases"]] == ["passed", "passed", "failed", "pending"]
    assert detail["cases"][-1]["reason"] == "pending_evidence"
    new_id, _, _ = make_four(call, state, "newer", ("30 万元",) * 4, baseline)
    assert call("owner", "stable-four-after-insert", "GET", detail_url) == detail
    args = urlencode([("pinned", "comparison:" + item["id"]) for item in view["trend"]])
    retained = call("owner", "stable-window-after-insert", "GET", path + "/results?" + args)
    assert retained.pop("recent")[0]["id"] == new_id
    assert retained == {key: value for key, value in view.items() if key != "recent"}


def test_overview_reordering_and_subsets_do_not_create_result_history(api, database):
    enroll(database, enrollment(PROJECT, SUBJECT, "v2"))
    call = local_call({"owner": api})
    state = publish_four(call, PROJECT)
    base, _, scene = state
    identifier, _, _ = make_four(call, state, "chronology")
    comparison_path = base + "/scenario-comparisons/"
    results_path = base + "/overview/results"
    first = call("owner", "first-comparison", "GET", comparison_path + identifier)
    request = first["snapshot"]["request"]
    original = call("owner", "original-history", "GET", results_path)

    reordered_id = str(uuid4())
    reordered = call("owner", "reorder", "PUT", comparison_path + reordered_id, data={
        **request, "candidates": request["candidates"][::-1],
    })
    subset = request["candidates"][1]
    call("owner", "subset", "PUT", comparison_path + str(uuid4()), data={
        **request, "candidates": [subset, {**subset, "id": "empty", "cases": {}}],
    })
    other = call("owner", "reordered-non-default", "GET",
                 f"{results_path}/comparison/{reordered_id}?sha256={reordered['sha256']}&variant=current")
    assert other["result"]["counts"] == original["latest"]["counts"]
    assert call("owner", "same-history", "GET", results_path) == original

    _, fresh = saved_report(call, scene, "chronology-fresh", "v2", "120 万元")
    fresh_id = str(uuid4())
    current = request["candidates"][0]
    call("owner", "one-new-execution-with-prior-inputs", "PUT", comparison_path + fresh_id, data={
        **request, "candidates": [{**current, "cases": {**current["cases"], "income": fresh}}, subset],
    })
    updated = call("owner", "new-history", "GET", results_path)
    assert updated["latest"]["id"] == fresh_id
    assert updated["recent"][1] == original["latest"]

    _, alternate = saved_report(call, scene, "chronology-alternate", "v2", "30 万元")
    second_id = str(uuid4())
    second = call("owner", "only-secondary-candidate-executed", "PUT", comparison_path + second_id, data={
        **request, "candidates": [current, {**subset, "cases": {"income": alternate}}],
    })
    after = call("owner", "new-comparison-uses-executed-candidate", "GET", results_path)
    detail_path = f"{results_path}/comparison/{second_id}?sha256={second['sha256']}"
    old_detail = call("owner", "explicit-old", "GET", detail_path + "&variant=current")
    new_detail = call("owner", "explicit-new", "GET", detail_path + "&variant=subset")
    pinned = urlencode([("pinned", "comparison:" + point["id"]) for point in updated["trend"]])
    restored = call("owner", "fixed-previous-scope", "GET", results_path + "?" + pinned)
    if output := os.getenv("P01_EVIDENCE"):
        (Path(output) / "f1-second-candidate.json").write_text(json.dumps({
            "before": updated, "after": after, "pinned": restored, "old_detail": old_detail,
            "new_detail": new_detail, "comparison_sha256": second["sha256"],
        }, ensure_ascii=False, indent=2), encoding="utf-8")
    assert old_detail["result"]["counts"] == original["latest"]["counts"]
    assert new_detail["result"]["counts"] == {"total": 4, "passed": 0, "failed": 1, "pending": 3}
    assert after["latest"] == new_detail["result"]
    assert (after["latest"]["variant"], after["latest"]["version"]) == ("subset", "v2")
    assert after["recent"] == [after["latest"], updated["latest"], original["latest"]]
    assert after["trend"] == [after["latest"]]
    assert after["baseline"] is after["regressions"] is None
    assert restored["trend"] == updated["trend"] and restored["latest"] == updated["latest"]
    assert restored["recent"] == after["recent"]

    _, baseline = saved_report(call, scene, "chronology-baseline-only", "v1", "120 万元")
    call("owner", "only-baseline-has-new-execution", "PUT", comparison_path + str(uuid4()), data={
        **request, "baseline": {**request["baseline"], "cases": {**request["baseline"]["cases"], "income": baseline}},
    })
    assert call("owner", "new-baseline-does-not-displace-results", "GET", results_path) == after

    _, shared = saved_report(call, scene, "chronology-shared-fresh", "v2", "30 万元")
    _, other = saved_report(call, scene, "chronology-new-second-case", "v2", "120 万元", case="income-two")
    both_id = str(uuid4())
    both_request = {**request, "candidates": [
        {**subset, "cases": {"income": shared}},
        {**current, "cases": {**current["cases"], "income": shared, "income-two": other}},
    ]}
    call("owner", "both-candidates-have-new-executions", "PUT", comparison_path + both_id, data=both_request)
    both = call("owner", "first-of-the-contributing-candidates", "GET", results_path)
    assert (both["latest"]["id"], both["latest"]["variant"]) == (both_id, "subset")
    assert [p["id"] for p in both["trend"]] == [second_id, both_id]
    call("owner", "reorder-the-shared-new-run", "PUT", comparison_path + str(uuid4()), data={
        **both_request, "candidates": both_request["candidates"][::-1],
    })
    assert call("owner", "reordering-does-not-reassign-origin", "GET", results_path) == both


def test_overview_trend_uses_candidate_cutoff(api, database):
    for version in ("v2", "v3"):
        enroll(database, enrollment(PROJECT, SUBJECT, version))
    call = local_call({"owner": api})
    base, scene, draft, suite, context = seed_comparison_scenario(call, PROJECT)
    refs = []
    for index, (version, cutoff, answer_value) in enumerate([
        ("v1", "03", "120 万元"), ("v2", "03", "120 万元"),
        ("v3", "03", "120 万元"), ("v2", "07", "30 万元"),
    ]):
        label = f"cutoff-{index}"
        plan = create_plan(call, base, label, version, cutoff=f"2026-12-04T{cutoff}:00:00Z")
        _, source = saved_report(call, scene + "/versions/1", label, version, answer_value, plan=plan)
        refs.append(source)

    results_path = base + "/overview/results"
    identifiers = []
    for index, source in enumerate(refs[1:]):
        identifier = str(uuid4())
        identifiers.append(identifier)
        comparison = call("owner", "save-cutoff-comparison", "PUT", base + "/scenario-comparisons/" + identifier,
                          data={"scenario_id": draft["id"], "allowed_changes": ["build"],
                                "baseline": variant("old", {"income": refs[0]}),
                                "candidates": [variant("selected", {"income": refs[1]}),
                                               variant("other", {"income": source})]})
        if index == 1:
            same = call("owner", "same-cutoff", "GET", results_path)
            assert [p["id"] for p in same["trend"]] == identifiers
            assert (same["latest"]["variant"], same["latest"]["version"]) == ("other", "v3")

    change = comparison["deltas"][1]["cases"][0]
    assert change["comparability"] == "incomparable"
    assert any(d["field"] == "as_of" and d["disposition"] == "unexpected" for d in change["differences"])
    result = call("owner", "new-cutoff", "GET", results_path)
    assert result["latest"]["id"] == identifiers[-1]
    assert (result["latest"]["variant"], result["latest"]["version"]) == ("other", "v2")
    assert [p["id"] for p in result["recent"]] == identifiers[::-1]
    assert result["baseline"] is result["regressions"] is None
    assert [p["id"] for p in result["trend"]] == identifiers[-1:]

    _, unknown_cutoff = saved_report(call, scene + "/versions/1", "unknown-cutoff", "v2", "120 万元")
    unknown_id = str(uuid4())
    call("owner", "save-unknown-cutoff", "PUT", base + "/scenario-comparisons/" + unknown_id,
         data={"scenario_id": draft["id"], "allowed_changes": ["build"],
               "baseline": variant("old", {"income": refs[0]}),
               "candidates": [variant("selected", {"income": unknown_cutoff}),
                              variant("other", {"income": refs[1]})]})
    unknown = call("owner", "unknown-cutoff-is-readable", "GET", results_path)
    assert [p["id"] for p in unknown["trend"]] == [unknown_id]
    assert unknown["latest"]["counts"]["passed"] == 1

    source = {**LOCATION, "version_id": "second"}
    suite["sources"][0].update(source)
    suite["cases"][0]["source"] = source
    for check in suite["cases"][0]["result_checks"]:
        check["source"] = source
    call("owner", "publish-material-change", "PUT", base + "/suites/finance/versions/compare-data", data=suite)
    call("owner", "select-new-material", "PUT", scene, data={
        **context, "suite_version_id": "compare-data", "expected_revision": 1,
    })
    call("owner", "publish-new-material", "POST", scene + "/versions", 201, {"expected_revision": 2})
    plan = create_plan(call, base, "new-material-same-cutoff", "v2", source, suite="compare-data")
    _, changed_source = saved_report(call, scene + "/versions/2", "new-material", "v2", "120 万元",
                                     plan=plan, source=source)
    changed_id = str(uuid4())
    changed = call("owner", "compare-new-material-with-original-standard", "PUT",
                   base + "/scenario-comparisons/" + changed_id,
                   data={"scenario_id": draft["id"], "allowed_changes": ["build"],
                         "baseline": variant("old", {"income": refs[0]}),
                         "candidates": [variant("selected", {"income": changed_source}),
                                        variant("other", {"income": refs[1]})]})
    differences = changed["deltas"][0]["cases"][0]["differences"]
    assert any(d["field"] == "data" and d["disposition"] == "unexpected" for d in differences)
    assert not any(d["field"] in {"as_of", "input", "scenario"} for d in differences)
    material = call("owner", "material-change-keeps-distinct-history", "GET", results_path)
    assert [p["id"] for p in material["trend"]] == [changed_id]
    assert [p["id"] for p in material["recent"]] == [changed_id, unknown_id, identifiers[-1]]
    pinned = urlencode([("pinned", "comparison:" + identifier) for identifier in identifiers[:2]])
    assert [p["id"] for p in call("owner", "retain-original-conditions", "GET",
                                  results_path + "?" + pinned)["trend"]] == identifiers[:2]


def test_overview_counts_standalone_execution_once_when_a_comparison_reuses_it(api, database):
    enroll(database, enrollment(PROJECT, SUBJECT, "v2"))
    call = local_call({"owner": api})
    base, _, _, _, context = seed_comparison_scenario(call, PROJECT)
    draft = call("owner", "single-question-scope", "POST", base + "/scenarios", 201,
                 {**context, "case_ids": ["income"]})
    versions = f"{base}/scenarios/{draft['id']}/versions"
    call("owner", "publish-one-case", "POST", versions, 201, {"expected_revision": 1})
    scene = versions + "/1"
    results_path = base + "/overview/results"
    original_report, original = saved_report(call, scene, "single-original", "v1", "120 万元")
    before = call("owner", "single-report-before-comparison", "GET", results_path)
    assert before["latest"]["id"] == original_report["snapshot"]["id"]
    request = {"scenario_id": draft["id"], "allowed_changes": ["build"],
               "baseline": variant("old", {"income": original})}
    empty = variant("empty", {})
    for second in (variant("other", {}), variant("reused", {"income": original})):
        call("owner", "comparison-without-new-execution", "PUT", base + "/scenario-comparisons/" + str(uuid4()),
             data={**request, "candidates": [empty, second]})
        assert call("owner", "same-single-report", "GET", results_path) == before

    plan_request = plan_body()
    plan_request.update(version_id="v2", suite_version_id="compare-one")
    plan_request["scenarios"].append({**deepcopy(plan_request["scenarios"][0]), "case_id": "profit"})
    plan = call("owner", "partial-report-plan", "POST", base + "/assessments", 201, plan_request)["manifest"]["id"]
    _, fresh = saved_report(call, scene, "single-fresh", "v2", "120 万元", plan=plan)
    assert call("owner", "partial-report-not-independent", "GET", results_path) == before
    identifier = str(uuid4())
    call("owner", "new-candidate-after-empty", "PUT", base + "/scenario-comparisons/" + identifier,
         data={**request, "candidates": [empty, variant("fresh", {"income": fresh})]})
    after = call("owner", "first-candidate-with-evidence", "GET", results_path)
    assert (after["latest"]["id"], after["latest"]["variant"]) == (identifier, "fresh")
    assert after["recent"] == [after["latest"], before["latest"]]


def test_late_legacy_attempt_updates_live_experiment_not_frozen_history(api, database):
    enroll(database, enrollment(PROJECT, SUBJECT, "v2"))
    requests, bodies = [], {}
    call = local_call({"owner": api}, bodies)
    state = publish_four(call, PROJECT)
    base = state[0]
    frozen_id, frozen, _ = make_four(call, state, "late-attempt")
    overview = base + "/overview/results"
    detail = f"{overview}/comparison/{frozen_id}?variant=current&sha256={frozen['sha256']}"
    old_id = str(uuid4())
    experiment = base + "/experiments/" + old_id
    created = call("owner", "legacy-created", "POST", base + "/experiments", 201,
                   request_for(old_id, "overview-four"))
    for case, output in {
        "income": answer("120 万元"), "income-two": answer("120 万元"),
        "profit": answer("错误回答"), "profit-two": missing("not_run"),
    }.items():
        call("owner", "attempt-" + case, "PUT", f"{experiment}/outputs/v2/{case}/1", 200, output)

    def read(label, path):
        requests.append({"id": label, "request": path})
        return call("owner", label, "GET", path)

    before = read("before-legacy", experiment + "/comparison")
    earlier = read("before-overview", overview)
    first = read("before-detail", detail)
    late_path = f"{experiment}/outputs/v2/profit/2"
    requests.append({"id": "late-attempt", "request": late_path, "method": "PUT",
                     "json": answer("资料不足")})
    call("owner", "late-attempt", "PUT", late_path, 200, answer("资料不足"))
    after = read("after-legacy", experiment + "/comparison")
    assert before["manifest_sha256"] == after["manifest_sha256"] == created["manifest_sha256"]
    assert (before["candidate_counts"]["passed"], after["candidate_counts"]["passed"]) == (2, 3)
    updated = next(row for row in after["cases"] if row["case_id"] == "profit")
    assert updated["candidate"]["attempt"]["attempt"] == 2
    assert read("after-overview", overview) == earlier
    assert read("after-detail", detail) == first
    source = first["cases"][2]["rounds"][0]
    assert source["verdict"] == "failed"
    read("original-round", f"{base}/overview/records/{source['run_id']}?sha256={source['run_sha256']}")
    if output := os.getenv("P01_EVIDENCE"):
        (Path(output) / "late-attempt.json").write_text(json.dumps({
            "requests": requests, "raw": {key: json.loads(value) for key, value in bodies.items()
                                        if key in {item["id"] for item in requests}},
        }, ensure_ascii=False, indent=2), encoding="utf-8")


def seed_status_matrix(call, project):
    base = f"/api/v1/projects/{project}"
    suite = financial_suite()
    suite["title"] = "题目状态与统计范围"
    income, profit = suite["cases"]
    suite["sources"][0].update(LOOKUP, synthetic_lookup={
        "business_date": "2026-12-04", "available_at": "2026-12-04T00:00:00+08:00",
    })
    income["source"] = LOOKUP
    for check in income["result_checks"]:
        check["source"] = LOOKUP
    ids = ("income", "not-run", "missing-evidence", "unknown-execution", "known-failure")
    suite["cases"] = [{**deepcopy(income), "id": name} for name in (*ids, "out-of-scope")]
    suiteless = {**profit, "id": "not-applicable", "result_checks": []}
    suite["cases"].append(suiteless)
    cases = (*ids, "not-applicable")
    call("owner", "status-suite", "PUT", f"{base}/suites/finance/versions/overview-status", 200, suite)
    draft = call("owner", "status-scene", "POST", base + "/scenarios", 201, {
        "name": "题目状态", "goal": "冻结六题与范围外题",
        "suite_id": "finance", "suite_version_id": "overview-status", "case_ids": [*cases, "out-of-scope"],
    })
    vpath = f"{base}/scenarios/{draft['id']}/versions"
    call("owner", "status-publish", "POST", vpath, 201, {"expected_revision": 1})
    scene = vpath + "/1"
    baseline = {}
    for case in cases:
        _, baseline[case] = saved_report(call, scene, f"status-base-{case}", "v1",
                                         "120 万元", case=case, source=LOOKUP)
    cancelled_plan = create_plan(call, base, "skip-plan", "v2", LOOKUP, suite="overview-status")
    call("owner", "skip-connection", "PUT", base + "/model-connections/status-v2/versions/one", 200, {
        "agent_id": "runner", "agent_version_id": "v2", "model": "local-sha256-v1",
        "participant_prompt": "核对收入", "scoring_prompt": "核对金额和依据", "parameters": {},
        "price_list": {"source": "synthetic-state-matrix", "version": "one", "currency": "CNY",
                       "participant_per_call_micros": 1000, "scoring_per_call_micros": 500},
    })
    batch_id = str(uuid4())
    trial_path = f"{base}/assessments/{cancelled_plan}/trial-batches"
    call("owner", "skip-queued", "POST", trial_path, 202, {
        "id": batch_id, "mode": "independent", "planned": 1, "case_id": "income",
        "execution": {"connection": {"name": "status-v2", "version": "one"},
                      "lookup": {"source": LOOKUP, "business_date": "2026-12-04"}},
    })
    cancelled = call("owner", "skip-cancelled", "POST", f"{trial_path}/{batch_id}/cancel")
    assert cancelled["execution_state"] == "cancelled"
    batch = call("owner", "skip-source", "GET", f"{trial_path}/{batch_id}")
    assert batch["trials"][0]["state"] == "not_started" and batch["attempts"] == 0
    candidate = {"income": {"kind": "batch", "assessment_id": cancelled_plan, "batch_id": batch_id}}
    for case, value, source in (
        ("missing-evidence", "120 万元", None),
        ("unknown-execution", None, None),
        ("known-failure", "30 万元", LOOKUP),
    ):
        _, candidate[case] = saved_report(call, scene, f"status-v2-{case}", "v2", value, case=case, source=source)
    plan = plan_body()
    plan.update(version_id="v2", suite_version_id="overview-status", scenarios=[{
        "case_id": "not-applicable", "checks": [{
            "id": "no-search", "condition": "该题不适用检索", "required_evidence": "冻结规则",
            "basis": {"kind": "retrieval_not_applicable", "source_ref": "fixture-spec-sheet", "schema_version": "1"},
        }],
    }])
    pending_plan = call("owner", "na-plan", "POST", base + "/assessments", 201, plan)
    _, candidate["not-applicable"] = saved_report(
        call, scene, "status-v2-not-applicable", "v2", "资料不足", case="not-applicable",
        plan=pending_plan["manifest"]["id"], source=None,
    )
    identifier = str(uuid4())
    frozen = call("owner", "status-comparison", "PUT", base + "/scenario-comparisons/" + identifier, 200, {
        "scenario_id": draft["id"], "allowed_changes": ["build"],
        "baseline": variant("baseline", baseline),
        "candidates": [variant("matrix", candidate), variant("no-judged", {
            key: value for key, value in candidate.items() if key != "known-failure"
        })],
    })
    return identifier, frozen


def test_question_states_and_denominators(api, database):
    enroll(database, enrollment(PROJECT, SUBJECT, "v2"))
    raw = {}
    call = local_call({"owner": api}, raw)
    identifier, frozen = seed_status_matrix(call, PROJECT)
    base = f"/api/v1/projects/{PROJECT}/overview"
    root = f"{base}/results/comparison/{identifier}?sha256={frozen['sha256']}"
    summary = call("owner", "status-rollup", "GET", base + "/results")
    detail = call("owner", "status-six", "GET", root + "&variant=matrix")
    truth = {
        "income": ("cancelled_before_execution", "pending"),
        "not-run": ("missing_case", "pending"),
        "missing-evidence": ("citation_missing", "pending"),
        "unknown-execution": ("unknown", "pending"),
        "not-applicable": ("retrieval_not_applicable", "pending"),
        "known-failure": ("mismatch", "failed"),
    }
    assert detail["result"] == summary["latest"]
    assert detail["result"]["counts"] == {"total": 6, "passed": 0, "failed": 1, "pending": 5}
    rows = {case["id"]: case for case in detail["cases"]}
    assert {key: value["verdict"] for key, value in rows.items()} == {key: value[1] for key, value in truth.items()}
    assert rows["income"]["batch_path"] and rows["income"]["rounds"][0]["run_id"] is None
    assert rows["not-run"]["reason"] == "missing_case"
    assert "citation_missing" in {check["reason"] for check in rows["missing-evidence"]["rounds"][0]["checks"]}
    unknown = rows["unknown-execution"]["rounds"][0]
    evidence = call("owner", "unknown-source", "GET", base + "/records/" + unknown["run_id"])
    assert evidence["snapshot"]["evidence"]["status"] == "unknown"
    assert any("不适用检索" in check["reason"] for check in rows["not-applicable"]["rounds"][0]["checks"])
    no_judged = call("owner", "status-zero-judged", "GET", root + "&variant=no-judged")
    assert no_judged["result"]["counts"] == {"total": 6, "passed": 0, "failed": 0, "pending": 6}
    if output := os.getenv("P01_EVIDENCE"):
        (Path(output) / "state-denominators.json").write_text(json.dumps({
            "truth": truth, "outside": "out-of-scope", "all": "0/6", "judged": "0/1",
            "zero_judged": "0/0 unavailable", "detail_url": root + "&variant=matrix",
            "raw": {name: json.loads(value) for name, value in raw.items()
                    if name in {"status-rollup", "status-six", "status-zero-judged", "skip-source", "unknown-source"}},
        }, ensure_ascii=False, indent=2), encoding="utf-8")


def test_restricted_evidence_does_not_change_overview_or_run_order(api, database):
    with ExitStack() as cleanup:
        clients = {"owner": api, "anonymous": cleanup.enter_context(TestClient(api.app))}
        actors = {"owner": SUBJECT}
        for role in ("curator", "r1", "r2", "readonly", "outsider"):
            client = clients[role] = cleanup.enter_context(TestClient(api.app))
            actors[role] = client.post("/api/v1/auth/register", json=account()).json()["subject"]
        for version in ("v2", "v3"):
            enroll(database, enrollment(PROJECT, SUBJECT, version))
        for role in ("curator", "readonly"):
            enroll(database, enrollment(PROJECT, actors[role]))
        with database.begin() as conn:
            conn.execute(memberships.update().filter_by(project_id=PROJECT, subject=actors["readonly"]).values(
                role="readonly",
            ))
        call = local_call(clients)
        path = f"/api/v1/projects/{PROJECT}/overview"
        before = {}

        def measured(role, label, method, url, want=200, data=None):
            if label == "protect-comparison-holdout":
                for resource in ("results", "runs"):
                    before[resource] = call("readonly", "before-" + resource, "GET", path + "/" + resource)
            result = call(role, label, method, url, want, data)
            if label == "curator-comparison-with-private-source":
                for resource in ("results", "runs"):
                    assert call("readonly", "private-added-" + resource, "GET", path + "/" + resource) == before[resource]
                assert call("curator", "curator-results", "GET", path + "/results") != before["results"]
                selected = result["snapshot"]["candidates"][0]["id"]
                detail = path + "/results/comparison/" + str(result["snapshot"]["id"])
                args = "?sha256=" + result["sha256"] + "&variant=" + selected
                call("readonly", "private-detail", "GET", detail + args, 404)
                call("curator", "curator-detail", "GET", detail + args)
                pinned = result["snapshot"]["id"]
                unavailable = call("readonly", "private-scope", "GET", path + "/results?pinned=comparison:" + pinned)
                assert unavailable == {
                    "latest": None, "trend": [], "recent": before["results"]["recent"], "baseline": None,
                    "regressions": None, "scope_unavailable": True,
                }
            return result

        exercise_reports(measured, PROJECT, actors)


def seed_regression(call, project, database, *, prime_alternate=False):
    base, _, scene, _, _ = seed_comparison_scenario(call, project, with_lookup=True)
    original = financial_trial_worker._financial_answer
    refs = []
    for version in ("v1", "v2", "v3"):
        plan = create_plan(call, base, "regression-plan-" + version, version, LOOKUP)
        call("owner", "regression-config-" + version, "PUT", f"{base}/model-connections/regression-{version}/versions/one",
             data={
                 "agent_id": "runner", "agent_version_id": version, "model": "local-sha256-v1",
                 "participant_prompt": "核对本期收入。", "scoring_prompt": "核对来源与金额。",
                 "parameters": {}, "price_list": {
                     "source": "synthetic-comparison", "version": "first", "currency": "CNY",
                     "participant_per_call_micros": 1500, "scoring_per_call_micros": 500,
                 },
             })
        identifier = uuid4()
        queued = call("owner", "regression-queue-" + version, "POST", f"{base}/assessments/{plan}/trial-batches",
                      202, {"id": str(identifier), "case_id": "income", "mode": "independent",
                            "planned": 1, "max_retries": 0, "controls": [], "execution": {
                                "connection": {"name": "regression-" + version, "version": "one"},
                                "lookup": {"source": LOOKUP, "business_date": "2026-12-04"},
                                "apply_marker": True,
                            }})

        def local_participant(question, excerpt, step, *, _version=version):
            answer = original(question, excerpt, step)
            return answer.model_copy(update={"text": "30 万元"}) if _version == "v2" else answer

        with patch.object(financial_trial_worker, "_financial_answer", local_participant):
            assert execute_once(database) == identifier
        report = call("owner", "regression-run-" + version, "GET", queued["batch_path"])
        assert report["trials"][0]["outcome"] == "first_success"
        refs.append({"kind": "batch", "assessment_id": plan, "batch_id": str(identifier)})
    baseline = variant("old", {"income": refs[0]})
    new = variant("new", {"income": refs[1]})
    alternate = variant("alternate", {"income": refs[2]})
    request = {"scenario_id": scene["id"], "allowed_changes": ["build"], "baseline": baseline}
    candidates = [new, alternate]
    if prime_alternate:
        call("owner", "record-old-candidate", "PUT", f"{base}/scenario-comparisons/{uuid4()}", data={
            **request, "candidates": [alternate, {**alternate, "id": "same-execution"}],
        })
        candidates.reverse()
    identifier = str(uuid4())
    frozen = call("owner", "regression-comparison", "PUT", f"{base}/scenario-comparisons/{identifier}", data={
        **request, "candidates": candidates,
    })
    return base, identifier, frozen


@pytest.mark.parametrize("prime_alternate", [False, True])
def test_only_comparable_pass_to_fail_is_a_regression(api, database, prime_alternate):
    for version in ("v2", "v3"):
        enroll(database, enrollment(PROJECT, SUBJECT, version))
    call = local_call({"owner": api})
    base, identifier, frozen = seed_regression(call, PROJECT, database, prime_alternate=prime_alternate)
    view = call("owner", "regressions", "GET", base + "/overview/results")
    assert view["latest"]["counts"] == {"total": 1, "passed": 0, "failed": 1, "pending": 0}
    assert view["baseline"]["counts"]["passed"] == 1
    assert view["regressions"] == 1
    detail = call("owner", "regression-detail", "GET",
                  f"{base}/overview/results/comparison/{identifier}?variant=new&sha256={frozen['sha256']}")
    assert view["latest"] == detail["result"] and view["baseline"] == detail["baseline"]
    assert (view["latest"]["variant"], view["latest"]["version"]) == ("new", "v2")
    assert detail["regression_cases"] == ["income"]
    assert detail["cases"][0]["rounds"][0]["execution_outcome"] == "first_success"


def test_multi_round_comparison_keeps_one_question_and_original_attempts(api, database):
    for version in ("v2", "v3"):
        enroll(database, enrollment(PROJECT, SUBJECT, version))
    call = local_call({"owner": api})

    def execute(batch_id):
        for _ in range(3):
            assert execute_once(database) == batch_id

    batch = exercise_batches(call, PROJECT, execute)
    root = f"/api/v1/projects/{PROJECT}/overview"
    identifier = batch["value"]["snapshot"]["id"]
    view = call("owner", "multi-round-overview", "GET", root + "/results?pinned=comparison:" + identifier)
    latest = view["latest"]
    assert latest["counts"] == {"total": 1, "passed": 0, "failed": 0, "pending": 1}
    url = root + "/results/comparison/" + latest["id"] + "?variant=" + latest["variant"] + "&sha256=" + latest["sha256"]
    detail = call("owner", "multi-round-overview-detail", "GET", url)
    case = detail["cases"][0]
    assert case["reason"] == "no_single_verdict"
    assert len(case["rounds"]) == 3 and case["rounds"][0]["attempts"] == 3
    recent = call("owner", "multi-round-recent-activity", "GET", root + "/runs")
    assert {item["origin"] for item in recent["items"]} == {"trial", "product_execution"}


def test_overview_run_cursor_and_bounded_query_shape(api, database):
    enroll(database, enrollment(PROJECT, SUBJECT, "v2"))
    call = local_call({"owner": api})
    base, _, _, _ = seed_result(call, PROJECT, "overview-stress")
    scope = base + "/overview"
    created = datetime(2026, 12, 19, 10, tzinfo=UTC).isoformat()
    with database.begin() as conn:
        template = conn.execute(select(assessment_runs).limit(1)).mappings().one()
        template_plan = conn.execute(select(assessments).filter_by(
            project_id=PROJECT, id=template["assessment_id"],
        )).mappings().one()
        plans = []
        for _ in range(200):
            identifier = uuid4()
            manifest = {**template_plan["manifest"], "id": str(identifier)}
            plans.append({**template_plan, "id": identifier, "manifest": manifest,
                          "manifest_sha256": snapshot_digest(manifest)})
        conn.execute(assessments.insert(), plans)
        records = []
        for index in range(3000):
            plan = plans[index % len(plans)]
            data = deepcopy(template["snapshot"])
            identifier = f"p01-load-{index:04}"
            data["binding"].update(assessment_id=str(plan["id"]), plan_sha256=plan["manifest_sha256"])
            data["evidence"].update(run_id=identifier, started_at=created, ended_at=created)
            records.append({"project_id": PROJECT, "assessment_id": plan["id"], "run_id": identifier,
                            "snapshot": data, "sha256": snapshot_digest(data)})
        conn.execute(assessment_runs.insert(), records)
    queries = []

    def observe(conn, cursor, statement, params, context, executemany):
        queries.append((statement, params))

    engine = api.app.state.auth_engine
    event.listen(engine, "before_cursor_execute", observe)
    try:
        results = call("owner", "bounded-results", "GET", scope + "/results")
        first = call("owner", "bounded-runs", "GET", scope + "/runs")
        next_row = first["next"]
        after = urlencode({"after_id": next_row["id"], "after_kind": next_row["kind"],
                           "after_time": next_row["time"]})
        second = call("owner", "bounded-next", "GET", scope + "/runs?" + after)
    finally:
        event.remove(engine, "before_cursor_execute", observe)
    assert len(first["items"]) == len(second["items"]) == 30
    assert [item["id"] for item in first["items"]] == [f"p01-load-{i:04}" for i in range(30)]
    assert [item["id"] for item in second["items"]] == [f"p01-load-{i:04}" for i in range(30, 60)]
    assert len(results["trend"]) == len(results["recent"]) == 1
    assert sum(statement == "SET TRANSACTION READ ONLY" for statement, _ in queries) == 3
    assert not any(statement.lstrip().split()[0] in {"INSERT", "UPDATE", "DELETE"} for statement, _ in queries)
    chosen = [(statement, params) for statement, params in queries
              if "overview_result_catalog" in statement or "UNION ALL SELECT" in statement]
    assert len(chosen) == 3
    assert len(queries) == 22
    output = os.getenv("P01_EVIDENCE")
    if output:
        plans = []
        with database.connect() as conn:
            for statement, params in chosen:
                plan = conn.exec_driver_sql("EXPLAIN (ANALYZE, BUFFERS, FORMAT JSON) " + statement, params).scalar_one()
                plans.append({"sql": statement, "parameters": params, "plan": plan})
        (Path(output) / "bounded-sql.json").write_text(json.dumps({
            "query_count": len(queries), "derived_queries": plans, "activity_rows": 3004, "frozen_plans": 200,
            "first": first, "second": second, "overview": results,
        }, default=str, ensure_ascii=False, indent=2), encoding="utf-8")
