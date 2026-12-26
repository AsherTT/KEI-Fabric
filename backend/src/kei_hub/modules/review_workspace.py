"""Read the project review workspace from its existing queue and audit records."""

from typing import Literal
from uuid import UUID

from sqlalchemy import String, Uuid, and_, case, cast, func, literal, or_, select, tuple_
from sqlalchemy.dialects.postgresql import JSONB, aggregate_order_by

from kei_hub.modules.experiments import EvaluationNotFound, ManifestIntegrityError, snapshot_digest
from kei_hub.modules.projects import Digest, Key, Record, review_actions, review_facts
from kei_hub.modules.review_actions import (
    ReviewActionEntry,
    ReviewActionState,
    RouteDestination,
    action_digest,
    action_table_ready,
    is_legacy_close,
    item_basis,
    read_action_history,
    read_action_state,
    stored_action_input,
    verified_entries,
    web_close_digest,
)
from kei_hub.modules.review_evidence import ReviewEvidence, SecondaryReviewCheck
from kei_hub.modules.review_reads import (
    ReviewHistory,
    ReviewItem,
    connected_source,
    result_filter,
    review_item,
    visible_reviews,
)
from kei_hub.modules.scenario_comparisons import scenario_comparisons
from kei_hub.modules.scenario_reports import scenario_reports


class ReviewProgress(Record):
    total: int
    open: int
    completed: int
    historical: int


class WorkspaceReviewItem(ReviewItem):
    category: Literal["unclassified"] = "unclassified"
    source_kind: Literal["import", "rejudge", "baseline", "candidate"]
    source_id: UUID
    variant: Key | None
    round: int
    criterion: Key


class WorkspaceReviewPage(Record):
    connected: bool
    actions_available: bool
    write_role: bool
    progress: ReviewProgress | None
    items: list[WorkspaceReviewItem]
    next_assigned: UUID | None
    filtered_total: int
    page: int
    scope: Digest | None
    restart: bool


class WorkspaceReviewDetail(Record):
    item: WorkspaceReviewItem
    evidence: ReviewEvidence
    basis_complete: bool
    report_kind: Literal["import", "rejudge"] | None
    comparison_candidate: Key | None
    comparison_side: Literal["baseline", "candidate"] | None
    secondary: list[SecondaryReviewCheck]
    actions_available: bool
    destinations: list[RouteDestination]
    can_submit_opinion: bool
    can_recover_action: bool
    action_state: ReviewActionState
    actions: list[ReviewActionEntry]
    before_action: int | None
    facts: list[ReviewHistory]
    before_fact: int | None


def workspace_item(row, subject, role, source_kind):
    anchor = row["anchor"]
    return WorkspaceReviewItem(
        **review_item(row, subject, role).model_dump(),
        source_kind=source_kind, source_id=anchor["id"], variant=anchor["variant"],
        round=anchor["round"], criterion=anchor["criterion"],
    )


def report_scope(visible, project, report_id, report_sha256):
    row = visible.c
    direct = and_(row.source == "report", row.result_id == str(report_id), row.result_sha256 == report_sha256)
    comparison = scenario_comparisons.c
    variants = cast(func.jsonb_build_array(comparison.snapshot["baseline"]), JSONB).op("||")(comparison.snapshot["candidates"])
    variant = cast(func.jsonb_array_elements(variants).table_valued("value", joins_implicitly=True).c.value, JSONB)
    entry = cast(func.jsonb_array_elements(variant["cases"]).table_valued("value", joins_implicitly=True).c.value, JSONB)
    linked = select(1).select_from(scenario_comparisons).where(
        comparison.project_id == project, comparison.id == cast(row.result_id, Uuid),
        comparison.sha256 == row.result_sha256, variant["id"].astext == row.variant,
        entry["case_id"].astext == row.case_id, entry["source"]["kind"].astext == "report",
        entry["source"]["report_id"].astext == str(report_id), entry["report_sha256"].astext == report_sha256,
    ).correlate(visible).exists()
    return or_(direct, and_(row.source == "comparison", linked))


