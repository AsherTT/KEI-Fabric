"""Same-origin account endpoints. Raw session tokens only travel in the Cookie."""

import secrets
from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException, Request, Response
from fastapi.exceptions import RequestValidationError
from fastapi.routing import APIRoute
from pydantic import BaseModel
from sqlalchemy.engine import Engine
from sqlalchemy.exc import SQLAlchemyError

from kei_hub.api.projects import (
    COOKIE_NAME,
    BasicRegistry,
    CodedError,
    CodedErrorDetail,
    CookieUser,
    SessionToken,
    no_store,
    require_same_origin,
    secure_cookie,
    set_session_cookie,
    set_session_revision_cookie,
)
from kei_hub.modules import auth


class AuthRoute(APIRoute):
    def get_route_handler(self):
        handle = super().get_route_handler()

        async def no_store_response(request: Request) -> Response:
            require_same_origin(request)
            try:
                response = await handle(request)
            except RequestValidationError as exc:
                # FastAPI's default 422 includes input values, which can contain passwords.
                field = exc.errors()[0]["loc"][-1]
                message = {
                    "display_name": "姓名须为 2 至 80 字",
                    "email": "请输入有效工作邮箱或账号",
                    "password": "请输入有效密码，注册密码至少 10 位且满足至少三项规则",
                }.get(field, "请检查账号资料")
                raise HTTPException(422, message, headers=no_store) from None
            except SQLAlchemyError:
                raise HTTPException(503, "账号服务暂不可用", headers=no_store) from None
            response.headers.update(no_store)
            return response

        return no_store_response


class AuthError(BaseModel):
    detail: str


router = APIRouter(
    prefix="/api/v1/auth",
    route_class=AuthRoute,
    responses={503: {"model": AuthError}},
)
form_errors = {403: {"model": AuthError}, 422: {"model": AuthError}}


def auth_engine(request: Request) -> Engine:
    if (engine := request.app.state.auth_engine) is None:
        raise HTTPException(503, "账号服务暂不可用", headers=no_store)
    return engine


Database = Annotated[Engine, Depends(auth_engine)]


@router.post(
    "/register",
    operation_id="registerUser",
    status_code=201,
    responses={**form_errors, 409: {"model": CodedErrorDetail}},
)
def register(
    data: auth.RegisterRequest, request: Request, response: Response, engine: Database
) -> auth.AuthUser:
    registry = request.app.state.project_registry
    conflict = CodedError(409, "EMAIL_ALREADY_REGISTERED", "此邮箱已被使用")
    if registry and data.email in (registry.subject.lower(), auth.local_email(registry.subject)):
        raise conflict
    with engine.begin() as conn:
        user = auth.register(conn, data)
        if user is None:
            raise conflict
        token = auth.issue_session(conn, user.id)
    set_session_cookie(response, request, token)
    return user


@router.post(
    "/login", operation_id="loginUser", responses={**form_errors, 401: {"model": AuthError}}
)
def login(
    data: auth.LoginRequest, request: Request, response: Response, engine: Database
) -> auth.AuthUser:
    registry = request.app.state.project_registry
    identifier = data.email.lower()
    password = data.password.get_secret_value()
    with engine.begin() as conn:
        if registry and identifier in (
            registry.subject.lower(),
            auth.local_email(registry.subject),
        ):
            user = (
                auth.local_user(conn, registry.subject, registry.password, "cookie")
                if secrets.compare_digest(password.encode(), registry.password.encode())
                else None
            )
        else:
            user = (
                auth.password_user(conn, identifier, password) if "\0" not in identifier else None
            )
        if user is None:
            raise HTTPException(401, "邮箱或密码不正确", headers=no_store)
        token = auth.issue_session(conn, user.id)
    set_session_cookie(response, request, token)
    return user


@router.post(
    "/logout",
    status_code=204,
    operation_id="logoutUser",
    responses={403: {"model": AuthError}},
    openapi_extra={"security": [{}]},
)
def logout(request: Request, response: Response, token: SessionToken) -> None:
    if token:
        with auth_engine(request).begin() as conn:
            auth.revoke_session(conn, token)
    response.delete_cookie(
        COOKIE_NAME, httponly=True, samesite="lax", path="/", secure=secure_cookie(request)
    )
    # Renew on logout too, including when an older session had no revision cookie.
    set_session_revision_cookie(response, request)


@router.get("/me", operation_id="getCurrentUser", openapi_extra={"security": [{}]})
def me(user: CookieUser, registry: BasicRegistry) -> auth.CurrentUser:
    if registry is not None:
        with registry.engine.begin() as conn:
            user = auth.local_user(conn, registry.subject, registry.password, "basic")
    return auth.CurrentUser(authenticated=user is not None, user=user)
