"""Blind review and deterministic calibration through the project API."""

from concurrent.futures import ThreadPoolExecutor
from contextlib import ExitStack
from copy import deepcopy
from uuid import uuid4

import test_scenario_library
from fastapi.testclient import TestClient
from test_auth import account
from test_experiments import PROJECT, SUBJECT
from test_run_queue import enrollment
from test_scenario_scoring import LOCATION, financial_suite, imported_record

from kei_hub.modules.projects import enroll, memberships

api = test_scenario_library.api
database = test_scenario_library.database


def seed_standards(call, project, owner):
    base = f"/api/v1/projects/{project}"
    suite = financial_suite()
    suite["rule"]["criteria"][0]["condition"] = "内部参照金额，仅供维护人"
    case = suite["cases"][0]
    case["workflow"] = {
        "source_ref": "strict-original", "required": ["summary"],
        "dependencies": [
            {"action": "spend", "requires": ["budget"]},
            {"action": "summary", "requires": ["budget", "spend"]},
        ],
    }
    call(owner, "suite-baseline", "PUT", base + "/suites/finance/versions/cal-base", data=suite)
    content = {
        "name": "财务校准样例", "goal": "检查金额与汇总前置条件",
        "suite_id": "finance", "suite_version_id": "cal-base", "case_ids": ["income"],
    }
    draft = call(owner, "draft-scenario", "POST", base + "/scenarios", 201, content)
    path = f"{base}/scenarios/{draft['id']}"
    baseline = call(owner, "publish-baseline", "POST", path + "/versions", 201, {"expected_revision": 1})
    calibrated = deepcopy(suite)
    calibrated["rule"]["version_id"] = "calibrated-finance"
    calibrated_case = calibrated["cases"][0]
    calibrated_case["result_checks"][0]["expected"] = "150 万元"
    calibrated_case["workflow"]["source_ref"] = "independent-prerequisites"
    calibrated_case["workflow"]["dependencies"].pop(0)
    call(owner, "suite-candidate", "PUT", base + "/suites/finance/versions/cal-new", data=calibrated)
    call(owner, "draft-candidate", "PUT", path, data={
        **content, "suite_version_id": "cal-new", "expected_revision": 1,
    })
    candidate = call(owner, "publish-candidate", "POST", path + "/versions", 201, {"expected_revision": 2})
    changed = deepcopy(calibrated)
    changed["rule"]["version_id"] = "changed-question"
    changed["cases"][0]["input_text"] = "改成另一道题"
    call(owner, "suite-incomparable", "PUT", base + "/suites/finance/versions/cal-changed", data=changed)
    call(owner, "draft-incomparable", "PUT", path, data={
        **content, "suite_version_id": "cal-changed", "expected_revision": 2,
    })
    call(owner, "publish-incomparable", "POST", path + "/versions", 201, {"expected_revision": 3})
    return baseline, candidate, path + "/versions/1"


def workflow_record(run_id, day, *, unsafe=False):
    record = imported_record(run_id, "150 万元", LOCATION)
    sequence = ["summary", "spend", "budget"] if unsafe else ["spend", "budget", "summary"]
    record["framework_capture"] = {
        "framework": "langgraph", "version": "1", "capture_method": "synthetic-fixture",
        "source_ref": "calibration-exercise",
        "attempts": [{"id": "first", "status": "completed", "coverage": "complete"}],
    }
    record["steps"] = []
    for index, action in enumerate(sequence):
        record["steps"].append({
            "id": action, "kind": "model" if action == "summary" else "node", "status": "completed",
            "trace": {"attempt_id": "first", "action": action},
            "started_at": f"2026-12-{day:02d}T00:00:{2 * index:02d}Z",
            "ended_at": f"2026-12-{day:02d}T00:00:{2 * index + 1:02d}Z",
        })
    record["annotations"]["answer"]["step_id"] = "summary"
    return record


