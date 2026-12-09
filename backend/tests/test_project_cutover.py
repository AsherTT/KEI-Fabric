"""Exercise writer ordering and immutable readback against PostgreSQL."""

from concurrent.futures import ThreadPoolExecutor
from contextlib import ExitStack
from urllib.parse import urlencode
from uuid import uuid4

import pytest
import test_scenario_library
from fastapi.testclient import TestClient
from test_auth import account
from test_calibration import ballot, holdout_body, sample_body
from test_configuration_trials import connection_body
from test_experiment_comparison import answer, request_for
from test_experiments import PROJECT, SUBJECT
from test_run_queue import enrollment, submit_body
from test_scenario_comparisons import LOOKUP, create_plan, saved_report, seed_comparison_scenario
from test_scenario_issues import input_pair, setup_records
from test_scenario_scoring import LOCATION, imported_record

from kei_hub.modules.experiments import snapshot_digest
from kei_hub.modules.projects import enroll, memberships

api = test_scenario_library.api
database = test_scenario_library.database
PEER = "cutover-peer"


def change(version, mode, writer, *, enforced=True):
    return {
        "id": str(uuid4()),
        "expected_version": version,
        "reason": "试点关账核验",
        "mode": mode,
        "authoritative_writer": writer,
        "enforce_single_writer": enforced,
    }


def report_pair(legacy_run_id, scenario):
    return {
        "id": str(uuid4()),
        "legacy": {"kind": "assessment_report", "run_id": legacy_run_id},
        "scenario_report_id": scenario["snapshot"]["id"],
    }


def resolve_path(prefix, **query):
    return prefix + "/cutover/resolve-link?" + urlencode(query)


def seed_cutover(call, project, actors):
    base, scenario, _, _, draft = seed_comparison_scenario(call, project, with_lookup=True)
    plan = create_plan(call, base, "cutover-batch-plan", "v1", LOOKUP)
    profit, _ = saved_report(
        call, scenario + "/versions/1", "cutover-matched", "v1", "资料不足", "profit"
    )
    income, _ = saved_report(
        call, scenario + "/versions/1", "cutover-scope", "v1", "120 万元", source=LOOKUP
    )
    wrong, wrong_ref = saved_report(
        call, scenario + "/versions/1", "cutover-mismatch", "v1", "80 万元", source=LOOKUP
    )
    opened = call(
        "owner",
        "seed-open-governance",
        "POST",
        base + "/issues",
        201,
        {
            "source": {**wrong_ref, "criterion_id": "amount"},
            "assignee": actors["owner"],
        },
    )
    experiment = request_for(str(uuid4()), "compare-one")
    call("owner", "seed-old-experiment", "POST", base + "/experiments", 201, experiment)
    exp_path = f"{base}/experiments/{experiment['id']}"
    call(
        "owner",
        "seed-old-output",
        "PUT",
        exp_path + "/outputs/v2/profit/1",
        data=answer("资料不足"),
    )
    call(
        "owner",
        "seed-connection",
        "PUT",
        base + "/model-connections/cutover/versions/v1",
        data=connection_body(),
    )
    return {
        "base": base,
        "plan": plan,
        "draft": draft,
        "profit": profit,
        "income": income,
        "wrong": wrong,
        "issue_path": f"{base}/issues/{opened['id']}",
        "experiment": experiment,
    }


