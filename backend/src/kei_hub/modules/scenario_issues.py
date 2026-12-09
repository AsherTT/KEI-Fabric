"""Persist S4 issue evidence, paired retests and write-once adoption decisions."""

from datetime import UTC, datetime
from typing import Literal
from uuid import UUID, uuid4

from pydantic import AwareDatetime
from sqlalchemy import Column, ForeignKeyConstraint, Integer, String, Table, Uuid, select
from sqlalchemy.dialects.postgresql import JSONB, insert

from kei_hub.modules.experiments import EvaluationNotFound, ManifestIntegrityError, snapshot_digest
from kei_hub.modules.issues import (
    IssueRecord,
    QualityActionConflict,
    RecordedDecision,
    RetestAlreadyDecided,
    adopted_retests,
    issue_row,
    issues,
    retest_row,
    retests,
)
from kei_hub.modules.projects import (
    Digest,
    EnrollmentConflict,
    Key,
    Record,
    agents,
    memberships,
    metadata,
)
from kei_hub.modules.scenario_comparison_evidence import resolve_standard
from kei_hub.modules.scenario_comparison_results import Condition, StandardSelection
from kei_hub.modules.scenario_comparisons import authorize_comparison_cases
from kei_hub.modules.scenario_issue_evidence import (
    BuildReference,
    IssueSource,
    ScenarioIssueEvidence,
    ScenarioRetestResults,
    ScenarioRetestSubmission,
    authorize_issue_evidence,
    evaluate_repair,
    registered_build,
    resolve_issue_evidence,
    source_key,
    verify_standard,
)
from kei_hub.modules.scenario_library import get_draft

baseline_history = Table(
    "evaluation_baseline_history",
    metadata,
    Column("project_id", String(64), primary_key=True),
    Column("scenario_id", Uuid, primary_key=True),
    Column("agent_id", String(64), primary_key=True),
    Column("sequence", Integer, primary_key=True),
    Column("retest_id", Uuid, nullable=False),
    Column("snapshot", JSONB, nullable=False),
    Column("sha256", String(64), nullable=False),
    ForeignKeyConstraint(("project_id", "retest_id"), ("evaluation_retests.project_id", "evaluation_retests.id")),
)


class ScenarioIssueRequest(Record):
    assignee: Key
    source: IssueSource


class ScenarioIssue(IssueRecord):
    kind: Literal["scenario"] = "scenario"
    source: ScenarioIssueEvidence
    source_sha256: Digest


class ScenarioRetestSnapshot(Record):
    project_id: Key
    issue_id: UUID
    id: UUID
    scenario_id: UUID
    control_case_id: Key
    created_by: Key
    created_at: AwareDatetime
    original_build: BuildReference
    repair_build: BuildReference
    repair_standard: StandardSelection
    repair_standard_sha256: Digest
    allowed_changes: list[Condition]
    results: ScenarioRetestResults


class ScenarioDecisionSnapshot(Record):
    record: RecordedDecision
    retest_sha256: Digest


class ScenarioRetest(Record):
    kind: Literal["scenario"] = "scenario"
    snapshot: ScenarioRetestSnapshot
    sha256: Digest
    decision: ScenarioDecisionSnapshot | None


class BaselineAdoption(Record):
    kind: Literal["adoption_decision"] = "adoption_decision"
    project_id: Key
    scenario_id: UUID
    agent_id: Key
    sequence: int
    previous_baseline: BuildReference
    adopted: BuildReference
    issue_id: UUID
    retest_id: UUID
    retest_path: str
    decision: ScenarioDecisionSnapshot


class FrozenBaselineAdoption(Record):
    snapshot: BaselineAdoption
    sha256: Digest


def _view_issue(conn, subject, row):
    raw = row["scenario_source"]
    if raw is None or snapshot_digest(raw) != row["scenario_source_sha256"]:
        raise ManifestIntegrityError
    source = ScenarioIssueEvidence.model_validate(raw)
    if source_key(source.reference) != row["scenario_source_key"]:
        raise ManifestIntegrityError
    authorize_issue_evidence(conn, subject, row["project_id"], source)
    issue = ScenarioIssue(
        **{field: row[field] for field in IssueRecord.model_fields if field != "state"},
        state="open", source=source, source_sha256=row["scenario_source_sha256"],
    )
    adopted = adopted_retests(issue.project_id, issue.id).where(retests.c.scenario_snapshot.is_not(None))
    for retest in conn.execute(adopted).mappings():
        try:
            _view_retest(conn, subject, issue, retest)
        except EvaluationNotFound:
            continue
        return issue.model_copy(update={"state": "verified"})
    return issue


