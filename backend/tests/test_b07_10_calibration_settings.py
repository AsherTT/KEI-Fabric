"""B07.10 real PostgreSQL integration & RBAC tests for P14 calibration directory and P15 project settings."""

import subprocess
from concurrent.futures import ThreadPoolExecutor
from contextlib import ExitStack
from datetime import UTC, datetime
from threading import Barrier
from uuid import UUID, uuid4

import pytest
import test_scenario_library
from fastapi.testclient import TestClient
from test_auth import account
from test_calibration import (
    ballot,
    holdout_body,
    sample_body,
    seed_standards,
    workflow_record,
)
from test_experiments import PROJECT, SUBJECT, migrate, plan_body
from test_run_queue import enrollment

from kei_hub.modules.assessment_batch_queue import trial_batches
from kei_hub.modules.projects import enroll, memberships

api = test_scenario_library.api
database = test_scenario_library.database


def test_p14_calibration_directory_role_isolation_and_holdout_secrecy(api, database):
    with ExitStack() as cleanup:
        clients = {"owner": api, "anonymous": cleanup.enter_context(TestClient(api.app))}
        actors = {"owner": SUBJECT}
        for role in ("curator", "r1", "r2", "readonly", "member", "outsider"):
            clients[role] = cleanup.enter_context(TestClient(api.app))
            registered = clients[role].post("/api/v1/auth/register", json=account())
            assert registered.status_code == 201, registered.text
            actors[role] = registered.json()["subject"]
        for role in ("curator", "readonly", "member"):
            enroll(database, enrollment(PROJECT, actors[role]))
        with database.begin() as conn:
            conn.execute(
                memberships.update()
                .filter_by(project_id=PROJECT, subject=actors["readonly"])
                .values(role="readonly")
            )

        def call(role, label, method, path, want=200, data=None):
            response = clients[role].request(method, path, **({"json": data} if data is not None else {}))
            assert response.status_code == want, (role, label, response.status_code, response.text)
            assert response.headers["cache-control"] == "no-store"
            return response.json()

        dir_url = f"/api/v1/projects/{PROJECT}/calibrations"
        # Empty project directory & outsider/anonymous checks
        assert call("owner", "empty-dir-owner", "GET", dir_url) == []
        assert call("readonly", "empty-dir-readonly", "GET", dir_url) == []
        call("anonymous", "empty-dir-anon", "GET", dir_url, 401)
        call("outsider", "empty-dir-outsider", "GET", dir_url, 404)
        call("r1", "empty-dir-unassigned-reviewer", "GET", dir_url, 404)

        # Create a calibration study and check pre-freeze isolation
        baseline, candidate, scenario_path = seed_standards(call, PROJECT, "owner")
        cal_id = str(uuid4())
        study_url = f"{dir_url}/{cal_id}"
        setup = {
            "scenario_id": baseline["snapshot"]["id"],
            "baseline_version": baseline["version"],
            "holdout_curator": actors["curator"],
            "reviewers": [actors["r1"], actors["r2"]],
        }
        call("owner", "create-study", "PUT", study_url, 200, setup)

        # Register 1 calibration sample (by owner) + 1 holdout sample (by curator)
        cal_rec = workflow_record("b0710-cal-1", 1)
        hold_rec = workflow_record("b0710-hold-1", 2)
        report = call(
            "owner",
            "import-cal-1",
            "POST",
            scenario_path + "/reports/v2",
            201,
            {"kind": "import", "agent_id": "runner", "version_id": "v1", "case_id": "income", "record": cal_rec},
        )
        cal_sample_id = str(uuid4())
        hold_sample_id = str(uuid4())
        call("owner", "add-cal", "PUT", f"{study_url}/samples/{cal_sample_id}", 200, sample_body("s1", report))
        call("curator", "add-hold", "PUT", f"{study_url}/samples/{hold_sample_id}", 200, holdout_body("h1", hold_rec))

        # Before freeze: owner MUST NOT see holdout_sample_count!
        owner_dir = call("owner", "owner-dir-prefreeze", "GET", dir_url)
        assert len(owner_dir) == 1
        assert owner_dir[0]["access_role"] == "owner"
        assert owner_dir[0]["can_view_detail"] is True
        assert owner_dir[0]["can_manage"] is True
        assert owner_dir[0]["calibration_sample_count"] == 1
        assert owner_dir[0]["holdout_sample_count"] is None
        assert owner_dir[0]["validation_before"] is None
        assert owner_dir[0]["validation_after"] is None

        # Curator sees only their holdout count, cannot open detail
        curator_dir = call("curator", "curator-dir", "GET", dir_url)
        assert curator_dir[0]["access_role"] == "holdout_curator"
        assert curator_dir[0]["can_view_detail"] is False
        assert curator_dir[0]["holdout_sample_count"] == 1
        assert curator_dir[0]["restricted_reason"]

        # Readonly and non-owner member MUST NOT see holdout count or open detail
        for role, expected_access in (("readonly", "project_readonly"), ("member", "project_member")):
            rows = call(role, f"{role}-dir-prefreeze", "GET", dir_url)
            assert rows[0]["access_role"] == expected_access
            assert rows[0]["can_view_detail"] is False
            assert rows[0]["can_manage"] is False
            assert rows[0]["holdout_sample_count"] is None
            assert rows[0]["validation_after"] is None
            assert rows[0]["restricted_reason"]

        # Blind reviewer discovers assigned study WITHOUT any machine verdicts or baseline rules!
        r1_dir = call("r1", "reviewer-dir-prefreeze", "GET", dir_url)
        assert len(r1_dir) == 1
        assert r1_dir[0]["access_role"] == "reviewer"
        assert r1_dir[0]["can_blind_review"] is True
        assert r1_dir[0]["can_view_detail"] is False
        assert r1_dir[0]["baseline"] is None
        assert r1_dir[0]["candidate"] is None
        assert r1_dir[0]["calibration_before"] is None
        assert r1_dir[0]["calibration_after"] is None
        assert r1_dir[0]["holdout_sample_count"] is None
        assert r1_dir[0]["blind_review"] == {"visible_samples": 1, "voted_samples": 0, "open_samples": 1}

        # Complete blind votes -> freeze -> holdout votes -> validate
        for reviewer in ("r1", "r2"):
            call(reviewer, f"vote-cal-{reviewer}", "PUT", f"{study_url}/review-samples/{cal_sample_id}/vote", 200, ballot("passed"))
        call("owner", "freeze", "PUT", f"{study_url}/freeze", 200, {"candidate_version": candidate["version"], "basis": "校验冻结"})
        for reviewer in ("r1", "r2"):
            call(reviewer, f"vote-hold-{reviewer}", "PUT", f"{study_url}/review-samples/{hold_sample_id}/vote", 200, ballot("passed"))
        call("owner", "validate", "PUT", f"{study_url}/holdout-validation", 200)

        # After validation: owner sees holdout counts & validation; readonly & member STILL see None for holdout!
        owner_after = call("owner", "owner-dir-validated", "GET", dir_url)[0]
        assert owner_after["phase"] == "validated"
        assert owner_after["holdout_sample_count"] == 1
        assert owner_after["holdout_resolved_count"] == 1
        assert owner_after["validation_after"]["compared"] == 1

        detail = call("owner", "owner-detail-question", "GET", study_url)
        assert all(row["question"] for row in detail["samples"])

        for role in ("readonly", "member"):
            after_row = call(role, f"{role}-dir-after-validate", "GET", dir_url)[0]
            assert after_row["holdout_sample_count"] is None
            assert after_row["holdout_resolved_count"] is None
            assert after_row["validation_before"] is None
            assert after_row["validation_after"] is None


