"""Resolve and reauthorize the original records behind candidate feedback."""

from typing import Annotated, Literal

from pydantic import Field, field_validator
from sqlalchemy import or_, select

from kei_hub.modules.assessment_inputs import EvidenceId
from kei_hub.modules.assessment_reports import get_finding, load_report
from kei_hub.modules.assessment_runs import get_assessment_run
from kei_hub.modules.experiments import CaseText, EvaluationNotFound, snapshot_digest
from kei_hub.modules.holdout_access import holdout_evidence
from kei_hub.modules.issues import QualityActionConflict
from kei_hub.modules.projects import Digest, Key, Record
from kei_hub.modules.scenario_comparison_results import CompareBatchSource
from kei_hub.modules.scenario_comparisons import read_scenario_comparison
from kei_hub.modules.scenario_issue_evidence import (
    ComparisonIssueSource,
    DiagnosticIssueSource,
    ReportIssueSource,
    source_key,
)
from kei_hub.modules.scenario_library import get_version
from kei_hub.modules.scenario_reports import get_scenario_report
from kei_hub.modules.scenario_scoring import match_published_case


class ComplianceFeedbackSource(Record):
    kind: Literal["compliance"]
    reference_id: Key
    summary: CaseText
    run_id: EvidenceId | None = None

    @field_validator("reference_id", mode="before")
    @classmethod
    def normalize_reference(cls, value):
        return value.strip().casefold() if isinstance(value, str) else value


FeedbackSource = Annotated[
    ReportIssueSource | DiagnosticIssueSource | ComparisonIssueSource | ComplianceFeedbackSource,
    Field(discriminator="kind"),
]


class FeedbackEvidence(Record):
    run_id: EvidenceId | None
    source_path: str | None
    source_sha256: Digest
    evidence_path: str | None
    evidence_sha256: Digest
    summary: str


def feedback_source_key(reference):
    if isinstance(reference, ComplianceFeedbackSource):
        return snapshot_digest({"kind": reference.kind, "reference_id": reference.reference_id})
    return source_key(reference)


def feedback_event_key(reference, evidence):
    if evidence.run_id is not None:
        return snapshot_digest({"run_id": evidence.run_id})
    if isinstance(reference, ComparisonIssueSource):
        return snapshot_digest(reference.model_dump(mode="json", exclude={"check_id"}))
    return feedback_source_key(reference)


def _required(items, predicate):
    result = next((item for item in items if predicate(item)), None)
    if result is None:
        raise EvaluationNotFound
    return result


def resolve_feedback_evidence(conn, subject, project, reference):
    if isinstance(reference, ReportIssueSource):
        report = get_scenario_report(conn, subject, project, reference.report_id)
        saved = report.snapshot
        check = _required(saved.score.checks, lambda item: item.criterion_id == reference.criterion_id)
        return FeedbackEvidence(
            run_id=saved.score.run_id, source_path=saved.report_path, source_sha256=report.sha256,
            evidence_path=f"{saved.report_path}/checks/{check.criterion_id}/evidence",
            evidence_sha256=snapshot_digest(check.model_dump(mode="json")), summary=check.reason,
        )
    if isinstance(reference, DiagnosticIssueSource):
        report, plan, scene, run, _ = load_report(conn, subject, project, reference.run_id)
        standard = get_version(conn, subject, project, reference.scenario_id, reference.scenario_version)
        match_published_case(standard, plan, scene.case)
        finding = get_finding(report, reference.finding_id)
        return FeedbackEvidence(
            run_id=reference.run_id,
            source_path=f"/api/v1/projects/{project}/run-records/{reference.run_id}/reports/v1",
            source_sha256=run.sha256, evidence_path=finding.evidence_path,
            evidence_sha256=snapshot_digest(finding.model_dump(mode="json")), summary=finding.observation,
        )
    if isinstance(reference, ComparisonIssueSource):
        comparison = read_scenario_comparison(conn, subject, project, reference.comparison_id)
        snapshot = comparison.snapshot
        variant = _required((snapshot.baseline, *snapshot.candidates), lambda row: row.id == reference.variant_id)
        case = _required(variant.cases, lambda row: row.case_id == reference.case_id)
        round_ = _required(case.rounds, lambda row: row.number == reference.round)
        check = _required(round_.checks, lambda row: row.id == reference.check_id)
        path = f"/api/v1/projects/{project}/scenario-comparisons/{reference.comparison_id}"
        return FeedbackEvidence(
            run_id=round_.run_id, source_path=path, source_sha256=comparison.sha256,
            evidence_path=check.evidence_path or path,
            evidence_sha256=snapshot_digest(check.model_dump(mode="json")), summary=check.reason,
        )
    digest = snapshot_digest(reference.model_dump(mode="json"))
    if reference.run_id is None:
        return FeedbackEvidence(
            run_id=None, source_path=None, source_sha256=digest, evidence_path=None,
            evidence_sha256=digest, summary=reference.summary,
        )
    run = get_assessment_run(conn, subject, project, reference.run_id)
    path = f"/api/v1/projects/{project}/run-records/{reference.run_id}"
    return FeedbackEvidence(
        run_id=reference.run_id, source_path=None, source_sha256=digest, evidence_path=path,
        evidence_sha256=snapshot_digest({"feedback": digest, "run": run.sha256}), summary=reference.summary,
    )


def authorize_feedback(conn, subject, project, reference, *, require_visible_plan=False):
    if isinstance(reference, ReportIssueSource):
        get_scenario_report(conn, subject, project, reference.report_id, require_visible_plan=require_visible_plan)
    elif isinstance(reference, ComparisonIssueSource):
        read_scenario_comparison(conn, subject, project, reference.comparison_id)
    elif reference.run_id is not None:
        get_assessment_run(conn, subject, project, reference.run_id)


def require_non_holdout_feedback(conn, subject, project, sources):
    # Suite versions and ordinary calibration cohorts are reusable project material.
    runs = {item.evidence.run_id for item in sources if item.evidence.run_id is not None}
    assessments = set()
    for item in sources:
        reference = item.reference
        if isinstance(reference, ComparisonIssueSource):
            comparison = read_scenario_comparison(conn, subject, project, reference.comparison_id).snapshot
            for variant in (comparison.baseline, *comparison.candidates):
                for case in variant.cases:
                    runs.update(round_.run_id for round_ in case.rounds if round_.run_id is not None)
                    if isinstance(case.source, CompareBatchSource):
                        assessments.add(case.source.assessment_id)
    cols = holdout_evidence.c
    held = select(1).where(cols.project_id == project, or_(
        cols.run_id.in_(runs), cols.private_assessment_id.in_(assessments),
    )).exists()
    if conn.scalar(select(held)):
        raise QualityActionConflict("独立留出证据须保留在原评测范围")
