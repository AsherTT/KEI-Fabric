"""Run the fixed project-local lookup and keep its receipt independent of Agent runs."""

from datetime import UTC, datetime, timedelta, timezone
from typing import Literal
from uuid import UUID

from sqlalchemy import (
    Column,
    DateTime,
    ForeignKeyConstraint,
    String,
    Table,
    Uuid,
    cast,
    func,
    select,
)
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.engine import Connection

from kei_hub.modules.assessment_batch_queue import trial_batches, trial_calls
from kei_hub.modules.assessment_inputs import (
    AccessObservation,
    MaterialRef,
    ObservedLookupArguments,
    ToolRef,
    sanitized,
)
from kei_hub.modules.assessment_runs import (
    AssessmentRunBinding,
    ToolObservation,
    assessment_runs,
    bind_assessment_run,
)
from kei_hub.modules.assessments import FrozenAssessment, assessments, get_assessment
from kei_hub.modules.experiments import (
    BusinessDate,
    Cutoff,
    EvaluationNotFound,
    ManifestIntegrityError,
    SourceExcerpt,
    SourceLocation,
    SyntheticLookupAvailability,
    Title,
    can_access_project,
    snapshot_digest,
    source_excerpts,
)
from kei_hub.modules.holdout_access import has_holdout_table, restricted_evidence
from kei_hub.modules.projects import Digest, EnrollmentConflict, Key, Record, add_record, metadata

tool_lookup_receipts = Table(
    "evaluation_tool_lookup_receipts",
    metadata,
    Column("project_id", String(64), primary_key=True),
    Column("id", Uuid, primary_key=True),
    Column("assessment_id", Uuid, nullable=False),
    Column("request_sha256", String(64), nullable=False),
    Column("snapshot", JSONB, nullable=False),
    Column("sha256", String(64), nullable=False),
    ForeignKeyConstraint(("project_id", "assessment_id"), tuple(assessments.primary_key.columns)),
)


class ToolContract(ToolRef):
    label: str = "查询合成财务资料"
    action: Literal["read"] = "read"
    clock_source: Literal["assessment.as_of"] = "assessment.as_of"
    business_timezone: Literal["UTC+08:00"] = "UTC+08:00"
    data_scope: Literal["case_synthetic_excerpts"] = "case_synthetic_excerpts"
    required_arguments: tuple[Literal["business_date"], Literal["source"]] = (
        "business_date",
        "source",
    )


LOCAL_LOOKUP = ToolContract(name="finance-excerpt", version="v1")
BUSINESS_TIMEZONE = timezone(timedelta(hours=8))


def expected_tool_date(as_of: Cutoff | None) -> BusinessDate | None:
    if as_of is None:
        return None
    try:
        return as_of.astimezone(BUSINESS_TIMEZONE).date()
    except OverflowError:
        return None


class LookupMaterial(SourceLocation):
    title: Title
    sha256: Digest
    synthetic_lookup: SyntheticLookupAvailability


class ToolAvailability(Record):
    contract: ToolContract
    as_of: Cutoff
    expected_business_date: BusinessDate
    materials: list[LookupMaterial]


class LookupArguments(ObservedLookupArguments):
    business_date: BusinessDate
    source: SourceLocation


class ToolLookupRequest(Record):
    id: UUID
    arguments: LookupArguments


class ToolLookupSnapshot(Record):
    id: UUID
    binding: AssessmentRunBinding
    queried_by: Key
    source: Literal["local_read"] = "local_read"
    contract: ToolContract
    as_of: Cutoff
    expected_business_date: BusinessDate
    date_check: Literal["passed", "failed"]
    allowed_source: LookupMaterial
    observation: ToolObservation
    access: AccessObservation
    result: list[SourceExcerpt]
    receipt_path: str


class FrozenToolLookup(Record):
    snapshot: ToolLookupSnapshot
    sha256: Digest


def _case_sources(plan: FrozenAssessment, case_id: str) -> list[SourceExcerpt]:
    scenario = next((item for item in plan.manifest.scenarios if item.case.id == case_id), None)
    if scenario is None:
        raise EvaluationNotFound
    keys = scenario.case.source_keys() | {
        check.source.key() for check in scenario.checks if check.source is not None
    }
    return [
        source
        for source in plan.manifest.sources
        if source.key() in keys and source.synthetic_lookup is not None
    ]


