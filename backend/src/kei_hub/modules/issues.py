"""Register diagnosed regressions and record decisions on frozen repair retests."""

from datetime import UTC, datetime
from typing import Literal
from uuid import UUID, uuid4

from pydantic import AwareDatetime, Field
from sqlalchemy import (
    Column,
    DateTime,
    ForeignKeyConstraint,
    Index,
    String,
    Table,
    Uuid,
    func,
    select,
)
from sqlalchemy.dialects.postgresql import JSONB, insert
from sqlalchemy.engine import Connection, RowMapping

from kei_hub.modules.experiment_comparison import (
    CaseJudgment,
    OutputAttempt,
    compare_experiment,
    require_output_target,
    save_attempt,
)
from kei_hub.modules.experiments import (
    EvaluationNotFound,
    ExperimentRequest,
    FrozenExperiment,
    ManifestIntegrityError,
    freeze_experiment,
    get_experiment,
)
from kei_hub.modules.projects import (
    Digest,
    EnrollmentConflict,
    Key,
    Label,
    Record,
    VersionInfo,
    memberships,
    metadata,
    permitted_projects,
    projects,
)
from kei_hub.modules.verifier import Diagnosis, DiagnosisReport, find_case_diagnosis, get_diagnosis

issues = Table(
    "evaluation_issues",
    metadata,
    Column("project_id", String(64), primary_key=True),
    Column("id", Uuid, primary_key=True),
    Column("diagnosis_id", Uuid),
    Column("scenario_source_key", String(64)),
    Column("scenario_source", JSONB),
    Column("scenario_source_sha256", String(64)),
    Column("assignee", String(64), nullable=False),
    Column("opened_by", String(64), nullable=False),
    Column("created_at", DateTime(timezone=True), nullable=False, server_default=func.now()),
    ForeignKeyConstraint(("project_id",), ("projects.id",), name="fk_evaluation_issues_project"),
    ForeignKeyConstraint(
        ("project_id", "diagnosis_id"),
        ("evaluation_diagnoses.project_id", "evaluation_diagnoses.id"),
        name="fk_evaluation_issues_diagnosis",
    ),
)
Index(
    "uq_evaluation_issues_project_diagnosis",
    issues.c.project_id,
    issues.c.diagnosis_id,
    unique=True,
    postgresql_where=issues.c.diagnosis_id.is_not(None),
)
Index(
    "uq_evaluation_issues_scenario_source",
    issues.c.project_id,
    issues.c.scenario_source_key,
    unique=True,
    postgresql_where=issues.c.scenario_source_key.is_not(None),
)

retests = Table(
    "evaluation_retests",
    metadata,
    Column("project_id", String(64), primary_key=True),
    Column("id", Uuid, primary_key=True),
    Column("issue_id", Uuid, nullable=False),
    Column("experiment_id", Uuid),
    Column("repair_version_id", String(64), nullable=False),
    Column("control_case_id", String(64), nullable=False),
    Column("control_original", JSONB, nullable=False),
    Column("created_at", DateTime(timezone=True), nullable=False, server_default=func.now()),
    Column("decision", JSONB),
    Column("scenario_snapshot", JSONB),
    Column("scenario_sha256", String(64)),
    Column("scenario_request_sha256", String(64)),
    ForeignKeyConstraint(
        ("project_id", "issue_id"), ("evaluation_issues.project_id", "evaluation_issues.id")
    ),
    ForeignKeyConstraint(
        ("project_id", "experiment_id"),
        ("evaluation_experiments.project_id", "evaluation_experiments.id"),
    ),
)


class IssueRequest(Record):
    diagnosis_id: UUID
    assignee: Key


class IssueRecord(Record):
    id: UUID
    project_id: Key
    assignee: Key
    opened_by: Key
    created_at: AwareDatetime
    state: Literal["open", "verified"]


class Issue(IssueRecord):
    diagnosis_id: UUID
    diagnosis: Diagnosis


class UnlinkedIssue(IssueRecord):
    diagnosis_id: None = None
    diagnosis: None = None


class RetestSubmission(Record):
    id: UUID | None = None
    repair_version_id: Key
    control_case_id: Key


class RetestRequest(RetestSubmission):
    id: UUID = Field()


class RetestCase(Record):
    case_id: Key
    original: CaseJudgment
    repaired: CaseJudgment


