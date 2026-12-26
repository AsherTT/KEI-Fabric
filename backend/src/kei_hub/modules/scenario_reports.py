"""Persist a scenario judgment and its links to the original evidence."""

from datetime import UTC, datetime
from typing import Literal
from uuid import NAMESPACE_URL, UUID, uuid5

from pydantic import AwareDatetime, Field
from sqlalchemy import Column, ForeignKeyConstraint, Integer, String, Table, Uuid, select
from sqlalchemy.dialects.postgresql import JSONB, insert
from sqlalchemy.engine import Connection

from kei_hub.modules.assessment_inputs import EvidenceId, SimpleBasis
from kei_hub.modules.assessment_reports import (
    AssessmentFinding,
    FindingEvidence,
    build_finding_evidence,
)
from kei_hub.modules.assessment_runs import (
    AssessmentRunImport,
    FrozenAssessmentRun,
    assessment_runs,
    bind_assessment_run,
    load_run_basis,
    save_assessment_run,
)
from kei_hub.modules.assessments import (
    AssessmentAccess,
    AssessmentBudget,
    AssessmentCheck,
    AssessmentRequest,
    FrozenAssessment,
    ScenarioSelection,
    freeze_assessment,
    get_assessment,
)
from kei_hub.modules.experiments import (
    EvaluationCase,
    EvaluationNotFound,
    ManifestIntegrityError,
    can_access_project,
    snapshot_digest,
)
from kei_hub.modules.holdout_access import require_visible_evidence, visible_evidence
from kei_hub.modules.projects import Digest, EnrollmentConflict, Key, Record, metadata
from kei_hub.modules.scenario_library import ScenarioVersion, get_version, scenario_versions
from kei_hub.modules.scenario_scoring import (
    ScenarioCriterionScore,
    ScenarioRunScore,
    match_published_case,
    score_run,
)

scenario_reports = Table(
    "evaluation_scenario_reports",
    metadata,
    Column("project_id", String(64), primary_key=True),
    Column("id", Uuid, primary_key=True),
    Column("run_id", String(96), nullable=False),
    Column("scenario_id", Uuid, nullable=False),
    Column("scenario_version", Integer, nullable=False),
    Column("request_sha256", String(64), nullable=False),
    Column("snapshot", JSONB, nullable=False),
    Column("sha256", String(64), nullable=False),
    ForeignKeyConstraint(("project_id", "run_id"), tuple(assessment_runs.primary_key.columns)),
    ForeignKeyConstraint(
        ("project_id", "scenario_id", "scenario_version"),
        tuple(scenario_versions.primary_key.columns),
    ),
)


class ImportScenarioReport(Record):
    kind: Literal["import"]
    agent_id: Key
    version_id: Key
    case_id: Key
    assessment_id: UUID | None = None
    record: AssessmentRunImport


class RejudgeScenarioReport(Record):
    kind: Literal["rejudge"]
    request_id: UUID
    run_id: EvidenceId


ScenarioReportRequest = ImportScenarioReport | RejudgeScenarioReport


class ReportEvidenceLinks(Record):
    diagnostics_path: str
    checks: dict[Key, str]


class ScenarioReportSnapshot(Record):
    id: UUID
    kind: Literal["import", "rejudge"]
    created_at: AwareDatetime
    created_by: Key
    execution_performed: Literal[False] = False
    collector: EvidenceId | None
    report_path: str
    original_report_path: str | None
    score: ScenarioRunScore
    evidence_links: ReportEvidenceLinks | None = Field(default=None, exclude_if=lambda value: value is None)


class FrozenScenarioReport(Record):
    snapshot: ScenarioReportSnapshot
    sha256: Digest


class ScenarioCheckEvidence(Record):
    report_path: str
    report_sha256: Digest
    check: ScenarioCriterionScore
    evidence: FindingEvidence


def _report_path(project_id: str, report_id: UUID) -> str:
    return f"/api/v1/projects/{project_id}/reports/v2/{report_id}"


def _report_id(project_id: str, kind: str, key: str) -> UUID:
    return uuid5(NAMESPACE_URL, f"kei-fabric:scenario-report:{kind}:{project_id}:{key}")