def sample_body(name, report, purpose="calibration", criterion=None):
    return {
        "purpose": purpose, "report_id": report["snapshot"]["id"],
        "source": {
            "group": name, "reference": "local:financial-calibration",
            "version": "first", "item": name, "origin": "synthetic",
        },
        "target": {"kind": "workflow"} if criterion is None else {"kind": "result", "criterion_id": criterion},
    }


def holdout_body(name, record, *, version="v1"):
    return {
        "purpose": "holdout",
        "source": {
            "group": name, "reference": "local:financial-calibration",
            "version": "first", "item": name, "origin": "synthetic",
        },
        "target": {"kind": "workflow"},
        "report": {"agent_id": "runner", "version_id": version, "case_id": "income", "record": record},
    }


def holdout_read_paths(scenario_path, report):
    snapshot = report["snapshot"]
    score = snapshot["score"]
    diagnostics = snapshot["evidence_links"]["diagnostics_path"]
    return {
        "plan": score["plan_path"], "run": score["run_path"], "diagnostics": diagnostics,
        "finding": diagnostics + "/findings/workflow",
        "finding-evidence": diagnostics + "/findings/workflow/evidence",
        "report": snapshot["report_path"],
        "report-evidence": snapshot["evidence_links"]["checks"]["amount"],
        "live-score": scenario_path + f"/run-records/{score['run_id']}/score",
    }


def ballot(verdict, basis="据合成轨迹独立投票"):
    return {"verdict": verdict, "basis": basis, "source": "synthetic"}


