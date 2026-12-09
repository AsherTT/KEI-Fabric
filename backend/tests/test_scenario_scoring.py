"""Published financial standards and recorded answers through the project API."""

from copy import deepcopy

import test_scenario_library
from fastapi.testclient import TestClient
from test_auth import account
from test_experiments import PROJECT, initial_suite, plan_body
from test_run_queue import enrollment
from test_scenario_library import PROJECT_URL, SCENARIOS, SUITE_URL, body, read

from kei_hub.modules.assessment_runs import assessment_runs
from kei_hub.modules.experiments import snapshot_digest
from kei_hub.modules.projects import enroll, memberships

api = test_scenario_library.api
database = test_scenario_library.database
FINANCE_VERSION = "with-result-checks"
LOCATION = {"source_id": "sample", "version_id": "first", "page": 2}
CITATION = "citation-page"
PLANS = f"{PROJECT_URL}/assessments"
RECORDS = f"{PROJECT_URL}/run-records"


def financial_suite():
    suite = initial_suite()
    rule = suite["rule"]
    rule["version_id"] = FINANCE_VERSION
    for criterion in rule["criteria"]:
        criterion["method"] = criterion["id"]
    rule["criteria"].append(
        {"id": CITATION, "method": "citation_page", "condition": "引用指定资料版本与页码"}
    )
    income, profit = suite["cases"]
    income["result_checks"] = [
        {"criterion_id": "amount", "required": True, "expected": "120 万元", "source": LOCATION},
        {"criterion_id": CITATION, "required": True, "source": LOCATION},
    ]
    profit["result_checks"] = [
        {"criterion_id": "refusal", "required": True, "expected": "资料不足"},
    ]
    return suite


def freeze_inputs(api, suite):
    read(api.put(f"{SUITE_URL}/{FINANCE_VERSION}", json=suite))
    draft = read(api.post(SCENARIOS, json=body(suite_version_id=FINANCE_VERSION)), 201)
    versions = f"{SCENARIOS}/{draft['id']}/versions"
    published = read(api.post(versions, json={"expected_revision": 1}), 201)
    plan = plan_body()
    plan["suite_version_id"] = FINANCE_VERSION
    plan["scenarios"].append({**deepcopy(plan["scenarios"][0]), "case_id": "profit"})
    frozen = read(api.post(PLANS, json=plan), 201)
    return published, frozen, f"{versions}/1"


def imported_record(run_id, reply, citation):
    answer = None if reply is None else {"text": reply, "citation": citation, "step_id": "reply"}
    return {
        "run_id": run_id,
        "source": "synthetic",
        "coverage": "partial" if citation is None else "complete",
        "status": "unknown" if reply is None else "completed",
        "final_output_summary": "合成运行摘要",
        "steps": []
        if answer is None
        else [{"id": "reply", "kind": "model", "status": "completed"}],
        "annotations": {"source_ref": "finance-fixture", "schema_version": "1", "answer": answer},
    }


def save_record(api, plan, case_id, record):
    path = f"{PLANS}/{plan['manifest']['id']}/scenarios/{case_id}/run-records"
    return read(api.post(path, json=record), 201)


def score_path(scenario_path, run_id):
    return f"{scenario_path}/run-records/{run_id}/score"


