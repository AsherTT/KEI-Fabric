"""Exercise Web actions and their effect on the existing CLI and read projection."""

from concurrent.futures import ThreadPoolExecutor
from contextlib import ExitStack
from threading import Barrier, Event
from time import monotonic, sleep
from urllib.parse import urlencode
from uuid import UUID, uuid4

import test_review_facts as old
from fastapi.testclient import TestClient
from sqlalchemy import event, func, select
from test_experiments import PROJECT, SUBJECT
from test_project_overview import make_four, publish_four
from test_run_queue import enrollment
from test_scenario_comparisons import local_call
from test_scenario_scoring import CITATION

from kei_hub.api import auth as auth_router
from kei_hub.api import quality_workspace
from kei_hub.modules import review_actions as review_writes
from kei_hub.modules.auth import sessions, users
from kei_hub.modules.projects import enroll, review_actions, review_facts
from kei_hub.modules.review_facts import fact_input, record_review_fact

api = old.api
database = old.database


def session(stack, api, user):
    client = stack.enter_context(TestClient(api.app))
    response = client.post("/api/v1/auth/login", json={"email": user[1], "password": user[2]})
    assert response.status_code == 200
    return client


def mutation(anchor, action, position, revision=1, **fields):
    return {
        "request_id": str(uuid4()), "expected_revision": revision, "expected_position": position,
        "anchor": anchor, "reason": "  synthetic review reason  ", "confirmed": True, "action": action, **fields,
    }


