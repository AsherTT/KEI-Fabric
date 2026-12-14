"""Project operations against recorded runs and an isolated PostgreSQL registry."""

from concurrent.futures import ThreadPoolExecutor
from contextlib import ExitStack
from urllib.parse import urlencode
from uuid import UUID, uuid4

import test_scenario_library
from fastapi.testclient import TestClient
from test_auth import account
from test_calibration import ballot, holdout_body, sample_body
from test_case_candidates import feedback
from test_experiments import PROJECT, SUBJECT
from test_run_queue import enrollment
from test_scenario_comparisons import (
    LOOKUP,
    create_plan,
    local_call,
    seed_comparison_scenario,
    variant,
)
from test_scenario_scoring import imported_record

from kei_hub.modules.experiments import snapshot_digest
from kei_hub.modules.projects import enroll, memberships
from kei_hub.modules.run_worker import execute_once

api = test_scenario_library.api
database = test_scenario_library.database
PEER = "operations-peer"
WINDOW = {"start_at": "2026-12-06T00:00:00Z", "end_at": "2026-12-07T00:00:00Z"}
NEXT = {"start_at": "2026-12-07T00:00:00Z", "end_at": "2026-12-08T00:00:00Z"}


def timed_record(name, reply, location, *, day=6):
    value = imported_record(name, reply, location)
    value.update(started_at=f"2026-12-{day:02d}T13:00:00Z", ended_at=f"2026-12-{day:02d}T13:00:01Z",
                 collector="operations-fixture")
    return value


def native_observation(run_id, *, currency="USD", kind="actual", amount=1200, native=True):
    return {
        "run_id": run_id, "observed_at": "2026-12-06T13:00:01Z", "telemetry_source": "local:provider-observation",
        "origin": "synthetic", "charge": {"kind": kind, "currency": currency, "amount_micros": amount,
                                           "source": "synthetic-receipt", "price_version": "first"},
        **({"prompt_tokens": 47, "completion_tokens": 13, "total_tokens": 60, "ttft_ms": 21.5} if native else {}),
    }


def concurrent_patrol(call, requests):
    with ThreadPoolExecutor(max_workers=2) as pool:
        pending = [pool.submit(call, *request) for request in requests]
        return [future.result(timeout=30) for future in pending]


