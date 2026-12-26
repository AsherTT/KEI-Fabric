"""Read the authorized workspace overview without starting work."""

from contextlib import contextmanager
from typing import Annotated, Literal
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Path, Query, Response
from pydantic import AwareDatetime, PositiveInt, ValidationError

from kei_hub.api.experiments import _transaction, assessment_responses
from kei_hub.api.projects import AssessmentOperator, ErrorDetail, no_store
from kei_hub.modules.analysis_comparisons import (
    ComparisonDetail,
    ComparisonDirectory,
    read_comparison_directory,
    read_comparison_variant,
)
from kei_hub.modules.analysis_evidence import (
    DiagnosisComparison,
    DiagnosisDetail,
    DiagnosisReport,
    diagnosis_detail,
)
from kei_hub.modules.analysis_reports import (
    AnalysisCursor,
    DiagnosisAttempt,
    ReportDetail,
    ReportDirectory,
    ReportKind,
    UnavailableRunReport,
    read_report_directory,
    read_report_version,
    resolve_run_report,
)
from kei_hub.modules.assessment_runs import EvidenceId, FrozenAssessmentRun, load_run_basis
from kei_hub.modules.experiments import EvaluationNotFound, ManifestIntegrityError
from kei_hub.modules.project_overview import (
    TREND_LIMIT,
    OverviewDetail,
    OverviewResults,
    OverviewRunCursor,
    OverviewRunPage,
    ResultSource,
    RunKind,
    overview_detail,
    overview_results,
    overview_runs,
)
from kei_hub.modules.projects import Digest, Key
from kei_hub.modules.review_evidence import ReviewResult
from kei_hub.modules.review_reads import (
    ReviewCounts,
    ReviewCursor,
    ReviewDetail,
    ReviewPage,
    count_review_questions,
    list_reviews,
    review_detail,
)
from kei_hub.modules.run_board import RunBoard, RunVersion, View, read_run_board
from kei_hub.modules.run_evidence import (
    RunBatch,
    RunEvidence,
    read_attempt_evidence,
    read_record_evidence,
    read_run_batch,
)
from kei_hub.modules.trial_evidence import MAX_RETRIES, MAX_TRIALS

router = APIRouter(
    prefix="/api/v1/projects/{project_id}/overview",
    responses={**assessment_responses, 503: {"model": ErrorDetail}},
)


@contextmanager
def overview_read(operator, response):
    with _transaction(operator, response, snapshot=True) as conn:
        conn.exec_driver_sql("SET TRANSACTION READ ONLY")
        yield conn


def analysis_cursor(
    after_time: AwareDatetime | None = None, after_id: UUID | None = None,
) -> AnalysisCursor | None:
    if after_time is None and after_id is None:
        return None
    if after_time is None or after_id is None:
        raise HTTPException(422, '请提供完整的分页位置', headers=no_store)
    return AnalysisCursor(recorded_at=after_time, id=after_id)


def diagnosis_attempt(
    assessment: UUID | None = None, batch: UUID | None = None,
    round: Annotated[int | None, Query(ge=1, le=MAX_TRIALS)] = None,
    attempt: Annotated[int | None, Query(ge=1, le=MAX_RETRIES + 1)] = None,
) -> DiagnosisAttempt | None:
    values = (assessment, batch, round, attempt)
    if all(value is None for value in values):
        return None
    if any(value is None for value in values):
        raise HTTPException(422, '请提供完整的尝试位置', headers=no_store)
    return DiagnosisAttempt(assessment=assessment, batch=batch, round=round, attempt=attempt)


def diagnosis_report(
    report_kind: ReportKind | None = None, report_id: EvidenceId | None = None, report_digest: Digest | None = None,
) -> DiagnosisReport | None:
    if report_kind is None and report_id is None and report_digest is None:
        return None
    if report_kind is None or report_id is None or report_digest is None:
        raise HTTPException(422, '请提供完整的报告位置', headers=no_store)
    return DiagnosisReport(kind=report_kind, id=report_id, digest=report_digest)


def diagnosis_comparison(
    comparison_id: UUID | None = None, comparison_digest: Digest | None = None, candidate: Key | None = None,
    case: Key | None = None, side: Literal['baseline', 'candidate'] | None = None,
    comparison_round: Annotated[int | None, Query(ge=1, le=MAX_TRIALS)] = None,
) -> DiagnosisComparison | None:
    values = (comparison_id, comparison_digest, candidate, case, side, comparison_round)
    if all(value is None for value in values):
        return None
    if any(value is None for value in values):
        raise HTTPException(422, '请提供完整的比较位置', headers=no_store)
    return DiagnosisComparison(id=comparison_id, digest=comparison_digest, candidate=candidate, case=case,
                               side=side, round=comparison_round)


AnalysisPage = Annotated[AnalysisCursor | None, Depends(analysis_cursor)]
AttemptLocation = Annotated[DiagnosisAttempt | None, Depends(diagnosis_attempt)]
AnalysisSearch = Annotated[str, Query(max_length=96)]
AnalysisReportLocation = Annotated[DiagnosisReport | None, Depends(diagnosis_report)]
AnalysisComparisonLocation = Annotated[DiagnosisComparison | None, Depends(diagnosis_comparison)]