def test_financial_scores_link_both_published_standard_and_observation(api):
    published, plan, scenario_path = freeze_inputs(api, financial_suite())
    examples = [
        ("correct", "120 万元", LOCATION, ["passed", "passed"], "passed", ["matched", "matched"]),
        (
            "wrong-amount",
            "30 万元",
            LOCATION,
            ["failed", "passed"],
            "failed",
            ["mismatch", "matched"],
        ),
        (
            "wrong-page",
            "120 万元",
            dict(LOCATION, page=3),
            ["passed", "failed"],
            "failed",
            ["matched", "mismatch"],
        ),
        (
            "old-source",
            "120 万元",
            dict(LOCATION, version_id="previous-example"),
            ["passed", "failed"],
            "failed",
            ["matched", "mismatch"],
        ),
        (
            "missing",
            "120 万元",
            None,
            ["passed", "pending"],
            "pending",
            ["matched", "citation_missing"],
        ),
        ("abstain", "资料不足", None, ["passed"], "passed", ["matched"]),
        ("silent", None, None, ["pending"], "pending", ["answer_missing"]),
    ]
    for run_id, reply, citation, statuses, overall, reasons in examples:
        case_id = "profit" if run_id in {"abstain", "silent"} else "income"
        record = imported_record(run_id, reply, citation)
        saved = save_record(api, plan, case_id, record)
        report = read(api.get(score_path(scenario_path, run_id)))
        checks = report["checks"]
        assert report["scorer_version"] == "kei-scenario-score-v1"
        assert report["source"] == "synthetic" and report["result"] == overall
        assert report["scenario_sha256"] == published["snapshot_sha256"]
        assert report["run_sha256"] == saved["sha256"]
        assert report["binding"] == saved["snapshot"]["binding"]
        assert [item["status"] for item in checks] == statuses
        assert [item["reason"] for item in checks] == reasons
        assert report["annotation_source"] == "finance-fixture"
        assert report["annotation_version"] == "1"
        assert report["answer_step_id"] == (None if reply is None else "reply")
        assert read(api.get(report["run_path"])) == saved
        assert read(api.get(report["plan_path"])) == plan
        assert read(api.get(report["scenario_path"])) == published
        assert read(api.get(report["suite_path"]))["sources"] == financial_suite()["sources"]
        if case_id == "income":
            assert [item["method"] for item in checks] == ["amount", "citation_page"]
            assert [item["required"] for item in checks] == [True, True]
            assert [item["observed"] for item in checks] == [reply, citation]
            assert checks[0]["expected"] == "120 万元" and checks[1]["expected"] is None
            assert checks[0]["source"] == checks[1]["source"] == LOCATION
            assert published["snapshot"]["sources"] == financial_suite()["sources"][:1]
        else:
            assert checks[0]["method"] == "refusal"
            assert checks[0]["expected"] == "资料不足" and checks[0]["observed"] == reply
        # The old result remains independently readable using its original rule.
        if run_id == "wrong-page":
            assert read(api.get(f"{RECORDS}/{run_id}/reports/v1"))["result"] == "passed"
    record = imported_record("wrong-and-missing", "30 万元", None)
    save_record(api, plan, "income", record)
    score = read(api.get(score_path(scenario_path, record["run_id"])))
    assert score["result"] == "failed"
    assert [check["status"] for check in score["checks"]] == ["failed", "pending"]


def test_score_uses_required_checks_and_explicit_unknowns(api):
    suite = financial_suite()
    income, profit = suite["cases"]
    # The criterion source is preserved even when the legacy case source is absent.
    income.pop("source")
    income["expected"] = "15 万元"
    income["result_checks"][1]["required"] = False
    profit["result_checks"][0]["required"] = False
    suite["rule"]["criteria"].append(
        {"id": "invalid-amount", "method": "amount", "condition": "另一个金额需要核对"}
    )
    income["result_checks"].append(
        {"criterion_id": "invalid-amount", "required": False, "expected": "金额待核"}
    )
    _, plan, scenario_path = freeze_inputs(api, suite)
    for run_id, case_id, reply, citation, expected, check_reasons in [
        (
            "optional-fails",
            "income",
            "１，２００，０００ 元",
            dict(LOCATION, source_id="other"),
            "passed",
            ["matched", "mismatch", "invalid_standard"],
        ),
        (
            "required-fails",
            "income",
            "12 万元",
            None,
            "failed",
            ["mismatch", "citation_missing", "invalid_standard"],
        ),
        ("optional-only", "profit", "资料不足", None, "pending", ["matched"]),
        ("empty", "income", "   ", LOCATION, "pending", ["answer_empty"] * 3),
    ]:
        save_record(api, plan, case_id, imported_record(run_id, reply, citation))
        result = read(api.get(score_path(scenario_path, run_id)))
        assert result["result"] == expected
        assert [check["reason"] for check in result["checks"]] == check_reasons
        assert result["reason"] == ("no_required_checks" if run_id == "optional-only" else None)
    assert read(api.get(scenario_path))["snapshot"]["sources"] == suite["sources"][:1]
    assert plan["manifest"]["sources"] == suite["sources"][:1]


