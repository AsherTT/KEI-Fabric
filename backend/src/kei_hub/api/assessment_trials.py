"""Budgeted local trial submission, reports, and evidence scoped to the project."""

from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, Path, Response

from kei_hub.api.experiments import _transaction, assessment_responses
from kei_hub.api.projects import AssessmentOperator, CodedError, write_responses
from kei_hub.modules.assessment_batch_plan import (
    ExecutionPreview,
    ExecutionRequest,
    TrialExecutionUnavailable,
    preview_execution,
)
from kei_hub.modules.assessment_trials import (
    ExecutionBatchReport,
    ExecutionBatchSummary,
    TrialPreviewChanged,
    TrialUnavailable,
    cancel_batch,
    list_batches,
    queue_batch,
    read_report,
    read_trial,
)
from kei_hub.modules.assessments import get_assessment
from kei_hub.modules.projects import Key
from kei_hub.modules.trial_evidence import (
    MAX_TRIALS,
    BatchSummary,
    TrialDetail,
    TrialReport,
    TrialRequest,
)

router = APIRouter(
    prefix="/api/v1/projects/{project_id}/assessments/{assessment_id}/trial-batches",
    responses=assessment_responses,
)


@router.post("", status_code=202, operation_id="submitTrialBatch", responses=write_responses)
def start_batch(
    project_id: Key, assessment_id: UUID, body: ExecutionRequest | TrialRequest,
    operator: AssessmentOperator, response: Response,
) -> ExecutionBatchSummary | BatchSummary:
    writer = "scenario" if isinstance(body, ExecutionRequest) else "legacy"
    with _transaction(operator, response, project_id, writer=writer, starts_work=True) as conn:
        try:
            batch = queue_batch(conn, operator.subject, project_id, assessment_id, body)
        except TrialUnavailable:
            raise CodedError(409, "LOCAL_TRIAL_UNAVAILABLE", "该版本未登记本机试跑入口") from None
        except TrialExecutionUnavailable as exc:
            raise CodedError(409, "LOCAL_TRIAL_UNAVAILABLE", str(exc)) from None
        except TrialPreviewChanged:
            raise CodedError(409, "TRIAL_PREVIEW_CHANGED", "执行计划已变化，请重新核对预览") from None
        if isinstance(batch, ExecutionBatchSummary):
            response.headers["Location"] = batch.batch_path
        return batch


@router.post("/preview", operation_id="previewTrialBatch", responses=write_responses)
def preview_batch(
    project_id: Key, assessment_id: UUID, body: ExecutionRequest,
    operator: AssessmentOperator, response: Response,
) -> ExecutionPreview:
    with _transaction(operator, response, snapshot=True) as conn:
        assessment = get_assessment(conn, operator.subject, project_id, assessment_id)
        try:
            return preview_execution(conn, operator.subject, assessment, body)
        except TrialExecutionUnavailable as exc:
            raise CodedError(409, "LOCAL_TRIAL_UNAVAILABLE", str(exc)) from None


@router.get("", operation_id="listTrialBatches")
def get_batches(
    project_id: Key, assessment_id: UUID, operator: AssessmentOperator, response: Response,
) -> list[ExecutionBatchSummary | BatchSummary]:
    with _transaction(operator, response, snapshot=True) as conn:
        return list_batches(conn, operator.subject, project_id, assessment_id)


@router.get("/{batch_id}", operation_id="getTrialReport")
def get_report(
    project_id: Key, assessment_id: UUID, batch_id: UUID,
    operator: AssessmentOperator, response: Response,
) -> ExecutionBatchReport | TrialReport:
    with _transaction(operator, response, snapshot=True) as conn:
        return read_report(conn, operator.subject, project_id, assessment_id, batch_id)


@router.post("/{batch_id}/cancel", operation_id="cancelTrialBatch", responses=write_responses)
def stop_batch(
    project_id: Key, assessment_id: UUID, batch_id: UUID,
    operator: AssessmentOperator, response: Response,
) -> ExecutionBatchSummary:
    with _transaction(operator, response, project_id, writer="scenario") as conn:
        return cancel_batch(conn, operator.subject, project_id, assessment_id, batch_id)


@router.get("/{batch_id}/trials/{number}", operation_id="getTrialEvidence")
def get_trial(
    project_id: Key, assessment_id: UUID, batch_id: UUID,
    number: Annotated[int, Path(ge=1, le=MAX_TRIALS)], operator: AssessmentOperator, response: Response,
) -> TrialDetail:
    with _transaction(operator, response, snapshot=True) as conn:
        return read_trial(conn, operator.subject, project_id, assessment_id, batch_id, number)