def test_web_review_route_withdraw_and_opinion_are_distinct(api, database, tmp_path, monkeypatch):
    enroll(database, enrollment(PROJECT, SUBJECT, "v2"))
    admin = old.review_actor(database, "admin")
    member = old.review_actor(database, "member")
    other = old.review_actor(database, "readonly")
    call = local_call({"owner": api})
    state = publish_four(call, PROJECT)
    _, ready, baseline = make_four(call, state, "review-ready")
    _, pending, _ = old.review_four(call, state, "review-pending", baseline)
    anchors = [old.review_anchor(call, PROJECT, value) for value in (ready, pending)]
    old.intake(tmp_path, admin, old.fact("connect"))
    first, second, legacy = [old.intake(tmp_path, admin, old.fact("open", anchor=anchor, assignee=member[0]))
                            for anchor in [*anchors, old.review_anchor(call, PROJECT, ready, case_id="profit",
                                                                      criterion="refusal")]]
    old.intake(tmp_path, admin, old.fact("close", item_id=legacy["item_id"], previous_revision=1))
    overview = state[0] + "/overview"
    route = state[0] + "/quality/reviews"
    path = route + "/" + first["item_id"]
    post = path + "/actions"
    other_path = route + "/" + second["item_id"]
    scores = call("owner", "original-verdicts", "GET", overview + "/results")

    with ExitStack() as stack:
        a, b, c = (session(stack, api, user) for user in (member, member, other))
        inspect = local_call({"a": a, "b": b, "c": c})
        assert api.get(route).status_code == 401  # Existing Basic still works on P01.
        with database.connect() as updater, ThreadPoolExecutor(1) as pool:
            transaction = updater.begin()
            updater.execute(sessions.update().values(last_seen_at=func.clock_timestamp()))
            try:
                ordinary_read = pool.submit(a.get, route)
                assert ordinary_read.result(timeout=3).status_code == 200
            finally:
                transaction.rollback()
        page = inspect("a", "review-page", "GET", route + "?page_size=10")
        assert page["progress"] == {"total": 3, "open": 2, "historical": 1, "completed": 0}
        assert inspect("c", "readonly-owner", "GET", route)["items"] == []
        assert c.get(path).status_code == 404
        detail = inspect("a", "detail-before", "GET", path)
        assert detail["basis_complete"] and detail["action_state"]["position"] == 0
        assert [entry["criterion"] for entry in detail["secondary"]] == ["amount"]
        assert inspect("a", "needs-source", "GET", other_path)["destinations"] == ["collect_evidence"]
        not_allowed = mutation(anchors[1], "opinion", 0, outcome="fail")
        assert a.post(other_path + "/actions", json=not_allowed).json()["code"] == "REVIEW_EVIDENCE_INCOMPLETE"

        race = Barrier(2)
        candidates = [mutation(anchors[0], "route", 0, destination=kind) for kind in ("development", "challenge_score")]

        def submit(pair):
            client, data = pair
            race.wait(timeout=5)
            return client.post(post, json=data)

        with ThreadPoolExecutor(2) as pool:
            responses = list(pool.map(submit, zip((a, b), candidates, strict=True)))
        assert sorted(response.status_code for response in responses) == [200, 409]
        winning = next(index for index, response in enumerate(responses) if response.status_code == 200)
        action = responses[winning].json()["entry"]
        assert action["position"] == 1 and action["reason"] == "synthetic review reason"
        assert a.post(post, json=mutation(anchors[0], "opinion", 1, outcome="pass")).status_code == 409

        withdraw = mutation(anchors[0], "withdraw", 1, target_event_id=action["event_id"])
        assert a.post(post, json={**withdraw, "target_event_id": str(uuid4())}).status_code == 409
        result = inspect("a", "withdraw", "POST", post, data=withdraw)
        assert result["entry"]["target_event_id"] == action["event_id"] and result["current"]["active_route"] is None
        replay = inspect("b", "replay-route", "POST", post, data=candidates[winning])
        assert replay["entry"] == action and replay["replayed"] and replay["current"]["position"] == 2
        assert a.post(post, json={**withdraw, "reason": "changed"}).json()["code"] == "REVIEW_REQUEST_CONFLICT"

        secondary = mutation({**anchors[0], "criterion": "amount"}, "opinion", 2, outcome="fail")
        assert a.post(post, json=secondary).status_code == 404
        opinion = mutation(anchors[0], "opinion", 2, outcome="fail")
        append = review_writes.append_web_close

        def fail_after_close(*args):
            append(*args)
            raise review_writes.ReviewActionConflict("SYNTHETIC_WRITE_ABORT")

        with monkeypatch.context() as scoped:
            scoped.setattr(review_writes, "append_web_close", fail_after_close)
            assert a.post(post, json=opinion).json()["code"] == "SYNTHETIC_WRITE_ABORT"
        unchanged = inspect("a", "after-rollback", "GET", path)
        assert unchanged["item"]["revision"] == 1 and unchanged["action_state"]["position"] == 2

        write = quality_workspace.record_review_action

        def fail_before_commit(conn, subject, project, item, body):
            receipt = write(conn, subject, project, item, body)
            assert conn.scalar(select(func.count()).select_from(review_actions).filter_by(
                project_id=project, item_id=item, event_id=receipt.entry.event_id,
            )) == 1
            assert conn.scalar(select(func.count()).select_from(review_facts).filter_by(
                project_id=project, item_id=item, revision=receipt.entry.close_revision, action="close",
            )) == 1
            raise review_writes.ReviewActionConflict("SYNTHETIC_COMMIT_ABORT")

        with monkeypatch.context() as scoped:
            scoped.setattr(quality_workspace, "record_review_action", fail_before_commit)
            assert a.post(post, json=opinion).json()["code"] == "SYNTHETIC_COMMIT_ABORT"
        assert inspect("a", "after-two-row-rollback", "GET", path) == unchanged
        saved = inspect("a", "opinion", "POST", post, data=opinion)
        assert saved["current"]["revision"] == 2 and saved["entry"]["close_revision"] == 2
        assert inspect("b", "replay-opinion", "POST", post, data=opinion)["replayed"] is True
        assert inspect("a", "progress", "GET", route)["progress"] == {
            "total": 3, "open": 1, "historical": 2, "completed": 1,
        }
        assert a.get(overview + "/reviews/" + first["item_id"]).json()["item"]["state"] == "closed"
        assert call("owner", "frozen-verdicts", "GET", overview + "/results") == scores
        assert a.post("/api/v1/auth/logout").status_code == 204
        assert a.post(post, json=opinion).status_code == 401

        old.intake(tmp_path, admin, old.fact("reopen", item_id=first["item_id"], previous_revision=2, assignee=member[0]))
        reopened = inspect("b", "reopened", "GET", path)
        assert reopened["action_state"]["opinion"] is None and reopened["item"]["state"] == "open"
        assert reopened["actions"][0]["outcome"] == "fail"
        assert b.post(post, json=opinion).status_code == 404
    with database.connect() as conn:
        events = conn.execute(select(review_actions).filter_by(project_id=PROJECT).order_by(review_actions.c.position)).mappings().all()
        assert [row["action"] for row in events] == ["route", "withdraw", "opinion"]
        facts = conn.execute(select(review_facts).filter_by(project_id=PROJECT, item_id=events[0]["item_id"])
                             .order_by(review_facts.c.revision)).mappings().all()
        assert [row["action"] for row in facts] == ["open", "close", "reopen"]
        assert len({row["assessment_id"] for row in facts}) == 1
        assert all(row["anchor"] == anchors[0] for row in facts)


