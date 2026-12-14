"""Project routes for editing scenarios and reopening their published versions."""

from contextlib import contextmanager
from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, Path, Response

from kei_hub.api.experiments import _transaction, assessment_responses
from kei_hub.api.projects import (
    AssessmentOperator,
    CodedError,
    ErrorDetail,
    Registry,
    write_responses,
)
from kei_hub.modules.assessment_inputs import EvidenceId
from kei_hub.modules.projects import Key
from kei_hub.modules.scenario_library import (
    MAX_SCENARIO_REVISION,
    ScenarioContent,
    ScenarioDraft,
    ScenarioPublication,
    ScenarioRevisionConflict,
    ScenarioUpdate,
    ScenarioVersion,
    ScenarioVersionSummary,
    create_draft,
    get_draft,
    get_version,
    list_drafts,
    list_versions,
    publish_draft,
    update_draft,
)
from kei_hub.modules.scenario_scoring import ScenarioRunScore, get_run_score

router = APIRouter(
    prefix="/api/v1/projects/{project_id}/scenarios",
    responses={**assessment_responses, 503: {"model": ErrorDetail}},
)
VersionPath = Annotated[int, Path(ge=1, le=MAX_SCENARIO_REVISION)]


@contextmanager
def _write_transaction(operator: Registry, response: Response, project_id: str):
    try:
        with _transaction(operator, response, project_id, writer="scenario") as conn:
            yield conn
    except ScenarioRevisionConflict:
        raise CodedError(
            409, "SCENARIO_REVISION_CONFLICT", "草稿修订号已变化或不可用，请重新读取草稿"
        ) from None


@router.post("", status_code=201, operation_id="createScenarioDraft", responses=write_responses)
def create_scenario(
    project_id: Key, body: ScenarioContent, operator: AssessmentOperator, response: Response
) -> ScenarioDraft:
    with _write_transaction(operator, response, project_id) as conn:
        return create_draft(conn, operator.subject, project_id, body)


@router.get("", operation_id="listScenarios")
def read_scenarios(
    project_id: Key, operator: AssessmentOperator, response: Response
) -> list[ScenarioDraft]:
    with _transaction(operator, response, snapshot=True) as conn:
        return list_drafts(conn, operator.subject, project_id)


@router.get("/{scenario_id}", operation_id="getScenarioDraft")
def read_scenario(
    project_id: Key, scenario_id: UUID, operator: AssessmentOperator, response: Response
) -> ScenarioDraft:
    with _transaction(operator, response) as conn:
        return get_draft(conn, operator.subject, project_id, scenario_id)


@router.put("/{scenario_id}", operation_id="updateScenarioDraft", responses=write_responses)
def edit_scenario(
    project_id: Key,
    scenario_id: UUID,
    body: ScenarioUpdate,
    operator: AssessmentOperator,
    response: Response,
) -> ScenarioDraft:
    with _write_transaction(operator, response, project_id) as conn:
        return update_draft(conn, operator.subject, project_id, scenario_id, body)


@router.post(
    "/{scenario_id}/versions",
    status_code=201,
    operation_id="publishScenarioVersion",
    responses=write_responses,
)
def publish_scenario(
    project_id: Key,
    scenario_id: UUID,
    body: ScenarioPublication,
    operator: AssessmentOperator,
    response: Response,
) -> ScenarioVersion:
    with _write_transaction(operator, response, project_id) as conn:
        return publish_draft(conn, operator.subject, project_id, scenario_id, body)


@router.get("/{scenario_id}/versions", operation_id="listScenarioVersions")
def read_scenario_versions(
    project_id: Key, scenario_id: UUID, operator: AssessmentOperator, response: Response
) -> list[ScenarioVersionSummary]:
    with _transaction(operator, response, snapshot=True) as conn:
        return list_versions(conn, operator.subject, project_id, scenario_id)


@router.get("/{scenario_id}/versions/{version}", operation_id="getScenarioVersion")
def read_scenario_version(
    project_id: Key,
    scenario_id: UUID,
    version: VersionPath,
    operator: AssessmentOperator,
    response: Response,
) -> ScenarioVersion:
    with _transaction(operator, response) as conn:
        return get_version(conn, operator.subject, project_id, scenario_id, version)


@router.get(
    "/{scenario_id}/versions/{version}/run-records/{run_id}/score",
    operation_id="getScenarioRunScore",
)
def read_scenario_run_score(
    project_id: Key,
    scenario_id: UUID,
    version: VersionPath,
    run_id: EvidenceId,
    operator: AssessmentOperator,
    response: Response,
) -> ScenarioRunScore:
    with _transaction(operator, response, snapshot=True) as conn:
        return get_run_score(conn, operator.subject, project_id, scenario_id, version, run_id)