class RetestResults(Record):
    wrong_case: RetestCase
    control_case: RetestCase
    assessment: Literal["pending", "hold", "eligible"]


class RetestDecision(Record):
    choice: Literal["hold", "adoptable"]
    reason: Label


class RecordedDecision(RetestDecision):
    operator: Key
    decided_at: AwareDatetime


class DecisionSnapshot(Record):
    record: RecordedDecision
    results: RetestResults


class Retest(RetestRequest):
    project_id: Key
    issue_id: UUID
    experiment_id: UUID
    repair_manifest_sha256: Digest
    repair_version: VersionInfo
    created_at: AwareDatetime
    results: RetestResults
    decision: RecordedDecision | None


class CaseWorkflow(Record):
    diagnosis: Diagnosis | None = None
    issue: Issue | None = None
    retest: Retest | None = None
    assignees: list[Key] = Field(default_factory=list)


class QualityActionConflict(ValueError):
    """The selected quality record is not ready for the requested action."""

    code = "CONFLICT"


class RetestAlreadyDecided(QualityActionConflict):
    code = "RETEST_ALREADY_DECIDED"


def adopted_retests(project_id: str, issue_id: UUID):
    return select(retests).where(
        retests.c.project_id == project_id,
        retests.c.issue_id == issue_id,
        retests.c.decision["record"]["choice"].astext == "adoptable",
    )


def issue_state(connection: Connection, row: RowMapping) -> Literal["open", "verified"]:
    adopted = adopted_retests(row["project_id"], row["id"])
    return "verified" if connection.scalar(select(adopted.exists())) else "open"


def _issue_view(connection: Connection, row: RowMapping, diagnosis: Diagnosis | None):
    model = Issue if diagnosis is not None else UnlinkedIssue
    return model(
        **{key: row[key] for key in (*IssueRecord.model_fields, "diagnosis_id") if key != "state"},
        state=issue_state(connection, row),
        diagnosis=diagnosis,
    )


def issue_row(
    connection: Connection, subject: str, project_id: str, issue_id: UUID, *, lock=False
) -> RowMapping:
    access = permitted_projects(subject).where(projects.c.id == project_id).exists()
    statement = select(issues).filter_by(project_id=project_id, id=issue_id).where(access)
    if lock:
        statement = statement.with_for_update()
    row = connection.execute(statement).mappings().one_or_none()
    if row is None:
        raise EvaluationNotFound
    return row


def _issue_diagnosis(connection, subject, project_id, issue_id, *, lock=False) -> Diagnosis:
    row = issue_row(connection, subject, project_id, issue_id, lock=lock)
    if row["diagnosis_id"] is None:
        raise QualityActionConflict("请先关联原诊断")
    return get_diagnosis(connection, subject, project_id, row["diagnosis_id"])


def _report(diagnosis: Diagnosis) -> DiagnosisReport:
    if diagnosis.report is None:
        raise QualityActionConflict("请等待原诊断完成")
    return diagnosis.report


def create_issue(
    connection: Connection, subject: str, project_id: str, body: IssueRequest
) -> Issue:
    diagnosis = get_diagnosis(connection, subject, project_id, body.diagnosis_id)
    _report(diagnosis)
    if (
        connection.scalar(
            select(memberships.c.subject).filter_by(project_id=project_id, subject=body.assignee)
        )
        is None
    ):
        raise EvaluationNotFound
    statement = (
        insert(issues)
        .values(
            project_id=project_id,
            id=uuid4(),
            diagnosis_id=body.diagnosis_id,
            assignee=body.assignee,
            opened_by=subject,
        )
        .on_conflict_do_nothing(
            index_elements=[issues.c.project_id, issues.c.diagnosis_id],
            index_where=issues.c.diagnosis_id.is_not(None),
        )
        .returning(issues)
    )
    row = connection.execute(statement).mappings().one_or_none()
    if row is None:
        row = (
            connection.execute(
                select(issues).filter_by(project_id=project_id, diagnosis_id=body.diagnosis_id)
            )
            .mappings()
            .one()
        )
        if row["assignee"] != body.assignee:
            raise EnrollmentConflict
    return _issue_view(connection, row, diagnosis)


