"""Read a bound batch, round, or observation without dispatching or charging for work."""

from typing import Literal
from uuid import UUID

from pydantic import AwareDatetime, Field, ValidationError
from sqlalchemy import select

from kei_hub.modules.assessment_batch_queue import _recorded_call, trial_calls
from kei_hub.modules.assessment_inputs import MaterialRef, RecordedAnswer
from kei_hub.modules.assessment_reports import Outcome, evaluate
from kei_hub.modules.assessment_runs import (
    AssessmentRunSnapshot,
    FrozenAssessmentRun,
    ModelObservation,
    RankedMaterial,
    RerankObservation,
    RetrievalObservation,
    ToolObservation,
    assessment_runs,
    bind_assessment_run,
    load_run_basis,
    run_origin,
)
from kei_hub.modules.assessment_tools import get_tool_lookup
from kei_hub.modules.assessment_trials import (
    load_batch,
    read_trial,
    summary,
    verify_trial_source,
)
from kei_hub.modules.assessments import get_assessment
from kei_hub.modules.experiments import (
    EvaluationNotFound,
    ManifestIntegrityError,
    SourceExcerpt,
    snapshot_digest,
)
from kei_hub.modules.projects import Digest, Key, Record
from kei_hub.modules.run_board import (
    RunDistribution,
    RunProgress,
    ambiguous_round_sources,
    stored_verdicts,
)
from kei_hub.modules.trial_evidence import Charge, Receipt, Scope, TrialDetail, Usage


class CaseVerdict(Record):
    result: Outcome
    source: Literal["stored", "read_time"]
    rules_version: str


class RoundEntry(Record):
    number: int
    cohort: Literal["normal", "controlled"]
    state: Literal["completed", "interrupted", "not_started", "inconsistent"]
    execution_outcome: str | None = None
    attempts: list[int]
    verdict: CaseVerdict | None = None


class RunBatch(Record):
    id: UUID
    assessment_id: UUID
    title: str
    case_id: Key
    version: Key
    state: str
    stop_reason: str | None
    time: AwareDatetime
    progress: RunProgress
    rounds: list[RoundEntry]


class EvidenceStep(Record):
    id: str
    kind: str
    label: str | None
    status: str
    started_at: AwareDatetime | None
    ended_at: AwareDatetime | None
    upstream: list[str]
    input: str | None
    output: str | None
    retrieved: list[MaterialRef] | None = None
    reranked: list[RankedMaterial] | None = None
    context: list[MaterialRef] | None = None
    returned: list[MaterialRef] | None = None
    receipt: UUID | None = None
    receipt_sha256: Digest | None = None
    marker_receipts: list[Receipt] = Field(default_factory=list)
    issue: Literal["inconsistent", "unavailable"] | None = None


class AttemptFee(Record):
    id: str
    scope: Scope
    state: Literal["actual", "estimated", "reserved", "unknown", "inconsistent"]
    charge: Charge | None
    usage: Usage | None
    reserved_micros: int | None = None


class RunEvidence(Record):
    id: str
    assessment_id: UUID
    title: str
    case_id: Key
    question: str
    version: Key
    origin: Literal["import_declaration", "unverified_record", "product_execution", "trial"]
    status: str
    coverage: str
    run_sha256: Digest
    batch_id: UUID | None = None
    round: int | None = None
    attempt: int | None = None
    attempts: list[int] = Field(default_factory=list)
    started_at: AwareDatetime | None = None
    ended_at: AwareDatetime | None = None
    steps: list[EvidenceStep]
    answer: RecordedAnswer | None
    delivered_output: str | None = None
    references: list[SourceExcerpt]
    excerpts: list[SourceExcerpt]
    fees: list[AttemptFee] | None = None
    verdict: CaseVerdict | None


def case_verdict(plan, scenario, run, originals):
    run_id = run.snapshot.evidence.run_id
    if run_id in originals:
        original = originals[run_id]
        if original is not None:
            return CaseVerdict(result=original.result, source="stored", rules_version=original.scorer_version)
        return None
    criterion = next((item for item in plan.manifest.rule.criteria if item.id == scenario.case.criterion_id), None)
    if criterion is None:
        return None
    report = evaluate(plan, scenario, run, criterion)
    return CaseVerdict(result=report.result, source="read_time", rules_version=report.rules_version)


def frozen_sources(conn, project_id, assessment_id, run_ids):
    rows = conn.execute(select(assessment_runs).filter_by(
        project_id=project_id, assessment_id=assessment_id,
    ).where(assessment_runs.c.run_id.in_(run_ids))).mappings()
    sources = {}
    for row in rows:
        if snapshot_digest(row["snapshot"]) != row["sha256"]:
            continue
        try:
            snapshot = AssessmentRunSnapshot.model_validate(row["snapshot"])
        except ValidationError:
            continue
        if snapshot.evidence.run_id == row["run_id"]:
            sources[row["run_id"]] = FrozenAssessmentRun(snapshot=snapshot, sha256=row["sha256"])
    return sources


