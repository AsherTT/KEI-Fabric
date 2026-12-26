"""S4.0c contracts on real PostgreSQL, including legacy rows and competing workers."""

import os
import secrets
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timedelta, timezone
from threading import Event
from uuid import UUID, uuid4

import pytest
import sqlalchemy as sa
from fastapi.testclient import TestClient
from sqlalchemy.engine import make_url
from sqlalchemy.exc import IntegrityError
from starlette.routing import compile_path
from test_auth import account
from test_experiment_comparison import (
    LEGACY_ID,
    LEGACY_SHA256,
    PAIR_ID,
    PREFIX,
    PRIVATE_PROJECT,
    PROJECT,
    SUBJECT,
    WORKFLOW_ID,
    _seed_0007_diagnosis,
    answer,
    freeze,
    output_path,
    register_projects,
    request_for,
    save,
    seed_comparisons,
    seed_portal_workflow,
    suite_definition,
)
from test_experiments import initial_suite, migrate, plan_body
from test_run_queue import enrollment, submit_body

from kei_hub.api.app import create_app
from kei_hub.api.projects import DB_URL, OPERATOR, PASSWORD, database_engine
from kei_hub.modules import verifier
from kei_hub.modules.experiments import (
    ExperimentRequest,
    experiments,
    freeze_experiment,
    snapshot_digest,
)
from kei_hub.modules.issues import issues, retests
from kei_hub.modules.projects import enroll, memberships, projects, versions
from kei_hub.modules.run_queue import runs

PROJECT_API = PREFIX.removesuffix("/experiments")
OLD_REVISION = "0008_auth_users_sessions"


@pytest.fixture
def database(monkeypatch):
    dsn = os.getenv("KEI_HUB_S4_0C_TEST_DATABASE_URL")
    if not dsn:
        pytest.skip("需要 S4.0c 隔离 PostgreSQL")
    url = make_url(dsn)
    assert url.host == "127.0.0.1" and url.database == "kei_fabric_s4_0c_test"
    assert url.port and url.port not in {5432, 55432, 55433}
    schema = "hardening_" + uuid4().hex
    admin = database_engine(dsn)
    scoped = url.update_query_dict({"options": f"-csearch_path={schema}"}).render_as_string(
        hide_password=False
    )
    engine = database_engine(scoped)
    monkeypatch.setenv(DB_URL, scoped)
    monkeypatch.setenv(OPERATOR, SUBJECT)
    monkeypatch.setenv(PASSWORD, secrets.token_urlsafe(32))
    try:
        with admin.begin() as conn:
            conn.execute(sa.schema.CreateSchema(schema))
        yield engine
    finally:
        engine.dispose()
        with admin.begin() as conn:
            conn.execute(sa.schema.DropSchema(schema, cascade=True))
        admin.dispose()


@pytest.fixture
def http(database):
    migrate("upgrade", "head")
    register_projects(database)
    app = create_app()
    try:
        with TestClient(app) as client:
            client.auth = (SUBJECT, os.environ[PASSWORD])
            yield client
    finally:
        app.state.auth_engine.dispose()


@pytest.fixture
def shanghai_session(http):
    with http.app.state.auth_engine.begin() as conn:
        conn.exec_driver_sql("SET TIME ZONE 'Asia/Shanghai'")
        return conn.exec_driver_sql("SELECT pg_backend_pid()").scalar_one()


def request_diagnosis(client):
    result = client.post(
        PROJECT_API + "/diagnoses",
        json={
            "experiment_id": WORKFLOW_ID,
            "version_id": "v2",
            "case_id": "income",
            "attempt": 1,
            "max_rechecks": 1,
        },
    )
    assert result.status_code == 202, result.text
    return UUID(result.json()["id"])


def assert_error(response, status, code):
    assert response.status_code == status, response.text
    error = response.json()
    assert set(error) == {"code", "detail"} and error["code"] == code
    assert isinstance(error["detail"], str) and error["detail"].strip()
    assert response.headers["cache-control"] == "no-store"


