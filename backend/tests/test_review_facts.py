"""Exercise the local review producer and the read-only HTTP projection on PostgreSQL."""

import json
import os
import secrets
import subprocess
import sys
from concurrent.futures import ThreadPoolExecutor
from contextlib import ExitStack
from pathlib import Path
from urllib.parse import urlencode
from uuid import uuid4

import pytest
import test_scenario_library
from fastapi.testclient import TestClient
from sqlalchemy import func, select
from test_experiments import PROJECT, SUBJECT, migrate
from test_project_overview import make_four, publish_four
from test_run_queue import enrollment
from test_scenario_comparisons import exercise_batches, exercise_reports, local_call
from test_scenario_scoring import CITATION

from kei_hub.modules.assessment_runs import AssessmentRunEvidence
from kei_hub.modules.auth import RegisterRequest, register
from kei_hub.modules.experiments import snapshot_digest
from kei_hub.modules.projects import enroll, memberships, review_facts
from kei_hub.modules.run_worker import execute_once

api = test_scenario_library.api
database = test_scenario_library.database


def save_evidence(file, data):
    if out := os.getenv("P01_EVIDENCE"):
        (Path(out) / file).write_text(json.dumps(data, ensure_ascii=False, indent=2), encoding="utf-8")


def review_actor(engine, role, project=PROJECT):
    creds = RegisterRequest(
        email=f"review-{uuid4().hex}@example.test", password="A9!" + secrets.token_urlsafe(24),
        display_name="合成项目成员",
    )
    with engine.begin() as conn:
        actor = register(conn, creds)
        if project:
            conn.execute(memberships.insert().values(project_id=project, subject=actor.subject, role=role))
    return actor.subject, creds.email, creds.password.get_secret_value()


def intake(path, identity, body, project=PROJECT, want=None, *, received_at=None):
    manifest = path / f"review-{uuid4().hex}.json"
    manifest.write_text(json.dumps(body), encoding="utf-8")
    _, email, password = identity
    env = os.environ | {"PYTHONPATH": str(Path(__file__).resolve().parents[1] / "src")}
    command = ["-m", "kei_hub.modules.register_review_fact"]
    if received_at:
        # Keep the real entry, data, identity and transaction while exercising a tied server clock.
        env["REVIEW_FIXTURE_TIME"] = received_at
        command = ["-c", """
from datetime import datetime
from os import environ
from unittest.mock import patch
from kei_hub.modules.register_review_fact import main
with patch("kei_hub.modules.review_facts.datetime") as clock:
    clock.now.return_value = datetime.fromisoformat(environ["REVIEW_FIXTURE_TIME"])
    main()
"""]
    result = subprocess.run(
        [sys.executable, "-X", "utf8", "-B", *command, project, email, str(manifest)],
        input=password + "\n", capture_output=True, text=True, encoding="utf-8", env=env, timeout=15, check=False,
    )
    assert password not in result.stdout + result.stderr
    if want:
        assert result.returncode == 1 and result.stderr.strip() == want, (result.returncode, result.stderr)
        return {"code": result.returncode, "error": want}
    assert result.returncode == 0, result.stderr
    return json.loads(result.stdout)


def fact(action, **values):
    return {"action": action, "event_id": uuid4().hex, "confirmation": "synthetic-confirmation", **values}


def review_four(call, state, suffix, baseline=None):
    def with_missing_citation(role, label, method, path, want=200, data=None):
        if (data and data.get("kind") == "import" and data["version_id"] == "v2"
                and data["case_id"] == "income-two"):
            data["record"]["annotations"]["answer"]["citation"] = None
        return call(role, label, method, path, want, data)

    return make_four(with_missing_citation, state, suffix,
                     ("120 万元", "120 万元", "错误回答", "资料不足"), baseline)


