"""Freeze comparisons without starting new model calls."""

from uuid import UUID

from fastapi import APIRouter, Response

from kei_hub.api.experiments import (
    _transaction,
    assessment_responses,
    write_snapshot,
)
from kei_hub.api.projects import (
    AssessmentOperator,
    ErrorDetail,
    write_responses,
)
from kei_hub.modules.projects import Key
from kei_hub.modules.scenario_comparison_results import ScenarioComparisonRequest
from kei_hub.modules.scenario_comparisons import (
    FrozenScenarioComparison,
    read_scenario_comparison,
    save_scenario_comparison,
)

router = APIRouter(
    prefix="/api/v1/projects/{project_id}/scenario-comparisons",
    responses={**assessment_responses, 503: {"model": ErrorDetail}},
)


@router.put("/{comparison_id}", operation_id="createScenarioComparison", responses=write_responses)
def write_comparison(
    project_id: Key, comparison_id: UUID, body: ScenarioComparisonRequest,
    operator: AssessmentOperator, response: Response,
) -> FrozenScenarioComparison:
    return write_snapshot(
        operator, response, project_id,
        lambda conn: save_scenario_comparison(conn, operator.subject, project_id, comparison_id, body),
        writer="scenario",
    )


@router.get("/{comparison_id}", operation_id="getScenarioComparison")
def read_comparison(
    project_id: Key, comparison_id: UUID, operator: AssessmentOperator, response: Response,
) -> FrozenScenarioComparison:
    with _transaction(operator, response, snapshot=True) as conn:
        return read_scenario_comparison(conn, operator.subject, project_id, comparison_id)
