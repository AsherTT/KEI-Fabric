"""Serve the API and the compiled Home/Portal from one origin."""

import os
from pathlib import Path
from typing import Literal

from fastapi import FastAPI, HTTPException
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel

from kei_hub.api.auth import router as auth_router
from kei_hub.api.experiments import router as experiments_router
from kei_hub.api.projects import CodedError, coded_error_response, configure_registry
from kei_hub.api.projects import router as projects_router
from kei_hub.api.runs import router as runs_router


class Health(BaseModel):
    service: Literal["kei-fabric"] = "kei-fabric"
    status: Literal["ok"] = "ok"


def create_app(web_dir: Path | None = None) -> FastAPI:
    api = FastAPI(title="KEI Fabric", version="0.1.0", docs_url=None, redoc_url=None)
    configure_registry(api)
    api.add_exception_handler(CodedError, coded_error_response)
    api.include_router(auth_router)
    api.include_router(projects_router)
    api.include_router(runs_router)
    api.include_router(experiments_router)
    root = web_dir or Path(
        os.environ.get("KEI_HUB_WEB_DIR", Path(__file__).resolve().parents[4] / "frontend" / "dist")
    )
    assets = root / "assets"

    @api.get("/api/v1/health", response_model=Health, operation_id="getHealth")
    def health() -> Health:
        return Health()

    if assets.is_dir():
        api.mount("/assets", StaticFiles(directory=assets), name="assets")

    @api.get("/", include_in_schema=False)
    @api.get("/login", include_in_schema=False)
    @api.get("/register", include_in_schema=False)
    @api.get("/portal", include_in_schema=False)
    @api.get("/portal/{route:path}", include_in_schema=False)
    def page(route: str = "") -> FileResponse:
        if Path(route).suffix:
            raise HTTPException(404)
        index = root / "index.html"
        if not index.is_file():
            raise HTTPException(503, detail="前端尚未构建。")
        return FileResponse(index, media_type="text/html", headers={"Cache-Control": "no-cache"})

    return api


app = create_app()
