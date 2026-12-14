"""Execute one isolated, budgeted trial against a frozen input and configuration."""

import hashlib
import json
from collections.abc import Callable, Iterator
from contextlib import contextmanager
from typing import Literal
from uuid import UUID, uuid4

from pydantic import AwareDatetime, Field
from sqlalchemy import (
    CheckConstraint,
    Column,
    ForeignKeyConstraint,
    String,
    Table,
    Uuid,
    func,
    select,
)
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.engine import Connection, RowMapping

from kei_hub.modules import trial_execution
from kei_hub.modules.assessment_runs import (
    AssessmentRunBinding,
    AssessmentRunImport,
    EvidenceId,
    bind_assessment_run,
    save_assessment_run,
)
from kei_hub.modules.assessments import (
    AssessmentBudget,
    FrozenAssessment,
    assessments,
    get_assessment,
)
from kei_hub.modules.experiments import EvaluationNotFound, ManifestIntegrityError, snapshot_digest
from kei_hub.modules.model_connections import (
    FrozenModelConnection,
    ModelConnectionSelection,
    ModelConnectionSnapshot,
    ModelParameters,
    ParameterVersion,
    PromptVersion,
    get_model_connection,
)
from kei_hub.modules.project_connections import get_version_registration
from kei_hub.modules.projects import Digest, EnrollmentConflict, Key, Record, metadata
from kei_hub.modules.trial_evidence import Charge, Scope, StopReason, Usage
from kei_hub.modules.trial_execution import LOCAL_MODELS, Budget, BudgetStop, now

configuration_trials = Table(
    "evaluation_configuration_trials",
    metadata,
    Column("project_id", String(64), primary_key=True),
    Column("id", Uuid, primary_key=True),
    Column("assessment_id", Uuid, nullable=False),
    Column("request_sha256", String(64), nullable=False),
    Column("snapshot", JSONB(none_as_null=True)),
    Column("sha256", String(64)),
    Column("checkpoint", JSONB(none_as_null=True)),
    Column("checkpoint_sha256", String(64)),
    CheckConstraint(
        "(checkpoint IS NULL) = (checkpoint_sha256 IS NULL)",
        name="ck_configuration_trial_checkpoint_pair",
    ),
    ForeignKeyConstraint(
        ("project_id", "assessment_id"),
        tuple(assessments.primary_key.columns),
    ),
)

COLLECTOR = "local-configuration-trial-v1"
ConfigurationStop = (
    Literal[
        "entry_unavailable",
        "model_unavailable",
        "price_unknown",
        "price_currency_mismatch",
    ]
    | StopReason
)


class TrialBudgetMismatch(ValueError):
    """The requested trial budget does not fit within its assessment budget."""


class TrialConnectionMismatch(ValueError):
    """The selected connection is bound to another build."""


class ConfigurationTrialRequest(Record):
    id: UUID
    case_id: Key
    connection: ModelConnectionSelection
    budget: AssessmentBudget


class TrialInputIdentity(Record):
    binding: AssessmentRunBinding
    suite_id: Key
    suite_version_id: Key
    input_sha256: Digest
    input_bytes: int


class LocalModelReceipt(Record):
    id: UUID
    source: Literal["local_configuration_executor"] = "local_configuration_executor"
    model: str
    prompt_sha256: Digest
    parameters: ParameterVersion
    output: str


class ConfigurationCall(Record):
    id: UUID
    scope: Scope
    status: Literal["succeeded", "timeout", "failed", "unknown"]
    started_at: AwareDatetime = Field(description="结果未知时，此时间为调用预占时间。")
    ended_at: AwareDatetime | None
    request_sha256: Digest
    usage: Usage
    charge: Charge
    receipt: LocalModelReceipt | None


class TrialRunReference(Record):
    run_id: EvidenceId
    sha256: Digest
    source_path: str


class ConfigurationTrialSnapshot(Record):
    id: UUID
    created_by: Key
    created_at: AwareDatetime
    input: TrialInputIdentity
    connection: FrozenModelConnection
    budget: AssessmentBudget
    collector: Literal["local-configuration-trial-v1"] = COLLECTOR
    source: Literal["synthetic"] = "synthetic"
    status: Literal["completed", "stopped", "failed", "pending", "unknown"] = Field(
        description="pending 表示最终记录待保存。unknown 表示已预占调用预算，执行结果尚无证据。"
    )
    stop_reason: ConfigurationStop | None = None
    blocked_scope: Scope | None = None
    calls: list[ConfigurationCall]
    reserved_micros: int
    provider_receipt: None = None
    provider_bill: None = None
    run: TrialRunReference | None


