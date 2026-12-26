"""Verify B04 server-side member permissions, readiness, and honest capability evidence."""

import json
import os
import secrets
import subprocess
import sys
from datetime import UTC, datetime
from pathlib import Path
from unittest.mock import Mock
from uuid import UUID, uuid4

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import delete, update
from sqlalchemy.engine import make_url
from test_experiments import excerpt

from kei_hub.api.app import create_app
from kei_hub.api.projects import DB_URL, OPERATOR, PASSWORD, database_engine
from kei_hub.modules.attempt_evidence import (
    AttemptEvidence,
    AttemptReference,
    record_evidence,
)
from kei_hub.modules.experiment_comparison import OutputAttempt, save_attempt
from kei_hub.modules.experiments import (
    ExperimentManifest,
    ExperimentRequest,
    ManifestIntegrityError,
    SuiteDefinition,
    experiments,
    freeze_experiment,
    get_experiment,
    publish_suite,
    snapshot_digest,
)
from kei_hub.modules.project_connections import (
    ConnectionExecution,
    VersionRegistration,
    _version_capabilities,
)
from kei_hub.modules.projects import LOCAL_ENTRY, Enrollment, enroll, memberships
from kei_hub.modules.run_worker import execute_once

BACKEND = Path(__file__).resolve().parents[1]
TEST_DB_URL = "KEI_HUB_B04_TEST_DATABASE_URL"
PROJECT = "b04-finance"
OTHER_PROJECT = "b04-other"
WRITER = "b04-writer"
ENV_ID = "local-smoke"
SOURCE = {"source_id": "finance-summary", "version_id": "2026-q3", "page": 2}
CAPABILITY_KEYS = (
    "answer",
    "citation",
    "execution_steps",
    "timing",
    "usage",
    "cost",
    "business_receipt",
)


def _migrate(dsn: str) -> None:
    env = {**os.environ, DB_URL: dsn}
    subprocess.check_call(
        [sys.executable, "-X", "utf8", "-B", "-m", "alembic", "upgrade", "head"],
        cwd=BACKEND,
        env=env,
        timeout=60,
    )


def _enroll_version(
    engine,
    *,
    project: str = PROJECT,
    agent_id: str = "finance-bot",
    version_id: str,
    build_sha256: str,
    subject: str = WRITER,
    mode: str = "registration_only",
    entry_ref: str = LOCAL_ENTRY,
    credential_ref: str | None = None,
) -> None:
    payload = {
        "project": {"id": project, "name": f"项目 {project}"},
        "subject": subject,
        "environment": {"id": ENV_ID, "name": "本机验证环境"},
        "agent": {"id": agent_id, "name": "财报问答助手", "framework": "Python"},
        "version": {
            "id": version_id,
            "name": f"版本 {version_id}",
            "agent_id": agent_id,
            "environment_id": ENV_ID,
            "source_commit": "a" * 40,
            "build_sha256": build_sha256,
            "mode": mode,
            "model_ref": "local:smoke",
            "prompt_ref": "local:smoke",
            "tool_ref": "local:smoke",
            "source_ref": "local:smoke",
        },
        "entry_ref": entry_ref,
    }
    if credential_ref is not None:
        payload["credential_ref"] = credential_ref
    enroll(engine, Enrollment.model_validate(payload))