def test_expired_worker_resumes_checkpoints_and_cannot_overwrite(database, http, monkeypatch):
    seed_portal_workflow(http)
    job = request_diagnosis(http)
    entered, resume_old = Event(), Event()
    original = verifier.judge_case

    def pause_first_recheck(*args):
        if not entered.is_set():
            entered.set()
            assert resume_old.wait(20)
        return original(*args)

    monkeypatch.setattr(verifier, "judge_case", pause_first_recheck)
    diagnosis = verifier.diagnoses
    with ThreadPoolExecutor(max_workers=1) as pool:
        old = pool.submit(verifier.execute_diagnosis_once, database)
        try:
            assert entered.wait(10)
            # This independent connection can immediately lock the row during graph execution.
            with database.begin() as conn:
                claim = (
                    conn.execute(
                        sa.select(diagnosis).filter_by(id=job).with_for_update(nowait=True)
                    )
                    .mappings()
                    .one()
                )
                assert (
                    claim["claimed_by"] and claim["attempt_count"] == 1 and claim["report"] is None
                )
                assert claim["lease_expires_at"] > claim["claimed_at"]
            assert verifier.claim_diagnosis(database, "second") is None
            reader = verifier.DiagnosisCheckpointer(database, claim)
            config = {"configurable": {"thread_id": reader.thread_id, "checkpoint_ns": ""}}
            saved = reader.get_tuple(config)
            assert saved.checkpoint["channel_values"]["report"]["verification"]["calls_used"] == 0
            with database.begin() as conn:
                conn.execute(
                    diagnosis.update()
                    .filter_by(id=job)
                    .values(lease_expires_at=sa.func.now() - timedelta(seconds=1))
                )
            # Reclaim even if the worker name is reused: attempt_count also fences the old owner.
            second = verifier.claim_diagnosis(database, claim["claimed_by"])
            assert second["attempt_count"] == 2 and second["report"] is None
            interim = verifier.DiagnosisReport.model_validate(
                saved.checkpoint["channel_values"]["report"]
            )
            assert not verifier.finish_diagnosis(database, claim, interim)
            with pytest.raises(verifier.DiagnosisLeaseLost):
                reader.put_writes(saved.config, [("report", {})], "stale-task")
            with database.begin() as conn:
                conn.execute(
                    diagnosis.update()
                    .filter_by(id=job)
                    .values(lease_expires_at=sa.func.now() - timedelta(seconds=1))
                )
            assert verifier.execute_diagnosis_once(database) == job
        finally:
            resume_old.set()
        assert old.result(timeout=10) is None

    with database.connect() as conn:
        row = conn.execute(sa.select(diagnosis).filter_by(id=job)).mappings().one()
        assert row["attempt_count"] == 3 and row["report"]["verification"]["calls_used"] == 1
        assert all(row[name] is None for name in ("claimed_by", "claimed_at", "lease_expires_at"))
    fresh_reader = verifier.DiagnosisCheckpointer(database, row)
    history = list(fresh_reader.list(config))
    assert sum(step.metadata["source"] == "input" for step in history) == 1
    assert history[0].parent_config == saved.config
    assert fresh_reader.get_tuple(saved.config).checkpoint == saved.checkpoint
    assert any(step.pending_writes for step in history)
    assert verifier.execute_diagnosis_once(database) is None


def test_manifest_v1_digest_and_all_v2_candidates(http):
    legacy = freeze(http, LEGACY_ID, "legacy", initial_suite())
    assert legacy["manifest_sha256"] == snapshot_digest(legacy["manifest"]) == LEGACY_SHA256
    assert (
        "candidates" not in legacy["manifest"]
        and "created_at" not in legacy["manifest"]["candidate"]
    )
    freeze(http, PAIR_ID, "paired", suite_definition("多版本冻结"))
    experiment_id = str(uuid4())
    body = request_for(experiment_id, "paired")
    del body["candidate_version_id"]
    body["candidate_version_ids"] = ["v3", "v2"]
    response = http.post(PREFIX, json=body)
    assert response.status_code == 201, response.text
    frozen = response.json()
    manifest = frozen["manifest"]
    assert manifest["schema_version"] == 2 and manifest["baseline"]["created_at"]
    assert [v["id"] for v in manifest["candidates"]] == ["v3", "v2"]
    assert manifest["candidate"] == manifest["candidates"][0]
    assert frozen["manifest_sha256"] == snapshot_digest(manifest)
    assert http.post(PREFIX, json={**body, "candidate_version_id": "v3"}).json() == frozen
    for invalid in ([], ["v2"], ["v2", "v2"], ["v1", "v2"], [f"v{i}" for i in range(2, 13)]):
        assert http.post(PREFIX, json={**body, "candidate_version_ids": invalid}).status_code == 422
    assert http.post(PREFIX, json={**body, "candidate_version_id": "v2"}).status_code == 422
    assert (
        http.post(PREFIX, json={**body, "candidate_version_ids": ["missing", "v2"]}).status_code
        == 404
    )
    assert_error(
        http.post(PREFIX, json={**body, "candidate_version_ids": ["v2", "v3"]}),
        409,
        "IDEMPOTENCY_CONFLICT",
    )
    for version, value in [("v1", "120 万元"), ("v2", "110 万元"), ("v3", "120 万元")]:
        save(http, experiment_id, version, "income", answer(value))
    link = f"{PREFIX}/{experiment_id}/comparison"
    default = http.get(link).json()
    other = http.get(link, params={"candidate_version_id": "v2"}).json()
    assert default["candidate_version_id"] == "v3" and default["regressions"] == 0
    assert other["candidate_version_id"] == "v2" and other["regressions"] == 1
    assert other["available_candidates"] == manifest["candidates"]
    assert other["manifest"] == default["manifest"] == manifest
    assert other["manifest_sha256"] == default["manifest_sha256"] == frozen["manifest_sha256"]
    for invalid in ("v1", "unknown"):
        assert http.get(link, params={"candidate_version_id": invalid}).status_code == 404
    assert (
        http.put(output_path(experiment_id, "unknown", "income"), json=answer("1 元")).status_code
        == 404
    )
    assert http.get(f"{PREFIX}/{LEGACY_ID}").json() == legacy


