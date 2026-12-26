"""Same-origin access to the local operator's permitted project registry."""

import os
import secrets
from contextlib import contextmanager
from dataclasses import dataclass
from typing import Annotated

from fastapi import APIRouter, Depends, FastAPI, HTTPException, Query, Request, Response
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse, RedirectResponse
from fastapi.routing import APIRoute
from fastapi.security import APIKeyCookie, HTTPBasic, HTTPBasicCredentials
from pydantic import BaseModel
from sqlalchemy import create_engine, func, literal_column, select
from sqlalchemy.engine import Connection, Engine, make_url
from sqlalchemy.exc import ArgumentError, SQLAlchemyError

from kei_hub.modules.auth import (
    AuthUser,
    issue_session,
    local_user,
    session_lifetime,
    session_user,
    users,
)
from kei_hub.modules.cutover_guard import Writer, guard_policy
from kei_hub.modules.experiments import EvaluationNotFound
from kei_hub.modules.project_connections import (
    ConnectionCheck,
    ConnectionCheckConflict,
    ConnectionCheckRequest,
    ConnectionInputMismatch,
    ConnectionNotFound,
    VersionConnection,
    check_version_connection,
    get_version_connection,
)
from kei_hub.modules.project_settings import (
    ProjectMemberDirectory,
    ProjectMemberItem,
    ProjectSettingsView,
    SettingsConflictError,
    SettingsPermissionError,
    SettingsReferenceNotFound,
    UpdateProjectMemberRoleRequest,
    UpdateProjectSettingsRequest,
    get_project_settings,
    list_project_members,
    update_project_member_role,
    update_project_settings,
)
from kei_hub.modules.projects import (
    Key,
    ProjectDetail,
    ProjectInfo,
    ProjectSort,
    get_project,
    list_projects,
    memberships,
)

DB_URL = "KEI_HUB_DATABASE_URL"
OPERATOR = "KEI_HUB_OPERATOR"
PASSWORD = "KEI_HUB_OPERATOR_PASSWORD"
COOKIE_NAME = "kei_session"
router = APIRouter()
no_store = {"Cache-Control": "no-store"}
Limit = Annotated[int, Query(ge=1, le=100)]
Offset = Annotated[int, Query(ge=0, le=9_223_372_036_854_775_807)]
page_responses = {200: {"headers": {"X-Total-Count": {"schema": {"type": "integer"}}}}}


class ErrorDetail(BaseModel):
    detail: str


class CodedErrorDetail(ErrorDetail):
    code: str


write_responses = {
    403: {"model": CodedErrorDetail | ErrorDetail},
    409: {"model": CodedErrorDetail},
}


class CodedError(HTTPException):
    def __init__(self, status: int, code: str, detail: str, **context):
        super().__init__(status, detail, headers=no_store)
        self.code = code
        self.context = context


async def coded_error_response(request: Request, exc: CodedError) -> JSONResponse:
    return JSONResponse(
        {"code": exc.code, "detail": exc.detail, **exc.context}, exc.status_code, headers=exc.headers
    )


class OptionalBasic(HTTPBasic):
    async def __call__(self, request: Request) -> HTTPBasicCredentials | None:
        try:
            return await super().__call__(request)
        except HTTPException:
            # A malformed alternative credential must not mask a valid session.
            if request.cookies.get(COOKIE_NAME) or request.url.path == "/api/v1/auth/me":
                return None
            raise


basic = OptionalBasic(auto_error=False, realm="KEI Fabric", scheme_name="HTTPBasic")
cookie = APIKeyCookie(name=COOKIE_NAME, auto_error=False, scheme_name="SessionCookie")
Credentials = Annotated[HTTPBasicCredentials | None, Depends(basic)]
SessionToken = Annotated[str | None, Depends(cookie)]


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


def require_project_write(conn: Connection, project_id: str, subject: str) -> None:
    # Read the physical row so a genuine pre-0009 registry can complete a rolling upgrade.
    # A share lock keeps a concurrent revocation ordered with this same write transaction.
    member = (
        conn.execute(
            select(literal_column("*"))
            .select_from(memberships)
            .where(memberships.c.project_id == project_id, memberships.c.subject == subject)
            .with_for_update(read=True)
        )
        .mappings()
        .one_or_none()
    )
    if member is None:
        raise HTTPException(404, "项目不存在或无权访问", headers=no_store)
    if "role" not in member:
        revision = conn.exec_driver_sql("SELECT version_num FROM alembic_version").scalar_one()
        if revision.startswith(tuple(f"{number:04d}_" for number in range(1, 9))):
            return
        raise HTTPException(503, "项目角色资料暂不可用", headers=no_store)
    if member["role"] not in {"admin", "member"}:
        raise CodedError(403, "FORBIDDEN_READONLY_ROLE", "当前项目成员角色为只读，无权执行写入操作")


