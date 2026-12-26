"""Read the local review queue and return only authorized evidence and counts."""

from typing import Literal
from uuid import UUID

from pydantic import AwareDatetime, Field
from sqlalchemy import String, Uuid, and_, cast, func, literal, or_, select, tuple_
from sqlalchemy.dialects.postgresql import aggregate_order_by, distinct_on

from kei_hub.modules.assessment_runs import assessment_runs
from kei_hub.modules.assessments import assessments
from kei_hub.modules.experiments import EvaluationNotFound
from kei_hub.modules.holdout_access import restricted_evidence
from kei_hub.modules.project_overview import comparison_catalog
from kei_hub.modules.projects import Digest, Key, Record, review_facts
from kei_hub.modules.review_evidence import (
    ReviewAnchor,
    ReviewEvidence,
    ReviewResult,
    resolve_review_evidence,
)
from kei_hub.modules.review_facts import (
    ReviewAction,
    ReviewState,
    has_review_table,
    review_role,
    source_confirmed,
)
from kei_hub.modules.scenario_reports import scenario_reports

REVIEW_LIMIT = 12


class ReviewCursor(Record):
    scope: Digest
    time: AwareDatetime
    id: UUID


class ReviewItem(Record):
    id: UUID
    case_id: Key
    case_title: str
    state: ReviewState
    revision: int
    assignment: Literal["unassigned", "mine", "assigned"]
    can_continue: bool
    received_at: AwareDatetime


class ReviewHistory(Record):
    action: ReviewAction
    state: ReviewState
    revision: int
    received_at: AwareDatetime


class ReviewDetail(Record):
    item: ReviewItem
    evidence: ReviewEvidence
    history: list[ReviewHistory]


class ReviewPage(Record):
    connected: bool
    total: int | None = None
    items: list[ReviewItem] = Field(default_factory=list)
    resume: ReviewItem | None = None
    next: ReviewCursor | None = None
    restart: bool = False


class ReviewCount(Record):
    result: ReviewResult
    questions: int


class ReviewCounts(Record):
    connected: bool
    items: list[ReviewCount] = Field(default_factory=list)


def connected_source(conn, project):
    return has_review_table(conn) and source_confirmed(conn, project)


def visible_reviews(project, subject, role, *, item_id=None):
    facts = review_facts.c
    current = select(review_facts).ext(distinct_on(facts.item_id)).where(
        facts.project_id == project, facts.revision > 0,
    ).order_by(facts.item_id, facts.revision.desc())
    if item_id is not None:
        current = current.where(facts.item_id == item_id)
    latest = current.cte("current_review_facts")
    entry, run, plan, report = latest.c, assessment_runs.c, assessments.c, scenario_reports.c
    anchor = entry.anchor
    source = anchor["source"].astext
    result_id = anchor["id"].astext
    digest = anchor["sha256"].astext
    private = restricted_evidence(subject, project).cte("restricted_review_evidence")
    comparisons = comparison_catalog(project, subject, private).c
    accessible_source = or_(
        and_(source == "comparison", select(1).where(
            comparisons.id == cast(result_id, Uuid), comparisons.sha256 == digest,
        ).exists()),
        and_(source == "report", select(1).where(
            report.project_id == project, report.id == cast(result_id, Uuid),
            report.run_id == run.run_id, report.sha256 == digest,
        ).correlate(latest, assessment_runs).exists()),
    )
    visible = select(
        *latest.c, anchor["case_id"].astext.label("case_id"), source.label("source"),
        result_id.label("result_id"), digest.label("result_sha256"), anchor["variant"].astext.label("variant"),
    ).select_from(latest.join(assessment_runs, and_(
        run.project_id == entry.project_id, run.assessment_id == entry.assessment_id,
        run.run_id == anchor["run_id"].astext, run.sha256 == anchor["run_sha256"].astext,
    )).join(assessments, and_(plan.project_id == entry.project_id, plan.id == entry.assessment_id))).where(
        accessible_source,
        ~select(1).select_from(private).where(or_(
            private.c.run_id == run.run_id, private.c.private_assessment_id == plan.id,
        )).exists(),
    )
    if role != "admin":
        visible = visible.where(or_(entry.assignee == subject, entry.assignee.is_(None)))
    return visible.cte("visible_review_facts")


