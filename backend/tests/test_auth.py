import os
import secrets
from concurrent.futures import ThreadPoolExecutor
from datetime import timedelta
from http.cookies import SimpleCookie
from uuid import uuid4

import pytest
import sqlalchemy as sa
from fastapi.testclient import TestClient
from sqlalchemy.engine import make_url
from test_experiments import migrate
from test_run_queue import enrollment

from kei_hub.api.app import create_app
from kei_hub.api.projects import COOKIE_NAME, DB_URL, OPERATOR, PASSWORD, database_engine
from kei_hub.modules.auth import hash_password, sessions, token_hash, users, verify_password
from kei_hub.modules.projects import enroll

PREFIX = "/api/v1/auth"
SUBJECT = "s4-local"


@pytest.fixture(scope="module")
def database():
    dsn = os.getenv("KEI_HUB_S4_TEST_DATABASE_URL")
    if not dsn:
        pytest.skip("需要 S4 隔离 PostgreSQL")
    url = make_url(dsn)
    assert url.host == "127.0.0.1" and url.database == "kei_fabric_s4_test"
    assert url.port and url.port not in {5432, 55432, 55433}
    engine = database_engine(dsn)
    try:
        with pytest.MonkeyPatch.context() as env:
            env.setenv(DB_URL, dsn)
            env.setenv(OPERATOR, SUBJECT)
            env.setenv(PASSWORD, secrets.token_urlsafe(32))
            assert sa.inspect(engine).get_table_names() == []
            migrate("upgrade", "head")
            yield engine
    finally:
        engine.dispose()


@pytest.fixture
def client(database):
    app = create_app()
    try:
        with TestClient(app) as http:
            yield http
    finally:
        app.state.auth_engine.dispose()


def account(**changes):
    return {
        "email": f"{uuid4().hex}@example.org",
        "display_name": " 林致远 ",
        "password": "QuietLab-2026",
        **changes,
    }


def test_migration_round_trip(database):
    migrate("downgrade", "0007_issue_retests")
    tables = sa.inspect(database).get_table_names()
    assert "project_memberships" in tables and not {"users", "auth_sessions"}.intersection(tables)
    assert "submitted_by" not in {
        c["name"] for c in sa.inspect(database).get_columns("evaluation_diagnoses")
    }
    migrate("upgrade", "head")
    migrate("check")
    assert {"users", "auth_sessions"} <= set(sa.inspect(database).get_table_names())


def test_password_format_and_random_salt():
    first, second = (hash_password("十位长度Example") for _ in range(2))
    assert first != second and first.startswith("scrypt$v1$")
    assert verify_password("十位长度Example", first)
    assert not verify_password("十位长度Example!", first)
    assert not verify_password("irrelevant", "invalid")


def test_anonymous_me_and_spa(tmp_path, monkeypatch):
    monkeypatch.delenv(DB_URL, raising=False)
    (tmp_path / "index.html").write_text("SPA", encoding="utf-8")
    with TestClient(create_app(tmp_path)) as http:
        for route in ("/login", "/register"):
            assert http.get(route).text == "SPA"
        me = http.get(PREFIX + "/me")
        assert me.status_code == 200 and me.json() == {"authenticated": False, "user": None}
        assert me.headers["cache-control"] == "no-store"
        assert http.post(PREFIX + "/logout").status_code == 204


