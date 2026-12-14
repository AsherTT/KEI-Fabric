"""S4.2 import through FastAPI and isolated PostgreSQL, including the 0010 boundary."""

import json
import os
from concurrent.futures import ThreadPoolExecutor
from threading import Barrier
from uuid import uuid4

import pytest
import test_assessments
from fastapi.testclient import TestClient
from sqlalchemy import inspect, select
from test_assessments import MEMBER, PILOT, PLANS, PROJECT_URL
from test_auth import account
from test_experiment_comparison import (
    PREFIX,
    PROJECT,
    SUBJECT,
    WORKFLOW_ID,
    freeze,
    output_path,
    register_projects,
    seed_portal_workflow,
)
from test_experiments import initial_suite, migrate, plan_body
from test_run_queue import enrollment, submit_body

from kei_hub.api.app import create_app
from kei_hub.api.assessment_runs import MAX_IMPORT_BYTES
from kei_hub.api.projects import PASSWORD
from kei_hub.modules.assessment_runs import assessment_runs
from kei_hub.modules.experiments import snapshot_digest
from kei_hub.modules.projects import enroll, memberships

RECORDS = PROJECT_URL + "/run-records"
database = test_assessments.database
pilot = test_assessments.pilot


def rag_evidence():
    first = {
        "source_id": "sample",
        "source_version_id": "first",
        "chunk_id": "p2-income",
        "chunk_version_id": "c1",
    }
    second = {**first, "chunk_id": "p3-margin"}
    return {
        "run_id": "synthetic-income-001",
        "source": "synthetic",
        "collector": "manual-fixture",
        "coverage": "complete",
        "status": "completed",
        "started_at": "2026-12-04T08:00:00+08:00",
        "ended_at": "2026-12-04T00:00:01Z",
        "final_output_summary": "本期收入为 120 万元（合成样例）。",
        "steps": [
            {"id": "root", "kind": "node", "status": "completed"},
            {
                "id": "recall",
                "parent_id": "root",
                "kind": "retrieval",
                "status": "completed",
                "input_summary": "本期收入",
                "retrieved": [second, first],
            },
            {
                "id": "rank",
                "parent_id": "root",
                "kind": "rerank",
                "status": "completed",
                "reranked": [{**first, "rank": 1}, {**second, "rank": 2}],
            },
            {
                "id": "reply",
                "parent_id": "root",
                "kind": "model",
                "status": "completed",
                "model_name": "fixture-model",
                "context": [first],
                "output_summary": "本期收入为 120 万元。",
            },
        ],
    }


@pytest.fixture
def selected(pilot):
    plan = pilot.post(PLANS, json=plan_body()).json()
    path = PLANS + "/" + plan["manifest"]["id"] + "/scenarios/income/run-records"
    return path, plan


def test_rag_readback_races_and_filtered_list(pilot, selected, database):
    path, plan = selected
    body = rag_evidence()
    canonical = {**body, "started_at": "2026-12-04T00:00:00Z", "missing_step_ids": []}
    barrier = Barrier(6)

    def post(payload):
        with TestClient(pilot.app) as client:
            barrier.wait(timeout=10)
            res = client.post(path, json=payload, auth=(MEMBER, os.environ[PASSWORD]))
            return res.status_code, res.json()

    with ThreadPoolExecutor(max_workers=6) as pool:
        results = list(pool.map(post, [body, canonical] * 3))
        status, frozen = results[0]
        assert status == 201 and results == [(201, frozen)] * 6
        other = {**body, "run_id": "race-2"}
        collision = list(pool.map(post, [other, {**other, "status": "failed"}] * 3))
        assert sorted(code for code, _ in collision) == [201] * 3 + [409] * 3
        assert all(msg["code"] == "IDEMPOTENCY_CONFLICT" for code, msg in collision if code == 409)
    assert frozen["sha256"] == snapshot_digest(frozen["snapshot"])
    binding = frozen["snapshot"]["binding"]
    assert binding == {
        "project_id": PILOT,
        "assessment_id": plan["manifest"]["id"],
        "case_id": "income",
        "plan_sha256": plan["manifest_sha256"],
        "agent_id": "runner",
        "version_id": "v1",
        "environment_id": "local-test",
    }
    evidence = frozen["snapshot"]["evidence"]
    assert evidence["started_at"] == canonical["started_at"]
    for observed, original in zip(evidence["steps"][1:], body["steps"][1:], strict=True):
        for key in original:
            assert observed[key] == original[key]
    assert evidence["final_output_summary"] == body["final_output_summary"]
    app = create_app()
    try:
        with TestClient(app) as reopened:
            reopened.auth = MEMBER, os.environ[PASSWORD]
            response = reopened.get(RECORDS + "/" + body["run_id"])
            assert response.json() == frozen and response.headers["cache-control"] == "no-store"
            page = reopened.get(
                RECORDS, params={"assessment_id": binding["assessment_id"], "case_id": "income"}
            )
            assert len(page.json()) == 2 and page.json()[1]["binding"] == binding
            assert reopened.get(RECORDS, params={"case_id": "profit"}).json() == []
            assert reopened.get(PROJECT_URL + "/runs").json() == []
    finally:
        app.state.auth_engine.dispose()
    second_plan = pilot.post(PLANS, json=plan_body()).json()["manifest"]["id"]
    assert (
        pilot.post(path.replace(binding["assessment_id"], second_plan), json=body).status_code
        == 409
    )
    with database.begin() as conn:
        conn.execute(
            assessment_runs.update().filter_by(run_id=body["run_id"]).values(sha256="0" * 64)
        )
    assert pilot.get(RECORDS + "/" + body["run_id"]).status_code == 503


