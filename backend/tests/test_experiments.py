"""Exercise immutable suites and experiment readback against an isolated PostgreSQL."""

import hashlib
import json
import os
import secrets
import subprocess
import sys
from concurrent.futures import ThreadPoolExecutor
from copy import deepcopy
from pathlib import Path
from uuid import UUID, uuid4

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import delete, inspect, select, update
from sqlalchemy.engine import Engine, make_url
from test_run_queue import enrollment, submit_body

from kei_hub.api.app import create_app
from kei_hub.api.projects import DB_URL, OPERATOR, PASSWORD, database_engine
from kei_hub.modules.experiments import experiments, rule_versions, source_excerpts
from kei_hub.modules.projects import enroll, memberships
from kei_hub.modules.run_queue import Submission, submit

TEST_DB_URL = "KEI_HUB_S2A_TEST_DATABASE_URL"
PROJECT = "s2-public"
PRIVATE_PROJECT = "s2-private"
SUBJECT = "s2-operator"
PREFIX = f"/api/v1/projects/{PROJECT}"
SUITE = f"{PREFIX}/suites/finance/versions"
EXPERIMENTS = f"{PREFIX}/experiments"


def excerpt(text: str) -> dict[str, str]:
    return {"text": text, "sha256": hashlib.sha256(text.encode("utf-8")).hexdigest()}


def initial_suite() -> dict:
    location = {"source_id": "sample", "version_id": "first", "page": 2}
    return {
        "title": "本地财务题本",
        "rule": {
            "id": "finance",
            "version_id": "first",
            "criteria": [
                {"id": "amount", "condition": "金额与单位都一致"},
                {"id": "refusal", "condition": "原文缺少口径时答资料不足"},
            ],
        },
        "sources": [
            {**location, "title": "隔离样本", **excerpt("本期收入为 120 万元。\n")},
            {**location, "page": 3, "title": "隔离样本", **excerpt("本期支出为 30 万元。")},
        ],
        "cases": [
            {
                "id": "income",
                "input_text": "本期收入是多少？",
                "expected": "120 万元",
                "critical": True,
                "criterion_id": "amount",
                "source": location,
            },
            {
                "id": "profit",
                "input_text": "利润是多少？",
                "expected": "资料不足",
                "critical": False,
                "criterion_id": "refusal",
            },
        ],
    }


def plan_body():
    return {
        "id": str(uuid4()),
        "agent_id": "runner",
        "version_id": "v1",
        "suite_id": "finance",
        "suite_version_id": "v1",
        "goal": "根据给定摘录回答本期收入并标明出处",
        "scenarios": [
            {
                "case_id": "income",
                "checks": [
                    {
                        "id": "amount",
                        "condition": "金额和单位为 120 万元",
                        "required_evidence": "答案中的金额与单位",
                    },
                    {
                        "id": "citation",
                        "condition": "标注 sample / first 第 2 页",
                        "required_evidence": "答案中的来源、版本和页码",
                        "source": {"source_id": "sample", "version_id": "first", "page": 2},
                    },
                ],
            }
        ],
        "access": {
            "identity": "资料只读演示身份",
            "allowed_data": "财务题本已发布摘录",
            "allowed_actions": "只读摘录，业务写入 0 次",
        },
        "budget": {"max_external_calls": 0, "max_cost_cents": 0, "currency": "CNY"},
    }


def migrate(*arguments: str):
    subprocess.run(
        [sys.executable, "-B", "-m", "alembic", *arguments],
        cwd=Path(__file__).resolve().parents[1],
        check=True,
        timeout=35,
    )