def _lookup_material(source: SourceExcerpt) -> LookupMaterial:
    try:
        for value in (source.source_id, source.version_id, source.title):
            sanitized(value)
    except ValueError:
        raise ManifestIntegrityError from None
    return LookupMaterial.model_validate(source.model_dump(exclude={"text"}))


def list_case_tools(
    conn: Connection, subject: str, project_id: str, assessment_id: UUID, case_id: str
) -> list[ToolAvailability]:
    plan = get_assessment(conn, subject, project_id, assessment_id)
    return available_tools(plan, case_id)


def available_tools(plan: FrozenAssessment, case_id: str) -> list[ToolAvailability]:
    sources = _case_sources(plan, case_id)
    as_of = plan.manifest.as_of
    expected = expected_tool_date(as_of)
    if expected is None or not sources:
        return []
    return [
        ToolAvailability(
            contract=LOCAL_LOOKUP,
            as_of=as_of,
            expected_business_date=expected,
            materials=[_lookup_material(source) for source in sources],
        )
    ]


def _read_registered_excerpt(
    conn: Connection,
    project_id: str,
    arguments: LookupArguments,
    as_of: Cutoff,
    frozen_source: SourceExcerpt,
) -> SourceExcerpt | None:
    cols = source_excerpts.c
    lookup = cols.definition["synthetic_lookup"]
    source_id, version_id, page = arguments.source.key()
    definition = conn.scalar(
        select(cols.definition).where(
            cols.project_id == project_id,
            cols.source_id == source_id,
            cols.version_id == version_id,
            cols.page == page,
            lookup["business_date"].astext == arguments.business_date.isoformat(),
            lookup["available_at"].astext.cast(DateTime(timezone=True)) <= as_of,
        )
    )
    availability = frozen_source.synthetic_lookup
    expected_row = (
        availability.business_date == arguments.business_date and availability.available_at <= as_of
    )
    if (definition is not None) != expected_row:
        raise ManifestIntegrityError
    if definition is None:
        return None
    result = SourceExcerpt.model_validate(definition)
    if result != frozen_source:
        raise ManifestIntegrityError
    try:
        sanitized(result.text)
    except ValueError:
        raise ManifestIntegrityError from None
    return result


def _stored_lookup(
    conn: Connection, subject: str, project_id: str, query_id: UUID
) -> tuple[FrozenToolLookup, str] | None:
    cols = tool_lookup_receipts.c
    row = (
        conn.execute(
            select(tool_lookup_receipts).where(
                cols.project_id == project_id,
                cols.id == query_id,
                can_access_project(subject, project_id),
            )
        )
        .mappings()
        .one_or_none()
    )
    if row is None:
        return None
    if snapshot_digest(row["snapshot"]) != row["sha256"]:
        raise ManifestIntegrityError
    snapshot = ToolLookupSnapshot.model_validate(row["snapshot"])
    if (snapshot.binding.project_id, snapshot.id, snapshot.binding.assessment_id) != (
        project_id,
        query_id,
        row["assessment_id"],
    ):
        raise ManifestIntegrityError
    return FrozenToolLookup(snapshot=snapshot, sha256=row["sha256"]), row["request_sha256"]


def get_tool_lookup(
    conn: Connection, subject: str, project_id: str, query_id: UUID
) -> FrozenToolLookup:
    stored = _stored_lookup(conn, subject, project_id, query_id)
    if stored is None:
        raise EvaluationNotFound
    receipt = stored[0]
    if not has_holdout_table(conn):
        return receipt

    binding = receipt.snapshot.binding
    private = restricted_evidence(subject, project_id).cte("restricted_receipt_evidence")
    parent_restricted = select(1).select_from(private).where(
        private.c.private_assessment_id == binding.assessment_id,
    ).exists()
    run, batch, call = assessment_runs.c, trial_batches.c, trial_calls.c
    evidence = run.snapshot["evidence"]
    link = evidence["execution"]
    round_snapshot = batch.trials[call.round_number - 1]
    lookup = call.result["execution"]["lookup"]
    held_receipt = select(1).select_from(private.join(
        assessment_runs, (run.project_id == project_id) & (run.run_id == private.c.run_id),
    ).join(
        trial_batches, (batch.project_id == run.project_id) & (batch.assessment_id == run.assessment_id)
        & (cast(batch.id, String) == link["batch_id"].astext),
    ).join(
        trial_calls, (call.project_id == batch.project_id) & (call.batch_id == batch.id)
        & (cast(call.round_number, String) == link["trial"].astext),
    )).where(
        run.assessment_id == binding.assessment_id,
        run.snapshot["binding"] == binding.model_dump(mode="json"),
        batch.plan["binding"] == run.snapshot["binding"],
        evidence["run_id"].astext == run.run_id,
        round_snapshot["run_id"].astext == run.run_id,
        round_snapshot["run_sha256"].astext == run.sha256,
        round_snapshot["trial_plan_sha256"].astext == batch.plan_sha256,
        link["trial_plan_sha256"].astext == batch.plan_sha256,
        call.result["id"].astext == call.call_id,
        lookup["id"].astext == str(query_id),
        lookup["sha256"].astext == receipt.sha256,
    ).exists()
    if conn.scalar(select(parent_restricted | held_receipt)):
        raise EvaluationNotFound
    return receipt


