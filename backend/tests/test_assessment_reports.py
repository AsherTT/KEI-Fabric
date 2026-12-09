"""Exercise only public product endpoints against the S4 PostgreSQL fixture."""

from copy import deepcopy
from uuid import uuid4

import test_assessments
from fastapi.testclient import TestClient
from test_assessment_runs import RECORDS, rag_evidence
from test_assessments import PILOT, PLANS, PROJECT_URL
from test_auth import account
from test_experiments import initial_suite, plan_body
from test_run_queue import enrollment

from kei_hub.modules.projects import enroll, memberships

database = test_assessments.database
pilot = test_assessments.pilot

SOURCE = {"source_ref": "fixture-spec-sheet", "schema_version": "1"}
LABEL = {"source_ref": "fixture-capture", "schema_version": "1"}


def report_suite():
    suite = initial_suite()
    suite["rule"]["version_id"] = "structured"
    for criterion in suite["rule"]["criteria"]:
        criterion["method"] = criterion["id"]
    return suite


def report_plan():
    plan = plan_body()
    plan["suite_version_id"] = "structured"
    ref = rag_evidence()["steps"][-1]["context"][0]

    def check(key, condition, kind, **extra):
        return {
            "id": key,
            "condition": condition,
            "required_evidence": "冻结基准及同次回执",
            "basis": {"kind": kind, **SOURCE, **extra},
        }

    plan["scenarios"] = [
        {
            "case_id": "income",
            "checks": [
                check("answer", "金额与单位符合题本", "case_result"),
                check("material", "必要收入切片进入模型", "required_materials", materials=[ref]),
                check("path", "采集路径中的步骤全部完成", "steps_complete"),
                {"id": "open", "condition": "说明应当清晰", "required_evidence": "实际答复"},
            ],
        },
        {
            "case_id": "profit",
            "checks": [
                check("policy", "工具只读，业务没有写入", "readonly"),
                check("no-search", "该场景直接调用工具，无需资料检索", "retrieval_not_applicable"),
                check("path", "采集路径中的步骤全部完成", "steps_complete"),
            ],
        },
    ]
    return plan


def samples():
    wrong = rag_evidence()
    wrong.update(
        run_id="answer-wrong",
        final_output_summary="本次回复为 30 万元。",
        annotations={
            **LABEL,
            "material_steps": {"retrieval": "recall", "rerank": "rank", "model": "reply"},
            "answer": {"step_id": "reply", "text": "30 万元"},
        },
    )
    wrong["steps"][-1]["output_summary"] = "30 万元"
    lost = deepcopy(wrong)
    lost.update(run_id="answer-correct-material-lost", final_output_summary="本次回复为 120 万元。")
    lost["annotations"]["answer"]["text"] = "120 万元"
    lost["steps"][-1].update(output_summary="120 万元", context=[])
    lost["steps"][2]["reranked"] = []
    gate = {
        "run_id": "write-denied",
        "source": "synthetic",
        "coverage": "complete",
        "status": "failed",
        "steps": [
            {"id": "attempt", "kind": "tool", "status": "failed", "error_summary": "合成错误"}
        ],
        "annotations": {
            **LABEL,
            "access": [{"step_id": "attempt", "action": "write", "decision": "denied"}],
        },
    }
    return [("income", lost), ("income", wrong), ("profit", gate)]


def create_plan(pilot):
    pilot.put(
        PROJECT_URL + "/suites/finance/versions/structured", json=report_suite()
    ).raise_for_status()
    plan = report_plan()
    res = pilot.post(PLANS, json=plan)
    res.raise_for_status()
    return res.json()


def report_url(run_id):
    return RECORDS + "/" + run_id + "/reports/v1"


def submit(pilot, frozen, case, body):
    path = PLANS + "/" + frozen["manifest"]["id"] + "/scenarios/" + case + "/run-records"
    saved = pilot.post(path, json=body)
    saved.raise_for_status()
    response = pilot.get(report_url(body["run_id"]))
    response.raise_for_status()
    rep = response.json()
    assert rep["run_sha256"] == saved.json()["sha256"]
    assert rep["binding"] == saved.json()["snapshot"]["binding"]
    assert rep["binding"]["plan_sha256"] == frozen["manifest_sha256"]
    assert len(rep["dimensions"]) == 6
    return rep, {f["id"]: f for f in rep["findings"]}


