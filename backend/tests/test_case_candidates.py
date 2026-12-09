"""Feedback intake, permissions and approvals through the project HTTP routes."""

from concurrent.futures import ThreadPoolExecutor
from contextlib import ExitStack, nullcontext
from hashlib import sha256
from threading import Barrier
from time import monotonic, sleep
from uuid import uuid4

import pytest
import test_scenario_library
from fastapi.testclient import TestClient
from test_auth import account
from test_calibration import ballot, holdout_body
from test_experiments import PROJECT, SUBJECT
from test_run_queue import enrollment
from test_scenario_comparisons import local_call, variant
from test_scenario_issues import setup_records
from test_scenario_scoring import LOCATION, imported_record

from kei_hub.modules.experiments import snapshot_digest
from kei_hub.modules.projects import enroll, memberships

api = test_scenario_library.api
database = test_scenario_library.database
SCOPES = ["triage", "suite", "calibration", "issue"]


def feedback(subject, source, *, scope=SCOPES, **changes):
    return {"source": source, "authorization": {"subject": subject, "scope": scope}, **changes}


def manual(reference, summary="人工核对反馈", **fields):
    return {"kind": "compliance", "reference_id": reference, "summary": summary, **fields}


def submit_race(call, actions):
    with ThreadPoolExecutor(max_workers=2) as pool:
        tasks = [pool.submit(call, *action) for action in actions]
        return [task.result(timeout=30) for task in tasks]


