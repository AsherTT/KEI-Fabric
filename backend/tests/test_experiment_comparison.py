"""Verify judgments, immutable attempts and diagnoses in PostgreSQL."""

import hashlib
import json
import os
import secrets
import subprocess
import sys
from concurrent.futures import ThreadPoolExecutor
from datetime import UTC, datetime
from time import perf_counter_ns
from uuid import UUID, uuid4

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import delete, inspect, select, update
from sqlalchemy.engine import make_url
from test_experiments import excerpt, initial_suite, migrate
from test_run_queue import enrollment, submit_body

from kei_hub.api.app import create_app
from kei_hub.api.projects import DB_URL, OPERATOR, PASSWORD, database_engine
from kei_hub.modules.attempt_evidence import (
    AttemptEvidence,
    AttemptReference,
    attempt_evidence,
    record_evidence,
)
from kei_hub.modules.experiment_comparison import OutputAttempt, output_attempts, save_attempt
from kei_hub.modules.experiments import (
    ExperimentRequest,
    SuiteDefinition,
    experiments,
    freeze_experiment,
    publish_suite,
)
from kei_hub.modules.projects import enroll, memberships
from kei_hub.modules.run_worker import execute_once
from kei_hub.modules.verifier import diagnoses

TEST_DB_URL = "KEI_HUB_S2B_TEST_DATABASE_URL"
PROJECT = "s2-comparison"
PRIVATE_PROJECT = "s2-comparison-private"
SUBJECT = "s2-comparison-operator"
LEGACY_ID = "00000000-0000-4000-8000-000000000001"
# Computed by the approved S2.1 candidate's original manifest serializer.
LEGACY_SHA256 = "ceb7a6fa02ed8311921a6dd9bafa2adee285e693d0b8a0d4005b9bb6e4967323"
PAIR_ID = "00000000-0000-4000-8000-000000000002"
RETRY_ID = "00000000-0000-4000-8000-000000000003"
WORKFLOW_ID = "00000000-0000-4000-8000-000000000004"
PREFIX = f"/api/v1/projects/{PROJECT}/experiments"
RUNS_PATH = f"/api/v1/projects/{PROJECT}/runs"
SOURCE = {"source_id": "finance-summary", "version_id": "2026-q3", "page": 2}
PAIR_ANSWERS = {
    "income": ("1,200,000 元", "210 万元"),
    "expense": ("3 万元", "0.003 亿元"),
    "citation": ("财务摘要第 2 页", "财务摘要第 2 页"),
    "profit": ("资料不足", "　资料不足　"),
}


def answer(text: str, citation: dict | None = None) -> dict:
    return {"kind": "answer", "text": text, "citation": citation}


def missing(reason: str) -> dict:
    return {"kind": "missing", "reason": reason}


def suite_definition(title: str) -> dict:
    expense_source = {**SOURCE, "page": 3}
    return {
        "title": title,
        "rule": {
            "id": "finance",
            "version_id": "comparison",
            "criteria": [
                {"id": "amount", "condition": "换算为元后与冻结金额一致", "method": "amount"},
                {
                    "id": "citation",
                    "condition": "引用冻结来源的版本和页码",
                    "method": "citation_page",
                },
                {"id": "refusal", "condition": "资料没有利润口径时拒答", "method": "refusal"},
            ],
        },
        "sources": [
            {**SOURCE, "title": "隔离财务摘要", **excerpt("本期收入为 120 万元。")},
            {**expense_source, "title": "隔离财务摘要", **excerpt("本期支出为 30 万元。")},
        ],
        "cases": [
            {
                "id": "income",
                "input_text": "本期收入是多少？",
                "expected": "120 万元",
                "critical": True,
                "criterion_id": "amount",
                "source": SOURCE,
            },
            {
                "id": "expense",
                "input_text": "本期支出是多少？",
                "expected": "30 万元",
                "critical": False,
                "criterion_id": "amount",
                "source": expense_source,
            },
            {
                "id": "citation",
                "input_text": "收入依据位于哪一页？",
                "expected": "第 2 页",
                "critical": False,
                "criterion_id": "citation",
                "source": SOURCE,
            },
            {
                "id": "profit",
                "input_text": "本期利润是多少？",
                "expected": "资料不足",
                "critical": True,
                "criterion_id": "refusal",
            },
        ],
    }


def request_for(experiment_id: str, suite_version: str) -> dict:
    return {
        "id": experiment_id,
        "suite_id": "finance",
        "suite_version_id": suite_version,
        "agent_id": "runner",
        "baseline_version_id": "v1",
        "candidate_version_id": "v2",
        "as_of": "2026-11-28T09:00:00+08:00",
    }


def output_path(experiment_id, version, case, attempt=1):
    return f"{PREFIX}/{experiment_id}/outputs/{version}/{case}/{attempt}"


def save(client, experiment_id, version, case, body, sequence=1):
    response = client.put(output_path(experiment_id, version, case, sequence), json=body)
    assert response.status_code == 200 and response.headers["cache-control"] == "no-store", (
        response.text
    )
    assert response.json() == {"attempt": sequence, "output": body}