class FrozenConfigurationTrial(Record):
    snapshot: ConfigurationTrialSnapshot
    sha256: Digest
    attempt_evidence: Literal["checkpointed", "snapshot_only"] = Field(
        description="snapshot_only 表示仅有历史快照中的使用量和回执，无独立的尝试观测。"
    )


def _read(row: RowMapping) -> FrozenConfigurationTrial:
    data, digest = (
        (row["snapshot"], row["sha256"])
        if row["snapshot"] is not None
        else (row["checkpoint"], row["checkpoint_sha256"])
    )
    if data is None or snapshot_digest(data) != digest:
        raise ManifestIntegrityError
    snapshot = ConfigurationTrialSnapshot.model_validate(data)
    if (snapshot.id, snapshot.input.binding.project_id, snapshot.input.binding.assessment_id) != (
        row["id"],
        row["project_id"],
        row["assessment_id"],
    ):
        raise ManifestIntegrityError
    return FrozenConfigurationTrial(
        snapshot=snapshot,
        sha256=digest,
        attempt_evidence="snapshot_only" if row["checkpoint"] is None else "checkpointed",
    )


def model_payload(
    scope: Scope,
    model: str,
    prompt: PromptVersion,
    parameters: ModelParameters,
    input_text: str,
    participant_output: str | None,
    *,
    context: dict | None = None,
) -> bytes:
    data = {
        "scope": scope,
        "model": model,
        "prompt": prompt.text,
        "parameters": parameters.model_dump(mode="json"),
        "input": input_text,
        "participant_output": participant_output,
    }
    if context is not None:
        data["context"] = context
    return json.dumps(
        data,
        sort_keys=True,
        separators=(",", ":"),
        ensure_ascii=False,
    ).encode("utf-8")


def _invoke(
    reservation: ConfigurationCall,
    payload: bytes,
    model: str,
    prompt: PromptVersion,
    parameters: ModelParameters,
) -> ConfigurationCall:
    receipt = None
    try:
        output = trial_execution.call_model(payload, None, model=model)[
            : parameters.max_output_bytes
        ]
    except TimeoutError:
        status = "timeout"
    except OSError:
        status = "failed"
    else:
        status = "succeeded"
        receipt = LocalModelReceipt(
            id=reservation.id,
            model=model,
            prompt_sha256=PromptVersion.freeze(prompt.text).sha256,
            parameters=ParameterVersion.freeze(parameters),
            output=output,
        )
    return reservation.model_copy(
        update={
            "status": status,
            "ended_at": now(),
            "usage": Usage(
                input_bytes=len(payload),
                output_bytes=len(receipt.output) if receipt else None,
                tool_calls=0,
            ),
            "receipt": receipt,
        }
    )


def _quote(
    connection: ModelConnectionSnapshot,
    trial: ConfigurationTrialSnapshot,
    scope: Scope,
    model: str,
) -> tuple[Charge, int] | ConfigurationStop:
    if model not in LOCAL_MODELS:
        return "model_unavailable"
    price_list = connection.price_list
    if price_list is None:
        return "price_unknown"
    if price_list.currency != trial.budget.currency:
        return "price_currency_mismatch"
    rate = (
        price_list.participant_per_call_micros
        if scope == "participant"
        else price_list.scoring_per_call_micros
    )
    if rate is None:
        return "price_unknown"
    budget = Budget(len(trial.calls), trial.reserved_micros)
    try:
        budget.take(trial.budget, rate)
    except BudgetStop as exc:
        return exc.reason
    charge = Charge(
        kind="estimated",
        currency=trial.budget.currency,
        amount_micros=rate,
        source=price_list.source,
        price_version=price_list.version,
        quantity=1,
        unit_price_micros=rate,
        unit="model_invocation",
    )
    return charge, budget.micros


def _save_checkpoint(conn: Connection, trial: ConfigurationTrialSnapshot) -> None:
    data = trial.model_dump(mode="json")
    conn.execute(
        configuration_trials.update()
        .filter_by(project_id=trial.input.binding.project_id, id=trial.id)
        .values(checkpoint=data, checkpoint_sha256=snapshot_digest(data))
    )


