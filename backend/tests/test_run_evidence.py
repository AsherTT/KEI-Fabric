"""Validate that a single-try read only returns the selected attempt's local evidence."""

import json
import os
from pathlib import Path
from uuid import UUID, uuid4

import test_financial_execution_repair
from sqlalchemy import select
from test_assessment_trials import batch
from test_experiments import PROJECT, SUBJECT, initial_suite, plan_body
from test_financial_execution_repair import finance_plan, submit
from test_run_queue import enrollment

from kei_hub.modules.assessment_batch_queue import trial_batches
from kei_hub.modules.holdout_access import calibrations, holdout_evidence
from kei_hub.modules.projects import enroll
from kei_hub.modules.run_evidence import attempt_fees
from kei_hub.modules.run_worker import execute_once
from kei_hub.modules.trial_evidence import Charge, TrialDetail

api = test_financial_execution_repair.api
database = test_financial_execution_repair.database


def test_project_evidence_selects_one_financial_attempt(api, database):
    collection, _ = finance_plan(api)
    first, request = submit(api, collection, "model_timeout")
    second, other = submit(api, collection)
    assert execute_once(database) == UUID(request["id"])
    assert execute_once(database) == UUID(other["id"])
    prefix, assessment = collection.split("/assessments/")
    target = prefix + "/overview/run-board/trials/" + assessment.replace("/trial-batches", "/")
    for batch_path in (first, second):
        identifier = batch_path.rsplit("/", 1)[-1]
        summary = api.get(target + identifier).raise_for_status().json()
        assert summary["progress"]["planned"] == summary["progress"]["completed"] == 1
        assert len(summary["rounds"]) == 1 and summary["rounds"][0]["verdict"]["source"] == "read_time"
    first_url = target + request["id"] + "/rounds/1/attempts/"
    failed = api.get(first_url + "1").raise_for_status().json()
    succeeded = api.get(first_url + "2").raise_for_status().json()
    other_read = api.get(target + other["id"] + "/rounds/1/attempts/1").raise_for_status().json()
    assert failed["id"] == succeeded["id"] != other_read["id"]
    assert failed["attempts"] == succeeded["attempts"] == [1, 2]
    assert failed["status"] == "timeout" and failed["delivered_output"] is None
    assert succeeded["delivered_output"] == "120 万元"
    assert succeeded["verdict"]["result"] == "passed"
    assert failed["verdict"] is None
    failed_calls = {fee["id"] for fee in failed["fees"]}
    succeeded_calls = {fee["id"] for fee in succeeded["fees"]}
    assert failed_calls.isdisjoint(succeeded_calls)
    assert {step["id"] for step in succeeded["steps"]} <= succeeded_calls
    returned = next(step for step in succeeded["steps"] if step["receipt"])
    original = next(step for step in failed["steps"] if step["receipt"])
    assert returned["receipt"] != original["receipt"]
    assert returned["returned"][0]["location"]["page"] == 2
    assert succeeded["excerpts"][0]["sha256"] == returned["returned"][0]["excerpt_sha256"]
    assert succeeded == api.get(first_url + "2").raise_for_status().json()
    assert api.get(first_url + "3").status_code == 404
    assert api.get(first_url.replace("/rounds/1/", "/rounds/2/") + "2").status_code == 404
    board = prefix + "/overview/run-board"
    blank = {"passed": 0, "failed": 0, "pending": 0, "missing": 0, "not_applicable": 0}
    seeded = api.get(board, params={"view": "all", "search": request["id"]}).raise_for_status().json()
    assert seeded["pages"][0]["items"][0]["progress"] == {
        "planned": 1, "completed": 1, "normal": blank, "controlled": blank | {"missing": 1},
    }
    seeded_detail = api.get(target + request["id"]).raise_for_status().json()
    assert seeded_detail["progress"] == {"planned": 1, "completed": 1, "normal": blank, "controlled": blank | {"passed": 1}}
    assert seeded_detail["rounds"][0]["verdict"] == {
        "result": "passed", "source": "read_time", "rules_version": "kei-single-run-v1.3",
    }

    mixed_id = uuid4()
    mixed = request | {"id": str(mixed_id), "planned": 2, "controls": [
        {"trial": 2, "attempt": 1, "fault": "tool_timeout"},
        {"trial": 2, "attempt": 2, "fault": "model_timeout"},
    ]}
    api.post(collection, json=mixed).raise_for_status()
    for _ in range(2):
        assert execute_once(database) == mixed_id
    mixed_detail = api.get(target + str(mixed_id)).raise_for_status().json()
    assert mixed_detail["progress"] == {
        "planned": 2, "completed": 2, "normal": blank | {"passed": 1}, "controlled": blank | {"failed": 1},
    }
    assert [row["verdict"] for row in mixed_detail["rounds"]] == [
        {"result": result, "source": "read_time", "rules_version": "kei-single-run-v1.3"}
        for result in ("passed", "failed")
    ]
    mixed_board = api.get(board, params={"view": "all", "search": mixed_id}).raise_for_status().json()
    assert mixed_board["pages"][0]["items"][0]["progress"] == {
        "planned": 2, "completed": 2, "normal": blank | {"missing": 1}, "controlled": blank | {"missing": 1},
    }
    # The new execution status takes precedence if a historical round has a different marker.
    with database.begin() as conn:
        selection = trial_batches.c.id == mixed_id
        saved = conn.scalar(select(trial_batches.c.trials).where(selection))
        saved[-1]["stop_reason"] = "call_budget"
        conn.execute(trial_batches.update().where(selection).values(
            trials=saved, status="exec_stopped", execution_stop="cost_budget",
        ))
    stopped = api.get(board, params={"view": "all", "search": mixed_id}).raise_for_status().json()
    assert stopped["pages"][0]["items"][0]["stop_reason"] == "cost_budget"
    assert api.get(target + str(mixed_id)).raise_for_status().json()["stop_reason"] == "cost_budget"


