"""Normal project API workflows for immutable comparisons and their source permissions."""

from concurrent.futures import ThreadPoolExecutor
from contextlib import ExitStack
from copy import deepcopy
from uuid import UUID, uuid4

import test_scenario_library
from fastapi.testclient import TestClient
from test_auth import account
from test_calibration import ballot, holdout_body, sample_body, workflow_record
from test_experiments import PROJECT, SUBJECT, plan_body
from test_run_queue import enrollment
from test_scenario_scoring import LOCATION, financial_suite, imported_record

from kei_hub.modules.projects import enroll, memberships
from kei_hub.modules.run_worker import execute_once

api = test_scenario_library.api
database = test_scenario_library.database
LOOKUP = {**LOCATION, "source_id": "comparison-finance"}


def seed_comparison_scenario(call, project, *, with_lookup=False, workflow=None):
    base = f"/api/v1/projects/{project}"
    suite = financial_suite()
    if workflow:
        suite["cases"][0]["workflow"] = workflow
    if with_lookup:
        suite["sources"][0].update(LOOKUP)
        suite["sources"][0]["synthetic_lookup"] = {
            "business_date": "2026-12-04", "available_at": "2026-12-04T00:00:00+08:00",
        }
        suite["cases"][0]["source"] = LOOKUP
        for check in suite["cases"][0]["result_checks"]:
            check["source"] = LOOKUP
    call("owner", "publish-compare-suite", "PUT", base + "/suites/finance/versions/compare-one", data=suite)
    context = {"name": "版本对照", "goal": "按同题核对结果", "suite_id": "finance",
               "suite_version_id": "compare-one", "case_ids": ["income", "profit"]}
    draft = call("owner", "create-compare-scenario", "POST", base + "/scenarios", 201, context)
    path = f"{base}/scenarios/{draft['id']}"
    call("owner", "publish-compare-scenario", "POST", path + "/versions", 201, {"expected_revision": 1})
    return base, path, draft, suite, context


def create_plan(call, base, label, version, source=LOCATION, *, cutoff="2026-12-04T03:00:00Z",
                suite="compare-one"):
    request = plan_body()
    request.update(id=str(uuid4()), version_id=version, suite_version_id=suite, as_of=cutoff)
    request["scenarios"][0]["checks"][1]["source"] = source
    request["budget"] = {"max_external_calls": 80, "max_cost_cents": 100, "currency": "CNY"}
    return call("owner", label, "POST", base + "/assessments", 201, request)["manifest"]["id"]


def saved_report(call, scenario_path, label, version, answer, case="income", plan=None, source=LOCATION):
    record = imported_record(label, answer, source)
    record["collector"] = "local-comparison-fixture"
    if answer is not None:
        record["steps"][0]["parameters"] = {"temperature": 0.0}
    body = {"kind": "import", "agent_id": "runner", "version_id": version, "case_id": case, "record": record}
    if plan:
        body["assessment_id"] = plan
    report = call("owner", "report-" + label, "POST", scenario_path + "/reports/v2", 201, body)
    return report, {"kind": "report", "report_id": report["snapshot"]["id"]}


def variant(label, cases, version=1, *, standard=None):
    return {"id": label, "standard": standard or {"kind": "published", "version": version}, "cases": cases}