def test_p15_project_settings_budget_independence_and_member_rbac(api, database):
    with ExitStack() as cleanup:
        clients = {"admin": api, "anonymous": cleanup.enter_context(TestClient(api.app))}
        actors = {"admin": SUBJECT}
        for role in ("member", "readonly", "outsider"):
            clients[role] = cleanup.enter_context(TestClient(api.app))
            registered = clients[role].post("/api/v1/auth/register", json=account())
            assert registered.status_code == 201, registered.text
            actors[role] = registered.json()["subject"]

        for role in ("member", "readonly"):
            enroll(database, enrollment(PROJECT, actors[role]))
        with database.begin() as conn:
            conn.execute(
                memberships.update()
                .filter_by(project_id=PROJECT, subject=actors["admin"])
                .values(role="admin")
            )
            conn.execute(
                memberships.update()
                .filter_by(project_id=PROJECT, subject=actors["readonly"])
                .values(role="readonly")
            )

        settings_url = f"/api/v1/projects/{PROJECT}/settings"
        members_url = f"/api/v1/projects/{PROJECT}/members"

        # Create a frozen assessment plan with its own budget cap first;
        # project settings MUST NOT infer project budget from any individual plan!
        plan_input = plan_body()
        plan_input["budget"] = {"max_external_calls": 10, "max_cost_cents": 88800, "currency": "CNY"}
        plan_resp = api.post(f"/api/v1/projects/{PROJECT}/assessments", json=plan_input)
        assert plan_resp.status_code == 201, plan_resp.text
        saved_plan = plan_resp.json()

        # Anonymous -> 401; Outsider -> 404
        assert clients["anonymous"].get(settings_url).status_code == 401
        assert clients["anonymous"].get(members_url).status_code == 401
        assert clients["outsider"].get(settings_url).status_code == 404
        assert clients["outsider"].get(members_url).status_code == 404
        assert clients["outsider"].put(f"{members_url}/{actors['member']}", json={"role": "readonly"}).status_code == 404

        # Unconfigured initial settings: budget MUST be None (independent of plan's 88800!)
        initial = api.get(settings_url)
        assert initial.status_code == 200, initial.text
        body = initial.json()
        assert body["configured"] is False
        assert body["revision"] == 0
        assert body["settings"]["per_run_budget_cents"] is None
        assert body["settings"]["monthly_budget_cents"] is None
        assert body["permissions"]["can_manage_settings"] is True
        assert body["permissions"]["can_manage_members"] is True
        assert body["permissions"]["restricted_reason"] is None

        # Readonly and non-admin member can READ with explicit restricted_reason, but CANNOT WRITE (403)
        env_id = body["available_environments"][0]["id"]
        payload = {
            "expected_revision": 0,
            "connection_mode": "sandbox",
            "default_environment_id": env_id,
            "default_agent_id": "runner",
            "default_version_id": "v1",
            "retrieval_policy": "readonly_pinned",
            "default_suite_id": "finance",
            "default_suite_version_id": "v1",
            "budget_currency": "CNY",
            "per_run_budget_cents": 2500,
            "monthly_budget_cents": 60000,
            "trace_capture_mode": "redacted_steps",
            "trace_retention_days": 90,
            "diagnostic_rule_replay": "once",
        }
        for role, expected_code in (("readonly", "FORBIDDEN_READONLY_ROLE"), ("member", "FORBIDDEN_ADMIN_REQUIRED")):
            view = clients[role].get(settings_url)
            assert view.status_code == 200
            assert view.json()["permissions"]["can_manage_settings"] is False
            assert view.json()["permissions"]["restricted_reason"]
            denied_settings = clients[role].put(settings_url, json=payload)
            assert denied_settings.status_code == 403
            assert denied_settings.json()["code"] == expected_code
            denied_member = clients[role].put(f"{members_url}/{actors['member']}", json={"role": "admin"})
            assert denied_member.status_code == 403
            assert denied_member.json()["code"] == expected_code

        # Validation errors: per_run > monthly -> 422; unknown env -> 404
        assert api.put(settings_url, json={**payload, "per_run_budget_cents": 70000}).status_code == 422
        assert api.put(settings_url, json={**payload, "default_environment_id": "missing-env"}).status_code == 404

        # Admin saves valid settings -> revision=1, audit log recorded, readback matches
        updated = api.put(settings_url, json=payload)
        assert updated.status_code == 200, updated.text
        saved = updated.json()
        assert saved["configured"] is True
        assert saved["revision"] == 1
        assert saved["settings"]["per_run_budget_cents"] == 2500
        assert saved["settings"]["monthly_budget_cents"] == 60000
        assert saved["settings"]["trace_retention_days"] == 90
        assert len(saved["recent_changes"]) >= 1

        # Stale expected_revision -> 409 conflict
        stale = api.put(settings_url, json=payload)
        assert stale.status_code == 409
        assert stale.json()["code"] == "SETTINGS_REVISION_CONFLICT"

        # Historical frozen assessment plan is completely untouched!
        plan_after = api.get(f"/api/v1/projects/{PROJECT}/assessments/{plan_input['id']}")
        assert plan_after.status_code == 200
        assert plan_after.json() == saved_plan

        # Member directory & admin role update + last-admin protection
        dir_resp = api.get(members_url)
        assert dir_resp.status_code == 200
        assert dir_resp.json()["admin_count"] == 1

        # Cannot demote the sole admin -> 409 LAST_ADMIN_REQUIRED
        demote_last = api.put(f"{members_url}/{actors['admin']}", json={"role": "member"})
        assert demote_last.status_code == 409
        assert demote_last.json()["code"] == "LAST_ADMIN_REQUIRED"

        # Promote member -> readonly, readback persists & change logged
        changed = api.put(f"{members_url}/{actors['member']}", json={"role": "readonly"})
        assert changed.status_code == 200
        assert changed.json()["role"] == "readonly"
        reloaded = api.get(members_url).json()
        member_row = next(item for item in reloaded["items"] if item["subject"] == actors["member"])
        assert member_row["role"] == "readonly"
        refreshed_settings = api.get(settings_url).json()
        assert any(entry["category"] == "members" for entry in refreshed_settings["recent_changes"])

        # Migration 0030 downgrade refuses to drop populated settings data
        with pytest.raises(subprocess.CalledProcessError):
            migrate("downgrade", "0029_review_actions")


