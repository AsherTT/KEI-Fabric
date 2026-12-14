"""Project cutover policy, operator rehearsal and historical readback routes."""

from contextlib import contextmanager
from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, Query, Response

from kei_hub.api.experiments import _transaction, assessment_responses, write_snapshot
from kei_hub.api.projects import AssessmentOperator, CodedError, CodedErrorDetail, write_responses
from kei_hub.modules.cutover_comparison import (
    DualReadRequest,
    FrozenDualReadComparison,
    get_dual_read,
    list_dual_reads,
    save_dual_read,
)
from kei_hub.modules.cutover_guard import CutoverConfig, get_cutover
from kei_hub.modules.cutover_links import LegacyObject, ResolvedLegacyLink, resolve_legacy_link
from kei_hub.modules.project_cutover import (
    Closeout,
    ConfigureCutover,
    CutoverChange,
    CutoverView,
    FrozenCutoverTransition,
    FrozenTrialSettlement,
    InFlightWorkActive,
    SetCutoverView,
    SettleConfigurationTrial,
    change_cutover,
    closeout_project,
    get_cutover_view,
    list_transitions,
    read_trial_settlement,
    require_cutover_member,
    save_cutover_view,
    settle_configuration_trial,
)
from kei_hub.modules.projects import Key

router = APIRouter(prefix="/api/v1/projects/{project_id}/cutover", responses=assessment_responses)
comparisons_path = "/dual-read-comparisons"
settlement_path = "/closeout/assessments/{assessment_id}/configuration-trials/{trial_id}/settlement"


class CutoverConflictDetail(CodedErrorDetail):
    closeout: Closeout | None = None


transition_errors = {**write_responses, 409: {"model": CutoverConflictDetail}}


@contextmanager
def _read(operator, response, project_id):
    with _transaction(operator, response, snapshot=True) as conn:
        require_cutover_member(conn, operator.subject, project_id)
        yield conn


def _change(operator, response, project_id, body):
    try:
        return write_snapshot(
            operator,
            response,
            project_id,
            lambda conn: change_cutover(
                conn,
                operator.subject,
                project_id,
                body,
            ),
        )
    except InFlightWorkActive as exc:
        raise CodedError(
            409,
            "IN_FLIGHT_WORK_ACTIVE",
            "请先完成、取消或结算在途工作",
            closeout=exc.closeout.model_dump(mode="json"),
        ) from None


@router.get("", operation_id="getProjectCutover")
def read_project_cutover(
    project_id: Key, operator: AssessmentOperator, response: Response
) -> CutoverConfig:
    with _read(operator, response, project_id) as conn:
        return get_cutover(conn, project_id)


@router.put("", operation_id="configureProjectCutover", responses=transition_errors)
def configure_project_cutover(
    project_id: Key,
    body: ConfigureCutover,
    operator: AssessmentOperator,
    response: Response,
) -> FrozenCutoverTransition:
    return _change(operator, response, project_id, body)


@router.post("/rollback", operation_id="rollbackProjectCutover", responses=transition_errors)
def rollback_project_cutover(
    project_id: Key,
    body: CutoverChange,
    operator: AssessmentOperator,
    response: Response,
) -> FrozenCutoverTransition:
    return _change(operator, response, project_id, body)


@router.get("/transitions", operation_id="listProjectCutoverTransitions")
def read_transition_history(
    project_id: Key,
    operator: AssessmentOperator,
    response: Response,
) -> list[FrozenCutoverTransition]:
    with _read(operator, response, project_id) as conn:
        return list_transitions(conn, project_id)


@router.get("/view-preference", operation_id="getProjectCutoverViewPreference")
def read_view_preference(
    project_id: Key, operator: AssessmentOperator, response: Response
) -> CutoverView:
    with _read(operator, response, project_id) as conn:
        return get_cutover_view(conn, operator.subject, project_id)


@router.put("/view-preference", operation_id="setProjectCutoverViewPreference")
def write_view_preference(
    project_id: Key,
    body: SetCutoverView,
    operator: AssessmentOperator,
    response: Response,
) -> CutoverView:
    with _transaction(operator, response) as conn:
        require_cutover_member(conn, operator.subject, project_id, lock=True)
        return save_cutover_view(conn, operator.subject, project_id, body)


@router.get("/closeout", operation_id="getProjectCutoverCloseout")
def read_closeout(project_id: Key, operator: AssessmentOperator, response: Response) -> Closeout:
    with _read(operator, response, project_id) as conn:
        return closeout_project(conn, operator.subject, project_id)


@router.put(settlement_path, operation_id="settleProjectCutoverTrial", responses=write_responses)
def write_settlement(
    project_id: Key,
    assessment_id: UUID,
    trial_id: UUID,
    body: SettleConfigurationTrial,
    operator: AssessmentOperator,
    response: Response,
) -> FrozenTrialSettlement:
    return write_snapshot(
        operator,
        response,
        project_id,
        lambda conn: settle_configuration_trial(
            conn,
            operator.subject,
            project_id,
            assessment_id,
            trial_id,
            body,
        ),
    )


@router.get(settlement_path, operation_id="getProjectCutoverTrialSettlement")
def read_settlement(
    project_id: Key,
    assessment_id: UUID,
    trial_id: UUID,
    operator: AssessmentOperator,
    response: Response,
) -> FrozenTrialSettlement:
    with _read(operator, response, project_id) as conn:
        return read_trial_settlement(conn, operator.subject, project_id, assessment_id, trial_id)


@router.post(
    comparisons_path, status_code=201, operation_id="saveProjectDualRead", responses=write_responses
)
def create_dual_read(
    project_id: Key,
    body: DualReadRequest,
    operator: AssessmentOperator,
    response: Response,
) -> FrozenDualReadComparison:
    return write_snapshot(
        operator,
        response,
        project_id,
        lambda conn: save_dual_read(
            conn,
            operator.subject,
            project_id,
            body,
        ),
    )


@router.get(comparisons_path, operation_id="listProjectDualReads")
def read_dual_reads(
    project_id: Key,
    operator: AssessmentOperator,
    response: Response,
) -> list[FrozenDualReadComparison]:
    with _read(operator, response, project_id) as conn:
        return list_dual_reads(conn, operator.subject, project_id)


@router.get(comparisons_path + "/{comparison_id}", operation_id="getProjectDualRead")
def read_dual_read(
    project_id: Key,
    comparison_id: UUID,
    operator: AssessmentOperator,
    response: Response,
) -> FrozenDualReadComparison:
    with _read(operator, response, project_id) as conn:
        return get_dual_read(conn, operator.subject, project_id, comparison_id)


@router.get("/resolve-link", operation_id="resolveProjectLegacyLink")
def read_legacy_link(
    project_id: Key,
    operator: AssessmentOperator,
    response: Response,
    path: Annotated[str | None, Query(max_length=2048)] = None,
    object_kind: LegacyObject | None = None,
    object_id: Annotated[str | None, Query(max_length=96)] = None,
) -> ResolvedLegacyLink:
    with _read(operator, response, project_id) as conn:
        return resolve_legacy_link(
            conn,
            operator.subject,
            project_id,
            path=path,
            object_kind=object_kind,
            object_id=object_id,
        )