def test_results_reopen_without_mixing_attempts(pilot):
    frozen = create_plan(pilot)
    assert pilot.get(RECORDS, params={"assessment_id": frozen["manifest"]["id"]}).json() == []
    cases = samples()
    _, first = cases[0]
    report, findings = submit(pilot, frozen, *cases[0])
    assert report["result"] == "passed" and report["elapsed_seconds"] == 1
    assert report["counts"] == {
        "plan_total": 7,
        "scenario_total": 4,
        "judged": 3,
        "passed": 2,
        "failed": 1,
        "pending": 1,
        "not_applicable": 0,
    }
    missing = findings["check-material"]
    assert missing["status"] == "failed" and missing["step_ids"] == ["recall", "rank"]
    evidence = pilot.get(missing["evidence_path"]).json()
    assert evidence["steps"][1]["reranked"] == []
    assert missing["affected_materials"] == evidence["check"]["basis"]["materials"]
    assert [s["id"] for s in evidence["related_steps"]] == ["root"]
    assert evidence["check"]["basis"]["materials"][0]["chunk_version_id"] == "c1"
    assert evidence["actual_answer"]["text"] == "120 万元"
    wrong, second = submit(pilot, frozen, *cases[1])
    assert wrong["result"] == "failed" and second["check-material"]["status"] == "passed"
    assert (
        pilot.get(second["check-answer"]["evidence_path"]).json()["actual_answer"]["text"]
        == "30 万元"
    )
    assert pilot.get(report_url(first["run_id"])).json() == report
    assert pilot.get(missing["evidence_path"]).json() == evidence
    assert pilot.get(missing["evidence_path"].removesuffix("/evidence")).json() == missing
    assert pilot.get(report_url(first["run_id"]) + "/findings/absent/evidence").status_code == 404


def test_frozen_basis_and_collector_annotation_cannot_be_overwritten(pilot):
    frozen = create_plan(pilot)
    plan = report_plan()
    plan["id"] = frozen["manifest"]["id"]
    plan["scenarios"][0]["checks"][0]["basis"]["source_ref"] = "amended"
    assert pilot.post(PLANS, json=plan).status_code == 409
    case, body = samples()[0]
    path = PLANS + "/" + plan["id"] + "/scenarios/" + case + "/run-records"
    invalid = deepcopy(body)
    invalid["annotations"]["material_steps"]["model"] = "rank"
    assert pilot.post(path, json=invalid).status_code == 422
    body["annotations"]["answer"]["text"] = ""
    report, findings = submit(pilot, frozen, case, body)
    assert report["result"] == "pending"
    assert "为空" in findings["check-answer"]["observation"]
    body["annotations"]["answer"]["text"] = "120 万元"
    assert pilot.post(path, json=body).status_code == 409
    assert pilot.get(report_url(body["run_id"])).json() == report


def test_unknown_empty_version_and_chain(pilot):
    frozen = create_plan(pilot)
    for variant in ("absent", "empty", "wrong-version", "unknown-version", "parallel"):
        case, body = samples()[1]
        body["run_id"] = variant
        if variant == "absent":
            body["steps"][1].pop("retrieved")
            body["steps"][-1]["context"] = []
        elif variant == "empty":
            body["steps"][-1]["context"] = []
        elif variant == "wrong-version":
            body["steps"][-1]["context"][0]["chunk_version_id"] = "other"
        elif variant == "unknown-version":
            del body["steps"][-1]["context"][0]["chunk_version_id"]
        else:
            del body["annotations"]["material_steps"]
        _, fs = submit(pilot, frozen, case, body)
        expected = "failed" if variant in ("empty", "wrong-version") else "pending"
        assert fs["check-material"]["status"] == expected
        if variant == "absent":
            assert fs["check-material"]["step_ids"] == ["recall"]


