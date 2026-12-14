"""Persist a versioned scenario comparison and reauthorize its sources on every read."""

from datetime import UTC, datetime
from functools import cache, partial
from typing import Literal
from uuid import UUID

from pydantic import AwareDatetime
from sqlalchemy import Column, ForeignKey, String, Table, Uuid, select
from sqlalchemy.dialects.postgresql import JSONB, insert

from kei_hub.modules.assessment_runs import load_run_basis
from kei_hub.modules.assessment_trials import load_batch
from kei_hub.modules.experiments import (
    EvaluationNotFound,
    ManifestIntegrityError,
    can_access_project,
    snapshot_digest,
)
from kei_hub.modules.projects import Digest, EnrollmentConflict, Key, Record, metadata
from kei_hub.modules.scenario_comparison_evidence import (
    collect_variant,
    comparison_sources,
    resolve_standard,
)
from kei_hub.modules.scenario_comparison_results import (
    CompareBatchSource,
    ComparedVariant,
    CompareReportSource,
    ScenarioComparisonRequest,
    VariantDelta,
    compare_variants,
)
from kei_hub.modules.scenario_reports import get_scenario_report

scenario_comparisons = Table(
    "evaluation_scenario_comparisons",
    metadata,
    Column("project_id", String(64), ForeignKey("projects.id"), primary_key=True),
    Column("id", Uuid, primary_key=True),
    Column("request_sha256", String(64), nullable=False),
    Column("snapshot", JSONB, nullable=False),
    Column("sha256", String(64), nullable=False),
)


class ScenarioComparisonSnapshot(Record):
    id: UUID
    project_id: Key
    created_by: Key
    created_at: AwareDatetime
    comparison_version: Literal["kei-scenario-comparison-v1"] = "kei-scenario-comparison-v1"
    request: ScenarioComparisonRequest
    baseline: ComparedVariant
    candidates: list[ComparedVariant]


class FrozenScenarioComparison(Record):
    snapshot: ScenarioComparisonSnapshot
    sha256: Digest
    deltas: list[VariantDelta]


def _stored(conn, subject, project_id, comparison_id):
    cols = scenario_comparisons.c
    row = conn.execute(select(scenario_comparisons).where(
        cols.project_id == project_id, cols.id == comparison_id, can_access_project(subject, project_id),
    )).mappings().one_or_none()
    if row is None:
        return None
    if snapshot_digest(row["snapshot"]) != row["sha256"]:
        raise ManifestIntegrityError
    snapshot = ScenarioComparisonSnapshot.model_validate(row["snapshot"])
    if (snapshot.project_id, snapshot.id) != (project_id, comparison_id):
        raise ManifestIntegrityError
    return snapshot, row["sha256"], row["request_sha256"]


def authorize_comparison_cases(conn, subject, project, cases):
    load_report = cache(partial(get_scenario_report, conn, subject, project))
    get_batch = cache(partial(load_batch, conn, subject, project))
    load_run = cache(partial(load_run_basis, conn, subject, project))
    for case in cases:
        if isinstance(case.source, CompareReportSource):
            report = load_report(case.source.report_id)
            if report.sha256 != case.report_sha256:
                raise ManifestIntegrityError
        elif isinstance(case.source, CompareBatchSource):
            row, _ = get_batch(case.source.assessment_id, case.source.batch_id)
            if row["plan_sha256"] != case.batch_plan_sha256:
                raise ManifestIntegrityError
        for item in case.rounds:
            if item.run_id:
                run, _, _ = load_run(item.run_id)
                if run.sha256 != item.run_sha256:
                    raise ManifestIntegrityError


def _authorize_sources(conn, subject, snapshot):
    project, scenario = snapshot.project_id, snapshot.request.scenario_id
    variants = (snapshot.baseline, *snapshot.candidates)
    for selected, variant in zip(
        (snapshot.request.baseline, *snapshot.request.candidates),
        variants, strict=True,
    ):
        standard = resolve_standard(conn, subject, project, scenario, selected.standard)
        if standard.snapshot_sha256 != variant.standard.sha256:
            raise ManifestIntegrityError
    authorize_comparison_cases(conn, subject, project, (case for variant in variants for case in variant.cases))


def _view(snapshot, sha256):
    allowed = set(snapshot.request.allowed_changes)
    return FrozenScenarioComparison(
        snapshot=snapshot, sha256=sha256,
        deltas=[compare_variants(snapshot.baseline, candidate, allowed) for candidate in snapshot.candidates],
    )


def read_scenario_comparison(conn, subject, project_id, comparison_id):
    stored = _stored(conn, subject, project_id, comparison_id)
    if stored is None:
        raise EvaluationNotFound
    snapshot, sha256, _ = stored
    _authorize_sources(conn, subject, snapshot)
    return _view(snapshot, sha256)


def save_scenario_comparison(conn, subject, project_id, comparison_id, request):
    request_sha = snapshot_digest(request.model_dump(mode="json"))
    cols = scenario_comparisons.c
    # Reserve the ID before reading sources. PostgreSQL raises 40001 if the winning
    # row is too new for this snapshot. The provisional row is never committed.
    claimed = conn.scalar(insert(scenario_comparisons).values(
        project_id=project_id, id=comparison_id, request_sha256=request_sha,
        snapshot={}, sha256=request_sha,
    ).on_conflict_do_nothing(index_elements=[cols.project_id, cols.id]).returning(cols.id))
    if claimed is None:
        existing = _stored(conn, subject, project_id, comparison_id)
        if existing is None:
            raise EvaluationNotFound
        snapshot, sha256, previous = existing
        _authorize_sources(conn, subject, snapshot)
        if request_sha != previous:
            raise EnrollmentConflict
        return _view(snapshot, sha256)
    order = sorted(request.baseline.cases)
    collect = comparison_sources(conn, subject, project_id)
    baseline = collect_variant(conn, subject, project_id, request.scenario_id, request.baseline, order, collect)
    by_case = {case.case_id: case for case in baseline.cases}
    candidates = [
        collect_variant(conn, subject, project_id, request.scenario_id, variant, order, collect, by_case)
        for variant in request.candidates
    ]
    snapshot = ScenarioComparisonSnapshot(
        id=comparison_id, project_id=project_id, created_by=subject, created_at=datetime.now(UTC),
        request=request, baseline=baseline, candidates=candidates,
    )
    data = snapshot.model_dump(mode="json")
    sha256 = snapshot_digest(data)
    saved = conn.scalar(scenario_comparisons.update().filter_by(project_id=project_id, id=comparison_id)
                        .values(snapshot=data, sha256=sha256).returning(cols.snapshot))
    return _view(ScenarioComparisonSnapshot.model_validate(saved), sha256)
