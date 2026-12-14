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


if __name__ == "__main__":
    unittest.main(verbosity=2)