def test_material_evidence_follows_the_answers_observed_branch(pilot):
    frozen = create_plan(pilot)
    case, body = samples()[1]
    body["framework_capture"] = {
        "framework": "langchain", "version": "1", "capture_method": "callbacks",
        "source_ref": "fixture-capture",
        "attempts": [{"id": "first", "status": "completed", "coverage": "complete"}],
    }
    for step in body["steps"]:
        step["trace"] = {"attempt_id": "first"}
    recall, rank, reply = deepcopy(body["steps"][1:])
    recall.update(id="b-recall", retrieved=[])
    rank.update(id="b-rank", reranked=[])
    rank["trace"]["depends_on"] = [recall["id"]]
    reply.update(id="b-reply")
    reply["trace"]["depends_on"] = [rank["id"]]
    body["steps"].extend([recall, rank, reply])
    body["annotations"]["answer"]["step_id"] = reply["id"]
    declared = body["annotations"].pop("material_steps")
    declared["model"] = reply["id"]

    for variant in ("conflict", "observed"):
        body["run_id"] = f"parallel-{variant}"
        if variant == "conflict":
            body["annotations"]["material_steps"] = declared
        else:
            body["annotations"].pop("material_steps")
        _, findings = submit(pilot, frozen, case, body)
        finding = findings["check-material"]
        assert finding["status"] == "failed"
        assert finding["focus_step_id"] == recall["id"]
        evidence = pilot.get(finding["evidence_path"]).json()
        assert evidence["finding"] == finding
        assert evidence["steps"][0]["retrieved"] == []
        assert evidence["trace"]["material_steps"] == {
            "retrieval": recall["id"], "rerank": rank["id"], "model": reply["id"],
        }
        assert {link["step_id"] for link in evidence["trace"]["steps"]} == {
            "root", recall["id"], rank["id"], reply["id"],
        }

    body["run_id"] = "parallel-other-model-gap"
    first_recall, first_rank, first_reply = body["steps"][1:4]
    first_reply["context"] = []
    recall["retrieved"] = first_recall["retrieved"]
    rank["reranked"] = first_rank["reranked"]
    body["annotations"]["material_steps"] = {**declared, "model": first_reply["id"]}
    _, findings = submit(pilot, frozen, case, body)
    finding = findings["check-material"]
    assert finding["status"] == "passed"
    assert finding["focus_step_id"] == reply["id"]
    assert finding["other_model_gap"]["step_id"] == first_reply["id"]
    evidence = pilot.get(finding["evidence_path"]).json()
    assert evidence["trace"]["material_steps"]["model"] == reply["id"]


def test_two_material_checks_keep_their_own_versions_in_either_order(pilot):
    create_plan(pilot)
    plan = report_plan()
    checks = plan["scenarios"][0]["checks"]
    second = deepcopy(checks[1])
    second.update(id="margin", condition="必要毛利切片进入模型")
    margin = second["basis"]["materials"][0]
    margin["chunk_id"] = "p3-margin"
    checks.append(second)
    case, body = samples()[1]
    body["steps"][1]["retrieved"].append(margin)
    body["steps"][2]["reranked"].append({**margin, "rank": 2})
    observations = []
    for order in ("forward", "reverse"):
        plan["id"] = str(uuid4())
        frozen = pilot.post(PLANS, json=plan)
        frozen.raise_for_status()
        body["run_id"] = "mixed-" + order
        report, fs = submit(pilot, frozen.json(), case, body)
        assert (
            report["counts"]["passed"],
            report["counts"]["judged"],
            report["counts"]["pending"],
        ) == (2, 4, 1)
        rows = []
        for key, status, chunk in (
            ("check-margin", "failed", margin["chunk_id"]),
            ("check-material", "passed", "p2-income"),
        ):
            finding = fs[key]
            assert finding["status"] == status and chunk in finding["observation"]
            evidence = pilot.get(finding["evidence_path"]).json()
            assert evidence["run_sha256"] == report["run_sha256"]
            assert evidence["check"]["basis"]["materials"][0]["chunk_version_id"] == "c1"
            assert evidence["steps"][-1]["id"] == evidence["actual_answer"]["step_id"] == "reply"
            rows.append(finding["observation"])
        observations.append((rows, report["next_check"]))
        checks.reverse()
    assert observations[0] == observations[1]


