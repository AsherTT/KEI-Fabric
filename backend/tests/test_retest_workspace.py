"""Save a paired retest through the narrow Web API and compare baseline history."""

from concurrent.futures import ThreadPoolExecutor
from contextlib import ExitStack
from urllib.parse import urlencode

import test_review_actions as reviews
import test_scenario_library
from sqlalchemy import select
from test_experiments import PROJECT, SUBJECT
from test_review_facts import review_actor
from test_run_queue import enrollment
from test_scenario_comparisons import local_call
from test_scenario_issues import input_pair, setup_records

from kei_hub.modules.issues import retests
from kei_hub.modules.projects import enroll
from kei_hub.modules.scenario_issues import baseline_history

api = test_scenario_library.api
database = test_scenario_library.database


def decisions(engine):
    with engine.connect() as conn:
        return (
            conn.execute(select(baseline_history).order_by(baseline_history.c.sequence)).mappings().all(),
            conn.execute(select(retests).where(retests.c.decision.is_not(None)).order_by(retests.c.id)).mappings().all(),
        )


def test_workspace_retest_authorizes_exact_sources_and_keeps_baseline(api, database):
    for version in ("v2", "v3"):
        enroll(database, enrollment(PROJECT, SUBJECT, version))
    member = review_actor(database, "member")
    reader = review_actor(database, "readonly")
    outsider = review_actor(database, "member", project=None)
    setup = local_call({"owner": api})
    base, scenario, _, record, _, changed = setup_records(setup, PROJECT)
    wrong = record("workspace-original-wrong", "v1", "income", "80 万元")
    control = record("workspace-original-control", "v1", "profit", "资料不足")
    fixed = record("workspace-repaired-wrong", "v2", "income", "120 万元")
    safe = record("workspace-repaired-control", "v2", "profit", "资料不足")
    regressed = record("workspace-control-regressed", "v2", "profit", "资料不足", write=True)
    drift = record("workspace-condition-drift", "v2", "income", "120 万元", plan_id=changed)
    missing = record("workspace-missing-receipt", "v2", "profit", "资料不足", partial=True)
    original_issue = setup("owner", "open", "POST", base + "/issues", 201, {
        "assignee": member[0], "source": {**wrong, "criterion_id": "amount"},
    })
    issue_id = original_issue["id"]
    old_path = base + f"/issues/{issue_id}/retests"
    before = input_pair(fixed, safe, control)
    attempted = input_pair(fixed, regressed, control)
    setup("owner", "legacy-retake", "POST", old_path, 201, before)
    setup("owner", "legacy-retake-blocked", "POST", old_path, 201, attempted)
    setup("owner", "legacy-adopts", "PUT", f"{old_path}/{before['id']}/decision",
          data={"choice": "adoptable", "reason": "synthetic legacy adoption"})
    setup("owner", "legacy-holds", "PUT", f"{old_path}/{attempted['id']}/decision",
          data={"choice": "hold", "reason": "synthetic legacy hold"})
    baseline = decisions(database)
    assert len(baseline[0]) == 1 and len(baseline[1]) == 2
    chain = scenario + "/baseline-history?agent_id=runner"
    previous_http = api.get(chain).content

    directory = base + "/quality/issues"
    path = directory + "/" + issue_id
    digest = original_issue["source_sha256"]
    selection = urlencode({"source": "report", "source_id": wrong["report_id"],
                           "source_sha": original_issue["source"]["source_sha256"], "check": "amount"})
    current = input_pair(fixed, safe, control)
    body = {"issue_sha256": digest, "confirmed": True, "source": current}
    with ExitStack() as stack:
        author = reviews.session(stack, api, member)
        another_member = reviews.session(stack, api, review_actor(database, "member"))
        readonly = reviews.session(stack, api, reader)
        outside = reviews.session(stack, api, outsider)
        call = local_call({"member": author, "another": another_member, "readonly": readonly, "outside": outside})
        items = call("member", "exact-source", "GET", directory + "?" + selection)["items"]
        assert [item["id"] for item in items] == [issue_id]
        assert call("member", "wrong-source", "GET", directory + "?" + selection.replace("amount", "citation-page"))["total"] == 0
        call("outside", "outside-directory", "GET", directory, 404)
        assert call("readonly", "read-only-issue", "GET", path)["can_save"] is False
        assert call("member", "existing-issue", "GET", path + "?sha256=" + digest)["scenario"]["state"] == "verified"
        source_path = path + "/sources?control=true&issue_sha=" + digest
        assert [source["id"] for source in call("member", "pick-control", "GET", source_path)["items"]] == [control["report_id"]]
        historical = call("member", "old-decisions", "GET", path + "/retests")
        assert {row["decision"] for row in historical["items"]} == {"hold", "adoptable"}
        assert call("member", "legacy-history-by-id", "GET", path + "/retests/" + before["id"])["scenario"]["decision"]["record"]["choice"] == "adoptable"

        call("readonly", "cannot-save", "POST", path + "/retests", 403, body)
        call("member", "no-new-adoption", "POST", path + "/retests", 422, {**body, "choice": "adoptable"})
        call("member", "no-same-standard-override", "POST", path + "/retests", 409,
             {**body, "source": {**current, "allowed_changes": ["as_of", "build"]}})
        with ThreadPoolExecutor(2) as pool:
            responses = [pool.submit(call, "member", f"save-{number}", "POST", path + "/retests", 200, body)
                         for number in range(2)]
            stored, replay = [response.result(timeout=15) for response in responses]
        assert stored == replay and stored["created_by_me"]
        assert stored["scenario"]["decision"] is None and stored["scenario"]["snapshot"]["results"]["assessment"] == "eligible"
        assert stored["gates"] == {"batch": "unlinked", "critical": "unlinked", "scorer_use": "unlinked", "normal_control": "passed"}
        other_replay = call("another", "replay-as-another-member", "POST", path + "/retests", 200, body)
        assert not other_replay["created_by_me"] and other_replay["scenario"] == stored["scenario"]
        assert other_replay["scenario"]["snapshot"]["created_by"] == member[0]
        retest_path = path + "/retests/" + current["id"]
        assert call("member", "reopen-saved", "GET", retest_path + "?sha256=" + stored["scenario"]["sha256"]) == stored
        call("member", "reject-stale-body", "POST", path + "/retests", 409,
             {**body, "source": {**current, "repair_cases": {"income": fixed, "profit": regressed}}})

        for label, retest, blocker in (
            ("condition-drift", input_pair(drift, safe, control), "incomparable_conditions"),
            ("regression", input_pair(fixed, regressed, control), "control_regressed"),
            ("missing", input_pair(fixed, missing, control), "missing_core_evidence"),
        ):
            result = call("member", label, "POST", path + "/retests", 200, {**body, "source": retest})
            assert result["scenario"]["decision"] is None
            assert blocker in result["scenario"]["snapshot"]["results"]["blockers"]
    assert decisions(database) == baseline
    assert api.get(chain).content == previous_http
