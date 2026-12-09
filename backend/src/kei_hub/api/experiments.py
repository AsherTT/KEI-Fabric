"""Project-scoped endpoints for local evaluation suites and experiment manifests."""

from contextlib import contextmanager
from uuid import UUID, uuid5

from fastapi import APIRouter, HTTPException, Response
from pydantic import ValidationError
from sqlalchemy.exc import DBAPIError, SQLAlchemyError

from kei_hub.api.projects import (
    AssessmentOperator,
    CodedError,
    ErrorDetail,
    Limit,
    Offset,
    Operator,
    Registry,
    no_store,
    page_responses,
    project_transaction,
    require_cutover_writer,
    write_responses,
)
from kei_hub.modules.assessments import (
    AssessmentRequest,
    AssessmentSummary,
    FrozenAssessment,
    freeze_assessment,
    get_assessment,
    list_assessments,
)
from kei_hub.modules.attempt_evidence import (
    AttemptEvidence,
    AttemptReference,
    AvailableEvidence,
    EvidenceReadback,
    get_evidence,
    record_evidence,
)
from kei_hub.modules.experiment_comparison import (
    AttemptNumber,
    AttemptOutput,
    ExperimentComparison,
    OutputAttempt,
    compare_experiment,
    save_attempt,
)
from kei_hub.modules.experiments import (
    EvaluationNotFound,
    ExperimentRequest,
    ExperimentSort,
    ExperimentSummary,
    FrozenExperiment,
    ManifestIntegrityError,
    SnapshotRetryRequired,
    SuiteDefinition,
    SuiteVersion,
    SuiteVersionSummary,
    freeze_experiment,
    get_experiment,
    get_suite,
    list_experiments,
    list_suite_versions,
    publish_suite,
    snapshot_digest,
)
from kei_hub.modules.issues import (
    CaseWorkflow,
    Issue,
    IssueRequest,
    QualityActionConflict,
    Retest,
    RetestDecision,
    RetestRequest,
    RetestSubmission,
    UnlinkedIssue,
    create_issue,
    create_retest,
    decide_retest,
    get_case_workflow,
    get_issue,
    get_retest,
)
from kei_hub.modules.projects import EnrollmentConflict, Key
from kei_hub.modules.scenario_comparison_evidence import ComparisonSourceConflict
from kei_hub.modules.scenario_issue_evidence import ScenarioRetestSubmission
from kei_hub.modules.scenario_issues import (
    FrozenBaselineAdoption,
    ScenarioIssue,
    ScenarioIssueRequest,
    ScenarioRetest,
    decide_scenario_retest,
    find_scenario_issue,
    open_scenario_issue,
    open_scenario_retest,
    read_baseline_history,
    read_scenario_retest,
)
from kei_hub.modules.verifier import (
    Diagnosis,
    DiagnosisNotApplicable,
    DiagnosisRequest,
    DiagnosisSubmission,
    get_diagnosis,
    submit_diagnosis,
)

router = APIRouter(prefix="/api/v1/projects/{project_id}")
suite_version_path = "/suites/{suite_id}/versions/{version_id}"
experiment_path = "/experiments/{experiment_id}"
output_path = experiment_path + "/outputs/{version_id}/{case_id}/{attempt}"
assessment_responses = {401: {"model": ErrorDetail}, 404: {"model": ErrorDetail}}
DEFAULT_SNAPSHOT_WRITE_ATTEMPTS = 3


@contextmanager
def evaluation_transaction_errors():
    try:
        yield
    except EvaluationNotFound:
        raise HTTPException(404, "评测资料不存在或无权访问", headers=no_store) from None
    except DiagnosisNotApplicable:
        raise CodedError(409, "DIAGNOSIS_NOT_APPLICABLE", "请选择当前退化的候选尝试") from None
    except QualityActionConflict as exc:
        raise CodedError(409, exc.code, str(exc)) from None
    except ComparisonSourceConflict as exc:
        raise CodedError(409, "COMPARISON_SOURCE_CONFLICT", str(exc)) from None
    except EnrollmentConflict:
        raise CodedError(
            409, "IDEMPOTENCY_CONFLICT", "该编号已固定其他内容，请使用新编号"
        ) from None
    except (ManifestIntegrityError, SnapshotRetryRequired, SQLAlchemyError, ValidationError):
        raise HTTPException(503, "评测记录暂不可用", headers=no_store) from None