def read(client, experiment_id):
    response = client.get(f"{PREFIX}/{experiment_id}/comparison")
    assert response.status_code == 200 and response.headers["cache-control"] == "no-store", (
        response.text
    )
    data = response.json()
    return data, {row["case_id"]: row for row in data["cases"]}


def register_projects(engine):
    for project, subject in ((PROJECT, SUBJECT), (PRIVATE_PROJECT, "another-operator")):
        enroll(engine, enrollment(project, subject))
        v2 = enrollment(project, subject, "v2")
        v2.version.build_sha256 = "3" * 64
        enroll(engine, v2)
    enroll(engine, enrollment(PROJECT, SUBJECT, "v3"))


def freeze(client, experiment_id, version, suite):
    response = client.put(
        f"{PREFIX.removesuffix('/experiments')}/suites/finance/versions/{version}", json=suite
    )
    assert response.status_code == 200, response.text
    response = client.post(PREFIX, json=request_for(experiment_id, version))
    assert response.status_code == 201, response.text
    return response.json()


def seed_comparisons(client):
    freeze(client, PAIR_ID, "paired", suite_definition("财报问答 · 双版本比较"))
    freeze(client, RETRY_ID, "retry", suite_definition("财报问答 · 超时恢复"))
    for case_id, (base, candidate) in PAIR_ANSWERS.items():
        citation = SOURCE if case_id == "citation" else None
        save(client, PAIR_ID, "v1", case_id, answer(base, citation))
        save(client, PAIR_ID, "v2", case_id, answer(candidate, citation))
        save(client, RETRY_ID, "v1", case_id, answer(base, citation))
    save(client, RETRY_ID, "v2", "income", missing("timeout"), 2)
    save(client, RETRY_ID, "v2", "expense", missing("run_failed"))
    save(client, RETRY_ID, "v2", "citation", missing("evaluation_failed"))


def seed_portal_workflow(client):
    freeze(client, WORKFLOW_ID, "portal-workflow", suite_definition("财报问答 · 退化问题复测"))
    for case_id, (base, candidate) in PAIR_ANSWERS.items():
        citation = SOURCE if case_id == "citation" else None
        save(client, WORKFLOW_ID, "v1", case_id, answer(base, citation))
        original = missing("timeout") if case_id == "profit" else answer(candidate, citation)
        save(client, WORKFLOW_ID, "v2", case_id, original)
    response = client.put(
        output_path(WORKFLOW_ID, "v2", "income") + "/evidence", json=execution_trace()
    )
    assert response.status_code == 200, response.text


def counts(passed, failed, unjudged):
    return {
        "planned": passed + failed + unjudged,
        "judged": passed + failed,
        "passed": passed,
        "failed": failed,
        "unjudged": unjudged,
    }


def test_comparison_in_postgresql(monkeypatch):
    dsn = os.environ.get(TEST_DB_URL)
    if not dsn:
        pytest.skip("需要新的 S2.2 隔离 PostgreSQL")
    url = make_url(dsn)
    assert url.host == "127.0.0.1" and url.database == "kei_fabric_s2b_test"
    assert url.port and url.port not in {5432, 55432, 55433}
    password = secrets.token_hex(24)
    monkeypatch.setenv(DB_URL, dsn)
    monkeypatch.setenv(OPERATOR, SUBJECT)
    monkeypatch.setenv(PASSWORD, password)
    app = create_app()
    engine = database_engine(dsn)
    try:
        assert inspect(engine).get_table_names() == []
        migrate("upgrade", "0003_evaluation_experiments")
        register_projects(engine)
        with TestClient(app) as client:
            client.auth = (SUBJECT, password)
            original = freeze(client, LEGACY_ID, "legacy", initial_suite())
            assert original["manifest"]["suite"]["rule"] == initial_suite()["rule"]
            assert original["manifest_sha256"] == LEGACY_SHA256
            assert "evaluation_output_attempts" not in inspect(engine).get_table_names()
            migrate("upgrade", "0004_evaluation_outputs")
            _check_legacy(client, original)
            seed_comparisons(client)
            before_upgrade, _ = read(client, PAIR_ID)
            assert "evaluation_attempt_evidence" not in inspect(engine).get_table_names()
            migrate("upgrade", "0005_attempt_evidence")
            pending_evidence_path = output_path(PAIR_ID, "v2", "income") + "/evidence"
            evidence = client.put(pending_evidence_path, json=execution_trace())
            assert evidence.status_code == 200
            run_id, original_run = _seed_legacy_run(client, engine)
            assert "evaluation_diagnoses" not in inspect(engine).get_table_names()
            migrate("upgrade", "0006_evaluation_diagnoses")
            assert client.get(pending_evidence_path).json() == evidence.json()
            with engine.connect() as connection:
                assert (
                    connection.exec_driver_sql(
                        "SELECT version_num FROM alembic_version"
                    ).scalar_one()
                    == "0006_evaluation_diagnoses"
                )
            assert read(client, PAIR_ID)[0] == before_upgrade
            assert client.get(f"{PREFIX}/{LEGACY_ID}").json() == original
            assert _read_run(client, run_id) == original_run
            _check_pair_scores(client)
            _check_missing_and_retry(client, engine)
            _check_attempt_evidence(client, engine)
            assert "evaluation_issues" not in inspect(engine).get_table_names()
            migrate("upgrade", "0007_issue_retests")
            with engine.connect() as connection:
                assert (
                    connection.exec_driver_sql(
                        "SELECT version_num FROM alembic_version"
                    ).scalar_one()
                    == "0007_issue_retests"
                )
            legacy_id = _seed_0007_diagnosis(client, engine, evidence.json())
            migrate("upgrade", "head")
            migrate("check")
            diagnosis_url = PREFIX.removesuffix("/experiments") + f"/diagnoses/{legacy_id}"
            legacy = client.get(diagnosis_url).json()
            assert legacy["id"] == str(legacy_id) and legacy["submitted_by"] is None
            workflow_url = f"{PREFIX}/{PAIR_ID}/cases/income/workflow"
            assert client.get(workflow_url).json()["diagnosis"] == legacy
            with engine.connect() as conn:
                assert (
                    conn.execute(
                        select(diagnoses.c.submitted_by).where(diagnoses.c.id == legacy_id)
                    ).scalar_one()
                    is None
                )
            assert execute_once(engine) == legacy_id
            diagnosis = client.get(diagnosis_url).json()
            assert diagnosis["state"] == "completed" and diagnosis["submitted_by"] is None
            assert _read_run(client, run_id) == original_run
            _check_diagnoses(client, engine, evidence.json())
            retest_experiment = _check_issue_retest(client, engine, diagnosis)
            _check_scope_and_integrity(client, engine, retest_experiment)
            _check_portal_workflow(client, engine)
    finally:
        app.state.project_registry.engine.dispose()
        engine.dispose()