def review_anchor(call, project, comparison, *, variant="current", case_id="income-two",
                  number=1, criterion=CITATION):
    snapshot = comparison["snapshot"]
    selection = next(item for item in [snapshot["baseline"], *snapshot["candidates"]] if item["id"] == variant)
    case = next(item for item in selection["cases"] if item["case_id"] == case_id)
    round_ = next(item for item in case["rounds"] if item["number"] == number)
    run = call("owner", "read-exact-run", "GET",
               f"/api/v1/projects/{project}/overview/records/{round_['run_id']}")
    answer = AssessmentRunEvidence.model_validate(run["snapshot"]["evidence"]).delivered_answer()
    return {
        "source": "comparison", "id": snapshot["id"], "sha256": comparison["sha256"], "variant": variant,
        "case_id": case_id, "round": number, "criterion": criterion, "standard_sha256": selection["standard"]["sha256"],
        "run_id": round_["run_id"], "run_sha256": round_["run_sha256"],
        "answer_step": answer.step_id, "answer_sha256": snapshot_digest(answer.model_dump(mode="json")),
    }


def result_ref(anchor):
    return urlencode({"result": ":".join(anchor[field] or "" for field in ("source", "id", "sha256", "variant"))})


def row_count(database):
    with database.connect() as conn:
        return conn.scalar(select(func.count()).select_from(review_facts))


def test_review_lifecycle_preserves_frozen_denominators(api, database, tmp_path):
    enroll(database, enrollment(PROJECT, SUBJECT, "v2"))
    admin = review_actor(database, "admin")
    member = review_actor(database, "member")
    reader = review_actor(database, "readonly")
    call = local_call({"owner": api})
    state = publish_four(call, PROJECT)
    root = state[0] + "/overview"
    assert call("owner", "before-connect", "GET", root + "/reviews")["connected"] is False
    connect = fact("connect")
    denied = [intake(tmp_path, identity, connect, want="ACCESS_DENIED") for identity in (reader, member)]
    connected = intake(tmp_path, admin, connect)
    assert call("owner", "connected-zero", "GET", root + "/reviews")["total"] == 0
    _, first, baseline = review_four(call, state, "earlier")
    earlier = review_anchor(call, PROJECT, first)
    _, comparison, _ = review_four(call, state, "pending-actual-answer", baseline)
    anchor = review_anchor(call, PROJECT, comparison)
    scores = call("owner", "scores-before", "GET", root + "/results")
    assert scores["latest"]["counts"] == {"total": 4, "passed": 2, "failed": 1, "pending": 1}
    intake(tmp_path, admin, fact("open", anchor=earlier))
    before = call("owner", "before-open", "GET", root + "/review-counts?" + result_ref(anchor))
    assert before["items"][0]["questions"] == 0
    event = fact("open", anchor=anchor, assignee=member[0])
    opened = intake(tmp_path, admin, event)
    detail_path = root + "/reviews/" + opened["item_id"]
    old_continue = detail_path + "?continuation=true&revision=1"
    assert call("owner", "after", "GET", root + "/results") == scores
    assert call("owner", "other-members-assignment", "GET", root + "/reviews")["total"] == 1
    with TestClient(api.app) as user:
        for identity, total in ((reader, 1), (member, 2)):
            login = user.post("/api/v1/auth/login", json={"email": identity[1], "password": identity[2]})
            assert login.status_code == 200
            reads = local_call({"owner": user})
            queue = reads("owner", "member-queue", "GET", root + "/reviews")
            assert queue["total"] == total
            if identity == reader:
                assert queue["resume"] is None
                reads("owner", "read-hidden", "GET", detail_path, 404)
        counts = reads("owner", "after-open", "GET", root + "/review-counts?" + result_ref(anchor))
        assert counts["items"][0]["questions"] == 1
        evidence = reads("owner", "continuation", "GET", old_continue)
        assert evidence["evidence"]["answer"]["text"] == "120 万元"
        assert evidence["evidence"]["source"]["page"] is not None
        scenario = comparison["snapshot"]["request"]["scenario_id"]
        rejudged = call("owner", "later-rejudgment", "POST", state[0] + f"/scenarios/{scenario}/versions/1/reports/v2",
                        201, {"kind": "rejudge", "request_id": str(uuid4()), "run_id": anchor["run_id"]})
        assert rejudged["snapshot"]["id"] != evidence["evidence"]["report_id"]
        assert reads("owner", "unchanged-after-rejudgment", "GET", old_continue) == evidence
        count = row_count(database)
        for method in ("post", "put", "patch", "delete"):
            assert user.request(method, detail_path, json=event).status_code == 405
        assert row_count(database) == count
        close = intake(tmp_path, admin, fact("close", item_id=opened["item_id"], previous_revision=1))
        reads("owner", "stale-continue", "GET", old_continue, 404)
        assert reads("owner", "closed-history", "GET", detail_path)["item"]["state"] == "closed"
        assert reads("owner", "open-only", "GET", root + "/reviews")["total"] == 1
        assert reads("owner", "closed-only", "GET", root + "/reviews?closed=true")["total"] == 1
        replay = intake(tmp_path, admin, event)
        assert replay["state"] == "closed" and replay["recorded_revision"] == 1 and replay["replayed"]
        stale = intake(tmp_path, admin, fact("assign", item_id=opened["item_id"], previous_revision=1,
                                            assignee=None), want="REVISION_CONFLICT")
        reopened = intake(tmp_path, admin, fact("reopen", item_id=opened["item_id"], previous_revision=2,
                                               assignee=member[0]))
        assert reopened["item_id"] == opened["item_id"] and reopened["revision"] == 3
        reads("owner", "old-revision", "GET", old_continue, 404)
        resumed = reads("owner", "new-continue", "GET", detail_path + "?continuation=true&revision=3")
        assert resumed["evidence"] == evidence["evidence"] and len(resumed["history"]) == 3
    assert call("owner", "after-close-reopen", "GET", root + "/results") == scores
    save_evidence("review-lifecycle.json", {
        "connected": connected, "denied": denied, "scores": scores["latest"]["counts"], "before": before,
        "after": counts, "opened": opened, "evidence": evidence, "close": close, "replay": replay, "stale": stale,
        "reopened": reopened, "resumed": resumed,
    })


