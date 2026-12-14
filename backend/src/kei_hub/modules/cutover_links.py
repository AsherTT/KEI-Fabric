"""Resolve historical Portal addresses through the original project readers."""

from dataclasses import dataclass
from typing import Literal
from urllib.parse import parse_qs, quote, unquote, urlencode, urlsplit
from uuid import UUID

from pydantic import TypeAdapter, ValidationError

from kei_hub.modules.assessment_inputs import EvidenceId
from kei_hub.modules.assessment_runs import get_assessment_run
from kei_hub.modules.assessments import get_assessment
from kei_hub.modules.cutover_guard import CutoverMode, get_cutover
from kei_hub.modules.experiments import EvaluationNotFound, get_experiment
from kei_hub.modules.issues import Issue
from kei_hub.modules.project_cutover import get_cutover_view, readable_issue
from kei_hub.modules.projects import Record
from kei_hub.modules.run_queue import RunNotFound, get_run
from kei_hub.modules.scenario_issues import ScenarioIssue

LegacyObject = Literal["plan", "report", "assessment_run", "run", "experiment", "issue"]
ASSESSMENT_PAGES = {
    "workspace": "plan",
    "prepare": "plan",
    "plan": "plan",
    "run": "plan",
    "record": "assessment_run",
    "results": "report",
    "reasons": "report",
}
EXPERIMENT_VIEWS = {"quality", "schema", "lineage"}
LINEAGE_NODES = {"source", "rule", "suite", "base", "candidate"}
EVIDENCE_ID = TypeAdapter(EvidenceId)


class ResolvedLegacyLink(Record):
    legacy_path: str
    target_path: str
    effective_path: str
    object_kind: LegacyObject
    object_id: str | None
    api_read_path: str
    cutover_mode: CutoverMode


@dataclass(frozen=True)
class LegacyLink:
    kind: LegacyObject
    identifier: str | None
    path: str
    case_id: str | None = None


def _from_path(project_id, path) -> LegacyLink:
    root = f"/portal/projects/{project_id}"
    try:
        url = urlsplit(path)
        if not path.startswith("/portal/") or url.scheme or url.netloc or url.fragment:
            raise EvaluationNotFound
        params = parse_qs(url.query, keep_blank_values=True, max_num_fields=12)
    except ValueError:
        raise EvaluationNotFound from None
    parts = [unquote(part) for part in url.path.rstrip("/").split("/")[2:]]
    if any(not part or part in {".", ".."} or "/" in part or "\\" in part for part in parts):
        raise EvaluationNotFound

    if parts[:2] == ["finance", "runs"] and len(parts) in {2, 3}:
        if params.get("runProject") != [project_id] or len(params.get("run", [])) > 1:
            raise EvaluationNotFound
        run = parts[2] if len(parts) == 3 else params.get("run", [None])[0]
        if len(parts) == 3 and "run" in params and params["run"] != [run]:
            raise EvaluationNotFound
        suffix = f"/{quote(run, safe='')}" if run is not None else ""
        return LegacyLink("run", run, f"/portal/finance/runs{suffix}?runProject={project_id}")

    if parts[:2] != ["projects", project_id] or len(parts) < 3:
        raise EvaluationNotFound
    section, *tail = parts[2:]
    if section == "assessments" and len(tail) <= 2:
        page = tail[0] if tail else "workspace"
        if page not in ASSESSMENT_PAGES:
            raise EvaluationNotFound
        identifier = tail[1] if len(tail) == 2 else None
        if page in {"plan", "record"} and identifier is None:
            raise EvaluationNotFound
        if identifier is not None and page in {"workspace", "prepare"}:
            page = "plan"
        suffix = f"/{quote(identifier, safe='')}" if identifier else ""
        return LegacyLink(ASSESSMENT_PAGES[page], identifier, f"{root}/assessments/{page}{suffix}")

    if section == "experiments" and len(tail) <= 3:
        if not tail:
            return LegacyLink("experiment", None, root + "/experiments")
        identifier = tail[0]
        view = tail[1] if len(tail) >= 2 else "quality"
        detail = tail[2] if len(tail) == 3 else ""
        if view not in EXPERIMENT_VIEWS:
            raise EvaluationNotFound
        if view == "lineage" and detail and detail not in LINEAGE_NODES:
            raise EvaluationNotFound
        # The old schema page has no detail segment.
        suffix = f"/{quote(detail, safe='')}" if detail and view != "schema" else ""
        repair = (
            "?repair=1" if view == "quality" and suffix and params.get("repair") == ["1"] else ""
        )
        path = f"{root}/experiments/{quote(identifier, safe='')}/{view}{suffix}{repair}"
        return LegacyLink(
            "experiment", identifier, path, detail if view == "quality" and detail else None
        )

    raise EvaluationNotFound