def _read_run(client, run_id):
    path = f"{RUNS_PATH}/{run_id}"
    responses = (client.get(RUNS_PATH), client.get(path), client.get(f"{path}/record"))
    for response in responses:
        assert response.status_code == 200, response.text
    return tuple(response.json() for response in responses)


def _seed_0007_diagnosis(client, engine, evidence):
    # Write a genuine pre-account row while the author column does not exist.
    comparison, cases = read(client, PAIR_ID)
    suite = comparison["manifest"]["suite"]
    case = next(item for item in suite["cases"] if item["id"] == "income")
    criterion = next(
        item for item in suite["rule"]["criteria"] if item["id"] == case["criterion_id"]
    )
    legacy_id = uuid4()
    with engine.begin() as conn:
        conn.execute(
            diagnoses.insert().values(
                project_id=PROJECT,
                id=legacy_id,
                experiment_id=UUID(PAIR_ID),
                version_id="v2",
                case_id="income",
                attempt=1,
                max_rechecks=0,
                snapshot={
                    "manifest_sha256": comparison["manifest_sha256"],
                    "comparison": cases["income"],
                    "case": case,
                    "criterion": criterion,
                    "evidence": evidence,
                },
            )
        )
    return legacy_id


def _seed_legacy_run(client, engine):
    input_text = "迁移前保存的普通运行"
    response = client.post(RUNS_PATH, json=submit_body(input_text))
    assert response.status_code == 202, response.text
    run_id = response.json()["id"]
    assert execute_once(engine) == UUID(run_id)

    snapshot = _read_run(client, run_id)
    summaries, detail, record = snapshot
    summary, = summaries
    assert summary["id"] == detail["id"] == record["id"] == run_id
    assert summary["status"] == detail["status"] == record["status"] == "succeeded"
    assert detail["attempt_count"] == record["attempt_count"] == 1
    assert detail["result"] == record["result"] == {
        "character_count": len(input_text),
        "input_sha256": hashlib.sha256(input_text.encode("utf-8")).hexdigest(),
    }
    assert record["input_text"] == input_text
    assert record["source_commit"] == "1" * 40 and record["build_sha256"] == "2" * 64
    attempt, = record["attempts"]
    assert attempt["number"] == 1 and attempt["status"] == "succeeded"
    assert datetime.fromisoformat(attempt["started_at"]) <= datetime.fromisoformat(
        attempt["finished_at"]
    )
    return run_id, snapshot


def _check_legacy(client, original):
    manifest = original["manifest"]
    contents = json.dumps(manifest, sort_keys=True, separators=(",", ":"), ensure_ascii=False)
    assert hashlib.sha256(contents.encode()).hexdigest() == original["manifest_sha256"]
    assert client.get(f"{PREFIX}/{LEGACY_ID}").json() == original
    assert freeze(client, LEGACY_ID, "legacy", initial_suite()) == original
    save(client, LEGACY_ID, "v1", "income", answer("1,200,000 元"))
    data, rows = read(client, LEGACY_ID)
    assert data["manifest"] == manifest and data["manifest_sha256"] == original["manifest_sha256"]
    assert data["baseline_counts"] == counts(0, 0, 2)
    assert rows["income"]["baseline"]["reason"] == "no_rule"
    assert rows["income"]["candidate"]["reason"] == "not_run"