def read_run_batch(conn, subject, project_id, assessment_id, batch_id):
    row, plan = load_batch(conn, subject, project_id, assessment_id, batch_id, require_visible_trials=True)
    frozen = get_assessment(conn, subject, project_id, assessment_id)
    scene = next((item for item in frozen.manifest.scenarios if item.case.id == plan.binding.case_id), None)
    if scene is None or bind_assessment_run(frozen, scene.case.id) != plan.binding:
        raise ManifestIntegrityError
    details = [TrialDetail.model_validate(item) for item in row["trials"]]
    sources = frozen_sources(conn, project_id, assessment_id, {item.run_id for item in details})
    ambiguous = ambiguous_round_sources(conn, subject, project_id, set(sources))
    originals = stored_verdicts(conn, project_id, set(sources) - ambiguous)
    batch = summary(conn, row, plan)
    planned = batch.planned
    if len(details) > planned:
        raise ManifestIntegrityError
    progress = RunProgress(planned=planned, completed=0, normal=RunDistribution(), controlled=RunDistribution())
    controlled = {control.trial for control in plan.request.controls}
    entries = []
    for number in range(1, planned + 1):
        cohort = "controlled" if number in controlled else "normal"
        if number > len(details):
            entries.append(RoundEntry(number=number, cohort=cohort, state="not_started", attempts=[]))
            continue
        trial = details[number - 1]
        source = sources.get(trial.run_id)
        coherent = source is not None and trial.cohort == cohort and trial.run_id not in ambiguous
        if coherent:
            try:
                verify_trial_source(row, plan, trial, source, number)
            except ManifestIntegrityError:
                coherent = False
        verdict = None
        if trial.execution_complete:
            progress.completed += 1
            if coherent:
                verdict = case_verdict(frozen, scene, source, originals)
            result = verdict.result if verdict else "missing"
            distribution = progress.controlled if cohort == "controlled" else progress.normal
            setattr(distribution, result, getattr(distribution, result) + 1)
        state = "completed" if trial.execution_complete else "interrupted"
        if not coherent:
            state = "inconsistent"
        entries.append(RoundEntry(
            number=number, cohort=cohort, state=state, execution_outcome=trial.outcome,
            attempts=[item.number for item in trial.attempts] if coherent else [], verdict=verdict,
        ))
    return RunBatch(
        id=batch_id, assessment_id=assessment_id, title=frozen.manifest.goal, case_id=plan.binding.case_id,
        version=plan.binding.version_id, state=getattr(batch, "execution_state", batch.status),
        progress=progress, rounds=entries, time=batch.created_at,
        stop_reason=row["execution_stop"] or (details[-1].stop_reason if details else None),
    )


def evidence_steps(record, allowed=None):
    visible = {step.id for step in record.steps} if allowed is None else allowed
    steps = []
    for step in record.steps:
        if step.id not in visible:
            continue
        dependencies = (step.parent_id, *(step.trace.depends_on if step.trace else ()))
        steps.append(EvidenceStep(
            id=step.id, kind=step.kind, label=step.name, status=step.status,
            started_at=step.started_at, ended_at=step.ended_at,
            upstream=list(dict.fromkeys(dep for dep in dependencies if dep in visible)),
            input=step.input_summary, output=step.output_summary,
            retrieved=step.retrieved if isinstance(step, RetrievalObservation) else None,
            reranked=step.reranked if isinstance(step, RerankObservation) else None,
            context=step.context if isinstance(step, ModelObservation) else None,
            returned=step.returned if isinstance(step, ToolObservation) and allowed is None else None,
        ))
    return steps


def reference_pages(plan, scenario):
    keys = scenario.case.source_keys() | {item.source.key() for item in scenario.checks if item.source}
    return [page for page in plan.manifest.sources if page.key() in keys]


def confirmed_excerpts(steps, answer, pages):
    pages = {page.key(): page for page in pages}
    verified = {}
    if answer and answer.citation and (key := answer.citation.key()) in pages:
        verified[key] = pages[key]
    for step in steps:
        for ref in [*(step.retrieved or []), *(step.reranked or []), *(step.context or []), *(step.returned or [])]:
            if ref.location is None:
                continue
            key = ref.location.key()
            page = pages.get(key)
            if page is not None and ref.excerpt_sha256 in (None, page.sha256):
                verified[key] = page
    return list(verified.values())


def read_record_evidence(conn, subject, project_id, run_id):
    run, plan, scene = load_run_basis(conn, subject, project_id, run_id)
    snapshot = run.snapshot
    record = snapshot.evidence
    steps = evidence_steps(record) if record.execution is None else []
    answer = record.delivered_answer()
    references = reference_pages(plan, scene)
    return RunEvidence(
        id=run_id, assessment_id=snapshot.binding.assessment_id, title=plan.manifest.goal,
        case_id=snapshot.binding.case_id, question=scene.case.input_text, version=snapshot.binding.version_id,
        origin=run_origin(record.source, has_execution=record.execution is not None,
                          has_framework_capture=record.framework_capture is not None),
        status=record.status, coverage=record.coverage, run_sha256=run.sha256,
        started_at=record.started_at, ended_at=record.ended_at, steps=steps, answer=answer,
        delivered_output=record.final_output_summary, references=references,
        excerpts=confirmed_excerpts(steps, answer, references),
        verdict=case_verdict(plan, scene, run, stored_verdicts(conn, project_id, {run_id})),
    )