def test_v2_freeze_retries_across_session_timezones(database, http, shanghai_session):
    freeze(http, LEGACY_ID, "legacy", initial_suite())
    body = {**request_for(PAIR_ID, "legacy"), "candidate_version_ids": ["v2", "v3"]}
    first = http.post(PREFIX, json=body)
    assert first.status_code == 201, first.text

    engine = http.app.state.auth_engine
    engine.dispose()
    with engine.begin() as conn:
        conn.exec_driver_sql("SET TIME ZONE 'UTC'")
        assert conn.exec_driver_sql("SELECT pg_backend_pid()").scalar_one() != shanghai_session
    retry = http.post(PREFIX, json=body)
    assert retry.status_code == 201, retry.text
    assert retry.content == first.content == http.get(f"{PREFIX}/{PAIR_ID}").content
    frozen = first.json()
    manifest = frozen["manifest"]
    assert snapshot_digest(manifest) == frozen["manifest_sha256"]
    versions_in_manifest = [manifest["baseline"], manifest["candidate"], *manifest["candidates"]]
    assert all(version["created_at"].endswith("Z") for version in versions_in_manifest)

    # Candidate 01 froze these same instants with the original session's offset.
    for version in versions_in_manifest:
        created = datetime.fromisoformat(version["created_at"])
        version["created_at"] = created.astimezone(timezone(timedelta(hours=8))).isoformat()
    frozen["manifest_sha256"] = snapshot_digest(manifest)
    with database.begin() as conn:
        conn.execute(
            experiments.update().filter_by(project_id=PROJECT, id=UUID(PAIR_ID)).values(**frozen)
        )
    assert http.get(f"{PREFIX}/{PAIR_ID}").json() == frozen
    retry = http.post(PREFIX, json=body)
    assert retry.status_code == 201, retry.text
    assert retry.json() == frozen


@pytest.mark.usefixtures("shanghai_session")
def test_v1_list_preserves_frozen_as_of_and_sorts_by_instant(http):
    legacy = freeze(http, LEGACY_ID, "legacy", initial_suite())
    assert legacy["manifest_sha256"] == LEGACY_SHA256
    first = "2026-11-28T01:00:00Z"
    later = "2026-11-28T01:00:00.500000Z"  # Sorts before the whole second as text.
    later_id = str(UUID(int=1))
    body = {**request_for(later_id, "legacy"), "as_of": later}
    response = http.post(PREFIX, json=body)
    assert response.status_code == 201, response.text
    default = http.get(PREFIX)
    assert default.status_code == 200, default.text
    assert [(row["id"], row["as_of"]) for row in default.json()] == [
        (later_id, later),
        (LEGACY_ID, first),
    ]
    for sort, expected in (("as_of", [first, later]), ("-as_of", [later, first])):
        ordered = http.get(PREFIX, params={"sort": sort})
        assert ordered.status_code == 200, ordered.text
        assert [row["as_of"] for row in ordered.json()] == expected


def test_list_offsets_respect_postgres_bigint_limit(http):
    maximum = 9_223_372_036_854_775_807
    for path in ("/api/v1/projects", PREFIX, PROJECT_API + "/runs"):
        last = http.get(path, params={"offset": maximum})
        assert last.status_code == 200 and last.json() == [], path
        overflow = http.get(path, params={"offset": maximum + 1})
        assert overflow.status_code == 422, (path, overflow.text)
        assert overflow.json()["detail"][0]["loc"] == ["query", "offset"]


def test_conflicts_have_machine_codes_and_readable_detail(http):
    with TestClient(http.app) as signed_in:
        data = account()
        assert signed_in.post("/api/v1/auth/register", json=data).status_code == 201
        assert_error(
            signed_in.post("/api/v1/auth/register", json=data), 409, "EMAIL_ALREADY_REGISTERED"
        )
    path = PROJECT_API + "/runs"
    body = submit_body("固定输入")
    assert http.post(path, json=body).status_code == 202
    assert_error(
        http.post(path, json={**body, "input_text": "其他输入"}), 409, "IDEMPOTENCY_CONFLICT"
    )
    seed_portal_workflow(http)
    response = http.post(
        PROJECT_API + "/diagnoses",
        json={
            "experiment_id": WORKFLOW_ID,
            "version_id": "v2",
            "case_id": "citation",
            "attempt": 1,
        },
    )
    assert_error(response, 409, "DIAGNOSIS_NOT_APPLICABLE")