def _stored_report(
    conn: Connection,
    subject: str,
    project_id: str,
    report_id: UUID,
    *,
    require_visible_plan: bool = False,
) -> tuple[FrozenScenarioReport, str] | None:
    cols = scenario_reports.c
    query = select(scenario_reports).where(
        cols.project_id == project_id,
        cols.id == report_id,
        can_access_project(subject, project_id),
        visible_evidence(conn, subject, project_id, run_id=cols.run_id),
    )
    if require_visible_plan:
        run = assessment_runs.c
        query = query.where(select(1).where(
            run.project_id == cols.project_id,
            run.run_id == cols.run_id,
            visible_evidence(conn, subject, project_id, assessment_id=run.assessment_id),
        ).exists())
    row = (
        conn.execute(query)
        .mappings()
        .one_or_none()
    )
    if row is None:
        return None
    if snapshot_digest(row["snapshot"]) != row["sha256"]:
        raise ManifestIntegrityError
    report = FrozenScenarioReport(snapshot=row["snapshot"], sha256=row["sha256"])
    score = report.snapshot.score
    if (
        report.snapshot.id,
        score.binding.project_id,
        score.run_id,
        score.scenario_id,
        score.scenario_version,
    ) != (report_id, project_id, row["run_id"], row["scenario_id"], row["scenario_version"]):
        raise ManifestIntegrityError
    return report, row["request_sha256"]


def get_scenario_report(
    conn: Connection,
    subject: str,
    project_id: str,
    report_id: UUID,
    *,
    require_visible_plan: bool = False,
) -> FrozenScenarioReport:
    stored = _stored_report(conn, subject, project_id, report_id, require_visible_plan=require_visible_plan)
    if stored is None:
        raise EvaluationNotFound
    return stored[0]


def get_scenario_check_evidence(
    conn: Connection, subject: str, project_id: str, report_id: UUID, criterion_id: str,
) -> ScenarioCheckEvidence:
    report = get_scenario_report(conn, subject, project_id, report_id, require_visible_plan=True)
    score = report.snapshot.score
    check = next((item for item in score.checks if item.criterion_id == criterion_id), None)
    if check is None:
        raise EvaluationNotFound
    run, plan, scenario = load_run_basis(conn, subject, project_id, score.run_id)
    criterion = next((item for item in plan.manifest.rule.criteria if item.id == criterion_id), None)
    if criterion is None or (run.sha256, run.snapshot.binding) != (score.run_sha256, score.binding):
        raise ManifestIntegrityError
    record = run.snapshot.evidence
    answer = record.delivered_answer()
    # Old saved judgments may have used the answer annotation before the scorer was corrected.
    original = record.annotations.answer if record.annotations else None
    if score.answer_step_id and original and original.step_id == score.answer_step_id:
        answer = original
    if answer and answer.step_id != score.answer_step_id:
        answer = None

    step_id = score.answer_step_id
    finding = AssessmentFinding(
        id=criterion_id, dimension="result", rule=check.method, status=check.status,
        observation={
            "passed": "已保存的结果符合本项标准。",
            "failed": "已保存的结果与本项标准不符。",
            "pending": "已保存的结果缺少本项判定所需证据。",
        }[check.status],
        possible_causes=[], next_check="核对答复所属步骤、实收材料与冻结标准。",
        step_ids=[step_id] if step_id else [], focus_step_id=step_id, affected_materials=[],
        evidence_path=f"{report.snapshot.report_path}/checks/{criterion_id}/evidence",
    )
    return ScenarioCheckEvidence(
        report_path=report.snapshot.report_path, report_sha256=report.sha256, check=check,
        evidence=build_finding_evidence(
            conn, subject, plan, scenario, run, criterion, finding, answer,
            "kei-single-run-v1.4", include_trace=True,
        ),
    )


def _freeze_import_plan(
    conn: Connection,
    subject: str,
    published: ScenarioVersion,
    case: EvaluationCase,
    body: ImportScenarioReport,
    report_id: UUID,
    *,
    require_new=False,
) -> FrozenAssessment:
    snapshot = published.snapshot
    criterion = next(
        (item for item in snapshot.rule.criteria if item.id == case.criterion_id), None
    )
    if criterion is None:
        raise ManifestIntegrityError
    selection = ScenarioSelection(
        case_id=case.id,
        checks=[
            AssessmentCheck(
                id=criterion.id,
                condition=criterion.condition,
                required_evidence=case.expected,
                source=case.source,
                basis=SimpleBasis(
                    kind="case_result", source_ref="published-scenario", schema_version="1"
                ),
            )
        ],
    )
    return freeze_assessment(
        conn,
        subject,
        snapshot.project_id,
        AssessmentRequest(
            id=uuid5(report_id, "assessment"),
            agent_id=body.agent_id,
            version_id=body.version_id,
            suite_id=snapshot.suite_id,
            suite_version_id=snapshot.suite_version_id,
            goal=snapshot.goal,
            scenarios=[selection],
            access=AssessmentAccess(
                identity="已登记的 Agent 构建",
                allowed_data="经脱敏的运行记录和冻结资料",
                allowed_actions="导入记录并核对业务标准",
            ),
            budget=AssessmentBudget(max_external_calls=0, max_cost_cents=0, currency="CNY"),
        ),
        require_new=require_new,
    )