def compare_cutover(call, seed):
    base = seed["base"]
    endpoint = base + "/cutover/dual-read-comparisons"
    snapshots = {}
    for label, request in (
        ("matched", report_pair("cutover-matched", seed["profit"])),
        ("explained_delta", report_pair("cutover-scope", seed["income"])),
        ("mismatch", report_pair("cutover-scope", seed["wrong"])),
    ):
        saved = call("owner", f"parity-{label}", "POST", endpoint, 201, request)
        snap = saved["snapshot"]
        assert snap["parity_status"] == label
        assert saved["sha256"] == snapshot_digest(snap)
        assert snap["scenario"]["sha256"] in [
            seed[name]["sha256"] for name in ("profit", "income", "wrong")
        ]
        original = call("readonly", f"legacy-for-{label}", "GET", snap["legacy"]["api_read_path"])
        assert snap["legacy"]["sha256"] == snapshot_digest(original)
        path = f"{endpoint}/{request['id']}"
        assert saved == call("readonly", f"read-{label}", "GET", path)
        snapshots[label] = path
        if label == "matched":
            assert not snap["check_differences"] and not snap["measure_differences"]
            assert saved == call("owner", "replay-frozen-parity", "POST", endpoint, 201, request)
            changed = {**request, "scenario_report_id": seed["wrong"]["snapshot"]["id"]}
            assert (
                call("owner", "change-parity-key", "POST", endpoint, 409, changed)["code"]
                == "IDEMPOTENCY_CONFLICT"
            )
            call("readonly", "readonly-cannot-record-parity", "POST", endpoint, 403, request)
        if label == "mismatch":
            assert "shared_check_result_changed" in snap["reasons"]
            assert "issue_state_changed" in snap["reasons"]
            assert len(snap["scenario"]["issues"]) == 1
    experiment = {
        "id": str(uuid4()),
        "legacy": {
            "kind": "experiment",
            "experiment_id": seed["experiment"]["id"],
            "case_id": "profit",
        },
        "scenario_report_id": seed["profit"]["snapshot"]["id"],
    }
    assert (
        call("owner", "compare-experiment-original", "POST", endpoint, 201, experiment)["snapshot"][
            "parity_status"
        ]
        == "matched"
    )
    call("outsider", "parity-forbidden-outside-project", "GET", snapshots["matched"], 404)
    return snapshots


