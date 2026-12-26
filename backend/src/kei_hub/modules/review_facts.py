"""Append authenticated project review facts in the owning write transaction."""

from datetime import UTC, datetime
from typing import Annotated, Literal
from uuid import NAMESPACE_URL, UUID, uuid5

from pydantic import Field, PositiveInt, TypeAdapter
from sqlalchemy import func, select

from kei_hub.api.projects import require_cutover_writer
from kei_hub.modules.auth import password_user, users
from kei_hub.modules.experiments import EvaluationNotFound, ManifestIntegrityError, snapshot_digest
from kei_hub.modules.holdout_access import lock_evidence_write
from kei_hub.modules.projects import Digest, Key, Record, memberships, projects, review_facts
from kei_hub.modules.review_evidence import ReviewAnchor, resolve_review_evidence

ReviewState = Literal["open", "closed", "revoked"]
ReviewAction = Literal["open", "assign", "close", "revoke", "reopen"]


class ConfirmedFact(Record):
    event_id: Key
    confirmation: Key


class ConnectFact(ConfirmedFact):
    action: Literal["connect"]


class OpenFact(ConfirmedFact):
    action: Literal["open"]
    anchor: ReviewAnchor
    assignee: Key | None = None


class FollowingFact(ConfirmedFact):
    item_id: UUID
    previous_revision: PositiveInt


class AssignFact(FollowingFact):
    action: Literal["assign"]
    assignee: Key | None


class EndFact(FollowingFact):
    action: Literal["close", "revoke"]


class ReopenFact(FollowingFact):
    action: Literal["reopen"]
    assignee: Key | None


fact_input = TypeAdapter(Annotated[
    ConnectFact | OpenFact | AssignFact | EndFact | ReopenFact, Field(discriminator="action"),
])


class FactReceipt(Record):
    event_id: Key
    item_id: UUID
    revision: int
    recorded_revision: int
    state: Literal["open", "closed", "revoked", "connected"]
    fact_sha256: Digest
    replayed: bool


class ReviewFactError(ValueError):
    """A fixed input or write-authorization error safe for the local console."""


def has_review_table(conn):
    if conn.scalar(select(func.to_regclass(review_facts.name))) is not None:
        return True
    revision = conn.exec_driver_sql("SELECT version_num FROM alembic_version").scalar_one()
    if revision[:5] in {f"{number:04d}_" for number in range(1, 28)}:
        return False
    raise ManifestIntegrityError


def review_role(conn, project, subject, *, lock=False):
    query = select(memberships.c.role).filter_by(project_id=project, subject=subject)
    role = conn.scalar(query.with_for_update(read=True) if lock else query)
    if role is None:
        raise EvaluationNotFound
    return role


def source_confirmed(conn, project):
    return conn.scalar(select(review_facts.c.item_id).filter_by(project_id=project, revision=0)) is not None


def validate_assignment(conn, project, actor, assignee, anchor):
    if assignee is None:
        return
    if conn.scalar(
        select(users.c.subject).join(memberships, memberships.c.subject == users.c.subject).where(
            memberships.c.project_id == project, users.c.subject == assignee, users.c.is_active,
            memberships.c.role.in_(("admin", "member")),
        ).with_for_update(read=True)
    ) is None:
        raise ReviewFactError("INVALID_ASSIGNEE")
    if assignee != actor:
        resolve_review_evidence(conn, assignee, project, anchor)


def item_key(project, anchor: ReviewAnchor) -> UUID:
    value = anchor.model_dump(mode="json", include={"source", "id", "variant", "case_id", "round"})
    return uuid5(NAMESPACE_URL, f"kei-fabric:review:{project}:{snapshot_digest(value)}")


def current_item(conn, project, item):
    return conn.execute(
        select(review_facts).filter_by(project_id=project, item_id=item)
        .order_by(review_facts.c.revision.desc()).limit(1)
    ).mappings().one_or_none()


