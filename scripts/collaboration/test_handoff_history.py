import json
from pathlib import Path
import tempfile
import unittest

import handoff_history as history


class HistoryTest(unittest.TestCase):
    def setUp(self):
        base = Path(__file__).resolve().parents[2] / ".tmp"
        base.mkdir(exist_ok=True)
        temp = tempfile.TemporaryDirectory(dir=base)
        self.addCleanup(temp.cleanup)
        self.home = Path(temp.name).resolve()
        self.store = self.home / "ledger"
        self.store.mkdir()
        self.projects = {self.home}

    def link(self, source, target, previous=None):
        data = dict(session_id=source, target_thread_id=target, phase="launched", predecessor=previous)
        (self.store / (source + ".json")).write_text(json.dumps(data), encoding="utf8")

    def log(self, sid, *rows, folder="sessions", cwd=None, identity=None):
        path = self.home / folder / f"rollout-2026-12-01T00-00-00-{sid}.jsonl"
        path.parent.mkdir(exist_ok=True)
        meta = dict(type="session_meta", payload=dict(id=identity or sid, cwd=str(cwd or self.home)))
        path.write_bytes(b"".join(json.dumps(r, ensure_ascii=False).encode() + b"\n" for r in (meta, *rows)))
        return path

    def find(self, **opts):
        return history.search(self.home, self.store, self.projects, "live", "原话", **opts)

    def test_live_target_and_migrated_ancestor(self):
        self.link("first", "middle")
        self.link("middle", "live", "first")
        self.log("live")
        self.log("middle")
        old = self.home / "old"
        self.log("first", dict(type="turn_context", payload=dict(turn_id="turn")),
                 dict(type="response_item", payload=dict(type="message", role="user", id="msg",
                                                          content=[dict(text="原话")])),
                 folder="archived_sessions", cwd=old)
        self.assertEqual(self.find()["issues"], [["first", "project mismatch"]])
        self.projects.add(old)
        result = self.find()
        self.assertEqual(result["scanned"], 3)
        hit, = result["hits"]
        self.assertEqual((hit["session"], hit["turn"], hit["item"], hit["line"]), ("first", "turn", "msg", 3))

    def test_roles_excerpt_limit_and_broken_row(self):
        user = dict(type="event_msg", payload=dict(type="user_message", message="原话 password=private " + "字"*500))
        path = self.log("live", user, user,
                        dict(type="response_item", payload=dict(type="message", role="assistant", content="原话回答")),
                        dict(type="response_item", payload=dict(type="custom_tool_call_output", output=[dict(text="原话工具")])))
        with path.open("ab") as f:
            f.write(b"{")
        report = self.find(limit=1)
        self.assertEqual(report["matched_rows"], 2)
        self.assertTrue(report["truncated"] and report["issues"])
        self.assertNotIn("private", str(report))
        self.assertLessEqual(len(report["hits"][0]["excerpt"]), 360)
        self.assertEqual(self.find(role="assistant")["hits"][0]["excerpt"], "原话回答")
        self.assertEqual(self.find(role="tool")["hits"][0]["excerpt"], "原话工具")

    def test_ambiguous_missing_and_wrong_session(self):
        self.assertEqual(self.find()["issues"], [["live", "missing"]])
        self.log("live", identity="other")
        self.assertEqual(self.find()["issues"], [["live", "session mismatch"]])
        self.log("live", folder="archived_sessions")
        self.assertEqual(self.find()["issues"], [["live", "multiple logs"]])

    def test_broken_or_cyclic_ledger(self):
        self.link("live", "next", "missing")
        with self.assertRaises(ValueError):
            self.find()
        self.link("live", "next", "next")
        self.link("next", "live", "live")
        with self.assertRaises(ValueError):
            self.find()
        self.link("other", "live")
        with self.assertRaises(ValueError):
            self.find()

    def test_compressed_archive_two_ids_multiple_frames_and_truncation(self):
        try:
            import zstandard
        except ImportError:
            self.skipTest("requires zstandard")
        raw = self.log("live", dict(type="event_msg", payload=dict(type="user_message", message="原话")),
                       folder="archived_sessions")
        data = raw.read_bytes()
        path = raw.with_name(raw.stem + "_other.jsonl.zst")
        raw.unlink()
        compress = zstandard.ZstdCompressor().compress
        path.write_bytes(compress(data[:30]) + compress(data[30:]))
        self.assertEqual(self.find()["hits"][0]["excerpt"], "原话")
        path.write_bytes(path.read_bytes()[:-1])
        self.assertTrue(self.find()["issues"])