def exercise_cutover(call, project, peer, seed):
    base = seed["base"]
    path = base + "/cutover"
    other = f"/api/v1/projects/{peer}/cutover"
    default = {
        "version": 0,
        "mode": "legacy_only",
        "authoritative_writer": "legacy",
        "enforce_single_writer": False,
    }
    assert call("owner", "default-cutover", "GET", path) == {**default, "project_id": project}
    assert call("outsider", "other-project-cutover", "GET", other) == {
        **default,
        "project_id": peer,
    }
    call("owner", "outside-other-project-cutover", "GET", other, 404)

    request = change(0, "dual_read", "legacy")
    run = call("owner", "queue-pre-cutover", "POST", base + "/runs", 202, submit_body("切换前排队"))
    run_url = f"{base}/runs/{run['id']}"
    call("readonly", "readonly-cannot-cutover", "PUT", path, 403, request)
    call("outsider", "outsider-cannot-cutover", "PUT", path, 404, request)
    blocked = call("owner", "switch-blocked-by-run", "PUT", path, 409, request)
    assert blocked["code"] == "IN_FLIGHT_WORK_ACTIVE"
    assert blocked["closeout"]["counts"]["legacy_runs"] == 1
    assert blocked["closeout"]["counts"]["open_issues"] == 1
    call("owner", "drain-old-run", "POST", run_url + "/cancel")
    transition = call("owner", "activate-dual-read", "PUT", path, data=request)
    assert transition["snapshot"]["closeout_counts"]["open_issues"] == 1
    assert transition["sha256"] == snapshot_digest(transition["snapshot"])
    assert call("owner", "replay-dual-read-transition", "PUT", path, data=request) == transition
    wrong = call(
        "owner", "changed-transition-key", "PUT", path, 409, {**request, "reason": "改动审计"}
    )
    assert wrong["code"] == "IDEMPOTENCY_CONFLICT"
    stale = call("owner", "stale-version", "PUT", path, 409, {**request, "id": str(uuid4())})
    assert stale["code"] == "CUTOVER_VERSION_CONFLICT"
    assert (
        call("owner", "scenario-writer-blocked", "POST", base + "/scenarios", 409, seed["draft"])[
            "code"
        ]
        == "CUTOVER_WRITER_LOCKED"
    )
    assert (
        call(
            "readonly", "scenario-still-readable", "GET", seed["profit"]["snapshot"]["report_path"]
        )
        == seed["profit"]
    )

    primary = call(
        "owner",
        "activate-scenario-primary",
        "PUT",
        path,
        data=change(1, "scenario_primary", "scenario"),
    )
    assert primary["snapshot"]["after"]["version"] == 2
    locked = call(
        "owner", "legacy-writer-blocked", "POST", base + "/runs", 409, submit_body("改走场景")
    )
    assert (
        locked["code"] == "CUTOVER_WRITER_LOCKED" and locked["authoritative_writer"] == "scenario"
    )
    assert (
        call(
            "owner",
            "legacy-experiment-blocked",
            "POST",
            base + "/experiments",
            409,
            seed["experiment"],
        )["code"]
        == "CUTOVER_WRITER_LOCKED"
    )
    assert (
        call(
            "owner",
            "legacy-issue-creation-blocked",
            "POST",
            base + "/issues",
            409,
            {"diagnosis_id": str(uuid4()), "assignee": "valid-member"},
        )["code"]
        == "CUTOVER_WRITER_LOCKED"
    )
    assert call("readonly", "legacy-run-still-readable", "GET", run_url)["id"] == run["id"]

    legacy = f"/portal/projects/{project}/assessments/results/cutover-matched"
    address = resolve_path(base, path=legacy)
    link = call("readonly", "resolve-to-scenario", "GET", address)
    assert link["legacy_path"] == legacy and link["effective_path"] == link["target_path"]
    assert call(
        "readonly",
        "set-personal-legacy-view",
        "PUT",
        path + "/view-preference",
        data={"preferred_view": "legacy"},
    ) == {
        "preferred_view": "legacy",
        "effective_view": "legacy",
    }
    assert (
        call("readonly", "resolve-to-personal-legacy", "GET", address)["effective_path"] == legacy
    )
    assert (
        call("owner", "owner-view-is-independent", "GET", address)["effective_path"]
        == link["target_path"]
    )
    assert call(
        "readonly",
        "resolve-plan",
        "GET",
        resolve_path(base, object_kind="plan", object_id=seed["plan"]),
    )["api_read_path"].endswith(seed["plan"])
    for view in ("quality/profit", "schema", "lineage/base"):
        legacy = f"/portal/projects/{project}/experiments/{seed['experiment']['id']}/{view}"
        found = call(
            "readonly", f"resolve-{view.replace('/', '-')}", "GET", resolve_path(base, path=legacy)
        )
        assert found["legacy_path"] == legacy
        call("readonly", f"read-{view.replace('/', '-')}-api", "GET", found["api_read_path"])
    legacy = f"/portal/finance/runs/{run['id']}?runProject={project}"
    assert (
        call("readonly", "resolve-old-run", "GET", resolve_path(base, path=legacy))["api_read_path"]
        == run_url + "/record"
    )
    issue = seed["issue_path"].split("/")[-1]
    assert (
        call(
            "readonly",
            "resolve-issue",
            "GET",
            resolve_path(base, object_kind="issue", object_id=issue),
        )["api_read_path"]
        == seed["issue_path"]
    )
    call("outsider", "resolve-foreign-report", "GET", address, 404)
    call(
        "owner",
        "resolve-cross-project-url",
        "GET",
        resolve_path(base, path=f"/portal/projects/{peer}/assessments/workspace"),
        404,
    )
    call(
        "readonly",
        "resolve-nonexistent-report",
        "GET",
        resolve_path(base, object_kind="report", object_id="not-found"),
        404,
    )

    endpoint = f"{base}/assessments/{seed['plan']}/trial-batches"
    batch = call(
        "owner",
        "queue-scenario-in-primary",
        "POST",
        endpoint,
        202,
        {
            "id": str(uuid4()),
            "case_id": "income",
            "mode": "independent",
            "planned": 1,
            "max_retries": 0,
            "execution": {
                "connection": {"name": "cutover", "version": "v1"},
                "lookup": {"source": LOOKUP, "business_date": "2026-12-04"},
                "apply_marker": True,
            },
        },
    )
    rollback = {"id": str(uuid4()), "expected_version": 2, "reason": "回到原流程"}
    active = call(
        "owner", "rollback-blocked-by-scenario-batch", "POST", path + "/rollback", 409, rollback
    )
    assert active["closeout"]["counts"]["scenario_batches"] == 1
    assert active["closeout"]["in_flight"][0]["status"] == "exec_queued"
    call("owner", "cancel-scenario-batch", "POST", batch["batch_path"] + "/cancel")
    value = call("owner", "operator-rollback", "POST", path + "/rollback", data=rollback)
    assert value["snapshot"]["action"] == "rollback"
    assert value["snapshot"]["after"] == {
        **default,
        "project_id": project,
        "version": 3,
        "enforce_single_writer": True,
    }
    assert call("readonly", "immutable-transition-list", "GET", path + "/transitions") == [
        transition,
        primary,
        value,
    ]
    assert call("owner", "effective-after-rollback", "GET", address)["effective_path"].endswith(
        "cutover-matched"
    )
    assert (
        call(
            "outsider",
            "other-project-write-remains-open",
            "POST",
            f"/api/v1/projects/{peer}/runs",
            202,
            submit_body("另一项目"),
        )["status"]
        == "queued"
    )
    return {"run": run_url, "batch": batch["batch_path"], "links": address}


