"""Scenario API and publication races against the isolated PostgreSQL fixture."""

import os
from concurrent.futures import ThreadPoolExecutor
from threading import Barrier
from uuid import UUID, uuid4

import pytest
import test_s4_0c_hardening
from fastapi.testclient import TestClient
from test_auth import account
from test_experiments import PROJECT, SUBJECT, excerpt, initial_suite, migrate, plan_body
from test_run_queue import enrollment

from kei_hub.api.app import create_app
from kei_hub.api.projects import OPERATOR, PASSWORD
from kei_hub.modules.experiments import snapshot_digest
from kei_hub.modules.projects import enroll, memberships, projects
from kei_hub.modules.scenario_library import scenario_versions

database = test_s4_0c_hardening.database
PROJECT_URL = f"/api/v1/projects/{PROJECT}"
SUITE_URL = PROJECT_URL + "/suites/finance/versions"
SCENARIOS = PROJECT_URL + "/scenarios"
OTHER = "scenario-other"
OTHER_URL = f"/api/v1/projects/{OTHER}"


def body(**changes):
    return {
        "name": "核对本期财务资料",
        "goal": "按题本核对金额、引用和无法判断的情况",
        "suite_id": "finance",
        "suite_version_id": "v1",
        "case_ids": ["profit", "income"],
        **changes,
    }


def read(response, status=200):
    assert response.status_code == status
    assert response.headers["cache-control"] == "no-store"
    return response.json()


@pytest.fixture
def api(database, monkeypatch):
    monkeypatch.setenv(OPERATOR, SUBJECT)
    migrate("upgrade", "head")
    enroll(database, enrollment(PROJECT, SUBJECT))
    app = create_app()
    try:
        with TestClient(app) as client:
            client.auth = (SUBJECT, os.environ[PASSWORD])
            read(client.put(f"{SUITE_URL}/v1", json=initial_suite()))
            yield client
    finally:
        app.state.auth_engine.dispose()


def test_project_detail_roles_without_an_assistant_and_before_role_column(database, monkeypatch):
    monkeypatch.setenv(OPERATOR, SUBJECT)
    migrate("upgrade", "0008_auth_users_sessions")
    with database.begin() as conn:
        conn.execute(projects.insert().values(id=PROJECT, name="Project without an assistant"))
        conn.execute(memberships.insert().values(project_id=PROJECT, subject=SUBJECT))
    app = create_app()
    try:
        with TestClient(app) as client:
            client.auth = (SUBJECT, os.environ[PASSWORD])
            legacy = read(client.get(PROJECT_URL))
            assert legacy["versions"] == []
            assert "member_role" not in legacy
    finally:
        app.state.auth_engine.dispose()

    migrate("upgrade", "head")
    app = create_app()
    try:
        with TestClient(app) as cookie:
            user = read(cookie.post("/api/v1/auth/register", json=account()), 201)
            match = memberships.c.project_id == PROJECT, memberships.c.subject == user["subject"]
            with database.begin() as conn:
                conn.execute(memberships.insert().values(project_id=PROJECT, subject=user["subject"], role="member"))
            assert read(cookie.get(PROJECT_URL)) == {**legacy, "member_role": "member"}
            assert read(cookie.get("/api/v1/projects")) == [{"id": PROJECT, "name": legacy["name"]}]
            assert read(cookie.get("/api/v1/auth/me"))["user"]["default_role"] == "readonly"
            read(cookie.put(f"{SUITE_URL}/v1", json=initial_suite()))
            draft = read(cookie.post(SCENARIOS, json=body()), 201)
            path = f"{SCENARIOS}/{draft['id']}"
            preview = read(cookie.post(path + "/versions", json={"expected_revision": 1}), 201)
            with database.begin() as conn:
                assert conn.execute(memberships.update().where(*match).values(role="readonly")).rowcount == 1
            assert read(cookie.get(PROJECT_URL)) == {**legacy, "member_role": "readonly"}
            changes = body(goal="Updated draft only", expected_revision=1)
            assert read(cookie.put(path, json=changes), 403)["code"] == "FORBIDDEN_READONLY_ROLE"
            assert read(cookie.get(path)) == draft
            assert read(cookie.get(path + "/versions/1")) == preview
            with database.begin() as conn:
                assert conn.execute(memberships.update().where(*match).values(role="member")).rowcount == 1
            assert read(cookie.get(PROJECT_URL)) == {**legacy, "member_role": "member"}
            assert read(cookie.put(path, json=changes))["revision"] == 2
            with database.begin() as conn:
                assert conn.execute(memberships.update().where(*match).values(role="admin")).rowcount == 1
            assert read(cookie.get(PROJECT_URL)) == {**legacy, "member_role": "admin"}
            with database.begin() as conn:
                assert conn.execute(memberships.delete().where(*match)).rowcount == 1
            read(cookie.get(PROJECT_URL), 404)
            assert read(cookie.get("/api/v1/projects")) == []
            read(cookie.put(path, json=changes), 404)
    finally:
        app.state.auth_engine.dispose()


