"""S4.1 plan freeze and compatibility, using the isolated S4 PostgreSQL fixture."""

import os
from concurrent.futures import ThreadPoolExecutor
from copy import deepcopy
from threading import Barrier
from uuid import uuid4

import pytest
import test_s4_0c_hardening
from fastapi.testclient import TestClient
from sqlalchemy import func, inspect, select
from test_auth import account
from test_experiment_comparison import (
    LEGACY_ID,
    LEGACY_SHA256,
    PAIR_ID,
    PREFIX,
    PROJECT,
    SUBJECT,
    answer,
    freeze,
    register_projects,
    request_for,
    save,
)
from test_experiments import PROJECT as PILOT
from test_experiments import initial_suite, migrate, plan_body
from test_run_queue import enrollment

from kei_hub.api.app import create_app
from kei_hub.api.projects import OPERATOR, PASSWORD
from kei_hub.modules.experiments import snapshot_digest
from kei_hub.modules.projects import enroll, memberships
from kei_hub.modules.run_queue import runs

database = test_s4_0c_hardening.database
PROJECT_URL = f"/api/v1/projects/{PILOT}"
PLANS = PROJECT_URL + "/assessments"
SUITES = PROJECT_URL + "/suite-versions"
MEMBER = "s2-operator"


@pytest.fixture
def pilot(database, monkeypatch):
    monkeypatch.setenv(OPERATOR, MEMBER)
    migrate("upgrade", "head")
    enroll(database, enrollment(PILOT, MEMBER))
    app = create_app()
    try:
        with TestClient(app) as client:
            client.auth = MEMBER, os.environ[PASSWORD]
            assert client.get(SUITES).json() == client.get(PLANS).json() == []
            client.put(
                PROJECT_URL + "/suites/finance/versions/v1", json=initial_suite()
            ).raise_for_status()
            yield client
    finally:
        app.state.auth_engine.dispose()


def test_freeze_retry_and_reopen(pilot, database):
    body = plan_body()
    barrier = Barrier(6)

    def submit(request):
        with TestClient(pilot.app) as client:
            barrier.wait(timeout=10)
            result = client.post(PLANS, json=request, auth=(MEMBER, os.environ[PASSWORD]))
            return result.status_code, result.json()

    with ThreadPoolExecutor(max_workers=6) as pool:
        results = list(pool.map(submit, [body] * 6))
        status, frozen = results[0]
        assert status == 201 and results == [(201, frozen)] * 6
        assert pilot.post(PLANS, json=body).json() == frozen
        manifest = frozen["manifest"]
        assert manifest["version"]["id"] == "v1" and manifest["version"]["agent_id"] == "runner"
        assert manifest["version"]["created_at"].endswith("Z")
        assert manifest["environment"] == {"id": "local-test", "name": "隔离本地测试"}
        assert (manifest["goal"], manifest["access"], manifest["budget"]) == (
            body["goal"],
            body["access"],
            body["budget"],
        )
        suite = initial_suite()
        assert manifest["scenarios"] == [
            {
                "case": suite["cases"][0],
                "checks": [
                    {**body["scenarios"][0]["checks"][0], "source": None},
                    body["scenarios"][0]["checks"][1],
                ],
            }
        ]
        assert manifest["sources"] == suite["sources"][:1] and manifest["rule"] == suite["rule"]
        assert frozen["manifest_sha256"] == snapshot_digest(manifest)
        assert pilot.get(SUITES).json() == [
            {"suite_id": "finance", "version_id": "v1", "title": suite["title"]}
        ]
        assert len(pilot.get(PLANS).json()) == 1
        app = create_app()
        try:
            with TestClient(app) as reopened:
                read = reopened.get(PLANS + "/" + body["id"], auth=(MEMBER, os.environ[PASSWORD]))
                assert read.json() == frozen and read.headers["cache-control"] == "no-store"
        finally:
            app.state.auth_engine.dispose()
        changed = {**body, "id": str(uuid4())}
        competing = {**changed, "goal": "另一个目标"}
        race = list(pool.map(submit, [changed, competing] * 3))
        successes = [result for status, result in race if status == 201]
        conflicts = [result for status, result in race if status == 409]
        assert len(successes) == len(conflicts) == 3
        assert successes == [successes[0]] * 3
        assert all(result["code"] == "IDEMPOTENCY_CONFLICT" for result in conflicts)
        assert len(pilot.get(PLANS).json()) == 2
    missing = {
        **body,
        "id": str(uuid4()),
        "scenarios": [{"case_id": "profit", "checks": [body["scenarios"][0]["checks"][0]]}],
    }
    manifest = pilot.post(PLANS, json=missing).json()["manifest"]
    assert manifest["scenarios"][0]["case"]["source"] is None and manifest["sources"] == []
    multi = deepcopy(body)
    multi["id"] = str(uuid4())
    multi["budget"].update(max_external_calls=3, max_cost_cents=125)
    extra_check = deepcopy(body["scenarios"][0]["checks"][1])
    extra_check["source"]["page"] = 3
    multi["scenarios"].append({"case_id": "profit", "checks": [extra_check]})
    manifest = pilot.post(PLANS, json=multi).json()["manifest"]
    assert [scene["case"]["id"] for scene in manifest["scenarios"]] == ["income", "profit"]
    assert manifest["sources"] == suite["sources"] and manifest["budget"] == multi["budget"]
    with database.connect() as conn:
        assert conn.scalar(select(func.count()).select_from(runs)) == 0