def _seed_experiment_evidence(
    engine,
    *,
    project: str,
    subject: str,
    baseline_version: str,
    candidate_version: str,
    include_citation: bool,
    include_steps: bool,
) -> str:
    suite = SuiteDefinition.model_validate(
        {
            "title": "财报单题核验",
            "rule": {
                "id": "finance-rule",
                "version_id": "v1",
                "criteria": [
                    {"id": "amount", "condition": "金额换算一致", "method": "amount"},
                ],
            },
            "sources": [
                {**SOURCE, "title": "财务摘要", **excerpt("本期收入为 120 万元。")},
            ],
            "cases": [
                {
                    "id": "income",
                    "input_text": "本期收入是多少？",
                    "expected": "120 万元",
                    "critical": True,
                    "criterion_id": "amount",
                    "source": SOURCE,
                },
            ],
        }
    )
    exp_id = uuid4()
    with engine.begin() as conn:
        publish_suite(conn, subject, project, "fin-suite", f"v-{exp_id.hex[:8]}", suite)
        freeze_experiment(
            conn,
            subject,
            project,
            ExperimentRequest(
                id=exp_id,
                suite_id="fin-suite",
                suite_version_id=f"v-{exp_id.hex[:8]}",
                agent_id="finance-bot",
                baseline_version_id=baseline_version,
                candidate_version_id=candidate_version,
                as_of=datetime(2026, 12, 18, 9, 0, tzinfo=UTC),
            ),
        )
        save_attempt(
            conn,
            subject,
            project,
            exp_id,
            baseline_version,
            "income",
            OutputAttempt.model_validate(
                {
                    "attempt": 1,
                    "output": {
                        "kind": "answer",
                        "text": "120 万元",
                        "citation": SOURCE if include_citation else None,
                    },
                }
            ),
        )
        if include_steps:
            record_evidence(
                conn,
                subject,
                AttemptReference(
                    project_id=project,
                    experiment_id=exp_id,
                    version_id=baseline_version,
                    case_id="income",
                    attempt=1,
                ),
                AttemptEvidence.model_validate(
                    {
                        "collector": "sdk-local",
                        "trace_id": "trace-fin-01",
                        "steps": [
                            {
                                "id": "s1",
                                "name": "retrieve",
                                "kind": "tool",
                                "started_at": "2026-12-18T09:00:00Z",
                                "duration_ms": 140,
                                "status": "completed",
                            },
                            {
                                "id": "s2",
                                "name": "answer",
                                "kind": "model",
                                "started_at": "2026-12-18T09:00:01Z",
                                "duration_ms": 320,
                                "status": "completed",
                            },
                        ],
                    }
                ),
            )
    return str(exp_id)


def _by_key(detail: dict) -> dict[str, dict]:
    items = detail["capabilities"]["items"]
    assert tuple(item["key"] for item in items) == CAPABILITY_KEYS
    return {item["key"]: item for item in items}


def _connection_url(version: str, *, project: str = PROJECT, agent: str = "finance-bot") -> str:
    return f"/api/v1/projects/{project}/agents/{agent}/versions/{version}/connection"


def _check_url(version: str, *, project: str = PROJECT, agent: str = "finance-bot") -> str:
    return f"/api/v1/projects/{project}/agents/{agent}/versions/{version}/connection-checks"