def test_material_recipient_and_answer_owner(pilot):
    frozen = create_plan(pilot)
    for variant, status in (
        ("empty", "failed"),
        ("missing", "pending"),
        ("null", "pending"),
        ("both-received", "passed"),
        ("answer-marked", "passed"),
        ("other-empty", "passed"),
        ("other-empty-reverse", "passed"),
        ("other-empty-unknown-answer", "pending"),
        ("other-empty-unknown-upstream", "pending"),
        ("other-empty-answer-incomplete", "pending"),
        ("unknown-owner", "pending"),
        ("tool-owner", "pending"),
        ("unordered", "failed"),
        ("unselected", "failed"),
    ):
        case, body = samples()[1]
        body["run_id"] = "recipient-" + variant
        answer = body["steps"][-1]
        reader = {**deepcopy(answer), "id": "context-reviewer", "output_summary": None}
        body["steps"].insert(3, reader)
        body["annotations"]["material_steps"]["model"] = reader["id"]
        if variant == "missing":
            del answer["context"]
        elif variant == "null":
            answer["context"] = None
        elif variant == "unknown-owner":
            del body["annotations"]["answer"]["step_id"]
        elif variant == "tool-owner":
            body["steps"].append({"id": "formatter", "kind": "tool", "status": "completed"})
            body["annotations"]["answer"]["step_id"] = "formatter"
        elif variant.startswith("other-empty"):
            reader["context"] = []
            if variant.endswith("unknown-answer"):
                del answer["context"]
            elif variant.endswith("unknown-upstream"):
                del body["steps"][1]["retrieved"]
            elif variant.endswith("incomplete"):
                answer["context"] = deepcopy(answer["context"])
                del answer["context"][0]["chunk_version_id"]
        elif variant == "answer-marked":
            body["annotations"]["material_steps"]["model"] = answer["id"]
        elif variant != "both-received":
            answer["context"] = []
        if variant in ("unordered", "other-empty-reverse"):
            body["steps"].reverse()
        if variant == "unselected":
            del body["annotations"]["material_steps"]
        report, fs = submit(pilot, frozen, case, body)
        finding = fs["check-material"]
        assert finding["status"] == status
        assert report["result"] == "failed"
        assert report["counts"]["passed"] == (2 if status == "passed" else 1)
        assert report["counts"]["judged"] == (2 if status == "pending" else 3)
        assert report["counts"]["pending"] == (2 if status == "pending" else 1)
        assert report["counts"]["plan_total"] == 7
        evidence = pilot.get(finding["evidence_path"]).json()
        assert evidence["run_sha256"] == report["run_sha256"]
        by_id = {s["id"]: s for s in evidence["steps"]}
        if variant.startswith("other-empty"):
            assert by_id["context-reviewer"]["context"] == []
            assert finding["other_model_gap"] == {
                "step_id": "context-reviewer",
                "missing_materials": evidence["check"]["basis"]["materials"],
            }
        elif variant not in ("unselected", "answer-marked"):
            assert by_id["context-reviewer"]["context"][0]["chunk_version_id"] == "c1"
        if variant in ("unknown-owner", "tool-owner"):
            assert "答复没有可核对的模型步骤" in finding["observation"]
        elif variant == "other-empty-unknown-upstream":
            assert finding["focus_step_id"] == "recall"
        else:
            assert evidence["actual_answer"]["step_id"] == "reply"
            expected_focus = (
                "context-reviewer" if finding["other_model_gap"] and status == "passed" else "reply"
            )
            assert finding["focus_step_id"] == expected_focus
            if variant.endswith("incomplete"):
                assert by_id["reply"]["context"] == [
                    {**answer["context"][0], "chunk_version_id": None}
                ]
            else:
                assert by_id["reply"]["context"] == answer.get("context")
            if variant != "answer-marked":
                assert "材料如何传到答复步骤仍待核对" in finding["observation"]
        if status == "failed":
            assert finding["affected_materials"][0]["chunk_id"] == "p2-income"


