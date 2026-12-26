"""Immutable, project-bound imports of sanitized observations from a single scenario run."""

from datetime import UTC, datetime
from graphlib import CycleError, TopologicalSorter
from typing import Annotated, Literal
from uuid import UUID

from pydantic import AfterValidator, AwareDatetime, Field, model_validator
from sqlalchemy import Column, ForeignKeyConstraint, String, Table, Uuid, func, select
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.engine import Connection

from kei_hub.modules.assessment_inputs import (
    EvidenceId,
    MaterialRef,
    ObservedLookupArguments,
    RecordedAnswer,
    RunAnnotations,
    SummaryText,
)
from kei_hub.modules.assessments import (
    AssessmentScenario,
    FrozenAssessment,
    assessments,
    get_assessment,
)
from kei_hub.modules.experiments import (
    EvaluationNotFound,
    ManifestIntegrityError,
    can_access_project,
    snapshot_digest,
)
from kei_hub.modules.framework_observations import (
    Coverage,
    DelegationDetails,
    FrameworkCapture,
    ObservedFields,
    ObservedMessages,
    RouteObservation,
    StepTrace,
)
from kei_hub.modules.holdout_access import (
    lock_evidence_write,
    require_visible_evidence,
    visible_evidence,
)
from kei_hub.modules.projects import Digest, Key, Record, add_record, metadata

assessment_runs = Table(
    "evaluation_assessment_runs",
    metadata,
    Column("project_id", String(64), primary_key=True),
    Column("run_id", String(96), primary_key=True),
    Column("assessment_id", Uuid, nullable=False),
    Column("snapshot", JSONB, nullable=False),
    Column("sha256", String(64), nullable=False),
    ForeignKeyConstraint(("project_id", "assessment_id"), tuple(assessments.primary_key.columns)),
)

Source = Literal["synthetic", "imported"]
RunOrigin = Literal["product_execution", "import_declaration", "unverified_record"]
Status = Literal["completed", "failed", "running", "unknown"]


def run_origin(source: Source, *, has_execution: bool, has_framework_capture: bool) -> RunOrigin:
    if has_execution:
        return "product_execution"
    if has_framework_capture or source == "imported":
        return "import_declaration"
    return "unverified_record"


def delivered_answer_text(
    *, has_execution: bool, final_output: str | None, annotated_answer: str | None,
) -> str | None:
    return final_output if has_execution else annotated_answer


def utc_time(value: datetime) -> datetime:
    try:
        return value.astimezone(UTC)
    except OverflowError:
        raise ValueError("时间超出 UTC 日期范围") from None


ObservedTime = Annotated[AwareDatetime, AfterValidator(utc_time)]


class ObservationWindow(Record):
    started_at: ObservedTime | None = None
    ended_at: ObservedTime | None = None

    @model_validator(mode="after")
    def ordered_times(self):
        if self.started_at and self.ended_at and self.ended_at < self.started_at:
            raise ValueError("结束时间早于开始时间")
        return self


class RankedMaterial(MaterialRef):
    rank: Annotated[int, Field(strict=True, ge=1, le=2_147_483_647)]


MaterialList = Annotated[list[MaterialRef], Field(max_length=100)]


class ObservedStep(ObservationWindow):
    id: EvidenceId
    parent_id: EvidenceId | None = None
    retry_of: EvidenceId | None = None
    name: SummaryText | None = None
    status: Status = "unknown"
    input_summary: SummaryText | None = None
    output_summary: SummaryText | None = None
    error_summary: SummaryText | None = None
    trace: StepTrace | None = Field(default=None, exclude_if=lambda value: value is None)


class NodeObservation(ObservedStep):
    kind: Literal["node"]
    route: RouteObservation | None = Field(default=None, exclude_if=lambda value: value is None)
    delegation: DelegationDetails | None = Field(default=None, exclude_if=lambda value: value is None)


class RetrievalObservation(ObservedStep):
    kind: Literal["retrieval"]
    retrieved: MaterialList | None = None


class RerankObservation(ObservedStep):
    kind: Literal["rerank"]
    reranked: Annotated[list[RankedMaterial], Field(max_length=100)] | None = None