def test_independent_issue_id_idempotency_and_frozen_decision(database, http):
    seed_portal_workflow(http)
    diagnosis_id = request_diagnosis(http)
    assert verifier.execute_diagnosis_once(database) == diagnosis_id
    path = PROJECT_API + "/issues"
    body = {"diagnosis_id": str(diagnosis_id), "assignee": SUBJECT}
    with ThreadPoolExecutor(max_workers=2) as pool:
        responses = list(pool.map(lambda _: http.post(path, json=body), range(2)))
    assert all(response.status_code == 201 for response in responses)
    issue = responses[0].json()
    assert issue == responses[1].json()
    assert issue["id"] != issue["diagnosis_id"] == issue["diagnosis"]["id"] == str(diagnosis_id)
    assert UUID(issue["id"]).version == 4
    assert http.get(f"{path}/{diagnosis_id}").status_code == 404
    enroll(database, enrollment(PROJECT, "another-member"))
    assert_error(
        http.post(path, json={**body, "assignee": "another-member"}), 409, "IDEMPOTENCY_CONFLICT"
    )
    endpoint = f"{path}/{issue['id']}/retests"
    retest = http.post(endpoint, json={"repair_version_id": "v3", "control_case_id": "citation"})
    assert retest.status_code == 201
    assert retest.json()["issue_id"] == issue["id"]
    decision = endpoint + "/" + retest.json()["id"] + "/decision"
    hold = {"choice": "hold", "reason": "缺少复测结果"}
    saved = http.put(decision, json=hold).json()
    assert http.put(decision, json=hold).json() == saved
    assert_error(
        http.put(decision, json={**hold, "reason": "试图改写"}), 409, "RETEST_ALREADY_DECIDED"
    )
    workflow = http.get(f"{PREFIX}/{WORKFLOW_ID}/cases/income/workflow").json()
    assert workflow["issue"] == issue and workflow["retest"] == saved
    standalone = uuid4()
    with database.begin() as conn:
        conn.execute(
            issues.insert().values(
                project_id=PROJECT, id=standalone, assignee=SUBJECT, opened_by=SUBJECT
            )
        )
    unlinked = http.get(f"{path}/{standalone}")
    assert unlinked.status_code == 200 and unlinked.json()["diagnosis"] is None
    assert http.get(f"{path.replace(PROJECT, PRIVATE_PROJECT)}/{standalone}").status_code == 404


def test_scoped_pagination_sort_ties_and_version_time(database, http):
    with database.begin() as conn:
        conn.execute(projects.update().filter_by(id=PROJECT).values(name="同名"))
    for key in ("alpha", "beta"):
        record = enrollment(key, SUBJECT)
        record.project.name = "同名"
        enroll(database, record)
    detail = http.get(PROJECT_API).json()
    assert all(
        datetime.fromisoformat(version["created_at"]).tzinfo for version in detail["versions"]
    )
    assert [p["id"] for p in http.get("/api/v1/projects").json()] == ["alpha", "beta", PROJECT]
    ids = [str(UUID(int=index)) for index in (4, 2, 3)]
    for key in ids:
        freeze(http, key, "pagination", suite_definition("同题本"))
    run_ids = []
    for i in range(51):
        submitted = http.post(PROJECT_API + "/runs", json=submit_body(f"运行{i}"))
        assert submitted.status_code == 202, submitted.text
        run_ids.append(submitted.json()["id"])
    with database.begin() as conn:
        conn.execute(
            runs.update().where(runs.c.project_id == PROJECT).values(created_at=sa.func.now())
        )
    paths = [
        ("/api/v1/projects", "-name", [PROJECT, "beta", "alpha"]),
        (PREFIX, "as_of", sorted(ids)),
        (PROJECT_API + "/runs", "-created_at", sorted(run_ids, reverse=True)),
    ]
    for path, sort, expected in paths:
        for offset in (0, 1, len(expected) + 1):
            page = http.get(path, params={"sort": sort, "limit": 1, "offset": offset})
            assert page.status_code == 200 and int(page.headers["X-Total-Count"]) == len(expected)
            assert [row["id"] for row in page.json()] == expected[offset : offset + 1]
        for invalid in ({"limit": 0}, {"limit": 101}, {"offset": -1}, {"sort": "unknown"}):
            assert http.get(path, params=invalid).status_code == 422
    history = http.get(PROJECT_API + "/runs")
    assert int(history.headers["X-Total-Count"]) == 51 and len(history.json()) == 50
    assert len(http.get(PROJECT_API + "/runs?limit=100").json()) == 51
    for path in (PREFIX, PROJECT_API + "/runs"):
        private = http.get(path.replace(PROJECT, PRIVATE_PROJECT))
        assert private.status_code == 404 and "X-Total-Count" not in private.headers