def test_register_login_logout_and_storage(client, database, monkeypatch):
    raw = account()
    raw["email"] = "  " + raw["email"].upper() + " "
    created = client.post(PREFIX + "/register", json=raw)
    assert created.status_code == 201
    user = created.json()
    assert set(user) == {"id", "subject", "email", "display_name", "default_role", "auth_method"}
    assert (user["email"], user["display_name"]) == (raw["email"].strip().lower(), "林致远")
    assert (user["default_role"], user["auth_method"]) == ("readonly", "cookie")
    header = created.headers["set-cookie"].lower()
    assert all(
        flag in header
        for flag in ("kei_session=", "httponly", "samesite=lax", "path=/", "max-age=86400")
    )
    assert "secure" not in header and created.headers["cache-control"] == "no-store"
    token = client.cookies[COOKIE_NAME]
    with database.connect() as conn:
        row = (
            conn.execute(sa.select(sessions).where(sessions.c.user_id == user["id"]))
            .mappings()
            .one()
        )
        assert row.token_hash == token_hash(token) and token not in row.values()
        assert row.expires_at - row.created_at == timedelta(hours=24)
        stored = conn.scalar(sa.select(users.c.password_hash).where(users.c.id == user["id"]))
        assert raw["password"] not in stored and verify_password(raw["password"], stored)
    assert client.get(PREFIX + "/me").json() == {"authenticated": True, "user": user}
    duplicate = client.post(PREFIX + "/register", json={**raw, "email": user["email"]})
    assert duplicate.status_code == 409 and duplicate.headers["cache-control"] == "no-store"
    logout = client.post(PREFIX + "/logout")
    assert (
        logout.status_code == 204
        and not logout.content
        and "Max-Age=0" in logout.headers["set-cookie"]
    )
    assert logout.headers["cache-control"] == "no-store"
    assert (
        client.get(PREFIX + "/me", headers={"Cookie": f"{COOKIE_NAME}={token}"}).json()["user"]
        is None
    )
    with database.connect() as conn:
        assert conn.scalar(
            sa.select(sessions.c.revoked_at).where(sessions.c.token_hash == token_hash(token))
        )
    assert client.post(PREFIX + "/logout").status_code == 204

    for email in (user["email"], "missing@example.org"):
        bad = client.post(PREFIX + "/login", json={"email": email, "password": "incorrect"})
        assert bad.status_code == 401 and bad.json()["detail"] == "邮箱或密码不正确"
        assert bad.headers["cache-control"] == "no-store" and "www-authenticate" not in bad.headers
    monkeypatch.setenv("KEI_HUB_COOKIE_SECURE", "1")
    logged = client.post(
        PREFIX + "/login", json={"email": raw["email"], "password": raw["password"]}
    )
    assert logged.status_code == 200 and logged.json() == user
    assert "Secure" in logged.headers["set-cookie"] and client.cookies[COOKIE_NAME] != token


def test_session_revision_changes_without_authorizing_any_request(client):
    credentials = account()
    login = {"email": credentials["email"], "password": credentials["password"]}
    registered = client.post(PREFIX + "/register", json=credentials)
    assert registered.status_code == 201
    cookie = SimpleCookie()
    for header in registered.headers.get_list("set-cookie"):
        cookie.load(header)
    revision = "kei_auth_revision"
    initial = cookie[revision]
    assert not initial["httponly"] and initial["path"] == "/" and initial["samesite"] == "lax"
    assert cookie[COOKIE_NAME]["httponly"]

    assert client.post(PREFIX + "/login", json={**login, "password": "incorrect"}).status_code == 401
    assert client.cookies[revision] == initial.value
    client.cookies.delete(revision)
    assert client.get(PREFIX + "/me").json()["authenticated"]

    logged = client.post(PREFIX + "/login", json=login)
    assert logged.status_code == 200 and logged.json() == registered.json()
    renewed = client.cookies[revision]
    assert renewed != initial.value
    with TestClient(client.app) as visitor:
        visitor.cookies.set(revision, renewed)
        assert not visitor.get(PREFIX + "/me").json()["authenticated"]
    assert client.post(PREFIX + "/logout").status_code == 204
    assert COOKIE_NAME not in client.cookies and client.cookies[revision] != renewed
    assert not client.get(PREFIX + "/me").json()["authenticated"]


@pytest.mark.parametrize(
    "password,accepted",
    [
        ("Ab1!", False),
        ("abcdefghij", False),
        ("ABCDEFGHIJ", False),
        ("A1!😀😀😀", False),
        ("abcdefghA1", True),
        ("abcdefgh1!", True),
        ("abcdefghA!", True),
    ],
)
def test_strength_baseline(client, password, accepted):
    result = client.post(PREFIX + "/register", json=account(password=password))
    assert result.status_code == (201 if accepted else 422)
    assert password not in result.text and result.headers["cache-control"] == "no-store"