def test_review_rejects_inexact_sources_and_serializes_replay(api, database, tmp_path):
    enroll(database, enrollment(PROJECT, SUBJECT, "v2"))
    admin = review_actor(database, "admin")
    other_admin = review_actor(database, "admin")
    other_project = "review-other-project"
    enroll(database, enrollment(other_project, SUBJECT))
    cross_project = review_actor(database, "admin", other_project)
    call = local_call({"owner": api})
    state = publish_four(call, PROJECT)
    _, comparison, _ = review_four(call, state, "precise")
    _, other_result, _ = review_four(call, state, "other-run")
    anchor = review_anchor(call, PROJECT, comparison)
    other_anchor = review_anchor(call, PROJECT, other_result)
    intake(tmp_path, admin, fact("connect"))
    bad = [
        {"case_id": "profit-two"}, {"variant": "baseline"}, {"variant": "subset"}, {"round": 2},
        {"sha256": "0" * 64}, {"standard_sha256": "0" * 64}, {"criterion": "not-in-standard"},
        {"answer_step": "unrelated"}, {"answer_sha256": "0" * 64},
        {"run_id": other_anchor["run_id"], "run_sha256": other_anchor["run_sha256"]},
    ]
    rejects = [intake(tmp_path, admin, fact("open", anchor={**anchor, **change}),
                      want="SOURCE_OR_ACCESS_UNAVAILABLE") for change in bad]
    event = fact("open", anchor=anchor)
    assert row_count(database) == 1
    intake(tmp_path, cross_project, fact("connect"), project=other_project)
    cross_denied = intake(tmp_path, cross_project, event, project=other_project,
                          want="SOURCE_OR_ACCESS_UNAVAILABLE")
    with ThreadPoolExecutor(2) as pool:
        receipts = list(pool.map(lambda _: intake(tmp_path, admin, event), range(2)))
    assert {item["replayed"] for item in receipts} == {False, True}
    assert receipts[0]["item_id"] == receipts[1]["item_id"]
    item_id = receipts[0]["item_id"]
    assert row_count(database) == 3
    intake(tmp_path, other_admin, event, want="EVENT_CONFLICT")
    intake(tmp_path, admin, {**event, "confirmation": "different-fact"}, want="EVENT_CONFLICT")
    intake(tmp_path, admin, fact("open", anchor=anchor), want="ITEM_EXISTS")
    siblings = [fact("assign", item_id=item_id, previous_revision=1, assignee=assignee)
                for assignee in (admin[0], other_admin[0])]
    def arrival(body):
        try:
            return intake(tmp_path, admin, body)
        except AssertionError as exc:
            assert "REVISION_CONFLICT" in str(exc)
            return {"error": "REVISION_CONFLICT"}
    with ThreadPoolExecutor(2) as pool:
        competing = list(pool.map(arrival, siblings))
    assert sorted(row.get("revision", 0) for row in competing) == [0, 2]

    # Deny a producer that starts while project membership is being revoked.
    with database.begin() as conn, ThreadPoolExecutor(1) as pool:
        conn.execute(memberships.update().filter_by(project_id=PROJECT, subject=admin[0]).values(role="readonly"))
        pending = pool.submit(intake, tmp_path, admin, event, want="ACCESS_DENIED")
        conn.commit()
    assert pending.result()["code"] == 1 and row_count(database) == 4
    save_evidence("review-source-concurrency.json", {
        "rejected": list(zip(bad, rejects)), "receipts": receipts, "competing": competing,
        "permission": pending.result(), "cross_project": cross_denied,
    })


