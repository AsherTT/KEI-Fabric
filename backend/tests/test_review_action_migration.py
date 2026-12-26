"""Test the 0028/0029 transition with registered facts and concurrent database writes."""

from concurrent.futures import ThreadPoolExecutor
from contextlib import ExitStack
from pathlib import Path
from threading import Event
from time import monotonic, sleep
from uuid import UUID

import pytest
import test_review_actions as web
import test_review_facts as old
from alembic import command
from alembic.config import Config
from alembic.operations import Operations
from test_experiments import PROJECT, SUBJECT, migrate
from test_project_overview import make_four, publish_four
from test_run_queue import enrollment
from test_scenario_comparisons import local_call
from test_scenario_downgrade import alembic, stored_rows

from kei_hub.modules.projects import enroll
from kei_hub.modules.review_actions import RouteReview, record_review_action

api = old.api
database = old.database
OLD = "0028_review_facts"
HEAD = "0029_review_actions"
SOURCE = "evaluation_review_facts"
EVENTS = "evaluation_review_actions"


@pytest.fixture
def old_review_data(api, database, tmp_path):
    migrate("downgrade", OLD)
    enroll(database, enrollment(PROJECT, SUBJECT, "v2"))
    owner = old.review_actor(database, "admin")
    member = old.review_actor(database, "member")
    call = local_call({"owner": api})
    state = publish_four(call, PROJECT)
    _, comparison, _ = make_four(call, state, "migration-source")
    anchor = old.review_anchor(call, PROJECT, comparison)
    old.intake(tmp_path, owner, old.fact("connect"))
    opened = old.fact("open", anchor=anchor, assignee=member[0])
    item = old.intake(tmp_path, owner, opened)["item_id"]
    return member, owner, opened, item, anchor, state[0]


def version(engine):
    with engine.connect() as conn:
        return conn.exec_driver_sql("SELECT version_num FROM alembic_version").scalar_one()


def awaiting_migration_lock(engine):
    until = monotonic() + 10
    with engine.connect() as conn:
        while monotonic() < until:
            if conn.exec_driver_sql("""
                SELECT EXISTS (SELECT 1 FROM pg_locks
                WHERE relation = to_regclass('evaluation_review_actions')
                  AND mode = 'AccessExclusiveLock' AND NOT granted)
            """).scalar_one():
                return
            sleep(.05)
    pytest.fail("Migration never reached the real PostgreSQL lock wait")


def test_upgrade_preserves_review_facts_and_gate_matches_actual_structure(api, database, old_review_data, tmp_path):
    member, owner, opened, item, anchor, base = old_review_data
    url = base + "/quality/reviews/" + item
    previous = stored_rows(database, SOURCE)
    old_projection = api.get(base + "/overview/reviews/" + item).content
    with ExitStack() as stack:
        client = web.session(stack, api, member)
        assert client.get(url).json()["actions_available"] is False
        action = web.mutation(anchor, "route", 0, destination="collect_evidence")
        assert client.post(url + "/actions", json=action).json()["code"] == "REVIEW_ACTIONS_UNAVAILABLE"
        assert version(database) == OLD
        migrate("upgrade", HEAD)
        assert stored_rows(database, SOURCE) == previous
        assert client.get(url).json()["actions_available"] is True
        assert api.get(base + "/overview/reviews/" + item).content == old_projection
        assert old.intake(tmp_path, owner, opened)["replayed"] is True
        with database.begin() as conn:
            conn.exec_driver_sql("ALTER TABLE evaluation_review_actions DROP CONSTRAINT ck_review_action_shape")
        assert client.post(url + "/actions", json=action).json()["code"] == "QUALITY_INTEGRITY_ERROR"
        assert api.get(base + "/overview/reviews/" + item).content == old_projection
        migrate("downgrade", OLD)
        migrate("upgrade", HEAD)
        assert version(database) == HEAD and stored_rows(database, SOURCE)[SOURCE] == previous[SOURCE]
        assert stored_rows(database, EVENTS)[EVENTS] == []


@pytest.mark.parametrize("commit", [False, True], ids=["aborted-write", "committed-write"])
def test_empty_downgrade_orders_with_an_inflight_review_action(database, old_review_data, commit):
    member, _, _, item, anchor, _ = old_review_data
    migrate("upgrade", HEAD)
    previous = stored_rows(database, SOURCE)
    body = RouteReview.model_validate(web.mutation(anchor, "route", 0, destination="collect_evidence"))
    with database.connect() as writer, ThreadPoolExecutor(1) as pool:
        transaction = writer.begin()
        record_review_action(writer, member[0], PROJECT, UUID(item), body)
        result = pool.submit(alembic, "downgrade", OLD)
        try:
            awaiting_migration_lock(database)
        finally:
            if commit:
                transaction.commit()
            else:
                transaction.rollback()
        completed = result.result(timeout=15)
    assert stored_rows(database, SOURCE) == previous
    if commit:
        assert completed.returncode != 0 and "Review actions exist" in completed.stderr
        assert version(database) == HEAD and len(stored_rows(database, EVENTS)[EVENTS]) == 1
    else:
        assert completed.returncode == 0 and version(database) == OLD
        migrate("upgrade", HEAD)
        assert stored_rows(database, EVENTS)[EVENTS] == []


def test_fixed_snapshot_downgrade_is_refused(database, old_review_data, monkeypatch):
    from sqlalchemy.engine import make_url

    from kei_hub.api.projects import DB_URL

    migrate("upgrade", HEAD)
    url = make_url(database.url)
    options = url.query["options"] + " -cdefault_transaction_isolation=repeatable\\ read"
    monkeypatch.setenv(DB_URL, url.update_query_dict({"options": options}).render_as_string(hide_password=False))
    result = alembic("downgrade", OLD)
    assert result.returncode != 0 and "fixed-snapshot transaction" in result.stderr
    assert version(database) == HEAD and stored_rows(database, EVENTS)[EVENTS] == []


def test_migration_wins_before_a_web_opinion_can_write(api, database, old_review_data, monkeypatch):
    member, _, _, item, anchor, base = old_review_data
    migrate("upgrade", HEAD)
    previous = stored_rows(database, SOURCE)
    locked, allow_drop = Event(), Event()
    drop = Operations.drop_table

    def gated_drop(operations, table_name, *args, **kwargs):
        if table_name == EVENTS:
            locked.set()
            assert allow_drop.wait(timeout=7)
        return drop(operations, table_name, *args, **kwargs)

    monkeypatch.setattr(Operations, "drop_table", gated_drop)
    config = Config(Path(__file__).resolve().parents[1] / "alembic.ini")
    with ExitStack() as stack, ThreadPoolExecutor(2) as pool:
        client = web.session(stack, api, member)
        migration = pool.submit(command.downgrade, config, OLD)
        try:
            assert locked.wait(timeout=8)
            writer = pool.submit(client.post, base + "/quality/reviews/" + item + "/actions",
                                 json=web.mutation(anchor, "opinion", 0, outcome="fail"))
            until = monotonic() + 2
            waiting = False
            with database.connect() as conn:
                while monotonic() < until:
                    waiting = conn.exec_driver_sql("""
                        SELECT EXISTS (SELECT 1 FROM pg_locks
                        WHERE relation = to_regclass('evaluation_review_actions')
                          AND mode = 'RowExclusiveLock' AND NOT granted)
                    """).scalar_one()
                    if waiting:
                        break
                    sleep(.05)
            assert waiting
        finally:
            allow_drop.set()
        migration.result(timeout=10)
        assert writer.result(timeout=10).status_code == 503
    assert version(database) == OLD and stored_rows(database, SOURCE) == previous
