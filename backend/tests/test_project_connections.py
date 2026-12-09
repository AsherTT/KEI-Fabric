"""Exercise the version connection APIs with a real isolated PostgreSQL registry."""

import json
import os
import secrets
import subprocess
import sys
from concurrent.futures import ThreadPoolExecutor
from hashlib import sha256
from pathlib import Path
from threading import Barrier
from uuid import uuid4

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import func, inspect, select
from sqlalchemy.engine import make_url

from kei_hub.api.app import create_app
from kei_hub.api.projects import DB_URL, OPERATOR, PASSWORD, database_engine
from kei_hub.modules.project_connections import connection_checks
from kei_hub.modules.projects import LOCAL_ENTRY, Enrollment, enroll, memberships

BACKEND = Path(__file__).resolve().parents[1]
TEST_DB_URL = "KEI_HUB_S45_CONNECTION_TEST_DATABASE_URL"
BASE_REVISION = "0012_assessment_trials"
REVISION = "0013_connection_checks"
PROJECT = "connection-main"
SECOND_PROJECT = "connection-second"
HIDDEN_PROJECT = "connection-hidden"
SUBJECT = "connection-writer"
ENVIRONMENT = "local-test"
BUILD = "2" * 64


def _project_path(project=PROJECT):
    return f"/api/v1/projects/{project}"


def _version_path(version="v1", *, project=PROJECT, agent="worker"):
    return f"{_project_path(project)}/agents/{agent}/versions/{version}"


def _enroll(engine, project, version="v1", *, subject=SUBJECT, **options):
    environment = options.pop("environment_id", ENVIRONMENT)
    enroll(engine, Enrollment.model_validate({
        "project": {"id": project, "name": project},
        "subject": subject,
        "environment": {"id": environment, "name": environment},
        "agent": {"id": "worker", "name": "本机测试", "framework": "Python"},
        "version": {
            "id": version, "name": version, "agent_id": "worker", "environment_id": environment,
            "source_commit": "1" * 40, "build_sha256": options.pop("build_sha256", BUILD),
            "mode": options.pop("mode", "registration_only"), "model_ref": "local:fixture",
            "prompt_ref": "local:fixture", "tool_ref": "local:fixture", "source_ref": "local:fixture",
        },
        "entry_ref": options.pop("entry_ref", LOCAL_ENTRY),
        **options,
    }))


def _python(*args):
    return subprocess.check_output(
        [sys.executable, "-X", "utf8", "-B", "-m", *args], cwd=BACKEND, encoding="utf8", timeout=45,
    ).strip()


def _json(response, code=200):
    assert response.status_code == code
    assert response.headers["cache-control"] == "no-store"
    return response.json()


def _request(**changes):
    return {"id": str(uuid4()), "environment_id": ENVIRONMENT, "build_sha256": BUILD, **changes}


def _queue(client, text, version="v1"):
    return _json(client.post(f"{_project_path()}/runs", json={
        "agent_id": "worker", "version_id": version, "submission_key": str(uuid4()), "input_text": text,
    }), 202)["id"]


def _check(client, body, *, version="v1", project=PROJECT):
    return client.post(f"{_version_path(version, project=project)}/connection-checks", json=body)


def test_connection_openapi_preserves_existing_routes():
    contract = create_app().openapi()
    legacy = json.loads((BACKEND.parent / "frontend/openapi.json").read_text(encoding="utf-8-sig"))
    for path, spec in legacy["paths"].items():
        assert contract["paths"][path] == spec
    for name, schema in legacy["components"]["schemas"].items():
        assert contract["components"]["schemas"][name] == schema
    base = "/api/v1/projects/{project_id}/agents/{agent_id}/versions/{version_id}"
    read = contract["paths"][f"{base}/connection"]["get"]
    write = contract["paths"][f"{base}/connection-checks"]["post"]
    assert read["operationId"] == "getVersionConnection"
    assert write["operationId"] == "checkVersionConnection"
    assert set(read["responses"]) == {"200", "401", "403", "404", "422", "503"}
    assert set(write["responses"]) == {"200", "401", "403", "404", "409", "422", "503"}
    assert write["requestBody"]["content"]["application/json"]["schema"] == {
        "$ref": "#/components/schemas/ConnectionCheckRequest",
    }


