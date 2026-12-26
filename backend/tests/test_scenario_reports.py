"""Saved scenario judgments use the original record and frozen standard."""

from contextlib import ExitStack
from uuid import uuid4

import test_scenario_scoring
from fastapi.testclient import TestClient
from sqlalchemy import select
from test_auth import account
from test_calibration import holdout_body, workflow_record
from test_case_candidates import feedback
from test_experiment_comparison import answer, request_for
from test_experiments import PROJECT
from test_run_queue import enrollment
from test_scenario_comparisons import local_call, saved_report, seed_comparison_scenario, variant
from test_scenario_library import read
from test_scenario_scoring import (
    LOCATION,
    financial_suite,
    freeze_inputs,
    imported_record,
    score_path,
)

from kei_hub.modules import scenario_reports
from kei_hub.modules.case_candidates import case_candidate_sources, case_candidates
from kei_hub.modules.cutover_comparison import cutover_comparisons
from kei_hub.modules.experiments import snapshot_digest
from kei_hub.modules.projects import enroll, memberships

api = test_scenario_scoring.api
database = test_scenario_scoring.database


def test_reopen_and_replay_use_the_saved_judgment(api, monkeypatch):
    published, plan, scenario_path = freeze_inputs(api, financial_suite())
    run_id = "saved-judgment"
    request = {
        "kind": "import",
        "agent_id": plan["manifest"]["version"]["agent_id"],
        "version_id": plan["manifest"]["version"]["id"],
        "case_id": "income",
        "assessment_id": plan["manifest"]["id"],
        "record": {
            **imported_record(run_id, "120 万元", dict(LOCATION, page=3)),
            "source": "imported",
            "collector": "sanitized-fixture",
        },
    }
    write = scenario_path + "/reports/v2"
    first = read(api.post(write, json=request), 201)
    snapshot = first["snapshot"]
    score = snapshot["score"]
    assert first["sha256"] == snapshot_digest(snapshot)
    assert snapshot["kind"] == "import" and not snapshot["execution_performed"]
    assert snapshot["collector"] == "sanitized-fixture" and score["source"] == "imported"
    assert score["scenario_sha256"] == published["snapshot_sha256"]
    assert score["binding"]["plan_sha256"] == plan["manifest_sha256"]
    assert score["result"] == "failed"
    assert [check["status"] for check in score["checks"]] == ["passed", "failed"]
    assert read(api.get(score_path(scenario_path, run_id))) == score
    assert read(api.get(score["run_path"]))["sha256"] == score["run_sha256"]
    rejudge = {"kind": "rejudge", "request_id": str(uuid4()), "run_id": run_id}
    second = read(api.post(write, json=rejudge), 201)
    assert second["snapshot"]["kind"] == "rejudge"
    assert second["snapshot"]["original_report_path"] == snapshot["report_path"]
    assert second["snapshot"]["score"] == score

    def fail_if_rerated(*args):
        raise AssertionError("A saved judgment must not call the scorer again")

    monkeypatch.setattr(scenario_reports, "score_run", fail_if_rerated)
    assert read(api.get(snapshot["report_path"])) == first
    assert read(api.post(write, json=request), 201) == first
    assert read(api.post(write, json=rejudge), 201) == second
    changed = {**request, "record": {**request["record"], "collector": "different-source"}}
    assert read(api.post(write, json=changed), 409)["code"] == "IDEMPOTENCY_CONFLICT"
    assert read(api.get(snapshot["report_path"])) == first