def exercise_operations(call, project, peer, actors, *, race=None, execute=None):
    prefix = f"/api/v1/projects/{project}"
    ops = prefix + "/operations"
    owner, curator = actors["owner"], actors["curator"]
    race = race or (lambda requests: concurrent_patrol(call, requests))

    def overview(role, label, want=200, **scope):
        suffix = "?" + urlencode(scope) if scope else ""
        return call(role, label, "GET", ops + "/overview" + suffix, want)

    empty = overview("readonly", "empty-project")
    assert empty["verification_status"] == "no_traffic" and empty["totals"]["total_denominator"] == 0
    assert empty["groups"] == empty["anomalies"] == []
    overview("outsider", "nonmember-overview", 404)
    peer_ops = f"/api/v1/projects/{peer}/operations"
    assert call("outsider", "other-project-empty", "GET", peer_ops + "/overview")["groups"] == []
    call("owner", "cross-project-overview", "GET", peer_ops + "/overview", 404)

    _, _, _, _, context = seed_comparison_scenario(call, project, with_lookup=True)
    scenarios = {}
    for case in ("income", "profit"):
        draft = call("owner", f"draft-{case}", "POST", prefix + "/scenarios", 201,
                     {**context, "name": f"运营场景 {case}", "case_ids": [case]})
        scenarios[case] = draft["id"]
        call("owner", f"publish-{case}", "POST", f"{prefix}/scenarios/{draft['id']}/versions", 201,
             {"expected_revision": 1})

    def create_report(name, version, case, answer, *, day=6):
        location = LOOKUP if case == "income" and answer is not None else None
        path = f"{prefix}/scenarios/{scenarios[case]}/versions/1/reports/v2"
        return call("owner", "report-" + name, "POST", path, 201, {
            "kind": "import", "agent_id": "runner", "version_id": version, "case_id": case,
            "record": timed_record(name, answer, location, day=day),
        })

    references = {}
    for version, incomes, profits in (
        ("v1", ["120 万元"] * 3, ["不合格答复"]),
        ("v2", ["120 万元"], ["不合格答复"] * 3),
        ("v3", ["120 万元", "120 万元", "52 万元"], ["不合格答复"]),
    ):
        for case, values in (("income", incomes), ("profit", profits)):
            for index, answer in enumerate(values):
                name = f"ops-{version}-{case}-{index}"
                references[name] = create_report(name, version, case, answer)
    late = create_report("ops-next-window", "v2", "income", "120 万元", day=7)

    def slice_(version, **filters):
        return {**WINDOW, "agent_id": "runner", "version_id": version, **filters}

    def compare(label, baseline, candidate, *, concurrent=True, role="owner"):
        body = {"id": str(uuid4()), "baseline": baseline, "candidate": candidate, "concurrent_control": concurrent}
        saved = call(role, label, "POST", ops + "/comparisons", 201, body)
        assert saved["sha256"] == snapshot_digest(saved["snapshot"])
        return saved, body, f"{ops}/comparisons/{body['id']}"

    mix, mix_body, mix_path = compare("sample-mix-shift", slice_("v1"), slice_("v2"))
    trend = mix["snapshot"]
    assert trend["classification"] == "sample_mix_shift" and trend["verification_status"] == "concurrent_control"
    assert trend["overall_rate_delta"] == -.5 and trend["within_type_quality_delta"] == 0
    assert trend["sample_mix_shift_delta"] == -.5
    assert (trend["baseline_numerator"], trend["baseline_denominator"], trend["candidate_numerator"], trend["candidate_denominator"]) == (3, 4, 1, 4)
    assert sorted(row["baseline"]["weight"] for row in trend["strata"]) == [.25, .75]
    assert all(row["baseline"]["pass_rate"] == row["candidate"]["pass_rate"] for row in trend["strata"])
    assert call("readonly", "read-mix", "GET", mix_path) == mix
    assert call("owner", "replay-mix", "POST", ops + "/comparisons", 201, mix_body) == mix
    changed = call("owner", "change-mix", "POST", ops + "/comparisons", 409, {**mix_body, "concurrent_control": False})
    assert changed["code"] == "IDEMPOTENCY_CONFLICT"

    quality, _, quality_path = compare("within-type-regression", slice_("v1"), slice_("v3"))
    assert quality["snapshot"]["classification"] == "quality_regression"
    assert quality["snapshot"]["within_type_quality_delta"] == -.25 and quality["snapshot"]["sample_mix_shift_delta"] == 0
    assert quality["snapshot"]["overall_rate_delta"] == -.25
    no_declaration, _, _ = compare("no-concurrent-declaration", slice_("v1"), slice_("v2"), concurrent=False)
    disjoint, _, _ = compare("staggered-windows", slice_("v1"), slice_("v2", **NEXT))
    assert no_declaration["snapshot"]["verification_status"] == disjoint["snapshot"]["verification_status"] == "missing_concurrent_control"
    assert disjoint["snapshot"]["candidate_total"] == 1 and late["snapshot"]["score"]["result"] == "passed"
    overlap, _, _ = compare("intersect-windows", slice_("v1"), slice_("v2", end_at=NEXT["end_at"]))
    assert overlap["snapshot"]["candidate_denominator"] == 4
    assert overlap["snapshot"]["effective_candidate"]["end_at"] == WINDOW["end_at"]
    same, _, _ = compare("same-cohort-not-independent", slice_("v1"), slice_("v1"))
    assert same["snapshot"]["verification_status"] == "not_conclusive"
    no_traffic, _, no_traffic_path = compare("comparison-no-traffic", slice_("v1"), slice_("v4"))
    assert no_traffic["snapshot"]["verification_status"] == "no_traffic" and no_traffic["snapshot"]["overall_rate_delta"] is None
    create_report("ops-unjudged-next-window", "v3", "income", None, day=7)
    no_evaluation, _, _ = compare("comparison-with-only-missing-evidence", slice_("v2", **NEXT), slice_("v3", **NEXT))
    assert no_evaluation["snapshot"]["candidate_total"] == 1 and no_evaluation["snapshot"]["candidate_denominator"] == 0
    assert no_evaluation["snapshot"]["verification_status"] == "not_conclusive"

    pending = create_report("ops-pending", "v1", "income", None)
    assert pending["snapshot"]["score"]["result"] == "pending"
    plan = create_plan(call, prefix, "plan-incomplete-run", "v1", LOOKUP)
    call("owner", "raw-missing-run", "POST", f"{prefix}/assessments/{plan}/scenarios/income/run-records", 201,
         timed_record("ops-missing-evidence", None, None))
    atlas = overview("owner", "explicit-denominators", **WINDOW)
    assert atlas["totals"] == {"passed": 6, "failed": 6, "pending": 1, "missing_evidence": 1,
                               "evaluated_denominator": 12, "total_denominator": 14}
    assert sum(group["total_denominator"] for group in atlas["groups"]) == 14
    assert any(item["run_id"] == "ops-missing-evidence" and item["status"] == "missing_evidence" for item in atlas["anomalies"])

    def configure(label, role, scope, sampling=None):
        patrol_id = str(uuid4())
        path = f"{ops}/patrols/{patrol_id}"
        body = {"authorized_subject": actors[role], "scope": scope, "sampling": sampling or {"percent": 100, "limit": 20}}
        value = call(role, label, "PUT", path, data=body)
        assert value["read_only"] is True
        return patrol_id, path, body

    scope = slice_("v1", scenario_id=scenarios["income"])
    patrol_id, patrol_path, config = configure("configure-patrol", "owner", scope)
    assert call("owner", "replay-config", "PUT", patrol_path, data=config) == call("readonly", "read-config", "GET", patrol_path)
    call("owner", "edit-frozen-config", "PUT", patrol_path, 409, {**config, "sampling": {"limit": 2}})
    spoof = call("member", "forged-patrol-subject", "PUT", f"{ops}/patrols/{uuid4()}", 403, config)
    assert spoof["code"] == "PATROL_FORBIDDEN"
    call("readonly", "readonly-config-write", "PUT", patrol_path, 403, config)
    call("outsider", "foreign-config", "GET", patrol_path, 404)
    call("owner", "foreign-patrol-write", "PUT", peer_ops + f"/patrols/{uuid4()}", 404, config)
    calls_path = ops + "/patrol-runs"
    body = {"id": str(uuid4()), "patrol_id": patrol_id, "provider_observations": [
        native_observation("ops-v1-income-0"),
        native_observation("ops-v1-income-1", currency="CNY", kind="estimated", amount=800, native=False),
        native_observation("ops-v1-income-2", currency="CNY", kind="unknown", amount=None, native=False),
    ]}
    call("member", "patrol-subject-mismatch", "POST", calls_path, 403, body)
    call("readonly", "readonly-patrol-start", "POST", calls_path, 403, body)
    call("owner", "patrol-cannot-claim-foreign-run", "POST", calls_path, 404, {
        **body, "provider_observations": [native_observation("outside-project")],
    })
    first, duplicate = race([
        ("owner", "patrol-concurrent-first", "POST", calls_path, 201, body),
        ("owner", "patrol-concurrent-replay", "POST", calls_path, 201, body),
    ])
    assert first == duplicate and first["sha256"] == snapshot_digest(first["snapshot"])
    patrol_run_path = f"{calls_path}/{body['id']}"
    assert call("readonly", "patrol-readback", "GET", patrol_run_path) == first
    assert call("owner", "patrol-id-content-conflict", "POST", calls_path, 409, {**body, "provider_observations": []})["code"] == "IDEMPOTENCY_CONFLICT"
    assert call("owner", "patrol-id-changed-config", "POST", calls_path, 409, {**body, "patrol_id": str(uuid4())})["code"] == "IDEMPOTENCY_CONFLICT"
    snapshot = first["snapshot"]
    assert (snapshot["population_count"], snapshot["sampled_count"], snapshot["evaluated_count"], snapshot["missing_evidence_count"]) == (4, 4, 3, 1)
    assert {item["capability"] for item in snapshot["capabilities"]} == {"auto_build_trigger", "write_isolated_shadow", "online_ab_rollout"}
    assert all(item["status"] == "deferred" and item["prerequisites"] for item in snapshot["capabilities"])
    readings = {item["run_id"]: item for item in snapshot["observations"]}
    assert readings["ops-v1-income-0"]["total_tokens"] == 60 and readings["ops-v1-income-0"]["ttft_ms"] == 21.5
    assert readings["ops-pending"]["total_tokens"] is None and readings["ops-pending"]["telemetry_source"] == "unmeasured"
    billed = call("owner", "charge-only-patrol", "POST", calls_path, 201, {
        "id": str(uuid4()), "patrol_id": patrol_id,
        "provider_observations": [{**native_observation("ops-v1-income-0", amount=1250, native=False),
                                   "observed_at": "2026-12-06T13:00:02Z"}],
    })["snapshot"]
    charge_only = next(item for item in billed["observations"] if item["run_id"] == "ops-v1-income-0")
    assert charge_only["telemetry_source"] == "unmeasured" and charge_only["total_tokens"] is None

    small_id, _, _ = configure("limited-patrol", "owner", scope, {"percent": 50, "limit": 1})
    small = call("owner", "sample-with-ratio-and-cap", "POST", calls_path, 201, {"id": str(uuid4()), "patrol_id": small_id})["snapshot"]
    assert small["population_count"] == 4 and small["sampled_count"] == 1
    assert small["evaluated_count"] + small["missing_evidence_count"] == 1
    populated = overview("readonly", "observed-usage-and-billing", **scope)
    group, = populated["groups"]
    assert group["byte_usage"]["input_bytes"] is None
    actual = next(item for item in group["provider_usage"] if item["origin"] == "synthetic")
    assert (actual["prompt_tokens"], actual["completion_tokens"], actual["total_tokens"], actual["ttft_ms"]) == (47, 13, 60, 21.5)
    assert { (item["currency"], item["kind"], item["amount_micros"]) for item in group["fees"] } == {
        ("USD", "actual", 1250), ("CNY", "estimated", 800), ("CNY", "unknown", None),
    }
    assert group["unknown_price_runs"] == 2 and len(populated["patrol_runs"]) == 3

    bad = references["ops-v3-income-2"]
    good = references["ops-v2-income-0"]
    def as_source(record):
        return {"kind": "report", "report_id": record["snapshot"]["id"]}

    comparison_id = str(uuid4())
    call("owner", "publish-critical-comparison", "PUT", f"{prefix}/scenario-comparisons/{comparison_id}", data={
        "scenario_id": scenarios["income"], "allowed_changes": ["build"],
        "baseline": variant("baseline", {"income": as_source(good)}),
        "candidates": [variant("regressed", {"income": as_source(bad)}), variant("same", {"income": as_source(good)})],
    })
    bad_source = {**as_source(bad), "criterion_id": "amount"}
    issue = call("owner", "open-operations-issue", "POST", prefix + "/issues", 201, {"assignee": owner, "source": bad_source})
    feedback_case = call("owner", "open-operations-feedback", "POST", prefix + "/case-candidates", 201, feedback(owner, bad_source))
    visible = overview("owner", "open-workload-and-anomaly")
    item = next(item for item in visible["anomalies"] if item["run_id"] == "ops-v3-income-2")
    assert item["issue_paths"] == [f"{prefix}/issues/{issue['id']}"] and item["feedback_paths"] == [f"{prefix}/case-candidates/{feedback_case['id']}"]
    assert "critical_regression" in item["reasons"] and item["comparison_path"].endswith(comparison_id)
    assert {"subject": owner, "open_issues": 1, "pending_feedback": 1} in visible["assignees"]

    study = f"{prefix}/calibrations/{uuid4()}"
    call("owner", "operations-calibration", "PUT", study, data={
        "scenario_id": scenarios["income"], "baseline_version": 1, "holdout_curator": curator, "reviewers": [actors["r1"], actors["r2"]],
    })
    intake = holdout_body("ops-protected", timed_record("ops-held", "61 万元", LOOKUP))
    intake["target"] = {"kind": "result", "criterion_id": "amount"}
    held = call("curator", "create-held-run", "PUT", f"{study}/samples/{uuid4()}", data=intake)
    private_source = {"kind": "report", "report_id": held["registration"]["report_id"], "criterion_id": "amount"}
    call("curator", "open-held-issue", "POST", prefix + "/issues", 201, {"assignee": curator, "source": private_source})
    call("curator", "open-held-feedback", "POST", prefix + "/case-candidates", 201, feedback(curator, private_source))
    config_id, _, _ = configure("configure-curator-patrol", "curator", scope)
    private_body = {"id": str(uuid4()), "patrol_id": config_id, "provider_observations": [native_observation("ops-held", amount=8123)]}
    private = call("curator", "curator-patrol-with-held-run", "POST", calls_path, 201, private_body)
    private_path = f"{calls_path}/{private_body['id']}"
    private_comparison, _, private_comparison_path = compare("curator-compares-held-run", scope,
                                                            slice_("v2", scenario_id=scenarios["income"]), role="curator")
    assert private["snapshot"]["population_count"] == 5 and private_comparison["snapshot"]["baseline_total"] == 5
    assert overview("curator", "curator-has-held-denominator", **scope)["totals"]["total_denominator"] == 5
    for role in ("owner", "member", "readonly"):
        hidden = overview(role, f"{role}-held-run-excluded", **scope)
        assert hidden == populated
        call(role, f"{role}-held-patrol-hidden", "GET", private_path, 404)
        call(role, f"{role}-held-comparison-hidden", "GET", private_comparison_path, 404)
    screened, _, _ = compare("maintainer-excludes-held-run", scope, slice_("v2", scenario_id=scenarios["income"]))
    assert screened["snapshot"]["baseline_total"] == 4
    before_freeze = overview("owner", "hidden-owner-excluded")
    assert curator not in {item["subject"] for item in before_freeze["assignees"]}
    calibration_sample = str(uuid4())
    call("owner", "add-public-calibration-sample", "PUT", f"{study}/samples/{calibration_sample}",
         data=sample_body("ops-calibration-public", references["ops-v1-income-0"], criterion="amount"))
    for role in ("r1", "r2"):
        call(role, "calibration-vote-" + role, "PUT", f"{study}/review-samples/{calibration_sample}/vote", data=ballot("passed"))
    call("owner", "freeze-held-operations-scope", "PUT", study + "/freeze", data={"candidate_version": 1, "basis": "合成隔离验证"})
    assert call("owner", "owner-sees-frozen-patrol", "GET", private_path) == private
    assert call("owner", "owner-sees-frozen-comparison", "GET", private_comparison_path) == private_comparison
    assert overview("owner", "owner-sees-frozen-fees-and-denominator", **scope)["totals"]["total_denominator"] == 5
    assert {"subject": curator, "open_issues": 1, "pending_feedback": 1} in overview("owner", "owner-sees-held-workload")["assignees"]
    for role in ("member", "readonly"):
        assert overview(role, f"{role}-still-excludes-held-run", **scope) == populated
        call(role, f"{role}-still-cannot-read-held-comparison", "GET", private_comparison_path, 404)

    if execute is not None:
        exercise_operations_ledger(call, project, execute)
    return {"ordinary_patrol": patrol_run_path, "configuration": patrol_path, "mix": mix_path, "quality": quality_path,
            "empty": no_traffic_path, "held_patrol": private_path, "held_comparison": private_comparison_path,
            "overview": ops + "/overview?" + urlencode(scope)}