def find_scenario_issue(conn, subject, project, issue_id):
    row = issue_row(conn, subject, project, issue_id)
    return _view_issue(conn, subject, row) if row["scenario_source_key"] is not None else None


def open_scenario_issue(conn, subject, project, body):
    cols = issues.c
    key = source_key(body.source)
    query = select(issues).filter_by(project_id=project, scenario_source_key=key)
    row = conn.execute(query).mappings().one_or_none()
    if row is None:
        source = resolve_issue_evidence(conn, subject, project, body.source)
        if conn.scalar(select(memberships.c.subject).filter_by(project_id=project, subject=body.assignee)) is None:
            raise EvaluationNotFound
        raw = source.model_dump(mode="json")
        row = conn.execute(insert(issues).values(
            project_id=project, id=uuid4(), assignee=body.assignee, opened_by=subject,
            scenario_source_key=key, scenario_source=raw, scenario_source_sha256=snapshot_digest(raw),
        ).on_conflict_do_nothing(
            index_elements=[cols.project_id, cols.scenario_source_key],
            index_where=cols.scenario_source_key.is_not(None),
        ).returning(issues)).mappings().one_or_none()
        if row is None:
            row = conn.execute(query).mappings().one()
    issue = _view_issue(conn, subject, row)
    if issue.assignee != body.assignee or issue.source.reference != body.source:
        raise EnrollmentConflict
    return issue


def _view_retest(conn, subject, issue, row):
    raw = row["scenario_snapshot"]
    if raw is None or snapshot_digest(raw) != row["scenario_sha256"]:
        raise ManifestIntegrityError
    snapshot = ScenarioRetestSnapshot.model_validate(raw)
    if (snapshot.project_id, snapshot.issue_id, snapshot.id, snapshot.scenario_id) != (
        issue.project_id, issue.id, row["id"], issue.source.scenario_id,
    ):
        raise ManifestIntegrityError
    verify_standard(conn, subject, issue.project_id, snapshot.scenario_id,
                    snapshot.repair_standard, snapshot.repair_standard_sha256)
    result = snapshot.results
    authorize_comparison_cases(conn, subject, issue.project_id, (
        result.control_case.original, result.wrong_case.repaired, result.control_case.repaired,
    ))
    decision = None
    if row["decision"] is not None:
        decision = ScenarioDecisionSnapshot.model_validate(row["decision"])
        if decision.retest_sha256 != row["scenario_sha256"]:
            raise ManifestIntegrityError
    return ScenarioRetest(snapshot=snapshot, sha256=row["scenario_sha256"], decision=decision)


def read_scenario_retest(conn, subject, issue, retest_id, *, lock=False):
    row = retest_row(conn, issue.project_id, retest_id, lock=lock)
    if row is None or row["issue_id"] != issue.id or row["scenario_snapshot"] is None:
        raise EvaluationNotFound
    return _view_retest(conn, subject, issue, row)


def open_scenario_retest(conn, subject, issue, retest_id, body: ScenarioRetestSubmission):
    project, source = issue.project_id, issue.source
    key = {"project_id": project, "id": retest_id}
    request_sha = snapshot_digest(body.model_dump(mode="json", exclude={"id"}))
    # A conflicting ID outside this snapshot raises 40001, before any request sources are read.
    created_at = conn.scalar(insert(retests).values(
        **key, issue_id=issue.id, repair_version_id=body.repair_version_id, control_case_id=body.control_case_id,
        control_original={}, scenario_request_sha256=request_sha,
    ).on_conflict_do_nothing(index_elements=[retests.c.project_id, retests.c.id]).returning(retests.c.created_at))
    if created_at is None:
        row = retest_row(conn, project, retest_id)
        if (
            row is None
            or row["scenario_snapshot"] is None
            or row["issue_id"] != issue.id
            or row["scenario_request_sha256"] != request_sha
        ):
            raise EnrollmentConflict
        try:
            return _view_retest(conn, subject, issue, row)
        except EvaluationNotFound:
            raise EnrollmentConflict from None

    before = verify_standard(conn, subject, project, source.scenario_id, source.standard, source.standard_sha256)
    if body.repair_version_id == source.build.version_id:
        raise QualityActionConflict("请选择不同于原版本的修复版本")
    build = registered_build(conn, project, source.build.agent_id, body.repair_version_id)
    selection = body.repair_standard or source.standard
    repair = resolve_standard(conn, subject, project, source.scenario_id, selection)
    results = evaluate_repair(conn, subject, project, source, body, build, before, repair)
    snapshot = ScenarioRetestSnapshot(
        **key, issue_id=issue.id, scenario_id=source.scenario_id, created_by=subject, created_at=created_at,
        control_case_id=body.control_case_id, original_build=source.build, repair_build=build,
        repair_standard=selection, repair_standard_sha256=repair.snapshot_sha256,
        allowed_changes=body.allowed_changes, results=results,
    )
    raw = snapshot.model_dump(mode="json")
    sha = snapshot_digest(raw)
    conn.execute(retests.update().filter_by(**key).values(scenario_snapshot=raw, scenario_sha256=sha))
    return ScenarioRetest(snapshot=snapshot, sha256=sha, decision=None)