def exercise_reports(call, project, actors):
    base, scenario, draft, suite, context = seed_comparison_scenario(call, project)
    original_path = scenario + "/versions/1"
    baseline_plan = create_plan(call, base, "comparison-baseline-plan", "v1")
    next_plan = create_plan(call, base, "comparison-next-plan", "v2")
    old, old_income = saved_report(call, original_path, "old-income", "v1", "120 万元", plan=baseline_plan)
    _, old_profit = saved_report(call, original_path, "old-profit", "v1", "今天晴朗", "profit", source=None)
    _, new_income = saved_report(call, original_path, "next-income", "v2", "30 万元", plan=next_plan)
    _, new_profit = saved_report(call, original_path, "next-profit", "v2", "资料不足", "profit", source=None)
    _, third_income = saved_report(call, original_path, "third-income", "v3", None, source=None)
    comparison = {
        "scenario_id": draft["id"], "allowed_changes": ["build"],
        "baseline": variant("old", {"income": old_income, "profit": old_profit}),
        "candidates": [variant("next", {"income": new_income, "profit": new_profit}),
                       variant("third", {"income": third_income})],
    }
    comparison_id = str(uuid4())
    path = f"{base}/scenario-comparisons/{comparison_id}"
    with ThreadPoolExecutor(max_workers=2) as pool:
        receipts = [pool.submit(call, "owner", f"compare-concurrent-{number}", "PUT", path, 200, comparison)
                    for number in range(2)]
        first, replay = [receipt.result(timeout=30) for receipt in receipts]
    assert first == replay
    assert call("readonly", "readonly-comparison-read", "GET", path) == first
    call("readonly", "readonly-comparison-write", "PUT", path, 403, comparison)
    call("outsider", "outside-comparison-read", "GET", path, 404)
    call("outsider", "outside-comparison-write", "PUT", path, 404, comparison)
    call("anonymous", "anonymous-comparison-read", "GET", path, 401)
    call("owner", "comparison-id-conflict", "PUT", path, 409, {**comparison, "allowed_changes": []})
    baseline, next_version, third = (first["snapshot"]["baseline"], *first["snapshot"]["candidates"])
    assert baseline["counts"] == next_version["counts"] == {
        "planned": 2, "judged": 2, "passed": 1, "failed": 1, "pending": 0,
    }
    assert third["counts"]["pending"] == 2 and third["counts"]["judged"] == 0
    next_delta, third_delta = first["deltas"]
    assert next_delta["counts"]["critical_regressions"] >= 1
    assert next_delta["counts"]["fixes"] == 1 and third_delta["counts"]["pending"] >= 1
    critical = next(check for check in next_delta["cases"][0]["checks"] if check["id"] == "result:amount")
    assert critical["rounds"][0]["status"] == "critical_regression"
    assert critical["rounds"][0]["baseline"]["evidence_path"].startswith(old["snapshot"]["report_path"])
    assert baseline["cases"][0]["fee_state"] == "unknown" and not baseline["cases"][0]["fees"]
    call("owner", "open-critical-evidence", "GET", critical["rounds"][0]["baseline"]["evidence_path"])
    assert call("owner", "open-original-report-after-comparison", "GET", old["snapshot"]["report_path"]) == old

    changed = deepcopy(suite)
    changed["rule"]["version_id"] = "changed-comparison-rule"
    changed["cases"][0]["input_text"] = "核对新口径下的收入"
    source = {**LOCATION, "version_id": "second"}
    changed["sources"][0].update(source)
    changed["cases"][0]["source"] = source
    for check in changed["cases"][0]["result_checks"]:
        check["source"] = source
    call("owner", "publish-changed-suite", "PUT", base + "/suites/finance/versions/compare-two", data=changed)
    call("owner", "update-compare-scenario", "PUT", scenario, data={
        **context, "suite_version_id": "compare-two", "expected_revision": 1,
    })
    call("owner", "publish-changed-scenario", "POST", scenario + "/versions", 201, {"expected_revision": 2})
    changed_plan = create_plan(
        call, base, "changed-case-conditions", "v2", source, cutoff="2026-12-05T03:00:00Z", suite="compare-two",
    )
    _, changed_income = saved_report(call, scenario + "/versions/2", "changed-income", "v2", "30 万元",
                                     plan=changed_plan, source=source)
    changed_input = {
        **comparison, "candidates": [variant("changed", {"income": changed_income}, 2), comparison["candidates"][1]],
    }
    changed_result = call("owner", "compare-different-conditions", "PUT", base + f"/scenario-comparisons/{uuid4()}",
                          data=changed_input)
    mismatch = changed_result["deltas"][0]["cases"][0]
    assert mismatch["comparability"] == "incomparable"
    fields = {row["field"] for row in mismatch["differences"] if row["disposition"] == "unexpected"}
    assert {"input", "as_of", "rules", "data", "scenario"} <= fields
    assert mismatch["counts"]["regressions"] == mismatch["counts"]["fixes"] == 0

    study = f"{base}/calibrations/{uuid4()}"
    call("owner", "create-private-staging-study", "PUT", study, data={
        "scenario_id": draft["id"], "baseline_version": 1, "holdout_curator": actors["curator"],
        "reviewers": [actors["r1"], actors["r2"]],
    })
    intake = holdout_body("comparison-private", workflow_record("comparison-private", 8))
    intake["target"] = {"kind": "result", "criterion_id": "amount"}
    held = call("curator", "protect-comparison-holdout", "PUT", f"{study}/samples/{uuid4()}", data=intake)
    protected = {"kind": "report", "report_id": held["registration"]["report_id"]}
    holdout_path = f"{base}/scenario-comparisons/{uuid4()}"
    holdout_request = {**comparison, "candidates": [
        variant("holdout", {"income": protected}), comparison["candidates"][1],
    ]}
    call("owner", "holdout-source-blocked-for-maintainer", "PUT", holdout_path, 404, holdout_request)
    call("curator", "curator-comparison-with-private-source", "PUT", holdout_path, data=holdout_request)
    call("owner", "frozen-comparison-source-still-protected", "GET", holdout_path, 404)
    call("readonly", "readonly-cannot-read-private-comparison", "GET", holdout_path, 404)
    call("r1", "review-assignment-cannot-read-comparison", "GET", holdout_path, 404)
    call("owner", "replay-rechecks-private-sources", "PUT", holdout_path, 404, holdout_request)
    review_id = uuid4()
    call("owner", "register-calibration-for-standard", "PUT", f"{study}/samples/{review_id}",
         data=sample_body("comparison-calibration", old, criterion="amount"))
    for reviewer in ("r1", "r2"):
        call(reviewer, f"vote-standard-{reviewer}", "PUT", f"{study}/review-samples/{review_id}/vote",
             data=ballot("passed"))
    call("owner", "freeze-standard-for-comparison", "PUT", study + "/freeze",
         data={"candidate_version": 1, "basis": "合成校准复核冻结"})
    visible = call("owner", "read-comparison-after-holdout-freeze", "GET", holdout_path)
    assert visible["snapshot"]["candidates"][0]["cases"][0]["report_path"] == held["original_report_path"]
    calibrated_id = study.rsplit("/", 1)[-1]
    calibrated_request = {**comparison, "candidates": [
        variant("calibrated", {"income": new_income, "profit": new_profit},
                standard={"kind": "calibrated", "calibration_id": calibrated_id}),
        comparison["candidates"][1],
    ]}
    calibrated = call("owner", "compare-frozen-calibrated-standard", "PUT", base + f"/scenario-comparisons/{uuid4()}",
                      data=calibrated_request)
    assert calibrated["snapshot"]["candidates"][0]["calibration_id"] == calibrated_id
    return {"path": path, "id": comparison_id, "request": comparison, "value": first,
            "ordinary_report": old["snapshot"]["report_path"], "private_path": holdout_path,
            "scenario": scenario, "draft": draft, "holdout": held}