def exercise_operations_ledger(call, project, execute):
    base = f"/api/v1/projects/{project}"
    plan = create_plan(call, base, "operations-ledger-plan", "v3", LOOKUP)
    body = {"agent_id": "runner", "agent_version_id": "v3", "model": "local-sha256-v1",
            "participant_prompt": "按业务日期核对。", "scoring_prompt": "核验出处。", "parameters": {},
            "price_list": {"source": "operations-local", "version": "first", "currency": "CNY",
                           "participant_per_call_micros": 1500, "scoring_per_call_micros": 500}}
    call("owner", "register-ledger-prices", "PUT", base + "/model-connections/ops-ledger/versions/v1", data=body)
    identifier = str(uuid4())
    batch = call("owner", "queue-ledger-worker", "POST", f"{base}/assessments/{plan}/trial-batches", 202, {
        "id": identifier, "mode": "independent", "planned": 1, "max_retries": 0, "case_id": "income",
        "controls": [{"trial": 1, "attempt": 1, "missing_model_price": True, "foreign_tool_currency": True}],
        "execution": {"connection": {"name": "ops-ledger", "version": "v1"},
                      "lookup": {"source": LOOKUP, "business_date": "2026-12-04"}, "apply_marker": True},
    })
    execute(UUID(identifier))
    trial = call("owner", "read-worker-ledger", "GET", batch["batch_path"] + "/trials/1")
    assert any(item["charge"]["kind"] == "unknown" for part in trial["attempts"] for item in part["calls"])
    legacy_id = str(uuid4())
    endpoint = f"{base}/assessments/{plan}/trial-batches"
    call("owner", "queue-legacy-worker-ledger", "POST", endpoint, 202, {
        "id": legacy_id, "case_id": "income", "mode": "independent", "planned": 1,
    })
    execute(UUID(legacy_id))
    legacy_trial = call("owner", "read-legacy-worker-ledger", "GET", f"{endpoint}/{legacy_id}/trials/1")
    assert any(item["charge"]["kind"] == "actual" for part in legacy_trial["attempts"] for item in part["calls"])
    overview = call("readonly", "ledger-byte-split", "GET", base + "/operations/overview?agent_id=runner&version_id=v3")
    group, = [item for item in overview["groups"] if item["byte_usage"]["input_bytes"] is not None]
    assert group["byte_usage"]["input_bytes"] > 0 and group["byte_usage"]["output_bytes"] > 0
    assert all(item["total_tokens"] is None and item["ttft_ms"] is None for item in group["provider_usage"])
    assert any(item["kind"] == "unknown" and item["amount_micros"] is None for item in group["fees"])
    assert any(item["kind"] == "actual" and item["source"] == "local_synthetic_tool_invoice" for item in group["fees"])
    assert any(item["kind"] == "estimated" and item["amount_micros"] is not None for item in group["fees"])
    assert {item["currency"] for item in group["fees"]} == {"USD", "CNY"}