def test_b04_permissions_capabilities_and_isolation(monkeypatch):
    dsn = os.environ.get(TEST_DB_URL)
    if not dsn:
        pytest.skip("需要 B04 隔离 PostgreSQL 测试库")
    url = make_url(dsn)
    assert url.host == "127.0.0.1" and url.port not in {5432, 55432, 55433}

    password = secrets.token_hex(24)
    secret_env = "KEI_B04_TEST_SECRET_REF"
    secret_value = "secret-marker-" + secrets.token_hex(12)
    external_entry = "https://blackbox-secret@agent.example.invalid/run"

    monkeypatch.setenv(DB_URL, dsn)
    monkeypatch.setenv(OPERATOR, WRITER)
    monkeypatch.setenv(PASSWORD, password)
    monkeypatch.setenv(secret_env, secret_value)

    _migrate(dsn)
    engine = database_engine(dsn)
    app = create_app()
    builds = {
        "v-smoke": "1" * 64,
        "v-ready": "2" * 64,
        "v-hist-full": "3" * 64,
        "v-hist-answer": "4" * 64,
        "v-hist-empty": "5" * 64,
        "v-external": "6" * 64,
        "v-cred": "7" * 64,
        "v-other": "8" * 64,
    }
    try:
        _enroll_version(engine, version_id="v-smoke", build_sha256=builds["v-smoke"])
        _enroll_version(engine, version_id="v-ready", build_sha256=builds["v-ready"])
        _enroll_version(engine, version_id="v-hist-full", build_sha256=builds["v-hist-full"], mode="historical")
        _enroll_version(engine, version_id="v-hist-answer", build_sha256=builds["v-hist-answer"], mode="historical")
        _enroll_version(engine, version_id="v-hist-empty", build_sha256=builds["v-hist-empty"], mode="historical")
        _enroll_version(engine, version_id="v-external", build_sha256=builds["v-external"], entry_ref=external_entry)
        _enroll_version(engine, version_id="v-cred", build_sha256=builds["v-cred"], credential_ref=secret_env)
        _enroll_version(engine, project=OTHER_PROJECT, version_id="v-other", build_sha256=builds["v-other"], subject="other-owner")

        exp_full = _seed_experiment_evidence(
            engine,
            project=PROJECT,
            subject=WRITER,
            baseline_version="v-hist-full",
            candidate_version="v-ready",
            include_citation=True,
            include_steps=True,
        )
        _seed_experiment_evidence(
            engine,
            project=PROJECT,
            subject=WRITER,
            baseline_version="v-hist-answer",
            candidate_version="v-ready",
            include_citation=False,
            include_steps=False,
        )

        with TestClient(app) as writer:
            writer.auth = (WRITER, password)

            # 1. Configuration ready before any check or smoke run
            ready_detail = writer.get(_connection_url("v-ready")).json()
            assert ready_detail["access"]["role"] in {"admin", "member"}
            assert ready_detail["access"]["can_write"] is True
            assert ready_detail["access"]["can_check_connection"] is True
            assert ready_detail["access"]["can_run_local_smoke"] is True
            assert ready_detail["access"]["status"] == "ready_to_run"
            assert ready_detail["capabilities"]["readiness"] == "configuration_ready"
            assert ready_detail["capabilities"]["is_historical"] is False
            assert ready_detail["capabilities"]["latest_check_at"] is None
            assert ready_detail["capabilities"]["latest_check_source"] == "none"
            ready_items = _by_key(ready_detail)
            for key in CAPABILITY_KEYS:
                assert ready_items[key]["status"] == "unknown"

            # Explicit connection check updates latest_check_source and partial business_receipt
            chk_resp = writer.post(
                _check_url("v-ready"),
                json={"id": str(uuid4()), "environment_id": ENV_ID, "build_sha256": builds["v-ready"]},
            )
            assert chk_resp.status_code == 200
            checked_ready = writer.get(_connection_url("v-ready")).json()
            assert checked_ready["capabilities"]["latest_check_source"] == "connection_check"
            assert checked_ready["capabilities"]["latest_check_at"] == chk_resp.json()["checked_at"]
            assert _by_key(checked_ready)["business_receipt"]["status"] == "partial"

            # 2. Local execution verified via real local worker — NOT external model execution
            run_resp = writer.post(
                f"/api/v1/projects/{PROJECT}/runs",
                json={
                    "agent_id": "finance-bot",
                    "version_id": "v-smoke",
                    "submission_key": str(uuid4()),
                    "input_text": "B04 本机冒烟回执检查",
                },
            )
            assert run_resp.status_code == 202
            run_id = run_resp.json()["id"]
            assert str(execute_once(engine)) == run_id

            smoke_detail = writer.get(_connection_url("v-smoke")).json()
            assert smoke_detail["capabilities"]["readiness"] == "local_execution_verified"
            assert smoke_detail["capabilities"]["latest_check_source"] == "local_smoke_receipt"
            assert smoke_detail["capabilities"]["latest_check_at"] is not None
            smoke_items = _by_key(smoke_detail)
            assert smoke_items["business_receipt"]["status"] == "available"
            assert smoke_items["business_receipt"]["source"] == "local_smoke_receipt"
            assert "本机冒烟" in smoke_items["business_receipt"]["basis"]
            assert smoke_items["timing"]["status"] == "available"
            assert smoke_items["timing"]["source"] == "local_smoke_receipt"
            # Must NOT fabricate answer/citation/steps/usage/cost from a local smoke receipt!
            for key in ("answer", "citation", "execution_steps", "usage", "cost"):
                assert smoke_items[key]["status"] == "unknown"

            # 3. Historical version with real answer + citation + execution_steps (usage & cost still unknown)
            hist_full = writer.get(_connection_url("v-hist-full")).json()
            assert hist_full["access"]["can_write"] is True
            assert hist_full["access"]["can_check_connection"] is True
            assert hist_full["access"]["can_run_local_smoke"] is False
            assert hist_full["access"]["status"] == "historical_only"
            assert hist_full["capabilities"]["readiness"] == "import_only"
            assert hist_full["capabilities"]["is_historical"] is True
            hf_items = _by_key(hist_full)
            assert hf_items["answer"]["status"] == "available"
            assert hf_items["citation"]["status"] == "available"
            assert hf_items["execution_steps"]["status"] == "available"
            assert hf_items["execution_steps"]["source"] == "attempt_evidence"
            assert hf_items["timing"]["status"] == "available"
            assert hf_items["timing"]["source"] == "attempt_evidence"
            assert hf_items["usage"]["status"] == "unknown"
            assert hf_items["cost"]["status"] == "unknown"
            assert hf_items["business_receipt"]["status"] == "unavailable"
            assert hf_items["answer"]["source_path"] == f"/api/v1/projects/{PROJECT}/experiments/{exp_full}"

            # 4. Historical version with answer-only (no citation observed -> citation unavailable, steps unknown)
            hist_ans = writer.get(_connection_url("v-hist-answer")).json()
            ha_items = _by_key(hist_ans)
            assert ha_items["answer"]["status"] == "available"
            assert ha_items["citation"]["status"] == "unavailable"
            assert ha_items["execution_steps"]["status"] == "unknown"
            assert ha_items["execution_steps"]["source"] == "none"
            assert "历史导入未采集内部执行步骤" in ha_items["execution_steps"]["basis"]
            assert ha_items["timing"]["status"] == "unknown"
            assert ha_items["usage"]["status"] == "unknown"
            assert ha_items["cost"]["status"] == "unknown"

            # 5. Historical version with NO matching experiment outputs (must not cross-contaminate)
            hist_empty = writer.get(_connection_url("v-hist-empty")).json()
            he_items = _by_key(hist_empty)
            for key in ("answer", "citation", "execution_steps", "timing", "usage", "cost"):
                assert he_items[key]["status"] == "unknown"

            # 6. External/black-box & credentialed entries — no internal step inference, zero secret leaks
            ext_detail = writer.get(_connection_url("v-external")).json()
            assert ext_detail["access"]["status"] == "unsupported_version"
            assert ext_detail["access"]["can_run_local_smoke"] is False
            assert ext_detail["capabilities"]["readiness"] == "unsupported_entry"
            assert _by_key(ext_detail)["execution_steps"]["status"] == "unknown"
            assert "外部或黑盒入口" in _by_key(ext_detail)["execution_steps"]["basis"]
            assert external_entry not in json.dumps(ext_detail, ensure_ascii=False)

            cred_detail = writer.get(_connection_url("v-cred")).json()
            assert cred_detail["capabilities"]["readiness"] == "unsupported_credentials"
            cred_dump = json.dumps(cred_detail, ensure_ascii=False)
            assert secret_env not in cred_dump and secret_value not in cred_dump

            # 7. Cross-project and invalid version -> 404
            assert writer.get(_connection_url("v-other", project=OTHER_PROJECT)).status_code == 404
            assert writer.get(_connection_url("v-nonexistent")).status_code == 404

        # 8. Readonly member & live revocation — cannot bypass server authorization
        with TestClient(app) as reader:
            reg = reader.post(
                "/api/v1/auth/register",
                json={
                    "email": "b04-readonly@example.test",
                    "display_name": "只读成员",
                    "password": secrets.token_hex(16) + "9A!",
                },
            )
            assert reg.status_code == 201
            reader_subject = reg.json()["subject"]

            # Before membership grant -> 404
            assert reader.get(_connection_url("v-smoke")).status_code == 404

            # Grant readonly membership
            with engine.begin() as conn:
                conn.execute(
                    memberships.insert().values(project_id=PROJECT, subject=reader_subject, role="readonly")
                )

            ro_smoke = reader.get(_connection_url("v-smoke")).json()
            # Version itself supports local smoke, BUT caller is readonly!
            assert ro_smoke["registration"]["local_run_available"] is True
            assert ro_smoke["access"]["role"] == "readonly"
            assert ro_smoke["access"]["can_write"] is False
            assert ro_smoke["access"]["can_check_connection"] is False
            assert ro_smoke["access"]["can_run_local_smoke"] is False
            assert ro_smoke["access"]["status"] == "readonly_role"

            # Direct write attempts remain blocked by server with 403 FORBIDDEN_READONLY_ROLE
            ro_check = reader.post(
                _check_url("v-smoke"),
                json={"id": str(uuid4()), "environment_id": ENV_ID, "build_sha256": builds["v-smoke"]},
            )
            assert ro_check.status_code == 403 and ro_check.json()["code"] == "FORBIDDEN_READONLY_ROLE"

            ro_run = reader.post(
                f"/api/v1/projects/{PROJECT}/runs",
                json={
                    "agent_id": "finance-bot",
                    "version_id": "v-smoke",
                    "submission_key": str(uuid4()),
                    "input_text": "只读成员禁止提交",
                },
            )
            assert ro_run.status_code == 403 and ro_run.json()["code"] == "FORBIDDEN_READONLY_ROLE"

            # Promote to admin -> now allowed
            with engine.begin() as conn:
                conn.execute(
                    update(memberships)
                    .where(memberships.c.project_id == PROJECT, memberships.c.subject == reader_subject)
                    .values(role="admin")
                )
            admin_smoke = reader.get(_connection_url("v-smoke")).json()
            assert admin_smoke["access"]["role"] == "admin"
            assert admin_smoke["access"]["can_write"] is True
            assert admin_smoke["access"]["can_check_connection"] is True
            assert admin_smoke["access"]["can_run_local_smoke"] is True
            assert admin_smoke["access"]["status"] == "ready_to_run"

            # Revoke membership -> immediate 404 on both GET and POST
            with engine.begin() as conn:
                conn.execute(
                    delete(memberships).where(
                        memberships.c.project_id == PROJECT, memberships.c.subject == reader_subject
                    )
                )
            assert reader.get(_connection_url("v-smoke")).status_code == 404
            assert (
                reader.post(
                    _check_url("v-smoke"),
                    json={"id": str(uuid4()), "environment_id": ENV_ID, "build_sha256": builds["v-smoke"]},
                ).status_code
                == 404
            )

        # 9. Real PostgreSQL integrity & source-attribution regressions
        with TestClient(app) as writer:
            writer.auth = (WRITER, password)

            # 9a. Two same-env, same-build experiments on v-hist-two-exp: one uncited (high UUID), one cited (low UUID)
            _enroll_version(
                engine,
                version_id="v-hist-two",
                build_sha256="9" * 64,
                mode="historical",
            )
            exp_uncited = _seed_experiment_evidence(
                engine,
                project=PROJECT,
                subject=WRITER,
                baseline_version="v-hist-two",
                candidate_version="v-ready",
                include_citation=False,
                include_steps=False,
            )
            exp_cited = _seed_experiment_evidence(
                engine,
                project=PROJECT,
                subject=WRITER,
                baseline_version="v-hist-two",
                candidate_version="v-ready",
                include_citation=True,
                include_steps=True,
            )
            two_items = _by_key(writer.get(_connection_url("v-hist-two")).json())
            assert two_items["answer"]["status"] == "available"
            assert two_items["citation"]["status"] == "available"
            assert two_items["citation"]["source_path"] == f"/api/v1/projects/{PROJECT}/experiments/{exp_cited}"
            assert two_items["execution_steps"]["source_path"] == f"/api/v1/projects/{PROJECT}/experiments/{exp_cited}"
            assert two_items["answer"]["source_path"] in {
                f"/api/v1/projects/{PROJECT}/experiments/{exp_uncited}",
                f"/api/v1/projects/{PROJECT}/experiments/{exp_cited}",
            }

            # 9b. Tamper manifest_sha256 on exp_cited -> must reject tampered experiment (citation drops to unavailable, steps to unknown)
            with engine.begin() as conn:
                conn.execute(
                    update(experiments)
                    .where(experiments.c.project_id == PROJECT, experiments.c.id == UUID(exp_cited))
                    .values(manifest_sha256="0" * 64)
                )
                with pytest.raises(ManifestIntegrityError):
                    get_experiment(conn, WRITER, PROJECT, UUID(exp_cited))

            # One bad (tampered exp_cited) + one good (valid exp_uncited) -> valid uncited answer still visible, tampered citation/steps rejected!
            after_tamper = _by_key(writer.get(_connection_url("v-hist-two")).json())
            assert after_tamper["answer"]["status"] == "available"
            assert after_tamper["answer"]["source_path"] == f"/api/v1/projects/{PROJECT}/experiments/{exp_uncited}"
            assert after_tamper["citation"]["status"] == "unavailable"
            assert after_tamper["citation"]["source_path"] == f"/api/v1/projects/{PROJECT}/experiments/{exp_uncited}"
            assert after_tamper["execution_steps"]["status"] == "unknown"
            assert after_tamper["execution_steps"]["source_path"] is None
            assert after_tamper["timing"]["status"] == "unknown"
    finally:
        app.state.auth_engine.dispose()
        engine.dispose()