def get_issue(
    connection: Connection, subject: str, project_id: str, issue_id: UUID
) -> Issue | UnlinkedIssue:
    row = issue_row(connection, subject, project_id, issue_id)
    diagnosis = (
        get_diagnosis(connection, subject, project_id, row["diagnosis_id"])
        if row["diagnosis_id"]
        else None
    )
    return _issue_view(connection, row, diagnosis)


def retest_row(connection: Connection, project_id: str, retest_id: UUID, *, lock=False):
    statement = select(retests).filter_by(project_id=project_id, id=retest_id)
    if lock:
        statement = statement.with_for_update()
    return connection.execute(statement).mappings().one_or_none()


def _retest_view(
    connection: Connection, subject: str, diagnosis: Diagnosis, row: RowMapping
) -> Retest:
    project_id = diagnosis.project_id
    experiment_id = row["experiment_id"]
    if row["decision"] is not None:
        snapshot = DecisionSnapshot.model_validate(row["decision"])
        frozen = get_experiment(connection, subject, project_id, experiment_id)
        results, decision = snapshot.results, snapshot.record
    else:
        frozen = compare_experiment(connection, subject, project_id, experiment_id)
        scored = {case.case_id: case.candidate for case in frozen.cases}
        wrong = _report(diagnosis).comparison.candidate
        control = CaseJudgment.model_validate(row["control_original"])
        wrong_case = RetestCase(
            case_id=diagnosis.case_id, original=wrong, repaired=scored[diagnosis.case_id]
        )
        control_id = row["control_case_id"]
        control_case = RetestCase(case_id=control_id, original=control, repaired=scored[control_id])
        statuses = (wrong_case.repaired.status, control_case.repaired.status)
        results = RetestResults(
            wrong_case=wrong_case,
            control_case=control_case,
            assessment="hold"
            if "failed" in statuses
            else "pending"
            if "unjudged" in statuses
            else "eligible",
        )
        decision = None
    return Retest(
        **{k: row[k] for k in RetestRequest.model_fields},
        project_id=project_id,
        issue_id=row["issue_id"],
        experiment_id=experiment_id,
        repair_manifest_sha256=frozen.manifest_sha256,
        repair_version=frozen.manifest.candidate,
        created_at=row["created_at"],
        results=results,
        decision=decision,
    )


def _freeze_retest(
    connection: Connection, subject: str, diagnosis: Diagnosis, body: RetestRequest
) -> tuple[FrozenExperiment, CaseJudgment]:
    report = _report(diagnosis)
    project = diagnosis.project_id
    original = compare_experiment(
        connection, subject, project, diagnosis.experiment_id, diagnosis.version_id
    )
    manifest = original.manifest
    candidate = next(
        version for version in manifest.candidate_versions if version.id == diagnosis.version_id
    )
    if original.manifest_sha256 != report.manifest_sha256:
        raise ManifestIntegrityError
    if body.repair_version_id in (manifest.baseline.id, candidate.id):
        raise QualityActionConflict("请选择不同于原基准和候选的修复版本")
    if body.control_case_id == diagnosis.case_id:
        raise QualityActionConflict("对照题须不同于原错题")
    control = next(
        (case.candidate for case in original.cases if case.case_id == body.control_case_id), None
    )
    if control is None:
        raise EvaluationNotFound
    if control.status != "passed" or control.attempt is None:
        raise QualityActionConflict("对照题须在原候选中判为通过")
    experiment = freeze_experiment(
        connection,
        subject,
        project,
        ExperimentRequest(
            id=uuid4(),
            suite_id=manifest.suite.suite_id,
            suite_version_id=manifest.suite.version_id,
            agent_id=candidate.agent_id,
            baseline_version_id=candidate.id,
            candidate_version_id=body.repair_version_id,
            as_of=manifest.as_of,
        ),
    )
    if experiment.manifest.suite != manifest.suite or experiment.manifest.baseline.model_dump(
        exclude={"created_at"}
    ) != candidate.model_dump(exclude={"created_at"}):
        raise ManifestIntegrityError
    prior = report.comparison.candidate.attempt
    if prior is None or prior.attempt != diagnosis.attempt:
        raise ManifestIntegrityError
    for case_id, previous in ((diagnosis.case_id, prior), (body.control_case_id, control.attempt)):
        save_attempt(
            connection,
            subject,
            project,
            experiment.manifest.id,
            candidate.id,
            case_id,
            OutputAttempt(attempt=1, output=previous.output),
        )
    return experiment, control