@contextmanager
def project_transaction(
    operator: Registry, response: Response, write_project=None, *, snapshot=False,
    writer: Writer | None = None, starts_work: bool = False,
):
    response.headers.update(no_store)
    engine = operator.engine
    if snapshot:
        engine = engine.execution_options(isolation_level="REPEATABLE READ")
    with engine.begin() as connection:
        if write_project is not None:
            require_project_write(connection, write_project, operator.subject)
            if writer is not None:
                require_cutover_writer(connection, write_project, writer, starts_work=starts_work)
        yield connection


def require_cutover_writer(conn: Connection, project_id: str, writer: Writer, *, starts_work=False):
    state = guard_policy(conn, project_id, starts_work=starts_work)
    if state.enforce_single_writer and state.authoritative_writer != writer:
        raise CodedError(
            409, "CUTOVER_WRITER_LOCKED",
            f"当前切换模式为 {state.mode}，权威写入方为 {state.authoritative_writer}",
            mode=state.mode, authoritative_writer=state.authoritative_writer,
        )


def configure_registry(app: FastAPI) -> None:
    url = os.environ.get(DB_URL)
    subject = os.environ.get(OPERATOR)
    password = os.environ.get(PASSWORD)
    engine = database_engine(url) if url else None
    app.state.auth_engine = engine
    app.state.project_registry = (
        Registry(engine, subject, password) if engine and subject and password else None
    )


def require_same_origin(request: Request) -> None:
    if request.method in {"GET", "HEAD", "OPTIONS"}:
        return
    origin = request.headers.get("origin")
    expected = f"{request.url.scheme}://{request.url.netloc}"
    if (origin is not None and origin != expected) or request.headers.get("sec-fetch-site") == "cross-site":
        raise HTTPException(403, "请从本站发起请求", headers=no_store)


def secure_cookie(request: Request) -> bool:
    return os.getenv("KEI_HUB_COOKIE_SECURE") == "1" or request.url.scheme == "https"


def set_session_revision_cookie(
    response: Response, request: Request, *, max_age: int | None = None
) -> None:
    # Browser reads use this only to detect changes while /auth/me is in flight.
    effective_max_age = int(session_lifetime().total_seconds()) if max_age is None else max_age
    response.set_cookie(
        "kei_auth_revision", secrets.token_hex(16),
        max_age=effective_max_age,
        samesite="lax", path="/", secure=secure_cookie(request),
    )


def set_session_cookie(response: Response, request: Request, token: str) -> None:
    max_age = int(session_lifetime().total_seconds())
    response.set_cookie(
        COOKIE_NAME, token, max_age=max_age,
        httponly=True, samesite="lax", path="/", secure=secure_cookie(request),
    )
    set_session_revision_cookie(response, request, max_age=max_age)


def cookie_identity(request: Request, token: SessionToken) -> AuthUser | None:
    if not token:
        return None
    engine = request.app.state.auth_engine
    if engine is None:
        raise HTTPException(503, "账号服务暂不可用", headers=no_store)
    try:
        with engine.begin() as conn:
            return session_user(conn, token)
    except SQLAlchemyError:
        raise HTTPException(503, "账号服务暂不可用", headers=no_store) from None


CookieUser = Annotated[AuthUser | None, Depends(cookie_identity)]


def _pre_account_schema(conn: Connection) -> bool:
    if conn.scalar(select(func.to_regclass("users"))) is not None:
        return False
    # Only a registry genuinely predating 0008 can authorize without its account table.
    revision = conn.exec_driver_sql("SELECT version_num FROM alembic_version").scalar_one()
    return revision.startswith(("0001_", "0002_", "0003_", "0004_", "0005_", "0006_", "0007_"))


def basic_registry(request: Request, credentials: Credentials, user: CookieUser) -> Registry | None:
    registry = request.app.state.project_registry
    if user is not None or registry is None or credentials is None:
        return None
    subject_ok = secrets.compare_digest(credentials.username.encode(), registry.subject.encode())
    password_ok = secrets.compare_digest(credentials.password.encode(), registry.password.encode())
    if not (subject_ok and password_ok):
        return None
    try:
        with registry.engine.connect() as conn:
            if _pre_account_schema(conn):
                return registry
            active = conn.scalar(
                select(users.c.is_active).where(users.c.subject == registry.subject)
            )
            return None if active is False else registry
    except SQLAlchemyError:
        raise HTTPException(503, "账号服务暂不可用", headers=no_store) from None


