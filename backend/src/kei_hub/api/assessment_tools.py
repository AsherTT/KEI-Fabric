"""Discover and query the synthetic excerpts authorized for a frozen assessment case."""

from uuid import UUID

from fastapi import APIRouter, Response

from kei_hub.api.assessment_runs import EvidenceRoute
from kei_hub.api.experiments import _transaction, assessment_responses
from kei_hub.api.projects import AssessmentOperator, ErrorDetail, write_responses
from kei_hub.modules.assessment_inputs import EvidenceId, ToolRef
from kei_hub.modules.assessment_tools import (
    FrozenToolLookup,
    ToolAvailability,
    ToolLookupRequest,
    get_tool_lookup,
    list_case_tools,
    save_tool_lookup,
)
from kei_hub.modules.projects import Key

router = APIRouter(
    prefix="/api/v1/projects/{project_id}",
    route_class=EvidenceRoute,
    responses={**assessment_responses, 503: {"model": ErrorDetail}},
)
tools_path = "/assessments/{assessment_id}/scenarios/{case_id}/tools"


@router.get(tools_path, operation_id="listAssessmentTools")
def read_tools(
    project_id: Key,
    assessment_id: UUID,
    case_id: Key,
    operator: AssessmentOperator,
    response: Response,
) -> list[ToolAvailability]:
    with _transaction(operator, response) as conn:
        return list_case_tools(conn, operator.subject, project_id, assessment_id, case_id)


@router.post(
    tools_path + "/{tool_name}/versions/{tool_version}/queries",
    status_code=201,
    operation_id="queryAssessmentTool",
    responses={
        **write_responses,
        413: {"model": ErrorDetail},
        415: {"model": ErrorDetail},
        422: {"model": ErrorDetail},
        201: {
            "headers": {
                "Location": {"schema": {"type": "string"}},
                "X-Idempotent-Replay": {"schema": {"type": "string", "enum": ["true", "false"]}},
            }
        },
    },
)
def query_tool(
    project_id: Key,
    assessment_id: UUID,
    case_id: Key,
    tool_name: EvidenceId,
    tool_version: EvidenceId,
    body: ToolLookupRequest,
    operator: AssessmentOperator,
    response: Response,
) -> FrozenToolLookup:
    with _transaction(operator, response, project_id, writer="scenario") as conn:
        receipt, replayed = save_tool_lookup(
            conn,
            operator.subject,
            project_id,
            assessment_id,
            case_id,
            ToolRef(name=tool_name, version=tool_version),
            body,
        )
    response.headers["Location"] = receipt.snapshot.receipt_path
    response.headers["X-Idempotent-Replay"] = str(replayed).lower()
    return receipt


@router.get("/tool-queries/{query_id}", operation_id="getAssessmentToolQuery")
def read_query(
    project_id: Key,
    query_id: UUID,
    operator: AssessmentOperator,
    response: Response,
) -> FrozenToolLookup:
    with _transaction(operator, response, snapshot=True) as conn:
        return get_tool_lookup(conn, operator.subject, project_id, query_id)