def test_review_directory_pages_and_search_keep_the_authorized_item_denominator(api, database, tmp_path):
    enroll(database, enrollment(PROJECT, SUBJECT, "v2"))
    admin = old.review_actor(database, "admin")
    member = old.review_actor(database, "member")
    next_member = old.review_actor(database, "member")
    owner = local_call({"owner": api})
    state = publish_four(owner, PROJECT)
    _, frozen, _ = make_four(owner, state, "queue-page", ("120 万元", "120 万元", "资料不足", "资料不足"))
    anchors = [old.review_anchor(owner, PROJECT, frozen, case_id=case, criterion=criterion)
               for case, criterion in (("income", "amount"), ("income-two", "amount"),
                                       ("profit", "refusal"), ("profit-two", "refusal"))]
    old.intake(tmp_path, admin, old.fact("connect"))
    expected = set()
    for _ in range(30):
        identifier = str(uuid4())
        record = owner("owner", "distinct-frozen-comparison", "PUT", state[0] + f"/scenario-comparisons/{identifier}",
                       200, frozen["snapshot"]["request"])
        with database.begin() as conn:
            for anchor in anchors:
                prepared = {**anchor, "id": identifier, "sha256": record["sha256"]}
                body = fact_input.validate_python(old.fact("open", anchor=prepared, assignee=member[0]))
                saved = record_review_fact(conn, PROJECT, admin[1], admin[2], body)
                expected.add(str(saved.item_id))
    assert len(expected) == 120
    target = state[0] + "/quality/reviews"
    with ExitStack() as stack:
        client = session(stack, api, member)
        call = local_call({"member": client})
        initial = call("member", "review-queue-six", "GET", target)
        assert len(initial["items"]) == 6 and initial["filtered_total"] == 120
        received = []
        token = None
        for number in range(1, 13):
            query = urlencode({"page_size": "10", "page": number, **({"scope": token} if token else {})})
            result = call("member", "review-queue-ten", "GET", target + "?" + query)
            assert result["progress"] == initial["progress"] and result["page"] == number and not result["restart"]
            token = result["scope"]
            received.extend(item["id"] for item in result["items"])
        assert len(received) == len(set(received)) == 120 and set(received) == expected
        from_last = initial["items"][-1]
        next_page = call("member", "continue-across-page", "GET", target + "?" + urlencode({
            "after_time": from_last["received_at"], "after_id": from_last["id"],
        }))
        assert next_page["page"] == 2 and next_page["next_assigned"] == received[6] == next_page["items"][0]["id"]
        filtered = call("member", "search-across-all-pages", "GET", target + "?search=income-two&page_size=10")
        assert filtered["filtered_total"] == 30 and filtered["progress"] == initial["progress"]
        assert all(row["case_id"] == "income-two" and row["category"] == "unclassified" for row in filtered["items"])
        old.intake(tmp_path, admin, old.fact("assign", item_id=received[0], previous_revision=1, assignee=next_member[0]))
        restart = call("member", "restart-after-change", "GET", target + "?" + urlencode({
            "page_size": "10", "page": 2, "scope": token,
        }))
        assert restart["restart"] and restart["page"] == 1 and restart["progress"]["total"] == 119
        assert client.get(target + "/" + received[0]).status_code == 404

        statements = []

        def capture(_connection, _cursor, statement, parameters, _context, _many):
            if "opinion_source" in statement and "JOIN" in statement:
                statements.append((statement, parameters))

        with database.begin() as conn:
            for item in received[1:101]:
                body = fact_input.validate_python(old.fact("close", item_id=item, previous_revision=1))
                record_review_fact(conn, PROJECT, admin[1], admin[2], body)
        event.listen(api.app.state.auth_engine, "before_cursor_execute", capture)
        try:
            measured = call("member", "progress-with-100-closed", "GET", target)
        finally:
            event.remove(api.app.state.auth_engine, "before_cursor_execute", capture)
        assert measured["progress"] == {"total": 119, "open": 19, "historical": 100, "completed": 0}
        assert len(statements) == 1
        statement, parameters = statements[0]
        with database.connect() as conn:
            plan = conn.exec_driver_sql("EXPLAIN (ANALYZE, BUFFERS, FORMAT JSON) " + statement, parameters).scalar_one()[0]
        assert plan["Plan"]["Actual Rows"] == 100
        old.save_evidence("review-closed-progress-plan.json", plan)