def review_item(row, subject, role):
    assigned = row["assignee"]
    mine = assigned == subject
    return ReviewItem(
        id=row["item_id"], case_id=row["case_id"], case_title=row["case_title"],
        state=row["state"], revision=row["revision"], received_at=row["received_at"],
        assignment="mine" if mine else "assigned" if assigned else "unassigned",
        can_continue=mine and role in ("member", "admin") and row["state"] == "open",
    )


def result_filter(cols, result: ReviewResult):
    return and_(
        cols.source == result.source, cols.result_id == str(result.id),
        cols.result_sha256 == result.sha256, cols.variant.is_not_distinct_from(result.variant),
    )


def list_reviews(conn, subject, project, *, closed=False, result=None, after=None) -> ReviewPage:
    role = review_role(conn, project, subject)
    if not connected_source(conn, project):
        return ReviewPage(connected=False)
    visible = visible_reviews(project, subject, role)
    selection = select(visible).where(visible.c.state != "open" if closed else visible.c.state == "open")
    if result:
        selection = selection.where(result_filter(visible.c, result))
    selected = selection.cte("review_selection")
    cols = selected.c
    fingerprint = func.string_agg(
        cast(cols.item_id, String) + literal(":") + cast(cols.revision, String),
        aggregate_order_by(literal(","), cols.item_id),
    )
    total, scope = conn.execute(select(
        func.count(cols.item_id),
        func.encode(func.sha256(func.convert_to(role + literal(":") + func.coalesce(fingerprint, ""), "UTF8")), "hex"),
    )).one()
    if after and after.scope != scope:
        return ReviewPage(connected=True, restart=True)
    ordered = select(selected).order_by(cols.received_at.desc(), cols.item_id.desc())
    page = ordered
    if after:
        page = page.where(tuple_(cols.received_at, cols.item_id) < tuple_(after.time, after.id))
    rows = conn.execute(page.limit(REVIEW_LIMIT + 1)).mappings().all()
    next_cursor = None
    if len(rows) > REVIEW_LIMIT:
        last = rows[REVIEW_LIMIT - 1]
        next_cursor = ReviewCursor(scope=scope, time=last["received_at"], id=last["item_id"])
    resume = None
    if not (closed or after) and role in ("admin", "member"):
        resume = conn.execute(ordered.where(cols.assignee == subject).limit(1)).mappings().one_or_none()
    return ReviewPage(
        connected=True, total=total, items=[review_item(row, subject, role) for row in rows[:REVIEW_LIMIT]],
        resume=review_item(resume, subject, role) if resume else None, next=next_cursor,
    )


def count_review_questions(conn, subject, project, results) -> ReviewCounts:
    role = review_role(conn, project, subject)
    if not connected_source(conn, project):
        return ReviewCounts(connected=False)
    visible = visible_reviews(project, subject, role)
    cols = visible.c
    key = (cols.source, cols.result_id, cols.result_sha256, cols.variant)
    counts = conn.execute(
        select(*key, func.count(cols.case_id.distinct()))
        .where(cols.state == "open", or_(*(result_filter(cols, result) for result in results)))
        .group_by(*key)
    ).all() if results else []
    by_result = {tuple(row[:4]): row[4] for row in counts}
    return ReviewCounts(connected=True, items=[
        ReviewCount(result=result, questions=by_result.get((result.source, str(result.id), result.sha256, result.variant), 0))
        for result in results
    ])


def review_detail(conn, subject, project, item_id, *, continuation=False, revision=None) -> ReviewDetail:
    role = review_role(conn, project, subject)
    if not connected_source(conn, project):
        raise EvaluationNotFound
    visible = visible_reviews(project, subject, role, item_id=item_id)
    row = conn.execute(select(visible)).mappings().one_or_none()
    if row is None:
        raise EvaluationNotFound
    item = review_item(row, subject, role)
    if continuation and (not item.can_continue or revision != item.revision):
        raise EvaluationNotFound
    anchor = ReviewAnchor.model_validate(row["anchor"])
    evidence = resolve_review_evidence(conn, subject, project, anchor)
    cols = review_facts.c
    history = conn.execute(select(cols.action, cols.state, cols.revision, cols.received_at).where(
        cols.project_id == project, cols.item_id == item_id,
    ).order_by(cols.revision.desc()).limit(20)).mappings()
    return ReviewDetail(item=item, evidence=evidence, history=[ReviewHistory(**event) for event in history])