@contextmanager
def _transaction(
    operator: Registry, response: Response, write_project=None, *, snapshot=False,
    writer=None, starts_work=False,
):
    with evaluation_transaction_errors(), project_transaction(
        operator, response, write_project, snapshot=snapshot, writer=writer, starts_work=starts_work,
    ) as connection:
        yield connection


def write_snapshot(
    operator, response, project_id, write, *, attempts=DEFAULT_SNAPSHOT_WRITE_ATTEMPTS, writer=None,
):
    with evaluation_transaction_errors():
        for retries_left in range(attempts - 1, -1, -1):
            try:
                with project_transaction(
                    operator, response, project_id, snapshot=True, writer=writer,
                ) as conn:
                    return write(conn)
            except (DBAPIError, SnapshotRetryRequired) as exc:
                # Earlier reads may precede a competing commit. Retry with a fresh snapshot.
                if not retries_left or (
                    isinstance(exc, DBAPIError) and getattr(exc.orig, "sqlstate", None) != "40001"
                ):
                    raise


@router.put(
    suite_version_path,
    response_model=SuiteVersion,
    operation_id="publishSuiteVersion",
    responses=write_responses,
)
def publish_suite_version(
    project_id: Key,
    suite_id: Key,
    version_id: Key,
    body: SuiteDefinition,
    operator: Operator,
    response: Response,
) -> SuiteVersion:
    with _transaction(operator, response, project_id) as connection:
        return publish_suite(connection, operator.subject, project_id, suite_id, version_id, body)


@router.get(suite_version_path, response_model=SuiteVersion, operation_id="getSuiteVersion")
def read_suite_version(
    project_id: Key,
    suite_id: Key,
    version_id: Key,
    operator: Operator,
    response: Response,
) -> SuiteVersion:
    with _transaction(operator, response) as connection:
        return get_suite(connection, operator.subject, project_id, suite_id, version_id)


@router.get("/suite-versions", operation_id="listSuiteVersions", responses=assessment_responses)
def read_suite_versions(
    project_id: Key, operator: AssessmentOperator, response: Response
) -> list[SuiteVersionSummary]:
    with _transaction(operator, response, snapshot=True) as connection:
        return list_suite_versions(connection, operator.subject, project_id)


@router.post(
    "/assessments", status_code=201, operation_id="createAssessment",
    responses={**assessment_responses, **write_responses},
)
def create_assessment(
    project_id: Key, body: AssessmentRequest, operator: AssessmentOperator, response: Response
) -> FrozenAssessment:
    with _transaction(operator, response, project_id) as connection:
        return freeze_assessment(connection, operator.subject, project_id, body)


@router.get("/assessments", operation_id="listAssessments", responses=assessment_responses)
def read_assessments(
    project_id: Key, operator: AssessmentOperator, response: Response
) -> list[AssessmentSummary]:
    with _transaction(operator, response, snapshot=True) as connection:
        return list_assessments(connection, operator.subject, project_id)


@router.get(
    "/assessments/{assessment_id}", operation_id="getAssessment", responses=assessment_responses
)
def read_assessment(
    project_id: Key, assessment_id: UUID, operator: AssessmentOperator, response: Response
) -> FrozenAssessment:
    with _transaction(operator, response) as connection:
        return get_assessment(connection, operator.subject, project_id, assessment_id)


@router.post(
    "/experiments",
    response_model=FrozenExperiment,
    status_code=201,
    operation_id="freezeExperiment",
    responses=write_responses,
)
def create_experiment(
    project_id: Key,
    body: ExperimentRequest,
    operator: Operator,
    response: Response,
) -> FrozenExperiment:
    with _transaction(operator, response, project_id, writer="legacy") as connection:
        return freeze_experiment(connection, operator.subject, project_id, body)


@router.get("/experiments", operation_id="listExperiments", responses=page_responses)
def read_experiments(
    project_id: Key,
    operator: Operator,
    response: Response,
    limit: Limit | None = None,
    offset: Offset = 0,
    sort: ExperimentSort = "id",
) -> list[ExperimentSummary]:
    with _transaction(operator, response, snapshot=True) as connection:
        items, total = list_experiments(
            connection, operator.subject, project_id, limit, offset, sort, with_total=True
        )
        response.headers["X-Total-Count"] = str(total)
        return items