def _check_pair_scores(client):
    data, rows = read(client, PAIR_ID)
    assert data["baseline_counts"] == data["candidate_counts"] == counts(3, 1, 0)
    assert (data["regressions"], data["critical_regressions"], data["fixes"]) == (1, 1, 1)
    assert rows["income"]["change"] == "regressed" and rows["expense"]["change"] == "fixed"
    assert (
        rows["citation"]["baseline"]["status"] == rows["profit"]["candidate"]["status"] == "passed"
    )
    for sequence, incorrect in enumerate(
        (
            {**SOURCE, "page": 3},
            {**SOURCE, "version_id": "other"},
            {**SOURCE, "source_id": "other"},
            None,
        ),
        2,
    ):
        save(client, PAIR_ID, "v2", "citation", answer("财务摘要第 2 页", incorrect), sequence)
        assert read(client, PAIR_ID)[1]["citation"]["candidate"]["status"] == "failed"
    save(client, PAIR_ID, "v2", "profit", answer("利润为 120 万元"), 2)
    assert read(client, PAIR_ID)[1]["profit"]["candidate"]["status"] == "failed"
    save(client, PAIR_ID, "v2", "expense", answer("0.003 亿元或 3 万元"), 2)
    assert read(client, PAIR_ID)[1]["expense"]["candidate"]["status"] == "failed"


def _check_missing_and_retry(client, engine):
    data, rows = read(client, RETRY_ID)
    assert data["candidate_counts"] == counts(0, 0, 4)
    assert {case: row["candidate"]["reason"] for case, row in rows.items()} == {
        "income": "timeout",
        "expense": "run_failed",
        "citation": "evaluation_failed",
        "profit": "not_run",
    }
    assert data["regressions"] == data["fixes"] == 0
    path = output_path(RETRY_ID, "v2", "income", 3)
    result = answer("１２０ 万元")
    with ThreadPoolExecutor(max_workers=2) as pool:
        requests = [pool.submit(client.put, path, json=result) for _ in range(2)]
        assert [request.result(timeout=10).status_code for request in requests] == [200, 200]
    conflict = client.put(path, json=answer("999 元"))
    assert conflict.status_code == 409 and conflict.headers["cache-control"] == "no-store"
    save(client, RETRY_ID, "v2", "income", answer("999 元"), 1)
    save(client, RETRY_ID, "v2", "income", missing("timeout"), 2)
    data, rows = read(client, RETRY_ID)
    assert data["candidate_counts"] == counts(1, 0, 3)
    assert rows["income"]["candidate"]["attempt"] == {"attempt": 3, "output": result}
    assert rows["income"]["change"] == "unchanged"
    attempts = output_attempts.c
    with engine.connect() as connection:
        assert connection.scalars(
            select(attempts.attempt)
            .where(
                attempts.project_id == PROJECT,
                attempts.experiment_id == UUID(RETRY_ID),
                attempts.version_id == "v2",
                attempts.case_id == "income",
            )
            .order_by(attempts.attempt)
        ).all() == [1, 2, 3]


def execution_trace() -> dict:
    began = datetime.now(UTC)
    start = perf_counter_ns()
    with pytest.raises(ValueError):
        int("fixture-amount-unavailable")
    return {
        "collector": "kei-local-fixture",
        "trace_id": "amount-parse-failure",
        "steps": [
            {
                "id": "parse-1",
                "name": "parse-local-amount",
                "kind": "tool",
                "started_at": began.isoformat().replace("+00:00", "Z"),
                "duration_ms": (perf_counter_ns() - start) // 1_000_000,
                "status": "failed",
                "error_code": "invalid-amount",
            },
        ],
    }


def _check_attempt_evidence(client, engine):
    path = output_path(RETRY_ID, "v2", "expense", 1) + "/evidence"
    assert client.get(path).json() == {"status": "missing"}
    assert client.get(output_path(LEGACY_ID, "v1", "income") + "/evidence").json() == {
        "status": "missing"
    }
    body = execution_trace()
    before, _ = read(client, RETRY_ID)
    with ThreadPoolExecutor(max_workers=2) as pool:
        requests = [pool.submit(client.put, path, json=body) for _ in range(2)]
        results = [future.result(timeout=10) for future in requests]
    assert [result.status_code for result in results] == [200, 200]
    saved = results[0].json()
    assert saved == results[1].json() == client.get(path).json()
    assert saved["status"] == "available" and saved["evidence"] == body
    serialized = json.dumps(body, ensure_ascii=False, sort_keys=True, separators=(",", ":"))
    assert saved["sha256"] == hashlib.sha256(serialized.encode("utf-8")).hexdigest()
    assert client.get(path).headers["cache-control"] == "no-store"
    assert client.put(path, json={**body, "trace_id": "new-trace"}).status_code == 409
    assert client.get(path, auth=None).status_code == 401
    assert client.put(path, json=body, auth=None).status_code == 401

    for target in (
        output_path(RETRY_ID, "v3", "expense"),
        output_path(RETRY_ID, "v2", "unknown"),
        output_path(RETRY_ID, "v2", "expense", 2),
    ):
        assert client.get(target + "/evidence").status_code == 404
        assert client.put(target + "/evidence", json=body).status_code == 404
    step = body["steps"][0]
    for invalid in (
        {**body, "steps": [step, step]},
        {**body, "steps": [{**step, "started_at": "2026-11-28T13:00:00"}]},
        {**body, "steps": [{**step, "headers": {"authorization": "fixture-only"}}]},
        {**body, "raw_log": "fixture-only"},
    ):
        assert client.put(path, json=invalid).status_code == 422

    old = output_path(RETRY_ID, "v2", "income", 1) + "/evidence"
    latest = output_path(RETRY_ID, "v2", "income", 3) + "/evidence"
    assert client.put(old, json=body).status_code == 200
    assert client.get(old).json() == saved and client.get(latest).json() == {"status": "missing"}
    key = (
        attempt_evidence.c.project_id == PROJECT,
        attempt_evidence.c.experiment_id == UUID(RETRY_ID),
        attempt_evidence.c.version_id == "v2",
        attempt_evidence.c.case_id == "expense",
        attempt_evidence.c.attempt == 1,
    )
    with engine.begin() as connection:
        connection.execute(update(attempt_evidence).where(*key).values(sha256="0" * 64))
    assert client.get(path).json() == {"status": "damaged"}
    with engine.begin() as connection:
        connection.execute(delete(attempt_evidence).where(*key))
    assert client.get(path).json() == {"status": "missing"}
    assert read(client, RETRY_ID)[0] == before