BasicRegistry = Annotated[Registry | None, Depends(basic_registry)]


def _resolve_operator(
    request: Request, user: CookieUser, registry: BasicRegistry, background_status: int
) -> Registry:
    if user:
        require_same_origin(request)
        return Registry(request.app.state.auth_engine, user.subject, "")
    if registry is not None:
        return registry
    if request.app.state.auth_engine is None:
        raise HTTPException(503, "项目登记服务暂不可用", headers=no_store)
    detail = "请验证本地操作者身份"
    # Let background browser requests finish so the page can show the sign-in link.
    if request.headers.get("sec-fetch-dest") == "empty":
        raise HTTPException(background_status, detail, headers=no_store)
    raise HTTPException(
        401,
        detail,
        headers={"WWW-Authenticate": 'Basic realm="KEI Fabric"', **no_store},
    )


def require_operator(request: Request, user: CookieUser, registry: BasicRegistry) -> Registry:
    return _resolve_operator(request, user, registry, 403)


def require_assessment_operator(
    request: Request, user: CookieUser, registry: BasicRegistry
) -> Registry:
    return _resolve_operator(request, user, registry, 401)


Operator = Annotated[Registry, Depends(require_operator)]
AssessmentOperator = Annotated[Registry, Depends(require_assessment_operator)]


@router.get("/registry-access", include_in_schema=False)
def registry_access(request: Request, operator: Operator) -> RedirectResponse:
    redirect = RedirectResponse("/portal/catalog", status_code=303, headers=no_store)
    navigation = request.headers.get(
        "sec-fetch-dest"
    ) == "document" or "text/html" in request.headers.get("accept", "")
    if operator.password and navigation:
        # Convert an explicit native sign-in into a revocable session for the SPA.
        try:
            with operator.engine.begin() as conn:
                if _pre_account_schema(conn):
                    return redirect
                user = local_user(conn, operator.subject, operator.password, "cookie")
                if user is None:
                    raise HTTPException(403, "本地操作者账号不可用", headers=no_store)
                token = issue_session(conn, user.id)
            set_session_cookie(redirect, request, token)
        except SQLAlchemyError:
            raise HTTPException(503, "账号服务暂不可用", headers=no_store) from None
    return redirect


@router.get(
    "/api/v1/projects",
    response_model=list[ProjectInfo],
    operation_id="listProjects",
    responses=page_responses,
)
def project_list(
    operator: Operator,
    response: Response,
    limit: Limit | None = None,
    offset: Offset = 0,
    sort: ProjectSort = "id",
):
    try:
        with project_transaction(operator, response, snapshot=True) as connection:
            items, total = list_projects(
                connection, operator.subject, limit, offset, sort, with_total=True
            )
            response.headers["X-Total-Count"] = str(total)
            return items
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


class ConnectionRoute(APIRoute):
    def get_route_handler(self):
        handler = super().get_route_handler()

        async def checked(request: Request) -> Response:
            try:
                return await handler(request)
            except RequestValidationError:
                # A malformed client input can contain connection secrets.
                raise HTTPException(422, "连接检查参数无效", headers=no_store) from None

        return checked


connection_router = APIRouter(route_class=ConnectionRoute)
version_path = "/api/v1/projects/{project_id}/agents/{agent_id}/versions/{version_id}"
connection_responses = {code: {"model": ErrorDetail} for code in (401, 403, 404, 422, 503)}


@connection_router.get(
    version_path + "/connection", operation_id="getVersionConnection", responses=connection_responses,
)
def version_connection(
    project_id: Key, agent_id: Key, version_id: Key, operator: Operator, response: Response,
) -> VersionConnection:
    try:
        with project_transaction(operator, response, snapshot=True) as connection:
            return get_version_connection(connection, operator.subject, project_id, agent_id, version_id)
    except ConnectionNotFound:
        raise HTTPException(404, "Agent 版本不存在或无权访问", headers=no_store) from None
    except SQLAlchemyError:
        raise HTTPException(503, "连接检查服务暂不可用", headers=no_store) from None


