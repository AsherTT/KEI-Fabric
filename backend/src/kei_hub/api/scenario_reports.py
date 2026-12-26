"""Save and reopen reports based on structured scenario run records."""

from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, Body, Response

from kei_hub.api.assessment_runs import EvidenceRoute
from kei_hub.api.experiments import _transaction, assessment_responses
from kei_hub.api.projects import AssessmentOperator, ErrorDetail, write_responses
from kei_hub.api.scenario_library import VersionPath
from kei_hub.modules.projects import Key
from kei_hub.modules.scenario_reports import (
    FrozenScenarioReport,
    ScenarioCheckEvidence,
    ScenarioReportRequest,
    create_scenario_report,
    get_scenario_check_evidence,
    get_scenario_report,
)

router = APIRouter(
    prefix="/api/v1/projects/{project_id}",
    route_class=EvidenceRoute,
    responses={**assessment_responses, 503: {"model": ErrorDetail}},
)


@router.post(
    "/scenarios/{scenario_id}/versions/{version}/reports/v2",
    status_code=201,
    operation_id="createScenarioReport",
    responses={
        **write_responses,
        413: {"model": ErrorDetail},
        415: {"model": ErrorDetail},
        422: {"model": ErrorDetail},
    },
)
def write_report(
    project_id: Key,
    scenario_id: UUID,
    version: VersionPath,
    body: Annotated[ScenarioReportRequest, Body(discriminator="kind")],
    operator: AssessmentOperator,
    response: Response,
) -> FrozenScenarioReport:
    with _transaction(operator, response, project_id, writer="scenario") as conn:
        return create_scenario_report(
            conn, operator.subject, project_id, scenario_id, version, body
        )


@router.get("/reports/v2/{report_id}", operation_id="getScenarioReport")
def read_report(
    project_id: Key, report_id: UUID, operator: AssessmentOperator, response: Response
) -> FrozenScenarioReport:
    with _transaction(operator, response, snapshot=True) as conn:
        return get_scenario_report(conn, operator.subject, project_id, report_id, require_visible_plan=True)


@router.get("/reports/v2/{report_id}/checks/{criterion_id}/evidence", operation_id="getScenarioCheckEvidence")
def read_check_evidence(
    project_id: Key, report_id: UUID, criterion_id: Key, operator: AssessmentOperator, response: Response,
) -> ScenarioCheckEvidence:
    with _transaction(operator, response, snapshot=True) as conn:
        return get_scenario_check_evidence(conn, operator.subject, project_id, report_id, criterion_id)