def test_review_cursor_and_holdout_noninterference(api, database, tmp_path):
    for version in ("v2", "v3"):
        enroll(database, enrollment(PROJECT, SUBJECT, version))
    actors, clients, credentials = {"owner": SUBJECT}, {"owner": api}, {}
    with ExitStack() as cleanup:
        clients["anonymous"] = cleanup.enter_context(TestClient(api.app))
        for name, role in (("curator", "admin"), ("r1", "member"), ("r2", "member"),
                           ("ordinary", "member"),
                           ("readonly", "readonly"), ("outsider", "readonly")):
            project = None if name in {"outsider", "r1", "r2"} else PROJECT
            credentials[name] = identity = review_actor(database, role, project)
            actors[name] = identity[0]
            client = clients[name] = cleanup.enter_context(TestClient(api.app))
            assert client.post("/api/v1/auth/login", json={"email": identity[1], "password": identity[2]}).status_code == 200
        call = local_call(clients)
        curator_call = local_call({"owner": clients["curator"]})
        # Inspect the protected comparison before it is published to its study owner.
        result = exercise_reports(call, PROJECT, actors)
        private = call("curator", "private-original", "GET", result["private_path"])
        hidden = review_anchor(curator_call, PROJECT, private, variant="holdout", case_id="income", criterion="amount")
        admin = credentials["curator"]
        root = f"/api/v1/projects/{PROJECT}/overview"
        intake(tmp_path, admin, fact("connect"))
        ids = []
        for _ in range(13):
            compared = call("owner", "repeat-comparison", "PUT",
                            f"/api/v1/projects/{PROJECT}/scenario-comparisons/{uuid4()}", data=result["request"])
            anchor = review_anchor(call, PROJECT, compared, variant="next", case_id="income", criterion="amount")
            ids.append(intake(tmp_path, admin, fact("open", anchor=anchor),
                              received_at="2026-12-20T09:00:00+00:00")["item_id"])
        anticipated = sorted(ids, reverse=True)
        page = call("readonly", "first-page", "GET", root + "/reviews")
        assert page["total"] == 13 and [row["id"] for row in page["items"]] == anticipated[:12]
        cursor = page["next"]
        continuation = root + "/reviews?" + urlencode({
            "scope": cursor["scope"], "after_time": cursor["time"], "after_id": cursor["id"],
        })
        last = call("readonly", "second-page", "GET", continuation)
        assert [row["id"] for row in last["items"]] == anticipated[12:]
        work = intake(tmp_path, admin, fact("open", anchor=hidden),
                      received_at="2026-12-20T08:00:00+00:00")
        private_assignment = intake(
            tmp_path, admin, fact("assign", item_id=work["item_id"], previous_revision=1,
                                  assignee=actors["ordinary"]), want="SOURCE_OR_ACCESS_UNAVAILABLE",
        )
        late = call("curator", "private-later-comparison", "PUT",
                    f"/api/v1/projects/{PROJECT}/scenario-comparisons/{uuid4()}",
                    data=private["snapshot"]["request"])
        later = review_anchor(curator_call, PROJECT, late, variant="holdout", case_id="income", criterion="amount")
        newer = intake(tmp_path, admin, fact("open", anchor=later), received_at="2026-12-20T10:00:00+00:00")
        assert call("readonly", "hidden-noninterference", "GET", root + "/reviews") == page
        assert call("readonly", "hidden-same-boundary", "GET", continuation) == last
        path = root + "/reviews/" + work["item_id"]
        call("readonly", "hidden-detail", "GET", path, 404)
        assert call("curator", "curator-detail", "GET", path)["evidence"]["anchor"] == hidden
        intake(tmp_path, admin, fact("close", item_id=ids[1], previous_revision=1))
        restart = call("readonly", "restart-after-close", "GET", continuation)
        assert restart["restart"] and restart["items"] == []
        with database.begin() as conn:
            conn.execute(memberships.delete().filter_by(project_id=PROJECT, subject=admin[0]))
        call("curator", "revoked-curator-detail", "GET", path, 404)
        save_evidence("review-holdout-cursor.json", {
            "page": page, "next": last, "hidden_earlier": work, "hidden_later": newer,
            "private_assignment": private_assignment, "restart": restart,
        })