def test_bound_receipt_read_respects_held_source_run(api, database):
    collection, _ = finance_plan(api)
    held, first = submit(api, collection)
    ordinary, second = submit(api, collection)
    assert execute_once(database) == UUID(first["id"])
    assert execute_once(database) == UUID(second["id"])

    def linked_receipt(batch):
        state = api.get(batch + "/trials/1").raise_for_status().json()
        lookup = next(call["execution"]["lookup"] for call in state["attempts"][0]["calls"]
                      if call["execution"]["lookup"])
        return state["run_id"], lookup["path"]

    held_id, held_receipt = linked_receipt(held)
    _, ordinary_receipt = linked_receipt(ordinary)
    response = api.get(ordinary_receipt).raise_for_status()
    assert api.get(held_receipt).status_code == 200
    study = uuid4()
    with database.begin() as conn:
        conn.execute(calibrations.insert().values(
            project_id=PROJECT, id=study,
            header={"created_by": SUBJECT, "setup": {"holdout_curator": "legacy-curator"}},
        ))
        conn.execute(holdout_evidence.insert().values(
            project_id=PROJECT, run_id=held_id, calibration_id=study, legacy=True,
        ))
    assert api.get(ordinary_receipt).content == response.content
    assert api.get(held_receipt).status_code == 404


