from fastapi.testclient import TestClient

from kei_hub.api.app import create_app
from kei_hub.api.projects import DB_URL, OPERATOR, PASSWORD


def test_site_health_remains_available_without_registry(monkeypatch):
    for setting in (DB_URL, OPERATOR, PASSWORD):
        monkeypatch.delenv(setting, raising=False)
    with TestClient(create_app()) as client:
        assert client.get("/api/v1/health").status_code == 200
        assert client.get("/api/v1/projects").status_code == 503


def test_project_auth_rejects_invalid_caller_before_database(monkeypatch):
    monkeypatch.setenv(DB_URL, "postgresql+psycopg://example@127.0.0.1:1/registry_test")
    monkeypatch.setenv(OPERATOR, "local-operator")
    monkeypatch.setenv(PASSWORD, "test-only-secret-1234")
    app = create_app()
    try:
        with TestClient(app) as client:
            anonymous = client.get("/api/v1/projects")
            incorrect = client.get(
                "/api/v1/projects/tradeagent", auth=("local-operator", "incorrect")
            )
            background = client.get(
                "/api/v1/projects", headers={"Sec-Fetch-Dest": "empty"}
            )
            sign_in = client.get(
                "/registry-access", headers={"Sec-Fetch-Dest": "document"}
            )
        assert anonymous.status_code == incorrect.status_code == 401
        assert anonymous.headers["www-authenticate"] == 'Basic realm="KEI Fabric"'
        assert background.status_code == 403
        assert "www-authenticate" not in background.headers
        assert sign_in.status_code == 401
        assert sign_in.headers["www-authenticate"] == anonymous.headers["www-authenticate"]
        assert "test-only-secret-1234" not in incorrect.text
    finally:
        app.state.project_registry.engine.dispose()