def _from_object(project_id, kind: LegacyObject, identifier: str) -> LegacyLink:
    root = f"/portal/projects/{project_id}"
    safe_id = quote(identifier, safe="")
    if kind == "run":
        try:
            UUID(identifier)
        except ValueError:
            kind = "assessment_run"
        else:
            return LegacyLink(
                kind, identifier, f"/portal/finance/runs/{safe_id}?runProject={project_id}"
            )
    pages = {
        "plan": f"/assessments/plan/{safe_id}",
        "assessment_run": f"/assessments/record/{safe_id}",
        "report": f"/assessments/results/{safe_id}",
        "experiment": f"/experiments/{safe_id}/quality",
        "issue": f"/experiments?issue={safe_id}",
    }
    return LegacyLink(kind, identifier, root + pages[kind])


def _read_target(conn, subject, project_id, link) -> tuple[str, str]:
    kind, identifier = link.kind, link.identifier
    prefix = f"/api/v1/projects/{project_id}"
    collections = {
        "plan": "assessments",
        "report": "run-records",
        "assessment_run": "run-records",
        "experiment": "experiments",
        "run": "runs",
        "issue": "issues",
    }
    resource = f"{prefix}/{collections[kind]}"
    if identifier is None:
        return link.path, resource

    try:
        if kind in {"report", "assessment_run"}:
            identifier = EVIDENCE_ID.validate_python(identifier)
        else:
            identifier = UUID(identifier)
    except (ValueError, ValidationError):
        raise EvaluationNotFound from None

    path = link.path
    resource = f"{resource}/{identifier}"
    if kind == "plan":
        get_assessment(conn, subject, project_id, identifier)
    elif kind in {"report", "assessment_run"}:
        get_assessment_run(conn, subject, project_id, identifier)
        if kind == "report":
            resource += "/reports/v1"
    elif kind == "experiment":
        experiment = get_experiment(conn, subject, project_id, identifier)
        if link.case_id and all(
            case.id != link.case_id for case in experiment.manifest.suite.cases
        ):
            raise EvaluationNotFound
    elif kind == "issue":
        issue = readable_issue(conn, subject, project_id, identifier)
        root = f"/portal/projects/{project_id}"
        if isinstance(issue, Issue):
            diagnosis = issue.diagnosis
            path = (
                f"{root}/experiments/{diagnosis.experiment_id}/quality/{diagnosis.case_id}?repair=1"
            )
        elif isinstance(issue, ScenarioIssue):
            run_id = next((row.run_id for row in issue.source.original.rounds if row.run_id), None)
            if run_id:
                path = f"{root}/assessments/reasons/{quote(run_id, safe='')}"
    elif kind == "run":
        try:
            get_run(conn, subject, project_id, identifier)
        except RunNotFound:
            raise EvaluationNotFound from None
        resource += "/record"
    return path, resource


def resolve_legacy_link(
    conn, subject, project_id, *, path, object_kind, object_id
) -> ResolvedLegacyLink:
    if path is not None and object_kind is None and object_id is None:
        link = _from_path(project_id, path)
    elif path is None and object_kind is not None and object_id is not None:
        link = _from_object(project_id, object_kind, object_id)
    else:
        raise EvaluationNotFound
    legacy, api_path = _read_target(conn, subject, project_id, link)
    target = f"/portal/projects/{project_id}/scenarios"
    query = {"legacy_kind": link.kind}
    if link.identifier is not None:
        query["legacy_id"] = link.identifier
    target += "?" + urlencode(query)
    config = get_cutover(conn, project_id)
    view = get_cutover_view(conn, subject, project_id, config=config)
    return ResolvedLegacyLink(
        legacy_path=legacy,
        target_path=target,
        effective_path=legacy if view.effective_view == "legacy" else target,
        object_kind=link.kind,
        object_id=link.identifier,
        api_read_path=api_path,
        cutover_mode=config.mode,
    )