def test_invalid_references_budgets_and_empty_checks(pilot, database):
    body = plan_body()
    for field, value in (
        ("max_external_calls", -1),
        ("max_external_calls", True),
        ("max_cost_cents", 0.5),
        ("max_cost_cents", "1"),
        ("max_cost_cents", 2**53),
        ("currency", ""),
    ):
        invalid = {**body, "budget": {**body["budget"], field: value}}
        assert pilot.post(PLANS, json=invalid).status_code == 422
    scenario = body["scenarios"][0]
    for scenarios in (
        [],
        [scenario, scenario],
        [{**scenario, "checks": []}],
        [{**scenario, "checks": [scenario["checks"][0]] * 2}],
    ):
        assert pilot.post(PLANS, json={**body, "scenarios": scenarios}).status_code == 422
    enroll(database, enrollment("other", MEMBER, "outside"))
    private = initial_suite()
    private["cases"][0]["id"] = "private-case"
    private["sources"][0]["page"] = private["cases"][0]["source"]["page"] = 9
    pilot.put("/api/v1/projects/other/suites/private/versions/v2", json=private).raise_for_status()
    pilot.put(PROJECT_URL + "/suites/finance/versions/other", json=private).raise_for_status()
    for field, value in (
        ("suite_id", "private"),
        ("suite_version_id", "v2"),
        ("agent_id", "other"),
        ("version_id", "outside"),
    ):
        assert pilot.post(PLANS, json={**body, field: value}).status_code == 404
    for target in ({"page": 9}, {"version_id": "second"}, {"source_id": "other"}):
        invalid = deepcopy(body)
        invalid["scenarios"][0]["checks"][1]["source"].update(target)
        assert pilot.post(PLANS, json=invalid).status_code == 404
    assert (
        pilot.post(
            PLANS, json={**body, "scenarios": [{**scenario, "case_id": "private-case"}]}
        ).status_code
        == 404
    )
    assert pilot.get(PLANS).json() == []