def test_readonly_member_admin_and_nonmember_routes(database, http):
    seed_portal_workflow(http)
    rid = http.post(PROJECT_API + "/runs", json=submit_body("已有运行")).json()["id"]
    version = enrollment(PROJECT, SUBJECT).version
    scenario_content = {
        "name": "核对本期收入",
        "goal": "按已发布题本核对金额",
        "suite_id": "finance",
        "suite_version_id": "portal-workflow",
        "case_ids": ["income"],
    }
    created = http.post(PROJECT_API + "/scenarios", json=scenario_content)
    assert created.status_code == 201, created.text
    draft = created.json()
    scenario_path = f"/scenarios/{draft['id']}"
    revision = {"expected_revision": draft["revision"]}
    published = http.post(PROJECT_API + scenario_path + "/versions", json=revision)
    assert published.status_code == 201, published.text
    trial_plan = plan_body()
    trial_plan["suite_version_id"] = "portal-workflow"
    trial_plan["scenarios"][0]["checks"][1]["source"] = (
        suite_definition("已发布题本")["cases"][0]["source"]
    )
    trial_plan["budget"] = {"max_external_calls": 2, "max_cost_cents": 5, "currency": "CNY"}
    assert http.post(PROJECT_API + "/assessments", json=trial_plan).status_code == 201
    model_path = "/model-connections/finance-reference/versions/v1"
    model_body = {
        "agent_id": version.agent_id, "agent_version_id": version.id, "model": "local-sha256-v1",
        "participant_prompt": "核对收入。", "scoring_prompt": "核对出处。", "parameters": {},
        "price_list": {
            "source": "matrix", "version": "one", "currency": "CNY",
            "participant_per_call_micros": 1000, "scoring_per_call_micros": 1000,
        },
    }
    assert http.put(PROJECT_API + model_path, json=model_body).status_code == 200
    trial_path = f"/assessments/{trial_plan['id']}/configuration-trials"
    trial_body = {
        "id": str(uuid4()), "case_id": "income", "budget": trial_plan["budget"],
        "connection": {"name": "finance-reference", "version": "v1"},
    }
    calibration_path = f"/calibrations/{uuid4()}"
    sample_path = calibration_path + f"/samples/{uuid4()}"
    with TestClient(http.app) as session:
        registered = session.post("/api/v1/auth/register", json=account())
        assert registered.status_code == 201
        subject = registered.json()["subject"]
        report = {"kind": "report", "report_id": str(uuid4())}
        comparison_variant = {"standard": {"kind": "published", "version": 1}, "cases": {"income": report}}
        feedback = f"/case-candidates/{uuid4()}"
        feedback_reason = {"expected_revision": 1, "reason": "核对权限"}
        patrol_id = str(uuid4())
        window = {"start_at": "2026-12-04T00:00:00Z", "end_at": "2026-12-05T00:00:00Z"}
        cohort = {**window, "agent_id": version.agent_id, "version_id": version.id}
        cutover_change = {"id": str(uuid4()), "expected_version": 0, "reason": "核对切换权限"}
        targets = [
            ("PUT", "/cutover", {
                **cutover_change, "mode": "dual_read", "authoritative_writer": "legacy",
                "enforce_single_writer": True,
            }),
            ("POST", "/cutover/rollback", cutover_change),
            ("PUT", "/cutover/view-preference", {"preferred_view": "legacy"}),
            ("POST", "/cutover/dual-read-comparisons", {
                "id": str(uuid4()), "legacy": {"kind": "assessment_report", "run_id": "permission-test"},
                "scenario_report_id": str(uuid4()),
            }),
            ("PUT", f"/cutover/closeout/assessments/{trial_plan['id']}/configuration-trials/{uuid4()}/settlement", {
                "trial_sha256": "1" * 64, "evidence_ref": "local:test", "reason": "核对结算权限",
            }),
            ("PUT", f"/operations/patrols/{patrol_id}", {
                "authorized_subject": subject, "scope": window, "sampling": {"limit": 2},
            }),
            ("POST", "/operations/patrol-runs", {"id": str(uuid4()), "patrol_id": patrol_id}),
            ("POST", "/operations/comparisons", {
                "id": str(uuid4()), "baseline": cohort, "candidate": {**cohort, "version_id": "v2"},
            }),
            ("POST", "/case-candidates", {
                "source": {"kind": "compliance", "reference_id": "matrix", "summary": "人工核对"},
                "authorization": {"subject": subject, "scope": ["triage"]},
            }),
            ("PUT", feedback + "/triage", {**feedback_reason, "attribution": "case_error"}),
            ("POST", feedback + "/dispositions", {**feedback_reason, "choice": "rejected"}),
            ("POST", feedback + "/approvals", {
                **feedback_reason,
                "target": {"kind": "issue", "assignee": subject, "source": {**report, "criterion_id": "amount"}},
            }),
            (
                "PUT", f"/scenario-comparisons/{uuid4()}",
                {"scenario_id": draft["id"], "baseline": {**comparison_variant, "id": "base"},
                 "candidates": [{**comparison_variant, "id": name} for name in ("next", "third")]},
            ),
            (
                "PUT", calibration_path,
                {"scenario_id": draft["id"], "baseline_version": 1,
                 "holdout_curator": "curator", "reviewers": ["reviewer-a", "reviewer-b"]},
            ),
            (
                "PUT", sample_path,
                {"purpose": "calibration", "report_id": str(uuid4()), "target": {"kind": "workflow"},
                 "source": {"group": "sample", "reference": "local:sample", "version": "one",
                            "item": "row", "origin": "synthetic"}},
            ),
            ("PUT", sample_path + "/adjudication", {"verdict": "passed", "basis": "对照原件"}),
            ("PUT", calibration_path + "/freeze", {"candidate_version": 1, "basis": "冻结证据"}),
            ("PUT", calibration_path + "/holdout-validation", None),
            ("PUT", model_path, model_body),
            ("POST", trial_path, trial_body),
            (
                "POST",
                f"/assessments/{trial_plan['id']}/scenarios/income/tools/finance-excerpt/versions/v1/queries",
                {
                    "id": str(uuid4()),
                    "arguments": {
                        "business_date": "2026-12-06",
                        "source": trial_plan["scenarios"][0]["checks"][1]["source"],
                    },
                },
            ),
            (
                "POST",
                f"/agents/{version.agent_id}/versions/{version.id}/connection-checks",
                {
                    "id": str(uuid4()),
                    "environment_id": version.environment_id,
                    "build_sha256": version.build_sha256,
                },
            ),
            ("POST", "/scenarios", scenario_content),
            ("PUT", scenario_path, {**scenario_content, **revision, "name": "更新收入核对"}),
            ("POST", scenario_path + "/versions", revision),
            (
                "POST",
                scenario_path + f"/versions/{published.json()['version']}/reports/v2",
                {
                    "kind": "import",
                    "agent_id": version.agent_id,
                    "version_id": version.id,
                    "case_id": "income",
                    "record": {
                        "run_id": "report-matrix",
                        "source": "synthetic",
                        "coverage": "partial",
                        "steps": [],
                    },
                },
            ),
            ("POST", "/assessments", plan_body()),
            (
                "POST",
                f"/assessments/{uuid4()}/scenarios/income/run-records",
                {"run_id": "sample", "source": "synthetic", "coverage": "partial", "steps": []},
            ),
            (
                "POST",
                f"/assessments/{uuid4()}/trial-batches",
                {"id": str(uuid4()), "case_id": "income", "mode": "independent", "planned": 3},
            ),
            ("POST", f"/assessments/{trial_plan['id']}/trial-batches/{uuid4()}/cancel", None),
            ("POST", "/runs", submit_body("只读不可提交")),
            ("POST", f"/runs/{rid}/cancel", None),
            ("PUT", "/suites/finance/versions/other", initial_suite()),
            ("POST", "/experiments", request_for(str(uuid4()), "portal-workflow")),
            ("PUT", f"/experiments/{WORKFLOW_ID}/outputs/v2/income/2", answer("120 万元")),
            (
                "PUT",
                f"/experiments/{WORKFLOW_ID}/outputs/v2/income/1/evidence",
                {
                    "trace_id": "test",
                    "collector": "local",
                    "steps": [
                        {
                            "id": "a",
                            "name": "a",
                            "kind": "node",
                            "started_at": "2026-01-01T00:00:00Z",
                            "duration_ms": 1,
                            "status": "completed",
                        }
                    ],
                },
            ),
            (
                "POST",
                "/diagnoses",
                {
                    "experiment_id": WORKFLOW_ID,
                    "version_id": "v2",
                    "case_id": "income",
                    "attempt": 1,
                },
            ),
            ("POST", "/issues", {"diagnosis_id": str(uuid4()), "assignee": SUBJECT}),
            (
                "POST",
                f"/issues/{uuid4()}/retests",
                {"repair_version_id": "v3", "control_case_id": "citation"},
            ),
            (
                "PUT",
                f"/issues/{uuid4()}/retests/{uuid4()}/decision",
                {"choice": "hold", "reason": "待复核"},
            ),
            ("POST", f"/quality/reviews/{uuid4()}/actions", {
                "action": "route", "destination": "collect_evidence", "request_id": str(uuid4()),
                "expected_revision": 1, "expected_position": 0, "reason": "核对权限", "confirmed": True,
                "anchor": {
                    "source": "report", "id": str(uuid4()), "sha256": "1" * 64, "variant": None,
                    "case_id": "income", "round": 1, "criterion": "amount", "standard_sha256": "2" * 64,
                    "run_id": "permission-matrix", "run_sha256": "3" * 64,
                    "answer_step": "reply", "answer_sha256": "4" * 64,
                },
            }),
            ("POST", f"/quality/issues/{uuid4()}/retests", {
                "issue_sha256": "1" * 64, "confirmed": True,
                "source": {"id": str(uuid4()), "repair_version_id": "v2", "control_case_id": "profit",
                           "original_control": report, "repair_cases": {"income": report}},
            }),
            ("PUT", "/settings", {
                "expected_revision": 0,
                "connection_mode": "test_environment",
                "retrieval_policy": "readonly_pinned",
                "budget_currency": "CNY",
                "trace_capture_mode": "redacted_steps",
                "trace_retention_days": 30,
                "diagnostic_rule_replay": "once",
            }),
            ("PUT", f"/members/{SUBJECT}", {"role": "admin"}),
        ]
        # Exercise every currently published project mutation with a valid request body.
        published = {
            (method.upper(), path): compile_path(path)[0]
            for path, operations in http.app.openapi()["paths"].items()
            if path.startswith("/api/v1/projects/")
            for method, spec in operations.items()
            if method in {"post", "put", "delete", "patch"}
            # Blind votes use a distinct project assignment and are covered in test_calibration.
            if spec["operationId"] not in {"previewTrialBatch", "castCalibrationVote"}
        }
        covered = set()
        for method, suffix, _ in targets:
            matches = [
                (verb, path)
                for (verb, path), pattern in published.items()
                if verb == method and pattern.fullmatch(PROJECT_API + suffix)
            ]
            assert len(matches) == 1, (method, suffix, matches)
            assert matches[0] not in covered, matches[0]
            covered.add(matches[0])
        assert covered == published.keys()
        for method, suffix, body in targets:
            assert session.request(method, PROJECT_API + suffix, json=body).status_code == 404
        enroll(database, enrollment(PROJECT, subject))
        membership = memberships.update().filter_by(project_id=PROJECT, subject=subject)
        with database.begin() as conn:
            conn.execute(membership.values(role="readonly"))
        enroll(database, enrollment(PROJECT, subject))
        for suffix in (
            "",
            "/runs",
            f"/runs/{rid}/record",
            "/experiments",
            f"/experiments/{WORKFLOW_ID}/comparison",
            f"/experiments/{WORKFLOW_ID}/outputs/v2/income/1/evidence",
        ):
            assert session.get(PROJECT_API + suffix).status_code == 200
        for method, suffix, body in targets:
            response = session.request(method, PROJECT_API + suffix, json=body)
            if suffix == "/cutover/view-preference":
                assert response.status_code == 200
                assert response.json() == {"preferred_view": "legacy", "effective_view": "legacy"}
                continue
            assert_error(response, 403, "FORBIDDEN_READONLY_ROLE")
            assert response.json()["detail"] == "当前项目成员角色为只读，无权执行写入操作"
        for role in ("member", "admin"):
            with database.begin() as conn:
                conn.execute(membership.values(role=role))
            assert session.post(PROJECT_API + "/runs", json=submit_body(role)).status_code == 202
            assert session.put(PROJECT_API + model_path, json=model_body).status_code == 200
            result = session.post(PROJECT_API + trial_path, json={**trial_body, "id": str(uuid4())})
            assert result.status_code == 201 and result.json()["snapshot"]["status"] == "completed"
        with pytest.raises(IntegrityError), database.begin() as conn:
            conn.execute(membership.values(role="invalid"))