def test_p15_monthly_spend_filters_holdout_and_concurrent_admin_writes_serialize(api, database):
    with ExitStack() as cleanup:
        clients = {"admin1": api}
        actors = {"admin1": SUBJECT}
        for role in ("admin2", "curator", "r1", "r2"):
            clients[role] = cleanup.enter_context(TestClient(api.app))
            registered = clients[role].post("/api/v1/auth/register", json=account())
            assert registered.status_code == 201, registered.text
            actors[role] = registered.json()["subject"]

        for role in ("admin2", "curator"):
            enroll(database, enrollment(PROJECT, actors[role]))
        with database.begin() as conn:
            for role in ("admin1", "admin2"):
                conn.execute(
                    memberships.update()
                    .filter_by(project_id=PROJECT, subject=actors[role])
                    .values(role="admin")
                )

        def call(role, label, method, path, want=200, data=None):
            response = clients[role].request(method, path, **({"json": data} if data is not None else {}))
            assert response.status_code == want, (role, label, response.status_code, response.text)
            return response.json()

        # 1. Create one ordinary plan + one private holdout calibration sample (with private assessment_id)
        plan_input = plan_body()
        plan_input["budget"] = {"max_external_calls": 10, "max_cost_cents": 50000, "currency": "CNY"}
        ordinary_plan = call("admin1", "ordinary-plan", "POST", f"/api/v1/projects/{PROJECT}/assessments", 201, plan_input)
        ordinary_id = UUID(ordinary_plan["manifest"]["id"])

        baseline, _, _ = seed_standards(call, PROJECT, "admin1")
        cal_id = str(uuid4())
        study_url = f"/api/v1/projects/{PROJECT}/calibrations/{cal_id}"
        call("admin1", "create-study", "PUT", study_url, 200, {
            "scenario_id": baseline["snapshot"]["id"],
            "baseline_version": baseline["version"],
            "holdout_curator": actors["curator"],
            "reviewers": [actors["r1"], actors["r2"]],
        })
        hold_sample = call(
            "curator", "add-holdout", "PUT", f"{study_url}/samples/{uuid4()}", 200,
            holdout_body("spend-hold-1", workflow_record("spend-hold-run", 9)),
        )
        private_assessment_id = UUID(hold_sample["binding"]["assessment_id"])

        # Seed two trial batches in the current UTC month:
        # - ordinary plan: 1200 cents (12,000,000 micros)
        # - private holdout plan: 9900 cents (99,000,000 micros) -> MUST BE FILTERED OUT for admin1 before freeze!
        now = datetime.now(UTC)
        plan_json = {"budget": {"max_external_calls": 10, "max_cost_cents": 50000, "currency": "CNY"}}
        with database.begin() as conn:
            for aid, micros in ((ordinary_id, 12_000_000), (private_assessment_id, 99_000_000)):
                conn.execute(trial_batches.insert().values(
                    project_id=PROJECT,
                    id=uuid4(),
                    assessment_id=aid,
                    plan=plan_json,
                    plan_sha256="a" * 64,
                    status="completed",
                    trials=[],
                    calls_used=1,
                    reserved_micros=micros,
                    created_at=now,
                ))

        settings_url = f"/api/v1/projects/{PROJECT}/settings"
        admin1_view = call("admin1", "spend-filtered-admin1", "GET", settings_url)
        assert admin1_view["spend_summary"]["observed_cents"] == 1200
        assert admin1_view["spend_summary"]["observed_batches"] == 1

        # Curator CAN see their own holdout batch (1200 + 9900 = 11100 cents)
        curator_view = call("curator", "spend-curator", "GET", settings_url)
        assert curator_view["spend_summary"]["observed_cents"] == 11100
        assert curator_view["spend_summary"]["observed_batches"] == 2

        # Setting monthly cap below admin1's visible observed spend (1200 cents) -> 409 BUDGET_BELOW_OBSERVED_SPEND
        base_payload = {
            "expected_revision": 0,
            "connection_mode": "test_environment",
            "retrieval_policy": "readonly_pinned",
            "budget_currency": "CNY",
            "per_run_budget_cents": 500,
            "monthly_budget_cents": 1000,
            "trace_capture_mode": "redacted_steps",
            "trace_retention_days": 30,
            "diagnostic_rule_replay": "once",
        }
        below = call("admin1", "below-observed", "PUT", settings_url, 409, base_payload)
        assert below["code"] == "BUDGET_BELOW_OBSERVED_SPEND"

        # 2. Concurrent settings update with same expected_revision=0 -> 1 succeeds (200), 1 conflicts (409)
        barrier = Barrier(2)

        def race_settings(role, monthly):
            with TestClient(api.app) as client:
                if role == "admin1":
                    client.auth = api.auth
                else:
                    client.cookies.update(clients[role].cookies)
                barrier.wait(timeout=10)
                resp = client.put(settings_url, json={**base_payload, "monthly_budget_cents": monthly})
                return resp.status_code, resp.json()

        with ThreadPoolExecutor(max_workers=2) as pool:
            f1 = pool.submit(race_settings, "admin1", 3000)
            f2 = pool.submit(race_settings, "admin2", 4000)
            results = sorted([f1.result(timeout=15), f2.result(timeout=15)], key=lambda item: item[0])
        assert [item[0] for item in results] == [200, 409]
        assert results[1][1]["code"] == "SETTINGS_REVISION_CONFLICT"

        # 3. Concurrent two-admin mutual demotion -> zero deadlocks, at least 1 admin preserved!
        members_url = f"/api/v1/projects/{PROJECT}/members"
        demote_barrier = Barrier(2)

        def race_demote(actor_role, target_subject):
            with TestClient(api.app) as client:
                if actor_role == "admin1":
                    client.auth = api.auth
                else:
                    client.cookies.update(clients[actor_role].cookies)
                demote_barrier.wait(timeout=10)
                resp = client.put(f"{members_url}/{target_subject}", json={"role": "member"})
                return resp.status_code, resp.json()

        with ThreadPoolExecutor(max_workers=2) as pool:
            d1 = pool.submit(race_demote, "admin1", actors["admin2"])
            d2 = pool.submit(race_demote, "admin2", actors["admin1"])
            demotes = sorted([d1.result(timeout=15), d2.result(timeout=15)], key=lambda item: item[0])
        # First admin succeeds (200), second either loses admin (403) or hits last-admin guard (409)
        assert demotes[0][0] == 200
        assert demotes[1][0] in (403, 409)
        final_members = call("admin1", "final-admins", "GET", members_url)
        assert final_members["admin_count"] >= 1
