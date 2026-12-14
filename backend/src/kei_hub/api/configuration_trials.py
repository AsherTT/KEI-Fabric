"""Project-scoped configuration versions and one-off trial receipts."""

from functools import partial
from uuid import UUID

from fastapi import APIRouter, Response

from kei_hub.api.experiments import (
    _transaction,
    assessment_responses,
    evaluation_transaction_errors,
)
from kei_hub.api.projects import (
    AssessmentOperator,
    CodedError,
    ErrorDetail,
    Limit,
    Offset,
    no_store,
    require_cutover_writer,
    require_project_write,
    write_responses,
)
from kei_hub.modules.configuration_trials import (
    ConfigurationTrialRequest,
    FrozenConfigurationTrial,
    TrialBudgetMismatch,
    TrialConnectionMismatch,
    get_configuration_trial,
    start_configuration_trial,
)
from kei_hub.modules.model_connections import (
    ConnectionName,
    FrozenModelConnection,
    ModelConnectionSelection,
    SaveModelConnection,
    get_model_connection,
    list_model_connections,
    save_model_connection,
)
from kei_hub.modules.projects import Key

router = APIRouter(
    prefix="/api/v1/projects/{project_id}",
    responses={**assessment_responses, 503: {"model": ErrorDetail}},
)
connection_path = "/model-connections/{connection_name}/versions/{version}"
trial_path = "/assessments/{assessment_id}/configuration-trials"
replay_header = "X-Idempotent-Replay"


@router.get("/model-connections", operation_id="listModelConnections")
def list_connections(
    project_id: Key,
    operator: AssessmentOperator,
    response: Response,
    limit: Limit = 50,
    offset: Offset = 0,
) -> list[ModelConnectionSelection]:
    with _transaction(operator, response, snapshot=True) as conn:
        return list_model_connections(conn, operator.subject, project_id, limit, offset)


@router.get(connection_path, operation_id="getModelConnection")
def read_connection(
    project_id: Key,
    connection_name: ConnectionName,
    version: Key,
    operator: AssessmentOperator,
    response: Response,
) -> FrozenModelConnection:
    with _transaction(operator, response, snapshot=True) as conn:
        return get_model_connection(conn, operator.subject, project_id, connection_name, version)


@router.put(connection_path, operation_id="saveModelConnection", responses=write_responses)
def write_connection(
    project_id: Key,
    connection_name: ConnectionName,
    version: Key,
    body: SaveModelConnection,
    operator: AssessmentOperator,
    response: Response,
) -> FrozenModelConnection:
    with _transaction(operator, response, project_id, writer="scenario") as conn:
        return save_model_connection(
            conn,
            operator.subject,
            project_id,
            connection_name,
            version,
            body,
        )


@router.post(
    trial_path,
    status_code=201,
    operation_id="startConfigurationTrial",
    responses={
        **write_responses,
        201: {
            "headers": {
                replay_header: {
                    "description": "为 true 时返回已保存的回执，本次请求未调用执行器。",
                    "schema": {"type": "string", "enum": ["true", "false"]},
                },
            }
        },
    },
)
def start_trial(
    project_id: Key,
    assessment_id: UUID,
    body: ConfigurationTrialRequest,
    operator: AssessmentOperator,
    response: Response,
) -> FrozenConfigurationTrial:
    response.headers.update(no_store)
    authorize_write = partial(require_project_write, project_id=project_id, subject=operator.subject)
    with evaluation_transaction_errors(), operator.engine.connect() as conn:
        try:
            result, replayed = start_configuration_trial(
                conn,
                operator.subject,
                project_id,
                assessment_id,
                body,
                authorize_write=authorize_write,
                authorize_claim=lambda connection: require_cutover_writer(
                    connection, project_id, "scenario", starts_work=True,
                ),
            )
        except TrialBudgetMismatch:
            raise CodedError(
                409, "TRIAL_BUDGET_MISMATCH", "请在冻结方案的币种和预算内试跑"
            ) from None
        except TrialConnectionMismatch:
            raise CodedError(
                409, "TRIAL_CONNECTION_MISMATCH", "请选择绑定同一助手构建的连接"
            ) from None
        response.headers[replay_header] = str(replayed).lower()
        return result


@router.get(trial_path + "/{trial_id}", operation_id="getConfigurationTrial")
def read_trial(
    project_id: Key,
    assessment_id: UUID,
    trial_id: UUID,
    operator: AssessmentOperator,
    response: Response,
) -> FrozenConfigurationTrial:
    with _transaction(operator, response, snapshot=True) as conn:
        return get_configuration_trial(conn, operator.subject, project_id, assessment_id, trial_id)
