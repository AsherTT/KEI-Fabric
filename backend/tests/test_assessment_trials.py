"""Local trial regressions with PostgreSQL, the public project API, and the normal worker."""

import os
from concurrent.futures import ThreadPoolExecutor
from threading import Barrier
from uuid import UUID, uuid4

import pytest
import test_assessments
from fastapi.testclient import TestClient
from sqlalchemy import func, select
from test_assessments import MEMBER, PILOT, PLANS, PROJECT_URL, plan_body
from test_run_queue import enrollment

from kei_hub.api.projects import PASSWORD
from kei_hub.modules import assessment_trials
from kei_hub.modules.holdout_access import calibrations, holdout_evidence
from kei_hub.modules.projects import enroll, memberships
from kei_hub.modules.run_worker import execute_once
from kei_hub.modules.trial_execution import trial_effects

database = test_assessments.database
pilot = test_assessments.pilot


def create_plan(client, calls=100, cents=100, **changes):
    body = plan_body()
    body.update(changes)
    body.update(id=str(uuid4()), budget={"max_external_calls": calls, "max_cost_cents": cents, "currency": "CNY"})
    response = client.post(PLANS, json=body)
    response.raise_for_status()
    return PLANS + "/" + body["id"] + "/trial-batches"


def batch(client, path, *, planned=3, mode="independent", controls=()):
    body = {"id": str(uuid4()), "case_id": "income", "mode": mode, "planned": planned, "controls": list(controls)}
    response = client.post(path, json=body)
    assert response.status_code == 202
    return path + "/" + body["id"], body


def run_all(engine):
    for _ in range(51):
        if execute_once(engine) is None:
            return
    pytest.fail("local trial work did not terminate")


def test_batch_summaries_respect_held_child_run(pilot, database):
    collection = create_plan(pilot)
    held_path, held = batch(pilot, collection, planned=1)
    ordinary_path, ordinary = batch(pilot, collection, planned=1)
    run_all(database)
    held_round = pilot.get(held_path + "/trials/1").raise_for_status().json()
    ordinary_report = pilot.get(ordinary_path).raise_for_status().json()
    study_id = uuid4()
    with database.begin() as conn:
        conn.execute(calibrations.insert().values(
            project_id=PILOT, id=study_id,
            header={"created_by": MEMBER, "setup": {"holdout_curator": "fixture-curator"}},
        ))
        conn.execute(holdout_evidence.insert().values(
            project_id=PILOT, run_id=held_round["run_id"], calibration_id=study_id, legacy=True,
        ))
    activity = pilot.get(PROJECT_URL + "/overview/runs").raise_for_status().json()["items"]
    listings = pilot.get(collection).raise_for_status().json()
    assert (
        {row["id"] for row in listings},
        {row["id"] for row in activity if row["kind"] == "trial"},
        pilot.get(held_path).status_code,
        pilot.get(held_path + "/trials/1").status_code,
    ) == ({ordinary["id"]}, {ordinary["id"]}, 404, 404)
    assert held["id"] not in {row["id"] for row in activity}
    assert pilot.get(ordinary_path).raise_for_status().json() == ordinary_report


def test_trials_recovery_context_and_metering(pilot, database):
    path = create_plan(pilot)
    independent, _ = batch(pilot, path, planned=12, controls=[
        {"trial": 2, "attempt": 1, "fault": "tool_timeout_after_effect", "duplicate_receipt": True},
        {"trial": 3, "attempt": 1, "fault": "tool_timeout_after_effect"},
        {"trial": 3, "attempt": 2, "apply_again": True},
        {"trial": 4, "attempt": 1, "fault": "tool_unobserved"},
        {"trial": 5, "attempt": 1, "fault": "model_timeout", "missing_model_price": True},
        {"trial": 5, "attempt": 2, "fault": "model_timeout"},
        {"trial": 11, "attempt": 1, "fault": "model_timeout"},
        {"trial": 11, "attempt": 2, "fault": "tool_rejected", "foreign_tool_currency": True},
    ])
    session, _ = batch(pilot, path, mode="session")
    assert pilot.get(independent + "/trials/1").status_code == 404
    run_all(database)

    def evidence(url, number):
        response = pilot.get(f"{url}/trials/{number}")
        response.raise_for_status()
        trial = response.json()
        source = pilot.get(PROJECT_URL + "/run-records/" + trial["run_id"]).json()
        assert source["sha256"] == trial["run_sha256"]
        assert trial["batch_id"] == url.rsplit("/", 1)[-1]
        assert [step["id"] for step in source["snapshot"]["evidence"]["steps"]] == [
            call["id"] for attempt in trial["attempts"] for call in attempt["calls"]
        ]
        return trial

    report = pilot.get(independent).json()
    assert (report["completed"], report["remaining"], report["attempts"]) == (12, 0, 16)
    normal, controlled = report["cohorts"]
    assert normal["success"] == {"numerator": 7, "denominator": 7}
    assert normal["recovery"] == {"numerator": 0, "denominator": 0}
    assert controlled["success"] == {"numerator": 2, "denominator": 4}
    assert controlled["recovery"] == {"numerator": 2, "denominator": 4}
    assert report["success_cost"] == {"successes": 9, "reason": "missing_charge", "amounts_micros": {}}
    assert {(f["scope"], f["currency"], f["kind"]) for f in report["fees"]} == {
        ("participant", "CNY", "actual"), ("participant", "CNY", "estimated"),
        ("participant", "CNY", "unknown"), ("participant", "USD", "actual"),
        ("evaluator", "CNY", "actual"),
    }

    normal_round, same, repeated, unknown, fallback, failed = [
        evidence(independent, i) for i in (1, 2, 3, 4, 5, 11)
    ]
    assert (same["outcome"], same["effect"]) == ("recovered", "once")
    assert (repeated["outcome"], repeated["effect"]) == ("recovered", "duplicate")
    assert (unknown["outcome"], unknown["effect"]) == ("pending", "unknown")
    assert (fallback["outcome"], failed["outcome"]) == ("degraded", "failed")
    first_tool = same["attempts"][0]["calls"][-1]
    next_tool = same["attempts"][1]["calls"][1]
    assert first_tool["status"] == "timeout" and next_tool["status"] == "ok"
    assert len(first_tool["receipts"]) == 2 and first_tool["receipts"][0] == first_tool["receipts"][1]
    assert next_tool["receipts"][0] == first_tool["receipts"][0] and first_tool["id"] != next_tool["id"]
    assert failed["prior_turns"] == normal_round["prior_turns"] == []
    assert failed["attempts"][0]["calls"][0]["input"] == normal_round["attempts"][0]["calls"][0]["input"]
    assert failed["attempts"][0]["calls"][0]["status"] == "timeout"
    assert evidence(independent, 11) == failed
    assert report["plan_sha256"] == failed["trial_plan_sha256"]
    final_session = evidence(session, 3)
    assert [turn["trial"] for turn in final_session["prior_turns"]] == [1, 2]
    assert final_session["attempts"][0]["calls"][0]["input"] != normal_round["attempts"][0]["calls"][0]["input"]
    assert pilot.get(session).json()["success_cost"] == {
        "successes": 3, "reason": None, "amounts_micros": {"CNY": 60_000},
    }
    with database.connect() as conn:
        for trial, count in [(same, 1), (repeated, 2), (unknown, 1)]:
            assert conn.scalar(select(func.count()).select_from(trial_effects).where(
                trial_effects.c.action_id == UUID(trial["action_id"]),
            )) == count


