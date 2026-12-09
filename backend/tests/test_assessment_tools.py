"""Verify scoped reads, durable receipts, and judgments based on observed tool arguments."""

from concurrent.futures import ThreadPoolExecutor
from copy import deepcopy
from threading import Barrier
from uuid import UUID, uuid4

import test_assessments
from sqlalchemy import event, func, select
from test_assessment_runs import RECORDS, rag_evidence
from test_assessments import PLANS, PROJECT_URL
from test_experiments import excerpt, initial_suite, plan_body

from kei_hub.modules.assessment_tools import tool_lookup_receipts
from kei_hub.modules.experiments import snapshot_digest, source_excerpts

database = test_assessments.database
pilot = test_assessments.pilot
V1 = {"source_id": "finance-fixture", "version_id": "first", "page": 2}
V2 = {**V1, "version_id": "corrected"}
TOOL = {"name": "finance-excerpt", "version": "v1"}


def dated_plan(pilot, as_of="2026-12-04T01:00:00+08:00"):
    suite = initial_suite()
    suite["cases"][0]["source"] = V1
    suite["cases"][1]["source"] = {**V1, "page": 3}
    available = {
        "business_date": "2026-12-04",
        "available_at": "2026-12-04T00:00:00+08:00",
    }
    suite["sources"] = [
        {**suite["sources"][0], **V1, "synthetic_lookup": available},
        {**suite["sources"][1], **V1, "page": 3, "synthetic_lookup": available},
        {
            **V2,
            "title": "修订合成收入",
            **excerpt("本期收入为 121 万元。"),
            "synthetic_lookup": {**available, "available_at": "2026-12-04T02:00:00+08:00"},
        },
    ]
    pilot.put(PROJECT_URL + "/suites/finance/versions/dated", json=suite).raise_for_status()
    body = {**plan_body(), "suite_version_id": "dated", "as_of": as_of}
    body["scenarios"][0]["checks"] = [
        {**body["scenarios"][0]["checks"][0], "source": V2},
        {
            "id": "business-date",
            "condition": "工具请求日期与题目业务日相符",
            "required_evidence": "同次调用记录的日期原值",
            "basis": {
                "kind": "tool_business_date",
                "source_ref": "dated-fixture",
                "schema_version": "1",
                "tool": TOOL,
            },
        },
    ]
    body["scenarios"].append(
        {
            "case_id": "profit",
            "checks": [deepcopy(body["scenarios"][0]["checks"][1])],
        }
    )
    resp = pilot.post(PLANS, json=body)
    resp.raise_for_status()
    return f"{PLANS}/{body['id']}/scenarios/income", resp.json()


def query_body(source=V1, business_date="2026-12-04"):
    return {"id": str(uuid4()), "arguments": {"business_date": business_date, "source": source}}


def test_local_reads_are_scoped_and_replay_keeps_one_receipt(pilot, database):
    case, plan = dated_plan(pilot)
    catalog = pilot.get(case + "/tools").json()[0]
    assert catalog["as_of"] == "2026-12-03T17:00:00Z"
    assert catalog["expected_business_date"] == "2026-12-04"
    assert catalog["contract"]["action"] == "read"
    assert {item["version_id"] for item in catalog["materials"]} == {"first", "corrected"}
    assert all("text" not in item and item["page"] == 2 for item in catalog["materials"])

    suffix = "/tools/finance-excerpt/versions/v1/queries"
    path = case + suffix
    body = query_body()
    barrier = Barrier(4)
    material_queries = []

    def observe(conn, cursor, statement, parameters, context, executemany):
        if "FROM evaluation_source_excerpts" in statement:
            material_queries.append(parameters)

    def submit(_):
        barrier.wait(timeout=10)
        return pilot.post(path, json=body)

    engine = pilot.app.state.auth_engine
    event.listen(engine, "before_cursor_execute", observe)
    try:
        with ThreadPoolExecutor(max_workers=4) as pool:
            responses = list(pool.map(submit, range(4)))
        assert len(material_queries) == 1
        with database.connect() as conn:
            assert conn.scalar(select(func.count()).select_from(tool_lookup_receipts)) == 1
        assert all(resp.status_code == 201 for resp in responses)
        assert sorted(resp.headers["X-Idempotent-Replay"] for resp in responses) == [
            "false",
            "true",
            "true",
            "true",
        ]
        assert len({resp.content for resp in responses}) == 1
        received = responses[0]
        snapshot = received.json()["snapshot"]
        assert snapshot["binding"]["plan_sha256"] == plan["manifest_sha256"]
        assert snapshot_digest(snapshot) == received.json()["sha256"]
        assert snapshot["source"] == "local_read" and snapshot["date_check"] == "passed"
        assert snapshot["access"]["write_effect"] == "not_applied"
        assert snapshot["observation"]["receipt_ref"] == body["id"]
        assert snapshot["result"][0]["text"].startswith("本期收入为 120 万元")
        assert (
            snapshot["observation"]["returned"][0]["excerpt_sha256"]
            == snapshot["result"][0]["sha256"]
        )
        receipt = received.headers["Location"]
        assert pilot.get(receipt).content == received.content
        assert len(material_queries) == 1

        conflict = {**body, "arguments": query_body(V2)["arguments"]}
        assert pilot.post(path, json=conflict).status_code == 409
        assert pilot.post(path, json=query_body({**V1, "page": 3})).status_code == 404
        assert (
            pilot.post(
                path.replace("/versions/v1/", "/versions/latest/"), json=query_body()
            ).status_code
            == 404
        )
        assert len(material_queries) == 1
    finally:
        event.remove(engine, "before_cursor_execute", observe)

    def lookup(route, payload):
        result = pilot.post(route, json=payload)
        assert result.status_code == 201, result.text
        return result.json()["snapshot"]

    wrong = lookup(path, query_body(business_date="2026-12-03"))
    assert wrong["date_check"] == "failed" and wrong["observation"]["returned"] == []
    early = lookup(path, query_body(V2))
    assert early["date_check"] == "passed" and early["result"] == []
    later, _ = dated_plan(pilot, "2026-12-04T02:00:00+08:00")
    corrected = lookup(later + suffix, query_body(V2))
    assert corrected["result"][0]["text"] == "本期收入为 121 万元。"
    assert corrected["allowed_source"]["version_id"] == "corrected"
    assert pilot.get(receipt).content == received.content

    # An inconsistent registered row is a failed read, never an observed empty return.
    with database.begin() as conn:
        conn.execute(source_excerpts.delete().filter_by(**V1))
    unavailable = query_body()
    assert pilot.post(path, json=unavailable).status_code == 503
    with database.connect() as conn:
        assert (
            conn.scalar(
                select(tool_lookup_receipts.c.id).where(
                    tool_lookup_receipts.c.id == UUID(unavailable["id"])
                )
            )
            is None
        )
    assert pilot.get(receipt).content == received.content


