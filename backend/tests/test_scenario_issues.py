"""S4 repair decisions through the issue routes and PostgreSQL."""

from concurrent.futures import ThreadPoolExecutor
from contextlib import ExitStack
from uuid import uuid4

import test_scenario_library
from fastapi.testclient import TestClient
from test_auth import account
from test_calibration import holdout_body
from test_experiments import PROJECT, SUBJECT, plan_body
from test_run_queue import enrollment
from test_scenario_comparisons import local_call, seed_comparison_scenario, variant
from test_scenario_scoring import LOCATION, imported_record

from kei_hub.modules.projects import enroll, memberships

api = test_scenario_library.api
database = test_scenario_library.database


def setup_records(call, project):
    base, scenario, draft, suite, context = seed_comparison_scenario(call, project)
    suite["cases"][1]["workflow"] = {"source_ref": "practice-only", "readonly": True}
    call("owner", "publish-readonly-suite", "PUT", base + "/suites/finance/versions/repair-suite", data=suite)
    call("owner", "set-readonly-suite", "PUT", scenario, data={
        **context, "suite_version_id": "repair-suite", "expected_revision": 1,
    })
    call("owner", "publish-repair-standard", "POST", scenario + "/versions", 201, {"expected_revision": 2})

    def make_plan(version, as_of="2026-12-04T03:00:00Z"):
        body = plan_body()
        body.update(version_id=version, suite_version_id="repair-suite", as_of=as_of)
        body["scenarios"] = [
            {"case_id": case, "checks": [{
                "id": "answer", "condition": "核对题目结果", "required_evidence": "原始答复",
                "basis": {"kind": "case_result", "source_ref": "repair", "schema_version": "1"},
            }]} for case in ("income", "profit")
        ]
        return call("owner", "create-plan-" + version + as_of[8:10], "POST", base + "/assessments", 201, body)["manifest"]["id"]

    plans = {version: make_plan(version) for version in ("v1", "v2", "v3")}
    changed = make_plan("v2", "2026-12-05T03:00:00Z")

    def record(name, version, case, answer, *, plan_id=None, write=False, partial=False, citation=True, auto=False):
        evidence = imported_record(name, answer, LOCATION if case == "income" and citation else None)
        evidence.update(collector="repair-capture", coverage="partial" if partial else "complete")
        evidence["steps"][0].update(model_name="local-fixture", parameters={"temperature": 0})
        if case == "profit":
            evidence["steps"].insert(0, {"id": "audit", "kind": "tool", "status": "completed",
                                          "tool_name": "fixture-audit", "tool_version": "v1", "receipt_ref": "local-receipt"})
            evidence["annotations"]["access"] = [{
                "step_id": "audit", "action": "write" if write else "read", "decision": "allowed",
                "write_effect": "applied" if write else "not_applied",
            }]
        value = call("owner", "record-" + name, "POST", scenario + "/versions/2/reports/v2", 201, {
            "kind": "import", "agent_id": "runner", "version_id": version, "case_id": case,
            "assessment_id": None if auto else plan_id or plans[version], "record": evidence,
        })
        return {"kind": "report", "report_id": value["snapshot"]["id"]}

    return base, scenario, draft, record, plans, changed


def input_pair(wrong, control, before_control, *, version="v2", **options):
    return {"id": str(uuid4()), "control_case_id": "profit", "original_control": before_control,
            "repair_version_id": version, "repair_cases": {"income": wrong, "profit": control}, **options}