def seed_blind_study(call, project, actors, report):
    base = f"/api/v1/projects/{project}"
    study = f"{base}/calibrations/{uuid4()}"
    score = report["snapshot"]["score"]
    call(
        "owner",
        "assign-blind-review",
        "PUT",
        study,
        data={
            "scenario_id": score["scenario_id"],
            "baseline_version": score["scenario_version"],
            "holdout_curator": actors["curator"],
            "reviewers": [actors["r1"], actors["r2"]],
        },
    )
    sample = uuid4()
    call(
        "owner",
        "register-blind-review-sample",
        "PUT",
        f"{study}/samples/{sample}",
        data=sample_body("cutover-blind-review", report, criterion="amount"),
    )
    return study, f"{study}/review-samples/{sample}/vote"


def exercise_blind_vote_cutover(call, project, actors, *, concurrent_replay=None):
    base, scenario, draft, _, _ = seed_comparison_scenario(call, project)
    report, _ = saved_report(call, scenario + "/versions/1", "cutover-blind", "v1", "120 万元")
    study, vote = seed_blind_study(call, project, actors, report)
    pending = study + "/review-samples"
    cutover = base + "/cutover"
    submission = ballot("passed")
    before = call("r1", "blind-open-before-cutover", "GET", pending)
    assert len(before) == 1 and before[0]["voting_open"] and before[0]["my_vote"] is None
    original = call("r2", "blind-vote-before-enforcement", "PUT", vote, data=submission)

    call(
        "owner",
        "enforce-legacy-for-blind-review",
        "PUT",
        cutover,
        data=change(0, "dual_read", "legacy"),
    )
    blocked = call("r1", "legacy-blocks-assigned-vote", "PUT", vote, 409, submission)
    assert (blocked["code"], blocked["mode"], blocked["authoritative_writer"]) == (
        "CUTOVER_WRITER_LOCKED",
        "dual_read",
        "legacy",
    )
    assert call("r1", "legacy-keeps-assigned-blind-read", "GET", pending) == before
    assert (
        call("r2", "legacy-keeps-original-vote-readable", "GET", pending)[0]["my_vote"] == original
    )
    for role in ("owner", "member", "readonly", "outsider", "guest"):
        call(role, f"legacy-denies-unassigned-vote-{role}", "PUT", vote, 404, submission)
        call(role, f"legacy-denies-unassigned-read-{role}", "GET", pending, 404)
    call("anonymous", "legacy-requires-authentication", "PUT", vote, 401, submission)
    call("r1", "legacy-denies-missing-sample", "PUT", f"{pending}/{uuid4()}/vote", 404, submission)

    call(
        "owner",
        "make-scenario-writer-for-blind-review",
        "PUT",
        cutover,
        data=change(1, "scenario_primary", "scenario"),
    )
    assert call("r1", "scenario-keeps-assigned-blind-read", "GET", pending) == before
    requests = [
        ("r1", f"scenario-assigned-vote-{index}", "PUT", vote, 200, submission)
        for index in range(2)
    ]
    if concurrent_replay is None:
        with ThreadPoolExecutor(max_workers=2) as pool:
            replies = [pool.submit(call, *request) for request in requests]
            saved, replay = [reply.result(timeout=20) for reply in replies]
    else:
        saved, replay = concurrent_replay(requests)
    assert (
        saved == replay == call("r1", "scenario-reads-assigned-vote", "GET", pending)[0]["my_vote"]
    )
    assert (
        call("r1", "scenario-changed-vote-conflicts", "PUT", vote, 409, ballot("failed"))["code"]
        == "IDEMPOTENCY_CONFLICT"
    )
    call("guest", "scenario-denies-unassigned-vote", "PUT", vote, 404, submission)
    call("guest", "scenario-denies-unassigned-read", "GET", pending, 404)
    return {"cutover": cutover, "study": study, "vote": vote, "scenario": draft["id"]}


