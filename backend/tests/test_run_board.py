"""Project run discovery over real PostgreSQL with the existing synthetic runner."""

import json
import os
from copy import deepcopy
from datetime import UTC, datetime, timedelta
from pathlib import Path
from time import perf_counter
from uuid import UUID, uuid4

import test_assessment_trials
from sqlalchemy import event, select
from test_assessment_trials import batch, create_plan, run_all
from test_assessments import PROJECT_URL
from test_run_queue import submit_body

from kei_hub.modules.assessment_batch_queue import trial_batches
from kei_hub.modules.assessment_runs import assessment_runs
from kei_hub.modules.assessments import assessments
from kei_hub.modules.experiments import snapshot_digest
from kei_hub.modules.run_board import elapsed_millis
from kei_hub.modules.run_queue import runs
from kei_hub.modules.run_worker import execute_once

database = test_assessment_trials.database
pilot = test_assessment_trials.pilot
BOARD = PROJECT_URL + "/overview/run-board"


def test_board_duration_uses_the_recorded_millisecond_precision():
    start = datetime(2026, 12, 22, tzinfo=UTC)
    assert elapsed_millis(start, start + timedelta(microseconds=26002)) == 26.002
    assert elapsed_millis(start, start) == 0
    assert elapsed_millis(start, start - timedelta(microseconds=1)) is None
    assert elapsed_millis(None, start) is None


def test_project_board_pages_three_sources_before_limiting(pilot, database):
    plan = create_plan(pilot)
    batch_ids = [str(UUID(int=number)) for number in range(2, 53)]
    collision = "00000000-0000-4000-8000-000000000001"
    when = datetime(2026, 12, 20, tzinfo=UTC)
    for batch_id in batch_ids:
        pilot.post(plan, json={
            "id": batch_id, "case_id": "income", "mode": "independent", "planned": 1,
        }).raise_for_status()
    assert {str(execute_once(database)) for _ in batch_ids} == set(batch_ids)
    queue = pilot.post(f"{PROJECT_URL}/runs", json=submit_body("Synthetic queue record")).raise_for_status().json()
    import_path = plan.removesuffix("/trial-batches") + "/scenarios/income/run-records"
    for run_id, time in ((collision, when.isoformat()), *((f"undated-{n}", None) for n in range(10))):
        pilot.post(import_path, json={
            "run_id": run_id, "source": "imported", "coverage": "partial",
            "steps": [], "started_at": time, "status": "unknown",
        }).raise_for_status()
    with database.begin() as conn:
        conn.execute(runs.update().where(runs.c.id == UUID(queue["id"])).values(
            id=UUID(collision), created_at=when, lease_until=when - timedelta(days=1), status="running",
        ))
        conn.execute(trial_batches.update().where(trial_batches.c.id.in_(
            [UUID(value) for value in batch_ids],
        )).values(created_at=when))
    first_response = pilot.get(BOARD).raise_for_status()
    assert first_response.headers["cache-control"] == "no-store"
    first = first_response.json()
    assert first["counts"] == {"all": 63, "running": 0, "attention": 12, "finished": 51}
    lanes = {page["view"]: page for page in first["pages"]}
    assert [item["id"] for item in lanes["finished"]["items"]] == batch_ids[:3]
    assert lanes["finished"]["items"][0]["progress"]["completed"] == 1
    assert [(item["kind"], item["id"], item["status"]) for item in lanes["attention"]["items"]][:2] == [
        ("queue", collision, "recoverable"), ("record", collision, "unknown"),
    ]
    tail = pilot.get(BOARD, params={"view": "all", "list_page": 999999}).raise_for_status().json()["pages"][0]
    assert tail["number"] == 8 and tail["total"] == 63
    assert [item["id"] for item in tail["items"]] == [f"undated-{n}" for n in range(3, 10)]
    late_batch = pilot.get(BOARD, params={"finished_page": 17}).raise_for_status().json()["pages"][2]
    assert [item["id"] for item in late_batch["items"]] == batch_ids[-3:]
    matches = pilot.get(BOARD, params={"view": "all", "search": collision}).raise_for_status().json()
    assert matches["counts"]["all"] == 2
    assert {item["kind"] for item in matches["pages"][0]["items"]} == {"queue", "record"}

    # A real state transition updates the columns on the next read.
    assert str(execute_once(database)) == collision
    refreshed = pilot.get(BOARD, params={"search": collision}).raise_for_status().json()
    assert refreshed["counts"] == {"all": 2, "running": 0, "attention": 1, "finished": 1}

    # A conflicting historical link must stay visible independently and cannot open an attempt.
    broken_id = UUID(batch_ids[-1])
    with database.begin() as conn:
        existing = conn.execute(
            select(trial_batches.c.trials).where(trial_batches.c.id == broken_id)
        ).scalar_one()
        original_id = existing[0]["run_id"]
        existing[0]["run_sha256"] = "f" * 64
        conn.execute(trial_batches.update().where(trial_batches.c.id == broken_id).values(trials=existing))
    orphan = pilot.get(BOARD, params={"view": "all", "search": original_id}).raise_for_status().json()
    assert orphan["counts"]["all"] == 1
    assert orphan["pages"][0]["items"][0]["relation"] == "inconsistent"
    broken = BOARD + f"/trials/{plan.split('/')[-2]}/{broken_id}"
    assert pilot.get(broken).raise_for_status().json()["rounds"][0]["state"] == "inconsistent"
    assert pilot.get(broken + "/rounds/1/attempts/1").status_code == 503


