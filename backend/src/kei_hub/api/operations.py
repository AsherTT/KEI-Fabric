"""Project operations readback, authorized patrols and comparison snapshots."""

from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, Query, Response

from kei_hub.api.experiments import _transaction, assessment_responses, write_snapshot
from kei_hub.api.projects import AssessmentOperator, CodedError, ErrorDetail, write_responses
from kei_hub.modules.operations import (
    FrozenOperationsComparison,
    FrozenPatrol,
    OperationsComparisonRequest,
    OperationsOverview,
    PatrolConfiguration,
    PatrolDefinition,
    PatrolPermissionError,
    PatrolRunRequest,
    configure_patrol,
    operations_overview,
    read_operations_comparison,
    read_patrol,
    read_patrol_run,
    run_patrol,
    save_operations_comparison,
)
from kei_hub.modules.operations_metrics import OperationsScope
from kei_hub.modules.projects import Key

router = APIRouter(prefix="/api/v1/projects/{project_id}/operations", responses={
    **assessment_responses, 503: {"model": ErrorDetail},
})
patrol_path = "/patrols/{patrol_id}"


def _write(operator, response, project, action):
    try:
        return write_snapshot(operator, response, project, action)
    except PatrolPermissionError as exc:
        raise CodedError(403, "PATROL_FORBIDDEN", str(exc)) from None


@router.get("/overview", operation_id="getProjectOperationsOverview")
def read_overview(
    project_id: Key, scope: Annotated[OperationsScope, Query()], operator: AssessmentOperator, response: Response,
) -> OperationsOverview:
    with _transaction(operator, response, snapshot=True) as conn:
        return operations_overview(conn, operator.subject, project_id, scope)


@router.put(patrol_path, operation_id="configureOperationsPatrol", responses=write_responses)
def write_patrol(
    project_id: Key, patrol_id: UUID, body: PatrolConfiguration, operator: AssessmentOperator, response: Response,
) -> PatrolDefinition:
    return _write(operator, response, project_id, lambda conn: configure_patrol(
        conn, operator.subject, project_id, patrol_id, body,
    ))


@router.get(patrol_path, operation_id="getOperationsPatrol")
def get_patrol(project_id: Key, patrol_id: UUID, operator: AssessmentOperator, response: Response) -> PatrolDefinition:
    with _transaction(operator, response, snapshot=True) as conn:
        return read_patrol(conn, operator.subject, project_id, patrol_id)


@router.post("/patrol-runs", status_code=201, operation_id="runOperationsPatrol", responses=write_responses)
def create_patrol_run(
    project_id: Key, body: PatrolRunRequest, operator: AssessmentOperator, response: Response,
) -> FrozenPatrol:
    return _write(operator, response, project_id, lambda conn: run_patrol(conn, operator.subject, project_id, body))


@router.get("/patrol-runs/{patrol_run_id}", operation_id="getOperationsPatrolRun")
def get_patrol_run(
    project_id: Key, patrol_run_id: UUID, operator: AssessmentOperator, response: Response,
) -> FrozenPatrol:
    with _transaction(operator, response, snapshot=True) as conn:
        return read_patrol_run(conn, operator.subject, project_id, patrol_run_id)


@router.post("/comparisons", status_code=201, operation_id="saveOperationsComparison", responses=write_responses)
def create_operations_comparison(
    project_id: Key, body: OperationsComparisonRequest, operator: AssessmentOperator, response: Response,
) -> FrozenOperationsComparison:
    return write_snapshot(operator, response, project_id, lambda conn: save_operations_comparison(
        conn, operator.subject, project_id, body,
    ))


@router.get("/comparisons/{comparison_id}", operation_id="getOperationsComparison")
def get_operations_comparison(
    project_id: Key, comparison_id: UUID, operator: AssessmentOperator, response: Response,
) -> FrozenOperationsComparison:
    with _transaction(operator, response, snapshot=True) as conn:
        return read_operations_comparison(conn, operator.subject, project_id, comparison_id)