class ModelObservation(ObservedStep):
    kind: Literal["model"]
    model_name: SummaryText | None = None
    context: MaterialList | None = None
    input_messages: ObservedMessages | None = Field(default=None, exclude_if=lambda value: value is None)
    parameters: ObservedFields | None = Field(default=None, exclude_if=lambda value: value is None)
    output_text: SummaryText | None = Field(default=None, exclude_if=lambda value: value is None)


class ToolObservation(ObservedStep):
    kind: Literal["tool"]
    tool_name: SummaryText | None = None
    receipt_ref: EvidenceId | None = None
    tool_version: EvidenceId | None = Field(default=None, exclude_if=lambda value: value is None)
    arguments: ObservedLookupArguments | None = Field(
        default=None, exclude_if=lambda value: value is None
    )
    returned: MaterialList | None = Field(
        default=None, exclude_if=lambda value: value is None,
        description="省略表示未采到返回，空列表表示已确认空返回。",
    )
    parameters: ObservedFields | None = Field(default=None, exclude_if=lambda value: value is None)
    result: ObservedFields | None = Field(default=None, exclude_if=lambda value: value is None)


Step = Annotated[
    NodeObservation | RetrievalObservation | RerankObservation | ModelObservation | ToolObservation,
    Field(discriminator="kind"),
]


class TrialRunLink(Record):
    batch_id: UUID
    trial: int
    trial_plan_sha256: Digest
    batch_path: str


class AssessmentRunImport(ObservationWindow):
    run_id: EvidenceId
    source: Source
    collector: EvidenceId | None = None
    framework_capture: FrameworkCapture | None = Field(default=None, exclude_if=lambda value: value is None)
    coverage: Coverage
    status: Status = "unknown"
    annotations: RunAnnotations | None = Field(default=None, exclude_if=lambda value: value is None)
    final_output_summary: SummaryText | None = None
    steps: Annotated[list[Step], Field(max_length=100)]
    missing_step_ids: Annotated[list[EvidenceId], Field(max_length=100)] = Field(
        default_factory=list
    )

    @model_validator(mode="after")
    def validate_links(self):
        steps = {step.id: step for step in self.steps}
        upstream = {
            step.id: {
                ref for ref in (step.parent_id, step.retry_of, *(step.trace.depends_on if step.trace else ()))
                if ref is not None
            }
            for step in self.steps
        }
        if len(upstream) != len(self.steps):
            raise ValueError("步骤编号重复")
        missing = set(self.missing_step_ids)
        referenced = {ref for refs in upstream.values() for ref in refs}
        if missing != referenced.difference(upstream) or len(missing) != len(self.missing_step_ids):
            raise ValueError("缺失步骤须对应未采到的上游引用")
        if self.coverage == "complete" and missing:
            raise ValueError("存在缺失上游，请标记为部分记录")
        try:
            TopologicalSorter(upstream).prepare()
        except CycleError:
            raise ValueError("步骤关系不能含循环或自引用") from None
        if self.annotations:
            self.annotations.validate_steps(steps)
        self.validate_attempts(steps)
        self.missing_step_ids.sort()
        return self

    def validate_attempts(self, steps):
        if self.framework_capture is None:
            if any(step.trace for step in self.steps):
                raise ValueError("步骤所属尝试须有框架采集声明")
            return
        attempts = {item.id: item for item in self.framework_capture.attempts}
        if len(attempts) != len(self.framework_capture.attempts):
            raise ValueError("框架尝试编号重复")
        for step in self.steps:
            trace = step.trace
            if trace is None or trace.attempt_id not in attempts:
                raise ValueError("框架步骤须引用本次记录中的尝试")
        for step in self.steps:
            trace = step.trace
            if len(set(trace.depends_on)) != len(trace.depends_on):
                raise ValueError("步骤依赖编号重复")
            if any(
                steps[ref].trace.attempt_id != trace.attempt_id
                for ref in (step.parent_id, *trace.depends_on) if ref in steps
            ):
                raise ValueError("父步骤和完成依赖须在同次尝试中")
        if self.annotations and self.annotations.material_steps:
            ids = self.annotations.material_steps.model_dump().values()
            if len({steps[step_id].trace.attempt_id for step_id in ids}) != 1:
                raise ValueError("资料链须指向同一次尝试")