def count_completed(conn, visible, available):
    closed = visible.c
    if not available:
        return 0
    event = review_actions.c
    prior_fact = review_facts.alias("opinion_source")
    origin = prior_fact.c
    query = select(
        *closed, event.event_id.label("opinion_id"), event.actor.label("opinion_actor"),
        event.request_sha256, event.action.label("opinion_action"),
        event.request_id, event.position, event.reason, event.outcome, event.fact_revision,
        origin.fact_sha256.label("prior_sha"), origin.state.label("prior_state"),
        origin.anchor.label("prior_anchor"), origin.assignee.label("prior_assignee"),
        origin.assessment_id.label("prior_assessment"),
    ).select_from(visible.outerjoin(review_actions, (
        (event.project_id == closed.project_id) & (event.item_id == closed.item_id)
        & (event.close_revision == closed.revision)
    )).outerjoin(prior_fact, (
        (origin.project_id == event.project_id) & (origin.item_id == event.item_id)
        & (origin.revision == event.fact_revision)
    ))).where(closed.state == "closed")
    count = 0
    for row in conn.execute(query).mappings():
        if row["opinion_id"] is None:
            if not is_legacy_close(row):
                raise ManifestIntegrityError
            continue
        expected = web_close_digest(
            {"event_id": row["opinion_id"], "request_sha256": row["request_sha256"]},
            {"fact_sha256": row["prior_sha"]},
        )
        payload = stored_action_input({**row, "action": row["opinion_action"]}, row["prior_anchor"])
        payload["outcome"] = row["outcome"]
        if (row["opinion_action"] != "opinion" or row["action"] != "close"
                or row["prior_state"] != "open" or row["prior_anchor"] != row["anchor"]
                or row["prior_assessment"] != row["assessment_id"]
                or row["opinion_actor"] != row["actor"] or row["actor"] != row["assignee"]
                or row["prior_assignee"] != row["actor"] or row["fact_sha256"] != expected
                or row["request_sha256"] != action_digest(row["project_id"], row["item_id"], row["opinion_actor"], payload)
                or row["event_id"] != row["opinion_id"].hex or row["confirmation"] != row["opinion_id"].hex):
            raise ManifestIntegrityError
        count += 1
    return count


