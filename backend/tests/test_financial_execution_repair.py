"""Exercise delivered financial answers and the 0019 archive boundary."""

from uuid import UUID, uuid4

import test_scenario_scoring
from sqlalchemy import select
from test_configuration_trials import CONNECTION_NAME, publish
from test_experiments import migrate, plan_body
from test_scenario_library import SCENARIOS, SUITE_URL, body, read
from test_scenario_scoring import (
    FINANCE_VERSION,
    PLANS,
    RECORDS,
    financial_suite,
    score_path,
)

from kei_hub.modules.assessment_batch_queue import trial_batches, trial_calls
from kei_hub.modules.assessment_runs import assessment_runs
from kei_hub.modules.experiments import snapshot_digest
from kei_hub.modules.financial_trial_worker import FinancialRound
from kei_hub.modules.run_worker import execute_once
from kei_hub.modules.trial_execution import FALLBACK, trial_effects

api = test_scenario_scoring.api
database = test_scenario_scoring.database
LOCATION = {"source_id": "dated-finance", "version_id": "first", "page": 2}


def finance_plan(api):
    suite = financial_suite()
    suite["sources"][0].update(LOCATION)
    suite["sources"][0]["synthetic_lookup"] = {
        "business_date": "2026-12-04", "available_at": "2026-12-04T00:00:00+08:00",
    }
    suite["cases"][0]["source"] = LOCATION
    for check in suite["cases"][0]["result_checks"]:
        check["source"] = LOCATION
    read(api.put(f"{SUITE_URL}/{FINANCE_VERSION}", json=suite))
    draft = read(api.post(SCENARIOS, json=body(suite_version_id=FINANCE_VERSION)), 201)
    versions = f"{SCENARIOS}/{draft['id']}/versions"
    read(api.post(versions, json={"expected_revision": draft["revision"]}), 201)
    plan = {
        **plan_body(),
        "suite_version_id": FINANCE_VERSION,
        "as_of": "2026-12-04T01:00:00+08:00",
        "budget": {"max_external_calls": 30, "max_cost_cents": 100, "currency": "CNY"},
    }
    plan["scenarios"][0]["checks"][1]["source"] = LOCATION
    read(api.post(PLANS, json=plan), 201)
    publish(api, "v1")
    return f"{PLANS}/{plan['id']}/trial-batches", f"{versions}/1"


def submit(api, path, *faults):
    request = {
        "id": str(uuid4()), "case_id": "income", "mode": "independent", "planned": 1,
        "controls": [
            {"trial": 1, "attempt": number, "fault": fault}
            for number, fault in enumerate(faults, 1)
        ],
        "execution": {
            "connection": {"name": CONNECTION_NAME, "version": "v1"},
            "lookup": {"source": LOCATION, "business_date": "2026-12-04"},
            "apply_marker": True,
        },
    }
    return read(api.post(path, json=request), 202)["batch_path"], request


