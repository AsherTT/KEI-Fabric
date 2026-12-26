"""Serve the project review and retest workspace to the active Web session."""

from contextlib import contextmanager
from typing import Annotated, Literal
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Query, Request, Response
from fastapi.exceptions import RequestValidationError
from fastapi.routing import APIRoute
from pydantic import PositiveInt, ValidationError
from sqlalchemy import func, select
from sqlalchemy.exc import SQLAlchemyError

from kei_hub.api.auth import auth_engine
from kei_hub.api.project_overview import analysis_cursor, review_result_ref
from kei_hub.api.projects import (
    CodedError,
    CodedErrorDetail,
    ErrorDetail,
    SessionToken,
    no_store,
    require_same_origin,
)
from kei_hub.modules.analysis_reports import AnalysisCursor, ReportDirectory
from kei_hub.modules.assessment_runs import EvidenceId
from kei_hub.modules.auth import sessions, token_hash, users
from kei_hub.modules.experiments import EvaluationNotFound, ManifestIntegrityError
from kei_hub.modules.issues import QualityActionConflict
from kei_hub.modules.projects import Digest, EnrollmentConflict, Key
from kei_hub.modules.retest_workspace import (
    IssueDetail,
    IssueDirectory,
    LocalRetestSubmission,
    RetestDirectory,
    SourceKind,
    WorkspaceRetestDetail,
    list_workspace_issues,
    save_local_retest,
    workspace_issue,
    workspace_retest,
    workspace_retest_history,
    workspace_retest_reports,
)
from kei_hub.modules.review_actions import (
    ReviewActionConflict,
    ReviewActionReceipt,
    ReviewActionsUnavailable,
    ReviewMutation,
    action_table_ready,
    record_review_action,
)
from kei_hub.modules.review_evidence import ReviewResult
from kei_hub.modules.review_facts import review_role
from kei_hub.modules.review_workspace import (
    WorkspaceReviewDetail,
    WorkspaceReviewPage,
    list_workspace_reviews,
    workspace_review_detail,
)
from kei_hub.modules.scenario_comparison_evidence import ComparisonSourceConflict


class WorkspaceRoute(APIRoute):
    def get_route_handler(self):
        handler = super().get_route_handler()

        async def checked(request: Request) -> Response:
            require_same_origin(request)
            try:
                result = await handler(request)
            except RequestValidationError:
                raise HTTPException(422, "请检查工作区请求", headers=no_store) from None
            result.headers.update(no_store)
            return result

        return checked


router = APIRouter(
    prefix="/api/v1/projects/{project_id}/quality",
    route_class=WorkspaceRoute,
    responses={
        401: {"model": ErrorDetail}, 403: {"model": ErrorDetail}, 404: {"model": ErrorDetail},
        409: {"model": CodedErrorDetail}, 422: {"model": ErrorDetail}, 503: {"model": CodedErrorDetail},
    },
)


@contextmanager
def workspace_transaction(request, token, *, writing=False):
    if not token:
        raise HTTPException(401, "请登录工作区", headers=no_store)
    engine = auth_engine(request).execution_options(isolation_level="READ COMMITTED" if writing else "REPEATABLE READ")
    try:
        with engine.begin() as conn:
            conn.exec_driver_sql("SET LOCAL lock_timeout TO '4s'")
            fingerprint = token_hash(token)
            identity = select(users.c.subject).join(sessions, sessions.c.user_id == users.c.id).where(
                sessions.c.token_hash == fingerprint, sessions.c.revoked_at.is_(None),
                sessions.c.expires_at > func.clock_timestamp(), users.c.is_active,
            )
            # Reads authorize and resolve evidence in one snapshot. Locking auth_sessions
            # in that snapshot would turn concurrent /auth/me last_seen updates into 503s.
            if writing:
                identity = identity.with_for_update(read=True, of=(users, sessions))
            subject = conn.scalar(identity)
            if subject is None:
                raise HTTPException(401, "请登录工作区", headers=no_store)
            yield conn, subject
            if writing and not conn.scalar(select(sessions.c.expires_at > func.clock_timestamp()).where(
                sessions.c.token_hash == fingerprint,
            )):
                raise HTTPException(401, "请登录工作区", headers=no_store)
    except EvaluationNotFound:
        raise HTTPException(404, "未找到有权访问的记录", headers=no_store) from None
    except ReviewActionConflict as exc:
        raise CodedError(409, str(exc), "当前复核状态或请求已变化，请重新核对") from None
    except (EnrollmentConflict, QualityActionConflict, ComparisonSourceConflict):
        raise CodedError(409, "RETEST_SOURCE_CONFLICT", "请核对复测请求、原错与正常对照的冻结来源") from None
    except ReviewActionsUnavailable:
        raise CodedError(503, "REVIEW_ACTIONS_UNAVAILABLE", "人工复核写入暂不可用") from None
    except (ManifestIntegrityError, ValidationError):
        raise CodedError(503, "QUALITY_INTEGRITY_ERROR", "已登记的依据或历史无法对账") from None
    except SQLAlchemyError:
        raise CodedError(503, "QUALITY_UNAVAILABLE", "工作区暂不可用，请重新读取") from None


def review_result_scope(result: Annotated[str | None, Query(max_length=198)] = None):
    return review_result_ref(result) if result else None