def test_attempt_fee_projection_deduplicates_replay_and_marks_conflict(api, database):
    collection, _ = finance_plan(api)
    batch, request = submit(api, collection, "model_timeout")
    assert execute_once(database) == UUID(request["id"])
    real = TrialDetail.model_validate(api.get(batch + "/trials/1").raise_for_status().json())
    early, later = real.attempts
    template = next(call for call in later.calls if call.action_id is not None)

    def meter(identifier, scope, kind, currency, amount):
        return template.model_copy(update={
            "id": identifier, "scope": scope,
            "charge": Charge(kind=kind, currency=currency, amount_micros=amount, source="controlled-local-meter"),
        })

    # Controlled amounts are separate from the real PostgreSQL worker's own meter.
    k1 = meter("K1", "participant", "actual", "CNY", 12000)
    k2 = meter("K2", "participant", "actual", "CNY", 8000)
    m1 = meter("M1", "participant", "unknown", "CNY", None)
    m2 = meter("M2", "participant", "estimated", "USD", 3000)
    e1 = meter("E1", "evaluator", "actual", "CNY", 0)
    controlled = real.model_copy(update={"attempts": [
        early.model_copy(update={"calls": [k1, m1]}),
        later.model_copy(update={"calls": [k1, k2, m2, e1]}),
    ]})
    saved = {call.id: (owner, call) for owner, calls in ((1, [k1, m1]), (2, [k2, m2, e1])) for call in calls}
    first = attempt_fees(controlled, 1, saved)
    second = attempt_fees(controlled, 2, saved)
    assert [(fee.id, fee.state, fee.charge.amount_micros) for fee in first] == [
        ("K1", "actual", 12000), ("M1", "unknown", None),
    ]
    assert [(fee.id, fee.state, fee.charge.currency, fee.charge.amount_micros) for fee in second] == [
        ("K2", "actual", "CNY", 8000), ("M2", "estimated", "USD", 3000), ("E1", "actual", "CNY", 0),
    ]
    assert k1.action_id == k2.action_id and k1.id != k2.id
    assert first == attempt_fees(controlled, 1, saved)
    conflict = meter("K2", "participant", "actual", "CNY", 9000)
    disputed = attempt_fees(controlled, 2, saved | {"K2": (2, conflict)})
    assert [(entry.id, entry.state) for entry in disputed] == [
        ("K2", "inconsistent"), ("M2", "estimated"), ("E1", "actual"),
    ]
    assert disputed[0].charge is None