def _history_scope(project, scenario, agent):
    return select(baseline_history).filter_by(project_id=project, scenario_id=scenario, agent_id=agent)


def _adoption(row):
    raw = row["snapshot"]
    if snapshot_digest(raw) != row["sha256"]:
        raise ManifestIntegrityError
    adoption = BaselineAdoption.model_validate(raw)
    if any(getattr(adoption, key) != row[key] for key in ("project_id", "scenario_id", "agent_id", "sequence", "retest_id")):
        raise ManifestIntegrityError
    return FrozenBaselineAdoption(snapshot=adoption, sha256=row["sha256"])


def _append_adoption(conn, snapshot, decision):
    project, scene, agent = snapshot.project_id, snapshot.scenario_id, snapshot.repair_build.agent_id
    cols = baseline_history.c
    last = conn.execute(_history_scope(project, scene, agent).order_by(cols.sequence.desc()).limit(1)).mappings().one_or_none()
    previous = _adoption(last).snapshot if last is not None else None
    adoption = BaselineAdoption(
        project_id=project, scenario_id=scene, agent_id=agent, retest_id=snapshot.id, issue_id=snapshot.issue_id,
        sequence=previous.sequence + 1 if previous else 1, previous_baseline=previous.adopted if previous else snapshot.original_build,
        adopted=snapshot.repair_build, decision=decision,
        retest_path=f"/api/v1/projects/{project}/issues/{snapshot.issue_id}/retests/{snapshot.id}",
    )
    raw = adoption.model_dump(mode="json")
    # The unique next sequence makes concurrent adopters on an old snapshot retry the full transaction.
    sequence = conn.scalar(insert(baseline_history).values(
        project_id=project, scenario_id=scene, agent_id=agent, sequence=adoption.sequence,
        retest_id=snapshot.id, snapshot=raw, sha256=snapshot_digest(raw),
    ).on_conflict_do_nothing(index_elements=[cols.project_id, cols.scenario_id, cols.agent_id, cols.sequence]).returning(cols.sequence))
    if sequence is None:
        raise ManifestIntegrityError


def decide_scenario_retest(conn, subject, issue, retest_id, body):
    current = read_scenario_retest(conn, subject, issue, retest_id, lock=True)
    if current.decision is not None:
        record = current.decision.record
        if (record.operator, record.choice, record.reason) != (subject, body.choice, body.reason):
            raise RetestAlreadyDecided("复测已裁定，无法改写原判断")
        return current
    if body.choice == "adoptable" and current.snapshot.results.assessment != "eligible":
        raise QualityActionConflict("复测仍有未通过的条件，请查看复测结果")
    record = RecordedDecision(**body.model_dump(), operator=subject, decided_at=datetime.now(UTC))
    decision = ScenarioDecisionSnapshot(record=record, retest_sha256=current.sha256)
    conn.execute(retests.update().filter_by(project_id=issue.project_id, id=retest_id)
                 .values(decision=decision.model_dump(mode="json")))
    if body.choice == "adoptable":
        _append_adoption(conn, current.snapshot, decision)
    return current.model_copy(update={"decision": decision})


def read_baseline_history(conn, subject, project, scenario, agent):
    get_draft(conn, subject, project, scenario)
    if conn.scalar(select(agents.c.id).filter_by(project_id=project, id=agent)) is None:
        raise EvaluationNotFound
    result = []
    query = _history_scope(project, scenario, agent).order_by(baseline_history.c.sequence)
    for row in conn.execute(query).mappings():
        adoption = _adoption(row)
        try:
            issue = find_scenario_issue(conn, subject, project, adoption.snapshot.issue_id)
            if issue is None:
                raise ManifestIntegrityError
            retest = read_scenario_retest(conn, subject, issue, adoption.snapshot.retest_id)
        except EvaluationNotFound:
            # Each later entry depends on this baseline. Stop without exposing it or a gap.
            break
        if retest.decision != adoption.snapshot.decision:
            raise ManifestIntegrityError
        result.append(adoption)
    return result