@router.get(experiment_path, response_model=FrozenExperiment, operation_id="getExperiment")
def read_experiment(
    project_id: Key,
    experiment_id: UUID,
    operator: Operator,
    response: Response,
) -> FrozenExperiment:
    with _transaction(operator, response) as connection:
        return get_experiment(connection, operator.subject, project_id, experiment_id)


@router.put(
    output_path,
    operation_id="saveExperimentOutput",
    responses=write_responses,
)
def save_experiment_output(
    project_id: Key,
    experiment_id: UUID,
    version_id: Key,
    case_id: Key,
    attempt: AttemptNumber,
    body: AttemptOutput,
    operator: Operator,
    response: Response,
) -> OutputAttempt:
    with _transaction(operator, response, project_id, writer="legacy") as connection:
        return save_attempt(
            connection,
            operator.subject,
            project_id,
            experiment_id,
            version_id,
            case_id,
            OutputAttempt(attempt=attempt, output=body),
        )


@router.get(experiment_path + "/comparison", operation_id="compareExperiment")
def read_experiment_comparison(
    project_id: Key,
    experiment_id: UUID,
    operator: Operator,
    response: Response,
    candidate_version_id: Key | None = None,
) -> ExperimentComparison:
    with _transaction(operator, response) as connection:
        return compare_experiment(
            connection, operator.subject, project_id, experiment_id, candidate_version_id
        )


@router.put(
    output_path + "/evidence",
    response_model=AvailableEvidence,
    operation_id="saveAttemptEvidence",
    responses=write_responses,
)
def publish_attempt_evidence(
    project_id: Key,
    experiment_id: UUID,
    version_id: Key,
    case_id: Key,
    attempt: AttemptNumber,
    body: AttemptEvidence,
    operator: Operator,
    response: Response,
) -> AvailableEvidence:
    target = AttemptReference(project_id, experiment_id, version_id, case_id, attempt)
    with _transaction(operator, response, project_id, writer="legacy") as connection:
        return record_evidence(connection, operator.subject, target, body)


@router.get(
    output_path + "/evidence", response_model=EvidenceReadback, operation_id="getAttemptEvidence"
)
def read_attempt_evidence(
    project_id: Key,
    experiment_id: UUID,
    version_id: Key,
    case_id: Key,
    attempt: AttemptNumber,
    operator: Operator,
    response: Response,
) -> EvidenceReadback:
    target = AttemptReference(project_id, experiment_id, version_id, case_id, attempt)
    with _transaction(operator, response) as connection:
        return get_evidence(connection, operator.subject, target)


@router.get(experiment_path + "/cases/{case_id}/workflow", operation_id="getCaseWorkflow")
def read_case_workflow(
    project_id: Key, experiment_id: UUID, case_id: Key, operator: Operator, response: Response
) -> CaseWorkflow:
    with _transaction(operator, response) as connection:
        return get_case_workflow(connection, operator.subject, project_id, experiment_id, case_id)


@router.post(
    "/diagnoses",
    response_model=Diagnosis,
    status_code=202,
    operation_id="submitDiagnosis",
    responses=write_responses,
)
def create_diagnosis(
    project_id: Key, body: DiagnosisSubmission, operator: Operator, response: Response
) -> Diagnosis:
    request_id = body.id or uuid5(
        body.experiment_id,
        f"diagnosis:{body.version_id}:{body.case_id}:{body.attempt}:{body.max_rechecks}",
    )
    request = DiagnosisRequest(id=request_id, **body.model_dump(exclude={"id"}))
    with _transaction(operator, response, project_id, writer="legacy") as connection:
        return submit_diagnosis(
            connection, subject=operator.subject, project_id=project_id, body=request
        )


@router.get("/diagnoses/{diagnosis_id}", response_model=Diagnosis, operation_id="getDiagnosis")
def read_diagnosis(
    project_id: Key, diagnosis_id: UUID, operator: Operator, response: Response
) -> Diagnosis:
    with _transaction(operator, response) as connection:
        return get_diagnosis(
            connection, subject=operator.subject, project_id=project_id, diagnosis_id=diagnosis_id
        )


