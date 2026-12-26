import json
import os
from pathlib import Path
import sqlite3
import tempfile
import unittest
from unittest.mock import patch
from uuid import uuid4

import handoff_archive as ar


class ArchiveTest(unittest.TestCase):
    def setUp(self):
        base = ar.ROOT / ".tmp"
        base.mkdir(exist_ok=True)
        tmp = tempfile.TemporaryDirectory(dir=base)
        self.addCleanup(tmp.cleanup)
        self.home = Path(tmp.name).resolve()
        self.sid = str(uuid4())
        self.path = self.home / (self.sid + ".json")
        self.path.write_text(json.dumps(dict(request="request", orca="old", turn="last", home=str(self.home))))
        (self.home / "codex.exe").touch()
        self.enterContext(patch.dict(os.environ, CODEX_THREAD_ID="new", ORCA_AGENT_SESSION_ID="now",
                                     CODEX_MANAGED_PACKAGE_ROOT=str(self.home)))
        self.enterContext(patch.object(ar, "verified", return_value="request"))
        self.status = self.enterContext(patch.object(ar, "agents", return_value={"now": {}}))
        self.archive = self.enterContext(patch.object(ar, "archive"))
        self.inspect = self.enterContext(patch.object(ar, "inspect_thread",
                                                     return_value=(False, "task_complete", "last")))

    def test_open_held_and_new_turn(self):
        for agents, state in [({"now": {}, "old": {}}, (False, "task_complete", "last")),
                              ({}, (False, "task_complete", "last")),
                              ({"now": {}}, (False, "task_started", "last")),
                              ({"now": {}}, (False, "task_complete", "reused"))]:
            self.status.return_value = agents
            self.inspect.return_value = state
            with self.assertRaises(ValueError):
                ar.process(self.path, self.home)
        self.archive.assert_not_called()

    def test_confirmed_and_reconciled(self):
        old = self.inspect.return_value
        done = (True, "task_complete", "last")
        self.inspect.side_effect = [old, old, done]
        ar.process(self.path, self.home)
        self.archive.assert_called_once()
        self.assertTrue(self.path.with_suffix(".archived").exists())

    def test_uncertain_response_checks_state_before_retry(self):
        self.archive.side_effect = OSError("rpc lost")
        with self.assertRaises(OSError):
            ar.process(self.path, self.home)
        self.assertTrue(self.path.exists())
        self.inspect.return_value = (True, "task_complete", "last")
        ar.process(self.path, self.home)
        self.archive.assert_called_once()

    def test_wrong_request(self):
        ar.verified.return_value = "other"
        with self.assertRaises(ValueError):
            ar.process(self.path, self.home)
        self.archive.assert_not_called()


class ThreadGuardTest(unittest.TestCase):
    def test_child_or_pinned(self):
        with tempfile.TemporaryDirectory(dir=ar.ROOT / ".tmp") as temp:
            home = Path(temp).resolve()
            log = home / "sessions" / "rollout-example.jsonl"
            log.parent.mkdir()
            meta = dict(id="example", cwd=str(ar.ROOT))
            log.write_text(json.dumps(dict(type="session_meta", payload=meta)) + "\n" +
                           json.dumps(dict(type="event_msg", payload=dict(type="task_complete", turn_id="last"))))
            db = sqlite3.connect(home / "state_5.sqlite")
            self.addCleanup(db.close)
            db.execute("CREATE TABLE threads(id, rollout_path, archived, is_pinned, thread_source, agent_role, originator, attached_thread_parent_id)")
            db.execute("CREATE TABLE thread_spawn_edges(parent_thread_id, child_thread_id)")
            db.execute("INSERT INTO threads VALUES ('example', ?, 0, 0, 'user', NULL, 'orca_desktop', NULL)", (str(log),))
            db.commit()
            self.assertEqual(ar.inspect_thread(home, "example"), (False, "task_complete", "last"))
            db.execute("INSERT INTO thread_spawn_edges VALUES ('example', 'child')")
            db.commit()
            with self.assertRaises(ValueError):
                ar.inspect_thread(home, "example")
            db.execute("DELETE FROM thread_spawn_edges")
            db.execute("UPDATE threads SET is_pinned=1")
            db.commit()
            db.close()
            with self.assertRaises(ValueError):
                ar.inspect_thread(home, "example")