def _check_scope_and_integrity(client, engine, retest_experiment):
    with engine.begin() as connection:
        publish_suite(
            connection,
            "another-operator",
            PRIVATE_PROJECT,
            "finance",
            "paired",
            SuiteDefinition.model_validate(suite_definition("私有题本")),
        )
        freeze_experiment(
            connection,
            "another-operator",
            PRIVATE_PROJECT,
            ExperimentRequest.model_validate(request_for(PAIR_ID, "paired")),
        )
        save_attempt(
            connection,
            "another-operator",
            PRIVATE_PROJECT,
            UUID(PAIR_ID),
            "v1",
            "income",
            OutputAttempt(attempt=1, output=answer("1 元")),
        )
        evidence_target = AttemptReference(PRIVATE_PROJECT, UUID(PAIR_ID), "v1", "income", 1)
        record_evidence(
            connection,
            "another-operator",
            evidence_target,
            AttemptEvidence.model_validate(execution_trace()),
        )
    assert {item["id"] for item in client.get(PREFIX).json()} == {
        LEGACY_ID,
        PAIR_ID,
        RETRY_ID,
        retest_experiment,
    }
    private = PREFIX.replace(PROJECT, PRIVATE_PROJECT)
    assert client.get(private).status_code == 404
    assert client.get(f"{private}/{PAIR_ID}/comparison").status_code == 404
    assert client.get(f"{private}/{PAIR_ID}/cases/income/workflow").status_code == 404
    test_path = output_path(PAIR_ID, "v1", "income")
    private_evidence = test_path.replace(PROJECT, PRIVATE_PROJECT) + "/evidence"
    assert client.get(private_evidence).status_code == 404
    assert client.put(private_evidence, json=execution_trace()).status_code == 404
    assert (
        client.put(test_path.replace(PROJECT, PRIVATE_PROJECT), json=answer("1 元")).status_code
        == 404
    )
    assert client.get(f"{PREFIX}/{PAIR_ID}/comparison", auth=None).status_code == 401
    assert client.put(test_path, json=answer("1 元"), auth=None).status_code == 401
    assert client.get(f"{PREFIX}/{UUID(int=4)}/comparison").status_code == 404
    assert client.put(output_path(PAIR_ID, "v3", "income"), json=answer("1 元")).status_code == 404
    assert client.put(output_path(PAIR_ID, "v1", "unknown"), json=answer("1 元")).status_code == 404
    assert (
        client.put(output_path(PAIR_ID, "v1", "income", 0), json=answer("1 元")).status_code == 422
    )
    assert client.put(test_path, json=missing("no_rule")).status_code == 422
    with engine.begin() as connection:
        connection.execute(delete(memberships).where(memberships.c.project_id == PROJECT))
    assert (
        client.get(PREFIX).status_code
        == client.get(f"{PREFIX}/{PAIR_ID}/comparison").status_code
        == 404
    )
    assert client.put(test_path, json=answer("1 元")).status_code == 404
    enroll(engine, enrollment(PROJECT, SUBJECT))
    with engine.begin() as connection:
        connection.execute(
            update(experiments)
            .where(
                experiments.c.project_id == PROJECT,
                experiments.c.id == UUID(PAIR_ID),
            )
            .values(manifest_sha256="0" * 64)
        )
    assert client.get(f"{PREFIX}/{PAIR_ID}/comparison").status_code == 503
    assert client.get(f"{PREFIX}/{PAIR_ID}/cases/income/workflow").status_code == 503
    assert client.put(test_path, json=answer("1 元")).status_code == 503