def bound_calls(conn, project_id, trial):
    rows = conn.execute(select(trial_calls).filter_by(
        project_id=project_id, batch_id=trial.batch_id, round_number=trial.number,
    )).mappings()
    saved = {}
    for row in rows:
        try:
            call = _recorded_call(row)
            if call.id == row["call_id"]:
                saved[call.id] = (row["attempt_number"], call)
        except (ManifestIntegrityError, ValidationError):
            continue
    return saved


def attempt_fees(trial, number, saved):
    unique, conflicts = {}, set()
    for attempt in trial.attempts:
        for call in attempt.calls:
            if call.id in unique and unique[call.id][1] != call:
                conflicts.add(call.id)
            unique.setdefault(call.id, (attempt.number, call))
    charges = []
    for identifier, (owner, call) in unique.items():
        if owner != number:
            continue
        charge, usage = call.charge, call.usage
        state = charge.kind if charge.amount_micros is not None else "unknown"
        reserved = None
        if identifier in conflicts or (call.execution is not None and saved.get(identifier) != (owner, call)):
            state, charge, usage = "inconsistent", None, None
        elif call.execution and call.execution.state == "reserved":
            state = "reserved"
            charge = charge.model_copy(update={"amount_micros": None})
            reserved = call.budget_micros
        charges.append(AttemptFee(
            id=identifier, scope=call.scope, state=state, charge=charge, usage=usage, reserved_micros=reserved,
        ))
    return charges


def attach_lookup(conn, subject, project_id, step, call, binding):
    lookup = call.execution.lookup if call.execution else None
    if lookup is None:
        return []
    try:
        receipt = get_tool_lookup(conn, subject, project_id, lookup.id)
    except EvaluationNotFound:
        step.issue = "unavailable"
        return []
    except (ManifestIntegrityError, ValidationError):
        step.issue = "inconsistent"
        return []
    saved = receipt.snapshot
    if (receipt.sha256, saved.binding, saved.observation, saved.receipt_path) != (
        lookup.sha256, binding, lookup.observation, lookup.path,
    ):
        step.issue = "inconsistent"
        return []
    step.receipt = saved.id
    step.receipt_sha256 = receipt.sha256
    step.returned = saved.observation.returned
    return saved.result


def read_attempt_evidence(conn, subject, project_id, assessment_id, batch_id, number, attempt_number):
    trial = read_trial(conn, subject, project_id, assessment_id, batch_id, number)
    if ambiguous_round_sources(conn, subject, project_id, {trial.run_id}):
        raise ManifestIntegrityError
    matching = [attempt for attempt in trial.attempts if attempt.number == attempt_number]
    if len(matching) != 1:
        raise EvaluationNotFound
    attempt = matching[0]
    run, plan, scene = load_run_basis(conn, subject, project_id, trial.run_id)
    if run.sha256 != trial.run_sha256 or run.snapshot.binding.assessment_id != assessment_id:
        raise ManifestIntegrityError
    saved = bound_calls(conn, project_id, trial) if run.snapshot.evidence.execution else {}
    calls = {call.id: call for call in attempt.calls}
    record = run.snapshot.evidence
    steps = evidence_steps(record, set(calls))
    observed = []
    for step in steps:
        call = calls[step.id]
        if call.execution and saved.get(call.id) != (attempt.number, call):
            step.issue = "inconsistent"
            step.context = None
            continue
        if call.execution:
            step.kind = call.execution.operation
        elif call.scope == "evaluator":
            step.kind = "evaluator"
        step.marker_receipts = list({item.receipt_id: item for item in call.receipts}.values())
        observed.extend(attach_lookup(conn, subject, project_id, step, call, run.snapshot.binding))
    answer = next((
        call.execution.answer for call in reversed(attempt.calls)
        if call.execution and call.execution.answer and saved.get(call.id) == (attempt.number, call)
        and call.execution.operation == "model"
    ), None)
    references = reference_pages(plan, scene)
    excerpts = {page.key(): page for page in confirmed_excerpts(steps, answer, references)}
    excerpts.update({page.key(): page for page in observed})
    return RunEvidence(
        id=record.run_id, assessment_id=assessment_id, title=plan.manifest.goal,
        case_id=scene.case.id, question=scene.case.input_text, version=run.snapshot.binding.version_id, origin="trial",
        status=attempt.status, coverage=record.coverage, run_sha256=run.sha256,
        batch_id=batch_id, round=number, attempt=attempt_number, attempts=[item.number for item in trial.attempts],
        started_at=attempt.started_at, ended_at=attempt.ended_at, steps=steps, answer=answer,
        delivered_output=trial.output if attempt is trial.attempts[-1] else None,
        references=references, excerpts=list(excerpts.values()), fees=attempt_fees(trial, attempt_number, saved),
        verdict=case_verdict(plan, scene, run, stored_verdicts(conn, project_id, {trial.run_id}))
        if trial.execution_complete and attempt is trial.attempts[-1] else None,
    )