def exercise_feedback(call, project, actors, *, race=None):
    base, scenario, draft, record, _, _ = setup_records(call, project)
    queue = base + "/case-candidates"
    owner = actors["owner"]
    race = race or (lambda actions: submit_race(call, actions))
    wrong = record("feedback-known-wrong", "v1", "income", "80 万元")
    good = record("feedback-known-good", "v2", "income", "120 万元")
    wrong_id, good_id = wrong["report_id"], good["report_id"]
    report = {**wrong, "criterion_id": "amount"}
    diagnosis = {
        "kind": "diagnostic", "run_id": "feedback-known-wrong", "finding_id": "check-answer",
        "scenario_id": draft["id"], "scenario_version": 2,
    }
    compare_id = str(uuid4())
    comparison = call("owner", "create-feedback-comparison", "PUT", f"{base}/scenario-comparisons/{compare_id}", data={
        "scenario_id": draft["id"], "allowed_changes": ["build"],
        "baseline": variant("base", {"income": good}, version=2),
        "candidates": [variant("regressed", {"income": wrong}, version=2), variant("same", {"income": good}, version=2)],
    })
    assert comparison["deltas"][0]["counts"]["regressions"] > 0
    compared = {
        "kind": "comparison", "comparison_id": compare_id, "variant_id": "regressed",
        "case_id": "income", "round": 1, "check_id": "result:amount",
    }

    assert call("owner", "empty-feedback", "GET", queue) == []
    assert call("member", "member-can-list-empty", "GET", queue) == []
    call("outsider", "other-project-denied", "GET", queue, 404)
    call("outsider", "other-project-submit-denied", "POST", queue, 404, feedback(actors["outsider"], report))
    call("readonly", "readonly-intake-denied", "POST", queue, 403, feedback(actors["readonly"], report))
    call("member", "authorization-subject-verified", "POST", queue, 403, feedback(owner, report))
    report_input = feedback(owner, report)
    first, second = race([
        ("owner", "first-source-report", "POST", queue, 201, report_input),
        ("owner", "second-source-diagnostic", "POST", queue, 201, feedback(owner, diagnosis)),
    ])
    assert (first["id"], first["event_key"]) == (second["id"], second["event_key"])
    path = f"{queue}/{first['id']}"
    merged = call("owner", "append-comparison-source", "POST", queue, 201, feedback(owner, compared))
    supplement = manual("  COMPLIANCE-1  ", run_id=merged["run_id"])
    current = call("member", "append-compliance-source", "POST", queue, 201, feedback(actors["member"], supplement))
    assert current["id"] == first["id"] and current["assignee"] == owner
    assert current["revision"] == 4 and current["state"] == "pending"
    assert {item["reference"]["kind"] for item in current["sources"]} == {"report", "diagnostic", "comparison", "compliance"}
    assert all(item["evidence"]["evidence_sha256"] for item in current["sources"])
    assert call("readonly", "readonly-sees-merged", "GET", queue) == [current]
    assert call("owner", "native-source-replay", "POST", queue, 201, report_input) == current
    assert call("member", "normalized-manual-replay", "POST", queue, 201, feedback(
        actors["member"], {**supplement, "reference_id": "compliance-1"}, scope=list(reversed(SCOPES)),
    )) == current
    conflict = call("member", "changed-manual-source", "POST", queue, 409, feedback(
        actors["member"], {**supplement, "run_id": "feedback-known-good"},
    ))
    assert conflict["code"] == "IDEMPOTENCY_CONFLICT"
    call("owner", "changed-native-source-scope", "POST", queue, 409, feedback(owner, report, scope=["triage"]))

    issue_target = {"kind": "issue", "source": report, "assignee": owner}
    early = {"expected_revision": 4, "target": issue_target, "reason": "人工确认问题来源"}
    call("owner", "approval-requires-triage", "POST", path + "/approvals", 409, early)
    triage = {"reason": "核对原运行证据", "targets": ["suite", "calibration", "issue"]}
    call("member", "triage-requires-assignee", "PUT", path + "/triage", 403, {
        **triage, "expected_revision": 4, "attribution": "assistant_error",
    })
    attributions = ["capture_error", "environment_change", "case_error", "assistant_error"]
    for attribution in attributions:
        current = call("owner", f"triage-{attribution}", "PUT", path + "/triage", data={
            **triage, "attribution": attribution, "expected_revision": current["revision"],
        })
    assert [item["attribution"] for item in current["triage_history"]] == attributions
    stale = call("owner", "triage-stale-version", "PUT", path + "/triage", 409, {
        **triage, "attribution": "assistant_error", "expected_revision": 4,
    })
    assert stale["code"] == "FEEDBACK_REVISION_CONFLICT"

    suites = base + "/suites/finance/versions"
    old_suite = call("owner", "old-suite-before-approval", "GET", suites + "/repair-suite")
    old_scenario = call("owner", "frozen-scenario-before-approval", "GET", scenario + "/versions/2")
    text = "用于人工反馈回归的新合成摘录"
    excerpt = {
        "source_id": "feedback-excerpt", "version_id": "v1", "page": 1, "title": "反馈依据",
        "text": text, "sha256": sha256(text.encode()).hexdigest(),
    }
    location = {key: excerpt[key] for key in ("source_id", "version_id", "page")}
    exemplar = next(case for case in old_suite["cases"] if case["id"] == "income")
    case = {**exemplar, "id": "feedback-income", "input_text": "用新资料核对本期收入", "source": location}
    suite_target = {
        "kind": "suite", "suite_id": "finance", "base_version_id": "repair-suite", "suite_version_id": "feedback-next",
        "case": case, "source_excerpts": [excerpt],
        "scenario_draft": {"scenario_id": draft["id"], "expected_revision": 2},
    }
    suite_approval = {"expected_revision": current["revision"], "target": suite_target, "reason": "人工批准形成题本"}
    next_suite_path = suites + "/feedback-next"
    call("owner", "suite-held-until-approval", "GET", next_suite_path, 404)
    stale_draft = call("owner", "stale-draft-rolls-back-promotion", "POST", path + "/approvals", 409, {
        **suite_approval, "target": {**suite_target, "scenario_draft": {"scenario_id": draft["id"], "expected_revision": 1}},
    })
    assert stale_draft["code"] == "SCENARIO_REVISION_CONFLICT"
    call("owner", "suite-absent-after-rollback", "GET", next_suite_path, 404)
    first, replay = race([
        ("owner", "approve-suite-first", "POST", path + "/approvals", 200, suite_approval),
        ("owner", "approve-suite-replay", "POST", path + "/approvals", 200, suite_approval),
    ])
    assert first == replay and first["state"] == "promoted" and len(first["approvals"]) == 1
    suite_link = first["approvals"][0]["result"]
    assert suite_link["suite_path"] == next_suite_path and suite_link["draft_revision"] == 3
    suite = call("readonly", "published-next-suite", "GET", suite_link["suite_path"])
    assert suite["cases"] == [*old_suite["cases"], case]
    assert suite["sources"] == [*old_suite["sources"], excerpt]
    assert suite_link["suite_sha256"] == snapshot_digest(suite)
    assert call("owner", "original-suite-unchanged", "GET", suites + "/repair-suite") == old_suite
    assert call("owner", "old-scenario-version-unchanged", "GET", scenario + "/versions/2") == old_scenario
    assert call("owner", "draft-points-to-new-suite", "GET", scenario)["suite_version_id"] == "feedback-next"
    assert call("readonly", "reverse-suite-lineage", "GET", suite_link["provenance_path"]) == [first]
    assert call("owner", "old-suite-has-no-lineage", "GET", suites + "/repair-suite/case-candidates") == []
    call("owner", "repeat-suite-changed-reason", "POST", path + "/approvals", 409, {**suite_approval, "reason": "改写已批准理由"})
    call("owner", "triage-locked-after-first-approval", "PUT", path + "/triage", 409, {
        **triage, "expected_revision": first["revision"], "attribution": "case_error",
    })

    study_id, sample_id = str(uuid4()), str(uuid4())
    study = f"{base}/calibrations/{study_id}"
    setup = {"scenario_id": draft["id"], "baseline_version": 2, "holdout_curator": actors["curator"],
             "reviewers": [actors["r1"], actors["r2"]]}
    call("owner", "create-feedback-study", "PUT", study, data=setup)
    registration = {
        "purpose": "calibration", "report_id": wrong_id, "target": {"kind": "result", "criterion_id": "amount"},
        "source": {"group": "feedback-review", "reference": "local:feedback", "version": "v1",
                   "item": "known-wrong", "origin": "synthetic"},
    }
    cal = {"kind": "calibration", "calibration_id": study_id, "sample_id": sample_id, "registration": registration}
    approval = {"expected_revision": first["revision"], "reason": "人工批准进入盲评校准", "target": cal}
    call("owner", "unrelated-report-rejected-for-calibration", "POST", path + "/approvals", 409, {
        **approval, "target": {**cal, "registration": {**registration, "report_id": good_id}},
    })
    call("owner", "held-out-purpose-rejected", "POST", path + "/approvals", 409, {
        **approval, "target": {**cal, "registration": {**registration, "purpose": "holdout"}},
    })
    current = call("owner", "approve-calibration", "POST", path + "/approvals", data=approval)
    cal_link = current["approvals"][-1]["result"]
    sample = call("owner", "open-promoted-sample", "GET", cal_link["sample_path"])
    assert sample["registration"] == registration and snapshot_digest(sample) == cal_link["sample_sha256"]
    same_trace = {**registration, "source": {**registration["source"], "group": "other-group"}}
    call("owner", "calibration-same-trace-rejected", "PUT", f"{study}/samples/{uuid4()}", 409, same_trace)
    call("readonly", "readonly-calibration-link-denied", "GET", cal_link["sample_path"], 404)

    existing = call("owner", "existing-issue-for-linkage", "POST", base + "/issues", 201, {"assignee": owner, "source": report})
    current = call("owner", "approve-issue-link", "POST", path + "/approvals", data={
        **early, "expected_revision": current["revision"],
    })
    issue_link = current["approvals"][-1]["result"]
    assert issue_link["issue_id"] == existing["id"]
    assert call("readonly", "open-promoted-issue", "GET", issue_link["issue_path"]) == existing
    assert call("owner", "lineage-has-all-approvals", "GET", suite_link["provenance_path"]) == [current]

    limited = call("owner", "triage-only-feedback", "POST", queue, 201, feedback(
        owner, manual("case-correction"), scope=["triage"],
    ))
    limited_path = f"{queue}/{limited['id']}"
    limited = call("owner", "hold-for-material", "POST", limited_path + "/dispositions", data={
        "expected_revision": limited["revision"], "choice": "held", "reason": "待核对资料授权",
    })
    assert limited["state"] == "held"
    limited = call("owner", "classify-held-case", "PUT", limited_path + "/triage", data={
        "expected_revision": limited["revision"], "reason": "复核分诊", "attribution": "case_error", "targets": ["suite"],
    })
    call("owner", "approval-needs-use-authorization", "POST", limited_path + "/approvals", 409, {
        **suite_approval, "expected_revision": limited["revision"],
    })
    rejected = call("owner", "reject-with-reason", "POST", limited_path + "/dispositions", data={
        "expected_revision": limited["revision"], "choice": "rejected", "reason": "来源只可用于分诊",
    })
    assert rejected["state"] == "rejected" and len(rejected["dispositions"]) == 2
    call("owner", "rejected-triage-is-final", "PUT", limited_path + "/triage", 409, {
        **triage, "expected_revision": rejected["revision"], "attribution": "assistant_error",
    })
    call("owner", "rejected-approval-is-final", "POST", limited_path + "/approvals", 409, {
        **suite_approval, "expected_revision": rejected["revision"],
    })

    private_run = imported_record("feedback-held-out", "70 万元", LOCATION)
    intake = holdout_body("feedback-holdout", private_run)
    intake["target"] = {"kind": "result", "criterion_id": "amount"}
    held = call("curator", "register-protected-feedback-evidence", "PUT", f"{study}/samples/{uuid4()}", data=intake)
    private_report = {"kind": "report", "report_id": held["registration"]["report_id"], "criterion_id": "amount"}
    private_input = feedback(actors["curator"], private_report)
    private = call("curator", "intake-protected-feedback", "POST", queue, 201, private_input)
    private_path = f"{queue}/{private['id']}"
    for role in ("owner", "member", "readonly"):
        call(role, f"{role}-cannot-read-protected-feedback", "GET", private_path, 404)
        assert private["id"] not in {item["id"] for item in call(role, f"{role}-filters-protected-feedback", "GET", queue)}
    assert call("owner", "duplicate-protected-feedback", "POST", queue, 409, feedback(owner, private_report)) == conflict
    call("owner", "unreadable-new-linked-feedback", "POST", queue, 404, feedback(owner, manual("cannot-link", run_id=private["run_id"])))
    private = call("curator", "curator-triages-protected-feedback", "PUT", private_path + "/triage", data={
        "expected_revision": private["revision"], "reason": "保护独立留出", "attribution": "case_error", "targets": ["suite"],
    })
    call("curator", "protected-evidence-cannot-be-published", "POST", private_path + "/approvals", 409, {
        **suite_approval, "expected_revision": private["revision"],
        "target": {**suite_target, "suite_version_id": "held-source-publication", "scenario_draft": None},
    })
    call("owner", "protected-suite-side-effect-absent", "GET", suites + "/held-source-publication", 404)
    private_comparison_id = str(uuid4())
    call("curator", "create-comparison-with-protected-basis", "PUT", f"{base}/scenario-comparisons/{private_comparison_id}", data={
        "scenario_id": draft["id"], "allowed_changes": ["build"],
        "baseline": variant("protected", {"income": {"kind": "report", "report_id": private_report["report_id"]}}, version=2),
        "candidates": [variant("regressed", {"income": wrong}, version=2), variant("same", {"income": good}, version=2)],
    })
    current = call("curator", "append-comparison-with-protected-basis", "POST", queue, 201, feedback(
        actors["curator"], {**compared, "comparison_id": private_comparison_id},
    ))
    assert current["id"] == first["id"] and len(current["sources"]) == 5
    assert call("owner", "public-source-collides-with-protected-candidate", "POST", queue, 409, feedback(
        owner, manual("late-report", run_id=current["run_id"]),
    )) == conflict
    assert call("readonly", "lineage-filters-protected-comparison", "GET", suite_link["provenance_path"]) == []
    assert call("readonly", "suite-remains-readable", "GET", suite_link["suite_path"]) == suite
    for role in ("r1", "r2"):
        call(role, f"{role}-reviews-promoted-sample", "PUT", f"{study}/review-samples/{sample_id}/vote", data=ballot("failed"))
    call("owner", "freeze-feedback-study", "PUT", study + "/freeze", data={"candidate_version": 2, "basis": "校准证据已核对"})
    assert call("owner", "maintainer-reads-after-freeze", "GET", private_path) == private
    call("readonly", "readonly-protected-after-freeze", "GET", private_path, 404)
    assert call("owner", "maintainer-lineage-after-freeze", "GET", suite_link["provenance_path"]) == [current]

    passed_report = {**good, "criterion_id": "amount"}
    passed = call("owner", "intake-passing-report", "POST", queue, 201, feedback(owner, passed_report))
    passed_path = f"{queue}/{passed['id']}"
    passed = call("owner", "triage-passing-report", "PUT", passed_path + "/triage", data={
        **triage, "attribution": "case_error", "expected_revision": passed["revision"],
    })
    call("owner", "passed-report-cannot-promote-to-issue", "POST", passed_path + "/approvals", 409, {
        **early, "expected_revision": passed["revision"], "target": {**issue_target, "source": passed_report},
    })
    call("owner", "frozen-calibration-cannot-accept-promotion", "POST", passed_path + "/approvals", 409, {
        **approval, "expected_revision": passed["revision"],
        "target": {**cal, "registration": {**registration, "report_id": good_id}, "sample_id": str(uuid4())},
    })

    new_wrong = {**record("feedback-new-wrong", "v1", "income", "10 万元"), "criterion_id": "amount"}
    fresh = call("owner", "intake-new-issue-source", "POST", queue, 201, feedback(owner, new_wrong))
    fresh_path = f"{queue}/{fresh['id']}"
    fresh = call("owner", "triage-new-issue-source", "PUT", fresh_path + "/triage", data={
        **triage, "attribution": "assistant_error", "expected_revision": fresh["revision"],
    })
    fresh = call("owner", "approve-new-issue", "POST", fresh_path + "/approvals", data={
        **early, "expected_revision": fresh["revision"], "target": {**issue_target, "source": new_wrong},
    })
    new_issue_path = fresh["approvals"][0]["result"]["issue_path"]
    new_issue = call("owner", "read-newly-promoted-issue", "GET", new_issue_path)
    assert call("owner", "original-issue-route-replays-promoted-issue", "POST", base + "/issues", 201, {
        "assignee": owner, "source": new_wrong,
    }) == new_issue
    return {"candidate": path, "queue": queue, "suite": next_suite_path, "provenance": suite_link["provenance_path"],
            "sample": cal_link["sample_path"], "issue": issue_link["issue_path"], "private": private_path,
            "rejected": limited_path, "study": study, "new_issue": new_issue_path,
            "passed_feedback": passed_path, "new_feedback": fresh_path}


