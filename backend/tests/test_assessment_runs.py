"""S4.2 import through FastAPI and isolated PostgreSQL, including the 0010 boundary."""

import json
import os
from concurrent.futures import ThreadPoolExecutor
from contextlib import ExitStack
from copy import deepcopy
from threading import Barrier
from uuid import uuid4

import pytest
import test_assessments
from fastapi.testclient import TestClient
from sqlalchemy import event, inspect, select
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
from test_financial_execution_repair import finance_plan, submit
from test_run_queue import enrollment, submit_body

from kei_hub.api.app import create_app
from kei_hub.api.assessment_runs import MAX_IMPORT_BYTES
from kei_hub.api.projects import OPERATOR, PASSWORD
from kei_hub.modules.assessment_runs import assessment_runs
from kei_hub.modules.assessments import assessments
from kei_hub.modules.experiments import snapshot_digest
from kei_hub.modules.holdout_access import calibrations, holdout_evidence
from kei_hub.modules.projects import enroll, memberships
from kei_hub.modules.run_worker import execute_once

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


def test_run_list_projects_received_evidence_without_returning_original_text(pilot, selected):
    path, plan = selected
    marker = "fixture-b06-unshared-text"
    base = {"source": "imported", "coverage": "complete", "status": "completed", "steps": []}
    answer = {"source_ref": "fixture", "schema_version": "1", "answer": {
        "text": marker, "citation": {"source_id": "sample", "version_id": "first", "page": 3},
    }}
    capture = {"framework": "langgraph", "version": "1", "capture_method": "fixture",
               "source_ref": "fixture", "attempts": [{"id": "a", "status": "completed", "coverage": "complete"}]}
    complete = rag_evidence()
    complete["steps"].append({"id": "tool", "kind": "tool", "output_summary": marker})
    complete["steps"] = [{**step, "trace": {"attempt_id": "a"}} for step in complete["steps"]]
    complete["annotations"] = answer
    partial = {
        **base, "coverage": "partial", "missing_step_ids": ["missing"], "framework_capture": capture,
        "steps": [{"id": "observed", "kind": "node", "parent_id": "missing", "trace": {"attempt_id": "a"}}],
    }
    examples = {
        "answer-only": ({**base, "annotations": answer}, ("import_declaration", 0, True, None)),
        "asserted-complete": ({**base, "final_output_summary": marker}, ("import_declaration", 0, False, None)),
        "blank-answer": ({**base, "annotations": {**answer, "answer": {"text": " \t\u3000"}}}, ("import_declaration", 0, False, None)),
        "capture-absent": ({**base, "source": "synthetic", "collector": "local-finance-v1",
                            "steps": [{"id": "m", "kind": "model", "output_text": marker}]}, ("unverified_record", 1, False, None)),
        "capture-matches": ({**complete, "framework_capture": {**capture, "build_sha256": "2" * 64}}, ("import_declaration", 5, True, True)),
        "capture-mismatches": ({**complete, "framework_capture": {**capture, "build_sha256": "3" * 64}}, ("import_declaration", 5, True, False)),
        "partial": (partial, ("import_declaration", 1, False, None)),
        "step-limit": ({**base, "steps": [{"id": f"step-{i}", "kind": "node"} for i in range(100)]}, ("import_declaration", 100, False, None)),
    }
    query_counts = []

    def list_rows():
        response = pilot.get(RECORDS, params={"assessment_id": plan["manifest"]["id"], "case_id": "income"})
        assert response.status_code == 200 and response.headers["cache-control"] == "no-store"
        assert marker not in response.text
        query_counts.append(len(statements))
        statements.clear()
        return response.json()

    statements = []

    def observe(_connection, _cursor, statement, _parameters, _context, _executemany):
        statements.append(statement)

    engine = pilot.app.state.auth_engine
    event.listen(engine, "before_cursor_execute", observe)
    try:
        assert list_rows() == []
        snapshots = {}
        for run_id, (body, _) in examples.items():
            request = {**body, "run_id": run_id}
            response = pilot.post(path, json=request)
            assert response.status_code == 201, response.text
            snapshots[run_id] = response.json()
            assert pilot.post(path, json=request).json() == snapshots[run_id]
        statements.clear()
        rows = list_rows()
        print(f"list SELECT/transaction statements with 0 and {len(rows)} rows: {query_counts}")
        assert query_counts[0] == query_counts[1]
    finally:
        event.remove(engine, "before_cursor_execute", observe)
    assert [row["run_id"] for row in rows] == sorted(examples)
    assert pilot.get(RECORDS, params={"case_id": "profit"}).json() == []
    for row in rows:
        run_id = row["run_id"]
        frozen = snapshots[run_id]
        evidence = frozen["snapshot"]["evidence"]
        expected = examples[run_id][1]
        assert row == {
            "started_at": evidence["started_at"], "ended_at": evidence["ended_at"],
            "binding": frozen["snapshot"]["binding"], "run_id": run_id, "source": evidence["source"],
            "coverage": evidence["coverage"], "status": evidence["status"], "sha256": frozen["sha256"],
            **dict(zip(("origin", "step_count", "has_recorded_answer", "build_match"), expected, strict=True)),
        }
        assert pilot.get(f"{RECORDS}/{run_id}").json() == frozen