class AssessmentRunBinding(Record):
    project_id: Key
    assessment_id: UUID
    plan_sha256: Digest
    agent_id: Key
    version_id: Key
    environment_id: Key
    case_id: Key


class AssessmentRunEvidence(AssessmentRunImport):
    execution: TrialRunLink | None = Field(default=None, exclude_if=lambda value: value is None)

    def delivered_answer(self) -> RecordedAnswer | None:
        answer = self.annotations.answer if self.annotations else None
        has_execution = self.execution is not None
        text = delivered_answer_text(
            has_execution=has_execution, final_output=self.final_output_summary,
            annotated_answer=answer.text if answer else None,
        )
        if text is None:
            return None
        if not has_execution:
            return answer
        # Earlier financial trials could annotate a model reply from a failed attempt.
        if self.status == "completed" and answer and answer.text == text:
            model = next((step for step in reversed(self.steps) if step.id.endswith("-model")), None)
            if (
                model and model.kind == "model" and model.id == answer.step_id
                and model.status == "completed" and model.output_summary == text
            ):
                return answer
        return RecordedAnswer(text=text)


class AssessmentRunSnapshot(Record):
    binding: AssessmentRunBinding
    evidence: AssessmentRunEvidence


class FrozenAssessmentRun(Record):
    snapshot: AssessmentRunSnapshot
    sha256: Digest


class AssessmentRunSummary(ObservationWindow):
    binding: AssessmentRunBinding
    run_id: EvidenceId
    source: Source
    coverage: Coverage
    status: Status
    sha256: Digest
    origin: RunOrigin = Field(json_schema_extra={"readOnly": True})
    step_count: int = Field(ge=0, json_schema_extra={"readOnly": True})
    has_recorded_answer: bool = Field(json_schema_extra={"readOnly": True})
    build_match: bool | None = Field(json_schema_extra={"readOnly": True})


def import_assessment_run(
    conn: Connection,
    subject: str,
    project_id: str,
    assessment_id: UUID,
    case_id: str,
    evidence: AssessmentRunImport,
) -> FrozenAssessmentRun:
    plan = get_assessment(conn, subject, project_id, assessment_id)
    if not any(item.case.id == case_id for item in plan.manifest.scenarios):
        raise EvaluationNotFound
    return save_assessment_run(conn, bind_assessment_run(plan, case_id), evidence, subject=subject)


def bind_assessment_run(plan: FrozenAssessment, case_id: str) -> AssessmentRunBinding:
    return AssessmentRunBinding(
        project_id=plan.manifest.project_id,
        assessment_id=plan.manifest.id,
        plan_sha256=plan.manifest_sha256,
        agent_id=plan.manifest.version.agent_id,
        version_id=plan.manifest.version.id,
        environment_id=plan.manifest.environment.id,
        case_id=case_id,
    )


def save_assessment_run(
    conn: Connection, binding: AssessmentRunBinding, evidence: AssessmentRunImport, *,
    subject: str | None = None, require_new=False,
) -> FrozenAssessmentRun:
    lock_evidence_write(conn, binding.project_id, "run", evidence.run_id)
    if subject is not None:
        require_visible_evidence(conn, subject, binding.project_id, run_id=evidence.run_id)
    observed = AssessmentRunEvidence.model_validate(evidence.model_dump(mode="json"))
    snapshot = AssessmentRunSnapshot(binding=binding, evidence=observed)
    data = snapshot.model_dump(mode="json")
    digest = snapshot_digest(data)
    add_record(
        conn,
        assessment_runs,
        {
            "project_id": binding.project_id,
            "assessment_id": binding.assessment_id,
            "run_id": evidence.run_id,
            "snapshot": data,
            "sha256": digest,
        },
        require_new=require_new,
    )
    return FrozenAssessmentRun(snapshot=snapshot, sha256=digest)