def exercise_scenario_repairs(call, project, actors, *, exercise_private=True):
    base, scenario, draft, record, _plans, changed = setup_records(call, project)
    wrong = record("original-wrong", "v1", "income", "80 万元")
    control = record("original-control", "v1", "profit", "资料不足")
    good = record("repaired-wrong", "v2", "income", "120 万元")
    safe = record("repaired-control", "v2", "profit", "资料不足")
    still_wrong = record("still-wrong", "v2", "income", "10 万元")
    regressed = record("readonly-regression", "v2", "profit", "资料不足", write=True)
    pending = record("pending-answer", "v2", "income", "120 万元", citation=False)
    partial = record("no-core-receipt", "v2", "income", "120 万元", partial=True)
    drift = record("changed-cutoff", "v2", "income", "120 万元", plan_id=changed)
    issues = base + "/issues"
    request = {"assignee": actors["owner"], "source": {**wrong, "criterion_id": "amount"}}
    call("readonly", "readonly-cannot-open-issue", "POST", issues, 403, request)
    call("outsider", "outsider-cannot-open-issue", "POST", issues, 404, request)
    call("owner", "issue-with-nonmember-owner", "POST", issues, 404, {**request, "assignee": actors["outsider"]})
    call("owner", "passed-report-cannot-open-issue", "POST", issues, 409, {
        **request, "source": {**good, "criterion_id": "amount"},
    })
    opened = call("owner", "open-report-issue", "POST", issues, 201, request)
    assert opened == call("owner", "replay-report-issue", "POST", issues, 201, request)
    issue_path = f"{issues}/{opened['id']}"
    call("owner", "same-source-conflict", "POST", issues, 409, {**request, "assignee": actors["member"]})
    assert opened == call("readonly", "read-scenario-issue", "GET", issue_path)
    call("outsider", "outsider-cannot-read-issue", "GET", issue_path, 404)
    assert call("owner", "open-original-report-evidence", "GET", opened["source"]["evidence_path"])["check"]["status"] == "failed"

    reported = opened["source"]["original"]["rounds"][0]
    diagnostic = {"assignee": actors["owner"], "source": {
        "kind": "diagnostic", "run_id": reported["run_id"], "finding_id": "check-answer",
        "scenario_id": draft["id"], "scenario_version": 2,
    }}
    diagnosis_issue = call("owner", "open-diagnosis-issue", "POST", issues, 201, diagnostic)
    assert call("owner", "open-original-diagnosis-evidence", "GET", diagnosis_issue["source"]["evidence_path"])["finding"]["status"] == "failed"
    diag_path = f"{issues}/{diagnosis_issue['id']}/retests"
    di = call("owner", "retest-original-diagnosis", "POST", diag_path, 201, input_pair(good, safe, control))
    assert di["snapshot"]["results"]["assessment"] == "eligible"
    assert di["snapshot"]["results"]["repaired_findings"][0]["check"]["status"] == "passed"

    comparison_id = uuid4()
    comparison_path = f"{base}/scenario-comparisons/{comparison_id}"
    comparison = call("owner", "compare-original-versions", "PUT", comparison_path, data={
        "scenario_id": draft["id"], "allowed_changes": ["build"],
        "baseline": variant("before", {"income": good}, version=2),
        "candidates": [variant("regressed", {"income": wrong}, version=2), variant("same", {"income": good}, version=2)],
    })
    comparison_source = {"kind": "comparison", "comparison_id": str(comparison_id), "variant_id": "regressed",
                         "round": 1, "case_id": "income", "check_id": "result:amount"}
    issue = call("owner", "open-comparison-issue", "POST", issues, 201,
                 {"assignee": actors["owner"], "source": comparison_source})
    assert issue["source"]["source_sha256"] == comparison["sha256"]
    call("owner", "passing-comparison-item-rejected", "POST", issues, 409,
         {"assignee": actors["owner"], "source": {**comparison_source, "variant_id": "same"}})

    # Each response freezes the identified pair, including evidence gaps.
    endpoint = issue_path + "/retests"
    adoption = {"choice": "adoptable", "reason": "原错题和正常对照题均通过"}
    hold = {"choice": "hold", "reason": "保留本次证据，等待缺口补齐"}
    positives = input_pair(good, safe, control)
    call("readonly", "readonly-cannot-retest", "POST", endpoint, 403, positives)
    call("owner", "wrong-case-as-control", "POST", endpoint, 409, {**positives, "control_case_id": "income"})
    call("owner", "unqualified-original-control", "POST", endpoint, 409, {**positives, "original_control": safe})
    blocks = {
        "wrong-still-failed": (still_wrong, safe, "wrong_case_not_fixed"),
        "control-readonly-failed": (good, regressed, "control_regressed"),
        "missing-answer": (pending, safe, "missing_core_evidence"),
        "partial-capture": (partial, safe, "missing_core_evidence"),
        "unexpected-cutoff": (drift, safe, "incomparable_conditions"),
    }
    for name, (a, b, blocker) in blocks.items():
        pair = input_pair(a, b, control)
        retest = call("owner", name, "POST", endpoint, 201, pair)
        results = retest["snapshot"]["results"]
        assert results["assessment"] == "blocked" and blocker in results["blockers"]
        if name == "control-readonly-failed":
            assert results["control_case"]["difference"]["counts"]["critical_regressions"] == 1
        if name == "partial-capture":
            assert results["wrong_case"]["repaired"]["counts"]["passed"] == 1
        path = f"{endpoint}/{pair['id']}/decision"
        call("owner", name + "-adoption-rejected", "PUT", path, 409, adoption)
        saved_hold = call("owner", name + "-hold-saved", "PUT", path, data=hold)
        assert saved_hold["decision"]["record"]["choice"] == "hold"
        assert saved_hold == call("owner", name + "-hold-replay", "PUT", path, data=hold)
    history = scenario + "/baseline-history?agent_id=runner"
    assert call("owner", "hold-keeps-history-empty", "GET", history) == []

    success = call("owner", "eligible-pair", "POST", endpoint, 201, positives)
    assert success["snapshot"]["results"]["assessment"] == "eligible"
    assert success == call("owner", "eligible-pair-replayed", "POST", endpoint, 201, positives)
    assert call("owner", "retest-id-conflict", "POST", endpoint, 409, {**positives, "allowed_changes": []})["code"] == "IDEMPOTENCY_CONFLICT"
    retest_path = f"{endpoint}/{positives['id']}"
    decision_path = retest_path + "/decision"
    call("readonly", "readonly-cannot-decide", "PUT", decision_path, 403, adoption)
    with ThreadPoolExecutor(max_workers=2) as pool:
        replies = [pool.submit(call, "owner", f"concurrent-adopt-{i}", "PUT", decision_path, 200, adoption) for i in range(2)]
        first, replay = [reply.result(timeout=20) for reply in replies]
    assert first == replay == call("owner", "read-frozen-pair-decision", "GET", retest_path)
    assert first["decision"]["retest_sha256"] == success["sha256"]
    assert call("owner", "issue-verified", "GET", issue_path)["state"] == "verified"
    for role, name, body in (("owner", "choice", hold), ("member", "operator", adoption),
                             ("owner", "reason", {**adoption, "reason": "企图改写"})):
        assert call(role, "decision-rewrite-" + name, "PUT", decision_path, 409, body)["code"] == "RETEST_ALREADY_DECIDED"
    call("outsider", "outside-retest-read", "GET", retest_path, 404)
    call("outsider", "outside-history-read", "GET", history, 404)

    v2_wrong = record("v2-other-wrong", "v2", "income", "80 万元")
    issue2 = call("owner", "another-issue", "POST", issues, 201,
                  {**request, "source": {**v2_wrong, "criterion_id": "amount"}})
    v3 = input_pair(record("v3-wrong-fixed", "v3", "income", "120 万元"),
                    record("v3-normal", "v3", "profit", "资料不足"), safe, version="v3")
    next_endpoint = f"{issues}/{issue2['id']}/retests"
    call("owner", "second-pair", "POST", next_endpoint, 201, v3)
    call("owner", "second-adoption", "PUT", f"{next_endpoint}/{v3['id']}/decision", data=adoption)
    saved_history = call("readonly", "read-order-of-adoption-history", "GET", history)
    snapshots = [row["snapshot"] for row in saved_history]
    assert [row["kind"] for row in snapshots] == ["adoption_decision"] * 2
    assert [row["sequence"] for row in snapshots] == [1, 2]
    assert [row["previous_baseline"]["version_id"] for row in snapshots] == ["v1", "v2"]
    assert [row["adopted"]["version_id"] for row in snapshots] == ["v2", "v3"]
    assert call("owner", "reopen-original-run", "GET", reported["run_path"])["sha256"] == reported["run_sha256"]
    assert call("owner", "reopen-original-comparison", "GET", comparison_path) == comparison

    if exercise_private:
        study = f"{base}/calibrations/{uuid4()}"
        call("owner", "make-private-study", "PUT", study, data={
            "scenario_id": draft["id"], "baseline_version": 2, "holdout_curator": actors["member"],
            "reviewers": [actors["r1"], actors["r2"]],
        })
        private_run = imported_record("repair-private", "77 万元", LOCATION)
        private_run["collector"] = "repair-capture"
        private_run["steps"][0].update(model_name="local-fixture", parameters={"temperature": 0})
        intake = holdout_body("repair-private", private_run)
        intake["target"] = {"kind": "result", "criterion_id": "amount"}
        held = call("member", "register-private-repair-source", "PUT", f"{study}/samples/{uuid4()}", data=intake)
        secret = {"assignee": actors["member"], "source": {
            "kind": "report", "report_id": held["registration"]["report_id"], "criterion_id": "amount",
        }}
        call("owner", "maintainer-cannot-open-private-issue", "POST", issues, 404, secret)
        protected = call("member", "curator-opens-private-issue", "POST", issues, 201, secret)
        protected_path = f"{issues}/{protected['id']}"
        for actor in ("owner", "r1", "readonly"):
            call(actor, f"{actor}-cannot-read-private-issue", "GET", protected_path, 404)
        call("owner", "maintainer-cannot-replay-private-issue", "POST", issues, 404, secret)
        private_input = input_pair(record("private-fix", "v2", "income", "120 万元", auto=True),
                                   record("private-safe", "v2", "profit", "资料不足", auto=True),
                                   record("private-control", "v1", "profit", "资料不足", auto=True))
        private_retest = call("member", "private-issue-pair", "POST", protected_path + "/retests", 201, private_input)
        assert private_retest["snapshot"]["results"]["assessment"] == "eligible"
        private_path = f"{protected_path}/retests/{private_retest['snapshot']['id']}"
        call("owner", "maintainer-cannot-read-private-pair", "GET", private_path, 404)
        call("owner", "maintainer-cannot-decide-private-pair", "PUT", private_path + "/decision", 404, hold)
        collision = call("owner", "private-retest-id-conflict", "POST", endpoint, 409, private_input)
        assert collision["code"] == "IDEMPOTENCY_CONFLICT"
        call("member", "curator-adopts-private-pair", "PUT", private_path + "/decision", data=adoption)
        private_history = call("member", "curator-reads-private-adoption", "GET", history)
        assert len(private_history) == 3 and private_history[-1]["snapshot"]["issue_id"] == protected["id"]
        assert call("owner", "public-adoption-history", "GET", history) == saved_history
        assert call("readonly", "readonly-history-excludes-private-adoption", "GET", history) == saved_history

    return {"issue": issue_path, "retest": retest_path, "history": history, "comparison": comparison_path,
            "run": reported["run_path"], "report": opened["source"]["source_path"], "decision_input": adoption}


def test_scenario_issue_repair_and_adoption(api, database):
    for version in ("v2", "v3"):
        enroll(database, enrollment(PROJECT, SUBJECT, version))
    with ExitStack() as cleanup:
        clients, actors = {"owner": api}, {"owner": SUBJECT}
        for role in ("member", "r1", "r2", "readonly", "outsider"):
            clients[role] = cleanup.enter_context(TestClient(api.app))
            actors[role] = clients[role].post("/api/v1/auth/register", json=account()).json()["subject"]
            if role in ("member", "readonly"):
                enroll(database, enrollment(PROJECT, actors[role]))
        with database.begin() as conn:
            conn.execute(memberships.update().filter_by(project_id=PROJECT, subject=actors["readonly"]).values(role="readonly"))
        raw = {}
        exercise_scenario_repairs(local_call(clients, raw), PROJECT, actors)
        assert raw["concurrent-adopt-0"] == raw["concurrent-adopt-1"] == raw["read-frozen-pair-decision"]
