"""The project run catalog. The database filters authorized main entries before paging."""

from typing import Literal
from uuid import UUID

from pydantic import AwareDatetime, Field, ValidationError
from sqlalchemy import (
    DateTime,
    String,
    Text,
    and_,
    case,
    cast,
    column,
    func,
    literal,
    or_,
    select,
    true,
    union_all,
)
from sqlalchemy.dialects.postgresql import JSONB

from kei_hub.modules.assessment_batch_queue import _recorded_call, trial_batches, trial_calls
from kei_hub.modules.assessment_runs import assessment_runs, run_origin
from kei_hub.modules.assessments import assessments
from kei_hub.modules.experiments import ManifestIntegrityError
from kei_hub.modules.project_overview import RunKind, overview_run_sources, require_project
from kei_hub.modules.projects import Key, Record
from kei_hub.modules.scenario_library import scenario_versions
from kei_hub.modules.scenario_reports import scenario_reports
from kei_hub.modules.trial_evidence import TrialDetail, milliseconds

Lane = Literal["running", "attention", "finished"]
View = Literal["board", "all", "running", "attention", "finished"]
LANES = ("running", "attention", "finished")
TERMINAL = ("completed", "succeeded", "failed", "stopped", "cancelled", "archived")


class RunVersion(Record):
    agent_id: Key
    version_id: Key


class RunDistribution(Record):
    passed: int = 0
    failed: int = 0
    pending: int = 0
    missing: int = 0
    not_applicable: int = 0


class RunProgress(Record):
    planned: int
    completed: int
    normal: RunDistribution
    controlled: RunDistribution


class RunEstimate(Record):
    currency: Literal["CNY", "USD"]
    amount_micros: int


class BoardRun(Record):
    kind: RunKind
    id: str
    assessment_id: UUID | None
    case_id: Key | None
    agent_id: Key | None
    version: Key | None
    title: str
    lane: Lane
    status: str
    time: AwareDatetime | None
    origin: Literal["product_execution", "import_declaration", "unverified_record", "trial", "queue"]
    stop_reason: str | None
    relation: Literal["verified", "unknown", "inconsistent"] | None
    progress: RunProgress | None
    duration_ms: float | None = Field(default=None, exclude_if=lambda value: value is None)
    estimates: list[RunEstimate] | None = Field(default=None, exclude_if=lambda value: value is None)


class BoardPage(Record):
    view: Literal["all", "running", "attention", "finished"]
    number: int
    total: int
    size: int
    items: list[BoardRun]


class BoardCounts(Record):
    all: int
    running: int
    attention: int
    finished: int


class RunBoard(Record):
    counts: BoardCounts
    versions: list[RunVersion]
    pages: list[BoardPage]


def trial_rounds(batch, name="round"):
    return func.jsonb_array_elements(batch.trials).table_valued(
        column("item", JSONB), with_ordinality="ordinal",
    ).render_derived().lateral(name)


def round_links(trials, project_id, run_ids=None):
    """Select claims from visible batches and test only their stored identity fields."""
    batch, plan, run = trial_batches.c, assessments.c, assessment_runs.c
    visible = trials.with_only_columns(
        batch.id, batch.assessment_id, batch.trials, batch.plan, batch.plan_sha256,
        plan.manifest_sha256, plan.agent_id, plan.version_id,
    ).cte("authorized_batches")
    rounds = trial_rounds(visible.c)
    item = rounds.c.item
    binding = visible.c.plan["binding"]
    saved = run.snapshot["evidence"]
    link = saved["execution"]
    identifier = item["run_id"].astext
    number = cast(rounds.c.ordinal, String)
    batch_id = cast(visible.c.id, String)
    assessment_id = cast(visible.c.assessment_id, String)
    path = func.concat(
        "/api/v1/projects/", project_id, "/assessments/", assessment_id, "/trial-batches/", batch_id,
    )
    matching = and_(
        run.assessment_id == visible.c.assessment_id,
        item["batch_id"].astext == batch_id,
        item["number"].astext == number,
        item["trial_plan_sha256"].astext == visible.c.plan_sha256,
        item["run_sha256"].astext == run.sha256,
        saved["run_id"].astext == run.run_id,
        binding == run.snapshot["binding"],
        binding["project_id"].astext == project_id,
        binding["assessment_id"].astext == assessment_id,
        binding["plan_sha256"].astext == visible.c.manifest_sha256,
        binding["agent_id"].astext == visible.c.agent_id,
        binding["version_id"].astext == visible.c.version_id,
        binding["case_id"].astext == visible.c.plan["request"]["case_id"].astext,
        visible.c.plan["request"]["id"].astext == batch_id,
        or_(
            ~visible.c.plan.has_key("selection") & link.astext.is_(None),  # noqa: W601
            (link["batch_id"].astext == batch_id) & (link["trial"].astext == number)
            & (link["trial_plan_sha256"].astext == visible.c.plan_sha256)
            & (link["batch_path"].astext == path),
        ),
    )
    query = select(
        identifier.label("run_id"), visible.c.id.label("batch_id"), item.label("round"),
        func.coalesce(matching, False).label("valid"),
        func.count().over(partition_by=identifier).label("claim_count"),
    ).select_from(visible.join(rounds, true()).outerjoin(
        assessment_runs, (run.project_id == project_id) & (run.run_id == identifier),
    ))
    if run_ids is not None:
        query = query.where(identifier.in_(run_ids))
    return query.cte("round_claims")