@router.post(
    "/issues",
    response_model=Issue | ScenarioIssue,
    status_code=201,
    operation_id="openEvaluationIssue",
    responses=write_responses,
)
def open_issue(
    project_id: Key, body: IssueRequest | ScenarioIssueRequest, operator: Operator, response: Response
) -> Issue | ScenarioIssue:
    if isinstance(body, ScenarioIssueRequest):
        return write_snapshot(
            operator, response, project_id,
            lambda conn: open_scenario_issue(conn, operator.subject, project_id, body),
            writer="scenario",
        )
    with _transaction(operator, response, project_id, writer="legacy") as connection:
        return create_issue(connection, operator.subject, project_id, body)


@router.get("/issues/{issue_id}", operation_id="getEvaluationIssue")
def read_issue(
    project_id: Key, issue_id: UUID, operator: Operator, response: Response
) -> Issue | UnlinkedIssue | ScenarioIssue:
    with _transaction(operator, response, snapshot=True) as connection:
        scenario = find_scenario_issue(connection, operator.subject, project_id, issue_id)
        if scenario is not None:
            return scenario
        return get_issue(connection, operator.subject, project_id, issue_id)


@router.post(
    "/issues/{issue_id}/retests",
    response_model=Retest | ScenarioRetest,
    status_code=201,
    operation_id="openIssueRetest",
    responses=write_responses,
)
def open_retest(
    project_id: Key, issue_id: UUID, body: RetestSubmission | ScenarioRetestSubmission,
    operator: Operator, response: Response
) -> Retest | ScenarioRetest:
    if isinstance(body, ScenarioRetestSubmission):
        def write(conn):
            issue = find_scenario_issue(conn, operator.subject, project_id, issue_id)
            if issue is None:
                raise QualityActionConflict("请为旧版问题使用对应的复测请求")
            request_id = body.id or uuid5(issue_id, snapshot_digest(body.model_dump(mode="json", exclude={"id"})))
            return open_scenario_retest(conn, operator.subject, issue, request_id, body)

        return write_snapshot(operator, response, project_id, write, writer="scenario")
    request_id = body.id or uuid5(
        issue_id, f"retest:{body.repair_version_id}:{body.control_case_id}"
    )
    request = RetestRequest(id=request_id, **body.model_dump(exclude={"id"}))
    with _transaction(operator, response, project_id, writer="legacy") as connection:
        if find_scenario_issue(connection, operator.subject, project_id, issue_id) is not None:
            raise QualityActionConflict("请为场景问题提供成对复测证据")
        return create_retest(connection, operator.subject, project_id, issue_id, request)


@router.get(
    "/issues/{issue_id}/retests/{retest_id}", response_model=Retest | ScenarioRetest, operation_id="getIssueRetest"
)
def read_retest(
    project_id: Key, issue_id: UUID, retest_id: UUID, operator: Operator, response: Response
) -> Retest | ScenarioRetest:
    with _transaction(operator, response, snapshot=True) as connection:
        issue = find_scenario_issue(connection, operator.subject, project_id, issue_id)
        if issue is not None:
            return read_scenario_retest(connection, operator.subject, issue, retest_id)
        return get_retest(connection, operator.subject, project_id, issue_id, retest_id)


@router.put(
    "/issues/{issue_id}/retests/{retest_id}/decision",
    response_model=Retest | ScenarioRetest,
    operation_id="recordRetestDecision",
    responses=write_responses,
)
def record_decision(
    project_id: Key,
    issue_id: UUID,
    retest_id: UUID,
    body: RetestDecision,
    operator: Operator,
    response: Response,
) -> Retest | ScenarioRetest:
    def write(conn):
        issue = find_scenario_issue(conn, operator.subject, project_id, issue_id)
        if issue is not None:
            require_cutover_writer(conn, project_id, "scenario")
            return decide_scenario_retest(conn, operator.subject, issue, retest_id, body)
        require_cutover_writer(conn, project_id, "legacy")
        return decide_retest(conn, operator.subject, project_id, issue_id, retest_id, body)

    return write_snapshot(operator, response, project_id, write)


@router.get("/scenarios/{scenario_id}/baseline-history", operation_id="getScenarioBaselineHistory")
def baseline_history(
    project_id: Key, scenario_id: UUID, agent_id: Key, operator: Operator, response: Response,
) -> list[FrozenBaselineAdoption]:
    with _transaction(operator, response, snapshot=True) as connection:
        return read_baseline_history(connection, operator.subject, project_id, scenario_id, agent_id)