@contextmanager
def analysis_read(operator, response):
    with overview_read(operator, response) as conn:
        try:
            yield conn
        except ManifestIntegrityError:
            raise HTTPException(409, '冻结引用与证据不一致', headers=no_store) from None


analysis_errors = {409: {'model': ErrorDetail}}


@router.get('/analysis/reports', operation_id='listProjectAnalysisReports')
def analysis_reports(
    project_id: Key, operator: AssessmentOperator, response: Response, after: AnalysisPage,
    search: AnalysisSearch = '', run_id: EvidenceId | None = None, before: bool = False,
) -> ReportDirectory:
    with overview_read(operator, response) as conn:
        return read_report_directory(conn, operator.subject, project_id, after, search.strip(), run_id, before=before)


@router.get('/analysis/reports/{kind}/{identifier}', operation_id='getProjectAnalysisReport', responses=analysis_errors)
def analysis_report(
    project_id: Key, kind: ReportKind, identifier: EvidenceId, digest: Digest,
    operator: AssessmentOperator, response: Response,
) -> ReportDetail:
    with analysis_read(operator, response) as conn:
        return read_report_version(conn, operator.subject, project_id, kind, identifier, digest)


@router.get('/analysis/run-report/{run_id}', operation_id='resolveProjectRunReport', responses=analysis_errors)
def run_report(
    project_id: Key, run_id: EvidenceId, digest: Digest,
    operator: AssessmentOperator, response: Response, located: AttemptLocation, read_time: bool = False,
) -> ReportDetail | UnavailableRunReport:
    with analysis_read(operator, response) as conn:
        return resolve_run_report(conn, operator.subject, project_id, run_id, digest, located, read_time=read_time)


@router.get('/analysis/run-evidence/{run_id}', operation_id='getProjectDiagnosisRun', responses=analysis_errors)
def diagnosis_run(
    project_id: Key, run_id: EvidenceId, digest: Digest,
    operator: AssessmentOperator, response: Response, located: AttemptLocation,
    report: AnalysisReportLocation, comparison: AnalysisComparisonLocation,
    criterion: EvidenceId | None = None,
) -> DiagnosisDetail:
    with analysis_read(operator, response) as conn:
        return diagnosis_detail(conn, operator.subject, project_id, run_id, digest, located, report, comparison, criterion)


@router.get('/analysis/comparisons', operation_id='listProjectAnalysisComparisons')
def analysis_comparisons(
    project_id: Key, operator: AssessmentOperator, response: Response, after: AnalysisPage,
    search: AnalysisSearch = '', report_id: UUID | None = None, run_id: EvidenceId | None = None,
    source_digest: Digest | None = None, before: bool = False,
) -> ComparisonDirectory:
    with overview_read(operator, response) as conn:
        return read_comparison_directory(conn, operator.subject, project_id, after, search.strip(), report_id, run_id,
                                         source_digest=source_digest, before=before)


@router.get('/analysis/comparisons/{identifier}/{candidate}', operation_id='getProjectAnalysisComparison', responses=analysis_errors)
def analysis_comparison(
    project_id: Key, identifier: UUID, candidate: Key, digest: Digest,
    operator: AssessmentOperator, response: Response,
    report_id: UUID | None = None, run_id: EvidenceId | None = None, source_digest: Digest | None = None,
) -> ComparisonDetail:
    with analysis_read(operator, response) as conn:
        return read_comparison_variant(conn, operator.subject, project_id, identifier, digest, candidate,
                                       report_id=report_id, run_id=run_id, source_digest=source_digest)


@router.get("/results", operation_id="getProjectOverviewResults")
def results(
    project_id: Key, operator: AssessmentOperator, response: Response,
    pinned: Annotated[list[str] | None, Query(max_length=TREND_LIMIT)] = None,
) -> OverviewResults:
    selection = []
    for key in pinned or []:
        source, _, identifier = key.partition(":")
        try:
            if source not in ("report", "comparison"):
                raise ValueError
            selection.append((source, UUID(identifier)))
        except ValueError:
            raise HTTPException(422, "评测结果范围无效", headers=no_store) from None
    with overview_read(operator, response) as conn:
        return overview_results(conn, operator.subject, project_id, selection)


@router.get("/results/{source}/{identifier}", operation_id="getProjectOverviewResult")
def result(
    project_id: Key, source: ResultSource, identifier: UUID, sha256: Digest,
    operator: AssessmentOperator, response: Response, variant: Key | None = None,
) -> OverviewDetail:
    with overview_read(operator, response) as conn:
        return overview_detail(conn, operator.subject, project_id, source, identifier, sha256, variant)


@router.get("/runs", operation_id="listProjectOverviewRuns")
def runs(
    project_id: Key, operator: AssessmentOperator, response: Response,
    after_id: EvidenceId | None = None, after_kind: RunKind | None = None,
    after_time: AwareDatetime | None = None,
) -> OverviewRunPage:
    if (after_id is None) != (after_kind is None) or (after_id is None and after_time is not None):
        raise HTTPException(422, "运行分页位置无效", headers=no_store)
    after = OverviewRunCursor(id=after_id, kind=after_kind, time=after_time) if after_id and after_kind else None
    with overview_read(operator, response) as conn:
        return overview_runs(conn, operator.subject, project_id, after)