def ambiguous_round_sources(conn, subject, project_id, run_ids):
    if not run_ids:
        return set()
    _, trials, _ = overview_run_sources(conn, subject, project_id)
    claims = round_links(trials, project_id, run_ids)
    return set(conn.scalars(select(claims.c.run_id).where(claims.c.claim_count > 1).distinct()))


def board_catalog(conn, subject, project_id):
    stored, trials, queued = overview_run_sources(conn, subject, project_id, board=True)
    claims = round_links(trials, project_id)
    counts = select(
        claims.c.run_id, (func.count() == 1).label("unique_claim"),
        func.bool_and(claims.c.valid).label("valid"),
    ).where(claims.c.run_id.is_not(None)).group_by(claims.c.run_id).subquery()
    run = assessment_runs.c
    stored = stored.outerjoin(counts, counts.c.run_id == run.run_id).where(
        ~func.coalesce(counts.c.unique_claim & counts.c.valid, False),
    ).add_columns(case(
        (counts.c.run_id.is_not(None), literal("inconsistent")), else_=literal("unknown"),
    ).label("relation"))
    missing_relation = literal(None, type_=Text).label("relation")
    activity = union_all(stored, trials.add_columns(missing_relation), queued.add_columns(missing_relation)).cte()
    cols = activity.c
    state = case(
        ((cols.kind == "trial") & cols.status.startswith("exec_", autoescape=True),
         func.substr(cols.status, 6)),
        else_=cols.status,
    )
    # Import status is a declaration. Only the queue and batches can prove active processing.
    state = case(
        ((cols.kind != "record") & (state == "running") & cols.lease_until.is_not(None)
         & (cols.lease_until <= func.transaction_timestamp()), literal("recoverable")),
        ((cols.kind != "record") & (state == "running") & cols.lease_until.is_(None)
         & ((cols.kind == "queue") | (cols.status == "exec_running")), literal("unknown")),
        else_=func.coalesce(state, literal("unknown")),
    )
    lane = case(
        (state.in_(TERMINAL), literal("finished")),
        ((cols.kind != "record") & state.in_(("running", "cancelling")), literal("running")),
        else_=literal("attention"),
    )
    return select(cols, state.label("display_status"), lane.label("lane")).cte("run_catalog"), claims


def original_results(project_id, run_ids):
    """Stored original judgments for these runs, bound to the same frozen rule and scenario."""
    report, run, plan, scene = scenario_reports.c, assessment_runs.c, assessments.c, scenario_versions.c
    score = report.snapshot["score"]
    return select(
        report.run_id, report.snapshot, report.sha256, scene.snapshot_sha256.label("scenario_sha256"),
    ).select_from(scenario_reports.join(
        assessment_runs, (run.project_id == report.project_id) & (run.run_id == report.run_id),
    ).join(assessments, (plan.project_id == run.project_id) & (plan.id == run.assessment_id)).outerjoin(
        scenario_versions, (scene.project_id == report.project_id)
        & (scene.scenario_id == report.scenario_id) & (scene.version == report.scenario_version),
    )).where(
        report.project_id == project_id, report.run_id.in_(run_ids),
        report.snapshot["kind"].astext == "import", report.snapshot["original_report_path"].astext.is_(None),
    ).add_columns((
        (score["run_id"].astext == run.run_id) & (score["run_sha256"].astext == run.sha256)
        & (score["binding"] == run.snapshot["binding"])
        & (score["scenario_sha256"].astext == scene.snapshot_sha256)
        & (score["suite_id"].astext == plan.suite_id) & (score["suite_version_id"].astext == plan.suite_version_id)
        & (score["rule_id"].astext == plan.manifest["rule"]["id"].astext)
        & (score["rule_version_id"].astext == plan.manifest["rule"]["version_id"].astext)
    ).label("bound"))


