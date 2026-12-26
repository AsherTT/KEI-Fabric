"""Append and verify Web review actions bound to the registered primary check."""

from datetime import UTC, datetime
from typing import Annotated, Literal
from uuid import UUID, uuid4

from pydantic import AwareDatetime, Field, NonNegativeInt, PositiveInt, StringConstraints
from sqlalchemy import func, select, text

from kei_hub.api.projects import require_project_write
from kei_hub.modules.experiments import EvaluationNotFound, ManifestIntegrityError, snapshot_digest
from kei_hub.modules.projects import Record, review_actions, review_facts
from kei_hub.modules.review_evidence import ReviewAnchor, resolve_review_basis
from kei_hub.modules.review_facts import EndFact, current_item, lock_review_facts, review_role

ACTION_REVISIONS = frozenset({"0029_review_actions", "0030_project_settings"})
HISTORY_LIMIT = 20
RouteDestination = Literal["collect_evidence", "question_error", "challenge_score", "development"]
Opinion = Literal["pass", "fail"]
ActionKind = Literal["route", "withdraw", "opinion"]
Reason = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=2000, pattern=r"^[^\x00]+$")]


class ActionInput(Record):
    request_id: UUID
    expected_revision: PositiveInt
    expected_position: NonNegativeInt
    anchor: ReviewAnchor
    reason: Reason
    confirmed: Literal[True]


class RouteReview(ActionInput):
    action: Literal["route"]
    destination: RouteDestination


class WithdrawReview(ActionInput):
    action: Literal["withdraw"]
    target_event_id: UUID


class SubmitOpinion(ActionInput):
    action: Literal["opinion"]
    outcome: Opinion


ReviewMutation = Annotated[RouteReview | WithdrawReview | SubmitOpinion, Field(discriminator="action")]


class ReviewActionEntry(Record):
    event_id: UUID
    position: PositiveInt
    fact_revision: PositiveInt
    action: ActionKind
    reason: str | None
    mine: bool
    destination: RouteDestination | None
    target_event_id: UUID | None
    outcome: Opinion | None
    close_revision: PositiveInt | None
    received_at: AwareDatetime


class ReviewActionState(Record):
    revision: PositiveInt
    position: NonNegativeInt
    active_route: ReviewActionEntry | None
    opinion: ReviewActionEntry | None


class ReviewActionReceipt(Record):
    entry: ReviewActionEntry
    current: ReviewActionState
    replayed: bool


class ReviewActionConflict(ValueError):
    pass


class ReviewActionsUnavailable(ValueError):
    pass


def action_table_ready(conn, *, write=False):
    table = conn.scalar(select(func.to_regclass(review_actions.name)))
    version = conn.exec_driver_sql("SELECT version_num FROM alembic_version").scalar_one()
    if table is None and version[:5] in {f"{number:04d}_" for number in range(1, 29)}:
        return False
    if table is None or version not in ACTION_REVISIONS:
        raise ManifestIntegrityError
    # Order table access ahead of the fact writes. Downgrade takes the exclusive lock
    # on this same table before inspecting it, even when the expected version was read earlier.
    lock_mode = "ROW EXCLUSIVE" if write else "ACCESS SHARE"
    conn.exec_driver_sql(f"LOCK TABLE evaluation_review_actions IN {lock_mode} MODE")
    found = set(conn.execute(text("""
        SELECT conname::text FROM pg_constraint AS c
        WHERE c.conrelid = to_regclass('evaluation_review_actions') AND c.convalidated
          AND (c.conindid = 0 OR EXISTS (
            SELECT FROM pg_index WHERE indexrelid = c.conindid AND indisvalid AND indisready
          ))
    """)).scalars())
    expected = {constraint.name for constraint in review_actions.constraints if constraint.name}
    expected.add("evaluation_review_actions_pkey")
    if not expected <= found:
        raise ManifestIntegrityError
    frozen_columns = set(conn.execute(text("""
        SELECT attname::text, attnotnull, format_type(atttypid, atttypmod) FROM pg_attribute
        WHERE attrelid = to_regclass('evaluation_review_actions') AND attnum > 0 AND NOT attisdropped
    """)))
    expected_columns = set()
    for column in review_actions.c:
        declared = column.type.compile(dialect=conn.dialect).lower().replace("varchar", "character varying")
        expected_columns.add((column.name, not column.nullable, declared))
    if frozen_columns != expected_columns:
        raise ManifestIntegrityError
    return True


def action_digest(project, item_id, actor, body):
    return snapshot_digest({
        "project": project, "item": str(item_id), "actor": actor, "input": body,
    })


def web_close_digest(event, fact):
    return snapshot_digest({
        "kind": "web_review_opinion", "event": str(event["event_id"]),
        "request": event["request_sha256"], "prior_fact": fact["fact_sha256"],
    })