@router.get("/run-board", operation_id="getProjectRunBoard")
def run_board(
    project_id: Key, operator: AssessmentOperator, response: Response, view: View = "board",
    running_page: PositiveInt = 1, attention_page: PositiveInt = 1, finished_page: PositiveInt = 1,
    list_page: PositiveInt = 1, search: Annotated[str, Query(max_length=200)] = "",
    agent: Key | None = None, version: Key | None = None,
) -> RunBoard:
    if bool(agent) != bool(version):
        raise HTTPException(422, "助手版本须同时指定助手与版本编号", headers=no_store)
    pages = {"running": running_page, "attention": attention_page, "finished": finished_page}
    if view != "board":
        pages[view] = list_page
    choice = RunVersion(agent_id=agent, version_id=version) if agent and version else None
    with overview_read(operator, response) as conn:
        return read_run_board(
            conn, operator.subject, project_id, view=view, pages=pages, search=search.strip(), version=choice,
        )


@router.get("/run-board/records/{run_id}", operation_id="getProjectRunRecordEvidence")
def board_record(
    project_id: Key, run_id: EvidenceId, operator: AssessmentOperator, response: Response,
) -> RunEvidence:
    with overview_read(operator, response) as conn:
        return read_record_evidence(conn, operator.subject, project_id, run_id)


@router.get("/run-board/trials/{assessment_id}/{batch_id}", operation_id="getProjectRunBatch")
def board_batch(
    project_id: Key, assessment_id: UUID, batch_id: UUID, operator: AssessmentOperator, response: Response,
) -> RunBatch:
    with overview_read(operator, response) as conn:
        return read_run_batch(conn, operator.subject, project_id, assessment_id, batch_id)


@router.get(
    "/run-board/trials/{assessment_id}/{batch_id}/rounds/{number}/attempts/{attempt}",
    operation_id="getProjectRunAttemptEvidence",
)
def board_attempt(
    project_id: Key, assessment_id: UUID, batch_id: UUID, operator: AssessmentOperator, response: Response,
    number: Annotated[int, Path(ge=1, le=MAX_TRIALS)], attempt: Annotated[int, Path(ge=1, le=MAX_RETRIES + 1)],
) -> RunEvidence:
    with overview_read(operator, response) as conn:
        return read_attempt_evidence(conn, operator.subject, project_id, assessment_id, batch_id, number, attempt)


@router.get("/records/{run_id}", operation_id="getProjectOverviewRunRecord")
def run_record(
    project_id: Key, run_id: EvidenceId, operator: AssessmentOperator, response: Response,
    sha256: Digest | None = None,
) -> FrozenAssessmentRun:
    with overview_read(operator, response) as conn:
        run, _, _ = load_run_basis(conn, operator.subject, project_id, run_id)
        if sha256 is not None and sha256 != run.sha256:
            raise EvaluationNotFound
        return run


def review_result_ref(raw: str) -> ReviewResult:
    try:
        source, identifier, digest, variant = raw.split(":")
        return ReviewResult(source=source, id=identifier, sha256=digest, variant=variant or None)
    except (ValueError, ValidationError):
        raise HTTPException(422, "复核结果范围无效", headers=no_store) from None


@router.get("/reviews", operation_id="listProjectOverviewReviews")
def reviews(
    project_id: Key, operator: AssessmentOperator, response: Response, closed: bool = False,
    result: Annotated[str | None, Query(max_length=180)] = None,
    scope: Digest | None = None, after_time: AwareDatetime | None = None, after_id: UUID | None = None,
) -> ReviewPage:
    if len([value for value in (scope, after_time, after_id) if value is not None]) not in (0, 3):
        raise HTTPException(422, "复核分页位置无效", headers=no_store)
    cursor = ReviewCursor(scope=scope, time=after_time, id=after_id) if scope else None
    with overview_read(operator, response) as conn:
        return list_reviews(
            conn, operator.subject, project_id, closed=closed,
            result=review_result_ref(result) if result else None, after=cursor,
        )


@router.get("/review-counts", operation_id="getProjectOverviewReviewCounts")
def review_counts(
    project_id: Key, operator: AssessmentOperator, response: Response,
    result: Annotated[list[str] | None, Query(max_length=4)] = None,
) -> ReviewCounts:
    refs = [review_result_ref(raw) for raw in result or ()]
    with overview_read(operator, response) as conn:
        return count_review_questions(conn, operator.subject, project_id, refs)


@router.get("/reviews/{item_id}", operation_id="getProjectOverviewReview")
def review(
    project_id: Key, item_id: UUID, operator: AssessmentOperator, response: Response,
    continuation: bool = False, revision: PositiveInt | None = None,
) -> ReviewDetail:
    with overview_read(operator, response) as conn:
        return review_detail(conn, operator.subject, project_id, item_id, continuation=continuation, revision=revision)