def following_state(body, previous):
    state, assignee = previous["state"], previous["assignee"]
    if body.action == "reopen":
        if state not in ("closed", "revoked"):
            raise ReviewFactError("INVALID_TRANSITION")
        return "open", body.assignee
    if state != "open":
        raise ReviewFactError("INVALID_TRANSITION")
    if body.action == "assign":
        if body.assignee == assignee:
            raise ReviewFactError("INVALID_TRANSITION")
        return "open", body.assignee
    return "closed" if body.action == "close" else "revoked", assignee


def receipt(event, current, *, replayed):
    return FactReceipt(
        event_id=event["event_id"], item_id=event["item_id"], revision=current["revision"],
        recorded_revision=event["revision"], state=current["state"],
        fact_sha256=event["fact_sha256"], replayed=replayed,
    )


def lock_review_facts(conn, project):
    require_cutover_writer(conn, project, "scenario")
    # Serialize both producers and order source checks with holdout intake.
    lock_evidence_write(conn, project, "review-facts", "project")
    conn.execute(select(projects.c.id).where(projects.c.id == project).with_for_update(read=True)).scalar_one()


def record_review_fact(conn, project, email, password, body) -> FactReceipt:
    actor = password_user(conn, email, password, lock=True)
    if actor is None or review_role(conn, project, actor.subject, lock=True) != "admin":
        raise ReviewFactError("ACCESS_DENIED")
    if not has_review_table(conn):
        raise ReviewFactError("SOURCE_UNAVAILABLE")
    lock_review_facts(conn, project)
    key = snapshot_digest(body.model_dump(mode="json"))
    prior_event = conn.execute(select(review_facts).filter_by(
        project_id=project, event_id=body.event_id,
    )).mappings().one_or_none()
    if prior_event is not None:
        if (prior_event["fact_sha256"], prior_event["actor"]) != (key, actor.subject):
            raise ReviewFactError("EVENT_CONFLICT")
        if prior_event["anchor"] is not None:
            resolve_review_evidence(conn, actor.subject, project, ReviewAnchor.model_validate(prior_event["anchor"]))
        return receipt(prior_event, current_item(conn, project, prior_event["item_id"]), replayed=True)

    anchor, evidence, assignee = None, None, None
    if isinstance(body, ConnectFact):
        if source_confirmed(conn, project):
            raise ReviewFactError("SOURCE_ALREADY_CONFIRMED")
        item_id = uuid5(NAMESPACE_URL, f"kei-fabric:review-source:{project}")
        revision, state = 0, "connected"
    elif not source_confirmed(conn, project):
        raise ReviewFactError("SOURCE_UNAVAILABLE")
    elif isinstance(body, OpenFact):
        anchor, assignee = body.anchor, body.assignee
        evidence = resolve_review_evidence(conn, actor.subject, project, anchor)
        item_id = item_key(project, anchor)
        if current_item(conn, project, item_id) is not None:
            raise ReviewFactError("ITEM_EXISTS")
        validate_assignment(conn, project, actor.subject, assignee, anchor)
        revision, state = 1, "open"
    else:
        item_id = body.item_id
        previous = current_item(conn, project, item_id)
        if previous is None or previous["anchor"] is None:
            raise EvaluationNotFound
        anchor = ReviewAnchor.model_validate(previous["anchor"])
        evidence = resolve_review_evidence(conn, actor.subject, project, anchor)
        if body.previous_revision != previous["revision"]:
            raise ReviewFactError("REVISION_CONFLICT")
        revision = previous["revision"] + 1
        state, assignee = following_state(body, previous)
        if state == "open":
            validate_assignment(conn, project, actor.subject, assignee, anchor)
    saved = conn.execute(review_facts.insert().values(
        project_id=project, event_id=body.event_id, item_id=item_id, revision=revision,
        action=body.action, state=state, actor=actor.subject, assignee=assignee,
        confirmation=body.confirmation, fact_sha256=key, received_at=datetime.now(UTC),
        anchor=anchor.model_dump(mode="json") if anchor else None,
        assessment_id=evidence.assessment_id if evidence else None, case_title=evidence.case_title if evidence else None,
    ).returning(review_facts)).mappings().one()
    return receipt(saved, saved, replayed=False)