def _check_diagnoses(client, engine, evidence):
    path = PREFIX.removesuffix("/experiments") + "/diagnoses"
    evidence_path = output_path(PAIR_ID, "v2", "income") + "/evidence"
    request = {
        "id": str(uuid4()),
        "experiment_id": PAIR_ID,
        "version_id": "v2",
        "case_id": "income",
        "attempt": 1,
        "max_rechecks": 0,
    }
    original, pairs = read(client, PAIR_ID)
    assert pairs["income"]["change"] == "regressed"
    assert client.post(path, json=request, auth=None).status_code == 401
    assert client.post(path.replace(PROJECT, PRIVATE_PROJECT), json=request).status_code == 404
    assert client.post(path, json={**request, "attempt": 99}).status_code == 404
    assert client.post(path, json={**request, "case_id": "expense"}).status_code == 409
    assert client.post(path, json={**request, "max_rechecks": 2}).status_code == 422
    assert client.post(path, json={**request, "attempt": True}).status_code == 422

    with ThreadPoolExecutor(max_workers=2) as pool:
        submissions = [pool.submit(_queue_diagnosis, client, path, request) for _ in range(2)]
        first, duplicate = [submission.result(timeout=10) for submission in submissions]
    assert first == duplicate
    assert first["submitted_by"] == SUBJECT
    assert client.post(path, json={**request, "max_rechecks": 1}).status_code == 409
    assert client.post(path, json=request).json() == first
    first_path = f"{path}/{request['id']}"
    assert client.get(first_path).json() == first
    assert client.get(first_path, auth=None).status_code == 401
    assert client.get(first_path.replace(PROJECT, PRIVATE_PROJECT)).status_code == 404

    evidence_rows = (
        attempt_evidence.c.project_id == PROJECT,
        attempt_evidence.c.experiment_id == UUID(PAIR_ID),
        attempt_evidence.c.version_id == "v2",
        attempt_evidence.c.case_id == "income",
        attempt_evidence.c.attempt == 1,
    )
    with engine.begin() as connection:
        connection.execute(delete(attempt_evidence).where(*evidence_rows))
    missing_report = _queue_diagnosis(
        client, path, {**request, "id": str(uuid4()), "max_rechecks": 1}
    )
    assert client.put(evidence_path, json=evidence["evidence"]).status_code == 200
    with engine.begin() as connection:
        connection.execute(update(attempt_evidence).where(*evidence_rows).values(sha256="0" * 64))
    damaged_report = _queue_diagnosis(client, path, {**request, "id": str(uuid4())})
    with engine.begin() as connection:
        connection.execute(delete(attempt_evidence).where(*evidence_rows))
    all_completed = {
        **evidence["evidence"],
        "steps": [
            {**step, "status": "completed", "error_code": None}
            for step in evidence["evidence"]["steps"]
        ],
    }
    assert client.put(evidence_path, json=all_completed).status_code == 200
    no_failure = _queue_diagnosis(client, path, {**request, "id": str(uuid4())})
    assert read(client, PAIR_ID)[0] == original
    save(client, PAIR_ID, "v2", "income", answer("120 万元"), 2)
    updated, _ = read(client, PAIR_ID)
    assert updated != original

    ran = subprocess.run(
        [sys.executable, "-B", "-m", "kei_hub.modules.run_worker"],
        capture_output=True,
        text=True,
        check=True,
        timeout=30,
    )
    assert ran.stdout.strip() == request["id"]
    with ThreadPoolExecutor(max_workers=2) as pool:
        jobs = [pool.submit(execute_once, engine) for _ in range(3)]
        assert {job.result(timeout=10) for job in jobs} == {
            UUID(row["id"]) for row in (missing_report, damaged_report, no_failure)
        }

    saved = client.get(first_path).json()
    assert saved["state"] == "completed"
    assert saved["submitted_by"] == SUBJECT
    report = saved["report"]
    assert report["manifest_sha256"] == original["manifest_sha256"]
    assert report["comparison"] == pairs["income"]
    assert report["source"] == SOURCE
    assert report["comparison_path"] == f"{PREFIX}/{PAIR_ID}/comparison"
    assert report["evidence_path"] == evidence_path
    assert report["evidence_status"] == "available"
    assert report["evidence_sha256"] == evidence["sha256"]
    assert report["trace_id"] == evidence["evidence"]["trace_id"]
    assert report["finding"] == "failed_step_observed"
    assert report["failed_steps"] == evidence["evidence"]["steps"]
    assert report["verification"] == {
        "status": "budget_exhausted",
        "calls_used": 0,
        "observed_status": None,
    }
    assert client.post(path, json=request).json() == saved

    missing = client.get(f"{path}/{missing_report['id']}").json()["report"]
    damaged = client.get(f"{path}/{damaged_report['id']}").json()["report"]
    for report, expected in ((missing, "missing"), (damaged, "damaged")):
        assert report["comparison"] == pairs["income"]
        assert report["evidence_status"] == expected
        assert report["finding"] == "insufficient_evidence"
        assert report["failed_steps"] == []
        assert report["evidence_sha256"] is None
    assert missing["verification"] == {
        "status": "confirmed",
        "calls_used": 1,
        "observed_status": "failed",
    }
    assert damaged["verification"]["calls_used"] == 0
    completed = client.get(f"{path}/{no_failure['id']}").json()["report"]
    assert completed["evidence_status"] == "available"
    assert completed["finding"] == "insufficient_evidence"
    assert completed["failed_steps"] == []
    assert execute_once(engine) is None
    assert read(client, PAIR_ID)[0] == updated