def list_workspace_reviews(conn, subject, project, role, *, result, case_id, round_, criterion, run_id,
                           search, history, page, page_size, scope, after=None, report_id=None, report_sha256=None):
    available = action_table_ready(conn)
    if not connected_source(conn, project):
        return WorkspaceReviewPage(
            connected=False, actions_available=False, write_role=role in ("admin", "member"),
            progress=None, items=[], next_assigned=None,
            filtered_total=0, page=1, scope=None, restart=False,
        )
    visible = visible_reviews(project, subject, role)
    cols = visible.c
    if result or report_id:
        filters = []
        if result:
            filters.append(result_filter(cols, result))
        if report_id:
            filters.append(report_scope(visible, project, report_id, report_sha256))
        visible = select(*cols).where(*filters).cte("workspace_review_scope")
        cols = visible.c
    fingerprint = func.string_agg(
        cast(cols.item_id, String) + literal(":") + cast(cols.revision, String),
        aggregate_order_by(literal(","), cols.item_id),
    )
    total, opened, selection_digest = conn.execute(select(
        func.count(cols.item_id), func.count(cols.item_id).filter(cols.state == "open"),
        func.encode(func.sha256(func.convert_to(func.coalesce(fingerprint, ""), "UTF8")), "hex"),
    )).one()
    progress = ReviewProgress(
        total=total, open=opened, completed=count_completed(conn, visible, available), historical=total - opened,
    )
    selection = select(visible).where(cols.state != "open" if history else cols.state == "open")
    filters = {
        "case_id": case_id, "round": round_, "criterion": criterion, "run_id": run_id,
    }
    for field, value in filters.items():
        if value is not None:
            selection = selection.where(cols.anchor[field].astext == str(value))
    if search:
        selection = selection.where(cols.case_id.contains(search.lower(), autoescape=True))
    saved_scope = snapshot_digest({
        "project": project, "role": role, "subject": subject, "scope": selection_digest,
        "filter": filters, "search": search, "history": history, "size": page_size,
        "result": result.model_dump(mode="json") if result else None,
        "report": str(report_id) if report_id else None, "report_sha256": report_sha256,
    })
    selected = selection.cte("workspace_review_selection")
    filtered_total = conn.scalar(select(func.count()).select_from(selected))
    restart = scope is not None and scope != saved_scope
    page = 1 if restart else min(page, max(1, (filtered_total + page_size - 1) // page_size))
    ordered = select(selected).order_by(selected.c.received_at.desc(), selected.c.item_id.desc())
    next_assigned = None
    if not history and role in ("admin", "member"):
        candidates = ordered.where(selected.c.assignee == subject)
        position = tuple_(selected.c.received_at, selected.c.item_id)
        if after:
            candidates = candidates.where(position < tuple_(after.recorded_at, after.id))
        next_assigned = conn.execute(candidates.limit(1)).mappings().first()
        if after and next_assigned:
            earlier = conn.scalar(select(func.count()).select_from(selected).where(
                position > tuple_(next_assigned["received_at"], next_assigned["item_id"]),
            ))
            page = earlier // page_size + 1
    paged = ordered.limit(page_size).offset((page - 1) * page_size).subquery()
    row, report, comparison = paged.c, scenario_reports.c, scenario_comparisons.c
    source_id = cast(row.result_id, Uuid)
    report_kind = select(report.snapshot["kind"].astext).where(
        report.project_id == project, report.id == source_id,
    ).scalar_subquery()
    baseline_id = select(comparison.snapshot["baseline"]["id"].astext).where(
        comparison.project_id == project, comparison.id == source_id,
    ).scalar_subquery()
    source_kind = case(
        (row.source == "report", report_kind),
        (row.variant == baseline_id, "baseline"),
        else_="candidate",
    )
    rows = conn.execute(select(paged, source_kind.label("source_kind")).order_by(
        row.received_at.desc(), row.item_id.desc(),
    )).mappings()
    return WorkspaceReviewPage(
        connected=True, actions_available=available, write_role=role in ("admin", "member"), progress=progress,
        items=[workspace_item(row, subject, role, row["source_kind"]) for row in rows],
        next_assigned=next_assigned["item_id"] if next_assigned else None,
        filtered_total=filtered_total, page=page, scope=saved_scope, restart=restart,
    )


def workspace_review_detail(conn, subject, project, role, item, *, before_action=None, before_fact=None):
    available = action_table_ready(conn)
    if not connected_source(conn, project):
        raise EvaluationNotFound
    visible = visible_reviews(project, subject, role, item_id=item)
    fact = conn.execute(select(visible)).mappings().one_or_none()
    basis = item_basis(conn, subject, project, fact, secondary=True)
    item = workspace_item(fact, subject, role, basis.comparison_side or basis.report_kind)
    events, before = read_action_history(conn, fact, subject, role, before_action) if available else ([], None)
    state = read_action_state(conn, fact, subject, role) if available else ReviewActionState(
        revision=item.revision, position=0, active_route=None, opinion=None,
    )
    cols = review_facts.c
    facts_query = select(review_facts).filter_by(project_id=project, item_id=item.id)
    if before_fact is not None:
        facts_query = facts_query.where(cols.revision < before_fact)
    facts = conn.execute(facts_query.order_by(cols.revision.desc()).limit(21)).mappings().all()
    if available:
        closes = {entry["revision"] for entry in facts[:20] if entry["action"] == "close" and not is_legacy_close(entry)}
        if closes:
            matching = conn.execute(select(review_actions).filter_by(project_id=project, item_id=item.id).where(
                review_actions.c.close_revision.in_(closes),
            )).mappings().all()
            if {row.close_revision for row in matching} != closes:
                raise ManifestIntegrityError
            verified_entries(conn, fact, matching, subject=subject, role=role)
    writable = available and item.can_continue and state.active_route is None
    destinations = ["collect_evidence"] if writable else []
    if writable and basis.complete:
        destinations.extend(["question_error", "challenge_score", "development"])
    return WorkspaceReviewDetail(
        item=item, evidence=basis.evidence, basis_complete=basis.complete, report_kind=basis.report_kind,
        comparison_candidate=basis.comparison_candidate, comparison_side=basis.comparison_side,
        secondary=list(basis.secondary),
        actions_available=available, destinations=destinations, can_submit_opinion=writable and basis.complete,
        can_recover_action=role in ("admin", "member") and item.assignment == "mine",
        action_state=state, actions=events, before_action=before,
        facts=[ReviewHistory(action=row.action, state=row.state, revision=row.revision, received_at=row.received_at)
               for row in facts[:20]],
        before_fact=facts[19]["revision"] if len(facts) > 20 else None,
    )