def test_account_boundaries_and_operator_aliases(client, database):
    project = "auth-existing"
    enroll(database, enrollment(project, SUBJECT))
    raw = account()
    member = client.post(PREFIX + "/register", json=raw).json()
    operator_password = os.environ[PASSWORD]
    basic = (SUBJECT, operator_password)
    assert client.get("/api/v1/projects", auth=basic).json() == []  # Cookie takes precedence.
    assert client.get(f"/api/v1/projects/{project}").status_code == 404
    assert client.get(f"/api/v1/projects/{project}/runs").status_code == 404
    assert client.get(PREFIX + "/me", headers={"Authorization": "Basic ?"}).json()["user"] == member
    reserved_email = f"{SUBJECT}@kei-fabric.local"
    assert client.post(PREFIX + "/register", json=account(email=reserved_email)).status_code == 409
    for alias in (SUBJECT, reserved_email):
        response = client.post(
            PREFIX + "/login", json={"email": alias, "password": operator_password}
        )
        assert response.status_code == 200 and response.json()["subject"] == SUBJECT
        assert response.json()["email"] == reserved_email
        assert client.get(f"/api/v1/projects/{project}").json()["id"] == project
        assert client.get(PREFIX + "/me").json()["user"]["auth_method"] == "cookie"
    with database.connect() as conn:
        assert len(conn.execute(sa.select(users.c.id).where(users.c.subject == SUBJECT)).all()) == 1
    client.post(PREFIX + "/logout")
    assert client.get(PREFIX + "/me", auth=basic).json()["user"]["auth_method"] == "basic"
    assert client.get("/api/v1/projects", auth=basic).json() == [{"id": project, "name": project}]
    assert client.get("/registry-access", follow_redirects=False, auth=basic).status_code == 303
    assert client.get("/api/v1/projects", headers={"sec-fetch-dest": "empty"}).status_code == 403


def test_expired_or_inactive_sessions_and_basic_fallback(client, database):
    user = client.post(PREFIX + "/register", json=account()).json()
    with database.begin() as conn:
        conn.execute(users.update().where(users.c.id == user["id"]).values(is_active=False))
    assert client.get(PREFIX + "/me").json()["user"] is None
    with database.begin() as conn:
        conn.execute(users.update().where(users.c.id == user["id"]).values(is_active=True))
        conn.execute(
            sessions.update()
            .where(sessions.c.user_id == user["id"])
            .values(expires_at=sa.func.now())
        )
    assert client.get("/api/v1/projects").status_code == 401
    me = client.get(PREFIX + "/me", auth=(SUBJECT, os.environ[PASSWORD]))
    assert me.json()["user"]["subject"] == SUBJECT and me.json()["user"]["auth_method"] == "basic"


