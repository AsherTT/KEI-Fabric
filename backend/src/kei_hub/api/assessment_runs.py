"""Import sanitized scenario evidence and reopen it without dispatching an execution."""

from uuid import UUID

from fastapi import APIRouter, HTTPException, Request, Response
from fastapi.exceptions import RequestValidationError
from fastapi.routing import APIRoute

from kei_hub.api.experiments import _transaction, assessment_responses
from kei_hub.api.projects import AssessmentOperator, ErrorDetail, no_store, write_responses
from kei_hub.modules.assessment_reports import (
    AssessmentFinding,
    AssessmentReport,
    FindingEvidence,
    finding_evidence,
    get_finding,
    load_report,
)
from kei_hub.modules.assessment_runs import (
    AssessmentRunImport,
    AssessmentRunSummary,
    EvidenceId,
    FrozenAssessmentRun,
    get_assessment_run,
    import_assessment_run,
    list_assessment_runs,
)
from kei_hub.modules.projects import Key

MAX_IMPORT_BYTES = 256 * 1024


class BoundedImportRequest(Request):
    async def stream(self):
        size = 0
        async for chunk in super().stream():
            size += len(chunk)
            if size > MAX_IMPORT_BYTES:
                raise HTTPException(413, "运行记录文件超过 256 KiB", headers=no_store)
            yield chunk


class EvidenceRoute(APIRoute):
    bounded_methods = frozenset({"POST"})

    def get_route_handler(self):
        handle = super().get_route_handler()
        if not self.bounded_methods.intersection(self.methods):
            return handle

        async def import_json(request: Request) -> Response:
            media_type = request.headers.get("content-type", "").partition(";")[0].strip().lower()
            if media_type != "application/json":
                raise HTTPException(415, "请选择 JSON 运行记录文件", headers=no_store)
            try:
                return await handle(BoundedImportRequest(request.scope, request.receive))
            except RequestValidationError as exc:
                # Never echo rejected field values, unknown field names, or raw request bodies.
                issue = exc.errors()[0]
                message = "请使用运行记录样例核对字段、步骤类型和长度，并确认材料已脱敏"
                if issue["type"] == "value_error":
                    message = str(issue.get("ctx", {}).get("error", message))
                raise HTTPException(422, message, headers=no_store) from None

        return import_json


router = APIRouter(
    prefix="/api/v1/projects/{project_id}",
    route_class=EvidenceRoute,
    responses=assessment_responses,
)


@router.post(
    "/assessments/{assessment_id}/scenarios/{case_id}/run-records",
    status_code=201,
    operation_id="importAssessmentRun",
    responses={
        **write_responses,
        413: {"model": ErrorDetail},
        415: {"model": ErrorDetail},
        422: {"model": ErrorDetail},
    },
)
def import_run(
    project_id: Key,
    assessment_id: UUID,
    case_id: Key,
    body: AssessmentRunImport,
    operator: AssessmentOperator,
    response: Response,
) -> FrozenAssessmentRun:
    with _transaction(operator, response, project_id, writer="legacy") as conn:
        return import_assessment_run(
            conn, operator.subject, project_id, assessment_id, case_id, body
        )


@router.get("/run-records", operation_id="listAssessmentRuns")
def read_runs(
    project_id: Key,
    operator: AssessmentOperator,
    response: Response,
    assessment_id: UUID | None = None,
    case_id: Key | None = None,
) -> list[AssessmentRunSummary]:
    with _transaction(operator, response, snapshot=True) as conn:
        return list_assessment_runs(conn, operator.subject, project_id, assessment_id, case_id)


@router.get("/run-records/{run_id}", operation_id="getAssessmentRun")
def read_run(
    project_id: Key, run_id: EvidenceId, operator: AssessmentOperator, response: Response
) -> FrozenAssessmentRun:
    with _transaction(operator, response) as conn:
        return get_assessment_run(conn, operator.subject, project_id, run_id)


report_path = "/run-records/{run_id}/reports/v1"


@router.get(report_path, operation_id="getAssessmentReport")
def read_report(
    project_id: Key, run_id: EvidenceId, operator: AssessmentOperator, response: Response
) -> AssessmentReport:
    with _transaction(operator, response, snapshot=True) as conn:
        report, *_ = load_report(conn, operator.subject, project_id, run_id)
        return report


@router.get(report_path + "/findings/{finding_id}", operation_id="getAssessmentFinding")
def read_finding(
    project_id: Key,
    run_id: EvidenceId,
    finding_id: EvidenceId,
    operator: AssessmentOperator,
    response: Response,
) -> AssessmentFinding:
    with _transaction(operator, response, snapshot=True) as conn:
        report, *_ = load_report(conn, operator.subject, project_id, run_id)
        return get_finding(report, finding_id)


@router.get(
    report_path + "/findings/{finding_id}/evidence", operation_id="getAssessmentFindingEvidence"
)
def read_finding_evidence(
    project_id: Key,
    run_id: EvidenceId,
    finding_id: EvidenceId,
    operator: AssessmentOperator,
    response: Response,
) -> FindingEvidence:
    with _transaction(operator, response, snapshot=True) as conn:
        return finding_evidence(
            conn, operator.subject, load_report(conn, operator.subject, project_id, run_id), finding_id,
        )