@pytest.fixture
def feedback_clients(api, database):
    for version in ("v2", "v3"):
        enroll(database, enrollment(PROJECT, SUBJECT, version))
    with ExitStack() as stack:
        clients, actors = {"owner": api}, {"owner": SUBJECT}
        for role in ("member", "curator", "readonly", "outsider", "r1", "r2", "admin"):
            clients[role] = stack.enter_context(TestClient(api.app))
            actors[role] = clients[role].post("/api/v1/auth/register", json=account()).json()["subject"]
            if role in ("member", "curator", "readonly", "admin"):
                enroll(database, enrollment(PROJECT, actors[role]))
        with database.begin() as conn:
            for role in ("readonly", "admin"):
                conn.execute(memberships.update().filter_by(project_id=PROJECT, subject=actors[role]).values(role=role))
        yield local_call(clients), actors


def test_feedback_lifecycle_through_project_routes(feedback_clients):
    call, actors = feedback_clients
    exercise_feedback(call, PROJECT, actors)


def _four_source_intake(call, queue, entries, lock):
    launch = Barrier(len(entries))

    def send(entry):
        role, body = entry
        launch.wait(timeout=10)
        return call(role, f"submit-{body['source']['kind']}", "POST", queue, 201, body)

    with ThreadPoolExecutor(max_workers=len(entries)) as pool:
        with lock as gate:
            if gate is not None:
                gate.exec_driver_sql("LOCK TABLE evaluation_case_candidates IN SHARE MODE")
            futures = [pool.submit(send, entry) for entry in entries]
            if gate is not None:
                deadline = monotonic() + 10
                while gate.exec_driver_sql(
                    "SELECT count(*) FROM pg_locks WHERE relation='evaluation_case_candidates'::regclass "
                    "AND mode='RowExclusiveLock' AND NOT granted"
                ).scalar_one() < len(entries):
                    assert monotonic() < deadline, "Expected four intake transactions waiting on PostgreSQL"
                    sleep(.02)
        return [future.result(timeout=30) for future in futures]


