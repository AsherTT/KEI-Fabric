"""Same-origin access to the local operator's permitted project registry."""

import os
import secrets
from dataclasses import dataclass
from typing import Annotated

from fastapi import APIRouter, Depends, FastAPI, HTTPException, Request, Response
from fastapi.responses import RedirectResponse
from fastapi.security import HTTPBasic, HTTPBasicCredentials
from sqlalchemy import create_engine
from sqlalchemy.engine import Engine, make_url
from sqlalchemy.exc import ArgumentError, SQLAlchemyError

from kei_hub.modules.projects import Key, ProjectDetail, ProjectInfo, get_project, list_projects

DB_URL = "KEI_HUB_DATABASE_URL"
OPERATOR = "KEI_HUB_OPERATOR"
PASSWORD = "KEI_HUB_OPERATOR_PASSWORD"
basic = HTTPBasic(auto_error=False, realm="KEI Fabric")
router = APIRouter()
no_store = {"Cache-Control": "no-store"}


def database_engine(value: str) -> Engine:
    try:
        url = make_url(value)
        if url.drivername != "postgresql+psycopg" or not url.database:
            raise ValueError
        return create_engine(url, pool_pre_ping=True, hide_parameters=True)
    except (ArgumentError, ValueError):
        raise ValueError("项目数据库需要 PostgreSQL psycopg 连接和数据库名") from None


@dataclass(frozen=True)
class Registry:
    engine: Engine
    subject: str
    password: str


def configure_registry(app: FastAPI) -> None:
    url = os.environ.get(DB_URL)
    subject = os.environ.get(OPERATOR)
    password = os.environ.get(PASSWORD)
    app.state.project_registry = (
        Registry(database_engine(url), subject, password)
        if url and subject and password
        else None
    )


def require_operator(
    request: Request, credentials: Annotated[HTTPBasicCredentials | None, Depends(basic)]
) -> Registry:
    registry = request.app.state.project_registry
    if registry is None:
        raise HTTPException(503, "项目登记服务暂不可用", headers=no_store)
    if credentials is not None:
        subject_ok = secrets.compare_digest(credentials.username.encode(), registry.subject.encode())
        password_ok = secrets.compare_digest(credentials.password.encode(), registry.password.encode())
        if subject_ok and password_ok:
            return registry
    detail = "请验证本地操作者身份"
    # Let background browser requests finish so the page can show the sign-in link.
    if request.headers.get("sec-fetch-dest") == "empty":
        raise HTTPException(403, detail, headers=no_store)
    raise HTTPException(
        401,
        detail,
        headers={"WWW-Authenticate": 'Basic realm="KEI Fabric"', **no_store},
    )


Operator = Annotated[Registry, Depends(require_operator)]


@router.get("/registry-access", include_in_schema=False)
def registry_access(_: Operator) -> RedirectResponse:
    # A root-level protection space lets the browser reuse its native login for API paths.
    return RedirectResponse("/portal/catalog", status_code=303, headers=no_store)


@router.get("/api/v1/projects", response_model=list[ProjectInfo], operation_id="listProjects")
def project_list(operator: Operator, response: Response):
    response.headers.update(no_store)
    try:
        with operator.engine.connect() as connection:
            return list_projects(connection, operator.subject)
    except SQLAlchemyError:
        raise HTTPException(503, "项目登记服务暂不可用", headers=no_store) from None


@router.get(
    "/api/v1/projects/{project_id}", response_model=ProjectDetail,
    response_model_exclude_none=True, operation_id="getProject",
)
def project_detail(project_id: Key, operator: Operator, response: Response):
    response.headers.update(no_store)
    try:
        with operator.engine.connect().execution_options(isolation_level="REPEATABLE READ") as conn:
            detail = get_project(conn, operator.subject, project_id)
    except SQLAlchemyError:
        raise HTTPException(503, "项目登记服务暂不可用", headers=no_store) from None
    if detail is None:
        raise HTTPException(404, "项目不存在或无权访问", headers=no_store)
    return detail