def test_b04_historical_evidence_integrity_and_source_attribution_unit():
    """Cover wrong environment, bad manifest digest, wrong ownership, bad/good mix, and citation orderings."""
    project = "hist-unit-project"
    agent = "sample-agent"
    base_ver = {
        "id": "history-v1",
        "name": "Synthetic history",
        "agent_id": agent,
        "environment_id": "env-a",
        "source_commit": "a" * 40,
        "build_sha256": "b" * 64,
        "mode": "historical",
        "model_ref": "sample",
        "prompt_ref": "sample",
        "tool_ref": "sample",
        "source_ref": "sample",
    }
    reg = VersionRegistration(
        project_id=project,
        agent_id=agent,
        version_id=base_ver["id"],
        environment_id="env-a",
        build_sha256="b" * 64,
        source_commit="a" * 40,
        mode="historical",
        entry_kind="unknown_or_external",
        local_run_available=False,
        source_path=f"/api/v1/projects/{project}",
    )
    high_id = UUID("eeeeeeee-eefe-4e4e-8e8e-eeeeeeeeeeee")
    low_id = UUID("11111111-1111-4111-8111-111111111111")
    citation = {"source_id": "sample", "version_id": "v1", "page": 2}
    trace = {
        "collector": "sdk-local",
        "trace_id": "trace-1",
        "steps": [
            {
                "id": "step-1",
                "name": "lookup",
                "kind": "tool",
                "started_at": "2026-12-18T08:00:00Z",
                "duration_ms": 40,
                "status": "completed",
            }
        ],
    }

    def make_manifest(exp_id: UUID, *, manifest_project: str = project, **ver_changes):
        return ExperimentManifest.model_validate(
            {
                "id": exp_id,
                "project_id": manifest_project,
                "as_of": "2026-12-18T08:00:00Z",
                "suite": {
                    "suite_id": "sample-suite",
                    "version_id": "v1",
                    "title": "Synthetic suite",
                    "rule": {
                        "id": "sample",
                        "version_id": "v1",
                        "criteria": [{"id": "check", "condition": "Check"}],
                    },
                    "sources": [],
                    "cases": [
                        {
                            "id": "sample",
                            "criterion_id": "check",
                            "input_text": "Q?",
                            "expected": "1",
                            "critical": True,
                        }
                    ],
                },
                "baseline": {**base_ver, **ver_changes},
                "candidate": {**base_ver, "id": "candidate-v2"},
            }
        ).model_dump(mode="json")

    def exp_row(snapshot: dict, *, row_id: UUID | None = None, digest: str | None = None):
        return {
            "id": row_id or UUID(snapshot["id"]),
            "manifest": snapshot,
            "manifest_sha256": digest or snapshot_digest(snapshot),
        }

    def ans_row(exp_id: UUID, cited: bool):
        return {
            "experiment_id": exp_id,
            "output": {"kind": "answer", "text": "120 万元", "citation": citation if cited else None},
        }

    def ev_row(exp_id: UUID, digest: str | None = None):
        return {"experiment_id": exp_id, "evidence": trace, "sha256": digest or snapshot_digest(trace)}

    def run_case(manifests, outputs, traces):
        conn = Mock()
        conn.execute.side_effect = [
            Mock(**{"mappings.return_value.all.return_value": rows})
            for rows in (manifests, outputs, traces)
        ]
        caps = _version_capabilities(
            conn, reg, ConnectionExecution(status="insufficient_evidence", receipt=None), None
        )
        return {item.key: item for item in caps.items}

    valid_high = make_manifest(high_id)
    valid_low = make_manifest(low_id)

    # 1. Wrong environment with identical build -> rejected
    wrong_env = run_case(
        [exp_row(make_manifest(high_id, environment_id="env-b"))],
        [ans_row(high_id, True)],
        [ev_row(high_id)],
    )
    assert wrong_env["answer"].status == "unknown"
    assert wrong_env["citation"].status == "unknown"
    assert wrong_env["execution_steps"].status == "unknown"
    assert wrong_env["timing"].status == "unknown"

    # 2. Bad manifest_sha256 -> rejected
    bad_digest = run_case(
        [exp_row(valid_high, digest="0" * 64)],
        [ans_row(high_id, True)],
        [ev_row(high_id)],
    )
    assert bad_digest["answer"].status == "unknown"
    assert bad_digest["citation"].status == "unknown"
    assert bad_digest["execution_steps"].status == "unknown"

    # 3. Wrong ownership (manifest.project_id != registration.project_id OR row.id != manifest.id) -> rejected
    wrong_proj = run_case(
        [exp_row(make_manifest(high_id, manifest_project="other-project"))],
        [ans_row(high_id, True)],
        [ev_row(high_id)],
    )
    assert wrong_proj["answer"].status == "unknown"
    wrong_row_id = run_case(
        [exp_row(valid_high, row_id=low_id)],
        [ans_row(low_id, True)],
        [ev_row(low_id)],
    )
    assert wrong_row_id["answer"].status == "unknown"

    # 4. One bad experiment + one good experiment -> good experiment is accepted without cross-contamination
    mixed_bad_good = run_case(
        [exp_row(make_manifest(high_id, environment_id="env-b")), exp_row(valid_low)],
        [ans_row(high_id, True), ans_row(low_id, False)],
        [ev_row(high_id), ev_row(low_id, digest="0" * 64)],
    )
    assert mixed_bad_good["answer"].status == "available"
    assert mixed_bad_good["answer"].source_path == f"/api/v1/projects/{project}/experiments/{low_id}"
    assert mixed_bad_good["citation"].status == "unavailable"
    assert mixed_bad_good["citation"].source_path == f"/api/v1/projects/{project}/experiments/{low_id}"
    assert mixed_bad_good["execution_steps"].status == "unavailable"

    # 5. Two valid experiments, only one has citation — BOTH row orderings must attribute citation to the cited one!
    order_a = run_case(
        [exp_row(valid_high), exp_row(valid_low)],
        [ans_row(high_id, False), ans_row(low_id, True)],
        [],
    )
    assert order_a["answer"].source_path == f"/api/v1/projects/{project}/experiments/{high_id}"
    assert order_a["citation"].source_path == f"/api/v1/projects/{project}/experiments/{low_id}"

    order_b = run_case(
        [exp_row(valid_low), exp_row(valid_high)],
        [ans_row(low_id, False), ans_row(high_id, True)],
        [],
    )
    assert order_b["answer"].source_path == f"/api/v1/projects/{project}/experiments/{low_id}"
    assert order_b["citation"].source_path == f"/api/v1/projects/{project}/experiments/{high_id}"

    # 6. One damaged step evidence + one valid step evidence -> valid step evidence accepted with exact source_path
    mixed_ev = run_case(
        [exp_row(valid_high), exp_row(valid_low)],
        [ans_row(high_id, True)],
        [ev_row(high_id, digest="0" * 64), ev_row(low_id)],
    )
    assert mixed_ev["execution_steps"].status == "available"
    assert mixed_ev["execution_steps"].source_path == f"/api/v1/projects/{project}/experiments/{low_id}"
    assert "代表记录" in mixed_ev["execution_steps"].basis
    assert "最近一次" not in mixed_ev["execution_steps"].basis
    assert mixed_ev["timing"].status == "available"
    assert mixed_ev["timing"].source_path == f"/api/v1/projects/{project}/experiments/{low_id}"
    assert "步骤累计耗时 40 ms" in mixed_ev["timing"].basis
    assert "最近一次" not in mixed_ev["timing"].basis