def test_partial_parallel_retry_missing_and_empty(pilot, selected):
    path, _ = selected
    payload = {
        "run_id": "partial-1",
        "source": "imported",
        "coverage": "partial",
        "missing_step_ids": ["uncaptured"],
        "steps": [
            {
                "id": "tool1",
                "parent_id": "uncaptured",
                "kind": "tool",
                "status": "failed",
                "tool_name": "lookup",
                "input_summary": "合成订单",
                "error_summary": "超时",
            },
            {
                "id": "retry",
                "retry_of": "tool1",
                "parent_id": "uncaptured",
                "kind": "tool",
                "input_summary": "合成订单",
                "output_summary": "已找到",
                "receipt_ref": "order-001",
            },
            {"id": "parallel", "parent_id": "uncaptured", "kind": "tool", "output_summary": ""},
        ],
    }
    saved = pilot.post(path, json=payload)
    assert saved.status_code == 201
    evidence = pilot.get(RECORDS + "/partial-1").json()["snapshot"]["evidence"]
    assert (
        evidence["missing_step_ids"] == ["uncaptured"] and evidence["final_output_summary"] is None
    )
    assert evidence["steps"][0]["output_summary"] is None
    assert (
        evidence["steps"][1]["receipt_ref"] == "order-001"
        and evidence["steps"][2]["output_summary"] == ""
    )
    payload.update(
        run_id="partial-2",
        missing_step_ids=[],
        steps=[
            {"id": "search", "kind": "retrieval", "retrieved": []},
            {"id": "rank", "kind": "rerank"},
            {"id": "answer", "kind": "model", "context": []},
        ],
    )
    evidence = pilot.post(path, json=payload).json()["snapshot"]["evidence"]
    assert [
        evidence["steps"][i][k] for i, k in enumerate(("retrieved", "reranked", "context"))
    ] == [[], None, []]


def test_invalid_imports_are_atomic_and_retryable(pilot, selected, database):
    path, plan = selected
    body = rag_evidence()
    marker = "fixture-private-marker"
    step = {"kind": "tool", "id": "a"}
    for change in (
        {"steps": [step, step]},
        {"steps": [{**step, "parent_id": "a"}]},
        {"steps": [{**step, "retry_of": "b"}, {**step, "id": "b", "parent_id": "a"}]},
        {"steps": [{**step, "parent_id": "absent"}]},
        {"missing_step_ids": ["absent"]},
        {"steps": [{**step, "parent_id": "absent"}], "missing_step_ids": ["absent"]},
        {"steps": [{**step, "password": marker}]},
        {"headers": {"authorization": marker}},
        {"final_output_summary": "Authorization: Bearer " + marker},
        {"steps": [{**step, "output_summary": '{"api_key":"' + marker + '"}'}]},
        {"steps": [{**step, "input_summary": "x\0y"}]},
        {"collector": "sk-" + "a" * 20},
        {"steps": [{**step, "context": []}]},
        {"steps": [step] * 101},
        {"steps": [{"kind": "model", "id": "x", "context": [{"source_id": "x"}] * 101}]},
        {"steps": [{"kind": "rerank", "id": "x", "reranked": [{"rank": 0, "chunk_id": "x"}]}]},
        {"steps": [{"kind": "retrieval", "id": "x", "retrieved": [{"chunk_version_id": "v"}]}]},
        {"run_id": "../invalid"},
        {"final_output_summary": "x" * 2001},
        {"source": "live"},
        {"ended_at": "2025-01-01T00:00:00Z"},
        {"started_at": "0001-01-01T00:00:00+10:00"},
    ):
        result = pilot.post(path, json={**body, **change})
        assert result.status_code == 422 and marker not in result.text, (change, result.text)
    assert pilot.post(path.replace("income", "profit"), json=body).status_code == 404
    assert (
        pilot.post(path.replace(plan["manifest"]["id"], str(uuid4())), json=body).status_code == 404
    )
    assert (
        pilot.post(path, content=b"not json", headers={"content-type": "text/plain"}).status_code
        == 415
    )
    headers = {"content-type": "application/json"}
    assert pilot.post(path, content=b"{", headers=headers).status_code == 422
    data = json.dumps(body).encode()
    exact = data.ljust(MAX_IMPORT_BYTES)
    oversized = iter([exact, b" "])
    assert pilot.post(path, content=oversized, headers=headers).status_code == 413
    with database.connect() as conn:
        assert conn.execute(select(assessment_runs)).first() is None
    assert pilot.post(path, content=exact, headers=headers).status_code == 201


