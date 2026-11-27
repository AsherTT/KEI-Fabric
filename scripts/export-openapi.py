"""Export the public API contract for frontend type generation."""

import json
from pathlib import Path

from kei_hub.api.app import app

target = Path(__file__).resolve().parents[1] / "frontend" / "openapi.json"
target.write_text(
    json.dumps(app.openapi(), ensure_ascii=False, indent=2) + "\n",
    encoding="utf-8",
    newline="\n",
)