def test_disabling_local_operator_denies_cookie_and_basic(database, monkeypatch):
    subject = "auth-disable-check"
    monkeypatch.setenv(OPERATOR, subject)
    password = os.environ[PASSWORD]
    project = "operator-disable-project"
    enroll(database, enrollment(project, subject))
    app = create_app()
    try:
        with TestClient(app) as cookie, TestClient(app) as basic:
            basic.auth = (subject, password)
            project_url = f"/api/v1/projects/{project}"
            navigation = {"Sec-Fetch-Dest": "document"}
            # Legacy project access does not require or provision an account row.
            assert basic.get(project_url).status_code == 200
            with database.connect() as conn:
                assert conn.scalar(sa.select(users.c.id).where(users.c.subject == subject)) is None
            credentials = {"email": subject, "password": password}
            signed_in = cookie.post(PREFIX + "/login", json=credentials)
            assert signed_in.status_code == 200 and signed_in.json()["subject"] == subject
            for http, method in ((cookie, "cookie"), (basic, "basic")):
                assert http.get(PREFIX + "/me").json()["user"]["auth_method"] == method
                assert http.get(project_url).status_code == 200
                assert (
                    http.get(
                        "/registry-access", headers=navigation, follow_redirects=False
                    ).status_code
                    == 303
                )
            basic.cookies.clear()
            with database.begin() as conn:
                changed = conn.execute(
                    users.update().where(users.c.subject == subject).values(is_active=False)
                )
                assert changed.rowcount == 1
            assert cookie.cookies[COOKIE_NAME] and not list(basic.cookies)
            for http in (cookie, basic):
                me = http.get(PREFIX + "/me")
                assert me.status_code == 200 and me.json() == {"authenticated": False, "user": None}
                assert http.get(project_url).status_code == 401
                assert (
                    http.get("/api/v1/projects", headers={"Sec-Fetch-Dest": "empty"}).status_code
                    == 403
                )
                denied = http.get("/registry-access", headers=navigation, follow_redirects=False)
                assert denied.status_code == 401
                assert "location" not in denied.headers and "set-cookie" not in denied.headers
            assert cookie.get(project_url, auth=(subject, password)).status_code == 401
            assert cookie.post(PREFIX + "/login", json=credentials).status_code == 401
    finally:
        app.state.auth_engine.dispose()


def test_concurrent_registration_and_invalid_profile(client):
    raw = account()
    for changes in ({"display_name": " "}, {"email": "broken@@example.org"}):
        response = client.post(PREFIX + "/register", json={**raw, **changes})
        assert response.status_code == 422 and raw["password"] not in response.text

    def attempt(_):
        with TestClient(client.app) as http:
            return http.post(PREFIX + "/register", json=raw).status_code

    with ThreadPoolExecutor(max_workers=2) as pool:
        assert sorted(pool.map(attempt, range(2))) == [201, 409]


def test_cookie_writes_require_same_origin(client):
    client.post(PREFIX + "/register", json=account()).raise_for_status()
    denied = client.post(PREFIX + "/logout", headers={"Origin": "https://other.example"})
    assert denied.status_code == 403 and denied.headers["cache-control"] == "no-store"
    assert client.get(PREFIX + "/me").json()["authenticated"]
    assert (
        client.post(PREFIX + "/logout", headers={"Origin": "http://testserver"}).status_code == 204
    )


def test_configurable_session_ttl_hours(client, database, monkeypatch):
    from kei_hub.modules.auth import DEFAULT_SESSION_TTL_HOURS, SESSION_LIFETIME, session_lifetime

    assert DEFAULT_SESSION_TTL_HOURS == 24
    assert SESSION_LIFETIME == timedelta(hours=24)

    monkeypatch.delenv("KEI_HUB_SESSION_TTL_HOURS", raising=False)
    assert session_lifetime() == timedelta(hours=24)

    for invalid in ("", "   ", "0", "-4", "0.5", "721", "abc", "nan", "inf"):
        monkeypatch.setenv("KEI_HUB_SESSION_TTL_HOURS", invalid)
        assert session_lifetime() == timedelta(hours=24)

    monkeypatch.setenv("KEI_HUB_SESSION_TTL_HOURS", "12.5")
    assert session_lifetime() == timedelta(hours=12.5)

    monkeypatch.setenv("KEI_HUB_SESSION_TTL_HOURS", "48")
    raw = account()
    created = client.post(PREFIX + "/register", json=raw)
    assert created.status_code == 201
    set_cookies = [h.lower() for h in created.headers.get_list("set-cookie")]
    assert any("kei_session=" in h and "max-age=172800" in h for h in set_cookies)
    assert any("kei_auth_revision=" in h and "max-age=172800" in h for h in set_cookies)
    with database.connect() as conn:
        row = (
            conn.execute(sa.select(sessions).where(sessions.c.user_id == created.json()["id"]))
            .mappings()
            .one()
        )
        assert row.expires_at - row.created_at == timedelta(hours=48)