def test_operations_permissions_counts_and_snapshots(api, database):
    for version in ("v2", "v3"):
        enroll(database, enrollment(PROJECT, SUBJECT, version))
    with ExitStack() as stack:
        clients, actors = {"owner": api}, {"owner": SUBJECT}
        for role in ("curator", "member", "readonly", "outsider", "r1", "r2"):
            clients[role] = stack.enter_context(TestClient(api.app))
            actors[role] = clients[role].post("/api/v1/auth/register", json=account()).json()["subject"]
            if role in {"curator", "member", "readonly"}:
                enroll(database, enrollment(PROJECT, actors[role]))
        enroll(database, enrollment(PEER, actors["outsider"]))
        with database.begin() as conn:
            conn.execute(memberships.update().filter_by(project_id=PROJECT, subject=actors["readonly"]).values(role="readonly"))

        def execute(identifier):
            assert execute_once(database) == identifier

        exercise_operations(local_call(clients), PROJECT, PEER, actors, execute=execute)


def test_operations_overview_keeps_fields_from_partial_telemetry(api):
    call = local_call({"owner": api})
    prefix, scenario, draft, _, _ = seed_comparison_scenario(call, PROJECT, with_lookup=True)
    ops = prefix + "/operations"
    scope = {**WINDOW, "scenario_id": draft["id"], "agent_id": "runner", "version_id": "v1"}
    for run_id in ("partial-telemetry", "sparse-telemetry"):
        call("owner", f"record-{run_id}", "POST", scenario + "/versions/1/reports/v2", 201, {
            "kind": "import", "agent_id": "runner", "version_id": "v1", "case_id": "income",
            "record": timed_record(run_id, "120 万元", LOOKUP),
        })
    patrol_id = str(uuid4())
    call("owner", "configure-partial-telemetry", "PUT", f"{ops}/patrols/{patrol_id}", data={
        "authorized_subject": SUBJECT, "scope": scope, "sampling": {"percent": 100, "limit": 2},
    })

    def submit(label, second, **changes):
        observation = {"run_id": "partial-telemetry", "origin": "synthetic", "telemetry_source": "local:provider-observation",
                       "observed_at": f"2026-12-06T13:00:{second:02d}Z", **changes}
        return call("owner", label, "POST", ops + "/patrol-runs", 201, {
            "id": str(uuid4()), "patrol_id": patrol_id, "provider_observations": [observation],
        })

    def overview(label):
        value = call("owner", label, "GET", ops + "/overview?" + urlencode(scope))
        group, = value["groups"]
        buckets = {(item["telemetry_source"], item["origin"]): item for item in group["provider_usage"]}
        return buckets, group["fees"]

    keys = ("prompt_tokens", "completion_tokens", "total_tokens", "ttft_ms")

    def measures(bucket):
        return tuple(bucket[name] for name in keys)

    main = ("local:provider-observation", "synthetic")
    initial = submit("complete-receipt", 1, **native_observation("partial-telemetry"))
    submit("charge-only-receipt", 2, charge=native_observation("partial-telemetry", amount=1250)["charge"])
    buckets, fees = overview("complete-usage-and-new-price")
    assert measures(buckets[main]) == (47, 13, 60, 21.5)
    assert [(item["amount_micros"], item["records"]) for item in fees] == [(1250, 1)]

    submit("ttft-only-receipt", 3, ttft_ms=29.75)
    assert measures(overview("after-ttft-only")[0][main]) == (47, 13, 60, 29.75)
    submit("token-only-receipt", 4, prompt_tokens=53, completion_tokens=17, total_tokens=70)
    buckets, new_fees = overview("after-token-only")
    assert measures(buckets[main]) == (53, 17, 70, 29.75)
    assert buckets[main]["observed_counts"] == dict.fromkeys(keys, 1) and new_fees == fees
    assert call("owner", "unchanged-patrol-receipt", "GET", f"{ops}/patrol-runs/{initial['snapshot']['id']}") == initial

    submit("provider-partial-receipt", 1, origin="provider", telemetry_source="vendor:receipt", prompt_tokens=0, ttft_ms=11.5)
    submit("different-synthetic-source", 5, telemetry_source="local:other-source", prompt_tokens=91, total_tokens=72, ttft_ms=88.0)
    submit("late-arrival-with-older-time", 2, completion_tokens=99, total_tokens=99)
    submit("never-measured-fields", 6, run_id="sparse-telemetry", telemetry_source="local:sparse", prompt_tokens=2)
    buckets, final_fees = overview("source-priority-is-per-field")
    assert measures(buckets[("vendor:receipt", "provider")]) == (0, None, None, 11.5)
    assert measures(buckets[main]) == (None, 17, None, None)
    assert measures(buckets[("local:other-source", "synthetic")]) == (None, None, 72, None)
    assert measures(buckets[("local:sparse", "synthetic")]) == (2, None, None, None)
    assert final_fees == fees


