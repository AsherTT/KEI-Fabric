"""Project-scoped endpoints for local evaluation suites and experiment manifests."""

from contextlib import contextmanager
from uuid import UUID, uuid5

from fastapi import APIRouter, HTTPException, Response
from pydantic import ValidationError
from sqlalchemy.exc import SQLAlchemyError

from kei_hub.api.projects import (
    CodedError,
    Limit,
    Offset,
    Operator,
    Registry,
    no_store,
    page_responses,
    project_transaction,
    write_responses,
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
    SuiteDefinition,
    SuiteVersion,
    freeze_experiment,
    get_experiment,
    get_suite,
    list_experiments,
    publish_suite,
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


@contextmanager
def _transaction(operator: Registry, response: Response, write_project=None, *, snapshot=False):
    try:
        with project_transaction(
            operator, response, write_project, snapshot=snapshot
        ) as connection:
            yield connection
    except EvaluationNotFound:
        raise HTTPException(404, "题本、实验或登记版本不存在或无权访问", headers=no_store) from None
    except DiagnosisNotApplicable:
        raise CodedError(409, "DIAGNOSIS_NOT_APPLICABLE", "请选择当前退化的候选尝试") from None
    except QualityActionConflict as exc:
        raise CodedError(409, exc.code, str(exc)) from None
    except EnrollmentConflict:
        raise CodedError(
            409, "IDEMPOTENCY_CONFLICT", "该编号已固定其他内容，请使用新编号"
        ) from None
    except (ManifestIntegrityError, SQLAlchemyError, ValidationError):
        raise HTTPException(503, "评测记录暂不可用", headers=no_store) from None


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
    with _transaction(operator, response, project_id) as connection:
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
    with _transaction(operator, response, project_id) as connection:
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
    with _transaction(operator, response, project_id) as connection:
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
    with _transaction(operator, response, project_id) as connection:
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
    response_model=Issue,
    status_code=201,
    operation_id="openEvaluationIssue",
    responses=write_responses,
)
def open_issue(
    project_id: Key, body: IssueRequest, operator: Operator, response: Response
) -> Issue:
    with _transaction(operator, response, project_id) as connection:
        return create_issue(connection, operator.subject, project_id, body)


@router.get("/issues/{issue_id}", operation_id="getEvaluationIssue")
def read_issue(
    project_id: Key, issue_id: UUID, operator: Operator, response: Response
) -> Issue | UnlinkedIssue:
    with _transaction(operator, response) as connection:
        return get_issue(connection, operator.subject, project_id, issue_id)


@router.post(
    "/issues/{issue_id}/retests",
    response_model=Retest,
    status_code=201,
    operation_id="openIssueRetest",
    responses=write_responses,
)
def open_retest(
    project_id: Key, issue_id: UUID, body: RetestSubmission, operator: Operator, response: Response
) -> Retest:
    request_id = body.id or uuid5(
        issue_id, f"retest:{body.repair_version_id}:{body.control_case_id}"
    )
    request = RetestRequest(id=request_id, **body.model_dump(exclude={"id"}))
    with _transaction(operator, response, project_id) as connection:
        return create_retest(connection, operator.subject, project_id, issue_id, request)


@router.get(
    "/issues/{issue_id}/retests/{retest_id}", response_model=Retest, operation_id="getIssueRetest"
)
def read_retest(
    project_id: Key, issue_id: UUID, retest_id: UUID, operator: Operator, response: Response
) -> Retest:
    with _transaction(operator, response) as connection:
        return get_retest(connection, operator.subject, project_id, issue_id, retest_id)


@router.put(
    "/issues/{issue_id}/retests/{retest_id}/decision",
    response_model=Retest,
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
) -> Retest:
    with _transaction(operator, response, project_id) as connection:
        return decide_retest(connection, operator.subject, project_id, issue_id, retest_id, body)
