"""Serve the API and the compiled Home/Portal from one origin."""

import os
from pathlib import Path
from typing import Literal

from fastapi import FastAPI, HTTPException
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel

from kei_hub.api.assessment_runs import router as assessment_runs_router
from kei_hub.api.assessment_tools import router as assessment_tools_router
from kei_hub.api.assessment_trials import router as assessment_trials_router
from kei_hub.api.auth import router as auth_router
from kei_hub.api.calibration import router as calibration_router
from kei_hub.api.case_candidates import router as case_candidates_router
from kei_hub.api.configuration_trials import router as configuration_trials_router
from kei_hub.api.cutover import router as cutover_router
from kei_hub.api.experiments import router as experiments_router
from kei_hub.api.operations import router as operations_router
from kei_hub.api.project_overview import router as project_overview_router
from kei_hub.api.projects import CodedError, coded_error_response, configure_registry
from kei_hub.api.projects import router as projects_router
from kei_hub.api.quality_workspace import router as quality_workspace_router
from kei_hub.api.runs import router as runs_router
from kei_hub.api.scenario_comparisons import router as scenario_comparisons_router
from kei_hub.api.scenario_library import router as scenario_library_router
from kei_hub.api.scenario_reports import router as scenario_reports_router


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
    api.include_router(assessment_runs_router)
    api.include_router(assessment_tools_router)
    api.include_router(assessment_trials_router)
    api.include_router(scenario_library_router)
    api.include_router(scenario_reports_router)
    api.include_router(scenario_comparisons_router)
    api.include_router(project_overview_router)
    api.include_router(quality_workspace_router)
    api.include_router(calibration_router)
    api.include_router(case_candidates_router)
    api.include_router(configuration_trials_router)
    api.include_router(operations_router)
    api.include_router(cutover_router)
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