def test_run_list_uses_project_plan_and_holdout_visibility(pilot, selected, database, monkeypatch):
    path, plan = selected
    assessment_id = plan["manifest"]["id"]
    other = "b06-list-other"
    other_project = enrollment(other, MEMBER)
    other_project.version.build_sha256 = "3" * 64
    enroll(database, other_project)
    other_url = PROJECT_URL.replace(f"/{PILOT}", f"/{other}")
    pilot.put(f"{other_url}/suites/finance/versions/v1", json=initial_suite()).raise_for_status()
    pilot.post(f"{other_url}/assessments", json={**plan_body(), "id": assessment_id}).raise_for_status()
    body = {
        "run_id": "same-name", "source": "imported", "coverage": "partial", "steps": [],
        "framework_capture": {"framework": "langgraph", "version": "1", "capture_method": "fixture",
                              "source_ref": "fixture", "build_sha256": "2" * 64,
                              "attempts": [{"id": "a", "status": "unknown", "coverage": "partial"}]},
    }
    first = pilot.post(path, json=body).raise_for_status().json()
    other_record = pilot.post(path.replace(PROJECT_URL, other_url), json=body).raise_for_status().json()
    assert first["sha256"] != other_record["sha256"]
    initial = pilot.get(RECORDS).raise_for_status().json()
    distinct = pilot.get(f"{other_url}/run-records").raise_for_status().json()
    assert [row["sha256"] for row in initial] == [first["sha256"]]
    assert [row["sha256"] for row in distinct] == [other_record["sha256"]]

    curator = "b06-list-curator"
    enrollment_row = {"project_id": PILOT, "subject": curator, "role": "readonly"}
    holdout_id = uuid4()
    with database.begin() as conn:
        conn.execute(memberships.insert().values(enrollment_row))
        conn.execute(calibrations.insert().values(project_id=PILOT, id=holdout_id, header={
            "created_by": MEMBER, "setup": {"holdout_curator": curator},
        }))
        conn.execute(holdout_evidence.insert().values(
            project_id=PILOT, run_id="same-name", calibration_id=holdout_id,
            private_assessment_id=assessment_id, intake_sha256="4" * 64, legacy=False,
        ))
    assert pilot.get(RECORDS, params={"assessment_id": assessment_id}).json() == []
    assert pilot.get(f"{other_url}/run-records").json() == distinct
    assert pilot.get(f"{RECORDS}/same-name").status_code == 404
    with TestClient(pilot.app) as unsigned:
        assert unsigned.get(RECORDS).status_code == 401
    monkeypatch.setenv(OPERATOR, curator)
    app = create_app()
    try:
        with TestClient(app) as reader:
            reader.auth = curator, os.environ[PASSWORD]
            assert reader.get(RECORDS).json() == initial
            assert reader.post(path, json=body).status_code == 403
            assert reader.get(f"{other_url}/run-records").status_code == 404
            with database.begin() as conn:
                conn.execute(memberships.delete().filter_by(project_id=PILOT, subject=curator))
            assert reader.get(RECORDS).status_code == 404
    finally:
        app.state.project_registry = None
        app.state.auth_engine.dispose()

    with database.begin() as conn:
        conn.execute(calibrations.update().filter_by(project_id=PILOT, id=holdout_id).values(frozen={}))
    assert pilot.get(RECORDS).json() == initial
    with database.begin() as conn:
        old_manifest = deepcopy(plan["manifest"])
        del old_manifest["version"]["build_sha256"]
        conn.execute(assessments.update().filter_by(project_id=PILOT, id=assessment_id).values(
            manifest=old_manifest, manifest_sha256=snapshot_digest(old_manifest),
        ))
    readback = pilot.get(RECORDS).raise_for_status().json()
    assert pilot.get(f"{RECORDS}/same-name").json() == first
    assert [(row["sha256"], row["build_match"]) for row in readback] == [(first["sha256"], None)]
    assert [row["build_match"] for row in (*initial, *distinct)] == [True, False]


