"""Saved scenario judgments use the original record and frozen standard."""

from uuid import uuid4

import test_scenario_scoring
from test_scenario_library import read
from test_scenario_scoring import (
    LOCATION,
    financial_suite,
    freeze_inputs,
    imported_record,
    score_path,
)

from kei_hub.modules import scenario_reports
from kei_hub.modules.experiments import snapshot_digest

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
