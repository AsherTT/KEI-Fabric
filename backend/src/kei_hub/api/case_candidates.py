"""Project-scoped feedback intake, triage and explicit promotion routes."""

from uuid import UUID

from fastapi import APIRouter, Response

from kei_hub.api.experiments import (
    DEFAULT_SNAPSHOT_WRITE_ATTEMPTS,
    _transaction,
    assessment_responses,
    write_snapshot,
)
from kei_hub.api.projects import AssessmentOperator, CodedError, ErrorDetail, write_responses
from kei_hub.modules.calibration_scoring import CalibrationConflict
from kei_hub.modules.case_candidates import (
    CaseCandidate,
    FeedbackApprovalRequest,
    FeedbackDispositionRequest,
    FeedbackPermissionError,
    FeedbackSubmission,
    FeedbackTriageRequest,
    approve_case_candidate,
    dispose_case_candidate,
    list_case_candidates,
    read_case_candidate,
    submit_case_feedback,
    suite_case_candidates,
    triage_case_candidate,
)
from kei_hub.modules.projects import Key
from kei_hub.modules.scenario_library import ScenarioRevisionConflict

router = APIRouter(prefix="/api/v1/projects/{project_id}", responses={
    **assessment_responses, 503: {"model": ErrorDetail},
})
candidate_path = "/case-candidates/{candidate_id}"
# Each successful append can invalidate the snapshots of the other sources in a burst.
FEEDBACK_INTAKE_ATTEMPTS = 8


def _write(operator, response, project, action, *, attempts=DEFAULT_SNAPSHOT_WRITE_ATTEMPTS):
    try:
        return write_snapshot(operator, response, project, action, attempts=attempts, writer="scenario")
    except FeedbackPermissionError as exc:
        raise CodedError(403, "FEEDBACK_FORBIDDEN", str(exc)) from None
    except CalibrationConflict as exc:
        raise CodedError(409, "CALIBRATION_CONFLICT", str(exc)) from None
    except ScenarioRevisionConflict:
        raise CodedError(409, "SCENARIO_REVISION_CONFLICT", "草稿修订号已变化或不可用，请重新读取草稿") from None


@router.post("/case-candidates", status_code=201, operation_id="submitCaseFeedback", responses=write_responses)
def submit_feedback(project_id: Key, body: FeedbackSubmission, operator: AssessmentOperator, response: Response) -> CaseCandidate:
    return _write(
        operator, response, project_id,
        lambda conn: submit_case_feedback(conn, operator.subject, project_id, body),
        attempts=FEEDBACK_INTAKE_ATTEMPTS,
    )


@router.get("/case-candidates", operation_id="listCaseCandidates")
def list_feedback(project_id: Key, operator: AssessmentOperator, response: Response) -> list[CaseCandidate]:
    with _transaction(operator, response, snapshot=True) as conn:
        return list_case_candidates(conn, operator.subject, project_id)


@router.get(candidate_path, operation_id="getCaseCandidate")
def read_feedback(project_id: Key, candidate_id: UUID, operator: AssessmentOperator, response: Response) -> CaseCandidate:
    with _transaction(operator, response, snapshot=True) as conn:
        return read_case_candidate(conn, operator.subject, project_id, candidate_id)


@router.put(candidate_path + "/triage", operation_id="triageCaseCandidate", responses=write_responses)
def triage_feedback(
    project_id: Key, candidate_id: UUID, body: FeedbackTriageRequest, operator: AssessmentOperator, response: Response,
) -> CaseCandidate:
    return _write(operator, response, project_id, lambda conn: triage_case_candidate(
        conn, operator.subject, project_id, candidate_id, body,
    ))


@router.post(candidate_path + "/approvals", operation_id="approveCaseCandidate", responses=write_responses)
def approve_feedback(
    project_id: Key, candidate_id: UUID, body: FeedbackApprovalRequest, operator: AssessmentOperator, response: Response,
) -> CaseCandidate:
    return _write(operator, response, project_id, lambda conn: approve_case_candidate(
        conn, operator.subject, project_id, candidate_id, body,
    ))


@router.post(candidate_path + "/dispositions", operation_id="disposeCaseCandidate", responses=write_responses)
def record_feedback_disposition(
    project_id: Key, candidate_id: UUID, body: FeedbackDispositionRequest, operator: AssessmentOperator, response: Response,
) -> CaseCandidate:
    return _write(operator, response, project_id, lambda conn: dispose_case_candidate(
        conn, operator.subject, project_id, candidate_id, body,
    ))


@router.get("/suites/{suite_id}/versions/{version_id}/case-candidates", operation_id="listSuiteCaseCandidates")
def read_suite_provenance(
    project_id: Key, suite_id: Key, version_id: Key, operator: AssessmentOperator, response: Response,
) -> list[CaseCandidate]:
    with _transaction(operator, response, snapshot=True) as conn:
        return suite_case_candidates(conn, operator.subject, project_id, suite_id, version_id)