def test_report_read_rechecks_the_actual_parent_plan(api, database):
    with ExitStack() as stack:
        clients = {"owner": api}
        actors = {}
        for role in ("curator", "reader", "r1", "r2"):
            client = clients[role] = stack.enter_context(TestClient(api.app))
            actors[role] = read(client.post("/api/v1/auth/register", json=account()), 201)["subject"]
        for role in ("curator", "reader"):
            enroll(database, enrollment(PROJECT, actors[role]))
        with database.begin() as conn:
            conn.execute(memberships.update().filter_by(project_id=PROJECT, subject=actors["reader"]).values(
                role="readonly",
            ))
        call = local_call(clients)
        base, scenario, draft, _, _ = seed_comparison_scenario(call, PROJECT)
        study = f"{base}/calibrations/{uuid4()}"
        call("owner", "start-study", "PUT", study, data={
            "scenario_id": draft["id"], "baseline_version": 1, "holdout_curator": actors["curator"],
            "reviewers": [actors["r1"], actors["r2"]],
        })
        intake = holdout_body("private-parent", workflow_record("private-parent", 8))
        intake["target"] = {"kind": "result", "criterion_id": "amount"}
        held = call("curator", "register-holdout", "PUT", f"{study}/samples/{uuid4()}", data=intake)
        original = call("curator", "read-holdout", "GET", held["original_report_path"])
        plan = original["snapshot"]["score"]["binding"]["assessment_id"]
        published = scenario + "/versions/1"
        command = {"kind": "import", "assessment_id": plan,
                   **holdout_body("private-sibling", workflow_record("private-sibling", 9))["report"]}
        sibling = call("curator", "save-sibling", "POST", published + "/reports/v2", 201, command)
        frozen = sibling["snapshot"]
        ordinary, ordinary_source = saved_report(call, published, "public-ordinary", "v1", "120 万元")
        sibling_source = {"kind": "report", "report_id": frozen["id"]}
        comparison = f"{base}/scenario-comparisons/{uuid4()}"
        frozen_comparison = call("curator", "save-comparison", "PUT", comparison, data={
            "scenario_id": draft["id"],
            "baseline": variant("base", {"income": ordinary_source}),
            "candidates": [variant("next", {"income": ordinary_source}), variant("held", {"income": sibling_source})],
        })

        for role in ("owner", "reader"):
            reader = clients[role]
            permitted = reader.get(ordinary["snapshot"]["report_path"])
            assert read(permitted) == ordinary and permitted.headers["cache-control"] == "no-store"
            for path in (held["original_report_path"], frozen["report_path"], frozen["score"]["run_path"],
                         frozen["evidence_links"]["checks"]["amount"], comparison):
                denied = reader.get(path)
                assert denied.status_code == 404 and denied.headers["cache-control"] == "no-store"
            analysis = f"{base}/overview/analysis"
            rows = read(reader.get(analysis + '/reports'))
            assert rows['total'] == 1 and rows['items'][0]['id'] == ordinary['snapshot']['id']
            listed = read(reader.get(analysis + '/comparisons'))
            assert listed == {'items': [], 'total': 0, 'start': 0, 'previous': None, 'next': None}
            read(reader.get(analysis + f"/comparisons/{frozen_comparison['snapshot']['id']}/next",
                            params={'digest': frozen_comparison['sha256']}), 404)
        assert call("curator", "read-sibling", "GET", frozen["report_path"]) == sibling
        assert call("curator", "replay-sibling", "POST", published + "/reports/v2", 201, command) == sibling