def test_populated_migration_round_trip(database):
    migrate("upgrade", OLD_REVISION)
    register_projects(database)
    app = create_app()
    try:
        with TestClient(app) as client:
            client.auth = (SUBJECT, os.environ[PASSWORD])
            prior_project = client.get(PROJECT_API)
            assert prior_project.status_code == 200
            assert all("created_at" not in version for version in prior_project.json()["versions"])
            legacy = freeze(client, LEGACY_ID, "legacy", initial_suite())
            seed_comparisons(client)
            d1, d2 = [
                _seed_0007_diagnosis(client, database, {"status": "missing"}) for _ in range(2)
            ]
    finally:
        app.state.auth_engine.dispose()
    old_columns = {c["name"] for c in sa.inspect(database).get_columns(issues.name)}
    issue_data = {"project_id": PROJECT, "assignee": SUBJECT, "opened_by": SUBJECT}
    retest_data = {
        "project_id": PROJECT,
        "experiment_id": UUID(PAIR_ID),
        "repair_version_id": "v3",
        "control_case_id": "citation",
        "control_original": {"attempt": None, "status": "unjudged"},
    }
    r1, r2, r3, i2, i3, i4 = (uuid4() for _ in range(6))
    with database.begin() as conn:
        conn.execute(issues.insert().values(**issue_data, id=d1))
        conn.execute(retests.insert().values(**retest_data, id=r1, issue_id=d1))

    migrate("upgrade", "head")
    body = ExperimentRequest.model_validate(
        {
            **request_for(str(uuid4()), "paired"),
            "candidate_version_ids": ["v2", "v3"],
        }
    )
    with database.begin() as conn:
        assert conn.scalar(sa.select(issues.c.diagnosis_id).filter_by(id=d1)) == d1
        assert conn.scalar(sa.select(verifier.diagnoses.c.attempt_count).filter_by(id=d1)) == 0
        assert set(conn.scalars(sa.select(memberships.c.role))) == {"member"}
        frozen = freeze_experiment(conn, SUBJECT, PROJECT, body)
        times = (
            conn.execute(sa.select(versions.c.created_at).order_by(*versions.primary_key.columns))
            .scalars()
            .all()
        )
        conn.execute(
            memberships.update()
            .filter_by(project_id=PROJECT, subject=SUBJECT)
            .values(role="readonly")
        )
        conn.execute(
            issues.insert(),
            [
                {**issue_data, "id": key, "diagnosis_id": diagnosis}
                for key, diagnosis in ((i2, d2), (i3, None), (i4, None))
            ],
        )
        conn.execute(
            retests.insert(),
            [{**retest_data, "id": key, "issue_id": issue} for key, issue in ((r2, i2), (r3, i3))],
        )
    with pytest.raises(IntegrityError), database.begin() as conn:
        conn.execute(issues.insert().values(**issue_data, id=uuid4(), diagnosis_id=d2))
    with pytest.raises(IntegrityError), database.begin() as conn:
        conn.execute(
            issues.insert().values(
                project_id="missing-project", id=uuid4(), assignee=SUBJECT, opened_by=SUBJECT
            )
        )
    completed = verifier.execute_diagnosis_once(database)
    assert completed in {d1, d2}
    claim = verifier.claim_diagnosis(database, "roundtrip")
    cp = verifier.diagnosis_checkpoints
    with database.connect() as conn:
        checkpoints = conn.execute(sa.select(cp).order_by(*cp.primary_key.columns)).all()
        assert checkpoints
    migrate("downgrade", OLD_REVISION)
    inspector = sa.inspect(database)
    assert {c["name"] for c in inspector.get_columns(issues.name)} == old_columns
    assert "diagnosis_checkpoints" not in inspector.get_table_names()
    assert inspector.get_foreign_keys(issues.name)[0]["constrained_columns"] == ["project_id", "id"]
    with database.connect() as conn:
        assert set(conn.scalars(sa.select(issues.c.id))) == {d1, d2}
        assert dict(conn.execute(sa.select(retests.c.id, retests.c.issue_id)).all()) == {
            r1: d1,
            r2: d2,
        }

    migrate("upgrade", "head")
    migrate("check")
    with database.connect() as conn:
        assert dict(conn.execute(sa.select(issues.c.id, issues.c.diagnosis_id)).all()) == {
            d1: d1,
            i2: d2,
            i3: None,
            i4: None,
        }
        assert dict(conn.execute(sa.select(retests.c.id, retests.c.issue_id)).all()) == {
            r1: d1,
            r2: i2,
            r3: i3,
        }
        assert (
            conn.scalar(
                sa.select(memberships.c.role).filter_by(project_id=PROJECT, subject=SUBJECT)
            )
            == "readonly"
        )
        assert (
            conn.execute(sa.select(versions.c.created_at).order_by(*versions.primary_key.columns))
            .scalars()
            .all()
            == times
        )
        restored_claim = (
            conn.execute(sa.select(verifier.diagnoses).filter_by(id=claim["id"])).mappings().one()
        )
        for field in ("claimed_by", "claimed_at", "lease_expires_at", "attempt_count"):
            assert restored_claim[field] == claim[field]
        assert conn.execute(sa.select(cp).order_by(*cp.primary_key.columns)).all() == checkpoints
        assert freeze_experiment(conn, SUBJECT, PROJECT, body) == frozen
        assert (
            conn.exec_driver_sql(
                "SELECT to_regnamespace('kei_s4_0c_rollback_' || md5(current_schema()))"
            ).scalar_one()
            is None
        )
    assert legacy["manifest_sha256"] == LEGACY_SHA256