def test_seven_planned_rounds_keep_execution_and_judgment_denominators_separate(pilot, database):
    collection = create_plan(pilot, calls=8)
    path, request = batch(pilot, collection, planned=7, controls=[
        {"trial": 2, "attempt": 1, "duplicate_receipt": True, "foreign_tool_currency": True,
         "missing_model_price": True},
    ])
    run_all(database)
    legacy = pilot.get(path).raise_for_status().json()
    plan = collection.split("/")[-2]
    root = BOARD + f"/trials/{plan}/{request['id']}"
    detail = pilot.get(root).raise_for_status().json()
    assert legacy["batch"]["planned"] == detail["progress"]["planned"] == 7
    assert legacy["completed"] == detail["progress"]["completed"] == 4
    assert len(detail["rounds"]) == 7
    assert [round_["state"] for round_ in detail["rounds"]] == [
        "completed", "completed", "completed", "completed", "interrupted", "not_started", "not_started",
    ]
    assert sum(detail["progress"]["normal"].values()) == 3
    assert sum(detail["progress"]["controlled"].values()) == 1
    blank = {"passed": 0, "failed": 0, "pending": 0, "missing": 0, "not_applicable": 0}
    assert detail["progress"]["normal"] == blank | {"pending": 3}
    assert detail["progress"]["controlled"] == blank | {"pending": 1}
    assert [round_["verdict"] for round_ in detail["rounds"][:4]] == [
        {"result": "pending", "source": "read_time", "rules_version": "kei-single-run-v1.3"},
    ] * 4
    assert all(round_["verdict"] is None for round_ in detail["rounds"][4:])
    assert pilot.get(root + "/rounds/7/attempts/1").status_code == 404
    observed = pilot.get(root + "/rounds/2/attempts/1").raise_for_status().json()
    assert sum(len(step["marker_receipts"]) for step in observed["steps"]) == 1
    assert {(fee["scope"], fee["state"], fee["charge"]["currency"]) for fee in observed["fees"]} == {
        ("participant", "actual", "USD"), ("participant", "unknown", "CNY"), ("evaluator", "actual", "CNY"),
    }
    assert next(fee for fee in observed["fees"] if fee["scope"] == "evaluator")["charge"]["amount_micros"] == 0
    state = pilot.get(BOARD).raise_for_status().json()
    assert state["counts"]["all"] == 1
    card = state["pages"][2]["items"][0]
    assert card["progress"] == {
        "planned": 7, "completed": 4, "normal": blank | {"missing": 3}, "controlled": blank | {"missing": 1},
    }
    summary = pilot.get(BOARD, params={"view": "finished"}).raise_for_status().json()["pages"][0]["items"][0]
    assert [item["stop_reason"] for item in (card, summary, detail, legacy)] == ["call_budget"] * 4
    assert summary["duration_ms"] == legacy["duration_ms"]
    assert summary["estimates"] == [
        {"currency": item["currency"], "amount_micros": item["amount_micros"]}
        for item in legacy["fees"] if item["kind"] == "estimated"
    ]
    # A contradictory earlier stop marker must not stand in for an absent final reason.
    with database.begin() as conn:
        selection = trial_batches.c.id == UUID(request["id"])
        saved = conn.scalar(select(trial_batches.c.trials).where(selection))
        saved[0]["stop_reason"] = "cost_budget"
        saved[-1]["stop_reason"] = None
        conn.execute(trial_batches.update().where(selection).values(trials=saved))
    absent = pilot.get(BOARD, params={"view": "all"}).raise_for_status().json()["pages"][0]["items"][0]
    assert absent["stop_reason"] is None
    assert pilot.get(root).raise_for_status().json()["stop_reason"] is None


