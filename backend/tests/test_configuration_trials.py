"""Exercise fixed configurations through the project API and the local executor."""

import hashlib
import json
import os
from concurrent.futures import ThreadPoolExecutor
from threading import Barrier, Lock
from uuid import uuid4

import pytest
import test_assessments
from fastapi.testclient import TestClient
from sqlalchemy import func, select
from test_assessments import MEMBER, PILOT, PLANS, PROJECT_URL, plan_body
from test_run_queue import enrollment

from kei_hub.api.projects import PASSWORD
from kei_hub.modules import trial_execution
from kei_hub.modules.assessment_runs import assessment_runs
from kei_hub.modules.configuration_trials import configuration_trials
from kei_hub.modules.projects import enroll, memberships
from kei_hub.modules.run_queue import runs
from kei_hub.modules.trial_execution import trial_effects

database = test_assessments.database
pilot = test_assessments.pilot
CONNECTION_NAME = "财务核对"
CONNECTIONS = PROJECT_URL + "/model-connections"
LIMIT = {"max_external_calls": 2, "max_cost_cents": 5, "currency": "CNY"}


def connection_body():
    return {
        "agent_id": "runner",
        "agent_version_id": "v1",
        "model": "local-sha256-v1",
        "participant_prompt": "用财务题本回答。",
        "scoring_prompt": "核对输出是否依据指定题本。",
        "parameters": {"seed": 17, "max_output_bytes": 32},
        "price_list": {
            "source": "test-local-tariff",
            "version": "one",
            "currency": "CNY",
            "participant_per_call_micros": 12_000,
            "scoring_per_call_micros": 8_000,
        },
    }


def publish(client, version, body=None):
    url = f"{CONNECTIONS}/{CONNECTION_NAME}/versions/{version}"
    response = client.put(url, json=body if body is not None else connection_body())
    assert response.status_code == 200, response.text
    assert client.get(url).content == response.content
    return response.json()


def trial_path(client, version="v1"):
    body = {**plan_body(), "version_id": version, "budget": LIMIT}
    response = client.post(PLANS, json=body)
    assert response.status_code == 201, response.text
    return f"{PLANS}/{body['id']}/configuration-trials"


def trial_body(version="v1", **limits):
    return {
        "id": str(uuid4()),
        "case_id": "income",
        "connection": {"name": CONNECTION_NAME, "version": version},
        "budget": {**LIMIT, **limits},
    }


def submit(client, path, body, *, replay=False):
    response = client.post(path, json=body)
    assert response.status_code == 201, response.text
    assert response.headers["x-idempotent-replay"] == str(replay).lower()
    assert client.get(f"{path}/{body['id']}").content == response.content
    return response.json()["snapshot"]


def concurrent_submissions(pilot, path, body):
    barrier = Barrier(6)

    def submit_request(_):
        with TestClient(pilot.app) as client:
            barrier.wait(timeout=10)
            return client.post(path, json=body, auth=(MEMBER, os.environ[PASSWORD]))

    with ThreadPoolExecutor(max_workers=6) as pool:
        return list(pool.map(submit_request, range(6)))


