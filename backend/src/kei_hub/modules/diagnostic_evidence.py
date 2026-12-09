"""Explain where a step came from and which parts of it were observed."""

from typing import Literal

from sqlalchemy.engine import Connection

from kei_hub.modules.assessment_inputs import EvidenceId, MaterialSteps, RecordedAnswer
from kei_hub.modules.assessment_runs import FrozenAssessmentRun, Source, Step
from kei_hub.modules.assessment_trials import read_trial
from kei_hub.modules.assessments import AssessmentManifest
from kei_hub.modules.experiments import ManifestIntegrityError
from kei_hub.modules.framework_observations import FrameworkCapture
from kei_hub.modules.projects import CodePosition, Commit, Digest, Record

LocationState = Literal[
    "mapped", "build_unobserved", "build_mismatch", "mapping_unavailable",
    "framework_mismatch", "node_unobserved", "node_unmapped",
]


class LocatedSource(CodePosition):
    source_commit: Commit
    build_sha256: Digest


class StepEvidenceLink(Record):
    step_id: EvidenceId
    attempt_id: EvidenceId | None = None
    trial_attempt: int | None = None
    lookup_receipt_path: str | None = None
    location_state: LocationState
    location: LocatedSource | None = None
    missing: list[str]


class FindingTrace(Record):
    origin: Literal["product_execution", "import_declaration", "unverified_record"]
    source: Source
    collector: EvidenceId | None
    framework: FrameworkCapture | None
    registered_build_sha256: Digest
    missing_step_ids: list[EvidenceId]
    trial_path: str | None
    material_steps: MaterialSteps | None
    steps: list[StepEvidenceLink]


def locate_step(step, capture, plan) -> tuple[LocationState, LocatedSource | None]:
    if step.trace is None or step.trace.node_id is None:
        return "node_unobserved", None
    if capture.build_sha256 is None:
        return "build_unobserved", None
    if capture.build_sha256 != plan.version.build_sha256:
        return "build_mismatch", None
    mapping = plan.diagnostic_source_map
    if mapping is None:
        return "mapping_unavailable", None
    if mapping.framework != capture.framework:
        return "framework_mismatch", None
    position = mapping.nodes.get(step.trace.node_id)
    if position is None:
        return "node_unmapped", None
    return "mapped", LocatedSource(
        **position.model_dump(), source_commit=plan.version.source_commit,
        build_sha256=plan.version.build_sha256,
    )


def missing_observations(step: Step, answer: RecordedAnswer | None) -> list[str]:
    if step.kind == "model":
        fields = {
            "model_input": step.input_messages, "model_parameters": step.parameters,
            "model_output": answer.text if answer and answer.step_id == step.id else step.output_text,
            "model_materials": step.context,
        }
    elif step.kind == "tool":
        fields = {
            "tool_parameters": step.parameters if step.parameters is not None else step.arguments,
            "tool_result": step.result if step.result is not None else step.returned,
            "business_receipt": step.receipt_ref,
        }
    elif step.kind == "node" and step.delegation:
        fields = {
            "delegated_context": step.delegation.delegated_context,
            "delegation_result": step.delegation.result,
            "delegation_receipt": step.delegation.receipt_ref,
        }
    elif step.kind == "retrieval":
        fields = {"retrieved_materials": step.retrieved}
    elif step.kind == "rerank":
        fields = {"reranked_materials": step.reranked}
    else:
        fields = {}
    return [name for name, value in fields.items() if value is None]


def build_trace(
    conn: Connection, subject: str, run: FrozenAssessmentRun, plan: AssessmentManifest,
    steps: list[Step], answer: RecordedAnswer | None, material_steps: MaterialSteps | None,
) -> FindingTrace:
    record, binding = run.snapshot.evidence, run.snapshot.binding
    attempt_calls = {}
    trial_path = None
    if record.execution:
        link = record.execution
        trial = read_trial(
            conn, subject, binding.project_id, binding.assessment_id, link.batch_id, link.trial,
        )
        if (trial.run_id, trial.run_sha256) != (record.run_id, run.sha256):
            raise ManifestIntegrityError
        trial_path = f"{link.batch_path}/trials/{link.trial}"
        attempt_calls = {
            call.id: (attempt.number, call) for attempt in trial.attempts for call in attempt.calls
        }

    links = []
    for step in steps:
        location_state, location = locate_step(step, record.framework_capture, plan)
        attempt_number, call = attempt_calls.get(step.id, (None, None))
        lookup = call.execution.lookup if call and call.execution else None
        links.append(StepEvidenceLink(
            step_id=step.id, attempt_id=step.trace.attempt_id if step.trace else None,
            trial_attempt=attempt_number, lookup_receipt_path=lookup.path if lookup else None,
            location_state=location_state, location=location, missing=missing_observations(step, answer),
        ))
    return FindingTrace(
        origin="product_execution" if record.execution else "import_declaration"
        if record.framework_capture or record.source == "imported" else "unverified_record",
        source=record.source, collector=record.collector, framework=record.framework_capture,
        registered_build_sha256=plan.version.build_sha256, missing_step_ids=record.missing_step_ids,
        trial_path=trial_path, material_steps=material_steps, steps=links,
    )
