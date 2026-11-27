from fastapi.testclient import TestClient

from kei_hub.api.app import create_app


def test_health_without_frontend(tmp_path):
    client = TestClient(create_app(tmp_path))
    assert client.get("/api/v1/health").json() == {"service": "kei-fabric", "status": "ok"}
    assert client.get("/").status_code == 503
    assert client.get("/api/v1/unknown").status_code == 404


def test_compiled_routes_and_assets(tmp_path):
    (tmp_path / "index.html").write_text("<html>KEI Fabric</html>", encoding="utf-8")
    assets = tmp_path / "assets"
    assets.mkdir()
    (assets / "web.js").write_text("const ready = true", encoding="utf-8")
    client = TestClient(create_app(tmp_path))
    for path in ("/", "/portal", "/portal/overview"):
        response = client.get(path)
        assert response.status_code == 200
        assert response.text == "<html>KEI Fabric</html>"
    assert client.get("/assets/web.js").status_code == 200
    for path in ("/api/v1/missing", "/assets/missing.js", "/portal/oops.js", "/missing"):
        assert client.get(path).status_code == 404