def test_fixed_input_separates_model_prompt_and_parameter_versions(pilot):
    path = trial_path(pilot)
    definition = connection_body()
    first = publish(pilot, "v1")
    second = publish(pilot, "v2", {**definition, "model": "local-blake2s-v1"})
    third = publish(pilot, "v3", {**definition, "scoring_prompt": "核对出处。"})
    assert pilot.get(CONNECTIONS).json() == [
        {"name": CONNECTION_NAME, "version": version} for version in ("v1", "v2", "v3")
    ]

    initial_request = trial_body()
    baseline, other_model, other_scoring = [
        submit(pilot, path, request)
        for request in (initial_request, trial_body("v2"), trial_body("v3"))
    ]
    assert [result["connection"] for result in (baseline, other_model, other_scoring)] == [
        first,
        second,
        third,
    ]
    assert baseline["input"] == other_model["input"] == other_scoring["input"]
    for result in (baseline, other_model, other_scoring):
        selected = result["connection"]["snapshot"]
        assert result["status"] == "completed" and result["reserved_micros"] == 20_000
        assert result["source"] == "synthetic"
        assert result["provider_receipt"] is None and result["provider_bill"] is None
        participant, scoring = result["calls"]
        assert participant["receipt"]["model"] == selected["model"]
        assert participant["receipt"]["prompt_sha256"] == selected["participant_prompt"]["sha256"]
        assert participant["receipt"]["parameters"] == selected["parameters"]
        assert scoring["receipt"]["model"] == selected["scoring_model"]
        assert scoring["receipt"]["prompt_sha256"] == selected["scoring_prompt"]["sha256"]
        assert scoring["receipt"]["parameters"] == selected["scoring_parameters"]
        assert all(call["charge"]["kind"] == "estimated" for call in result["calls"])
        assert all(call["usage"]["tool_calls"] == 0 for call in result["calls"])
        run = pilot.get(result["run"]["source_path"]).json()
        assert run["sha256"] == result["run"]["sha256"]
        assert (
            run["snapshot"]["evidence"]["final_output_summary"] == participant["receipt"]["output"]
        )
        assert len(run["snapshot"]["evidence"]["steps"]) == 1
    assert baseline["calls"][0]["receipt"]["output"] != other_model["calls"][0]["receipt"]["output"]
    assert (
        baseline["calls"][1]["receipt"]["prompt_sha256"]
        == other_model["calls"][1]["receipt"]["prompt_sha256"]
    )
    assert baseline["calls"][0]["request_sha256"] == other_scoring["calls"][0]["request_sha256"]
    assert (
        baseline["calls"][0]["receipt"]["output"] == other_scoring["calls"][0]["receipt"]["output"]
    )
    assert (
        baseline["calls"][1]["receipt"]["output"] != other_scoring["calls"][1]["receipt"]["output"]
    )

    changed = {
        **definition,
        "parameters": {"seed": 31, "max_output_bytes": 16},
        "price_list": {
            **definition["price_list"],
            "version": "two",
            "participant_per_call_micros": 1000,
        },
    }
    initial_url = CONNECTIONS + f"/{CONNECTION_NAME}/versions/v1"
    assert pilot.put(initial_url, json=changed).json()["code"] == "IDEMPOTENCY_CONFLICT"
    publish(pilot, "v4", changed)
    updated = submit(pilot, path, trial_body("v4"))
    assert updated["calls"][0]["receipt"]["parameters"]["values"] == changed["parameters"]
    assert updated["calls"][0]["usage"]["output_bytes"] == 16
    assert updated["calls"][0]["charge"]["price_version"] == "two"
    assert updated["reserved_micros"] == 9000
    assert submit(pilot, path, initial_request, replay=True) == baseline


def test_budget_unknown_price_and_connection_boundaries(pilot, database):
    path = trial_path(pilot)
    definition = connection_body()
    publish(pilot, "v1")
    publish(pilot, "missing", {**definition, "price_list": None})
    publish(
        pilot,
        "missing-scoring",
        {
            **definition,
            "price_list": {**definition["price_list"], "scoring_per_call_micros": None},
        },
    )
    publish(
        pilot,
        "other-currency",
        {
            **definition,
            "price_list": {**definition["price_list"], "currency": "USD"},
        },
    )
    publish(pilot, "other-model", {**definition, "model": "unavailable-model"})
    stops = [
        (trial_body(max_external_calls=0), "call_budget", "participant", 0),
        (trial_body(max_cost_cents=1), "cost_budget", "participant", 0),
        (trial_body(max_external_calls=1), "call_budget", "evaluator", 1),
        (trial_body("missing"), "price_unknown", "participant", 0),
        (trial_body("missing-scoring"), "price_unknown", "evaluator", 1),
        (trial_body("other-currency"), "price_currency_mismatch", "participant", 0),
        (trial_body("other-model"), "model_unavailable", "participant", 0),
    ]
    for body, reason, scope, count in stops:
        stopped = submit(pilot, path, body)
        assert (stopped["status"], stopped["stop_reason"], stopped["blocked_scope"]) == (
            "stopped",
            reason,
            scope,
        )
        assert len(stopped["calls"]) == count and stopped["reserved_micros"] == count * 12_000
        assert bool(stopped["run"]) == bool(count)
    assert (
        pilot.post(path, json=trial_body(max_external_calls=3)).json()["code"]
        == "TRIAL_BUDGET_MISMATCH"
    )

    external = enrollment(PILOT, MEMBER, "v2", "external:isolated")
    credentialed = enrollment(PILOT, MEMBER, "v3").model_copy(
        update={"credential_ref": "AUDIT_CREDENTIAL_REF"}
    )
    for registration in (external, credentialed):
        enroll(database, registration)
        version = registration.version.id
        config = publish(pilot, version, {**definition, "agent_version_id": version})
        assert not config["snapshot"]["registration"]["local_run_available"]
        assert "AUDIT_CREDENTIAL_REF" not in json.dumps(config)
        assert (
            pilot.post(path, json=trial_body(version)).json()["code"] == "TRIAL_CONNECTION_MISMATCH"
        )
        stopped = submit(pilot, trial_path(pilot, version), trial_body(version))
        assert stopped["stop_reason"] == "entry_unavailable" and stopped["calls"] == []


