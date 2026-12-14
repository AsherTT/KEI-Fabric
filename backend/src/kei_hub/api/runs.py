"""Submit and inspect project-scoped evaluation runs."""

from contextlib import contextmanager
from uuid import UUID

from fastapi import APIRouter, HTTPException, Response
from sqlalchemy.exc import SQLAlchemyError

from kei_hub.api.projects import (
    CodedError,
    Limit,
    Offset,
    Operator,
    Registry,
    no_store,
    page_responses,
    project_transaction,
    write_responses,
)
from kei_hub.modules.experiments import ManifestIntegrityError
from kei_hub.modules.projects import Key
from kei_hub.modules.run_queue import (
    RUN_HISTORY_LIMIT,
    RunNotFound,
    RunRecord,
    RunSort,
    RunSummary,
    RunUnavailable,
    RunView,
    Submission,
    SubmissionConflict,
    cancel,
    get_run,
    get_run_record,
    list_runs,
    submit,
)

router = APIRouter(prefix="/api/v1/projects/{project_id}/runs")


@contextmanager
def _transaction(
    operator: Registry, response: Response, write_project=None, *, snapshot=False, starts_work=False,
):
    try:
        with project_transaction(
            operator, response, write_project, snapshot=snapshot, writer="legacy",
            starts_work=starts_work,
        ) as connection:
            yield connection
    except RunNotFound:
        raise HTTPException(404, "运行或版本不存在或无权访问", headers=no_store) from None
    except RunUnavailable:
        raise CodedError(409, "RUN_UNAVAILABLE", "此版本未登记本地测试入口") from None
    except SubmissionConflict:
        raise CodedError(409, "IDEMPOTENCY_CONFLICT", "同一提交键已用于不同输入或版本") from None
    except (SQLAlchemyError, ManifestIntegrityError):
        raise HTTPException(503, "运行服务暂不可用", headers=no_store) from None


@router.post(
    "", response_model=RunView, status_code=202, operation_id="submitRun", responses=write_responses
)
def submit_run(
    project_id: Key, body: Submission, operator: Operator, response: Response
) -> RunView:
    with _transaction(operator, response, project_id, starts_work=True) as connection:
        return submit(connection, operator.subject, project_id, body)


@router.get("", response_model=list[RunSummary], operation_id="listRuns", responses=page_responses)
def run_history(
    project_id: Key,
    operator: Operator,
    response: Response,
    limit: Limit = RUN_HISTORY_LIMIT,
    offset: Offset = 0,
    sort: RunSort = "-created_at",
) -> list[RunSummary]:
    with _transaction(operator, response, snapshot=True) as connection:
        items, total = list_runs(
            connection, operator.subject, project_id, limit, offset, sort, with_total=True
        )
        response.headers["X-Total-Count"] = str(total)
        return items


@router.get("/{run_id}", response_model=RunView, operation_id="getRun")
def read_run(project_id: Key, run_id: UUID, operator: Operator, response: Response) -> RunView:
    with _transaction(operator, response) as connection:
        return get_run(connection, operator.subject, project_id, run_id)


@router.get("/{run_id}/record", response_model=RunRecord, operation_id="getRunRecord")
def run_record(project_id: Key, run_id: UUID, operator: Operator, response: Response) -> RunRecord:
    with _transaction(operator, response) as connection:
        return get_run_record(connection, operator.subject, project_id, run_id)


@router.post(
    "/{run_id}/cancel", response_model=RunView, operation_id="cancelRun", responses=write_responses
)
def cancel_run(project_id: Key, run_id: UUID, operator: Operator, response: Response) -> RunView:
    with _transaction(operator, response, project_id) as connection:
        return cancel(connection, operator.subject, project_id, run_id)
