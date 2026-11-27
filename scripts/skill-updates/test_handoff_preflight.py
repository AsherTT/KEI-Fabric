"""Regression checks for project-scoped, read-only hook review."""

import copy
import json
import os
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[1]
FIXTURES = ROOT / ".tmp" / "handoff-preflight-tests"
sys.path.insert(0, str(HERE / "context-handoff"))
import check_hooks as doctor


class HookReview(unittest.TestCase):
    def setUp(self):
        FIXTURES.mkdir(parents=True, exist_ok=True)
        self.temp = tempfile.TemporaryDirectory(dir=FIXTURES)
        self.addCleanup(self.temp.cleanup)
        self.project = Path(self.temp.name).resolve() / "项目"
        self.file = self.project / ".codex" / "hooks.json"
        self.file.parent.mkdir(parents=True)
        self.cfg = self.project.parent / "config.toml"
        self.capacity = "pwsh -NoProfile -File ./scripts/hook.ps1 capacity"
        self.declared = {}
        self.records = {}
        for event, label in doctor.EVENTS.items():
            handlers = [
                {
                    "type": "command",
                    "command": self.capacity,
                    "timeout": 5,
                    "additionalContextLimit": 700,
                }
            ]
            group = {"hooks": handlers}
            if event == "SessionStart":
                handlers.insert(
                    0,
                    {
                        "type": "command",
                        "command": self.capacity.replace("capacity", "context"),
                    },
                )
                group["matcher"] = "startup|resume|compact"
            elif event == "PreCompact":
                group["matcher"] = "auto"
            self.declared[event] = [group]
            for j, handler in enumerate(handlers):
                key = f"{self.file}:{label}:0:{j}"
                self.records[key] = {
                    "trusted_hash": doctor.declaration_hash(
                        event, group.get("matcher"), handler, os.name == "nt"
                    )
                }
        self.save()

    def save(self, *, records=None, trust="trusted", extra=""):
        self.file.write_text(json.dumps({"hooks": self.declared}), encoding="utf8")
        lines = [
            extra,
            f"[projects.{json.dumps(str(self.project), ensure_ascii=False)}]",
            f'trust_level = "{trust}"',
        ]
        for k, v in (self.records if records is None else records).items():
            lines.append(f"[hooks.state.{json.dumps(k, ensure_ascii=False)}]")
            for n, value in v.items():
                lines.append(f"{n} = {json.dumps(value)}")
        self.cfg.write_text("\n".join(lines), encoding="utf8")

    def read(self):
        return doctor.preflight(self.project, self.cfg)

    def cli(self, *args):
        script = ROOT / ".agents/skills/context-handoff/scripts/check_hooks.py"
        return subprocess.run(
            [
                sys.executable,
                "-B",
                str(script),
                "--project",
                str(self.project),
                "--host-config",
                str(self.cfg),
                *args,
            ],
            capture_output=True,
            encoding="utf8",
            env={**os.environ, "PYTHONIOENCODING": "utf-8"},
            check=False,
        )

    def test_project_trust_without_handler_reviews(self):
        self.save(records={})
        before = self.cfg.read_bytes()
        result = self.read()
        self.assertEqual("trusted", result["project_trust_record"])
        self.assertEqual(
            ["needs_review"] * 4, [h["review"] for h in result["handlers"]]
        )
        self.assertEqual(self.cli("--session", "test-session").returncode, 1)
        self.assertEqual(before, self.cfg.read_bytes())
        self.assertFalse((self.project / ".tmp").exists())

    def test_sibling_project_keys_are_ignored(self):
        self.save(
            records={k.replace("项目", "其他项目"): v for k, v in self.records.items()}
        )
        self.assertEqual("attention", self.read()["result"])

    def test_exact_fingerprints_and_separate_automatic_evidence(self):
        current = self.read()
        self.assertEqual("definitions_match", current["result"])
        self.assertEqual("not_established_by_preflight", current["automatic_execution"])
        self.assertEqual(0, self.cli().returncode)
        self.assertEqual(
            "sha256:53bc760cfffbada1c43626dde0dc3717f44c9509b56566233af04eafb6a262cc",
            self.records[f"{self.file}:post_tool_use:0:0"]["trusted_hash"],
        )

    def test_unrelated_session_start_cannot_substitute_for_capacity(self):
        del self.records[f"{self.file}:session_start:0:1"]
        self.save()
        self.assertIn("SessionStart:needs_review", self.read()["issues"])
        del self.records[f"{self.file}:session_start:0:0"]
        self.records[f"{self.file}:session_start:0:1"] = {
            "trusted_hash": doctor.declaration_hash(
                "SessionStart",
                "startup|resume|compact",
                self.declared["SessionStart"][0]["hooks"][1],
                os.name == "nt",
            )
        }
        self.save()
        self.assertEqual("definitions_match", self.read()["result"])

    def test_changed_definition_and_disabled_handler_are_distinct(self):
        self.declared["PreCompact"][0]["hooks"][0]["timeout"] = 12
        self.records[f"{self.file}:post_tool_use:0:0"]["enabled"] = False
        self.save()
        issues = self.read()["issues"]
        self.assertIn("PreCompact:definition_changed", issues)
        self.assertIn("PostToolUse:disabled", issues)

    def test_missing_capacity_route_and_scoped_matcher(self):
        self.declared.pop("PostToolUse")
        self.declared["PreCompact"][0]["matcher"] = "manual"
        self.save()
        self.assertEqual(
            set(self.read()["issues"]),
            {"PostToolUse:missing_handler", "PreCompact:selective_matcher"},
        )

    def test_globally_disabled_or_untrusted_project(self):
        self.save(trust="untrusted", extra="[features]\nhooks=false")
        self.assertEqual(
            set(self.read()["issues"]), {"project_untrusted", "hooks_feature_disabled"}
        )

    def test_manual_handoff_receipt_does_not_prove_hook_execution(self):
        folder = self.project / ".agents"
        folder.mkdir()
        (folder / "handoff.json").write_text(
            json.dumps({"store": ".tmp/ledger"}), encoding="utf8"
        )
        store = self.project / ".tmp/ledger"
        packet = store / "packets/parent-test"
        packet.mkdir(parents=True)
        (store / "parent-test.json").write_text(
            json.dumps(
                {
                    "session_id": "parent-test",
                    "phase": "launched",
                    "target_thread_id": "next-test",
                    "request_id": "request-1",
                }
            ),
            encoding="utf8",
        )
        receipt = {
            "sourceThreadId": "parent-test",
            "targetThreadId": "next-test",
            "request_id": "request-1",
            "verify": {"verified": True, "session_id": "parent-test"},
        }
        cases = [
            ({}, True),
            ({"verify": True}, True),
            ({"verify": False}, False),
            ({"verify": 1}, False),
            ({"verify": "true"}, False),
            ({"verify": True, "sourceThreadId": "other"}, False),
            ({"verify": True, "targetThreadId": "other"}, False),
            ({"verify": True, "request_id": "other"}, False),
            ({"verify": {"verified": True, "session_id": "other"}}, False),
            ({"verify": {"verified": 1, "session_id": "parent-test"}}, False),
        ]
        receipt_file = packet / "successor-receipt.json"
        for overrides, matched in cases:
            with self.subTest(overrides=overrides):
                receipt_file.write_text(
                    json.dumps({**receipt, **overrides}), encoding="utf8"
                )
                run = self.cli("--session", "parent-test")
                result = json.loads(run.stdout)
                self.assertEqual(0, run.returncode, result)
                self.assertIs(result["session"]["matched_successor_receipt"], matched)
                self.assertIsNone(result["session"]["recorded_trigger"])
                self.assertEqual(
                    "not_established_by_preflight", result["automatic_execution"]
                )

    def test_unsupported_or_unreadable_config_is_not_a_pass(self):
        self.declared["PreCompact"][0]["hooks"][0]["newField"] = "untested"
        self.save()
        self.assertIn("PreCompact:unknown_definition", self.read()["issues"])
        self.cfg.write_text("bad=secret_SENTINEL", encoding="utf8")
        run = self.cli()
        self.assertEqual(2, run.returncode)
        self.assertNotIn("secret_SENTINEL", run.stdout + run.stderr)
        self.cfg.unlink()
        self.assertEqual("unknown", json.loads(self.cli().stdout)["result"])

    def test_custom_named_wrapper(self):
        h = self.declared["PostToolUse"][0]["hooks"][0]
        win = copy.copy(h)
        win["commandWindows"] = "pwsh different.ps1 capacity"
        self.assertNotEqual(
            doctor.declaration_hash("PostToolUse", None, h, True),
            doctor.declaration_hash("PostToolUse", None, win, True),
        )
        self.assertEqual(
            doctor.declaration_hash("PostToolUse", None, h, False),
            doctor.declaration_hash("PostToolUse", None, win, False),
        )
        self.assertTrue(doctor.monitors_capacity("run-my-watcher", "run-my-watcher"))


if __name__ == "__main__":
    unittest.main(verbosity=2)