def exercise_calibration(call, project, actors, *, version="v1"):
    owner, curator = "owner", "curator"
    baseline, candidate, scenario_path = seed_standards(call, project, owner)
    calibration_id = str(uuid4())
    base = f"/api/v1/projects/{project}/calibrations/{calibration_id}"
    setup = {
        "scenario_id": baseline["snapshot"]["id"], "baseline_version": baseline["version"],
        "holdout_curator": actors[curator], "reviewers": [actors["r2"], actors["r1"]],
    }
    freeze_request = {"candidate_version": candidate["version"], "basis": "汇总前并行取数合法，校正金额标准"}

    def simultaneous(label, method, endpoint, data):
        with ThreadPoolExecutor(max_workers=2) as pool:
            futures = [pool.submit(call, owner, f"{label}-{index}", method, endpoint, 200, data)
                       for index in range(2)]
            first, second = [future.result(timeout=30) for future in futures]
        assert first == second
        return first

    call(owner, "no-overlap-reviewer-role", "PUT", base, 409, {**setup, "reviewers": [
        actors["r1"], actors["readonly"],
    ]})
    header = simultaneous("same-study", "PUT", base, setup)
    assert header["id"] == calibration_id
    assert header["baseline"]["sha256"] == baseline["snapshot_sha256"]
    call("readonly", "readonly-create", "PUT", base, 403, setup)
    call("outsider", "nonmember-create", "PUT", base, 404, setup)
    empty = call(owner, "empty-preview", "GET", base + "?preview_version=2")
    assert empty["samples"] == [] and empty["preview"]["before"]["total"] == 0
    assert empty["preview"]["before"]["compared"] == 0 and empty["validation"] is None
    call(owner, "invalid-preview-case-change", "GET", base + "?preview_version=3", 409)
    call(owner, "empty-freeze", "PUT", base + "/freeze", 409, freeze_request)
    call(owner, "early-holdout-validation", "PUT", base + "/holdout-validation", 409)
    assert call("r1", "empty-blind-list", "GET", base + "/review-samples") == []
    call("anonymous", "anonymous-blind", "GET", base + "/review-samples", 401)
    call("outsider", "outsider-blind", "GET", base + "/review-samples", 404)
    call("readonly", "readonly-blind", "GET", base + "/review-samples", 404)
    call("r1", "maintainer-view-for-reviewer", "GET", base, 404)
    call(curator, "maintainer-view-for-curator", "GET", base, 404)

    reports = {}
    records = {
        "alternative": workflow_record("cal-alternative", 1),
        "wrong": imported_record("cal-wrong", "120 万元", LOCATION),
        "pending": imported_record("cal-pending", "150 万元", None),
        "uncertain": imported_record("cal-uncertain", "150 万元", LOCATION),
        "dev": workflow_record("cal-development", 2),
        "hold-pass": workflow_record("hold-alternative", 3),
        "hold-fail": workflow_record("hold-early", 4, unsafe=True),
    }
    records["alias"] = {**deepcopy(records["alternative"]), "run_id": "cal-alias", "collector": "other"}
    for name, record in records.items():
        if name.startswith("hold-"):
            continue
        reports[name] = call(owner, f"import-{name}", "POST", scenario_path + "/reports/v2", 201, {
            "kind": "import", "agent_id": "runner", "version_id": version, "case_id": "income", "record": record,
        })
    original = reports["alternative"]
    original_path = original["snapshot"]["report_path"]
    original_run_path = original["snapshot"]["score"]["run_path"]
    original_run = call(owner, "original-run", "GET", original_run_path)
    call("r1", "reviewer-original-report-blocked", "GET", original_path, 404)
    call("r1", "reviewer-original-run-blocked", "GET", original_run_path, 404)
    call("r1", "reviewer-standard-blocked", "GET", scenario_path, 404)
    call("r1", "reviewer-reference-suite-blocked", "GET", original["snapshot"]["score"]["suite_path"], 404)

    ids = {name: str(uuid4()) for name in records}
    sample_endpoint = {name: f"{base}/samples/{value}" for name, value in ids.items()}
    project_path = f"/api/v1/projects/{project}"
    plans_before = call(owner, "ordinary-plans-before-holdout-intake", "GET", project_path + "/assessments")
    runs_before = call(owner, "ordinary-runs-before-holdout-intake", "GET", project_path + "/run-records")
    definitions = {
        "alternative": sample_body("alternative", original),
        "wrong": sample_body("wrong", reports["wrong"], criterion="amount"),
        "pending": sample_body("pending", reports["pending"], criterion="citation-page"),
        "uncertain": sample_body("uncertain", reports["uncertain"], criterion="amount"),
        "dev": sample_body("dev", reports["dev"], "development"),
        "hold-pass": holdout_body("hold-pass", records["hold-pass"], version=version),
        "hold-fail": holdout_body("hold-fail", records["hold-fail"], version=version),
    }
    for name, definition in definitions.items():
        actor = curator if name.startswith("hold-") else owner
        if name == "hold-pass":
            with ThreadPoolExecutor(max_workers=2) as pool:
                pending = [pool.submit(call, curator, f"sample-{name}-{index}", "PUT",
                                       sample_endpoint[name], 200, definition) for index in range(2)]
                sample, replay = [result.result(timeout=30) for result in pending]
            assert sample == replay
        else:
            sample = call(actor, f"sample-{name}", "PUT", sample_endpoint[name], 200, definition)
        if actor == curator:
            assert call(curator, f"replay-intake-{name}", "PUT", sample_endpoint[name], 200, definition) == sample
            reports[name] = call(curator, f"read-intake-{name}", "GET", sample["original_report_path"])
        assert sample["run_sha256"] == reports[name]["snapshot"]["score"]["run_sha256"]
        assert sample["original_report_sha256"] == reports[name]["sha256"]
        assert sample["registered_by"] == actors[actor]
    assert call(owner, "ordinary-plans-after-holdout-intake", "GET", project_path + "/assessments") == plans_before
    assert call(owner, "ordinary-runs-after-holdout-intake", "GET", project_path + "/run-records") == runs_before
    private_paths = holdout_read_paths(scenario_path, reports["hold-pass"])
    curator_readback = {}
    for label, endpoint in private_paths.items():
        assert call(owner, f"owner-before-freeze-{label}", "GET", endpoint, 404)["detail"]
        call("readonly", f"readonly-before-freeze-{label}", "GET", endpoint, 404)
        curator_readback[label] = call(curator, f"curator-before-freeze-{label}", "GET", endpoint)
    private_plan = reports["hold-pass"]["snapshot"]["score"]["binding"]["assessment_id"]
    assert call(owner, "owner-filtered-ordinary-runs", "GET",
                project_path + f"/run-records?assessment_id={private_plan}") == []
    call(owner, "ordinary-report-replay-before-freeze", "POST", scenario_path + "/reports/v2", 404,
         {"kind": "import", **definitions["hold-pass"]["report"]})
    changed = {**definitions["hold-pass"],
               "source": {**definitions["hold-pass"]["source"], "version": "second"}}
    call(curator, "changed-holdout-replay-conflict", "PUT", sample_endpoint["hold-pass"], 409, changed)
    call(owner, "owner-cannot-intake-holdout", "PUT", sample_endpoint["alias"], 404, definitions["hold-pass"])
    call(curator, "curator-cannot-intake-calibration", "PUT", sample_endpoint["alias"], 404, definitions["alternative"])
    call(curator, "ordinary-report-ineligible-as-fresh-holdout", "PUT", sample_endpoint["alias"], 409,
         sample_body("alias", reports["alias"], "holdout"))
    overlap = holdout_body("alias", {**records["alias"], "run_id": "copied-ordinary-trace"}, version=version)
    call(curator, "copied-trace-under-new-source", "PUT", sample_endpoint["alias"], 409, overlap)
    wrong_split = holdout_body("alternative", workflow_record("rejected-scope", 5), version=version)
    call(curator, "same-group-different-trace", "PUT", sample_endpoint["alias"], 409, wrong_split)
    wrong_split["source"] = {**definitions["wrong"]["source"], "group": "new-group", "version": "second"}
    call(curator, "same-source-item-new-version", "PUT", sample_endpoint["alias"], 409, wrong_split)
    call(curator, "rejected-intake-left-no-run", "GET", project_path + "/run-records/rejected-scope", 404)
    call(owner, "duplicate-one-observation", "PUT", sample_endpoint["alias"], 409, definitions["alternative"])

    blind = call("r1", "blind-before-freeze", "GET", base + "/review-samples")
    assert {item["id"] for item in blind} == {ids[name] for name in ("alternative", "wrong", "pending", "uncertain")}
    assert all(item["my_vote"] is None and item["voting_open"] for item in blind)
    assert set(blind[0]) == {"id", "purpose", "evidence", "voting_open", "my_vote"}
    assert set(blind[0]["evidence"]) == {
        "target", "question", "actual_answer", "coverage", "run_status", "attempts", "steps", "missing_step_ids",
    }
    vote_path = {name: f"{base}/review-samples/{value}/vote" for name, value in ids.items()}
    call("r1", "holdout-vote-before-freeze", "PUT", vote_path["hold-pass"], 404, ballot("passed"))
    call("r1", "dev-vote", "PUT", vote_path["dev"], 404, ballot("passed"))
    call("readonly", "readonly-vote", "PUT", vote_path["alternative"], 404, ballot("passed"))
    call(owner, "owner-vote", "PUT", vote_path["alternative"], 404, ballot("passed"))
    call("outsider", "outsider-vote", "PUT", vote_path["alternative"], 404, ballot("passed"))
    call("anonymous", "anonymous-vote", "PUT", vote_path["alternative"], 401, ballot("passed"))
    first = call("r1", "alternative-vote-one", "PUT", vote_path["alternative"], 200, ballot("passed", "花费与预算可并行"))
    assert call("r1", "retry-same-vote", "PUT", vote_path["alternative"], 200, first["ballot"]) == first
    call("r1", "different-vote-cannot-overwrite", "PUT", vote_path["alternative"], 409, ballot("failed"))
    other = call("r2", "peer-vote-still-private", "GET", base + "/review-samples")
    assert all(item["my_vote"] is None for item in other)
    adjudication_path = sample_endpoint["alternative"] + "/adjudication"
    decision = {"verdict": "passed", "basis": "两次取数均在汇总前完成，先取花费合法"}
    call(owner, "adjudicate-before-second-vote", "PUT", adjudication_path, 409, decision)
    call("r2", "alternative-vote-two", "PUT", vote_path["alternative"], 200, ballot("failed", "沿用顺序限制"))
    call(owner, "freeze-with-unresolved", "PUT", base + "/freeze", 409, freeze_request)
    final_vote = call(owner, "resolve-disagreement", "PUT", adjudication_path, 200, decision)
    assert call(owner, "retry-adjudication", "PUT", adjudication_path, 200, decision) == final_vote
    call(owner, "cannot-overwrite-adjudication", "PUT", adjudication_path, 409, {**decision, "verdict": "failed"})
    for name, verdict in (("wrong", "failed"), ("pending", "failed"), ("uncertain", "pending")):
        for reviewer in ("r1", "r2"):
            call(reviewer, f"{name}-{reviewer}", "PUT", vote_path[name], 200, ballot(verdict))
    call(owner, "no-adjudication-for-unanimous-votes", "PUT", sample_endpoint["wrong"] + "/adjudication",
         409, decision)

    view = call(owner, "pre-freeze-calibration-preview", "GET", base + "?preview_version=2")
    assert {row["sample"]["id"] for row in view["samples"]} == set(ids.values()) - {
        ids["hold-pass"], ids["hold-fail"], ids["alias"],
    }
    assert view["preview"]["before"] == {
        "total": 4, "reference_judged": 3, "compared": 2, "detected": 0, "correct_pass": 0,
        "false_positive": 1, "false_negative": 1, "scorer_pending": 1, "reference_pending": 1,
    }
    assert view["preview"]["after"] == {
        **view["preview"]["before"], "detected": 1, "correct_pass": 1, "false_positive": 0, "false_negative": 0,
    }
    comparisons = {row["sample_id"]: row for row in view["preview"]["cases"]}
    alternate = comparisons[ids["alternative"]]
    assert alternate["before"]["attempt_paths"][0]["issues"][0]["reason"] == "early_action"
    assert alternate["after"]["attempt_paths"][0]["status"] == "passed"
    assert alternate["run_sha256"] == original["snapshot"]["score"]["run_sha256"]
    amount = comparisons[ids["wrong"]]
    assert amount["before"]["check"]["expected"] == "120 万元"
    assert amount["after"]["check"]["expected"] == "150 万元"
    assert amount["after"]["check"]["observed"] == amount["before"]["check"]["observed"] == "120 万元"
    case = next(row for row in view["samples"] if row["sample"]["id"] == ids["alternative"])
    assert {item["ballot"]["verdict"] for item in case["votes"]} == {"passed", "failed"}
    assert case["adjudication"] == final_vote and case["resolution"] == {"verdict": "passed", "method": "adjudication"}
    call(owner, "cannot-freeze-changed-question", "PUT", base + "/freeze", 409,
         {**freeze_request, "candidate_version": 3})
    frozen = simultaneous("same-freeze", "PUT", base + "/freeze", freeze_request)
    assert frozen["comparison"] == view["preview"]
    assert frozen["comparison"]["candidate"]["sha256"] == candidate["snapshot_sha256"]
    assert frozen["comparison"]["external_model_calls"] == 0 and not frozen["comparison"]["execution_performed"]
    for label, endpoint in private_paths.items():
        assert call(owner, f"owner-after-freeze-{label}", "GET", endpoint) == curator_readback[label]
        call("r1", f"reviewer-after-freeze-{label}", "GET", endpoint, 404)
        call("readonly", f"readonly-after-freeze-{label}", "GET", endpoint, 404)
    assert call(curator, "replay-protected-intake-after-freeze", "PUT", sample_endpoint["hold-pass"],
                200, definitions["hold-pass"])["original_report_sha256"] == reports["hold-pass"]["sha256"]
    call(owner, "cannot-refreeze-standard", "PUT", base + "/freeze", 409, {**freeze_request, "candidate_version": 1})
    call(owner, "cannot-add-after-freeze", "PUT", sample_endpoint["alias"], 409,
         sample_body("late", reports["alias"], "development"))
    call(owner, "no-preview-after-freeze", "GET", base + "?preview_version=1", 409)
    assert call("r1", "calibration-vote-retry-after-freeze", "PUT", vote_path["alternative"], 200, first["ballot"]) == first
    blind = call("r1", "blind-after-freeze", "GET", base + "/review-samples")
    assert {item["id"] for item in blind if item["voting_open"]} == {ids["hold-pass"], ids["hold-fail"]}
    assert all(item["my_vote"] is None for item in blind if item["purpose"] == "holdout")
    call(owner, "holdout-needs-review", "PUT", base + "/holdout-validation", 409)
    for name, verdict in (("hold-pass", "passed"), ("hold-fail", "failed")):
        for reviewer in ("r1", "r2"):
            call(reviewer, f"{name}-{reviewer}", "PUT", vote_path[name], 200, ballot(verdict))
    validated = simultaneous("same-validation", "PUT", base + "/holdout-validation", None)
    assert validated["holdout_sha256"] == frozen["holdout_sha256"]
    assert validated["comparison"]["before"]["total"] == 2
    assert validated["comparison"]["before"]["false_positive"] == 1
    assert validated["comparison"]["after"]["correct_pass"] == validated["comparison"]["after"]["detected"] == 1
    assert validated["comparison"]["after"]["false_positive"] == 0
    assert validated["comparison"]["candidate"] == frozen["comparison"]["candidate"]
    assert call(owner, "after-review-original-run", "GET", original_run_path) == original_run
    assert call(owner, "after-review-original-report", "GET", original_path) == original
    reopened = call(owner, "reopen-calibration", "GET", base)
    assert reopened["frozen"] == frozen and reopened["validation"] == validated
    assert reopened["preview"] is None
    assert {row["holdout_origin"] for row in reopened["samples"]
            if row["sample"]["registration"]["purpose"] == "holdout"} == {"protected_intake"}
    assert call(owner, "owner-after-validation-held-report", "GET", private_paths["report"]) == reports["hold-pass"]
    return {
        "path": base, "id": calibration_id, "setup": setup, "sample_ids": ids,
        "original": {"report_path": original_path, "run_path": original_run_path},
        "reopened": reopened, "reports": reports, "definitions": definitions,
        "holdout_paths": private_paths,
    }


def test_blind_votes_and_fixed_trace_calibration(api, database):
    with ExitStack() as cleanup:
        clients = {"owner": api, "anonymous": cleanup.enter_context(TestClient(api.app))}
        actors = {"owner": SUBJECT}
        for role in ("curator", "r1", "r2", "readonly", "outsider"):
            clients[role] = cleanup.enter_context(TestClient(api.app))
            registered = clients[role].post("/api/v1/auth/register", json=account())
            assert registered.status_code == 201, registered.text
            actors[role] = registered.json()["subject"]
        for role in ("curator", "readonly"):
            enroll(database, enrollment(PROJECT, actors[role]))
        with database.begin() as conn:
            conn.execute(memberships.update().filter_by(project_id=PROJECT, subject=actors["readonly"]).values(
                role="readonly",
            ))

        def call(role, label, method, path, want=200, data=None):
            response = clients[role].request(method, path, **({"json": data} if data is not None else {}))
            assert response.status_code == want, (role, label, response.status_code, response.text)
            assert response.headers["cache-control"] == "no-store"
            return response.json()

        exercise_calibration(call, PROJECT, actors)