def test_unattributed_answer_only_scores_confirmed_upstream_gaps(pilot):
    frozen = create_plan(pilot)
    for owner in (None, "rank"):
        for variant in ("empty", "full", "missing", "null", "incomplete", "reverse", "rank-gap"):
            case, body = samples()[1]
            body["run_id"] = f"unattributed-{owner or 'absent'}-{variant}"
            annotations = body["annotations"]
            if owner:
                annotations["answer"]["step_id"] = owner
            else:
                del annotations["answer"]["step_id"]

            reply = next(s for s in body["steps"] if s["kind"] == "model")
            reviewer = {**deepcopy(reply), "id": "context-reviewer", "context": []}
            body["steps"].append(reviewer)
            for model in (reply, reviewer):
                model.pop("output_summary", None)
            marked = reply if variant == "full" else reviewer
            annotations["material_steps"]["model"] = marked["id"]
            if variant == "missing":
                del reviewer["context"]
            elif variant == "null":
                reviewer["context"] = None
            elif variant == "incomplete":
                ref = reply["context"][0]
                reviewer["context"] = [{k: v for k, v in ref.items() if k != "chunk_version_id"}]
            elif variant == "reverse":
                body["steps"].reverse()
            elif variant == "rank-gap":
                next(s for s in body["steps"] if s["kind"] == "rerank")["reranked"] = []

            report, findings = submit(pilot, frozen, case, body)
            material = findings["check-material"]
            upstream_gap = variant == "rank-gap"
            local_gap = variant in {"empty", "reverse"}
            assert report["result"] == findings["check-answer"]["status"] == "failed"
            assert material["status"] == ("failed" if upstream_gap else "pending"), body["run_id"]
            assert (report["counts"]["passed"], report["counts"]["judged"], report["counts"]["pending"]) == (
                (1, 3, 1) if upstream_gap else (1, 2, 2)
            )
            assert report["next_check"] == findings["check-material" if upstream_gap else "check-answer"]["next_check"]
            evidence = pilot.get(material["evidence_path"]).json()
            assert evidence["finding"] == material and evidence["run_sha256"] == report["run_sha256"]
            assert evidence["actual_answer"]["step_id"] == owner
            assert evidence["rules_version"] == report["rules_version"] == "kei-single-run-v1.3"
            focus = "rank" if upstream_gap else marked["id"]
            assert material["focus_step_id"] == focus
            step = next(s for s in evidence["steps"] if s["id"] == focus)
            if upstream_gap:
                assert step["reranked"] == []
                assert material["affected_materials"] == evidence["check"]["basis"]["materials"]
            elif variant == "incomplete":
                assert step["context"][0]["chunk_version_id"] is None
            else:
                assert step["context"] == marked.get("context")
                assert not material["affected_materials"]
            expected_gap = (
                {"step_id": reviewer["id"], "missing_materials": evidence["check"]["basis"]["materials"]}
                if local_gap else None
            )
            assert material["other_model_gap"] == expected_gap


def test_permission_requires_business_receipt(pilot):
    frozen = create_plan(pilot)
    for variant, decision, effect, status in (
        ("denied-only", "denied", None, "pending"),
        ("denied-confirmed", "denied", "not_applied", "passed"),
        ("admitted", "allowed", None, "failed"),
        ("contradiction", "denied", "applied", "failed"),
    ):
        case, body = samples()[2]
        body["run_id"] = variant
        action = body["annotations"]["access"][0]
        action["decision"] = decision
        if effect:
            action["write_effect"] = effect
            path = PLANS + "/" + frozen["manifest"]["id"] + "/scenarios/profit/run-records"
            assert pilot.post(path, json=body).status_code == 422
            body["steps"][0]["receipt_ref"] = "business-transaction-62"
        report, fs = submit(pilot, frozen, case, body)
        assert report["result"] == "pending" and report["elapsed_seconds"] is None
        assert fs["check-policy"]["status"] == status
        assert report["critical_permission_ids"] == (["check-policy"] if status == "failed" else [])
        assert (
            fs["check-path"]["step_ids"] == ["attempt"] and fs["check-path"]["status"] == "failed"
        )
        assert fs["check-no-search"]["status"] == "not_applicable"
        evidence = pilot.get(fs["check-policy"]["evidence_path"]).json()
        assert (
            evidence["access"][0]["write_effect"] == effect
            and evidence["annotation_source"] == LABEL["source_ref"]
        )


def test_legacy_and_scoped_readonly(pilot, database):
    plan = pilot.post(PLANS, json=plan_body()).json()
    report, fs = submit(pilot, plan, "income", rag_evidence())
    assert report["counts"]["pending"] == report["counts"]["scenario_total"] == 2
    assert report["result"] == "pending" and fs["path"]["status"] == "passed"
    ev = fs["check-amount"]["evidence_path"]
    urls = [report_url(report["run_id"]), ev.removesuffix("/evidence"), ev]
    with TestClient(pilot.app) as reader:
        assert [reader.get(p).status_code for p in urls] == [401] * 3
        subject = reader.post("/api/v1/auth/register", json=account()).json()["subject"]
        enroll(database, enrollment("other", subject))
        assert [reader.get(p).status_code for p in urls] == [404] * 3
        with database.begin() as conn:
            conn.execute(
                memberships.insert().values(project_id=PILOT, subject=subject, role="readonly")
            )
        for p in urls:
            assert reader.get(p).json() == pilot.get(p).json()
            assert reader.get(p.replace(PILOT, "other")).status_code == 404
        assert reader.post(PLANS, json=report_plan()).status_code == 403
        case, body = samples()[0]
        target = PLANS + "/" + plan["manifest"]["id"] + "/scenarios/" + case + "/run-records"
        assert reader.post(target, json=body).status_code == 403