def exercise_closeout_issue_visibility(call, project, actors):
    base, _, _, record, _, _ = setup_records(call, project)
    wrong = record("cutover-public-wrong", "v1", "income", "80 万元", auto=True)
    control = record("cutover-public-control", "v1", "profit", "资料不足", auto=True)
    safe = record("cutover-public-safe", "v2", "profit", "资料不足", auto=True)
    original = call(
        "owner", "public-issue-source-report", "GET", f"{base}/reports/v2/{wrong['report_id']}"
    )
    study, vote = seed_blind_study(call, project, actors, original)
    for role in ("r1", "r2"):
        call(role, f"public-issue-calibration-vote-{role}", "PUT", vote, data=ballot("failed"))

    private_run = imported_record("cutover-private-repaired-income", "120 万元", LOCATION)
    private_run["collector"] = "repair-capture"
    private_run["steps"][0].update(model_name="local-fixture", parameters={"temperature": 0})
    intake = holdout_body("cutover-protected-repair", private_run, version="v2")
    intake["target"] = {"kind": "result", "criterion_id": "amount"}
    registered = call(
        "curator", "register-protected-repair", "PUT", f"{study}/samples/{uuid4()}", data=intake
    )
    private = {"kind": "report", "report_id": registered["registration"]["report_id"]}
    private_plan = registered["binding"]["assessment_id"]
    opened = call(
        "owner",
        "open-public-issue",
        "POST",
        f"{base}/issues",
        201,
        {
            "source": {**wrong, "criterion_id": "amount"},
            "assignee": actors["curator"],
        },
    )
    issue = f"{base}/issues/{opened['id']}"
    retest = input_pair(private, safe, control)
    saved = call(
        "curator", "retest-issue-with-protected-source", "POST", issue + "/retests", 201, retest
    )
    assert saved["snapshot"]["results"]["assessment"] == "eligible"
    retest_path = f"{issue}/retests/{retest['id']}"
    adopted = call(
        "curator",
        "adopt-protected-retest",
        "PUT",
        retest_path + "/decision",
        data={"choice": "adoptable", "reason": "原错与正常对照通过"},
    )
    assert adopted["decision"]["record"]["choice"] == "adoptable"
    batch = call(
        "curator",
        "queue-protected-legacy-batch",
        "POST",
        f"{base}/assessments/{private_plan}/trial-batches",
        202,
        {"id": str(uuid4()), "case_id": "income", "mode": "independent", "planned": 1},
    )
    assert batch["status"] == "queued"

    def check_view(phase, role, *, can_read_retest):
        state = "verified" if can_read_retest else "open"
        assert call(role, f"{phase}-issue-{role}", "GET", issue)["state"] == state
        closeout = call(role, f"{phase}-closeout-{role}", "GET", base + "/cutover/closeout")
        open_issues = [item for item in closeout["governance"] if item["kind"] == "open_issues"]
        expected = (
            []
            if can_read_retest
            else [
                {
                    "kind": "open_issues",
                    "id": opened["id"],
                    "status": "open",
                    "api_read_path": issue,
                },
            ]
        )
        assert open_issues == expected, (phase, role, state, closeout)
        assert closeout["counts"]["open_issues"] == len(expected)
        assert closeout["counts"]["legacy_trial_batches"] == closeout["blocking_count"] == 1
        assert closeout["protected_blocking_count"] == (0 if can_read_retest else 1)
        assert bool(closeout["in_flight"]) == can_read_retest
        result = call(
            role, f"{phase}-retest-{role}", "GET", retest_path, 200 if can_read_retest else 404
        )
        if can_read_retest:
            assert result == adopted and closeout["in_flight"][0]["id"] == batch["id"]

    for role in ("owner", "member", "readonly", "curator"):
        check_view("before-freeze", role, can_read_retest=role == "curator")
    call("outsider", "denied-project-closeout", "GET", base + "/cutover/closeout", 404)
    call(
        "owner",
        "freeze-study-with-protected-repair",
        "PUT",
        study + "/freeze",
        data={"candidate_version": 2, "basis": "冻结后重查采用决定可见性"},
    )
    for role in ("owner", "member", "readonly", "curator"):
        check_view("after-freeze", role, can_read_retest=role in ("owner", "curator"))
    return {"issue": issue, "retest": retest_path, "protected_batch": batch["id"]}