def save_tool_lookup(
    conn: Connection,
    subject: str,
    project_id: str,
    assessment_id: UUID,
    case_id: str,
    tool: ToolRef,
    body: ToolLookupRequest,
) -> tuple[FrozenToolLookup, bool]:
    request_sha256 = snapshot_digest(
        {
            "assessment_id": str(assessment_id),
            "case_id": case_id,
            "tool": tool.model_dump(mode="json"),
            "body": body.model_dump(mode="json"),
        }
    )
    # Serialize replays before reading the material. The business read and receipt share a transaction.
    lock_key = snapshot_digest({"tool_lookup": str(body.id), "project_id": project_id})
    lock_id = int.from_bytes(bytes.fromhex(lock_key[:16]), "big", signed=True)
    conn.execute(select(func.pg_advisory_xact_lock(lock_id)))
    stored = _stored_lookup(conn, subject, project_id, body.id)
    if stored is not None:
        receipt, previous_request = stored
        if request_sha256 != previous_request:
            raise EnrollmentConflict
        return receipt, True

    if (tool.name, tool.version) != (LOCAL_LOOKUP.name, LOCAL_LOOKUP.version):
        raise EvaluationNotFound
    plan = get_assessment(conn, subject, project_id, assessment_id)
    as_of = plan.manifest.as_of
    expected = expected_tool_date(as_of)
    frozen_source = next(
        (
            item
            for item in _case_sources(plan, case_id)
            if item.key() == body.arguments.source.key()
        ),
        None,
    )
    if expected is None or frozen_source is None:
        raise EvaluationNotFound

    allowed_source = _lookup_material(frozen_source)
    started = datetime.now(UTC)
    excerpt = _read_registered_excerpt(conn, project_id, body.arguments, as_of, frozen_source)
    step = ToolObservation(
        id="lookup",
        kind="tool",
        status="completed",
        tool_name=tool.name,
        tool_version=tool.version,
        arguments=body.arguments,
        started_at=started,
        ended_at=datetime.now(UTC),
        receipt_ref=str(body.id),
        returned=[]
        if excerpt is None
        else [
            MaterialRef(
                source_id=excerpt.source_id,
                source_version_id=excerpt.version_id,
                location=body.arguments.source,
                excerpt_sha256=excerpt.sha256,
            )
        ],
    )
    snapshot = ToolLookupSnapshot(
        id=body.id,
        binding=bind_assessment_run(plan, case_id),
        queried_by=subject,
        contract=LOCAL_LOOKUP,
        as_of=as_of,
        expected_business_date=expected,
        date_check="passed" if body.arguments.business_date == expected else "failed",
        allowed_source=allowed_source,
        observation=step,
        access=AccessObservation(
            step_id=step.id, action="read", decision="allowed", write_effect="not_applied"
        ),
        result=[] if excerpt is None else [excerpt],
        receipt_path=f"/api/v1/projects/{project_id}/tool-queries/{body.id}",
    )
    data = snapshot.model_dump(mode="json")
    digest = snapshot_digest(data)
    add_record(
        conn,
        tool_lookup_receipts,
        {
            "project_id": project_id,
            "id": body.id,
            "assessment_id": assessment_id,
            "request_sha256": request_sha256,
            "snapshot": data,
            "sha256": digest,
        },
    )
    return FrozenToolLookup(snapshot=snapshot, sha256=digest), False