def page_progress(conn, project_id, claims, batch_ids):
    if not batch_ids:
        return {}, set()
    batch = trial_batches.c
    plans = conn.execute(select(
        batch.id, batch.plan["request"]["planned"].astext.label("planned"),
    ).where(batch.project_id == project_id, batch.id.in_(batch_ids))).mappings()
    progress = {
        row["id"]: RunProgress(planned=int(row["planned"]), completed=0,
                               normal=RunDistribution(), controlled=RunDistribution())
        for row in plans if row["planned"] and row["planned"].isdecimal()
    }
    item = claims.c.round
    page_rounds = conn.execute(select(
        claims.c.batch_id, claims.c.run_id, claims.c.valid, claims.c.claim_count,
        item["cohort"].astext.label("cohort"), item["execution_complete"].astext.label("complete"),
    ).where(
        claims.c.batch_id.in_(batch_ids),
    )).mappings().all()
    completed = [row for row in page_rounds if row["complete"] == "true"]
    conflicts = {row["batch_id"] for row in page_rounds if row["run_id"] and row["claim_count"] > 1}
    verdicts = stored_verdicts(conn, project_id, {
        row["run_id"] for row in completed if row["valid"] and row["claim_count"] == 1
    })
    for row in completed:
        entry = progress.get(row["batch_id"])
        if entry is None:
            continue
        entry.completed += 1
        distribution = entry.controlled if row["cohort"] == "controlled" else entry.normal
        verdict = verdicts.get(row["run_id"]) if row["valid"] and row["claim_count"] == 1 else None
        bucket = verdict.result if verdict else "missing"
        setattr(distribution, bucket, getattr(distribution, bucket) + 1)
    return progress, conflicts


def elapsed_millis(start, end):
    return milliseconds(start, end) if start and end and end >= start else None


def batch_estimates(details, persisted):
    calls, conflicts = {}, set()
    for detail in details:
        for attempt in detail.attempts:
            for call in attempt.calls:
                key = (detail.number, call.id)
                if key in calls and calls[key] != call:
                    conflicts.add(key)
                if call.execution and (
                    call.execution.state != "observed" or persisted.get(key) != (attempt.number, call)
                ):
                    conflicts.add(key)
                calls.setdefault(key, call)
    if conflicts:
        return None
    estimates = {}
    for call in calls.values():
        charge = call.charge
        if charge.kind == "estimated" and charge.amount_micros is not None:
            estimates[charge.currency] = estimates.get(charge.currency, 0) + charge.amount_micros
    return [RunEstimate(currency=currency, amount_micros=amount) for currency, amount in sorted(estimates.items())] or None


def list_metrics(conn, project_id, claims, rows):
    metrics = {}
    record_ids = {row["id"] for row in rows if row["kind"] == "record"}
    if record_ids:
        run = assessment_runs.c
        evidence = run.snapshot["evidence"]
        for row in conn.execute(select(
            run.run_id, cast(evidence["started_at"].astext, DateTime(timezone=True)).label("started"),
            cast(evidence["ended_at"].astext, DateTime(timezone=True)).label("ended"),
        ).where(run.project_id == project_id, run.run_id.in_(record_ids))).mappings():
            metrics["record", row["run_id"]] = {"duration_ms": elapsed_millis(row["started"], row["ended"])}
    batch_ids = {UUID(row["id"]) for row in rows if row["kind"] == "trial" and row["lane"] == "finished"}
    if not batch_ids:
        return metrics
    saved = {}
    for row in conn.execute(select(trial_calls).filter_by(project_id=project_id)
                            .where(trial_calls.c.batch_id.in_(batch_ids))).mappings():
        try:
            call = _recorded_call(row)
        except (ManifestIntegrityError, ValidationError):
            continue
        if call.id == row["call_id"]:
            saved.setdefault(row["batch_id"], {})[row["round_number"], call.id] = (row["attempt_number"], call)
    batches = {}
    for row in conn.execute(select(claims).where(claims.c.batch_id.in_(batch_ids))).mappings():
        batches.setdefault(row["batch_id"], []).append(
            row["round"] if row["valid"] and row["claim_count"] == 1 else None
        )
    for identifier, evidence in batches.items():
        if None in evidence:
            continue
        try:
            details = sorted((TrialDetail.model_validate(item) for item in evidence), key=lambda item: item.number)
        except ValidationError:
            continue
        metrics["trial", str(identifier)] = {
            "duration_ms": elapsed_millis(details[0].started_at, details[-1].ended_at),
            "estimates": batch_estimates(details, saved.get(identifier, {})),
        }
    return metrics