@pytest.fixture
def actors_and_call(api, database):
    for version in ("v2", "v3"):
        enroll(database, enrollment(PROJECT, SUBJECT, version))
    with ExitStack() as stack:
        clients, actors = {"owner": api}, {"owner": SUBJECT}
        clients["anonymous"] = stack.enter_context(TestClient(api.app))
        roles = {
            "curator": PROJECT,
            "member": PROJECT,
            "readonly": PROJECT,
            "outsider": PEER,
            "r1": None,
            "r2": None,
            "guest": None,
        }
        for role, project in roles.items():
            client = stack.enter_context(TestClient(api.app))
            registered = client.post("/api/v1/auth/register", json=account())
            assert registered.status_code == 201
            actors[role] = registered.json()["subject"]
            if project is not None:
                enroll(database, enrollment(project, actors[role]))
            clients[role] = client
        with database.begin() as conn:
            for role, member_role in (("owner", "admin"), ("readonly", "readonly")):
                conn.execute(
                    memberships.update()
                    .filter_by(project_id=PROJECT, subject=actors[role])
                    .values(role=member_role)
                )

        def call(role, label, method, path, want=200, data=None):
            response = clients[role].request(method, path, json=data)
            assert response.status_code == want, (label, response.text)
            assert response.headers["cache-control"] == "no-store"
            return response.json()

        yield actors, call


def test_project_cutover_drains_work_preserves_reads_and_reroutes_per_member(actors_and_call):
    actors, call = actors_and_call
    seed = seed_cutover(call, PROJECT, actors)
    exercise_cutover(call, PROJECT, PEER, seed)
    compare_cutover(call, seed)


def test_blind_vote_obeys_the_project_writer_without_changing_blind_role(actors_and_call):
    actors, call = actors_and_call
    exercise_blind_vote_cutover(call, PROJECT, actors)


def test_closeout_issue_state_uses_only_retests_visible_to_the_caller(actors_and_call):
    actors, call = actors_and_call
    exercise_closeout_issue_visibility(call, PROJECT, actors)