def _import_run(
    conn: Connection,
    subject: str,
    published: ScenarioVersion,
    body: ImportScenarioReport,
    report_id: UUID,
    *,
    require_new=False,
) -> tuple[FrozenAssessmentRun, EvaluationCase]:
    snapshot = published.snapshot
    case = next((item for item in snapshot.cases if item.id == body.case_id), None)
    if case is None:
        raise EvaluationNotFound
    if body.assessment_id is None:
        plan = _freeze_import_plan(conn, subject, published, case, body, report_id, require_new=require_new)
    else:
        plan = get_assessment(conn, subject, snapshot.project_id, body.assessment_id)
    if (plan.manifest.version.agent_id, plan.manifest.version.id) != (
        body.agent_id,
        body.version_id,
    ):
        raise EvaluationNotFound
    selected = next((item for item in plan.manifest.scenarios if item.case.id == case.id), None)
    if selected is None:
        raise EvaluationNotFound
    case = match_published_case(published, plan, selected.case)
    run = save_assessment_run(
        conn, bind_assessment_run(plan, case.id), body.record, subject=subject, require_new=require_new,
    )
    return run, case


def _replay(conn, subject, project_id, stored: tuple[FrozenScenarioReport, str], request_sha256: str) -> FrozenScenarioReport:
    report, previous_request = stored
    if previous_request != request_sha256:
        raise EnrollmentConflict("同一报告编号已用于其他请求")
    visible = get_scenario_report(conn, subject, project_id, report.snapshot.id, require_visible_plan=True)
    if visible.sha256 != report.sha256:
        raise ManifestIntegrityError
    return report


def create_scenario_report(
    conn: Connection,
    subject: str,
    project_id: str,
    scenario_id: UUID,
    version: int,
    body: ScenarioReportRequest,
    *,
    require_new=False,
) -> FrozenScenarioReport:
    published = get_version(conn, subject, project_id, scenario_id, version)
    run_id = body.record.run_id if isinstance(body, ImportScenarioReport) else body.run_id
    require_visible_evidence(conn, subject, project_id, run_id=run_id)
    key = body.record.run_id if isinstance(body, ImportScenarioReport) else str(body.request_id)
    report_id = _report_id(project_id, body.kind, key)
    request_sha256 = snapshot_digest(
        {
            "scenario_id": str(scenario_id),
            "scenario_version": version,
            "body": body.model_dump(mode="json"),
        }
    )
    stored = _stored_report(conn, subject, project_id, report_id)
    if stored is not None:
        if require_new:
            raise EnrollmentConflict("登记留出须使用新报告")
        return _replay(conn, subject, project_id, stored, request_sha256)

    original_report_path = None
    if isinstance(body, ImportScenarioReport):
        run, case = _import_run(conn, subject, published, body, report_id, require_new=require_new)
    else:
        run, plan, selected = load_run_basis(conn, subject, project_id, body.run_id)
        case = match_published_case(published, plan, selected.case)
        original = _stored_report(
            conn, subject, project_id, _report_id(project_id, "import", body.run_id)
        )
        original_report_path = (
            original[0].snapshot.report_path
            if original is not None
            else f"/api/v1/projects/{project_id}/run-records/{body.run_id}/reports/v1"
        )
    score = score_run(published, run, case)
    report_path = _report_path(project_id, report_id)
    snapshot = ScenarioReportSnapshot(
        id=report_id,
        kind=body.kind,
        created_at=datetime.now(UTC),
        created_by=subject,
        collector=run.snapshot.evidence.collector,
        score=score,
        report_path=report_path,
        original_report_path=original_report_path,
        evidence_links=ReportEvidenceLinks(
            diagnostics_path=f"{score.run_path}/reports/v1",
            checks={
                check.criterion_id: f"{report_path}/checks/{check.criterion_id}/evidence"
                for check in score.checks
            },
        ),
    )
    data = snapshot.model_dump(mode="json")
    digest = snapshot_digest(data)
    saved = conn.execute(
        insert(scenario_reports)
        .values(
            project_id=project_id,
            id=report_id,
            run_id=score.run_id,
            scenario_id=scenario_id,
            scenario_version=version,
            request_sha256=request_sha256,
            snapshot=data,
            sha256=digest,
        )
        .on_conflict_do_nothing()
        .returning(scenario_reports.c.id)
    ).scalar_one_or_none()
    if saved is not None:
        return FrozenScenarioReport(snapshot=snapshot, sha256=digest)
    # A competing insert committed. Read the stored result in a fresh READ COMMITTED statement.
    stored = _stored_report(conn, subject, project_id, report_id)
    if stored is None:
        raise ManifestIntegrityError
    return _replay(conn, subject, project_id, stored, request_sha256)