def exercise_batches(call, project, execute):
    base, scenario, draft, _, _ = seed_comparison_scenario(call, project, with_lookup=True)
    sources = []
    controls = [
        {"trial": 1, "attempt": 1, "fault": "model_timeout"},
        {"trial": 1, "attempt": 2, "fault": "model_timeout"},
        {"trial": 3, "attempt": 1, "fault": "tool_rejected", "missing_model_price": True},
    ]
    for version, mode, retries in (("v1", "independent", 2), ("v2", "independent", 2), ("v3", "session", 2)):
        plan = create_plan(call, base, f"batch-plan-{version}", version, LOOKUP)
        connection = {
            "agent_id": "runner", "agent_version_id": version, "model": "local-sha256-v1",
            "participant_prompt": "核对本期收入。", "scoring_prompt": "核对来源与金额。",
            "parameters": {}, "price_list": {
                "source": "synthetic-comparison", "version": "first", "currency": "CNY",
                "participant_per_call_micros": 1500, "scoring_per_call_micros": 500,
            },
        }
        call("owner", f"bind-config-{version}", "PUT", f"{base}/model-connections/compare-{version}/versions/v1",
             data=connection)
        batch_id = str(uuid4())
        submit = {
            "id": batch_id, "mode": mode, "planned": 3, "max_retries": retries, "case_id": "income",
            "controls": controls, "execution": {
                "connection": {"name": f"compare-{version}", "version": "v1"},
                "lookup": {"source": LOOKUP, "business_date": "2026-12-04"},
                "apply_marker": True,
            },
        }
        endpoint = f"{base}/assessments/{plan}/trial-batches"
        batch = call("owner", f"queue-{version}", "POST", endpoint, 202, submit)
        execute(UUID(batch_id))
        ready = call("owner", f"batch-{version}", "GET", batch["batch_path"])
        assert ready["batch"]["planned"] == 3 and ready["attempts"] > 3
        sources.append({"kind": "batch", "assessment_id": plan, "batch_id": batch_id})
    compare = {"scenario_id": draft["id"], "allowed_changes": ["build"],
               "baseline": variant("rounds-old", {"income": sources[0]}),
               "candidates": [variant("rounds-new", {"income": sources[1]}),
                              variant("session-test", {"income": sources[2]})]}
    path = base + f"/scenario-comparisons/{uuid4()}"
    result = call("owner", "compare-batches", "PUT", path, data=compare)
    baseline = result["snapshot"]["baseline"]["cases"][0]
    round_one, _, round_three = baseline["rounds"]
    assert len(round_one["attempts"]) == 3 and round_one["execution_outcome"] == "recovered"
    assert round_one["trial_number"] == 1 and round_one["attempts"][2]["retries"]
    assert baseline["counts"]["planned"] == baseline["independent"]["k"] == 3
    assert baseline["independent"]["rounds"] == baseline["counts"] == {
        "planned": 3, "judged": 2, "passed": 2, "failed": 0, "pending": 1,
    }
    assert baseline["independent"]["pass_at_k"] == "passed"
    assert baseline["independent"]["pass_all_k"] == "pending"
    totals = result["snapshot"]["baseline"]["independent_by_k"][0]
    assert totals["k"] == 3 and totals["pass_at_k"]["passed"] == totals["pass_all_k"]["pending"] == 1
    assert baseline["elapsed_ms"] is not None and round_three["duration_ms"] is not None
    assert baseline["fee_state"] == "partial"
    assert any(fee["kind"] == "unknown" and fee["amount_micros"] is None for fee in baseline["fees"])
    assert any(fee["amount_micros"] and fee["billing_basis"] == "local_fixture" for fee in baseline["fees"])
    assert result["deltas"][0]["comparability"] == "comparable"
    assert result["deltas"][1]["comparability"] == "incomparable"
    session = result["snapshot"]["candidates"][1]["cases"][0]
    assert session["mode"] == "session" and session["independent"] is None
    score_path = next(check["evidence_path"] for check in round_one["checks"] if check["id"] == "result:amount")
    assert call("owner", "read-batch-result-evidence", "GET", score_path)["run_sha256"] == round_one["run_sha256"]
    assert call("owner", "reopen-completed-batch-comparison", "GET", path) == result
    saved = []
    for number, round_ in enumerate(session["rounds"][:2], 1):
        report = call("owner", f"save-session-round-{number}", "POST", scenario + "/versions/1/reports/v2", 201, {
            "kind": "rejudge", "request_id": str(uuid4()), "run_id": round_["run_id"],
        })
        saved.append({"kind": "report", "report_id": report["snapshot"]["id"]})
    changed_initial = {
        "scenario_id": draft["id"], "baseline": variant("first-session-turn", {"income": saved[0]}),
        "candidates": [variant("later-session-turn", {"income": saved[1]}),
                       variant("same-original", {"income": saved[0]})],
    }
    state = call("owner", "compare-session-turn-initial-states", "PUT", base + f"/scenario-comparisons/{uuid4()}",
                 data=changed_initial)["deltas"][0]["cases"][0]
    assert state["comparability"] == "incomparable"
    assert any(item["field"] == "initial_state" and item["disposition"] == "unexpected"
               for item in state["differences"])
    return {"path": path, "value": result}