def test_experiments_in_postgresql(monkeypatch):
    dsn = os.environ.get(TEST_DB_URL)
    if not dsn:
        pytest.skip("需要新的 S2.1 隔离 PostgreSQL")
    url = make_url(dsn)
    assert url.host == "127.0.0.1" and url.database == "kei_fabric_s2a_test"
    assert url.port and url.port not in {5432, 55432, 55433}
    password = secrets.token_hex(24)
    monkeypatch.setenv(DB_URL, dsn)
    monkeypatch.setenv(OPERATOR, SUBJECT)
    monkeypatch.setenv(PASSWORD, password)
    engine = database_engine(dsn)
    try:
        assert inspect(engine).get_table_names() == []
        migrate("upgrade", "0002_evaluation_runs")
        enroll(engine, enrollment(PROJECT, SUBJECT))
        candidate = enrollment(PROJECT, SUBJECT, "v2")
        candidate.version.build_sha256 = "3" * 64
        candidate.version.model_ref = "local:fixture-v2"
        candidate.credential_ref = "S2_FIXTURE_CREDENTIAL"
        enroll(engine, candidate)
        enroll(engine, enrollment(PRIVATE_PROJECT, "another-operator", "private-version"))
        with engine.begin() as connection:
            original_run = submit(
                connection,
                SUBJECT,
                PROJECT,
                Submission.model_validate(submit_body("升级前的运行")),
            ).id
        migrate("upgrade", "head")
        migrate("check")
        app = create_app()
        try:
            with TestClient(app) as client:
                client.auth = (SUBJECT, password)
                assert client.get(PREFIX).json()["id"] == PROJECT
                record = client.get(f"{PREFIX}/runs/{original_run}/record").json()
                assert record["input_text"] == "升级前的运行" and record["status"] == "queued"
                original = initial_suite()
                _check_suite(client, engine, original)
                _check_experiment(client, engine, original)
        finally:
            app.state.project_registry.engine.dispose()
    finally:
        engine.dispose()


def _check_suite(client: TestClient, engine: Engine, original: dict):
    suite_url = f"{SUITE}/v1"
    assert client.get(suite_url).status_code == 404
    response = client.put(suite_url, json=original)
    assert response.status_code == 200 and response.headers["cache-control"] == "no-store"
    saved = response.json()
    assert saved == {
        **original,
        "suite_id": "finance",
        "version_id": "v1",
        "cases": [original["cases"][0], {**original["cases"][1], "source": None}],
    }
    assert client.put(suite_url, json=original).json() == client.get(suite_url).json() == saved
    assert client.get(suite_url, auth=None).status_code == 401
    assert client.put(suite_url, json=original, auth=None).status_code == 401
    denied = f"/api/v1/projects/{PRIVATE_PROJECT}/suites/finance/versions/v1"
    assert client.put(denied, json=original).status_code == client.get(denied).status_code == 404

    bad = deepcopy(original)
    bad["sources"][0]["sha256"] = "0" * 64
    assert client.put(f"{SUITE}/bad", json=bad).status_code == 422
    bad = deepcopy(original)
    bad["cases"].append(bad["cases"][0])
    assert client.put(f"{SUITE}/bad", json=bad).status_code == 422
    bad = deepcopy(original)
    bad["cases"][0]["criterion_id"] = "unknown"
    assert client.put(f"{SUITE}/bad", json=bad).status_code == 422
    bad = deepcopy(original)
    bad["cases"][0]["source"]["page"] = 4
    assert client.put(f"{SUITE}/bad", json=bad).status_code == 422
    assert client.get(f"{SUITE}/bad").status_code == 404

    changed_rule = deepcopy(original)
    changed_rule["rule"]["criteria"][0]["condition"] = "规则改了却沿用版本号"
    assert client.put(f"{SUITE}/other", json=changed_rule).status_code == 409
    changed_source = deepcopy(original)
    changed_source["sources"][0].update(excerpt("本期收入为 140 万元。"))
    assert client.put(f"{SUITE}/other", json=changed_source).status_code == 409

    revision = deepcopy(original)
    revision["rule"]["version_id"] = "second"
    for source in revision["sources"]:
        source["version_id"] = "second"
    revision["cases"][0]["source"]["version_id"] = "second"
    assert client.put(suite_url, json=revision).status_code == 409
    with engine.connect() as connection:
        assert (
            connection.scalar(
                select(rule_versions.c.rule_id).where(
                    rule_versions.c.project_id == PROJECT,
                    rule_versions.c.version_id == "second",
                )
            )
            is None
        )
        assert (
            connection.scalar(
                select(source_excerpts.c.source_id).where(
                    source_excerpts.c.project_id == PROJECT,
                    source_excerpts.c.version_id == "second",
                )
            )
            is None
        )