@router.get("/reviews", operation_id="listWorkspaceReviews")
def list_reviews(
    project_id: Key, request: Request, token: SessionToken,
    result: Annotated[ReviewResult | None, Depends(review_result_scope)],
    after: Annotated[AnalysisCursor | None, Depends(analysis_cursor)], case_id: Key | None = None,
    round: PositiveInt | None = None, criterion: Key | None = None, run_id: EvidenceId | None = None,
    search: Annotated[str, Query(max_length=64)] = "", history: bool = False,
    page: Annotated[int, Query(ge=1, le=2147483647)] = 1, page_size: Literal["6", "10"] = "6",
    scope: Digest | None = None, report_id: UUID | None = None, report_sha256: Digest | None = None,
) -> WorkspaceReviewPage:
    if (report_id is None) != (report_sha256 is None):
        raise HTTPException(422, "请提供完整的报告引用", headers=no_store)
    with workspace_transaction(request, token) as (conn, subject):
        role = review_role(conn, project_id, subject)
        return list_workspace_reviews(
            conn, subject, project_id, role, result=result, case_id=case_id, round_=round,
            criterion=criterion, run_id=run_id, search=search.strip(), history=history, page=page,
            page_size=int(page_size), scope=scope, after=after, report_id=report_id, report_sha256=report_sha256,
        )


@router.get("/reviews/{item_id}", operation_id="readWorkspaceReview")
def read_review(
    project_id: Key, item_id: UUID, request: Request, token: SessionToken,
    before_action: PositiveInt | None = None, before_fact: PositiveInt | None = None,
) -> WorkspaceReviewDetail:
    with workspace_transaction(request, token) as (conn, subject):
        role = review_role(conn, project_id, subject)
        return workspace_review_detail(
            conn, subject, project_id, role, item_id, before_action=before_action, before_fact=before_fact,
        )


@router.post("/reviews/{item_id}/actions", operation_id="recordWorkspaceReviewAction")
def record_action(
    project_id: Key, item_id: UUID, body: ReviewMutation, request: Request, token: SessionToken,
) -> ReviewActionReceipt:
    with workspace_transaction(request, token, writing=True) as (conn, subject):
        return record_review_action(conn, subject, project_id, item_id, body)


Cursor = Annotated[AnalysisCursor | None, Depends(analysis_cursor)]


@router.get("/issues", operation_id="listWorkspaceIssues")
def list_issues(
    project_id: Key, request: Request, token: SessionToken, after: Cursor, before: bool = False,
    source: SourceKind | None = None, source_id: EvidenceId | None = None, source_sha: Digest | None = None,
    check: Annotated[str | None, Query(max_length=128)] = None, variant: Key | None = None,
    case_id: Key | None = None, round: PositiveInt | None = None,
) -> IssueDirectory:
    scope = (source, source_id, source_sha)
    if any(scope) and not all(scope):
        raise HTTPException(422, "请提供完整的问题来源", headers=no_store)
    with workspace_transaction(request, token) as (conn, subject):
        review_role(conn, project_id, subject)
        return list_workspace_issues(
            conn, subject, project_id, source=source, source_id=source_id, source_sha=source_sha,
            check=check, variant=variant, case_id=case_id, round_=round, after=after, before=before,
        )


@router.get("/issues/{issue_id}", operation_id="readWorkspaceIssue")
def read_issue(
    project_id: Key, issue_id: UUID, request: Request, token: SessionToken, sha256: Digest | None = None,
) -> IssueDetail:
    with workspace_transaction(request, token) as (conn, subject):
        role = review_role(conn, project_id, subject)
        issue = workspace_issue(conn, subject, project_id, issue_id, role, issue_sha=sha256)
        if issue.can_save and not action_table_ready(conn):
            return issue.model_copy(update={"can_save": False})
        return issue


@router.get("/issues/{issue_id}/retests", operation_id="listWorkspaceRetests")
def list_retests(
    project_id: Key, issue_id: UUID, request: Request, token: SessionToken, after: Cursor,
    before: bool = False, issue_sha: Digest | None = None,
) -> RetestDirectory:
    with workspace_transaction(request, token) as (conn, subject):
        role = review_role(conn, project_id, subject)
        issue = workspace_issue(conn, subject, project_id, issue_id, role, issue_sha=issue_sha)
        return workspace_retest_history(conn, subject, project_id, issue, after=after, before=before)


@router.get("/issues/{issue_id}/sources", operation_id="listWorkspaceRetestSources")
def list_retest_sources(
    project_id: Key, issue_id: UUID, request: Request, token: SessionToken, after: Cursor,
    issue_sha: Digest, control: bool, case_id: Key | None = None, version: Key | None = None, before: bool = False,
) -> ReportDirectory:
    with workspace_transaction(request, token) as (conn, subject):
        role = review_role(conn, project_id, subject)
        issue = workspace_issue(conn, subject, project_id, issue_id, role, issue_sha=issue_sha)
        return workspace_retest_reports(conn, subject, project_id, issue, control=control, case_id=case_id,
                                        version=version, after=after, before=before)


@router.get("/issues/{issue_id}/retests/{retest_id}", operation_id="readWorkspaceRetest")
def read_retest(
    project_id: Key, issue_id: UUID, retest_id: UUID, request: Request, token: SessionToken,
    issue_sha: Digest | None = None, sha256: Digest | None = None,
) -> WorkspaceRetestDetail:
    with workspace_transaction(request, token) as (conn, subject):
        role = review_role(conn, project_id, subject)
        issue = workspace_issue(conn, subject, project_id, issue_id, role, issue_sha=issue_sha)
        return workspace_retest(conn, subject, project_id, issue, retest_id, sha=sha256)


@router.post("/issues/{issue_id}/retests", operation_id="saveWorkspaceRetest")
def save_retest(
    project_id: Key, issue_id: UUID, body: LocalRetestSubmission, request: Request, token: SessionToken,
) -> WorkspaceRetestDetail:
    with workspace_transaction(request, token, writing=True) as (conn, subject):
        if not action_table_ready(conn):
            raise ReviewActionsUnavailable
        return save_local_retest(conn, subject, project_id, issue_id, body)