def test_operations_concurrent_control_checks_actual_judged_days(api, database):
    for version in ("v2", "v3"):
        enroll(database, enrollment(PROJECT, SUBJECT, version))
    call = local_call({"owner": api})
    prefix, scenario, draft, _, _ = seed_comparison_scenario(call, PROJECT, with_lookup=True)
    comparisons = prefix + "/operations/comparisons"
    common = {"start_at": "2026-12-01T00:00:00Z", "end_at": "2026-12-08T00:00:00Z"}
    day1 = {**common, "end_at": "2026-12-02T00:00:00Z"}
    day3 = {"start_at": "2026-12-03T00:00:00Z", "end_at": "2026-12-04T00:00:00Z"}

    def report(run_id, version, day, reply, *, hour=13):
        run = timed_record(run_id, reply, LOOKUP if reply else None, day=day)
        if hour != 13:
            run.update(started_at=f"2026-12-{day:02d}T{hour:02d}:00:00Z", ended_at=f"2026-12-{day:02d}T{hour:02d}:00:01Z")
        call("owner", run_id, "POST", scenario + "/versions/1/reports/v2", 201, {
            "kind": "import", "agent_id": "runner", "version_id": version, "case_id": "income", "record": run,
        })

    def compare(label, before, after, candidate="v2"):
        base = {"agent_id": "runner", "scenario_id": draft["id"]}
        return call("owner", label, "POST", comparisons, 201, {
            "id": str(uuid4()), "baseline": {**base, **before, "version_id": "v1"},
            "candidate": {**base, **after, "version_id": candidate}, "concurrent_control": True,
        })["snapshot"]

    report("december-first", "v1", 1, "120 万元")
    report("december-third", "v2", 3, "20 万元")
    for label, before, after in (("separate-windows", day1, day3), ("wide-window", common, common)):
        comparison = compare(label, before, after)
        assert comparison["verification_status"] == "missing_concurrent_control"
        assert comparison["baseline_denominator"] == comparison["candidate_denominator"] == 1
        assert comparison["classification"] == "quality_regression"
        assert comparison["overall_rate_delta"] == comparison["within_type_quality_delta"] == -1

    report("same-day-different-hour", "v3", 1, "20 万元", hour=17)
    paired = compare("sequential-same-day", common, common, "v3")
    assert paired["verification_status"] == "concurrent_control" and paired["within_type_quality_delta"] == -1

    report("unjudged-on-baseline-day", "v2", 1, None)
    report("baseline-later-day", "v1", 5, "120 万元")
    report("candidate-later-day", "v2", 7, "20 万元")
    sparse = compare("overlapping-span-without-common-judged-days", common, common)
    assert sparse["verification_status"] == "missing_concurrent_control"
    assert sparse["candidate_total"] == 3 and sparse["candidate_denominator"] == 2