def get_assessment_run(
    conn: Connection, subject: str, project_id: str, run_id: str
) -> FrozenAssessmentRun:
    cols = assessment_runs.c
    row = (
        conn.execute(
            select(assessment_runs).where(
                cols.project_id == project_id,
                cols.run_id == run_id,
                can_access_project(subject, project_id),
                visible_evidence(conn, subject, project_id, run_id=run_id),
                visible_evidence(conn, subject, project_id, assessment_id=cols.assessment_id),
            )
        )
        .mappings()
        .one_or_none()
    )
    if row is None:
        raise EvaluationNotFound
    if snapshot_digest(row["snapshot"]) != row["sha256"]:
        raise ManifestIntegrityError
    snapshot = AssessmentRunSnapshot.model_validate(row["snapshot"])
    if (snapshot.binding.project_id, snapshot.binding.assessment_id, snapshot.evidence.run_id) != (
        project_id,
        row["assessment_id"],
        run_id,
    ):
        raise ManifestIntegrityError
    return FrozenAssessmentRun(snapshot=snapshot, sha256=row["sha256"])


def load_run_basis(
    conn: Connection, subject: str, project_id: str, run_id: str
) -> tuple[FrozenAssessmentRun, FrozenAssessment, AssessmentScenario]:
    run = get_assessment_run(conn, subject, project_id, run_id)
    binding = run.snapshot.binding
    plan = get_assessment(conn, subject, project_id, binding.assessment_id)
    scenario = next((item for item in plan.manifest.scenarios if item.case.id == binding.case_id), None)
    if scenario is None or binding != bind_assessment_run(plan, binding.case_id):
        raise ManifestIntegrityError
    return run, plan, scenario


def list_assessment_runs(
    conn: Connection, subject: str, project_id: str, assessment_id: UUID | None, case_id: str | None
) -> list[AssessmentRunSummary]:
    if not conn.scalar(select(can_access_project(subject, project_id))):
        raise EvaluationNotFound
    cols = assessment_runs.c
    binding = cols.snapshot["binding"]
    evidence = cols.snapshot["evidence"]
    capture = evidence["framework_capture"]
    plan = assessments.c
    frozen_plan = assessment_runs.outerjoin(
        assessments,
        (plan.project_id == cols.project_id) & (plan.id == cols.assessment_id)
        & (plan.manifest_sha256 == binding["plan_sha256"].astext),
    )
    query = select(
        binding.label("binding"),
        cols.run_id,
        cols.sha256,
        *(
            evidence[name].astext.label(name)
            for name in ("source", "coverage", "status", "started_at", "ended_at")
        ),
        evidence["execution"].astext.is_not(None).label("has_execution"),
        capture.astext.is_not(None).label("has_framework_capture"),
        evidence["final_output_summary"].astext.label("final_output"),
        evidence["annotations"]["answer"]["text"].astext.label("annotated_answer"),
        func.jsonb_array_length(evidence["steps"]).label("step_count"),
        (capture["build_sha256"].astext == plan.manifest["version"]["build_sha256"].astext).label("build_match"),
    ).select_from(frozen_plan).where(
        cols.project_id == project_id,
        visible_evidence(conn, subject, project_id, run_id=cols.run_id),
        visible_evidence(conn, subject, project_id, assessment_id=cols.assessment_id),
    )
    if assessment_id is not None:
        query = query.where(cols.assessment_id == assessment_id)
    if case_id is not None:
        query = query.where(binding["case_id"].astext == case_id)
    summaries = []
    for row in conn.execute(query.order_by(cols.run_id)).mappings():
        summary = dict(row)
        has_execution = summary.pop("has_execution")
        summary["origin"] = run_origin(
            summary["source"], has_execution=has_execution,
            has_framework_capture=summary.pop("has_framework_capture"),
        )
        text = delivered_answer_text(
            has_execution=has_execution, final_output=summary.pop("final_output"),
            annotated_answer=summary.pop("annotated_answer"),
        )
        summary["has_recorded_answer"] = bool(text and text.strip())
        summaries.append(AssessmentRunSummary.model_validate(summary))
    return summaries
