import json
from pathlib import Path

from kei_hub.api.app import app


def test_frontend_openapi_matches_backend():
    contract = Path(__file__).resolve().parents[2] / "frontend" / "openapi.json"
    assert json.loads(contract.read_text(encoding="utf-8")) == app.openapi()