def test_authorization_and_project_isolation(pilot, database):
    body = plan_body()
    result = pilot.post(PLANS, json=body)
    assert result.status_code == 201
    detail = PLANS + "/" + body["id"]
    with TestClient(pilot.app) as reader:
        for method, url, data in (
            ("get", SUITES, None),
            ("get", PLANS, None),
            ("get", detail, None),
            ("post", PLANS, {"json": body}),
        ):
            for headers in ({}, {"sec-fetch-dest": "empty"}):
                assert (
                    reader.request(method, url, headers=headers, **(data or {})).status_code == 401
                )
        user = reader.post("/api/v1/auth/register", json=account()).json()
        enroll(database, enrollment("other", user["subject"]))
        for url in (SUITES, PLANS, detail):
            denied = reader.get(url)
            assert denied.status_code == 404 and "sample" not in denied.text
        assert reader.post(PLANS, json=body).status_code == 404
        assert reader.get("/api/v1/projects/other/assessments").json() == []
        assert reader.get("/api/v1/projects/other/suite-versions").json() == []
        assert reader.get(detail.replace(PILOT, "other")).status_code == 404
        with database.begin() as conn:
            conn.execute(
                memberships.insert().values(
                    project_id=PILOT, subject=user["subject"], role="readonly"
                )
            )
        assert reader.get(detail).json() == result.json()
        assert reader.get(PLANS).json()[0]["id"] == body["id"] and reader.get(SUITES).json()
        denied = reader.post(PLANS, json={**body, "goal": "测试只读写入"})
        assert denied.status_code == 403 and denied.json()["code"] == "FORBIDDEN_READONLY_ROLE"
        assert reader.get(detail).json() == result.json()
        with database.begin() as conn:
            conn.execute(
                memberships.update()
                .filter_by(project_id=PILOT, subject=user["subject"])
                .values(role="member")
            )
        second = {**body, "id": str(uuid4())}
        assert (
            reader.post(PLANS, json=second, headers={"sec-fetch-site": "cross-site"}).status_code
            == 403
        )
        assert len(reader.get(PLANS).json()) == 1
        assert reader.post(PLANS, json=second).status_code == 201
        assert reader.get(PLANS + "/" + second["id"]).json()["manifest"]["access"] == body["access"]


def test_migrate_old_experiments_and_rollback(database):
    previous = "0009_s4_0c_backend_hardening"
    migrate("upgrade", previous)
    register_projects(database)
    app = create_app()
    try:
        with TestClient(app) as client:
            client.auth = SUBJECT, os.environ[PASSWORD]
            legacy = freeze(client, LEGACY_ID, "legacy", initial_suite())
            assert legacy["manifest_sha256"] == LEGACY_SHA256
            body = {**request_for(PAIR_ID, "legacy"), "candidate_version_ids": ["v2", "v3"]}
            client.post(PREFIX, json=body).raise_for_status()
            save(client, PAIR_ID, "v3", "income", answer("120 万元"))
            urls = [
                PREFIX,
                f"{PREFIX}/{LEGACY_ID}",
                f"{PREFIX}/{PAIR_ID}",
                f"{PREFIX}/{PAIR_ID}/comparison",
                f"{PREFIX}/{LEGACY_ID}/comparison",
                f"/api/v1/projects/{PROJECT}/suites/finance/versions/legacy",
            ]

            def read_history():
                responses = [client.get(url) for url in urls]
                for response in responses:
                    response.raise_for_status()
                return [response.json() for response in responses]

            before = read_history()
            plans = PREFIX.replace("/experiments", "/assessments")
            plan = {**plan_body(), "suite_version_id": "legacy"}
            for direction, revision in [
                ("upgrade", "head"),
                ("downgrade", previous),
                ("upgrade", "head"),
            ]:
                migrate(direction, revision)
                assert read_history() == before
                assert inspect(database).has_table("evaluation_assessments") == (
                    direction == "upgrade"
                )
                if direction == "upgrade":
                    assert client.get(plans).json() == []
                    created = client.post(plans, json=plan)
                    assert created.status_code == 201, created.text
                    assert client.get(plans + "/" + plan["id"]).json() == created.json()
            migrate("check")
    finally:
        app.state.auth_engine.dispose()
