import json
from pathlib import Path

from kei_hub.api.app import app


def test_frontend_openapi_matches_backend():
    contract = Path(__file__).resolve().parents[2] / "frontend" / "openapi.json"
    assert json.loads(contract.read_text(encoding="utf-8")) == app.openapi()


def test_run_list_evidence_fields_are_required_read_only_response_properties():
    contract = app.openapi()
    list_operation = contract["paths"]["/api/v1/projects/{project_id}/run-records"]["get"]
    assert list_operation["operationId"] == "listAssessmentRuns"
    collection = list_operation["responses"]["200"]["content"]["application/json"]["schema"]
    assert collection["items"]["$ref"] == "#/components/schemas/AssessmentRunSummary"
    components = contract["components"]["schemas"]
    expected = {"origin", "step_count", "has_recorded_answer", "build_match"}
    summary = components["AssessmentRunSummary"]
    assert expected <= set(summary["required"])
    assert all(summary["properties"][name]["readOnly"] for name in expected)
    assert not expected & components["AssessmentRunImport"]["properties"].keys()
    assert not expected & components["AssessmentRunEvidence"]["properties"].keys()