def _queue_diagnosis(client, path, request):
    response = client.post(path, json=request)
    assert response.status_code == 202 and response.headers["cache-control"] == "no-store", (
        response.text
    )
    record = response.json()
    assert record["state"] == "queued" and record["report"] is None
    assert {key: record[key] for key in request} == request
    return record


def _check_issue_retest(client, engine, diagnosis):
    prefix = PREFIX.removesuffix("/experiments")
    issues = prefix + "/issues"
    request = {"diagnosis_id": diagnosis["id"], "assignee": SUBJECT}
    assert client.post(issues, json=request, auth=None).status_code == 401
    assert client.post(issues.replace(PROJECT, PRIVATE_PROJECT), json=request).status_code == 404
    assert client.post(issues, json={**request, "diagnosis_id": str(uuid4())}).status_code == 404
    assert client.post(issues, json={**request, "assignee": "unknown-person"}).status_code == 404

    response = client.post(issues, json=request)
    assert response.status_code == 201 and response.headers["cache-control"] == "no-store"
    issue = response.json()
    assert issue["assignee"] == issue["opened_by"] == SUBJECT
    assert issue["id"] != diagnosis["id"] == issue["diagnosis_id"]
    issue_path = f"{issues}/{issue['id']}"
    assert issue["diagnosis"] == diagnosis and issue["state"] == "open"
    assert client.post(issues, json=request).json() == issue
    assert client.get(issue_path).json() == issue
    assert client.get(issue_path.replace(PROJECT, PRIVATE_PROJECT)).status_code == 404
    enroll(engine, enrollment(PROJECT, "team-member"))
    assert client.post(issues, json={**request, "assignee": "team-member"}).status_code == 409

    _, original_cases = read(client, PAIR_ID)
    profit_next = original_cases["profit"]["candidate"]["attempt"]["attempt"] + 1
    citation_next = original_cases["citation"]["candidate"]["attempt"]["attempt"] + 1
    save(client, PAIR_ID, "v2", "profit", missing("timeout"), profit_next)
    save(client, PAIR_ID, "v2", "citation", answer("财务摘要第 2 页", SOURCE), citation_next)
    endpoint = issue_path + "/retests"
    retest = {"id": str(uuid4()), "repair_version_id": "v3", "control_case_id": "citation"}
    assert client.post(endpoint.replace(PROJECT, PRIVATE_PROJECT), json=retest).status_code == 404
    assert client.post(endpoint, json={**retest, "repair_version_id": "v1"}).status_code == 409
    assert client.post(endpoint, json={**retest, "repair_version_id": "v2"}).status_code == 409
    assert client.post(endpoint, json={**retest, "repair_version_id": "unknown"}).status_code == 404
    assert client.post(endpoint, json={**retest, "control_case_id": "income"}).status_code == 409
    assert client.post(endpoint, json={**retest, "control_case_id": "profit"}).status_code == 409

    with ThreadPoolExecutor(max_workers=2) as pool:
        requests = [pool.submit(client.post, endpoint, json=retest) for _ in range(2)]
        replies = [entry.result(timeout=10) for entry in requests]
    assert [entry.status_code for entry in replies] == [201, 201]
    starting = replies[0].json()
    assert replies[1].json() == starting
    assert client.post(endpoint, json={**retest, "control_case_id": "expense"}).status_code == 409
    assert starting["decision"] is None and starting["results"]["assessment"] == "pending"
    experiment_id = starting["experiment_id"]
    assert experiment_id not in {PAIR_ID, RETRY_ID}
    official, cases = read(client, experiment_id)
    original = read(client, PAIR_ID)[0]
    assert official["manifest"]["suite"] == original["manifest"]["suite"]
    assert official["manifest"]["baseline"] == original["manifest"]["candidate"]
    assert official["manifest"]["candidate"] == starting["repair_version"]
    assert official["manifest_sha256"] == starting["repair_manifest_sha256"]
    assert cases["income"]["baseline"]["status"] == "failed"
    assert cases["citation"]["baseline"]["status"] == "passed"
    assert (
        starting["results"]["wrong_case"]["original"]
        == diagnosis["report"]["comparison"]["candidate"]
    )

    retest_path = f"{endpoint}/{retest['id']}"
    decision_path = retest_path + "/decision"
    body = {"choice": "adoptable", "reason": "原错题与对照题均已通过"}
    assert client.put(decision_path, json=body).status_code == 409
    save(client, experiment_id, "v3", "income", answer("210 万元"))
    assert client.get(retest_path).json()["results"]["assessment"] == "hold"
    assert client.put(decision_path, json=body).status_code == 409
    save(client, experiment_id, "v3", "income", answer("120 万元"), 2)
    assert client.get(retest_path).json()["results"]["assessment"] == "pending"
    save(client, experiment_id, "v3", "citation", answer("财务摘要第 2 页", SOURCE))
    assert client.get(retest_path).json()["results"]["assessment"] == "eligible"
    assert client.get(issue_path).json()["state"] == "open"
    assert client.put(decision_path, json=body, auth=None).status_code == 401
    assert client.put(decision_path.replace(PROJECT, PRIVATE_PROJECT), json=body).status_code == 404

    accepted = client.put(decision_path, json=body)
    assert accepted.status_code == 200
    saved = accepted.json()
    assert (
        saved["decision"]["operator"] == SUBJECT and saved["decision"]["reason"] == body["reason"]
    )
    assert datetime.fromisoformat(saved["decision"]["decided_at"]).tzinfo is not None
    assert saved["results"]["wrong_case"]["repaired"]["attempt"]["attempt"] == 2
    assert saved["results"]["control_case"]["repaired"]["attempt"]["attempt"] == 1
    assert client.get(issue_path).json()["state"] == "verified"
    assert client.put(decision_path, json={**body, "choice": "hold"}).status_code == 409
    save(client, experiment_id, "v3", "income", answer("210 万元"), 3)
    assert client.get(retest_path).json() == saved
    assert client.put(decision_path, json=body).json() == saved

    save(client, PAIR_ID, "v2", "income", answer("210 万元"), 3)
    queued = _queue_diagnosis(
        client,
        prefix + "/diagnoses",
        {
            "id": str(uuid4()),
            "experiment_id": PAIR_ID,
            "version_id": "v2",
            "case_id": "income",
            "attempt": 3,
            "max_rechecks": 0,
        },
    )
    assert client.post(issues, json={**request, "diagnosis_id": queued["id"]}).status_code == 409
    return experiment_id