def is_legacy_close(fact):
    if fact["revision"] < 2 or fact["action"] != "close" or fact["state"] != "closed":
        return False
    payload = EndFact(
        action="close", item_id=fact["item_id"], previous_revision=fact["revision"] - 1,
        event_id=fact["event_id"], confirmation=fact["confirmation"],
    )
    return fact["fact_sha256"] == snapshot_digest(payload.model_dump(mode="json"))


def actions_for(project, item_id):
    return select(review_actions).filter_by(project_id=project, item_id=item_id)


def stored_action_input(row, anchor):
    return {
        "action": row["action"], "anchor": anchor, "reason": row["reason"],
        "confirmed": True, "request_id": str(row["request_id"]),
        "expected_revision": row["fact_revision"], "expected_position": row["position"] - 1,
    }


def verified_entries(conn, fact, rows, *, subject, role):
    if not rows:
        return []
    project, item_id = fact["project_id"], fact["item_id"]
    positions = {row["position"] - 1 for row in rows if row["position"] > 1}
    predecessors = {}
    if positions:
        predecessors = {r["position"]: r for r in conn.execute(
            actions_for(project, item_id).where(review_actions.c.position.in_(positions))
        ).mappings()}
    revisions = {r["fact_revision"] for r in rows} | {r["close_revision"] for r in rows if r["close_revision"]}
    facts = {r["revision"]: r for r in conn.execute(select(review_facts).filter_by(
        project_id=project, item_id=item_id,
    ).where(review_facts.c.revision.in_(revisions))).mappings()}
    results = []
    for row in rows:
        source = facts.get(row["fact_revision"])
        if (source is None or source["state"] != "open" or source["assignee"] != row["actor"]
                or source["anchor"] != fact["anchor"] or source["assessment_id"] != fact["assessment_id"]):
            raise ManifestIntegrityError
        prior = predecessors.get(row["position"] - 1)
        if row["position"] > 1 and (prior is None or prior["fact_revision"] > row["fact_revision"]):
            raise ManifestIntegrityError
        if (prior and prior["fact_revision"] == row["fact_revision"]
                and row["action"] in ("route", "opinion") and prior["action"] != "withdraw"):
            raise ManifestIntegrityError
        payload = stored_action_input(row, source["anchor"])
        target_event_id = None
        if row["action"] == "route":
            payload["destination"] = row["destination"]
        if row["action"] == "withdraw":
            target = predecessors.get(row["target_position"])
            if (target is None or target["action"] != "route" or target["actor"] != row["actor"]
                    or target["fact_revision"] != row["fact_revision"]):
                raise ManifestIntegrityError
            target_event_id = target["event_id"]
            payload["target_event_id"] = str(target_event_id)
        if row["action"] == "opinion":
            payload["outcome"] = row["outcome"]
            closed = facts.get(row["close_revision"])
            if (closed is None or closed["action"] != "close" or closed["state"] != "closed"
                    or closed["event_id"] != row["event_id"].hex or closed["confirmation"] != row["event_id"].hex
                    or closed["actor"] != row["actor"] or closed["assignee"] != row["actor"]
                    or closed["assessment_id"] != source["assessment_id"] or closed["anchor"] != source["anchor"]
                    or closed["fact_sha256"] != web_close_digest(row, source)):
                raise ManifestIntegrityError
        if row["request_sha256"] != action_digest(project, item_id, row["actor"], payload):
            raise ManifestIntegrityError
        mine = row["actor"] == subject
        can_read_reason = mine or role == "admin" or (fact["assignee"] == subject and role == "member")
        results.append(ReviewActionEntry(
            event_id=row["event_id"], position=row["position"], fact_revision=row["fact_revision"],
            action=row["action"], reason=row["reason"] if can_read_reason else None, mine=mine,
            destination=row["destination"], target_event_id=target_event_id, outcome=row["outcome"],
            close_revision=row["close_revision"], received_at=row["received_at"],
        ))
    return results


def read_action_state(conn, fact, subject, role):
    last = conn.execute(actions_for(fact["project_id"], fact["item_id"]).order_by(
        review_actions.c.position.desc(),
    ).limit(1)).mappings().one_or_none()
    entry = verified_entries(conn, fact, [last], subject=subject, role=role)[0] if last else None
    active = entry if (entry and entry.action == "route" and fact["state"] == "open"
                       and entry.fact_revision == fact["revision"]) else None
    opinion = entry if entry and entry.action == "opinion" and entry.close_revision == fact["revision"] else None
    if fact["state"] == "closed" and opinion is None and not is_legacy_close(fact):
        raise ManifestIntegrityError
    return ReviewActionState(
        revision=fact["revision"], position=entry.position if entry else 0, active_route=active, opinion=opinion,
    )