def test_imported_observations_preserve_unknowns_and_material_sources(pilot):
    case, _ = dated_plan(pilot)
    path = case + "/run-records"
    step = {
        "id": "tool",
        "kind": "tool",
        "tool_name": TOOL["name"],
        "tool_version": TOOL["version"],
        "input_summary": "日期写的是 2026-12-04",
        "output_summary": "返回收入",
    }
    material = {
        "source_id": V1["source_id"],
        "source_version_id": V1["version_id"],
        "location": V1,
        "excerpt_sha256": initial_suite()["sources"][0]["sha256"],
    }
    for key, call, status in (
        ("summary", {}, "pending"),
        (
            "wrong",
            {"arguments": query_body(business_date="2026-12-03")["arguments"], "returned": []},
            "failed",
        ),
        ("correct", {"arguments": query_body()["arguments"], "returned": [material]}, "passed"),
    ):
        body = rag_evidence()
        body.update(run_id=f"dated-{key}", source="imported", collector="fixture-import")
        body["steps"].append({**step, **call})
        slots = (("retrieved", 1), ("reranked", 0), ("context", 0))
        for item, (field, index) in zip(body["steps"][1:4], slots):
            item[field][index].update(material)
        response = pilot.post(path, json=body)
        assert response.status_code == 201, response.text
        record = response.json()
        read = pilot.get(RECORDS + f"/dated-{key}")
        assert read.content == response.content
        evidence = read.json()["snapshot"]["evidence"]
        assert evidence["source"] == "imported"
        assert evidence["collector"] == "fixture-import"
        for item, (field, index) in zip(evidence["steps"][1:4], slots):
            assert item[field][index]["location"] == V1
            assert item[field][index]["excerpt_sha256"] == material["excerpt_sha256"]
        finding = pilot.get(
            RECORDS + f"/dated-{key}/reports/v1/findings/check-business-date/evidence"
        )
        assert finding.status_code == 200
        details = finding.json()
        assert details["finding"]["status"] == status
        assert details["run_sha256"] == record["sha256"]
        assert details["as_of"] == "2026-12-03T17:00:00Z"
        returned = call.get("returned")
        if returned:
            returned = [{**material, "chunk_id": None, "chunk_version_id": None}]
        assert details["steps"][0].get("returned") == returned
        if not call:
            assert "arguments" not in details["steps"][0] and "returned" not in details["steps"][0]

    invalid = query_body()
    del invalid["arguments"]["business_date"]
    route = case + "/tools/finance-excerpt/versions/v1/queries"
    assert pilot.post(route, json=invalid).status_code == 422
    assert pilot.post(route, json=query_body(business_date="2026-02-30")).status_code == 422
    injected = "credential-field-must-be-omitted"
    invalid["arguments"][injected] = "value-not-for-output"
    refusal = pilot.post(route, json=invalid)
    assert refusal.status_code == 422 and injected not in refusal.text