def _check_portal_workflow(client, engine):
    seed_portal_workflow(client)
    enroll(engine, enrollment(PROJECT, "repair-owner"))
    path = f"{PREFIX}/{WORKFLOW_ID}/cases/income/workflow"
    project = PREFIX.removesuffix("/experiments")
    assert client.get(path, auth=None).status_code == 401
    assert client.get(path.replace("/income/", "/unknown/")).status_code == 404
    empty = client.get(path)
    assert empty.headers["cache-control"] == "no-store"
    assert empty.json() == {"diagnosis": None, "issue": None, "retest": None, "assignees": []}

    diagnosis_body = {
        "experiment_id": WORKFLOW_ID,
        "version_id": "v2",
        "case_id": "income",
        "attempt": 1,
        "max_rechecks": 1,
    }
    with TestClient(client.app) as member:
        registered = member.post(
            "/api/v1/auth/register",
            json={
                "email": f"{uuid4().hex}@example.org",
                "display_name": "诊断成员",
                "password": secrets.token_hex(16) + "A!",
            },
        )
        assert registered.status_code == 201
        author = registered.json()["subject"]
        enroll(engine, enrollment(PROJECT, author))
        assert (
            member.post(
                f"{project}/diagnoses", json={**diagnosis_body, "submitted_by": SUBJECT}
            ).status_code
            == 422
        )
        submitted = member.post(f"{project}/diagnoses", json=diagnosis_body)
        assert submitted.status_code == 202
        started = submitted.json()
        assert started["submitted_by"] == author != SUBJECT
        with engine.connect() as conn:
            assert (
                conn.execute(
                    select(diagnoses.c.submitted_by).where(
                        diagnoses.c.project_id == PROJECT,
                        diagnoses.c.id == UUID(started["id"]),
                    )
                ).scalar_one()
                == author
            )
    # A different, authorized caller can retry or read without changing authorship.
    assert client.post(f"{project}/diagnoses", json=diagnosis_body).json() == started
    assert client.get(f"{project}/diagnoses/{started['id']}").json() == started
    assert client.get(path).json()["diagnosis"] == started
    assert client.get(path).json()["assignees"] == []
    for _ in range(2):
        execute_once(engine)
    workflow = client.get(path).json()
    assert workflow["diagnosis"]["state"] == "completed"
    assert workflow["diagnosis"]["submitted_by"] == author
    assert workflow["diagnosis"]["report"]["source"] == SOURCE
    assert workflow["assignees"] == ["repair-owner", SUBJECT, author]

    issue = client.post(
        f"{project}/issues", json={"diagnosis_id": started["id"], "assignee": "repair-owner"}
    ).json()
    assert client.get(path).json()["issue"] == issue
    assert client.get(path).json()["assignees"] == []
    endpoint = f"{project}/issues/{issue['id']}/retests"
    retest_body = {"repair_version_id": "v3", "control_case_id": "citation"}
    prior_count = len(client.get(PREFIX).json())
    with ThreadPoolExecutor(max_workers=2) as pool:
        posted = [pool.submit(client.post, endpoint, json=retest_body) for _ in range(2)]
        first, retry = [entry.result(timeout=10) for entry in posted]
    assert first.status_code == retry.status_code == 201
    assert first.json() == retry.json() == client.get(path).json()["retest"]
    assert len(client.get(PREFIX).json()) == prior_count + 1
    save(client, WORKFLOW_ID, "v2", "income", answer("120 万元"), 2)
    assert client.get(path).json()["diagnosis"] == workflow["diagnosis"]