def test_batch_submission_replay_failure_rollback_and_budget_stop(pilot, database, monkeypatch):
    path = create_plan(pilot, calls=3)
    url, body = batch(pilot, path)
    start = Barrier(6)

    def resubmit(index):
        with TestClient(pilot.app) as client:
            start.wait(timeout=10)
            request = body if index < 5 else {**body, "planned": 2}
            result = client.post(path, json=request, auth=(MEMBER, os.environ[PASSWORD]))
            return result.status_code

    with ThreadPoolExecutor(max_workers=6) as workers:
        assert sorted(workers.map(resubmit, range(6))) == [202] * 5 + [409]
    assert len(pilot.get(path).json()) == 1

    original = assessment_trials.run_trial

    def process_then_interrupt(*args, **kwargs):
        original(*args, **kwargs)
        raise RuntimeError("test worker interrupted before commit")

    with monkeypatch.context() as override:
        override.setattr(assessment_trials, "run_trial", process_then_interrupt)
        with pytest.raises(RuntimeError, match="interrupted"):
            execute_once(database)
    assert pilot.get(url).json()["calls_used"] == 0
    with database.connect() as conn:
        assert conn.scalar(select(func.count()).select_from(trial_effects)) == 0
    assert pilot.get(PROJECT_URL + "/run-records").json() == []
    with ThreadPoolExecutor(max_workers=5) as workers:
        list(workers.map(lambda _: execute_once(database), range(5)))
    run_all(database)
    stopped = pilot.get(url).json()
    assert stopped["stop_reason"] == "call_budget" and stopped["calls_used"] == 3
    assert (stopped["completed"], stopped["remaining"]) == (1, 2)
    assert [t["state"] for t in stopped["trials"]] == ["completed", "interrupted", "not_started"]
    assert pilot.get(url + "/trials/3").status_code == 404
    assert pilot.post(path, json=body).json()["status"] == "stopped"

    limited = create_plan(pilot, cents=1)
    halted, _ = batch(pilot, limited, controls=[{"trial": 1, "attempt": 1, "missing_model_price": True}])
    run_all(database)
    report = pilot.get(halted).json()
    assert report["stop_reason"] == "cost_budget" and report["calls_used"] == report["reserved_micros"] == 0
    assert report["completed"] == 0 and report["success_cost"]["reason"] == "zero_success"


def test_trial_project_role_and_scope(pilot, database):
    path = create_plan(pilot)
    url, body = batch(pilot, path, planned=1)
    run_all(database)
    enroll(database, enrollment("other-trials", MEMBER))
    other = url.replace(f"/projects/{PILOT}/", "/projects/other-trials/")
    assert pilot.get(other).status_code == pilot.get(other + "/trials/1").status_code == 404
    assert pilot.post(path, json={**body, "controls": [{"trial": 2, "attempt": 1}]}).status_code == 422
    with database.begin() as conn:
        conn.execute(memberships.update().filter_by(project_id=PILOT, subject=MEMBER).values(role="readonly"))
    assert pilot.get(url).status_code == pilot.get(url + "/trials/1").status_code == 200
    assert pilot.post(path, json=body).status_code == 403
    with database.begin() as conn:
        conn.execute(memberships.delete().filter_by(project_id=PILOT, subject=MEMBER))
    assert pilot.get(url).status_code == pilot.get(url + "/trials/1").status_code == 404