def test_publish_and_reopen_exact_basis_after_a_new_draft(api):
    assert read(api.get(SCENARIOS)) == []
    absent = f"{SCENARIOS}/{uuid4()}"
    for path in (absent, f"{absent}/versions", f"{absent}/versions/1"):
        read(api.get(path), 404)

    plan_input = plan_body()
    plans = PROJECT_URL + "/assessments"
    plan = read(api.post(plans, json=plan_input), 201)

    draft = read(api.post(SCENARIOS, json=body()), 201)
    path = f"{SCENARIOS}/{draft['id']}"
    versions = path + "/versions"
    assert draft == {**body(), "project_id": PROJECT, "id": draft["id"], "revision": 1}
    assert read(api.get(SCENARIOS)) == [draft]
    assert read(api.get(path)) == draft
    assert read(api.get(versions)) == []
    read(api.get(f"{versions}/1"), 404)

    first = read(api.post(versions, json={"expected_revision": 1}), 201)
    suite = read(api.get(f"{SUITE_URL}/v1"))
    assert first["published_by"] == SUBJECT and first["published_at"].endswith("Z")
    assert first["snapshot"] == {
        **draft,
        "suite_title": suite["title"],
        "rule": suite["rule"],
        "cases": list(reversed(suite["cases"])),
        "sources": suite["sources"][:1],
    }
    assert first["snapshot_sha256"] == snapshot_digest(first["snapshot"])

    new_suite = initial_suite()
    new_suite["title"] = "后续财务题本"
    new_suite["rule"]["version_id"] = "second"
    new_suite["rule"]["criteria"][0]["condition"] = "按新版摘录核对金额与单位"
    for source in new_suite["sources"]:
        source["version_id"] = "second"
    new_suite["sources"][0].update(excerpt("本期收入为 180 万元。"))
    new_suite["cases"][0]["source"]["version_id"] = "second"
    new_suite["cases"][0]["expected"] = "180 万元"
    new_suite = read(api.put(f"{SUITE_URL}/v2", json=new_suite))

    change = body(
        name="核对新版收入", goal="按新版摘录核对收入", suite_version_id="v2", case_ids=["income"]
    )
    second_draft = read(api.put(path, json={**change, "expected_revision": 1}))
    assert second_draft == {**draft, **change, "revision": 2}
    read(api.get(f"{versions}/2"), 404)
    second = read(api.post(versions, json={"expected_revision": 2}), 201)
    assert second["snapshot"] == {
        **second_draft,
        "suite_title": new_suite["title"],
        "rule": new_suite["rule"],
        "cases": new_suite["cases"][:1],
        "sources": new_suite["sources"][:1],
    }
    assert second["snapshot_sha256"] == snapshot_digest(second["snapshot"])
    assert second["snapshot_sha256"] != first["snapshot_sha256"]
    assert read(api.get(versions)) == [
        {key: value for key, value in item.items() if key != "snapshot"} for item in (second, first)
    ]
    assert read(api.post(versions, json={"expected_revision": 1}), 201) == first

    app = create_app()
    try:
        with TestClient(app) as reopened:
            reopened.auth = api.auth
            assert read(reopened.get(f"{versions}/1")) == first
            assert read(reopened.get(f"{versions}/2")) == second
            assert read(reopened.get(f"{plans}/{plan_input['id']}")) == plan
    finally:
        app.state.auth_engine.dispose()


def test_invalid_references_and_publication_input_leave_no_changes(api, database):
    enroll(database, enrollment(OTHER, SUBJECT))
    other_suite = initial_suite()
    other_suite["cases"][0]["id"] = "foreign-case"
    read(api.put(f"{OTHER_URL}/suites/foreign/versions/v2", json=other_suite))
    missing = read(api.post(SCENARIOS, json=body(suite_version_id="missing")), 404)
    for request in (
        body(suite_id="foreign", suite_version_id="v2", case_ids=["foreign-case"]),
        body(case_ids=["foreign-case"]),
    ):
        assert read(api.post(SCENARIOS, json=request), 404) == missing
    for request in (
        body(case_ids=[]),
        body(case_ids=["income", "income"]),
        body(name="   "),
        body(goal="\x00"),
        body(project_id=OTHER),
    ):
        assert api.post(SCENARIOS, json=request).status_code == 422
    assert read(api.get(SCENARIOS)) == []

    draft = read(api.post(SCENARIOS, json=body()), 201)
    path = f"{SCENARIOS}/{draft['id']}"
    versions = path + "/versions"
    assert read(api.put(path, json=body(expected_revision=1, case_ids=["foreign-case"])), 404)
    for request in (
        {"expected_revision": "1"},
        {"expected_revision": True},
        {"expected_revision": 0},
        {"expected_revision": 2**31},
        {"expected_revision": 1, "published_by": "claimed-publisher"},
    ):
        assert api.post(versions, json=request).status_code == 422
    assert api.get(f"{versions}/0").status_code == 422
    assert api.get(f"{versions}/2147483648").status_code == 422
    assert read(api.get(path)) == draft
    assert read(api.get(versions)) == []