def test_four_concurrent_feedback_sources_all_succeed_on_first_request(database, feedback_clients):
    call, actors = feedback_clients
    base, _, draft, record, _, _ = setup_records(call, PROJECT)
    queue = base + "/case-candidates"
    good = record("burst-good", "v2", "income", "120 万元")
    for iteration in range(13):
        run_id = f"burst-run-{iteration}"
        wrong = record(run_id, "v1", "income", "66 万元")
        comparison_id = str(uuid4())
        call("owner", "prepare-comparison", "PUT", f"{base}/scenario-comparisons/{comparison_id}", data={
            "scenario_id": draft["id"], "allowed_changes": ["build"],
            "baseline": variant("before", {"income": good}, version=2),
            "candidates": [variant("regressed", {"income": wrong}, version=2),
                           variant("same", {"income": good}, version=2)],
        })
        sources = {
            "owner": {**wrong, "criterion_id": "amount"},
            "admin": {"kind": "diagnostic", "run_id": run_id, "finding_id": "check-answer",
                      "scenario_id": draft["id"], "scenario_version": 2},
            "member": {"kind": "comparison", "comparison_id": comparison_id, "variant_id": "regressed",
                       "case_id": "income", "round": 1, "check_id": "result:amount"},
            "curator": manual(f"burst-note-{iteration}", run_id=run_id),
        }
        entries = [(role, feedback(actors[role], source)) for role, source in sources.items()]
        lock = database.begin() if iteration == 0 else nullcontext()
        answers = _four_source_intake(call, queue, entries, lock)
        assert len({(item["id"], item["event_key"]) for item in answers}) == 1
        merged = call("readonly", "read-all-sources", "GET", f"{queue}/{answers[0]['id']}")
        assert merged["revision"] == len(merged["sources"]) == 4
        expected = {source["kind"]: actors[role] for role, source in sources.items()}
        assert {item["reference"]["kind"]: item["submitted_by"] for item in merged["sources"]} == expected
        assert len({source["source_key"] for source in merged["sources"]}) == 4
        for item in merged["sources"]:
            assert item["authorization"]["subject"] == item["submitted_by"]
            assert set(item["authorization"]["scope"]) == set(SCOPES)
            assert item["evidence"]["run_id"] == run_id and len(item["evidence"]["evidence_sha256"]) == 64
    assert len(call("readonly", "one-candidate-per-event", "GET", queue)) == 13