def _prove_check(client, engine, auth):
    path = f"{_version_path()}/connection"
    detail = _json(client.get(path))
    assert detail["latest_check"] is None
    assert detail["execution"] == {"status": "insufficient_evidence", "receipt": None}
    assert detail["registration"] == {
        "environment_id": ENVIRONMENT, "build_sha256": BUILD, "project_id": PROJECT,
        "agent_id": "worker", "version_id": "v1", "source_commit": "1" * 40,
        "mode": "registration_only", "entry_kind": "product_local_smoke",
        "local_run_available": True, "source_path": _project_path(),
    }
    assert _json(client.get(detail["registration"]["source_path"]))["id"] == PROJECT
    body = _request()
    barrier = Barrier(2, timeout=15)

    def send(_):
        with TestClient(client.app) as other:
            other.auth = auth
            barrier.wait()
            return _json(_check(other, body))

    with ThreadPoolExecutor(max_workers=2) as executor:
        first, replay = executor.map(send, range(2))
    assert first == replay == _json(client.get(path))["latest_check"]
    assert first["receipt"]["result"] == "configuration_checked"
    assert first["receipt"]["execution"] == detail["execution"]
    assert first["input"] == {"environment_id": ENVIRONMENT, "build_sha256": BUILD}
    with engine.connect() as conn:
        assert conn.scalar(select(func.count()).select_from(connection_checks)) == 1

    assert _json(_check(client, {**body, "build_sha256": "9" * 64}), 409)["code"] == (
        "CONNECTION_CHECK_CONFLICT"
    )
    changed = {**body, "environment_id": "other-env", "build_sha256": "3" * 64}
    assert _json(_check(client, changed, version="v2"), 409)["code"] == "CONNECTION_CHECK_CONFLICT"
    assert _json(_check(client, _request(environment_id="other-env")), 409)["code"] == (
        "CONNECTION_INPUT_MISMATCH"
    )
    assert _json(_check(client, _request(build_sha256="3" * 64)), 409)["code"] == (
        "CONNECTION_INPUT_MISMATCH"
    )
    with engine.connect() as conn:
        assert conn.scalar(select(func.count()).select_from(connection_checks)) == 1
    assert _json(_check(client, body, project=SECOND_PROJECT))["registration"]["project_id"] == SECOND_PROJECT

    cancelled_id = _queue(client, "已取消的本机样本")
    cancelled = _json(client.post(f"{_project_path()}/runs/{cancelled_id}/cancel"))
    assert cancelled["status"] == "cancelled"
    assert _json(client.get(path))["execution"] == detail["execution"]

    run_text = "连接检查取得回执的本机样本"
    run_id = _queue(client, run_text)
    assert _json(client.get(path))["execution"] == detail["execution"]
    assert _python("kei_hub.modules.run_worker") == run_id
    current = _json(client.get(path))
    assert current["latest_check"] == first
    assert current["execution"]["status"] == "local_execution_verified"
    assert _json(_check(client, body)) == first
    observed = _json(_check(client, _request()))
    assert observed["checked_at"] >= first["checked_at"]
    assert observed["receipt"]["result"] == "local_execution_verified"
    assert observed["receipt"]["execution"] == current["execution"]
    receipt = observed["receipt"]["execution"]["receipt"]
    assert receipt["run_id"] == run_id
    assert receipt["source_path"] == f"{_project_path()}/runs/{run_id}/record"
    original = _json(client.get(receipt["source_path"]))
    assert receipt["attempt"] == original["attempts"][0]
    assert receipt["result"] == original["result"]
    assert receipt["result"] == {
        "character_count": len(run_text), "input_sha256": sha256(run_text.encode()).hexdigest(),
    }
    assert original["input_text"] == run_text
    assert run_text not in json.dumps(observed, ensure_ascii=False)
    assert original["build_sha256"] == observed["registration"]["build_sha256"]
    assert _json(client.get(path))["latest_check"] == observed
    assert _json(client.get(f"{_version_path(project=SECOND_PROJECT)}/connection"))["execution"] == detail["execution"]
    assert len(_json(client.get(f"{_project_path()}/runs"))) == 3
    return first, observed


