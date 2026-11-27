"""Submit and inspect project-scoped evaluation runs."""

from contextlib import contextmanager
from uuid import UUID

from fastapi import APIRouter, HTTPException, Response
from sqlalchemy.exc import SQLAlchemyError

from kei_hub.api.projects import Operator, Registry, no_store
from kei_hub.modules.projects import Key
from kei_hub.modules.run_queue import (
    RunNotFound,
    RunRecord,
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
def _transaction(operator: Registry, response: Response):
    response.headers.update(no_store)
    try:
        with operator.engine.begin() as connection:
            yield connection
    except RunNotFound:
        raise HTTPException(404, "运行或版本不存在或无权访问", headers=no_store) from None
    except RunUnavailable:
        raise HTTPException(409, "此版本未登记本地测试入口", headers=no_store) from None
    except SubmissionConflict:
        raise HTTPException(409, "同一提交键已用于不同输入或版本", headers=no_store) from None
    except SQLAlchemyError:
        raise HTTPException(503, "运行服务暂不可用", headers=no_store) from None


@router.post("", response_model=RunView, status_code=202, operation_id="submitRun")
def submit_run(project_id: Key, body: Submission, operator: Operator, response: Response) -> RunView:
    with _transaction(operator, response) as connection:
        return submit(connection, operator.subject, project_id, body)


@router.get("", response_model=list[RunSummary], operation_id="listRuns")
def run_history(project_id: Key, operator: Operator, response: Response) -> list[RunSummary]:
    with _transaction(operator, response) as connection:
        return list_runs(connection, operator.subject, project_id)


@router.get("/{run_id}", response_model=RunView, operation_id="getRun")
def read_run(project_id: Key, run_id: UUID, operator: Operator, response: Response) -> RunView:
    with _transaction(operator, response) as connection:
        return get_run(connection, operator.subject, project_id, run_id)


@router.get("/{run_id}/record", response_model=RunRecord, operation_id="getRunRecord")
def run_record(project_id: Key, run_id: UUID, operator: Operator, response: Response) -> RunRecord:
    with _transaction(operator, response) as connection:
        return get_run_record(connection, operator.subject, project_id, run_id)


@router.post("/{run_id}/cancel", response_model=RunView, operation_id="cancelRun")
def cancel_run(project_id: Key, run_id: UUID, operator: Operator, response: Response) -> RunView:
    with _transaction(operator, response) as connection:
        return cancel(connection, operator.subject, project_id, run_id)