def _advance_calls(
    conn: Connection,
    authorize_write: Callable[[Connection], None],
    subject: str,
    trial: ConfigurationTrialSnapshot,
    input_text: str,
) -> ConfigurationTrialSnapshot:
    connection = trial.connection.snapshot
    selected = connection.registration
    steps: tuple[tuple[Scope, str, PromptVersion, ModelParameters], ...] = (
        (
            "participant",
            connection.model,
            connection.participant_prompt,
            connection.parameters.values,
        ),
        (
            "evaluator",
            connection.scoring_model,
            connection.scoring_prompt,
            connection.scoring_parameters.values,
        ),
    )
    participant_output = None
    for index, (scope, model, prompt, parameters) in enumerate(steps):
        if index < len(trial.calls):
            call = trial.calls[index]
        else:
            with conn.begin():
                authorize_write(conn)
                registration = get_version_registration(
                    conn, subject, selected.project_id, selected.agent_id, selected.version_id
                )
                quote = (
                    _quote(connection, trial, scope, model)
                    if registration.local_run_available and registration == selected
                    else "entry_unavailable"
                )
                if isinstance(quote, str):
                    return trial.model_copy(
                        update={"status": "stopped", "stop_reason": quote, "blocked_scope": scope}
                    )
                charge, reserved_micros = quote
                payload = model_payload(scope, model, prompt, parameters, input_text, participant_output)
                call = ConfigurationCall(
                    id=uuid4(),
                    scope=scope,
                    status="unknown",
                    started_at=now(),
                    ended_at=None,
                    request_sha256=hashlib.sha256(payload).hexdigest(),
                    usage=Usage(),
                    charge=charge,
                    receipt=None,
                )
                trial = trial.model_copy(
                    update={
                        "status": "unknown",
                        "blocked_scope": scope,
                        "calls": [*trial.calls, call],
                        "reserved_micros": reserved_micros,
                    }
                )
                # Commit the reservation before the executor can run. If we lose the result,
                # the reservation is already readable and the same scope is never reissued.
                _save_checkpoint(conn, trial)
            with conn.begin():
                authorize_write(conn)
                call = _invoke(call, payload, model, prompt, parameters)
                trial = trial.model_copy(
                    update={
                        "status": "pending",
                        "blocked_scope": None,
                        "calls": [*trial.calls[:index], call],
                    }
                )
                _save_checkpoint(conn, trial)
        if call.status == "unknown":
            return trial
        if call.receipt is None:
            return trial.model_copy(update={"status": "failed"})
        participant_output = call.receipt.output
    return trial.model_copy(update={"status": "completed"})


def _save_participant_run(
    conn: Connection,
    identity: TrialInputIdentity,
    call: ConfigurationCall,
) -> TrialRunReference:
    run_id = f"trial-{call.id}"
    receipt = call.receipt
    status = "completed" if receipt is not None else "failed"
    output = receipt.output if receipt is not None else None
    evidence = AssessmentRunImport.model_validate(
        {
            "run_id": run_id,
            "source": "synthetic",
            "collector": COLLECTOR,
            "coverage": "complete" if receipt else "partial",
            "status": status,
            "started_at": call.started_at,
            "ended_at": call.ended_at,
            "final_output_summary": output,
            "steps": [
                {
                    "id": str(call.id),
                    "kind": "model",
                    "name": "本机配置试跑",
                    "model_name": receipt.model if receipt else None,
                    "status": status,
                    "started_at": call.started_at,
                    "ended_at": call.ended_at,
                    "input_summary": f"输入摘要 {identity.input_sha256}",
                    "output_summary": output,
                    "error_summary": call.status if receipt is None else None,
                }
            ],
        }
    )
    frozen = save_assessment_run(conn, identity.binding, evidence)
    return TrialRunReference(
        run_id=run_id,
        sha256=frozen.sha256,
        source_path=f"/api/v1/projects/{identity.binding.project_id}/run-records/{run_id}",
    )


def _check_budget(requested: AssessmentBudget, allowed: AssessmentBudget) -> None:
    if (
        requested.currency != allowed.currency
        or requested.max_cost_cents > allowed.max_cost_cents
        or requested.max_external_calls > allowed.max_external_calls
    ):
        raise TrialBudgetMismatch


def _make_claim(
    conn: Connection,
    subject: str,
    assessment: FrozenAssessment,
    body: ConfigurationTrialRequest,
    identity: TrialInputIdentity,
) -> ConfigurationTrialSnapshot:
    _check_budget(body.budget, assessment.manifest.budget)
    binding = identity.binding
    connection = get_model_connection(
        conn,
        subject,
        binding.project_id,
        body.connection.name,
        body.connection.version,
    )
    selected = connection.snapshot.registration
    if (
        selected.agent_id,
        selected.version_id,
        selected.environment_id,
        selected.build_sha256,
        selected.source_commit,
        selected.mode,
    ) != (
        binding.agent_id,
        binding.version_id,
        binding.environment_id,
        assessment.manifest.version.build_sha256,
        assessment.manifest.version.source_commit,
        assessment.manifest.version.mode,
    ):
        raise TrialConnectionMismatch
    return ConfigurationTrialSnapshot(
        id=body.id,
        created_by=subject,
        created_at=now(),
        input=identity,
        connection=connection,
        budget=body.budget,
        status="pending",
        calls=[],
        reserved_micros=0,
        run=None,
    )