def read_action_history(conn, fact, subject, role, before=None):
    query = actions_for(fact["project_id"], fact["item_id"])
    if before is not None:
        query = query.where(review_actions.c.position < before)
    rows = conn.execute(query.order_by(review_actions.c.position.desc()).limit(HISTORY_LIMIT + 1)).mappings().all()
    history = verified_entries(conn, fact, rows[:HISTORY_LIMIT], subject=subject, role=role)
    return history, history[-1].position if len(rows) > HISTORY_LIMIT else None


def item_basis(conn, subject, project, fact, *, secondary=False):
    if fact is None or fact["anchor"] is None:
        raise EvaluationNotFound
    basis = resolve_review_basis(
        conn, subject, project, ReviewAnchor.model_validate(fact["anchor"]), include_secondary=secondary,
    )
    if (basis.evidence.assessment_id, basis.evidence.case_title) != (fact["assessment_id"], fact["case_title"]):
        raise ManifestIntegrityError
    return basis


def append_web_close(conn, fact, event):
    identity = event["event_id"].hex
    return conn.execute(review_facts.insert().values(
        project_id=fact["project_id"], event_id=identity, item_id=fact["item_id"],
        revision=event["close_revision"], action="close", state="closed", actor=event["actor"],
        assignee=fact["assignee"], confirmation=identity, fact_sha256=web_close_digest(event, fact),
        received_at=event["received_at"], anchor=fact["anchor"], assessment_id=fact["assessment_id"],
        case_title=fact["case_title"],
    ).returning(review_facts)).mappings().one()


def record_review_action(conn, subject, project, item_id, body: ReviewMutation) -> ReviewActionReceipt:
    role = review_role(conn, project, subject, lock=True)
    if role not in ("admin", "member"):
        require_project_write(conn, project, subject)
    lock_review_facts(conn, project)
    if not action_table_ready(conn, write=True):
        raise ReviewActionsUnavailable
    fact = current_item(conn, project, item_id)
    if fact is None or fact["assignee"] != subject:
        raise EvaluationNotFound
    basis = item_basis(conn, subject, project, fact)
    if basis.evidence.anchor != body.anchor:
        raise EvaluationNotFound
    state = read_action_state(conn, fact, subject, role)
    digest = action_digest(project, item_id, subject, body.model_dump(mode="json"))
    prior = conn.execute(select(review_actions).filter_by(
        project_id=project, request_id=body.request_id,
    )).mappings().one_or_none()
    if prior is not None:
        if (prior["actor"] != subject or prior["item_id"] != item_id
                or state.revision not in (prior["fact_revision"], prior["close_revision"])):
            raise EvaluationNotFound
        if digest != prior["request_sha256"]:
            raise ReviewActionConflict("REVIEW_REQUEST_CONFLICT")
        entry = verified_entries(conn, fact, [prior], subject=subject, role=role)[0]
        return ReviewActionReceipt(entry=entry, current=state, replayed=True)
    if (fact["state"] != "open" or body.expected_revision != state.revision
            or body.expected_position != state.position):
        raise ReviewActionConflict("REVIEW_VERSION_CONFLICT")
    if isinstance(body, WithdrawReview):
        if not (state.active_route and state.active_route.mine and body.target_event_id == state.active_route.event_id):
            raise ReviewActionConflict("REVIEW_ROUTE_CONFLICT")
    elif state.active_route:
        raise ReviewActionConflict("REVIEW_ROUTE_CONFLICT")
    elif not basis.complete and (not isinstance(body, RouteReview) or body.destination != "collect_evidence"):
        raise ReviewActionConflict("REVIEW_EVIDENCE_INCOMPLETE")

    event = {
        "project_id": project, "item_id": item_id, "fact_revision": state.revision, "position": state.position + 1,
        "actor": subject, "event_id": uuid4(), "request_id": body.request_id, "request_sha256": digest,
        "action": body.action, "reason": body.reason, "received_at": datetime.now(UTC),
        "destination": body.destination if isinstance(body, RouteReview) else None,
        "target_position": state.position if isinstance(body, WithdrawReview) else None,
        "outcome": body.outcome if isinstance(body, SubmitOpinion) else None,
        "close_revision": state.revision + 1 if isinstance(body, SubmitOpinion) else None,
    }
    if isinstance(body, SubmitOpinion):
        fact = append_web_close(conn, fact, event)
    stored = conn.execute(review_actions.insert().values(**event).returning(review_actions)).mappings().one()
    entry = verified_entries(conn, fact, [stored], subject=subject, role=role)[0]
    current = ReviewActionState(
        revision=fact["revision"], position=entry.position, active_route=entry if entry.action == "route" else None,
        opinion=entry if entry.action == "opinion" else None,
    )
    return ReviewActionReceipt(entry=entry, current=current, replayed=False)