def test_membership_readonly_and_isolation(pilot, selected, database):
    path, _ = selected
    body = rag_evidence()
    saved = pilot.post(path, json=body).json()
    detail = RECORDS + "/" + body["run_id"]
    with TestClient(pilot.app) as reader:
        for method, url, extra in [
            ("GET", RECORDS, {}),
            ("GET", detail, {}),
            ("POST", path, {"json": body}),
        ]:
            assert reader.request(method, url, **extra).status_code == 401
        subject = reader.post("/api/v1/auth/register", json=account()).json()["subject"]
        enroll(database, enrollment("other", subject))
        for url in (RECORDS, detail):
            assert reader.get(url).status_code == 404
        assert reader.post(path, json=body).status_code == 404
        assert reader.get(detail.replace(PILOT, "other")).status_code == 404
        assert reader.post(path.replace(PILOT, "other"), json=body).status_code == 404
        with database.begin() as conn:
            conn.execute(
                memberships.insert().values(project_id=PILOT, subject=subject, role="readonly")
            )
        assert reader.get(detail).json() == saved and len(reader.get(RECORDS).json()) == 1
        denied = reader.post(path, json=body)
        assert denied.status_code == 403 and denied.json()["code"] == "FORBIDDEN_READONLY_ROLE"
        with database.begin() as conn:
            conn.execute(
                memberships.update()
                .filter_by(project_id=PILOT, subject=subject)
                .values(role="member")
            )
        assert (
            reader.post(path, json=body, headers={"sec-fetch-site": "cross-site"}).status_code
            == 403
        )
        assert reader.post(path, json=body).status_code == 201


def test_0010_history_survives_upgrade_downgrade_upgrade(database):
    old = "0010_evaluation_assessments"
    migrate("upgrade", old)
    register_projects(database)
    app = create_app()
    base = f"/api/v1/projects/{PROJECT}"
    try:
        with TestClient(app) as client:
            client.auth = SUBJECT, os.environ[PASSWORD]
            freeze(client, str(uuid4()), "legacy", initial_suite())
            seed_portal_workflow(client)
            plan = {**plan_body(), "suite_version_id": "legacy"}
            client.post(base + "/assessments", json=plan).raise_for_status()
            run = client.post(base + "/runs", json=submit_body("合成旧记录"))
            run.raise_for_status()
            urls = [
                base + "/assessments",
                base + "/assessments/" + plan["id"],
                PREFIX,
                f"{PREFIX}/{WORKFLOW_ID}",
                output_path(WORKFLOW_ID, "v2", "income") + "/evidence",
                base + "/runs",
                base + "/runs/" + run.json()["id"] + "/record",
            ]

            def history():
                result = [client.get(url) for url in urls]
                for response in result:
                    response.raise_for_status()
                return [response.json() for response in result]

            before = history()
            for direction, revision in (
                ("upgrade", "head"),
                ("downgrade", old),
                ("upgrade", "head"),
            ):
                migrate(direction, revision)
                assert history() == before
                assert inspect(database).has_table(assessment_runs.name) == (direction == "upgrade")
                if direction == "upgrade":
                    path = base + "/assessments/" + plan["id"] + "/scenarios/income/run-records"
                    assert client.get(base + "/run-records").json() == []
                    client.post(path, json=rag_evidence()).raise_for_status()
            migrate("check")
    finally:
        app.state.auth_engine.dispose()