def create_retest(
    connection: Connection, subject: str, project_id: str, issue_id: UUID, body: RetestRequest
) -> Retest:
    diagnosis = _issue_diagnosis(connection, subject, project_id, issue_id, lock=True)
    row = retest_row(connection, project_id, body.id)
    if row is not None:
        if (
            row["scenario_snapshot"] is not None
            or row["issue_id"] != issue_id
            or any(row[k] != v for k, v in body.model_dump().items())
        ):
            raise EnrollmentConflict
        try:
            return _retest_view(connection, subject, diagnosis, row)
        except EvaluationNotFound:
            raise EnrollmentConflict from None

    experiment, control = _freeze_retest(connection, subject, diagnosis, body)
    statement = (
        insert(retests)
        .values(
            project_id=project_id,
            issue_id=issue_id,
            experiment_id=experiment.manifest.id,
            control_original=control.model_dump(mode="json"),
            **body.model_dump(),
        )
        .on_conflict_do_nothing()
        .returning(retests)
    )
    row = connection.execute(statement).mappings().one_or_none()
    if row is None:
        raise EnrollmentConflict
    return _retest_view(connection, subject, diagnosis, row)


def get_retest(
    connection: Connection, subject: str, project_id: str, issue_id: UUID, retest_id: UUID
) -> Retest:
    diagnosis = _issue_diagnosis(connection, subject, project_id, issue_id)
    row = retest_row(connection, project_id, retest_id)
    if row is None or row["issue_id"] != issue_id:
        raise EvaluationNotFound
    return _retest_view(connection, subject, diagnosis, row)


def get_case_workflow(
    connection: Connection, subject: str, project_id: str, experiment_id: UUID, case_id: str
) -> CaseWorkflow:
    manifest = get_experiment(connection, subject, project_id, experiment_id).manifest
    version_id = manifest.candidate.id
    require_output_target(manifest, version_id, case_id)
    diagnosis = find_case_diagnosis(connection, project_id, experiment_id, version_id, case_id)
    if diagnosis is None or diagnosis.report is None:
        return CaseWorkflow(diagnosis=diagnosis)

    issue = (
        connection.execute(
            select(issues).filter_by(project_id=project_id, diagnosis_id=diagnosis.id)
        )
        .mappings()
        .one_or_none()
    )
    if issue is None:
        assignees = connection.scalars(
            select(memberships.c.subject)
            .filter_by(project_id=project_id)
            .order_by(memberships.c.subject)
        )
        return CaseWorkflow(diagnosis=diagnosis, assignees=list(assignees))

    retest = (
        connection.execute(
            select(retests)
            .filter_by(project_id=project_id, issue_id=issue["id"])
            .order_by(retests.c.created_at.desc(), retests.c.id.desc())
            .limit(1)
        )
        .mappings()
        .one_or_none()
    )
    return CaseWorkflow(
        diagnosis=diagnosis,
        issue=_issue_view(connection, issue, diagnosis),
        retest=_retest_view(connection, subject, diagnosis, retest) if retest is not None else None,
    )


def decide_retest(
    connection: Connection,
    subject: str,
    project_id: str,
    issue_id: UUID,
    retest_id: UUID,
    body: RetestDecision,
) -> Retest:
    diagnosis = _issue_diagnosis(connection, subject, project_id, issue_id)
    row = retest_row(connection, project_id, retest_id, lock=True)
    if row is None or row["issue_id"] != issue_id:
        raise EvaluationNotFound
    current = _retest_view(connection, subject, diagnosis, row)
    if current.decision is not None:
        if (current.decision.operator, current.decision.choice, current.decision.reason) != (
            subject,
            body.choice,
            body.reason,
        ):
            raise RetestAlreadyDecided("复测已裁定，无法改写原判断")
        return current
    if body.choice == "adoptable" and current.results.assessment != "eligible":
        raise QualityActionConflict("原错题和对照题在修复版通过后方可记录采纳")
    decision = RecordedDecision(**body.model_dump(), operator=subject, decided_at=datetime.now(UTC))
    snapshot = DecisionSnapshot(record=decision, results=current.results)
    connection.execute(
        retests.update()
        .where(retests.c.project_id == project_id, retests.c.id == retest_id)
        .values(decision=snapshot.model_dump(mode="json"))
    )
    return current.model_copy(update={"decision": decision})