@connection_router.post(
    version_path + "/connection-checks", operation_id="checkVersionConnection",
    responses={**connection_responses, **write_responses},
)
def version_connection_check(
    project_id: Key, agent_id: Key, version_id: Key, body: ConnectionCheckRequest,
    operator: Operator, response: Response,
) -> ConnectionCheck:
    try:
        with project_transaction(operator, response, project_id) as connection:
            return check_version_connection(
                connection, operator.subject, project_id, agent_id, version_id, body,
            )
    except ConnectionNotFound:
        raise HTTPException(404, "Agent 版本不存在或无权访问", headers=no_store) from None
    except ConnectionInputMismatch:
        raise CodedError(409, "CONNECTION_INPUT_MISMATCH", "环境或构建与此版本的登记不符") from None
    except ConnectionCheckConflict:
        raise CodedError(409, "CONNECTION_CHECK_CONFLICT", "此项目的检查 ID 已用于其他输入") from None
    except SQLAlchemyError:
        raise HTTPException(503, "连接检查服务暂不可用", headers=no_store) from None


router.include_router(connection_router)

settings_responses = {
    401: {"model": ErrorDetail},
    403: {"model": CodedErrorDetail | ErrorDetail},
    404: {"model": ErrorDetail},
    409: {"model": CodedErrorDetail},
    503: {"model": ErrorDetail},
}


@router.get(
    "/api/v1/projects/{project_id}/settings",
    operation_id="getProjectSettings",
    responses=settings_responses,
)
def read_project_settings(
    project_id: Key,
    operator: AssessmentOperator,
    response: Response,
) -> ProjectSettingsView:
    try:
        with project_transaction(operator, response, snapshot=True) as connection:
            return get_project_settings(connection, operator.subject, project_id)
    except EvaluationNotFound:
        raise HTTPException(404, "项目不存在或无权访问", headers=no_store) from None
    except SQLAlchemyError:
        raise HTTPException(503, "项目设置服务暂不可用", headers=no_store) from None


@router.put(
    "/api/v1/projects/{project_id}/settings",
    operation_id="updateProjectSettings",
    responses={**settings_responses, 422: {"model": ErrorDetail}},
)
def write_project_settings(
    project_id: Key,
    body: UpdateProjectSettingsRequest,
    operator: AssessmentOperator,
    response: Response,
) -> ProjectSettingsView:
    try:
        with project_transaction(operator, response) as connection:
            return update_project_settings(connection, operator.subject, project_id, body)
    except EvaluationNotFound:
        raise HTTPException(404, "项目不存在或无权访问", headers=no_store) from None
    except SettingsReferenceNotFound as exc:
        raise HTTPException(404, str(exc), headers=no_store) from None
    except SettingsPermissionError as exc:
        raise CodedError(403, exc.code, exc.detail) from None
    except SettingsConflictError as exc:
        raise CodedError(409, exc.code, exc.detail) from None
    except SQLAlchemyError:
        raise HTTPException(503, "项目设置服务暂不可用", headers=no_store) from None


@router.get(
    "/api/v1/projects/{project_id}/members",
    operation_id="listProjectMembers",
    responses=settings_responses,
)
def read_project_members(
    project_id: Key,
    operator: AssessmentOperator,
    response: Response,
) -> ProjectMemberDirectory:
    try:
        with project_transaction(operator, response, snapshot=True) as connection:
            return list_project_members(connection, operator.subject, project_id)
    except EvaluationNotFound:
        raise HTTPException(404, "项目不存在或无权访问", headers=no_store) from None
    except SQLAlchemyError:
        raise HTTPException(503, "项目成员服务暂不可用", headers=no_store) from None


@router.put(
    "/api/v1/projects/{project_id}/members/{member_subject}",
    operation_id="updateProjectMemberRole",
    responses={**settings_responses, 422: {"model": ErrorDetail}},
)
def write_project_member_role(
    project_id: Key,
    member_subject: Key,
    body: UpdateProjectMemberRoleRequest,
    operator: AssessmentOperator,
    response: Response,
) -> ProjectMemberItem:
    try:
        with project_transaction(operator, response) as connection:
            return update_project_member_role(
                connection, operator.subject, project_id, member_subject, body
            )
    except EvaluationNotFound:
        raise HTTPException(404, "项目不存在或无权访问", headers=no_store) from None
    except SettingsReferenceNotFound as exc:
        raise HTTPException(404, str(exc), headers=no_store) from None
    except SettingsPermissionError as exc:
        raise CodedError(403, exc.code, exc.detail) from None
    except SettingsConflictError as exc:
        raise CodedError(409, exc.code, exc.detail) from None
    except SQLAlchemyError:
        raise HTTPException(503, "项目成员服务暂不可用", headers=no_store) from None