def test_execution_failure_and_concurrent_replay(pilot, database, monkeypatch):
    path = trial_path(pilot)
    publish(pilot, "v1")
    request = trial_body()
    entered = []
    lock = Lock()
    original = trial_execution.call_model

    def observe(payload, fault, *, model):
        scope = json.loads(payload)["scope"]
        with lock:
            entered.append((scope, hashlib.sha256(payload).hexdigest()))
        return original(payload, "model_timeout" if scope == "evaluator" else fault, model=model)

    monkeypatch.setattr(trial_execution, "call_model", observe)
    responses = concurrent_submissions(pilot, path, request)
    assert [r.status_code for r in responses] == [201] * 6
    assert sorted(r.headers["x-idempotent-replay"] for r in responses) == ["false"] + ["true"] * 5
    assert len({r.content for r in responses}) == 1
    failed = responses[0].json()["snapshot"]
    assert failed["status"] == "failed" and failed["stop_reason"] is None
    assert entered == [(call["scope"], call["request_sha256"]) for call in failed["calls"]]
    assert failed["calls"][1]["receipt"] is None and failed["calls"][1]["status"] == "timeout"
    assert failed["calls"][1]["usage"]["output_bytes"] is None
    assert submit(pilot, path, request, replay=True) == failed
    assert (
        pilot.post(path, json={**request, "budget": {**LIMIT, "max_external_calls": 1}}).status_code
        == 409
    )
    assert len(entered) == 2

    with database.connect() as conn:
        for table, count in (
            (configuration_trials, 1),
            (assessment_runs, 1),
            (runs, 0),
            (trial_effects, 0),
        ):
            assert conn.scalar(select(func.count()).select_from(table)) == count


