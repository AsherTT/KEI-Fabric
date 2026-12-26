"""Behavioural checks in E-drive Git fixtures; never import product test fixtures."""

from __future__ import annotations

import copy
import json
import os
import shutil
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import patch

import runtime as app

REPO = Path(__file__).resolve().parents[2]
TEMP = REPO / ".tmp/collaboration-tests"
TEMP.mkdir(parents=True, exist_ok=True)


class Behaviour(unittest.TestCase):
    def setUp(self):
        self.temporary = tempfile.TemporaryDirectory(prefix="场景 ", dir=TEMP)
        self.root = Path(self.temporary.name).resolve()
        self.addCleanup(self.temporary.cleanup)
        self.git("init", "-q", "-b", "fixture")
        self.git(
            "-c",
            "user.name=Fixture",
            "-c",
            "user.email=fixture@invalid.example",
            "commit",
            "-q",
            "--allow-empty",
            "-m",
            "fixture",
        )
        head = self.git("rev-parse", "HEAD").strip()
        self.write("source.py", "RESULT = 1\n")  # intentionally untracked
        self.write("spec.md", "# 范围\n")
        self.write("handoff.md", "# 待测\n")
        self.write("run.log", "fixture command exited 0\n")
        self.write(
            "manifest.json",
            {
                "files": [
                    {"path": "source.py", "sha256": app.digest(self.root / "source.py")}
                ]
            },
        )
        actors = {}
        for name, family in (
            ("developer", "gpt"),
            ("tester", "glm"),
            ("reviewer", "gpt"),
            ("ds", "deepseek"),
            ("child", "gpt"),
        ):
            self.write(
                name + "-identity.json",
                {
                    "actor": name,
                    "session_id": "session-" + name,
                    "model_family": family,
                    "source": "host_record",
                    "evidence": self.ref("run.log"),
                },
            )
            actors[name] = {
                "model_family": family,
                "session_id": "session-" + name,
                "identity": "human_reviewed",
                "identity_evidence": self.ref(name + "-identity.json"),
            }
        self.raw = {
            "schema_version": 1,
            "state_revision": 1,
            "branch": "fixture",
            "head": head,
            "actors": actors,
            "tasks": [
                {
                    "stage": "S0.1",
                    "title": "隔离场景",
                    "state": "awaiting_glm",
                    "spec": self.ref("spec.md"),
                    "handoff": "handoff.md",
                    "candidate_id": "candidate-01",
                    "base": head,
                    "head": head,
                    "implementation": self.ref("manifest.json"),
                    "developers": ["developer"],
                    "required_checks": ["normal", "recovery"],
                    "next_action": "由 GLM 独立验收",
                }
            ],
            "milestones": [],
        }
        self.save(self.raw)

    def git(self, *args):
        return subprocess.run(
            ["git", *args], cwd=self.root, check=True, capture_output=True, text=True
        ).stdout

    def write(self, name, value):
        path = self.root / name
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(
            json.dumps(value, ensure_ascii=False, indent=2) + "\n"
            if not isinstance(value, str)
            else value,
            encoding="utf-8",
        )

    def ref(self, name):
        return {"path": name, "sha256": app.digest(self.root / name)}

    def save(self, raw):
        self.write(app.STATE, raw)
        state = app.State.model_validate(raw)
        self.write(app.PAGE, app.render(state))
        self.write(app.SCHEMA, app.State.model_json_schema())

    def passed(self, raw=None):
        raw = copy.deepcopy(raw or self.raw)
        task = raw["tasks"][0]
        self.write(
            "test-receipt.json",
            {
                "candidate_sha256": task["implementation"]["sha256"],
                "actor": "tester",
                "session_id": "session-tester",
                "checks": {"normal": 0, "recovery": 0},
                "evidence": [self.ref("run.log")],
            },
        )
        task["test"] = {
            "status": "passed",
            "actor": "tester",
            "receipt": self.ref("test-receipt.json"),
        }
        return raw

    def accepted(self):
        raw = self.passed()
        task = raw["tasks"][0]
        self.write(
            "review.json",
            {
                "candidate_sha256": task["implementation"]["sha256"],
                "actor": "reviewer",
                "session_id": "session-reviewer",
                "test_receipt_sha256": task["test"]["receipt"]["sha256"],
                "verdict": "passed",
                "evidence": [self.ref("run.log")],
            },
        )
        task["review"] = {
            "status": "passed",
            "actor": "reviewer",
            "receipt": self.ref("review.json"),
        }
        task["state"] = "accepted"
        return raw

    def validate(self, raw):
        app.validate(self.root, app.State.model_validate(raw))

    def command(self, *args, stdin=None, root=None):
        return subprocess.run(
            [
                sys.executable,
                "-X",
                "utf8",
                "-B",
                str(Path(app.__file__).resolve()),
                "--root",
                str(root or self.root),
                *args,
            ],
            check=False,
            input=stdin,
            capture_output=True,
            text=True,
            encoding="utf-8",
            env=os.environ.copy(),
        )

    def test_context_and_check(self):
        result = self.command("context")
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertIn("S0.1 awaiting_glm", result.stdout)
        self.assertIn("glm:not run", result.stdout)
        self.assertLess(len(result.stdout), 4500)
        self.assertEqual(self.command("check").returncode, 0)

    def test_rebaseline_requires_the_reviewed_authorization_digest(self):
        self.write("authorization.json", {"scope": "isolated-copy"})
        before = (self.root / app.STATE).read_bytes()
        refused = self.command(
            "rebaseline", "--authorization", "authorization.json",
            "--authorization-sha256", "0" * 64,
        )
        self.assertEqual(refused.returncode, 1)
        self.assertIn("衔接摘要不符", refused.stderr)
        self.assertEqual((self.root / app.STATE).read_bytes(), before)
        self.assertFalse((self.root / app.HISTORY).exists())

    def test_rebaseline_reference_cannot_be_changed_by_update(self):
        active = app.State.model_validate(self.raw)
        active.rebaseline = app.Ref(path="record.json", sha256="a" * 64)
        (self.root / app.STATE).write_bytes(app.state_bytes(active))
        proposal = active.model_copy(update={"state_revision": 2, "rebaseline": None})
        with self.assertRaisesRegex(app.GateError, "不能改写 Git 基线或历史验收决定"):
            app.update(self.root, proposal, 1)
        self.assertEqual((self.root / app.STATE).read_bytes(), app.state_bytes(active))

    def archived_bridge(self, *, complete=True):
        self.git("branch", "-m", "dev-new")
        self.raw["branch"] = "dev-new"
        self.save(self.raw)
        before_state = (self.root / app.STATE).read_bytes()
        before_page = (self.root / app.PAGE).read_bytes()
        source = app.State.model_validate(self.raw)
        source.tasks[0].stage = "S4.5"
        sources = {name: b"synthetic behaviour fixture" for name in app.BRIDGE_FILES}
        sources["r98.json"], sources["r311.json"] = before_state, app.state_bytes(source)
        sources["r311.md"] = app.render(source).encode()
        source_index = app.json_bytes({
            "backend_head": source.head, "workspace_origin": source.head,
            "frontend_sha256": {}, "changed_operations": [],
            "files": {name: app.sha256(data) for name, data in sources.items()},
        })
        staged = self.root / "bridge-authorization.json"
        handoff = self.ref("handoff.md")
        approval = {
            "scope": "isolated-copy", "purpose": "validation", "checkout": str(self.root),
            "git_dir": str(self.root / ".git"), "common_dir": str(self.root / ".git"),
            "coordinator": "fixture", "task": "fixture", "dispatch": "fixture", "operator": "fixture",
            "branch": "dev-new", "head": source.head, "revision": 1, "candidate": "fixture-bridge",
            "state_sha256": app.sha256(before_state), "page_sha256": app.sha256(before_page),
            "evidence": {"path": "unused-source-index.json", "sha256": app.sha256(source_index)},
            "handoff": handoff,
        }
        authorization = app.json_bytes(approval)
        staged.write_bytes(authorization)
        execution = app.sha256(authorization)
        prefix = f"{app.HISTORY}/rebaseline-{execution}"
        (self.root / prefix).mkdir(parents=True)
        sources.update({
            "authorization.json": authorization, "evidence.json": source_index, "before-page.md": before_page,
            "new-handoff.md": (self.root / handoff["path"]).read_bytes(),
        })
        for name, data in sources.items():
            (self.root / prefix / name).write_bytes(data)
        record = f"{prefix}/record.json"
        self.write(record, {
            "scope": approval["scope"], "purpose": approval["purpose"],
            "execution_id": execution, "initial_revision": 2, "candidate": approval["candidate"],
            "target": {"branch": "dev-new", "head": self.raw["head"], "revision": 1},
            "source": {"branch": source.branch, "head": source.head, "revision": 1, "origin": "uncommitted"},
            "files": {name: app.digest(self.root / prefix / name) for name in app.ARCHIVE_FILES},
        })
        binding = app.Ref.model_validate(self.ref(record))
        proposal = app.continued_state(SimpleNamespace(**{**approval, "handoff": app.Ref(**handoff)}), source, binding)
        updated = app.state_bytes(proposal)
        page = app.render(proposal).encode()
        receipt = {
            "execution_id": execution, "phase": "applied", "record": binding.model_dump(),
            "before": {"state": app.sha256(before_state), "page": app.sha256(before_page)},
            "after": {"state": app.sha256(updated), "page": app.sha256(page)},
        }
        (self.root / app.STATE).write_bytes(updated)
        if complete:
            (self.root / app.PAGE).write_bytes(page)
            (self.root / prefix / "applied.json").write_bytes(app.json_bytes(receipt))
        return self.root / prefix, receipt

    def bridge_snapshot(self, root, archive):
        paths = [root / app.STATE, root / app.PAGE, *sorted(archive.iterdir())]
        return {path.name: path.read_bytes() for path in paths}

    def bridge_commands(self, root):
        proposal = app.State.model_validate(app.json_read(root / app.STATE))
        prior = proposal.state_revision
        proposal.state_revision += 1
        filename = root / "proposal.json"
        filename.write_bytes(app.state_bytes(proposal))
        args = ("--proposal", str(filename), "--expected-revision", str(prior))
        return (
            (("context",), None), (("check",), None),
            (("hook",), '{"hook_event_name":"SessionStart"}'),
            (("render",), None), (("render", "--write"), None),
            (("update", *args), None), (("advance", *args), None),
        )

    def test_rebaseline_checks_archive_bytes(self):
        archive, _ = self.archived_bridge()
        self.assertEqual(self.command("check").returncode, 0)
        (archive / "r311.md").write_bytes(b"modified")
        result = self.command("check")
        self.assertEqual(result.returncode, 1)
        self.assertIn("衔接摘要不符：r311.md", result.stderr)

    def test_rebaseline_copied_activity_cannot_be_opened_in_another_checkout(self):
        archive, _ = self.archived_bridge()
        with tempfile.TemporaryDirectory(prefix="clone ", dir=self.root.parent) as folder:
            other = Path(folder)
            subprocess.run(["git", "clone", "--no-local", str(self.root), str(other)], check=True,
                           capture_output=True)
            for name in ("docs", "spec.md", "handoff.md", "source.py", "manifest.json"):
                path = self.root / name
                if path.is_dir():
                    shutil.copytree(path, other / name)
                else:
                    shutil.copyfile(path, other / name)
            copy = other / archive.relative_to(self.root)
            before = self.bridge_snapshot(other, copy)
            for args, event in self.bridge_commands(other):
                with self.subTest(entry=args[0]):
                    result = self.command(*args, stdin=event, root=other)
                    self.assertEqual(result.returncode, 1, result.stdout + result.stderr)
                    self.assertEqual(result.stdout, "")
                    self.assertEqual(self.bridge_snapshot(other, copy), before)

    def test_rebaseline_incomplete_application_blocks_activity_and_update(self):
        archive, _ = self.archived_bridge(complete=False)
        before = self.bridge_snapshot(self.root, archive)
        for args, event in self.bridge_commands(self.root):
            with self.subTest(entry=args[0], write="--write" in args):
                result = self.command(*args, stdin=event)
                self.assertEqual(result.returncode, 1, result.stdout + result.stderr)
                self.assertEqual(result.stdout, "")
                self.assertEqual(self.bridge_snapshot(self.root, archive), before)

    def test_rebaseline_incomplete_rollback_blocks_activity(self):
        archive, applied = self.archived_bridge()
        (archive / "rollback-start.json").write_bytes(app.json_bytes({
            "execution_id": applied["execution_id"],
            "applied_sha256": app.digest(archive / "applied.json"),
        }))
        before = self.bridge_snapshot(self.root, archive)
        for args, event in self.bridge_commands(self.root):
            with self.subTest(entry=args[0], write="--write" in args):
                result = self.command(*args, stdin=event)
                self.assertEqual(result.returncode, 1, result.stdout + result.stderr)
                self.assertEqual(result.stdout, "")
                self.assertEqual(self.bridge_snapshot(self.root, archive), before)

    def test_unknown_schema_rejected(self):
        self.raw["schema_version"] = 2
        self.write(app.STATE, self.raw)
        self.assertNotEqual(self.command("context").returncode, 0)

    def test_untracked_implementation_is_checked(self):
        self.assertIn(
            "source.py", self.git("ls-files", "--others", "--exclude-standard")
        )
        self.validate(self.raw)
        self.write("source.py", "RESULT = 2\n")
        with self.assertRaisesRegex(app.GateError, "实现漂移"):
            self.validate(self.raw)

    def test_evidence_addition_does_not_change_candidate(self):
        original = self.raw["tasks"][0]["implementation"]
        self.write("new-report.md", "# 新报告\n")
        self.validate(self.raw)
        self.assertEqual(original, self.raw["tasks"][0]["implementation"])

    def test_missing_evidence_rejects_and_does_not_write(self):
        proposal = self.accepted()
        proposal["state_revision"] = 2
        original = (self.root / app.STATE).read_bytes()
        (self.root / "run.log").unlink()
        with self.assertRaises(app.GateError):
            app.update(self.root, app.State.model_validate(proposal), 1)
        self.assertEqual(original, (self.root / app.STATE).read_bytes())

    def test_old_candidate_receipt_rejected(self):
        raw = self.passed()
        receipt = app.json_read(self.root / "test-receipt.json")
        receipt["candidate_sha256"] = "0" * 64
        self.write("test-receipt.json", receipt)
        raw["tasks"][0]["test"]["receipt"] = self.ref("test-receipt.json")
        with self.assertRaisesRegex(app.GateError, "候选身份"):
            self.validate(raw)

    def test_developer_cannot_be_tester(self):
        raw = self.passed()
        raw["tasks"][0]["developers"].append("tester")
        with self.assertRaisesRegex(app.GateError, "独立验收栏"):
            self.validate(raw)

    def test_same_model_child_cannot_replace_glm(self):
        raw = self.passed()
        receipt = app.json_read(self.root / "test-receipt.json")
        receipt.update(actor="child", session_id="session-child")
        self.write("test-receipt.json", receipt)
        raw["tasks"][0]["test"].update(
            actor="child", receipt=self.ref("test-receipt.json")
        )
        with self.assertRaisesRegex(app.GateError, "同模型"):
            self.validate(raw)

    def test_declared_role_without_verified_identity_rejected(self):
        raw = self.passed()
        raw["actors"]["tester"]["identity"] = "unverified"
        with self.assertRaisesRegex(app.GateError, "身份尚未"):
            self.validate(raw)

    def test_identity_proof_for_other_session_rejected(self):
        raw = self.passed()
        proof = app.json_read(self.root / "tester-identity.json")
        proof["session_id"] = "unrelated"
        self.write("tester-identity.json", proof)
        raw["actors"]["tester"]["identity_evidence"] = self.ref("tester-identity.json")
        with self.assertRaisesRegex(app.GateError, "身份核实记录"):
            self.validate(raw)

    def accepted_from_host(self):
        raw = self.accepted()
        task = raw["tasks"][0]
        for actor, role, model, host, filename, turn in (
            ("tester", "test", "GLM-5.3-Flash", "dsh", "test-receipt.json", "9"),
            ("reviewer", "review", "gpt-6.2-sol", "codex", "review.json", "turn-10"),
        ):
            native = actor + "-native.json"
            self.write(
                native,
                {
                    "host": host,
                    "session_id": raw["actors"][actor]["session_id"],
                    "model": model,
                    "turn_id": turn,
                    "log_sha256": "a" * 64,
                },
            )
            proof = app.json_read(self.root / (actor + "-identity.json"))
            proof["evidence"] = self.ref(native)
            self.write(actor + "-identity.json", proof)
            raw["actors"][actor].update(
                identity="host_verified",
                identity_evidence=self.ref(actor + "-identity.json"),
            )
            receipt = app.json_read(self.root / filename)
            receipt["turn_id"] = turn
            if role == "review":
                receipt["test_receipt_sha256"] = task["test"]["receipt"]["sha256"]
            self.write(filename, receipt)
            task[role]["receipt"] = self.ref(filename)
        return raw

    def test_native_host_identity_can_register_independent_and_final_receipts(self):
        self.validate(self.accepted_from_host())

    def test_native_host_identity_rejects_wrong_host_model_session_or_turn(self):
        for field, value, message in (
            ("host", "codex", "原生身份记录"),
            ("model", "gpt-6.2-sol", "原生身份记录"),
            ("session_id", "another-session", "原生身份记录"),
            ("turn_id", "10", "原生轮次"),
        ):
            with self.subTest(field=field):
                raw = self.accepted_from_host()
                native = app.json_read(self.root / "tester-native.json")
                native[field] = value
                self.write("tester-native.json", native)
                proof = app.json_read(self.root / "tester-identity.json")
                proof["evidence"] = self.ref("tester-native.json")
                self.write("tester-identity.json", proof)
                raw["actors"]["tester"]["identity_evidence"] = self.ref(
                    "tester-identity.json"
                )
                with self.assertRaisesRegex(app.GateError, message):
                    self.validate(raw)

    def test_native_host_identity_cannot_use_only_user_confirmation(self):
        raw = self.accepted_from_host()
        proof = app.json_read(self.root / "tester-identity.json")
        proof["source"] = "user_confirmation"
        self.write("tester-identity.json", proof)
        raw["actors"]["tester"]["identity_evidence"] = self.ref("tester-identity.json")
        with self.assertRaisesRegex(app.GateError, "原生宿主"):
            self.validate(raw)

    def test_incomplete_check_matrix_rejected(self):
        for checks in (
            {"normal": 0},
            {"normal": 0, "recovery": 1},
            {"normal": 0, "recovery": False},
        ):
            raw = self.passed()
            receipt = app.json_read(self.root / "test-receipt.json")
            receipt["checks"] = checks
            self.write("test-receipt.json", receipt)
            raw["tasks"][0]["test"]["receipt"] = self.ref("test-receipt.json")
            with self.assertRaisesRegex(app.GateError, "必测链路"):
                self.validate(raw)

    def test_blocked_and_not_run_remain_distinct(self):
        self.validate(self.raw)
        self.raw["tasks"][0]["test"] = {
            "status": "blocked",
            "reason": "fixture service unavailable",
            "receipt": self.ref("run.log"),
        }
        self.validate(self.raw)
        self.assertEqual(
            app.State.model_validate(self.raw).tasks[0].test.status, "blocked"
        )
        del self.raw["tasks"][0]["test"]["receipt"]
        with self.assertRaisesRegex(app.GateError, "blocked"):
            self.validate(self.raw)

    def test_not_run_or_blocked_cannot_be_accepted(self):
        for status in ("not run", "blocked", "failed"):
            raw = copy.deepcopy(self.raw)
            raw["tasks"][0].update(
                state="accepted",
                test={
                    "status": status,
                    "reason": "fixture",
                    "receipt": self.ref("run.log"),
                },
            )
            with self.assertRaises(app.GateError):
                self.validate(raw)

    def test_final_review_required(self):
        raw = self.passed()
        raw["tasks"][0]["state"] = "accepted"
        with self.assertRaisesRegex(app.GateError, "最终技术复核"):
            self.validate(raw)

    def test_accepted_requires_binding_to_test_receipt(self):
        raw = self.accepted()
        receipt = app.json_read(self.root / "review.json")
        receipt["test_receipt_sha256"] = "0" * 64
        self.write("review.json", receipt)
        raw["tasks"][0]["review"]["receipt"] = self.ref("review.json")
        with self.assertRaisesRegex(app.GateError, "绑定本次"):
            self.validate(raw)

    def test_valid_acceptance_does_not_authorize_git(self):
        raw = self.accepted()
        raw["state_revision"] = 2
        self.write("proposal.json", raw)
        result = self.command(
            "update",
            "--proposal",
            str(self.root / "proposal.json"),
            "--expected-revision",
            "1",
        )
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertIn("Git 操作未获授权", result.stdout)
        self.assertEqual(self.git("rev-list", "--count", "HEAD").strip(), "1")

    def test_stale_revision_does_not_write(self):
        proposal = copy.deepcopy(self.raw)
        proposal["state_revision"] = 2
        before = (self.root / app.STATE).read_bytes()
        with self.assertRaisesRegex(app.GateError, "revision"):
            app.update(self.root, app.State.model_validate(proposal), 0)
        self.assertEqual(before, (self.root / app.STATE).read_bytes())

    def test_developer_history_cannot_be_removed(self):
        raw = copy.deepcopy(self.raw)
        raw["state_revision"] = 2
        raw["tasks"][0]["developers"] = ["ds"]
        with self.assertRaisesRegex(app.GateError, "历史只能追加"):
            app.update(self.root, app.State.model_validate(raw), 1)

    def test_actor_identity_cannot_be_relabelled(self):
        raw = copy.deepcopy(self.raw)
        raw["state_revision"] = 2
        raw["actors"]["developer"]["model_family"] = "deepseek"
        with self.assertRaisesRegex(app.GateError, "身份不可重写"):
            app.update(self.root, app.State.model_validate(raw), 1)

    def test_matrix_cannot_be_reduced_on_update(self):
        raw = copy.deepcopy(self.raw)
        raw["state_revision"] = 2
        raw["tasks"][0]["required_checks"] = ["normal"]
        with self.assertRaisesRegex(app.GateError, "必测矩阵"):
            app.update(self.root, app.State.model_validate(raw), 1)

    def test_two_concurrent_updates_only_one_wins(self):
        raw = copy.deepcopy(self.raw)
        raw["state_revision"] = 2
        self.write("proposal.json", raw)
        args = [
            sys.executable,
            "-X",
            "utf8",
            "-B",
            str(Path(app.__file__).resolve()),
            "--root",
            str(self.root),
            "update",
            "--proposal",
            str(self.root / "proposal.json"),
            "--expected-revision",
            "1",
        ]
        first = subprocess.Popen(args, stdout=subprocess.PIPE, stderr=subprocess.PIPE)
        second = subprocess.Popen(args, stdout=subprocess.PIPE, stderr=subprocess.PIPE)
        first.communicate(timeout=30)
        second.communicate(timeout=30)
        self.assertEqual(sorted([first.returncode, second.returncode]), [0, 1])
        self.assertEqual(app.load(self.root).state_revision, 2)

    def test_live_lock_is_not_stolen(self):
        raw = copy.deepcopy(self.raw)
        raw["state_revision"] = 2
        with app.lock(self.root):
            with self.assertRaises(FileExistsError):
                app.update(self.root, app.State.model_validate(raw), 1)
            self.assertTrue((self.root / ".tmp/collaboration/state.lock").exists())

    def test_projection_drift_and_recovery(self):
        self.write(app.PAGE, "# stale\n")
        self.assertNotEqual(self.command("check").returncode, 0)
        self.assertEqual(self.command("render", "--write").returncode, 0)
        self.assertEqual(self.command("check").returncode, 0)

    def test_projection_write_failure_keeps_committed_json_recoverable(self):
        raw = copy.deepcopy(self.raw)
        raw["state_revision"] = 2
        original_atomic = app.atomic

        def fail_page(path, data):
            if path == self.root / app.PAGE:
                raise OSError("fixture write failure")
            original_atomic(path, data)

        with (
            patch.object(app, "atomic", side_effect=fail_page),
            self.assertRaisesRegex(app.GateError, "JSON 已更新"),
        ):
            app.update(self.root, app.State.model_validate(raw), 1)
        self.assertEqual(app.load(self.root).state_revision, 2)
        self.assertEqual(self.command("render", "--write").returncode, 0)
        self.assertFalse((self.root / ".tmp/collaboration/state.lock").exists())

    def test_path_escape_and_duplicate_members_rejected(self):
        for files in (
            [{"path": "../escape.py", "sha256": "0" * 64}],
            [{"path": "source.py", "sha256": None}] * 2,
        ):
            self.write("manifest.json", {"files": files})
            self.raw["tasks"][0]["implementation"] = self.ref("manifest.json")
            with self.assertRaises(app.GateError):
                self.validate(self.raw)

    def test_expected_deleted_member_is_verified(self):
        self.write("manifest.json", {"files": [{"path": "removed.py", "sha256": None}]})
        self.raw["tasks"][0]["implementation"] = self.ref("manifest.json")
        self.validate(self.raw)
        self.write("removed.py", "unexpected")
        with self.assertRaisesRegex(app.GateError, "预期删除"):
            self.validate(self.raw)

    def test_hook_returns_bounded_context(self):
        result = self.command(
            "hook",
            stdin=json.dumps({"hook_event_name": "SessionStart", "source": "compact"}),
        )
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertIn(
            "S0.1 awaiting_glm",
            json.loads(result.stdout)["hookSpecificOutput"]["additionalContext"],
        )
        self.assertNotEqual(self.command("context", "--limit", "10").returncode, 0)

    def test_deepseek_replacement_requires_explicit_authorization(self):
        raw = self.passed()
        task = raw["tasks"][0]
        receipt = app.json_read(self.root / "test-receipt.json")
        receipt.update(actor="ds", session_id="session-ds")
        self.write("test-receipt.json", receipt)
        task["test"].update(actor="ds", receipt=self.ref("test-receipt.json"))
        task["tester_family"] = "deepseek"
        with self.assertRaisesRegex(app.GateError, "用户明确指定"):
            self.validate(raw)
        self.write(
            "authorization.json",
            {
                "decision": "replace_glm",
                "stage": "S0.1",
                "model_family": "deepseek",
                "evidence": self.ref("run.log"),
            },
        )
        task["replacement_authorization"] = self.ref("authorization.json")
        self.validate(raw)

    def test_authorization_for_other_stage_cannot_be_reused(self):
        raw = self.passed()
        task = raw["tasks"][0]
        receipt = app.json_read(self.root / "test-receipt.json")
        receipt.update(actor="ds", session_id="session-ds")
        self.write("test-receipt.json", receipt)
        task["test"].update(actor="ds", receipt=self.ref("test-receipt.json"))
        task["tester_family"] = "deepseek"
        self.write(
            "authorization.json",
            {
                "decision": "replace_glm",
                "stage": "H1",
                "model_family": "deepseek",
                "evidence": self.ref("run.log"),
            },
        )
        task["replacement_authorization"] = self.ref("authorization.json")
        with self.assertRaisesRegex(app.GateError, "未指向本阶段"):
            self.validate(raw)

    def test_changing_candidate_clears_old_test_result(self):
        raw = self.passed()
        raw["state_revision"] = 2
        self.write(
            "new-manifest.json",
            {
                "files": [
                    {"path": "source.py", "sha256": app.digest(self.root / "source.py")}
                ]
            },
        )
        raw["tasks"][0]["implementation"] = self.ref("new-manifest.json")
        with self.assertRaisesRegex(app.GateError, "更换候选"):
            app.update(self.root, app.State.model_validate(raw), 1)
        raw["tasks"][0].update(
            state="in_progress",
            candidate_id="candidate-02",
            test={"status": "not run"},
            review={"status": "not run"},
        )
        app.update(self.root, app.State.model_validate(raw), 1)
        self.assertEqual(app.load(self.root).tasks[0].candidate_id, "candidate-02")

    def next_stage(self, name):
        proposal = copy.deepcopy(self.raw)
        proposal["state_revision"] = 2
        proposal["tasks"][0].update(
            stage=name,
            state="in_progress",
            implementation=None,
            required_checks=["full-suite", "standards-review", "spec-review"],
        )
        return app.State.model_validate(proposal)

    def test_unaccepted_stage_cannot_advance(self):
        with self.assertRaisesRegex(app.GateError, "前一阶段"):
            app.advance(self.root, self.next_stage("S0"), 1)

    def test_stage_advance_requires_major_gate_and_archives_original(self):
        self.save(self.accepted())
        original = (self.root / app.STATE).read_bytes()
        with self.assertRaisesRegex(app.GateError, "顺序"):
            app.advance(self.root, self.next_stage("S1.1"), 1)
        app.advance(self.root, self.next_stage("S0"), 1)
        self.assertEqual(
            (self.root / "docs/collaboration/history/revision-1.json").read_bytes(),
            original,
        )
        self.assertEqual(app.load(self.root).tasks[0].stage, "S0")

    def test_final_stage_requires_docker_and_k8s_matrix(self):
        state = self.next_stage("S5")
        with self.assertRaisesRegex(app.GateError, "Docker/K8s"):
            app.validate(self.root, state)
        state.tasks[0].required_checks.extend(
            [
                "docker-build-test",
                "docker-image-smoke",
                "k8s-package",
                "k8s-deploy-test",
                "image-digest-match",
                "release-artifacts",
            ]
        )
        app.validate(self.root, state)

    def test_worktree_manifest_detects_new_untracked_source(self):
        names = app.candidate_paths(self.root, [])
        manifest = {
            "scope": "git-worktree-v1",
            "specs": [],
            "files": [
                {"path": name, "sha256": app.digest(self.root / name)} for name in names
            ],
        }
        self.write("docs/development/stages/s0/evidence/frozen.json", manifest)
        ref = app.Ref.model_validate(
            self.ref("docs/development/stages/s0/evidence/frozen.json")
        )
        app.manifest_check(self.root, ref)
        self.write("new_source.py", "x=1")
        with self.assertRaisesRegex(app.GateError, "集合漂移"):
            app.manifest_check(self.root, ref)

    def add_host_actor(
        self,
        raw,
        name,
        family,
        *,
        session_id=None,
        host=None,
        model=None,
        turn_id="turn-1",
        log_sha256="b" * 64,
        source="host_record",
    ):
        defaults = {
            "gpt": ("codex", "gpt-6.2-sol"),
            "glm": ("dsh", "GLM-5.3-Flash"),
            "deepseek": ("dsh", "deepseek-v4.1-flash"),
            "gemini": ("antigravity", "gemini-4-neon"),
        }
        default_host, default_model = defaults[family]
        session_id = session_id or f"session-{name}"
        native_name, identity_name = f"{name}-native.json", f"{name}-identity.json"
        self.write(
            native_name,
            {
                "host": host if host is not None else default_host,
                "session_id": session_id,
                "model": model if model is not None else default_model,
                "turn_id": turn_id,
                "log_sha256": log_sha256,
            },
        )
        self.write(
            identity_name,
            {
                "actor": name,
                "session_id": session_id,
                "model_family": family,
                "source": source,
                "evidence": self.ref(native_name),
            },
        )
        raw["actors"][name] = {
            "model_family": family,
            "session_id": session_id,
            "identity": "host_verified",
            "identity_evidence": self.ref(identity_name),
        }
        return session_id, turn_id

    def bind_receipt(self, raw, role, actor, turn_id):
        task = raw["tasks"][0]
        filename = "review.json" if role == "review" else "test-receipt.json"
        receipt = app.json_read(self.root / filename)
        receipt.update(
            actor=actor,
            session_id=raw["actors"][actor]["session_id"],
            turn_id=turn_id,
        )
        if role == "review":
            receipt["test_receipt_sha256"] = task["test"]["receipt"]["sha256"]
        self.write(filename, receipt)
        task[role].update(actor=actor, receipt=self.ref(filename))
        return raw

    def test_gpt_and_gemini_developer_reviewer_pairs_pass(self):
        pairs = (
            ("gpt", "gemini", "Gemini-4-Neon", True),
            ("gemini", "gpt", "gpt-6.2-sol", False),
            ("gemini", "gemini", "gemini-4-neon", False),
            ("gpt", "gpt", "gpt-6.2-sol", False),
        )
        for dev_family, rev_family, rev_model, check_cli in pairs:
            with self.subTest(dev=dev_family, reviewer=rev_family):
                raw = self.accepted_from_host()
                if dev_family == "gemini":
                    self.add_host_actor(raw, "gemini-dev", "gemini", turn_id="ag-dev-1")
                    raw["tasks"][0]["developers"] = ["gemini-dev"]
                if rev_family == "gemini":
                    _, turn = self.add_host_actor(
                        raw, "gemini-rev", "gemini", model=rev_model, turn_id="ag-rev-1"
                    )
                    self.bind_receipt(raw, "review", "gemini-rev", turn)
                self.validate(raw)
                if check_cli:
                    raw["state_revision"] = 2
                    self.write("proposal.json", raw)
                    result = self.command(
                        "update",
                        "--proposal",
                        str(self.root / "proposal.json"),
                        "--expected-revision",
                        "1",
                    )
                    self.assertEqual(result.returncode, 0, result.stderr)
                    self.assertEqual(self.command("check").returncode, 0)

        with self.subTest(pair="gemini-dev-deepseek-tester-gpt-reviewer"):
            raw = self.accepted_from_host()
            self.add_host_actor(raw, "gemini-dev", "gemini", turn_id="ag-dev-ds")
            _, ds_turn = self.add_host_actor(raw, "ds", "deepseek", turn_id="dsh-1")
            task = raw["tasks"][0]
            task["developers"] = ["gemini-dev"]
            task["tester_family"] = "deepseek"
            self.bind_receipt(raw, "test", "ds", ds_turn)
            self.bind_receipt(raw, "review", "reviewer", "turn-10")
            with self.assertRaisesRegex(app.GateError, "用户明确指定"):
                self.validate(raw)
            self.write(
                "authorization.json",
                {
                    "decision": "replace_glm",
                    "stage": "S0.1",
                    "model_family": "deepseek",
                    "evidence": self.ref("run.log"),
                },
            )
            task["replacement_authorization"] = self.ref("authorization.json")
            self.validate(raw)

    def test_gemini_native_host_identity_rejections(self):
        cases = (
            ("host", "codex", "原生身份记录"),
            ("host", "dsh", "原生身份记录"),
            ("host", "unknown-host", "格式无效"),
            ("model", "gpt-6.2-sol", "原生身份记录"),
            ("model", "glm-5.3-flash", "原生身份记录"),
            ("model", "deepseek-v4.1-flash", "原生身份记录"),
            ("model", "gemini", "原生身份记录"),
            ("model", "gemini-", "原生身份记录"),
            ("model", "gemini_4_neon", "原生身份记录"),
            ("model", "antigravity-gemini-4", "原生身份记录"),
            ("session_id", "unrelated-ag-session", "原生身份记录"),
            ("turn_id", "wrong-turn", "原生轮次"),
            ("log_sha256", "not-a-digest", "格式无效"),
        )
        for field, value, message in cases:
            with self.subTest(field=field, value=value):
                raw = self.accepted_from_host()
                _, turn = self.add_host_actor(raw, "gemini-rev", "gemini", turn_id="t1")
                self.bind_receipt(raw, "review", "gemini-rev", turn)
                native = app.json_read(self.root / "gemini-rev-native.json")
                native[field] = value
                self.write("gemini-rev-native.json", native)
                proof = app.json_read(self.root / "gemini-rev-identity.json")
                proof["evidence"] = self.ref("gemini-rev-native.json")
                self.write("gemini-rev-identity.json", proof)
                raw["actors"]["gemini-rev"]["identity_evidence"] = self.ref(
                    "gemini-rev-identity.json"
                )
                with self.assertRaisesRegex(app.GateError, message):
                    self.validate(raw)

        for label, actor, family, kwargs, message in (
            (
                "user-confirmation-only",
                "gemini-rev",
                "gemini",
                {"source": "user_confirmation"},
                "原生宿主",
            ),
            ("gpt-using-antigravity", "reviewer", "gpt", {"host": "antigravity"}, "原生身份记录"),
        ):
            with self.subTest(case=label):
                raw = self.accepted_from_host()
                _, turn = self.add_host_actor(raw, actor, family, **kwargs)
                self.bind_receipt(raw, "review", actor, turn)
                with self.assertRaisesRegex(app.GateError, message):
                    self.validate(raw)

    def test_review_and_test_role_separation_and_family_limits(self):
        self_review_cases = (
            ("gpt-direct", ["developer"], "developer", "gpt", "session-developer"),
            ("gemini-direct", ["gemini-dev"], "gemini-dev", "gemini", "ag-dev-1"),
            ("gpt-alias", ["developer"], "dev-alias", "gpt", " SESSION-DEVELOPER "),
            (
                "gemini-alias-multi-dev",
                ["developer", "gemini-dev"],
                "gem-alias",
                "gemini",
                " AG-DEV-1 ",
            ),
        )
        for label, devs, reviewer, family, session_id in self_review_cases:
            with self.subTest(case=label):
                raw = self.accepted_from_host()
                self.add_host_actor(raw, "gemini-dev", "gemini", session_id="ag-dev-1")
                _, turn = self.add_host_actor(
                    raw, reviewer, family, session_id=session_id, turn_id="t-self"
                )
                raw["tasks"][0]["developers"] = devs
                self.bind_receipt(raw, "review", reviewer, turn)
                with self.assertRaisesRegex(app.GateError, "开发者或同会话别名"):
                    self.validate(raw)

        for family, actor in (("gpt", "gpt-test-alias"), ("gemini", "gem-test-alias")):
            with self.subTest(tester_alias_review=family):
                raw = self.accepted_from_host()
                _, turn = self.add_host_actor(
                    raw, actor, family, session_id=" SESSION-TESTER ", turn_id="t-ta"
                )
                self.bind_receipt(raw, "review", actor, turn)
                with self.assertRaisesRegex(app.GateError, "独立验收会话不能兼任"):
                    self.validate(raw)

        with self.subTest(case="tester-case-whitespace-dev-alias"):
            raw = self.accepted_from_host()
            _, turn = self.add_host_actor(
                raw, "glm-dev-alias", "glm", session_id=" SESSION-DEVELOPER ", turn_id="9"
            )
            self.bind_receipt(raw, "test", "glm-dev-alias", turn)
            with self.assertRaisesRegex(app.GateError, "独立验收栏"):
                self.validate(raw)

        for family, actor in (("glm", "glm-other"), ("deepseek", "ds-other")):
            with self.subTest(disallowed_reviewer=family):
                raw = self.accepted_from_host()
                _, turn = self.add_host_actor(raw, actor, family, turn_id="t-bad-rev")
                self.bind_receipt(raw, "review", actor, turn)
                with self.assertRaisesRegex(app.GateError, "GPT 或 Gemini"):
                    self.validate(raw)

        raw = self.passed()
        raw["tasks"][0]["tester_family"] = "gemini"
        with self.assertRaises(app.ValidationError):
            app.State.model_validate(raw)

        for devs, message in (
            (["developer"], "验收角色与指定角色不符"),
            (["gemini-dev"], "独立验收栏"),
        ):
            with self.subTest(gemini_in_test_slot=devs):
                raw = self.passed()
                self.add_host_actor(raw, "gemini-dev", "gemini")
                _, turn = self.add_host_actor(raw, "gemini-tester", "gemini", turn_id="t-gt")
                raw["tasks"][0]["developers"] = devs
                self.bind_receipt(raw, "test", "gemini-tester", turn)
                with self.assertRaisesRegex(app.GateError, message):
                    self.validate(raw)

    def test_gemini_history_immutability_and_schema_enums(self):
        base = copy.deepcopy(self.raw)
        self.add_host_actor(base, "gemini-dev", "gemini")
        base["tasks"][0]["developers"] = ["developer", "gemini-dev"]
        self.save(base)

        for mutate, message in (
            (lambda s: s["tasks"][0].__setitem__("developers", ["developer"]), "历史只能追加"),
            (lambda s: s["actors"]["gemini-dev"].__setitem__("model_family", "gpt"), "身份不可重写"),
        ):
            with self.subTest(message=message):
                proposal = copy.deepcopy(base)
                proposal["state_revision"] = 2
                mutate(proposal)
                with self.assertRaisesRegex(app.GateError, message):
                    app.update(self.root, app.State.model_validate(proposal), 1)

        schema = app.State.model_json_schema()
        self.assertEqual(
            schema["$defs"]["Actor"]["properties"]["model_family"]["enum"],
            ["gpt", "glm", "deepseek", "gemini"],
        )
        self.assertEqual(
            schema["$defs"]["Task"]["properties"]["tester_family"]["enum"],
            ["glm", "deepseek"],
        )

    def test_gemini_developer_requires_valid_host_verified_identity(self):
        # Historical unverified GPT developer remains accepted for ledger compatibility.
        legacy = copy.deepcopy(self.raw)
        legacy["actors"]["developer"].update(identity="unverified", identity_evidence=None)
        self.validate(legacy)

        invalid_cases = (
            ("unverified", {"identity": "unverified", "identity_evidence": None}, None, "身份尚未"),
            ("human-user", {"identity": "human_reviewed"}, {"proof_source": "user_confirmation"}, "host_verified"),
            ("human-host", {"identity": "human_reviewed"}, None, "host_verified"),
            ("source-user", {}, {"proof_source": "user_confirmation"}, "原生宿主"),
            ("wrong-host", {}, {"native": {"host": "codex"}}, "原生身份记录"),
            ("wrong-model", {}, {"native": {"model": "gpt-6.2-sol"}}, "原生身份记录"),
            ("wrong-session", {}, {"native": {"session_id": "other-session"}}, "原生身份记录"),
            ("missing-turn", {}, {"native_drop": "turn_id"}, "格式无效"),
            ("empty-turn", {}, {"native": {"turn_id": ""}}, "格式无效"),
            ("bad-log-digest", {}, {"native": {"log_sha256": "bad"}}, "格式无效"),
            ("missing-evidence", {}, {"delete_native": True}, "引用缺失或摘要不符"),
        )
        for label, actor_patch, ev_patch, message in invalid_cases:
            with self.subTest(case=label):
                raw = copy.deepcopy(self.raw)
                self.add_host_actor(raw, "gemini-dev", "gemini", turn_id="ag-dev-1")
                raw["tasks"][0]["developers"] = ["gemini-dev"]
                if ev_patch:
                    if ev_patch.get("delete_native"):
                        (self.root / "gemini-dev-native.json").unlink()
                    else:
                        native = app.json_read(self.root / "gemini-dev-native.json")
                        if "native" in ev_patch:
                            native.update(ev_patch["native"])
                        if "native_drop" in ev_patch:
                            native.pop(ev_patch["native_drop"], None)
                        self.write("gemini-dev-native.json", native)
                        proof = app.json_read(self.root / "gemini-dev-identity.json")
                        if "proof_source" in ev_patch:
                            proof["source"] = ev_patch["proof_source"]
                        proof["evidence"] = self.ref("gemini-dev-native.json")
                        self.write("gemini-dev-identity.json", proof)
                        raw["actors"]["gemini-dev"]["identity_evidence"] = self.ref(
                            "gemini-dev-identity.json"
                        )
                raw["actors"]["gemini-dev"].update(actor_patch)
                with self.assertRaisesRegex(app.GateError, message):
                    self.validate(raw)

        # Proposal update path rejects invalid Gemini developer without writing, accepts valid one.
        before = (self.root / app.STATE).read_bytes()
        bad_proposal = copy.deepcopy(self.raw)
        bad_proposal["state_revision"] = 2
        self.add_host_actor(bad_proposal, "gemini-dev", "gemini", host="codex")
        bad_proposal["tasks"][0]["developers"] = ["developer", "gemini-dev"]
        with self.assertRaisesRegex(app.GateError, "原生身份记录"):
            app.update(self.root, app.State.model_validate(bad_proposal), 1)
        self.assertEqual((self.root / app.STATE).read_bytes(), before)

        good_proposal = copy.deepcopy(self.raw)
        good_proposal["state_revision"] = 2
        self.add_host_actor(good_proposal, "gemini-dev", "gemini", turn_id="ag-dev-ok")
        good_proposal["tasks"][0]["developers"] = ["developer", "gemini-dev"]
        app.update(self.root, app.State.model_validate(good_proposal), 1)
        self.assertEqual(app.load(self.root).state_revision, 2)

    def test_gemini_reviewer_rejects_human_reviewed_downgrade_and_turn_bypass(self):
        # Historical human_reviewed GPT reviewer & GLM tester remain accepted.
        self.validate(self.accepted())

        for label, source in (("user-confirm", "user_confirmation"), ("host-record", "host_record")):
            with self.subTest(human_reviewed=label):
                raw = self.accepted_from_host()
                self.add_host_actor(raw, "gemini-rev", "gemini", source=source, turn_id="ag-r1")
                raw["actors"]["gemini-rev"]["identity"] = "human_reviewed"
                self.bind_receipt(raw, "review", "gemini-rev", "ag-r1")
                receipt = app.json_read(self.root / "review.json")
                receipt.pop("turn_id", None)
                self.write("review.json", receipt)
                raw["tasks"][0]["review"]["receipt"] = self.ref("review.json")
                with self.assertRaisesRegex(app.GateError, "host_verified"):
                    self.validate(raw)

        for label, receipt_turn, message in (
            ("missing-receipt-turn", None, "原生轮次"),
            ("wrong-receipt-turn", "other-turn", "原生轮次"),
        ):
            with self.subTest(case=label):
                raw = self.accepted_from_host()
                self.add_host_actor(raw, "gemini-rev", "gemini", turn_id="ag-r-expected")
                self.bind_receipt(raw, "review", "gemini-rev", "ag-r-expected")
                receipt = app.json_read(self.root / "review.json")
                if receipt_turn is None:
                    receipt.pop("turn_id", None)
                else:
                    receipt["turn_id"] = receipt_turn
                self.write("review.json", receipt)
                raw["tasks"][0]["review"]["receipt"] = self.ref("review.json")
                with self.assertRaisesRegex(app.GateError, message):
                    self.validate(raw)

        # Downgrading an existing host_verified Gemini actor or swapping bad evidence is blocked by update().
        base = copy.deepcopy(self.raw)
        self.add_host_actor(base, "gemini-dev", "gemini", turn_id="ag-d0")
        self.add_host_actor(base, "gemini-rev", "gemini", turn_id="ag-r0")
        base["tasks"][0]["developers"] = ["developer", "gemini-dev"]

        for label, actor_key, patch_fields, message in (
            ("downgrade-rev-human", "gemini-rev", {"identity": "human_reviewed"}, "不可降级"),
            ("downgrade-dev-unverified", "gemini-dev", {"identity": "unverified", "identity_evidence": None}, "不可降级"),
            ("swap-bad-evidence", "gemini-rev", {"bad_host": True}, "原生身份记录"),
        ):
            with self.subTest(update_case=label):
                self.save(base)
                saved = (self.root / app.STATE).read_bytes()
                proposal = copy.deepcopy(base)
                proposal["state_revision"] = 2
                if patch_fields.get("bad_host"):
                    self.add_host_actor(
                        proposal,
                        actor_key,
                        "gemini",
                        session_id=base["actors"][actor_key]["session_id"],
                        host="codex",
                        turn_id="ag-r-bad",
                    )
                else:
                    proposal["actors"][actor_key].update(patch_fields)
                with self.assertRaisesRegex(app.GateError, message):
                    app.update(self.root, app.State.model_validate(proposal), 1)
                self.assertEqual((self.root / app.STATE).read_bytes(), saved)

    def test_legacy_families_preserve_v1_update_semantics_and_signed_checks(self):
        # Inactive/unsigned historical gpt/glm/deepseek actors are not restricted by Gemini-only downgrade guards.
        for family in ("gpt", "glm", "deepseek"):
            for label, start_id, patch_fields in (
                ("host-to-human", "host_verified", {"identity": "human_reviewed"}),
                ("host-to-unverified", "host_verified", {"identity": "unverified", "identity_evidence": None}),
                ("host-clear-ev", "host_verified", {"identity_evidence": None}),
                ("human-to-unverified", "human_reviewed", {"identity": "unverified", "identity_evidence": None}),
            ):
                with self.subTest(family=family, inactive=label):
                    base = copy.deepcopy(self.raw)
                    self.add_host_actor(base, f"legacy-{family}", family, turn_id="t-old")
                    base["actors"][f"legacy-{family}"]["identity"] = start_id
                    self.save(base)
                    proposal = copy.deepcopy(base)
                    proposal["state_revision"] = 2
                    proposal["actors"][f"legacy-{family}"].update(patch_fields)
                    app.update(self.root, app.State.model_validate(proposal), 1)
                    self.assertEqual(app.load(self.root).state_revision, 2)

            with self.subTest(family=family, session_rewrite="rejected"):
                base = copy.deepcopy(self.raw)
                self.add_host_actor(base, f"legacy-{family}", family, turn_id="t-old")
                self.save(base)
                proposal = copy.deepcopy(base)
                proposal["state_revision"] = 2
                proposal["actors"][f"legacy-{family}"]["session_id"] = "rewritten"
                with self.assertRaisesRegex(app.GateError, "身份不可重写"):
                    app.update(self.root, app.State.model_validate(proposal), 1)

        # Active signed legacy roles remain validated by original receipt_check/identity_check rules.
        signed_base = self.accepted_from_host()
        for actor_key, patch_fields in (
            ("tester", {"identity": "unverified", "identity_evidence": None}),
            ("tester", {"identity_evidence": None}),
            ("reviewer", {"identity": "unverified", "identity_evidence": None}),
            ("reviewer", {"identity_evidence": None}),
        ):
            with self.subTest(signed_actor=actor_key, patch=patch_fields):
                self.save(signed_base)
                saved = (self.root / app.STATE).read_bytes()
                proposal = copy.deepcopy(signed_base)
                proposal["state_revision"] = 2
                proposal["actors"][actor_key].update(patch_fields)
                with self.assertRaisesRegex(app.GateError, "身份尚未"):
                    app.update(self.root, app.State.model_validate(proposal), 1)
                self.assertEqual((self.root / app.STATE).read_bytes(), saved)

    def test_gemini_native_identity_rejects_whitespace_only_session_and_turn(self):
        # Reject whitespace/non-printable-only session_id/turn_id even when outer, native, and receipt match.
        invalid_ids = (
            ("spaces", "   "),
            ("tab-spaces", " \t "),
            ("newline-tab", "\t\n "),
            ("zwsp", "\u200b\u200b"),
            ("bom", "\ufeff\ufeff"),
            ("word-joiner", "\u2060\u2060"),
            ("soft-hyphen", "\u00ad\u00ad"),
            ("zwsp-space", "\u200b "),
            ("bom-tab", "\ufeff\t"),
            ("wj-space-tab", " \u2060\t"),
            ("shy-space", " \u00ad "),
            ("control-chars", "\x1b\x00"),
        )
        for label, blank in invalid_ids:
            for field, session, turn in (
                ("session", blank, "ag-dev-1"),
                ("turn", "ag-dev-s1", blank),
            ):
                with self.subTest(role="developer", field=field, blank=label):
                    raw = copy.deepcopy(self.raw)
                    self.add_host_actor(raw, "gemini-dev", "gemini", session_id=session, turn_id=turn)
                    raw["tasks"][0]["developers"] = ["gemini-dev"]
                    with self.assertRaisesRegex(app.GateError, "有效会话或轮次"):
                        self.validate(raw)

                with self.subTest(role="reviewer", field=field, blank=label):
                    raw = self.accepted_from_host()
                    rev_session = blank if field == "session" else "ag-rev-s1"
                    rev_turn = blank if field == "turn" else "ag-rev-1"
                    self.add_host_actor(
                        raw, "gemini-rev", "gemini", session_id=rev_session, turn_id=rev_turn
                    )
                    self.bind_receipt(raw, "review", "gemini-rev", rev_turn)
                    with self.assertRaisesRegex(app.GateError, "有效会话或轮次"):
                        self.validate(raw)

            with self.subTest(role="credential-swap", blank=label):
                base = copy.deepcopy(self.raw)
                self.add_host_actor(
                    base, "gemini-inactive", "gemini", session_id="ag-inact-s1", turn_id="ag-inact-t1"
                )
                self.save(base)
                saved = [(self.root / name).read_bytes() for name in (app.STATE, app.PAGE)]
                proposal = copy.deepcopy(base)
                proposal["state_revision"] = 2
                self.add_host_actor(
                    proposal, "gemini-inactive", "gemini", session_id="ag-inact-s1", turn_id=blank
                )
                with self.assertRaisesRegex(app.GateError, "有效会话或轮次"):
                    app.update(self.root, app.State.model_validate(proposal), 1)
                self.assertEqual(
                    [(self.root / name).read_bytes() for name in (app.STATE, app.PAGE)],
                    saved,
                )

            with self.subTest(role="developer-update", blank=label):
                self.save(self.raw)
                saved = [(self.root / name).read_bytes() for name in (app.STATE, app.PAGE)]
                proposal = copy.deepcopy(self.raw)
                proposal["state_revision"] = 2
                self.add_host_actor(
                    proposal, "gemini-dev", "gemini", session_id=blank, turn_id="ag-dev-1"
                )
                proposal["tasks"][0]["developers"] = ["developer", "gemini-dev"]
                with self.assertRaisesRegex(app.GateError, "有效会话或轮次"):
                    app.update(self.root, app.State.model_validate(proposal), 1)
                self.assertEqual(
                    [(self.root / name).read_bytes() for name in (app.STATE, app.PAGE)],
                    saved,
                )

        # Preserve exact matching without auto-trimming non-blank padded identifiers.
        padded_ok = self.accepted_from_host()
        self.add_host_actor(padded_ok, "gemini-rev", "gemini", session_id=" ag-rev-1 ", turn_id=" ag-t1 ")
        self.bind_receipt(padded_ok, "review", "gemini-rev", " ag-t1 ")
        self.validate(padded_ok)

        padded_mismatch = self.accepted_from_host()
        self.add_host_actor(padded_mismatch, "gemini-rev", "gemini", session_id=" ag-rev-1 ", turn_id=" ag-t1 ")
        self.bind_receipt(padded_mismatch, "review", "gemini-rev", "ag-t1")
        with self.assertRaisesRegex(app.GateError, "原生轮次"):
            self.validate(padded_mismatch)


if __name__ == "__main__":
    unittest.main(verbosity=2)