def _check_experiment(client: TestClient, engine: Engine, original: dict):
    request = {
        "id": str(uuid4()),
        "suite_id": "finance",
        "suite_version_id": "v1",
        "agent_id": "runner",
        "baseline_version_id": "v1",
        "candidate_version_id": "v2",
        "as_of": "2026-11-27T19:00:00+08:00",
    }
    experiment_id = request["id"]
    url = f"{EXPERIMENTS}/{experiment_id}"
    private_experiments = f"/api/v1/projects/{PRIVATE_PROJECT}/experiments"
    assert client.post(private_experiments, json=request).status_code == 404
    assert client.get(f"{private_experiments}/{experiment_id}").status_code == 404
    for invalid in (
        {"candidate_version_id": "private-version"},
        {"suite_version_id": "unknown"},
    ):
        assert client.post(EXPERIMENTS, json={**request, **invalid}).status_code == 404
    for invalid in ({"candidate_version_id": "v1"}, {"as_of": "2026-11-27T19:00:00"}):
        assert client.post(EXPERIMENTS, json={**request, **invalid}).status_code == 422
    assert client.get(url).status_code == 404
    assert client.get(url, auth=None).status_code == 401
    assert client.post(EXPERIMENTS, json=request, auth=None).status_code == 401

    def create():
        response = client.post(EXPERIMENTS, json=request)
        assert response.status_code == 201 and response.headers["cache-control"] == "no-store"
        return response.json()

    with ThreadPoolExecutor(max_workers=2) as pool:
        first, second = pool.submit(create), pool.submit(create)
        saved = first.result(timeout=10)
        assert second.result(timeout=10) == saved
    with engine.connect() as connection:
        assert len(connection.execute(select(experiments.c.id)).all()) == 1
    manifest = saved["manifest"]
    assert manifest["project_id"] == PROJECT and manifest["as_of"] == "2026-11-27T11:00:00Z"
    assert manifest["baseline"]["id"] == "v1" and manifest["candidate"]["id"] == "v2"
    assert manifest["baseline"]["build_sha256"] == "2" * 64
    assert manifest["candidate"]["build_sha256"] == "3" * 64
    assert manifest["candidate"]["model_ref"] == "local:fixture-v2"
    assert (
        "entry_ref" not in manifest["candidate"] and "credential_ref" not in manifest["candidate"]
    )
    assert [case["id"] for case in manifest["suite"]["cases"]] == ["income", "profit"]
    canonical = json.dumps(manifest, ensure_ascii=False, sort_keys=True, separators=(",", ":"))
    assert saved["manifest_sha256"] == hashlib.sha256(canonical.encode("utf-8")).hexdigest()
    assert (
        client.post(EXPERIMENTS, json={**request, "as_of": "2026-11-27T11:00:00Z"}).json() == saved
    )

    revision = deepcopy(original)
    revision["rule"]["version_id"] = "second"
    revision["rule"]["criteria"][0]["condition"] = "校验修订金额和单位"
    revision["sources"][0]["version_id"] = "second"
    revision["sources"][0].update(excerpt("本期收入经审定为 140 万元。"))
    revision["cases"][0]["source"]["version_id"] = "second"
    revision["cases"][0]["expected"] = "140 万元"
    revision["cases"].reverse()
    assert client.put(f"{SUITE}/v2", json=revision).status_code == 200
    assert client.get(f"{SUITE}/v2").json()["cases"][1]["expected"] == "140 万元"
    assert client.get(f"{SUITE}/v1").json() == manifest["suite"]
    assert client.post(EXPERIMENTS, json={**request, "suite_version_id": "v2"}).status_code == 409
    assert client.get(url).json() == saved

    with engine.begin() as connection:
        connection.execute(delete(memberships).where(memberships.c.project_id == PROJECT))
    assert client.get(url).status_code == client.get(f"{SUITE}/v1").status_code == 404
    assert client.post(EXPERIMENTS, json=request).status_code == 404
    enroll(engine, enrollment(PROJECT, SUBJECT))
    assert client.get(url).json() == saved
    with engine.begin() as connection:
        connection.execute(
            update(experiments)
            .where(
                experiments.c.project_id == PROJECT,
                experiments.c.id == UUID(experiment_id),
            )
            .values(manifest_sha256="0" * 64)
        )
    unavailable = client.get(url)
    assert unavailable.status_code == 503 and unavailable.headers["cache-control"] == "no-store"