def test_derived_report_returns_check_the_actual_parent_plan(api, database):
    with ExitStack() as stack:
        clients = {"owner": api}
        actors = {}
        for role in ("curator", "reader", "r1", "r2"):
            client = clients[role] = stack.enter_context(TestClient(api.app))
            actors[role] = read(client.post("/api/v1/auth/register", json=account()), 201)["subject"]
        for role in ("curator", "reader"):
            enroll(database, enrollment(PROJECT, actors[role]))
        with database.begin() as conn:
            conn.execute(memberships.update().filter_by(project_id=PROJECT, subject=actors["reader"]).values(
                role="readonly",
            ))
        call = local_call(clients)
        base, scenario, draft, _, _ = seed_comparison_scenario(call, PROJECT)
        study = f"{base}/calibrations/{uuid4()}"
        call("owner", "study", "PUT", study, data={
            "scenario_id": draft["id"], "baseline_version": 1, "holdout_curator": actors["curator"],
            "reviewers": [actors["r1"], actors["r2"]],
        })
        intake = holdout_body("derived-parent", workflow_record("derived-parent", 1))
        intake["target"] = {"kind": "result", "criterion_id": "amount"}
        held = call("curator", "register", "PUT", f"{study}/samples/{uuid4()}", data=intake)
        original = call("curator", "holdout-original", "GET", held["original_report_path"])
        plan = original["snapshot"]["score"]["binding"]["assessment_id"]
        write = scenario + "/versions/1/reports/v2"
        command = {"kind": "import", "assessment_id": plan,
                   **holdout_body("derived-sibling", workflow_record("derived-sibling", 2))["report"]}
        sibling = call("curator", "save-sibling", "POST", write, 201, command)
        ordinary, _ = saved_report(call, scenario + "/versions/1", "derived-ordinary", "v1", "120 万元")
        enroll(database, enrollment(PROJECT, actors["curator"], "v2"))
        experiment = request_for(str(uuid4()), "compare-one")
        call("owner", "legacy-experiment", "POST", base + "/experiments", 201, experiment)
        call("owner", "legacy-output", "PUT", f"{base}/experiments/{experiment['id']}/outputs/v2/profit/1",
             data=answer("资料不足"))
        duals = base + "/cutover/dual-read-comparisons"
        cases = base + "/case-candidates"

        def derive(report):
            report_id = report["snapshot"]["id"]
            dual_request = {"id": str(uuid4()), "scenario_report_id": report_id, "legacy": {
                "kind": "experiment", "experiment_id": experiment["id"], "candidate_version_id": "v2", "case_id": "profit",
            }}
            dual = call("curator", "dual", "POST", duals, 201, dual_request)
            candidate = call("curator", "candidate", "POST", cases, 201, feedback(
                actors["curator"], {"kind": "report", "report_id": report_id, "criterion_id": "amount"},
            ))
            return dual, candidate

        hidden_dual, hidden_candidate = derive(sibling)
        open_dual, open_candidate = derive(ordinary)
        hidden_dual_id = hidden_dual["snapshot"]["request"]["id"]
        open_dual_id = open_dual["snapshot"]["request"]["id"]
        dual_path = f"{duals}/{hidden_dual_id}"
        case_path = f"{cases}/{hidden_candidate['id']}"

        def frozen_rows():
            with database.connect() as conn:
                return [sorted(map(str, conn.execute(select(table)).all())) for table in (
                    scenario_reports.scenario_reports, cutover_comparisons, case_candidates, case_candidate_sources,
                )]

        before = frozen_rows()
        failures = {}
        for role in ("owner", "reader"):
            client = clients[role]
            results = {
                "dual": client.get(dual_path),
                "feedback": client.get(case_path),
            }
            if role == "owner":
                results["replay"] = client.post(write, json=command)
            failures[role] = {key: result.status_code for key, result in results.items()}
            assert all(result.headers["cache-control"] == "no-store" for result in results.values())
            assert read(client.get(f"{duals}/{open_dual_id}")) == open_dual
            assert read(client.get(f"{cases}/{open_candidate['id']}")) == open_candidate
            failures[role]["dual_count"] = len(read(client.get(duals)))
            failures[role]["feedback_count"] = len(read(client.get(cases)))

        assert read(clients["curator"].get(dual_path)) == hidden_dual
        assert read(clients["curator"].get(case_path)) == hidden_candidate
        assert read(clients["curator"].post(write, json=command), 201) == sibling
        changed = {**command, "record": {**command["record"], "collector": "different-synthetic-source"}}
        assert read(api.post(write, json=changed), 409)["code"] == "IDEMPOTENCY_CONFLICT"
        assert frozen_rows() == before
        assert failures == {
            "owner": {"dual": 404, "feedback": 404, "replay": 404, "dual_count": 1, "feedback_count": 1},
            "reader": {"dual": 404, "feedback": 404, "dual_count": 1, "feedback_count": 1},
        }