def test_review_routing_reasons_use_current_role_and_authorship(api, database, tmp_path):
    enroll(database, enrollment(PROJECT, SUBJECT, "v2"))
    admin = old.review_actor(database, "admin")
    author = old.review_actor(database, "member")
    reader = old.review_actor(database, "readonly")
    colleague = old.review_actor(database, "member")
    owner = local_call({"owner": api})
    state = publish_four(owner, PROJECT)
    _, comparison, _ = make_four(owner, state, "route-reason-visibility")
    anchor = old.review_anchor(owner, PROJECT, comparison)
    old.intake(tmp_path, admin, old.fact("connect"))
    item = old.intake(tmp_path, admin, old.fact("open", anchor=anchor, assignee=author[0]))["item_id"]
    path = state[0] + "/quality/reviews/" + item
    with ExitStack() as stack:
        writer, readonly, member, auditor = (session(stack, api, identity) for identity in (author, reader, colleague, admin))
        for position, destination in enumerate(("collect_evidence", "question_error", "challenge_score", "development")):
            routed = mutation(anchor, "route", 2 * position, destination=destination)
            response = writer.post(path + "/actions", json=routed)
            assert response.status_code == 200
            event = response.json()["entry"]
            assert writer.get(path).json()["action_state"]["active_route"]["reason"] == event["reason"]
            assert readonly.get(path).status_code == member.get(path).status_code == 404
            assert auditor.get(path).json()["action_state"]["active_route"]["reason"] == event["reason"]
            assert member.post(path + "/actions", json=routed).status_code == 404
            withdrew = mutation(anchor, "withdraw", 2 * position + 1, target_event_id=event["event_id"])
            assert writer.post(path + "/actions", json=withdrew).status_code == 200
        old.intake(tmp_path, admin, old.fact("assign", item_id=item, previous_revision=1, assignee=None))
        own = writer.get(path).json()
        public = readonly.get(path).json()
        assert len(own["actions"]) == len(public["actions"]) == 8
        assert all(entry["mine"] and entry["reason"] for entry in own["actions"])
        assert all(not entry["mine"] and entry["reason"] is None for entry in public["actions"])
        assert public["item"]["state"] == "open" and not public["item"]["can_continue"]
        assert writer.post(path + "/actions", json=routed).status_code == 404
        assert all(entry["reason"] for entry in auditor.get(path).json()["actions"])
    with database.connect() as conn:
        assert conn.scalar(select(func.count()).select_from(review_actions).filter_by(project_id=PROJECT, item_id=UUID(item))) == 8


