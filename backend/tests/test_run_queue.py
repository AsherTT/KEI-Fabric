"""Exercise real PostgreSQL submission, leases, and the local worker."""

import hashlib
import os
import secrets
import subprocess
import sys
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timedelta
from pathlib import Path
from uuid import UUID, uuid4

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import func, inspect, select
from sqlalchemy.engine import make_url

from kei_hub.api.app import create_app
from kei_hub.api.projects import DB_URL, OPERATOR, PASSWORD, database_engine
from kei_hub.modules.projects import Enrollment, enroll
from kei_hub.modules.run_queue import (
    LOCAL_ENTRY,
    MAX_ATTEMPTS,
    RunResult,
    Submission,
    attempts,
    cancel,
    claim_run,
    finish_run,
    runs,
    submit,
)

TEST_DB_URL = "KEI_HUB_S1C_TEST_DATABASE_URL"
PUBLIC_PROJECT = "queue-check"
PRIVATE_PROJECT = "queue-other"


def enrollment(project: str, subject: str, version: str = "v1", entry_ref: str = LOCAL_ENTRY):
    return Enrollment.model_validate({
        "project": {"id": project, "name": project},
        "subject": subject,
        "environment": {"id": "local-test", "name": "隔离本地测试"},
        "agent": {"id": "runner", "name": "本地测试执行器", "framework": "Python"},
        "version": {
            "id": version, "name": version, "agent_id": "runner", "environment_id": "local-test",
            "source_commit": "1" * 40, "build_sha256": "2" * 64, "mode": "registration_only",
            "model_ref": "local:fixture", "prompt_ref": "local:fixture",
            "tool_ref": "local:fixture", "source_ref": "local:fixture",
        },
        "entry_ref": entry_ref,
    })


def submit_body(text: str, version: str = "v1") -> dict[str, str]:
    return {
        "agent_id": "runner", "version_id": version, "submission_key": str(uuid4()), "input_text": text,
    }


def test_persistent_local_run_round_trip(monkeypatch):
    dsn = os.environ.get(TEST_DB_URL)
    if not dsn:
        pytest.skip("需要新的 S1-C 隔离 PostgreSQL")
    url = make_url(dsn)
    assert url.host == "127.0.0.1" and url.database == "kei_fabric_s1c_test"
    assert url.port and url.port not in {5432, 55432, 55433}
    monkeypatch.setenv(DB_URL, dsn)
    monkeypatch.setenv(OPERATOR, "queue-review")
    password = secrets.token_hex(24)
    monkeypatch.setenv(PASSWORD, password)
    engine = database_engine(dsn)
    try:
        assert inspect(engine).get_table_names() == []
        backend = Path(__file__).resolve().parents[1]
        subprocess.run(
            [sys.executable, "-B", "-m", "alembic", "upgrade", "0001_project_registry"],
            cwd=backend, check=True, timeout=25,
        )
        enroll(engine, enrollment(PUBLIC_PROJECT, "queue-review"))
        enroll(engine, enrollment(PRIVATE_PROJECT, "different-user"))
        enroll(engine, enrollment(PUBLIC_PROJECT, "queue-review", "v2", "local:registered-only"))
        subprocess.run(
            [sys.executable, "-B", "-m", "alembic", "upgrade", "head"],
            cwd=backend, check=True, timeout=25,
        )
        subprocess.run(
            [sys.executable, "-B", "-m", "alembic", "check"], cwd=backend, check=True, timeout=25,
        )
        assert {"evaluation_runs", "evaluation_run_attempts"} <= set(inspect(engine).get_table_names())
        app = create_app()
        try:
            with TestClient(app) as client:
                _verify_runs(client, engine, ("queue-review", password))
        finally:
            app.state.project_registry.engine.dispose()
    finally:
        engine.dispose()