@pytest.mark.parametrize(
    ("fault", "before_retry", "final_status", "retry_calls"),
    [
        ("final-write", ["succeeded", "succeeded"], "completed", 0),
        ("final-commit", ["succeeded", "succeeded"], "completed", 0),
        ("scoring-reservation", ["succeeded"], "completed", 1),
        ("participant-receipt", ["unknown"], "unknown", 0),
        ("scoring-receipt", ["succeeded", "unknown"], "unknown", 0),
    ],
)
def test_retry_reuses_durable_attempts(pilot, database, monkeypatch, fault, before_retry,
                                     final_status, retry_calls):
    path = trial_path(pilot)
    definition = connection_body()
    definition["price_list"]["scoring_per_call_micros"] = 12_000
    publish(pilot, "v1", definition)
    body = trial_body(max_cost_cents=3)
    read_path = f"{path}/{body['id']}"
    original = trial_execution.call_model
    entered = []

    def observe(payload, fault, *, model):
        with database.connect() as conn:
            reserved = conn.scalar(select(configuration_trials.c.checkpoint))["calls"][-1]
        assert reserved["status"] == "unknown" and reserved["receipt"] is None
        assert reserved["scope"] == json.loads(payload)["scope"]
        assert reserved["request_sha256"] == hashlib.sha256(payload).hexdigest()
        entered.append(reserved["id"])
        return original(payload, fault, model=model)

    monkeypatch.setattr(trial_execution, "call_model", observe)
    condition = {
        "final-write": "NEW.snapshot IS NOT NULL",
        "final-commit": "NEW.snapshot IS NOT NULL",
        "scoring-reservation": "NEW.checkpoint #>> '{calls,1,status}' = 'unknown'",
        "participant-receipt": "NEW.checkpoint #>> '{calls,0,status}' = 'succeeded'",
        "scoring-receipt": "NEW.checkpoint #>> '{calls,1,status}' = 'succeeded'",
    }[fault]
    timing = "CONSTRAINT TRIGGER" if fault == "final-commit" else "TRIGGER"
    action = "AFTER" if fault == "final-commit" else "BEFORE"
    deferred = "DEFERRABLE INITIALLY DEFERRED" if fault == "final-commit" else ""
    with database.begin() as conn:
        conn.exec_driver_sql(f"""
            CREATE FUNCTION reject_trial_update() RETURNS trigger LANGUAGE plpgsql AS $$
            BEGIN
                IF {condition} THEN RAISE EXCEPTION 'controlled trial write failure'; END IF;
                RETURN NEW;
            END;
            $$
        """)
        conn.exec_driver_sql(f"""
            CREATE {timing} reject_trial_update {action} UPDATE ON evaluation_configuration_trials
            {deferred} FOR EACH ROW EXECUTE FUNCTION reject_trial_update()
        """)

    failed = pilot.post(path, json=body)
    assert failed.status_code == 503, failed.text
    checkpoint = pilot.get(read_path)
    assert checkpoint.status_code == 200, checkpoint.text
    assert checkpoint.json()["attempt_evidence"] == "checkpointed"
    pending = checkpoint.json()["snapshot"]
    assert pending["run"] is None and pending["reserved_micros"] == 12_000 * len(before_retry)
    assert [call["status"] for call in pending["calls"]] == before_retry
    assert [call["id"] for call in pending["calls"]] == entered
    with database.begin() as conn:
        assert conn.scalar(select(configuration_trials.c.snapshot)) is None
        assert conn.scalar(select(func.count()).select_from(assessment_runs)) == 0
        conn.exec_driver_sql("DROP TRIGGER reject_trial_update ON evaluation_configuration_trials")

    changed = {**body, "budget": {**body["budget"], "max_external_calls": 1}}
    assert pilot.post(path, json=changed).json()["code"] == "IDEMPOTENCY_CONFLICT"
    responses = concurrent_submissions(pilot, path, body)
    assert [r.status_code for r in responses] == [201] * 6
    assert sorted(r.headers["x-idempotent-replay"] for r in responses) == ["false"] + ["true"] * 5
    assert len({r.content for r in responses}) == 1
    final = responses[0].json()["snapshot"]
    assert len(entered) == len(before_retry) + retry_calls <= 2
    assert [call["id"] for call in final["calls"]] == entered
    assert final["status"] == final_status and final["reserved_micros"] <= 30_000
    assert final["calls"][:len(before_retry)] == pending["calls"]
    if final_status == "unknown":
        unconfirmed = final["calls"][-1]
        assert unconfirmed["ended_at"] is None and unconfirmed["receipt"] is None
        assert all(value is None for value in unconfirmed["usage"].values())
    assert submit(pilot, path, body, replay=True) == final
    with database.connect() as conn:
        assert conn.scalar(select(func.count()).select_from(configuration_trials)) == 1
        assert conn.scalar(select(func.count()).select_from(assessment_runs)) == int(bool(final["run"]))


def test_project_isolation_at_selection_execution_and_readback(pilot, database):
    path = trial_path(pilot)
    publish(pilot, "v1")
    body = trial_body()
    saved = submit(pilot, path, body)
    private, empty = "private-models", "empty-models"
    enroll(database, enrollment(private, "another-owner"))
    enroll(database, enrollment(empty, MEMBER))
    for project in (private, empty):
        foreign_path = path.replace(f"/projects/{PILOT}/", f"/projects/{project}/")
        connection_url = f"{CONNECTIONS}/{CONNECTION_NAME}/versions/v1"
        connection_url = connection_url.replace(f"/projects/{PILOT}/", f"/projects/{project}/")
        assert pilot.get(connection_url).status_code == 404
        assert pilot.get(f"{foreign_path}/{body['id']}").status_code == 404
        assert pilot.post(foreign_path, json=body).status_code == 404
    with database.begin() as conn:
        conn.execute(
            memberships.update().filter_by(project_id=PILOT, subject=MEMBER).values(role="readonly")
        )
    assert pilot.get(f"{path}/{body['id']}").json()["snapshot"] == saved
    assert pilot.post(path, json=body).status_code == 403