def test_review_write_orders_with_logout_and_account_disablement(api, database, tmp_path, monkeypatch):
    enroll(database, enrollment(PROJECT, SUBJECT, "v2"))
    admin = old.review_actor(database, "admin")
    owner = local_call({"owner": api})
    state = publish_four(owner, PROJECT)
    _, ready, _ = make_four(owner, state, "session-lock", ("120 万元", "120 万元", "资料不足", "资料不足"))
    old.intake(tmp_path, admin, old.fact("connect"))
    route = state[0] + "/quality/reviews/"
    write_action = quality_workspace.record_review_action
    revoke = auth_router.auth.revoke_session

    def wait_for_blocked(pid):
        limit = monotonic() + 3
        with database.connect().execution_options(isolation_level="AUTOCOMMIT") as conn:
            while monotonic() < limit:
                blocked = conn.exec_driver_sql("""
                    SELECT EXISTS (SELECT 1 FROM pg_stat_activity a
                    WHERE a.datname=current_database() AND a.wait_event_type='Lock'
                    AND %s = ANY(pg_blocking_pids(a.pid)))
                """, (pid,)).scalar_one()
                if blocked:
                    return True
                sleep(.03)
        return False

    def exercise_order(operation, write_first, case, criterion):
        identity = old.review_actor(database, "member")
        anchor = old.review_anchor(owner, PROJECT, ready, case_id=case, criterion=criterion)
        item = old.intake(tmp_path, admin, old.fact("open", anchor=anchor, assignee=identity[0]))["item_id"]
        locked, release = Event(), Event()
        blocker = []

        def gate(conn):
            blocker.append(conn.exec_driver_sql("SELECT pg_backend_pid()").scalar_one())
            locked.set()
            assert release.wait(timeout=8)

        def gated_write(conn, *args):
            if write_first:
                gate(conn)
            return write_action(conn, *args)

        def gated_logout(conn, token):
            revoke(conn, token)
            if not write_first:
                gate(conn)

        def disable():
            with database.begin() as conn:
                conn.execute(users.update().where(users.c.subject == identity[0]).values(is_active=False))
                if not write_first:
                    gate(conn)

        with monkeypatch.context() as scoped, ExitStack() as stack, ThreadPoolExecutor(2) as pool:
            writer = session(stack, api, identity)
            revoker = stack.enter_context(TestClient(api.app))
            revoker.cookies.update(writer.cookies)
            scoped.setattr(quality_workspace, "record_review_action", gated_write)
            scoped.setattr(auth_router.auth, "revoke_session", gated_logout)
            payload = mutation(anchor, "route", 0, destination="collect_evidence")

            def change_access():
                if operation == "logout":
                    assert revoker.post("/api/v1/auth/logout").status_code == 204
                else:
                    disable()

            def submit():
                return writer.post(route + item + "/actions", json=payload)

            first, second = (submit, change_access) if write_first else (change_access, submit)
            a = pool.submit(first)
            try:
                assert locked.wait(timeout=5)
                b = pool.submit(second)
                assert wait_for_blocked(blocker[0]), (operation, write_first)
            finally:
                release.set()
            a_result, b_result = a.result(timeout=10), b.result(timeout=10)
            result = a_result if write_first else b_result
            assert result.status_code == (200 if write_first else 401)
            assert submit().status_code == 401
        with database.connect() as conn:
            count = conn.scalar(select(func.count()).select_from(review_actions).filter_by(
                project_id=PROJECT, item_id=UUID(item),
            ))
            assert count == int(write_first)

    for operation, write_first, case, criterion in (
        ("logout", True, "income-two", CITATION),
        ("logout", False, "income", "amount"),
        ("disable", True, "profit", "refusal"),
        ("disable", False, "profit-two", "refusal"),
    ):
        exercise_order(operation, write_first, case, criterion)