def _verify_runs(client: TestClient, engine, auth: tuple[str, str]):
    path = f"/api/v1/projects/{PUBLIC_PROJECT}/runs"
    private_path = f"/api/v1/projects/{PRIVATE_PROJECT}/runs"
    assert client.get(f"/api/v1/projects/{PUBLIC_PROJECT}", auth=auth).json()["id"] == PUBLIC_PROJECT
    assert client.get(path).status_code == 401
    assert client.get(path, auth=auth).json() == []
    assert client.get(private_path, auth=auth).status_code == 404
    initial = submit_body("集中台本地样本")
    assert client.post(path, json=initial).status_code == 401
    assert client.post(private_path, json=initial, auth=auth).status_code == 404
    assert client.post(path, json=submit_body("样本", "v2"), auth=auth).status_code == 409
    assert client.post(path, json=submit_body("含\0字符"), auth=auth).status_code == 422

    def send_once(_):
        with TestClient(client.app) as submit_client:
            return submit_client.post(path, json=initial, auth=auth)

    with ThreadPoolExecutor(max_workers=2) as executor:
        posts = list(executor.map(send_once, range(2)))
    assert {response.status_code for response in posts} == {202}
    assert len({response.json()["id"] for response in posts}) == 1
    first_id = posts[0].json()["id"]
    listed = client.get(path, auth=auth)
    assert listed.headers["cache-control"] == "no-store"
    entry, = listed.json()
    assert entry["id"] == first_id and entry["status"] == "queued"
    assert set(entry) == {"id", "agent_id", "version_id", "status", "created_at"}
    record_path = f"{path}/{first_id}/record"
    assert client.get(record_path, auth=auth).json()["attempts"] == []
    different = client.post(path, json={**initial, "input_text": "不同内容"}, auth=auth)
    assert different.status_code == 409
    assert client.get(f"{path}/{first_id}", auth=auth).json()["status"] == "queued"
    actual = subprocess.check_output(
        [sys.executable, "-X", "utf8", "-B", "-m", "kei_hub.modules.run_worker"],
        encoding="utf-8", timeout=20,
    ).strip()
    assert actual == first_id
    readback = client.get(f"{path}/{first_id}", auth=auth).json()
    expected = RunResult(
        character_count=len(initial["input_text"]),
        input_sha256=hashlib.sha256(initial["input_text"].encode()).hexdigest(),
    )
    assert readback["status"] == "succeeded" and readback["result"] == expected.model_dump()
    stored = client.get(record_path, auth=auth)
    assert stored.status_code == 200 and stored.headers["cache-control"] == "no-store"
    record = stored.json()
    assert record["input_text"] == initial["input_text"] and record["result"] == expected.model_dump()
    assert record["source_commit"] == "1" * 40 and record["build_sha256"] == "2" * 64
    receipt, = record["attempts"]
    assert receipt["number"] == 1 and receipt["status"] == "succeeded"
    assert datetime.fromisoformat(receipt["started_at"]) <= datetime.fromisoformat(receipt["finished_at"])
    assert not ({"submission_key", "entry_ref", "credential_ref", "lease_until"} & record.keys())

    def queue(text):
        response = client.post(path, json=submit_body(text), auth=auth)
        assert response.status_code == 202
        return UUID(response.json()["id"])

    def expire(run_id):
        with engine.begin() as connection:
            connection.execute(runs.update().where(runs.c.id == run_id)
                               .values(lease_until=func.now() - timedelta(seconds=1)))

    recovery = queue("重新领取")
    with ThreadPoolExecutor(max_workers=2) as executor:
        claims = list(executor.map(lambda _: claim_run(engine), range(2)))
    old, = (claim for claim in claims if claim is not None)
    assert old.run_id == recovery and old.number == 1
    expire(recovery)
    current = claim_run(engine)
    assert current and current.run_id == recovery and current.number == 2
    assert not finish_run(engine, old, expected)
    assert finish_run(engine, current, expected)
    with engine.connect() as connection:
        history = list(connection.execute(select(attempts.c.status).where(
            attempts.c.run_id == recovery).order_by(attempts.c.number)).scalars())
    assert history == ["expired", "succeeded"]
    restored = client.get(f"{path}/{recovery}/record", auth=auth).json()
    assert [(item["number"], item["status"]) for item in restored["attempts"]] == [
        (1, "expired"), (2, "succeeded"),
    ]
    assert [run["id"] for run in client.get(path, auth=auth).json()] == [str(recovery), first_id]

    queued_cancel = queue("排队时取消")
    assert client.post(f"{path}/{queued_cancel}/cancel", auth=auth).json()["status"] == "cancelled"
    running_cancel = queue("运行时取消")
    running = claim_run(engine)
    assert running and running.run_id == running_cancel
    assert client.post(f"{path}/{running_cancel}/cancel", auth=auth).json()["status"] == "cancelled"
    assert not finish_run(engine, running, expected)

    exhausted = queue("执行上限")
    for number in range(1, MAX_ATTEMPTS + 1):
        leased = claim_run(engine)
        assert leased and leased.run_id == exhausted and leased.number == number
        expire(exhausted)
    assert claim_run(engine) is None
    assert client.get(f"{path}/{exhausted}", auth=auth).json()["status"] == "failed"

    with engine.begin() as connection:
        private = submit(connection, "different-user", PRIVATE_PROJECT,
                         Submission.model_validate(submit_body("内部样本")))
        cancel(connection, "different-user", PRIVATE_PROJECT, private.id)
    assert client.get(f"{private_path}/{private.id}", auth=auth).status_code == 404
    assert client.post(f"{private_path}/{private.id}/cancel", auth=auth).status_code == 404
    assert client.get(f"{private_path}/{private.id}/record", auth=auth).status_code == 404
    assert client.get(f"{path}/{private.id}/record", auth=auth).status_code == 404
