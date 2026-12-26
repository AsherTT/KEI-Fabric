"""Project-scoped standard calibration and blind review endpoints."""

from contextlib import contextmanager
from functools import partial
from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, Query, Response

from kei_hub.api.assessment_runs import EvidenceRoute
from kei_hub.api.experiments import _transaction, assessment_responses, write_snapshot
from kei_hub.api.projects import (
    AssessmentOperator,
    CodedError,
    ErrorDetail,
    require_cutover_writer,
    write_responses,
)
from kei_hub.modules.calibration import (
    AdjudicationRequest,
    BlindReviewSample,
    CalibrationDetail,
    CalibrationHeader,
    CalibrationIntake,
    CalibrationRequest,
    CalibrationSample,
    CalibrationSummary,
    ExpertAdjudication,
    ExpertVote,
    ExpertVoteRequest,
    FreezeCalibrationRequest,
    FrozenCalibration,
    HoldoutValidation,
    add_sample,
    adjudicate,
    blind_samples,
    calibration_detail,
    cast_vote,
    create_calibration,
    freeze_calibration,
    list_calibrations,
    read_sample,
    validate_holdout,
)
from kei_hub.modules.calibration_scoring import CalibrationConflict
from kei_hub.modules.projects import Key
from kei_hub.modules.scenario_library import MAX_SCENARIO_REVISION

router = APIRouter(
    prefix="/api/v1/projects/{project_id}/calibrations",
    responses={**assessment_responses, 503: {"model": ErrorDetail}},
)
PreviewVersion = Annotated[int | None, Query(ge=1, le=MAX_SCENARIO_REVISION)]
item_path = "/{calibration_id}"
sample_path = item_path + "/samples/{sample_id}"


@contextmanager
def _calibration_errors():
    try:
        yield
    except CalibrationConflict as exc:
        raise CodedError(409, "CALIBRATION_CONFLICT", str(exc)) from None


@contextmanager
def _calibration_transaction(operator, response, write_project=None, *, snapshot=False):
    with _calibration_errors(), _transaction(
        operator, response, write_project, snapshot=snapshot, writer="scenario",
    ) as conn:
        yield conn


@router.get("", operation_id="listCalibrations")
def read_calibrations(
    project_id: Key,
    operator: AssessmentOperator,
    response: Response,
) -> list[CalibrationSummary]:
    with _calibration_transaction(operator, response, snapshot=True) as conn:
        return list_calibrations(conn, operator.subject, project_id)


@router.put(item_path, operation_id="createCalibration", responses=write_responses)
def write_calibration(
    project_id: Key, calibration_id: UUID, body: CalibrationRequest,
    operator: AssessmentOperator, response: Response,
) -> CalibrationHeader:
    with _calibration_transaction(operator, response, project_id) as conn:
        return create_calibration(conn, operator.subject, project_id, calibration_id, body)


@router.get(item_path, operation_id="getCalibration", responses={409: write_responses[409]})
def read_calibration(
    project_id: Key, calibration_id: UUID, operator: AssessmentOperator, response: Response,
    preview_version: PreviewVersion = None,
) -> CalibrationDetail:
    with _calibration_transaction(operator, response, snapshot=True) as conn:
        return calibration_detail(conn, operator.subject, project_id, calibration_id, preview_version)


class HoldoutIntakeRoute(EvidenceRoute):
    bounded_methods = frozenset({"PUT"})


def write_sample(
    project_id: Key, calibration_id: UUID, sample_id: UUID, body: CalibrationIntake,
    operator: AssessmentOperator, response: Response,
) -> CalibrationSample:
    with _calibration_transaction(operator, response, project_id) as conn:
        return add_sample(conn, operator.subject, project_id, calibration_id, sample_id, body)


router.add_api_route(
    sample_path, write_sample, methods=["PUT"], operation_id="registerCalibrationSample",
    route_class_override=HoldoutIntakeRoute, responses={
        **write_responses, 413: {"model": ErrorDetail}, 415: {"model": ErrorDetail}, 422: {"model": ErrorDetail},
    },
)


@router.get(sample_path, operation_id="getCalibrationSample")
def read_calibration_sample(
    project_id: Key, calibration_id: UUID, sample_id: UUID, operator: AssessmentOperator, response: Response,
) -> CalibrationSample:
    with _calibration_transaction(operator, response, snapshot=True) as conn:
        return read_sample(conn, operator.subject, project_id, calibration_id, sample_id)


@router.get(item_path + "/review-samples", operation_id="listBlindCalibrationSamples")
def read_blind_samples(
    project_id: Key, calibration_id: UUID, operator: AssessmentOperator, response: Response,
) -> list[BlindReviewSample]:
    with _calibration_transaction(operator, response, snapshot=True) as conn:
        return blind_samples(conn, operator.subject, project_id, calibration_id)


@router.put(
    item_path + "/review-samples/{sample_id}/vote", operation_id="castCalibrationVote", responses=write_responses,
)
def write_vote(
    project_id: Key, calibration_id: UUID, sample_id: UUID, body: ExpertVoteRequest,
    operator: AssessmentOperator, response: Response,
) -> ExpertVote:
    # The assignment authorizes the blind reviewer inside the snapshot.
    authorize_writer = partial(require_cutover_writer, project_id=project_id, writer="scenario")
    with _calibration_errors():
        return write_snapshot(
            operator, response, None,
            lambda conn: cast_vote(
                conn, operator.subject, project_id, calibration_id, sample_id, body,
                authorize_writer=authorize_writer,
            ),
        )


@router.put(sample_path + "/adjudication", operation_id="adjudicateCalibrationSample", responses=write_responses)
def write_adjudication(
    project_id: Key, calibration_id: UUID, sample_id: UUID, body: AdjudicationRequest,
    operator: AssessmentOperator, response: Response,
) -> ExpertAdjudication:
    with _calibration_transaction(operator, response, project_id) as conn:
        return adjudicate(conn, operator.subject, project_id, calibration_id, sample_id, body)


@router.put(item_path + "/freeze", operation_id="freezeCalibration", responses=write_responses)
def write_freeze(
    project_id: Key, calibration_id: UUID, body: FreezeCalibrationRequest,
    operator: AssessmentOperator, response: Response,
) -> FrozenCalibration:
    with _calibration_transaction(operator, response, project_id) as conn:
        return freeze_calibration(conn, operator.subject, project_id, calibration_id, body)


@router.put(item_path + "/holdout-validation", operation_id="validateCalibrationHoldout", responses=write_responses)
def write_holdout_validation(
    project_id: Key, calibration_id: UUID, operator: AssessmentOperator, response: Response,
) -> HoldoutValidation:
    with _calibration_transaction(operator, response, project_id) as conn:
        return validate_holdout(conn, operator.subject, project_id, calibration_id)