def test_run_readers_enforce_both_plan_and_record_holdout(pilot, selected, database, monkeypatch):
    private_path, private = selected
    private_id = private["manifest"]["id"]
    public = pilot.post(PLANS, json=plan_body()).raise_for_status().json()
    public_id = public["manifest"]["id"]
    public_path = f"{PLANS}/{public_id}/scenarios/income/run-records"
    fixture = {"source": "imported", "coverage": "partial", "steps": []}
    snapshots = {}
    for path, run_id in (
        (private_path, "test-private-primary"), (private_path, "test-private-secondary"),
        (public_path, "test-public-ordinary"), (public_path, "test-public-held"),
    ):
        snapshots[run_id] = pilot.post(path, json=fixture | {"run_id": run_id}).raise_for_status().json()
    alternate = "test-authorization-peer"
    enroll(database, enrollment(alternate, MEMBER))
    alternate_project = f"/api/v1/projects/{alternate}"
    pilot.put(f"{alternate_project}/suites/finance/versions/v1", json=initial_suite()).raise_for_status()
    pilot.post(f"{alternate_project}/assessments", json={**plan_body(), "id": private_id}).raise_for_status()
    alternate_record = pilot.post(
        f"{alternate_project}/assessments/{private_id}/scenarios/income/run-records",
        json=fixture | {"run_id": "test-private-secondary"},
    ).raise_for_status().json()
    ordinary, curator = "test-ordinary-reader", "test-curator-reader"
    calibration_id = uuid4()
    with database.begin() as conn:
        conn.execute(memberships.insert(), [
            {"project_id": PILOT, "subject": subject, "role": "readonly"}
            for subject in (ordinary, curator)
        ])
        conn.execute(calibrations.insert().values(
            project_id=PILOT, id=calibration_id,
            header={"created_by": MEMBER, "setup": {"holdout_curator": curator}},
        ))
        conn.execute(holdout_evidence.insert().values(
            project_id=PILOT, run_id="test-private-primary", calibration_id=calibration_id,
            private_assessment_id=private_id, intake_sha256="4" * 64, legacy=False,
        ))
        conn.execute(holdout_evidence.insert().values(
            project_id=PILOT, run_id="test-public-held", calibration_id=calibration_id, legacy=True,
        ))

    def check_matrix(http, *, full_access):
        outcomes = {}
        for key, filters in (
            ("all", {}), ("private", {"assessment_id": private_id}),
            ("public", {"assessment_id": public_id}), ("case", {"case_id": "income"}),
        ):
            call = http.get(RECORDS, params=filters).raise_for_status()
            assert call.headers["cache-control"] == "no-store"
            outcomes[key] = [row["run_id"] for row in call.json()]
        for run_id, snapshot in snapshots.items():
            call = http.get(f"{RECORDS}/{run_id}")
            assert call.headers["cache-control"] == "no-store"
            outcomes[run_id] = call.status_code
            if full_access or run_id == "test-public-ordinary":
                assert call.json() == snapshot
        public_ids = ["test-public-ordinary"]
        private_ids = []
        if full_access:
            public_ids = ["test-public-held", *public_ids]
            private_ids = ["test-private-primary", "test-private-secondary"]
        assert outcomes == {
            "all": private_ids + public_ids,
            "private": private_ids, "public": public_ids, "case": private_ids + public_ids,
            **{identifier: 200 if identifier in private_ids + public_ids else 404 for identifier in snapshots},
        }

    with ExitStack() as stack:
        readers = {}
        for subject in (ordinary, curator):
            monkeypatch.setenv(OPERATOR, subject)
            app = create_app()
            reader = stack.enter_context(TestClient(app))
            stack.callback(app.state.auth_engine.dispose)
            reader.auth = subject, os.environ[PASSWORD]
            readers[subject] = reader
        check_matrix(pilot, full_access=False)
        check_matrix(readers[ordinary], full_access=False)
        check_matrix(readers[curator], full_access=True)
        assert pilot.get(f"{alternate_project}/run-records/test-private-secondary").json() == alternate_record
        assert readers[curator].get(f"{alternate_project}/run-records").status_code == 404
        with database.begin() as conn:
            conn.execute(calibrations.update().filter_by(project_id=PILOT, id=calibration_id).values(frozen={}))
            conn.execute(memberships.delete().filter_by(project_id=PILOT, subject=curator))
        check_matrix(pilot, full_access=True)
        check_matrix(readers[ordinary], full_access=False)
        assert readers[curator].get(RECORDS).status_code == 404