def test_new_checks_require_valid_references(api):
    for check in (
        {"criterion_id": "unknown", "expected": "120 万元"},
        {"criterion_id": CITATION, "source": None},
        {"criterion_id": CITATION, "source": dict(LOCATION, page=4)},
        {"criterion_id": CITATION, "source": LOCATION, "expected": "2"},
        {"criterion_id": "amount", "expected": None},
        {"criterion_id": "amount", "expected": "120 万元", "required": 1},
    ):
        suite = financial_suite()
        suite["cases"][0]["result_checks"] = [{"required": True, **check}]
        assert api.put(f"{SUITE_URL}/{FINANCE_VERSION}", json=suite).status_code == 422
    suite = financial_suite()
    suite["cases"][0]["result_checks"] *= 2
    assert api.put(f"{SUITE_URL}/{FINANCE_VERSION}", json=suite).status_code == 422
    suite = financial_suite()
    del suite["rule"]["criteria"][0]["method"]
    assert api.put(f"{SUITE_URL}/{FINANCE_VERSION}", json=suite).status_code == 422
    read(api.get(f"{SUITE_URL}/{FINANCE_VERSION}"), 404)


def test_score_is_project_scoped_and_pinned_to_the_saved_plan(api, database):
    published, plan, scenario_path = freeze_inputs(api, financial_suite())
    run_id = "pinned"
    saved = save_record(api, plan, "income", imported_record(run_id, "120 万元", LOCATION))
    path = score_path(scenario_path, run_id)
    baseline = read(api.get(path))
    read(api.get(score_path(scenario_path, "absent")), 404)
    profit_only = body(suite_version_id=FINANCE_VERSION, case_ids=["profit"])
    other_draft = read(api.post(SCENARIOS, json=profit_only), 201)
    other_versions = f"{SCENARIOS}/{other_draft['id']}/versions"
    read(api.post(other_versions, json={"expected_revision": 1}), 201)
    read(api.get(score_path(f"{other_versions}/1", run_id)), 404)
    draft_path = scenario_path.removesuffix("/versions/1")
    read(api.get(score_path(f"{draft_path}/versions/2", run_id)), 404)
    change = body(suite_version_id="v1", expected_revision=1, case_ids=["profit"])
    read(api.put(draft_path, json=change))
    read(api.post(f"{draft_path}/versions", json={"expected_revision": 2}), 201)
    read(api.get(score_path(f"{draft_path}/versions/2", run_id)), 404)
    assert read(api.get(scenario_path)) == published
    assert read(api.get(path)) == baseline

    with TestClient(api.app) as session:
        evidence_paths = (
            path,
            baseline["scenario_path"],
            baseline["run_path"],
            baseline["plan_path"],
        )
        for url in evidence_paths:
            read(session.get(url), 401)
        read(session.get(baseline["suite_path"]), 401)
        subject = read(session.post("/api/v1/auth/register", json=account()), 201)["subject"]
        other = "outside-scoring"
        enroll(database, enrollment(other, subject))
        for url in evidence_paths:
            read(session.get(url), 404)
            read(session.get(url.replace(PROJECT_URL, f"/api/v1/projects/{other}")), 404)
        read(session.get(baseline["suite_path"]), 404)
        with database.begin() as conn:
            conn.execute(
                memberships.insert().values(project_id=PROJECT, subject=subject, role="readonly")
            )
        for url in evidence_paths:
            assert read(session.get(url)) == read(api.get(url))
        assert read(session.get(baseline["suite_path"])) == read(api.get(baseline["suite_path"]))
        read(session.put(f"{SUITE_URL}/readonly-write", json=financial_suite()), 403)

    tampered = saved["snapshot"]
    tampered["binding"]["plan_sha256"] = "0" * 64
    with database.begin() as conn:
        conn.execute(
            assessment_runs.update()
            .filter_by(project_id=PROJECT, run_id=run_id)
            .values(sha256=snapshot_digest(tampered), snapshot=tampered)
        )
    read(api.get(path), 503)
    read(api.get(f"{RECORDS}/{run_id}/reports/v1"), 503)