def test_review_exact_batch_round_and_failed_write(api, database, tmp_path):
    for version in ("v2", "v3"):
        enroll(database, enrollment(PROJECT, SUBJECT, version))
    call = local_call({"owner": api})

    def execute(batch):
        for _ in range(3):
            assert execute_once(database) == batch

    result = exercise_batches(call, PROJECT, execute)["value"]
    one = review_anchor(call, PROJECT, result, variant="rounds-new", case_id="income", criterion="amount")
    two = review_anchor(call, PROJECT, result, variant="rounds-new", case_id="income", criterion="amount", number=2)
    admin = review_actor(database, "admin")
    intake(tmp_path, admin, fact("connect"))
    reject = intake(tmp_path, admin, fact("open", anchor={**two, "round": 1}), want="SOURCE_OR_ACCESS_UNAVAILABLE")
    with database.begin() as conn:
        conn.exec_driver_sql("""
            CREATE FUNCTION fail_review_insert() RETURNS trigger LANGUAGE plpgsql AS $$
            BEGIN RAISE EXCEPTION 'synthetic insert failure'; END; $$;
        """)
        conn.exec_driver_sql("""
            CREATE TRIGGER fail_review AFTER INSERT ON evaluation_review_facts
            FOR EACH ROW WHEN (NEW.action = 'open') EXECUTE FUNCTION fail_review_insert();
        """)
    event = fact("open", anchor=one)
    aborted = intake(tmp_path, admin, event, want="REVIEW_WRITE_FAILED")
    assert row_count(database) == 1
    with database.begin() as conn:
        conn.exec_driver_sql("DROP TRIGGER fail_review ON evaluation_review_facts")
    saved = intake(tmp_path, admin, event)
    evidence = call("owner", "first-round", "GET", f"/api/v1/projects/{PROJECT}/overview/reviews/{saved['item_id']}")
    assert evidence["evidence"]["anchor"] == one and one["run_id"] != two["run_id"]
    with pytest.raises(subprocess.CalledProcessError):
        migrate("downgrade", "0027_project_cutover")
    assert row_count(database) == 2
    save_evidence("review-round-rollback.json", {"rejected": reject, "aborted": aborted, "saved": saved, "evidence": evidence})