def test_board_keeps_project_scale_out_of_payload_and_request_count(pilot, database):
    plan = create_plan(pilot)
    parent = UUID(plan.split("/")[-2])
    import_path = plan.removesuffix("/trial-batches") + "/scenarios/income/run-records"
    pilot.post(import_path, json={
        "run_id": "load-template", "source": "imported", "coverage": "partial", "steps": [],
    }).raise_for_status()
    with database.begin() as conn:
        template = conn.execute(select(assessment_runs).where(assessment_runs.c.assessment_id == parent)).mappings().one()
        original = conn.execute(select(assessments).where(assessments.c.id == parent)).mappings().one()
        plans = []
        for _ in range(200):
            identifier = uuid4()
            manifest = {**original["manifest"], "id": str(identifier)}
            plans.append({**original, "id": identifier, "manifest": manifest,
                          "manifest_sha256": snapshot_digest(manifest)})
        conn.execute(assessments.insert(), plans)
        runs_to_add = []
        for index in range(3000):
            assessment = plans[index % len(plans)]
            snapshot = deepcopy(template["snapshot"])
            identifier = f"load-run-{index:04}"
            snapshot["evidence"].update(run_id=identifier, started_at="2026-12-20T00:00:00Z")
            snapshot["binding"].update(
                assessment_id=str(assessment["id"]), plan_sha256=assessment["manifest_sha256"],
            )
            runs_to_add.append({**template, "assessment_id": assessment["id"], "run_id": identifier,
                                "snapshot": snapshot, "sha256": snapshot_digest(snapshot)})
        conn.execute(assessment_runs.insert(), runs_to_add)
    statements = []

    def capture(_conn, _cursor, sql, params, _context, _many):
        statements.append((sql, params))

    engine = pilot.app.state.auth_engine
    event.listen(engine, "before_cursor_execute", capture)
    start = perf_counter()
    try:
        response = pilot.get(BOARD, params={"view": "all", "list_page": 2}).raise_for_status()
    finally:
        duration = perf_counter() - start
        event.remove(engine, "before_cursor_execute", capture)
    result = response.json()
    assert result["counts"]["all"] == result["counts"]["attention"] == 3001
    assert result["pages"][0]["number"] == 2
    assert [item["id"] for item in result["pages"][0]["items"]] == [f"load-run-{n:04}" for n in range(8, 16)]
    assert len(statements) <= 14 and len(response.content) < 8000
    assert any(sql == "SET TRANSACTION READ ONLY" for sql, _ in statements)
    if output := os.getenv("KEI_RUN_BOARD_EVIDENCE"):
        plans = []
        with database.connect() as connection:
            for sql, params in statements:
                if "run_catalog" in sql:
                    explain = connection.exec_driver_sql(
                        "EXPLAIN (ANALYZE, BUFFERS, FORMAT JSON) " + sql, params,
                    ).scalar_one()
                    plans.append({"sql": sql, "plan": explain})
        Path(output).write_text(json.dumps({
            "sql_count": len(statements), "seconds": duration, "size": len(response.content),
            "catalog_rows": result["counts"]["all"], "loaded_plans": 200, "plans": plans,
        }, default=str, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