def test_only_one_edit_wins_and_concurrent_publications_replay(api):
    draft = read(api.post(SCENARIOS, json=body()), 201)
    path = f"{SCENARIOS}/{draft['id']}"
    versions = path + "/versions"

    def race(method, url, variants):
        barrier = Barrier(len(variants))

        def send(request):
            with TestClient(api.app) as client:
                barrier.wait(timeout=10)
                result = client.request(method, url, json=request, auth=api.auth)
                return result.status_code, result.json()

        with ThreadPoolExecutor(max_workers=len(variants)) as pool:
            return sorted(pool.map(send, variants), key=lambda result: result[0])

    edits = [body(name=name, expected_revision=1) for name in ("编辑甲", "编辑乙")]
    (won, updated), (lost, conflict) = race("PUT", path, edits)
    assert (won, lost) == (200, 409)
    assert conflict["code"] == "SCENARIO_REVISION_CONFLICT"
    assert updated["revision"] == 2 and updated["name"] in {item["name"] for item in edits}
    assert read(api.get(path)) == updated
    assert read(api.post(versions, json={"expected_revision": 1}), 409) == conflict
    assert read(api.get(versions)) == []

    receipts = race("POST", versions, [{"expected_revision": 2}] * 4)
    status, receipt = receipts[0]
    assert status == 201 and receipts == [(201, receipt)] * 4
    assert receipt["version"] == 2 and receipt["snapshot"]["name"] == updated["name"]
    assert read(api.get(f"{versions}/2")) == receipt
    assert len(read(api.get(versions))) == 1


def test_project_roles_and_server_publisher(api, database):
    draft = read(api.post(SCENARIOS, json=body()), 201)
    path = f"{SCENARIOS}/{draft['id']}"
    versions = path + "/versions"
    first = read(api.post(versions, json={"expected_revision": 1}), 201)
    read_paths = (SCENARIOS, path, versions, f"{versions}/1")
    writes = (
        ("POST", SCENARIOS, body()),
        ("PUT", path, body(expected_revision=1, goal="复核用途")),
        ("POST", versions, {"expected_revision": 1}),
    )
    with TestClient(api.app) as member:
        for url in read_paths:
            read(member.get(url), 401)
        for method, url, payload in writes:
            read(member.request(method, url, json=payload), 401)

        subject = read(member.post("/api/v1/auth/register", json=account()), 201)["subject"]
        enroll(database, enrollment(OTHER, subject))
        assert read(member.get(f"{OTHER_URL}/scenarios")) == []
        for url in read_paths:
            denied = read(member.get(url), 404)
            assert draft["name"] not in denied["detail"]
        for method, url, payload in writes:
            read(member.request(method, url, json=payload), 404)
        for url in read_paths[1:]:
            read(member.get(url.replace(PROJECT_URL, OTHER_URL)), 404)
        read(member.put(path.replace(PROJECT_URL, OTHER_URL), json=body(expected_revision=1)), 404)

        with database.begin() as conn:
            conn.execute(
                memberships.insert().values(project_id=PROJECT, subject=subject, role="readonly")
            )
        for url in read_paths:
            assert read(member.get(url)) == read(api.get(url))
        for method, url, payload in writes:
            denied = read(member.request(method, url, json=payload), 403)
            assert denied["code"] == "FORBIDDEN_READONLY_ROLE"

        with database.begin() as conn:
            conn.execute(
                memberships.update()
                .filter_by(project_id=PROJECT, subject=subject)
                .values(role="member")
            )
        read(member.put(path, json=writes[1][2]))
        publication = {"expected_revision": 2}
        read(member.post(versions, json=publication, headers={"sec-fetch-site": "cross-site"}), 403)
        second = read(member.post(versions, json=publication), 201)
        assert second["published_by"] == subject
        assert read(member.post(versions, json={"expected_revision": 1}), 201) == first


def test_saved_snapshot_digest_is_checked_on_read_and_replay(api, database):
    draft = read(api.post(SCENARIOS, json=body()), 201)
    versions = f"{SCENARIOS}/{draft['id']}/versions"
    publication = {"expected_revision": 1}
    receipt = read(api.post(versions, json=publication), 201)
    tampered = {**receipt["snapshot"], "goal": "存储内容损坏"}
    with database.begin() as conn:
        conn.execute(
            scenario_versions.update()
            .where(scenario_versions.c.scenario_id == UUID(draft["id"]))
            .values(snapshot=tampered)
        )
    assert read(api.get(f"{versions}/1"), 503) == read(api.post(versions, json=publication), 503)