def _load_or_claim(
    conn: Connection,
    subject: str,
    project_id: str,
    assessment_id: UUID,
    body: ConfigurationTrialRequest,
) -> FrozenConfigurationTrial | tuple[ConfigurationTrialSnapshot, str]:
    assessment = get_assessment(conn, subject, project_id, assessment_id)
    key = {"project_id": project_id, "id": body.id}
    request_sha256 = snapshot_digest(body.model_dump(mode="json"))
    row = conn.execute(select(configuration_trials).filter_by(**key)).mappings().one_or_none()
    if row is not None:
        if (row["assessment_id"], row["request_sha256"]) != (assessment_id, request_sha256):
            raise EnrollmentConflict
        saved = _read(row)
        if row["snapshot"] is not None:
            return saved

    manifest = assessment.manifest
    scene = next((item for item in manifest.scenarios if item.case.id == body.case_id), None)
    if scene is None:
        raise EvaluationNotFound
    text = scene.case.input_text
    input_bytes = text.encode("utf-8")
    identity = TrialInputIdentity(
        binding=bind_assessment_run(assessment, body.case_id),
        suite_id=manifest.suite_id,
        suite_version_id=manifest.suite_version_id,
        input_sha256=hashlib.sha256(input_bytes).hexdigest(),
        input_bytes=len(input_bytes),
    )
    if row is not None:
        if saved.snapshot.input != identity:
            raise ManifestIntegrityError
        return saved.snapshot, text

    trial = _make_claim(conn, subject, assessment, body, identity)
    data = trial.model_dump(mode="json")
    conn.execute(
        configuration_trials.insert().values(
            **key,
            assessment_id=assessment_id,
            request_sha256=request_sha256,
            checkpoint=data,
            checkpoint_sha256=snapshot_digest(data),
        )
    )
    return trial, text


@contextmanager
def _execution_lock(conn: Connection, project_id: str, trial_id: UUID) -> Iterator[None]:
    # A session lock serializes this project/UUID across the short checkpoint transactions.
    key = hashlib.sha256(f"configuration-trial:{project_id}:{trial_id}".encode()).digest()
    lock_id = int.from_bytes(key[:8], "big", signed=True)
    try:
        with conn.begin():
            conn.execute(select(func.pg_advisory_lock(lock_id)))
        yield
    finally:
        if not conn.invalidated:
            try:
                with conn.begin():
                    conn.execute(select(func.pg_advisory_unlock(lock_id)))
            except BaseException:
                # Discard the physical session if the pool cannot safely reuse it.
                conn.invalidate()
                raise


def _finish(conn: Connection, trial: ConfigurationTrialSnapshot) -> FrozenConfigurationTrial:
    if trial.calls and trial.calls[0].status != "unknown":
        run = _save_participant_run(conn, trial.input, trial.calls[0])
        trial = trial.model_copy(update={"run": run})
    data = trial.model_dump(mode="json")
    digest = snapshot_digest(data)
    conn.execute(
        configuration_trials.update()
        .filter_by(project_id=trial.input.binding.project_id, id=trial.id)
        .values(snapshot=data, sha256=digest)
    )
    return FrozenConfigurationTrial(snapshot=trial, sha256=digest, attempt_evidence="checkpointed")


def start_configuration_trial(
    conn: Connection,
    subject: str,
    project_id: str,
    assessment_id: UUID,
    body: ConfigurationTrialRequest,
    *,
    authorize_write: Callable[[Connection], None],
    authorize_claim: Callable[[Connection], None],
) -> tuple[FrozenConfigurationTrial, bool]:
    # Check permission before waiting, without holding membership locks during the wait.
    with conn.begin():
        authorize_write(conn)
    with _execution_lock(conn, project_id, body.id):
        with conn.begin():
            authorize_write(conn)
            authorize_claim(conn)
            claimed = _load_or_claim(conn, subject, project_id, assessment_id, body)
        if isinstance(claimed, FrozenConfigurationTrial):
            return claimed, True

        trial, text = claimed
        trial = _advance_calls(conn, authorize_write, subject, trial, text)
        with conn.begin():
            authorize_write(conn)
            return _finish(conn, trial), False


def get_configuration_trial(
    conn: Connection,
    subject: str,
    project_id: str,
    assessment_id: UUID,
    trial_id: UUID,
) -> FrozenConfigurationTrial:
    get_assessment(conn, subject, project_id, assessment_id)
    row = (
        conn.execute(
            select(configuration_trials).filter_by(
                project_id=project_id, assessment_id=assessment_id, id=trial_id
            )
        )
        .mappings()
        .one_or_none()
    )
    if row is None:
        raise EvaluationNotFound
    return _read(row)