def local_call(clients, raw=None):
    def call(role, label, method, path, want=200, data=None):
        response = clients[role].request(method, path, **({"json": data} if data is not None else {}))
        assert response.status_code == want, (role, label, response.status_code, response.text)
        assert response.headers["cache-control"] == "no-store"
        if raw is not None:
            raw[label] = response.content
        return response.json()
    return call


def test_report_comparison_preserves_evidence_and_holdout_permissions(api, database):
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
        raw = {}
        result = exercise_reports(local_call(clients, raw), PROJECT, actors)
        assert api.get(result["path"]).content == raw["compare-concurrent-0"] == raw["compare-concurrent-1"]


def test_batch_comparison_counts_rounds_not_attempts(api, database):
    for version in ("v2", "v3"):
        enroll(database, enrollment(PROJECT, SUBJECT, version))

    def execute(batch_id):
        for _ in range(3):
            assert execute_once(database) == batch_id

    exercise_batches(local_call({"owner": api}), PROJECT, execute)


def test_readonly_and_changed_workflow_comparison_evidence(api):
    call = local_call({"owner": api})
    workflow = {
        "source_ref": "parallel", "required": ["summary"], "readonly": True,
        "dependencies": [{"action": "summary", "requires": ["budget", "spend"]}],
    }
    base, scenario, draft, suite, context = seed_comparison_scenario(call, PROJECT, workflow=workflow)
    sequential = {"action": "spend", "requires": ["budget"]}
    workflow["dependencies"].append(sequential)
    call("owner", "sequential-suite", "PUT", base + "/suites/finance/versions/sequential", data=suite)
    call("owner", "sequential-draft", "PUT", scenario, data={
        **context, "suite_version_id": "sequential", "expected_revision": 1,
    })
    call("owner", "sequential-standard", "POST", scenario + "/versions", 201, {"expected_revision": 2})

    plan = plan_body()
    plan["suite_version_id"] = "compare-one"
    implicit = call("owner", "implicit-readonly-plan", "POST", base + "/assessments", 201, plan)
    plan["id"] = str(uuid4())
    plan["scenarios"][0]["checks"].extend({
        "id": name, "condition": "运行只读", "required_evidence": "准入日志",
        "basis": {"kind": "readonly", "source_ref": "comparison", "schema_version": "1"},
    } for name in ("read-only", "readonly-copy"))
    explicit = call("owner", "explicit-readonly-plan", "POST", base + "/assessments", 201, plan)
    sources = {}
    for label, write in (("read", False), ("write", True)):
        record = workflow_record(f"comparison-{label}", 5)
        record["annotations"]["answer"]["text"] = "120 万元"
        next(step for step in record["steps"] if step["id"] == "spend").update(
            kind="tool", tool_name="fixture", tool_version="v1", receipt_ref="synthetic-spend-receipt",
        )
        record["annotations"]["access"] = [{
            "step_id": "spend", "action": "write" if write else "read", "decision": "allowed",
            "write_effect": "applied" if write else "not_applied",
        }]
        body = {"kind": "import", "agent_id": "runner", "version_id": "v1", "case_id": "income",
                "record": record, "assessment_id": (explicit if write else implicit)["manifest"]["id"]}
        report = call("owner", "import-" + label, "POST", scenario + "/versions/1/reports/v2", 201, body)
        sources[label] = {"kind": "report", "report_id": report["snapshot"]["id"]}
    path = base + f"/scenario-comparisons/{uuid4()}"
    request = {
        "scenario_id": draft["id"], "allowed_changes": ["rules", "scenario"],
        "baseline": variant("read", {"income": sources["read"]}),
        "candidates": [variant("write", {"income": sources["write"]}),
                       variant("sequential", {"income": sources["read"]}, version=2)],
    }
    missing = deepcopy(request)
    missing["candidates"][0]["cases"]["income"]["report_id"] = str(uuid4())
    call("owner", "missing-source-rolls-back", "PUT", path, 404, missing)
    call("owner", "no-incomplete-comparison", "GET", path, 404)
    result = call("owner", "workflow-comparison", "PUT", path, data=request)
    assert call("owner", "frozen-workflow-comparison", "GET", path) == result
    left, write, sequential = [
        {check["id"]: check for check in participant["cases"][0]["rounds"][0]["checks"]}
        for participant in (result["snapshot"]["baseline"], *result["snapshot"]["candidates"])
    ]
    assert left["diagnostic:readonly"]["status"] == "passed"
    denied = write["diagnostic:readonly"]
    assert denied["status"] == "failed" and denied["critical"]
    assert not {"diagnostic:check-read-only", "diagnostic:check-readonly-copy"} & write.keys()
    assert call("owner", "permission-evidence", "GET", denied["evidence_path"])["finding"]["critical_permission"]
    assert result["deltas"][0]["counts"]["critical_regressions"] == 1
    assert left["workflow"]["status"] == "passed"
    assert call("owner", "original-path-evidence", "GET", left["workflow"]["evidence_path"])["finding"]["status"] == "passed"
    check = sequential["workflow"]
    assert check["status"] == "failed" and check["evidence_path"] is None
    assert result["deltas"][1]["counts"]["critical_regressions"] == 1
    basis = check["reevaluation"]
    assert basis["standard_path"] == scenario + "/versions/2"
    standard = call("owner", "read-reevaluation-standard", "GET", basis["standard_path"])
    assert {"action": "spend", "requires": ["budget"]} in standard["snapshot"]["cases"][0]["workflow"]["dependencies"]
    trace = call("owner", "read-reevaluation-trace", "GET", basis["run_path"])
    assert trace["snapshot"]["evidence"]["run_id"] == "comparison-read"
    assert {"spend", "budget"} <= set(basis["step_ids"])