def test_legacy_round_claim_conflict_keeps_progress_and_has_no_verdict(api, database):
    collection, scenario = finance_plan(api)
    first, a = batch(api, collection, planned=1)
    second, b = batch(api, collection, planned=2)
    for _ in range(3):
        assert execute_once(database)
    prefix, assessment = collection.split("/assessments/")
    assessment = assessment.removesuffix("/trial-batches")
    board = prefix + "/overview/run-board"
    def detail(id_):
        return board + f"/trials/{assessment}/{id_}"
    legacy = api.get(first + "/trials/1").raise_for_status().json()
    child = api.get(second + "/trials/2").raise_for_status().json()
    record = api.get(prefix + "/run-records/" + legacy["run_id"]).raise_for_status().json()
    assert "execution" not in record["snapshot"]["evidence"]
    api.post(scenario + "/reports/v2", json={
        "kind": "import", "agent_id": "runner", "version_id": "v1", "case_id": "income",
        "assessment_id": assessment, "record": record["snapshot"]["evidence"],
    }).raise_for_status()
    def rows():
        page = api.get(board, params={"view": "all"}).raise_for_status().json()["pages"][0]
        return {row["id"]: row for row in page["items"]}
    assert api.get(detail(a["id"])).raise_for_status().json()["rounds"][0]["verdict"] == {
        "result": "pending", "source": "stored", "rules_version": "kei-scenario-score-v1",
    }
    assert rows()[a["id"]]["progress"]["normal"]["pending"] == 1
    assert legacy["run_id"] not in rows()
    # Both envelopes and the retained source satisfy the stored legacy model.
    # This constructs archive ambiguity in an isolated database; the runner generates new run IDs.
    batch_rows = trial_batches.c
    with database.begin() as conn:
        data = conn.execute(select(trial_batches).where(batch_rows.id == UUID(b["id"]))).mappings().one()
        second_round = TrialDetail.model_validate(data["trials"][0])
        claim = TrialDetail.model_validate(legacy | {
            "batch_id": b["id"], "trial_plan_sha256": data["plan_sha256"], "action_id": str(second_round.action_id),
        })
        conn.execute(trial_batches.update().where(batch_rows.id == UUID(b["id"])).values(
            trials=[claim.model_dump(mode="json"), data["trials"][1]], execution_stop="call_budget",
        ))
    conflicted = rows()
    assert conflicted[legacy["run_id"]]["relation"] == "inconsistent"
    details = {}
    for identifier, count in ((a["id"], 1), (b["id"], 2)):
        response = api.get(detail(identifier)).raise_for_status().json()
        details[identifier] = response
        assert conflicted[identifier]["progress"]["completed"] == response["progress"]["completed"] == count
        assert conflicted[identifier]["relation"] == "inconsistent"
        assert conflicted[identifier]["progress"]["normal"]["pending"] == 0
        assert response["rounds"][0]["state"] == "inconsistent"
        assert response["rounds"][0]["verdict"] is None
        assert api.get(detail(identifier) + "/rounds/1/attempts/1").status_code == 503
    study = uuid4()
    with database.begin() as conn:
        conn.execute(calibrations.insert().values(
            project_id=PROJECT, id=study,
            header={"created_by": SUBJECT, "setup": {"holdout_curator": "fixture-curator"}},
        ))
        conn.execute(holdout_evidence.insert().values(
            project_id=PROJECT, run_id=child["run_id"], calibration_id=study, legacy=True,
        ))
    remaining = rows()
    assert b["id"] not in remaining and legacy["run_id"] not in remaining
    assert remaining[a["id"]]["progress"]["normal"]["pending"] == 1
    assert api.get(detail(a["id"])).raise_for_status().json()["rounds"][0]["verdict"]["source"] == "stored"
    assert api.get(detail(b["id"])).status_code == 404
    assert all(row["stop_reason"] is None for row in remaining.values())

    peer = "board-claim-peer"
    enroll(database, enrollment(peer, SUBJECT))
    peer_root = f"/api/v1/projects/{peer}"
    api.put(peer_root + "/suites/finance/versions/v1", json=initial_suite()).raise_for_status()
    peer_plan = plan_body()
    api.post(peer_root + "/assessments", json=peer_plan).raise_for_status()
    peer_scope = peer_root + f"/assessments/{peer_plan['id']}"
    peer_record = api.post(peer_scope + "/scenarios/income/run-records",
                           json=record["snapshot"]["evidence"]).raise_for_status().json()
    _, peer_batch = batch(api, peer_scope + "/trial-batches", planned=1)
    with database.begin() as conn:
        selection = (batch_rows.project_id == peer) & (batch_rows.id == UUID(peer_batch["id"]))
        peer_plan_sha = conn.scalar(select(batch_rows.plan_sha256).where(selection))
        peer_claim = TrialDetail.model_validate(legacy | {
            "batch_id": peer_batch["id"], "trial_plan_sha256": peer_plan_sha, "run_sha256": peer_record["sha256"],
        })
        conn.execute(trial_batches.update().where(selection).values(
            status="completed", trials=[peer_claim.model_dump(mode="json")],
        ))
    assert rows() == remaining
    assert api.get(detail(a["id"])).raise_for_status().json()["rounds"][0]["verdict"]["source"] == "stored"
    if output := os.getenv("KEI_RUN_BOARD_EVIDENCE"):
        Path(output).with_name("legacy-claim-boundary.json").write_text(json.dumps({
            "retained_first_round": legacy,
            "second_batch_claim": claim.model_dump(mode="json"),
            "same_project_conflicted_rows": conflicted,
            "conflicted_details": details,
            "with_second_batch_hidden": remaining,
            "foreign_project_same_run": peer_claim.model_dump(mode="json"),
            "first_batch_after_scope_checks": api.get(detail(a["id"])).raise_for_status().json(),
        }, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