def test_financial_rejudge_follows_delivered_text_and_step(api, database, monkeypatch):
    path, scenario = finance_plan(api)
    original_publish = FinancialRound._publish
    examples = (
        ((), "first_success", "120 万元", ["passed", "passed"]),
        (("tool_timeout",), "recovered", "120 万元", ["passed", "passed"]),
        (("tool_timeout", "model_timeout"), "degraded", FALLBACK, ["failed", "pending"]),
        (("tool_rejected",), "failed", None, ["pending", "pending"]),
        ((), "cancelled", None, ["pending", "pending"]),
    )
    for faults, outcome, text, checks in examples:
        batch, request = submit(api, path, *faults)
        if outcome == "cancelled":
            def cancel_before_publish(round_, verdict, answer, stop, batch=batch):
                assert answer.text == "120 万元"
                assert read(api.post(batch + "/cancel"))["execution_state"] == "cancelling"
                return original_publish(round_, verdict, answer, stop)

            monkeypatch.setattr(FinancialRound, "_publish", cancel_before_publish)
        assert execute_once(database) == UUID(request["id"])
        trial = read(api.get(batch + "/trials/1"))
        run = read(api.get(f"{RECORDS}/{trial['run_id']}"))
        evidence = run["snapshot"]["evidence"]
        assert evidence["final_output_summary"] == trial["output"] == text
        assert trial["outcome"] == ("pending" if outcome == "cancelled" else outcome)
        answer = evidence["annotations"]["answer"]
        attempts = trial["attempts"]
        participant = next(call for call in attempts[0]["calls"] if call["stage"] == "model")
        assert participant["execution"]["answer"]["text"] == "120 万元"
        assert participant["usage"]["output_bytes"] > 0
        assert [step["id"] for step in evidence["steps"]] == [
            call["id"] for attempt in attempts for call in attempt["calls"]
        ]
        if outcome in ("first_success", "recovered"):
            final_model = next(call for call in attempts[-1]["calls"] if call["stage"] == "model")
            assert answer == {"text": text, "citation": LOCATION, "step_id": final_model["id"]}
        elif outcome == "degraded":
            assert answer == {"text": FALLBACK, "citation": None, "step_id": None}
        else:
            assert answer is None
        if outcome == "cancelled":
            assert read(api.get(batch))["execution"]["state"] == "cancelled"
            assert attempts[0]["status"] == "succeeded" and trial["effect"] == "once"

        rejudge = {"kind": "rejudge", "request_id": str(uuid4()), "run_id": trial["run_id"]}
        saved = read(api.post(scenario + "/reports/v2", json=rejudge), 201)
        score = saved["snapshot"]["score"]
        assert score == read(api.get(score_path(scenario, trial["run_id"])))
        assert [check["status"] for check in score["checks"]] == checks
        assert [check["observed"] for check in score["checks"]] == [
            text, answer["citation"] if answer else None,
        ]
        assert score["answer_step_id"] == (answer["step_id"] if answer else None)
        assert score["run_sha256"] == run["sha256"]

        if outcome in ("degraded", "recovered"):
            # Simulate a previously persisted annotation from the first attempt.
            snapshot = run["snapshot"]
            evidence["annotations"]["answer"] = participant["execution"]["answer"]
            digest = snapshot_digest(snapshot)
            with database.begin() as conn:
                conn.execute(assessment_runs.update().filter_by(
                    project_id=snapshot["binding"]["project_id"], run_id=trial["run_id"],
                ).values(snapshot=snapshot, sha256=digest))
            old_report = saved["snapshot"]["report_path"]
            assert read(api.get(old_report)) == saved
            assert read(api.post(scenario + "/reports/v2", json=rejudge), 201) == saved
            rejudge["request_id"] = str(uuid4())
            corrected = read(api.post(scenario + "/reports/v2", json=rejudge), 201)["snapshot"]["score"]
            assert corrected["answer_step_id"] is None and corrected["run_sha256"] == digest
            assert [check["observed"] for check in corrected["checks"]] == [text, None]
            assert read(api.get(score["run_path"])) == {"snapshot": snapshot, "sha256": digest}


def test_downgrade_moves_financial_batches_and_reupgrade_cannot_claim_them(api, database):
    path, _ = finance_plan(api)
    legacy = {"id": str(uuid4()), "case_id": "income", "mode": "independent", "planned": 1}
    read(api.post(path, json=legacy), 202)
    assert execute_once(database) == UUID(legacy["id"])
    legacy_detail = api.get(path + "/" + legacy["id"]).content
    complete, complete_request = submit(api, path)
    assert execute_once(database) == UUID(complete_request["id"])
    queued, queued_request = submit(api, path)
    calls = select(trial_calls).order_by(trial_calls.c.call_id)
    with database.connect() as conn:
        before = conn.execute(select(trial_batches).order_by(trial_batches.c.created_at)).mappings().all()
        assert [str(row["id"]) for row in before] == [
            legacy["id"], complete_request["id"], queued_request["id"],
        ]
        journal = conn.execute(calls).mappings().all()
        effects = conn.execute(select(trial_effects).where(
            trial_effects.c.batch_id == before[1]["id"],
        )).mappings().all()
        assert len(journal) == 4 and len(effects) == 1

    migrate("downgrade", "0018_tool_lookup_receipts")
    with database.connect() as conn:
        old_ids = conn.exec_driver_sql("SELECT id FROM evaluation_trial_batches").scalars().all()
        assert old_ids == [UUID(legacy["id"])]
        archive = conn.exec_driver_sql(
            "SELECT batch, calls, effects FROM evaluation_trial_execution_archive "
            "ORDER BY batch->>'created_at'"
        ).mappings().all()
        assert [row["batch"]["status"] for row in archive] == ["exec_completed", "exec_queued"]
        assert {row["call_id"] for row in archive[0]["calls"]} == {row["call_id"] for row in journal}
        assert archive[0]["effects"][0]["effect_id"] == str(effects[0]["effect_id"])

    migrate("upgrade", "head")
    assert api.get(path + "/" + legacy["id"]).content == legacy_detail
    assert read(api.get(complete))["execution"]["state"] == "archived"
    assert read(api.get(queued))["execution"]["state"] == "archived"
    assert read(api.post(path, json=queued_request), 202)["execution_state"] == "archived"
    assert execute_once(database) is None
    with database.connect() as conn:
        assert conn.execute(calls).mappings().all() == journal
        assert conn.execute(select(trial_effects).where(
            trial_effects.c.batch_id == before[1]["id"],
        )).mappings().all() == effects