def stored_verdicts(conn, project_id, run_ids):
    from kei_hub.modules.experiments import snapshot_digest
    from kei_hub.modules.scenario_reports import ScenarioReportSnapshot

    results = {}
    if not run_ids:
        return results
    for row in conn.execute(original_results(project_id, run_ids)).mappings():
        score = None
        if row["run_id"] not in results and row["bound"] and snapshot_digest(row["snapshot"]) == row["sha256"]:
            score = ScenarioReportSnapshot.model_validate(row["snapshot"]).score
        results[row["run_id"]] = score
    return results


def read_run_board(conn, subject, project_id, *, view, pages, search, version):
    require_project(conn, subject, project_id)
    catalog, claims = board_catalog(conn, subject, project_id)
    cols = catalog.c
    filtered = select(cols)
    if search:
        fields = (cols.id, cols.title, cols.case_id, cols.agent_id)
        filtered = filtered.where(or_(*(value.icontains(search, autoescape=True) for value in fields)))
    filtered = filtered.cte("search_matches")
    cols = filtered.c
    chosen = ((cols.agent_id == version.agent_id) & (cols.version == version.version_id)) if version else true()
    counts = conn.execute(select(
        func.count().filter(chosen).label("all"),
        *(func.count().filter(chosen & (cols.lane == lane)).label(lane) for lane in LANES),
    ).select_from(filtered)).mappings().one()
    versions = conn.execute(select(cols.agent_id, cols.version).where(
        cols.agent_id.is_not(None), cols.version.is_not(None),
    ).distinct().order_by(cols.agent_id, cols.version)).all()
    size = 3 if view == "board" else 8
    queries, result = [], []
    for target in LANES if view == "board" else (view,):
        total = counts[target]
        number = min(pages[target], max(1, (total + size - 1) // size))
        result.append(BoardPage(view=target, number=number, total=total, size=size, items=[]))
        condition = chosen if target == "all" else chosen & (cols.lane == target)
        if total:
            queries.append(select(cols).where(condition).order_by(
                cols.time.desc().nulls_last(), cols.kind, cols.id,
            ).offset((number - 1) * size).limit(size))
    if queries:
        selected = union_all(*queries).subquery() if len(queries) > 1 else queries[0].subquery()
        rows = conn.execute(select(selected).order_by(
            selected.c.time.desc().nulls_last(), selected.c.kind, selected.c.id,
        )).mappings().all()
        progress, conflicts = page_progress(
            conn, project_id, claims, {UUID(row["id"]) for row in rows if row["kind"] == "trial"},
        )
        metrics = list_metrics(conn, project_id, claims, rows) if view != "board" else {}
        destinations = {page.view: page for page in result}
        for row in rows:
            fields = dict(row)
            fields["status"] = fields.pop("display_status")
            executed, captured = fields.pop("executed"), fields.pop("captured")
            fields.pop("lease_until")
            fields["title"] = fields["title"] or fields["case_id"] or fields["id"]
            fields["progress"] = None
            if fields["kind"] == "record":
                fields["origin"] = run_origin(fields["origin"], has_execution=executed, has_framework_capture=captured)
            elif fields["kind"] == "trial":
                identifier = UUID(fields["id"])
                fields["progress"] = progress.get(identifier)
                if identifier in conflicts:
                    fields["relation"] = "inconsistent"
            fields.update(metrics.get((fields["kind"], fields["id"]), {}))
            target = row["lane"] if view == "board" else view
            destinations[target].items.append(BoardRun.model_validate(fields))
    return RunBoard(
        counts=BoardCounts.model_validate(counts),
        versions=[RunVersion(agent_id=agent, version_id=version_id) for agent, version_id in versions],
        pages=result,
    )