def test_run_list_distinguishes_local_platform_execution_and_rejudge(pilot, database):
    batch_path, scenario = finance_plan(pilot)
    for faults, expected_answer, expected_steps in (((), True, 4), (("tool_rejected",), False, 3)):
        batch_url, _ = submit(pilot, batch_path, *faults)
        assert execute_once(database) is not None
        run = pilot.get(batch_url + "/trials/1").raise_for_status().json()["run_id"]
        original = pilot.get(f"{RECORDS}/{run}").raise_for_status().json()
        with_before = pilot.get(RECORDS).raise_for_status().json()
        rejudge = {"kind": "rejudge", "request_id": str(uuid4()), "run_id": run}
        judged = pilot.post(scenario + "/reports/v2", json=rejudge).raise_for_status().json()["snapshot"]
        assert judged["execution_performed"] is False and judged["score"]["run_sha256"] == original["sha256"]
        assert pilot.get(RECORDS).json() == with_before
        evidence = judged["evidence_links"]["checks"]["amount"]
        trace = pilot.get(evidence).raise_for_status().json()["evidence"]["trace"]
        assert trace["origin"] == "product_execution"
        summary = next(row for row in with_before if row["run_id"] == run)
        assert (summary["source"], summary["origin"], summary["has_recorded_answer"], summary["step_count"],
                summary["build_match"]) == ("synthetic", "product_execution", expected_answer, expected_steps, None)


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


def test_import_confirmation_requires_current_cookie_account_and_revision(pilot, selected, database):
    path, _ = selected
    body = rag_evidence()
    revision_cookie = "kei_auth_revision"
    user_header = "X-KEI-Expected-User"
    revision_header = "X-KEI-Expected-Auth-Revision"

    with TestClient(pilot.app) as first, TestClient(pilot.app) as second:
        first_login, second_login = account(), account()
        first_user = first.post("/api/v1/auth/register", json=first_login).raise_for_status().json()
        second_user = second.post("/api/v1/auth/register", json=second_login).raise_for_status().json()
        for user in (first_user, second_user):
            enroll(database, enrollment(PILOT, user["subject"]))
        expected = {user_header: first_user["id"], revision_header: first.cookies[revision_cookie]}
        second_expected = {user_header: first_user["id"], revision_header: second.cookies[revision_cookie]}
        changed_cookie = first.post("/api/v1/auth/login", json={
            "email": first_login["email"], "password": first_login["password"],
        })
        assert changed_cookie.status_code == 200

        def rejected(client, headers, record=body):
            result = client.post(path, json=record, headers=headers)
            assert result.status_code == 409
            assert result.json()["code"] == "IMPORT_CONFIRMATION_EXPIRED"
            assert result.headers["cache-control"] == "no-store"

        rejected(second, second_expected)
        rejected(first, expected)
        current = {**expected, revision_header: first.cookies[revision_cookie]}
        rejected(first, {**current, user_header: ""})
        rejected(first, {user_header: first_user["id"]})
        rejected(first, {revision_header: current[revision_header]})
        rejected(first, [*current.items(), (user_header, first_user["id"])])
        rejected(pilot, current)
        rejected(first, {**current, revision_header: "unset"})
        assert pilot.get(RECORDS).json() == []
        assert first.post(path, json=body, headers={**current, "sec-fetch-site": "cross-site"}).status_code == 403

        initial = first.post(path, json=body, headers=current)
        assert initial.status_code == 201
        assert first.post(path, json=body, headers=current).json() == initial.json()
        rejected(second, second_expected)
        assert second.post(path, json=body).json() == initial.json()
        assert len(pilot.get(RECORDS).json()) == 1

        first.cookies.delete(revision_cookie)
        legacy = {**current, revision_header: "unset"}
        assert first.post(path, json=body, headers=legacy).json() == initial.json()
        rejected(first, current)
        with database.begin() as conn:
            conn.execute(memberships.update().filter_by(project_id=PILOT, subject=first_user["subject"])
                         .values(role="readonly"))
        denied = first.post(path, json={**body, "run_id": "after-role-change"}, headers=legacy)
        assert denied.status_code == 403 and denied.json()["code"] == "FORBIDDEN_READONLY_ROLE"
        assert len(pilot.get(RECORDS).json()) == 1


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
