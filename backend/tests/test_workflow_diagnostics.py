"""Keep workflow judgments, approved locations and evidence within their run and attempt."""

from copy import deepcopy
from datetime import UTC, datetime, timedelta

import test_scenario_scoring
from test_experiments import PROJECT, SUBJECT, plan_body
from test_run_queue import enrollment
from test_scenario_library import read
from test_scenario_scoring import CITATION, LOCATION, PLANS, financial_suite, freeze_inputs

from kei_hub.modules.projects import BuildSourceMap, enroll

api = test_scenario_scoring.api
database = test_scenario_scoring.database
START = datetime(2026, 12, 6, tzinfo=UTC)


def at(second):
    return (START + timedelta(seconds=second)).isoformat()


def step(attempt, action, start, end, kind="node", **fields):
    return {
        "id": f"{attempt}-{action}", "kind": kind, "status": "completed",
        "trace": {"attempt_id": attempt, "action": action, "node_id": action},
        "started_at": at(start), "ended_at": at(end), **fields,
    }


def test_parallel_and_retry_evidence_do_not_share_prerequisites(api, database):
    project = enrollment(PROJECT, SUBJECT, "diagnostic")
    project.diagnostic_source_map = BuildSourceMap.model_validate({
        "framework": "langgraph", "nodes": {"summary": {"path": "finance/report.py", "line": 7}},
    })
    enroll(database, project)
    suite = financial_suite()
    suite["cases"][0]["workflow"] = {
        "source_ref": "finance-path-v1", "required": ["summary"],
        "dependencies": [{"action": "summary", "requires": ["budget", "spend"]}],
        "readonly": True,
    }
    published, _, scenario_path = freeze_inputs(api, suite)
    body = plan_body()
    body.update(version_id="diagnostic", suite_version_id=published["snapshot"]["suite_version_id"])
    plan = read(api.post(PLANS, json=body), 201)
    steps = [
        step("a", "budget", 0, 4),
        step("a", "spend", 1, 2),
        step("a", "summary", 2, 3, "model", output_text="410 万元"),
        step("b", "spend", 6, 8),
        step("b", "budget", 5, 9),
        step("b", "summary", 9, 10, "model", retry_of="a-summary", output_text="120 万元", input_messages=[
            {"role": "user", "content": "本期收入是多少？"},
        ]),
    ]
    steps[-1]["trace"]["depends_on"] = ["b-budget", "b-spend"]
    record = {
        "run_id": "parallel-and-retry", "source": "imported", "status": "completed", "coverage": "complete",
        "framework_capture": {
            "framework": "langgraph", "version": "1.2.24", "capture_method": "callbacks",
            "source_ref": "test-observations", "build_sha256": project.version.build_sha256,
            "attempts": [{"id": item, "status": "completed", "coverage": "complete"} for item in ("a", "b")],
        },
        "steps": steps,
        "annotations": {"source_ref": "test-observations", "schema_version": "1", "answer": {
            "text": "120 万元", "citation": LOCATION, "step_id": "b-summary",
        }},
    }
    url = scenario_path + "/reports/v2"
    payload = {
        "kind": "import", "agent_id": project.agent.id, "version_id": project.version.id,
        "case_id": "income", "assessment_id": plan["manifest"]["id"], "record": record,
    }
    report = read(api.post(url, json=payload), 201)
    links = report["snapshot"]["evidence_links"]
    evidence = read(api.get(links["checks"][CITATION]))
    assert evidence["check"]["observed"] == LOCATION
    assert evidence["report_sha256"] == report["sha256"]
    assert [item["id"] for item in evidence["evidence"]["steps"]] == ["b-summary"]
    assert [item["id"] for item in evidence["evidence"]["related_steps"]] == [
        "a-summary", "b-spend", "b-budget",
    ]
    trace = evidence["evidence"]["trace"]
    assert trace["origin"] == "import_declaration"
    b, a, spend, budget = trace["steps"]
    assert [item["attempt_id"] for item in (b, a, spend, budget)] == ["b", "a", "b", "b"]
    assert b["location"]["path"] == "finance/report.py" and b["location"]["line"] == 7
    assert "model_input" not in b["missing"] and "model_input" in a["missing"]

    def workflow_path(path):
        found = next(item for item in read(api.get(path))["findings"] if item["id"] == "workflow")
        return found["attempt_paths"]

    a, b = workflow_path(links["diagnostics_path"])
    assert [(a["attempt_id"], a["status"]), (b["attempt_id"], b["status"])] == [("a", "failed"), ("b", "passed")]
    assert [(issue["reason"], issue["step_ids"]) for issue in a["issues"]] == [
        ("early_action", ["a-summary", "a-budget"]),
        ("dependency_unconfirmed", ["a-summary", "a-spend"]),
    ]

    simultaneous = deepcopy(payload)
    simultaneous["record"]["run_id"] = "equal-clock-without-dependency"
    simultaneous["record"]["steps"][-1]["trace"]["depends_on"] = []
    ambiguous = read(api.post(url, json=simultaneous), 201)["snapshot"]
    assert workflow_path(ambiguous["evidence_links"]["diagnostics_path"])[-1]["status"] == "pending"

    partial = deepcopy(payload)
    partial["record"].update(run_id="partial-and-mismatched", coverage="partial", steps=steps[3:])
    partial["record"]["steps"] = [deepcopy(item) for item in partial["record"]["steps"]]
    partial["record"]["steps"][-1].pop("retry_of")
    partial["record"]["missing_step_ids"] = ["b-budget"]
    partial["record"]["framework_capture"].update(
        build_sha256="0" * 64, attempts=[{"id": "b", "status": "completed", "coverage": "partial"}],
    )
    partial["record"]["steps"].pop(1)
    partial_report = read(api.post(url, json=partial), 201)["snapshot"]
    partial_links = partial_report["evidence_links"]
    assert workflow_path(partial_links["diagnostics_path"])[0]["status"] == "pending"
    trace_step = read(api.get(partial_links["checks"][CITATION]))["evidence"]["trace"]["steps"][0]
    assert trace_step["location_state"] == "build_mismatch" and trace_step["location"] is None

    invalid = deepcopy(payload)
    invalid["record"]["run_id"] = "cross-attempt-dependency"
    invalid["record"]["steps"][-1]["trace"]["depends_on"] = ["a-budget"]
    read(api.post(url, json=invalid), 422)