def _prove_limits(client, engine, entry_ref, credential_ref, credential_value):
    cases = {
        "external": "unsupported_entry",
        "unknown-local": "unsupported_entry",
        "historical": "import_only",
        "credentialed": "unsupported_credentials",
    }
    for version, expected in cases.items():
        detail = _json(client.get(f"{_version_path(version)}/connection"))
        assert detail["registration"]["local_run_available"] is False
        assert detail["latest_check"] is None
        checked = _check(client, _request(), version=version)
        assert _json(checked)["receipt"]["result"] == expected
        assert checked.json()["receipt"]["execution"] == {"status": "insufficient_evidence", "receipt": None}
        assert all(value not in json.dumps(detail) + checked.text for value in (
            entry_ref, credential_ref, credential_value,
        ))

    error = _check(client, _request(credential=credential_value))
    assert _json(error, 422) == {"detail": "连接检查参数无效"}
    assert credential_value not in error.text
    malformed = client.get(f"{_version_path(agent='invalid_agent')}/connection")
    assert _json(malformed, 422) == {"detail": "连接检查参数无效"}
    assert client.get(f"{_version_path(agent='unknown')}/connection").status_code == 404
    assert _check(client, _request(), version="unknown").status_code == 404
    assert client.get(f"{_version_path(project=HIDDEN_PROJECT)}/connection").status_code == 404
    assert _check(client, _request(), project=HIDDEN_PROJECT).status_code == 404

    with TestClient(client.app) as reader:
        path = f"{_version_path()}/connection"
        assert reader.get(path).status_code == 401
        assert _check(reader, _request()).status_code == 401
        account = reader.post("/api/v1/auth/register", json={
            "email": "connection-reader@example.test", "display_name": "隔离只读成员",
            "password": secrets.token_hex(24) + "7X!",
        })
        assert account.status_code == 201
        assert reader.get(path).status_code == 404
        assert _check(reader, _request()).status_code == 404
        access = {"project_id": PROJECT, "subject": account.json()["subject"]}
        with engine.begin() as conn:
            conn.execute(memberships.insert().values(**access, role="readonly"))
        assert _json(reader.get(path))["latest_check"] == _json(client.get(path))["latest_check"]
        assert _json(_check(reader, _request()), 403)["code"] == "FORBIDDEN_READONLY_ROLE"
        with engine.begin() as conn:
            conn.execute(memberships.update().filter_by(**access).values(role="admin"))
        external = reader.post(f"{_version_path()}/connection-checks", json=_request(), headers={
            "Origin": "https://offsite.example.invalid",
        })
        assert _json(external, 403) == {"detail": "请从本站发起请求"}
        assert _json(_check(reader, _request()))["registration"]["project_id"] == PROJECT
    return cases


def test_connections_on_real_postgresql(monkeypatch, record_property):
    dsn = os.environ.get(TEST_DB_URL)
    if not dsn:
        pytest.skip("需要 03 独占的本机 PostgreSQL 测试库")
    url = make_url(dsn)
    assert url.host == "127.0.0.1" and url.database == "kei_fabric_s45_connection_test"
    assert url.port and url.port not in {5432, 55432, 55433}
    password = secrets.token_hex(24)
    monkeypatch.setenv(DB_URL, dsn)
    monkeypatch.setenv(OPERATOR, SUBJECT)
    monkeypatch.setenv(PASSWORD, password)
    entry_ref = "https://fixture-marker@agent.example.invalid/api"
    credential_ref = "TEST_CONNECTION_FIXTURE_SECRET"
    credential_value = secrets.token_hex(24)
    monkeypatch.setenv(credential_ref, credential_value)
    engine = database_engine(dsn)
    app = create_app()
    auth = SUBJECT, password
    try:
        assert inspect(engine).get_table_names() == []
        _python("alembic", "upgrade", BASE_REVISION)
        _enroll(engine, PROJECT)
        _enroll(engine, PROJECT, "v2", environment_id="other-env", build_sha256="3" * 64)
        _enroll(engine, PROJECT, "external", entry_ref=entry_ref)
        _enroll(engine, PROJECT, "unknown-local", entry_ref="local:unregistered-fixture")
        _enroll(engine, PROJECT, "credentialed", credential_ref=credential_ref)
        _enroll(engine, PROJECT, "historical", mode="historical")
        _enroll(engine, SECOND_PROJECT)
        _enroll(engine, HIDDEN_PROJECT, subject="other-project-owner")
        with TestClient(app) as client:
            client.auth = auth
            old_run_id = _queue(client, "0012 上已存在的本机运行", "v2")
            assert _python("kei_hub.modules.run_worker") == old_run_id
            old_paths = [_project_path(), f"{_project_path()}/runs/{old_run_id}/record"]
            old_results = [_json(client.get(path)) for path in old_paths]
            _python("alembic", "upgrade", REVISION)
            assert inspect(engine).has_table(connection_checks.name)
            assert [_json(client.get(path)) for path in old_paths] == old_results
            first, observed = _prove_check(client, engine, auth)
            cases = _prove_limits(client, engine, entry_ref, credential_ref, credential_value)

            _python("alembic", "downgrade", BASE_REVISION)
            assert not inspect(engine).has_table(connection_checks.name)
            assert [_json(client.get(path)) for path in old_paths] == old_results
            _json(client.get(f"{_version_path()}/connection"), 503)
            _json(_check(client, _request()), 503)
            _python("alembic", "upgrade", REVISION)
            assert [_json(client.get(path)) for path in old_paths] == old_results
            post_migration = _json(client.get(f"{_version_path()}/connection"))
            assert post_migration["latest_check"] is None
            assert post_migration["execution"] == observed["receipt"]["execution"]

        record_property("migration", f"{BASE_REVISION} → {REVISION} → {BASE_REVISION} → {REVISION}")
        record_property("configuration_check", json.dumps(first, ensure_ascii=False))
        record_property("worker_receipt_check", json.dumps(observed, ensure_ascii=False))
        record_property("restricted_entry_results", json.dumps(cases))
        record_property("legacy_readback", json.dumps({"paths": old_paths, "unchanged": True}))
    finally:
        app.state.auth_engine.dispose()
        engine.dispose()
