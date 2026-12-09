"""Immutable model connection versions and the exact settings they select."""

from typing import Annotated

from pydantic import AfterValidator, Field, StringConstraints
from sqlalchemy import Column, ForeignKeyConstraint, String, Table, select
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.engine import Connection, RowMapping

from kei_hub.modules.assessment_inputs import EvidenceId, sanitized
from kei_hub.modules.experiments import (
    CaseText,
    EvaluationNotFound,
    ManifestIntegrityError,
    can_access_project,
    snapshot_digest,
)
from kei_hub.modules.project_connections import (
    ConnectionNotFound,
    VersionRegistration,
    get_version_registration,
)
from kei_hub.modules.projects import Digest, Key, Record, Ref, add_record, metadata, versions
from kei_hub.modules.trial_evidence import Currency
from kei_hub.modules.trial_execution import DEFAULT_LOCAL_MODEL

model_connections = Table(
    "evaluation_model_connections",
    metadata,
    Column("project_id", String(64), primary_key=True),
    Column("name", String(64), primary_key=True),
    Column("version", String(64), primary_key=True),
    Column("agent_id", String(64), nullable=False),
    Column("agent_version_id", String(64), nullable=False),
    Column("snapshot", JSONB, nullable=False),
    Column("sha256", String(64), nullable=False),
    ForeignKeyConstraint(
        ("project_id", "agent_id", "agent_version_id"),
        tuple(versions.primary_key.columns),
    ),
)

ConnectionName = Annotated[
    str,
    StringConstraints(
        max_length=64, pattern=r"^[A-Za-z0-9_\u3400-\u9fff][A-Za-z0-9_.\u3400-\u9fff-]*$"
    ),
]
PromptText = Annotated[CaseText, AfterValidator(sanitized)]
ModelName = Annotated[Ref, AfterValidator(sanitized)]
# A single trial can meter two calls. Keep their sum exact in the web contract.
TrialRate = Annotated[int, Field(strict=True, ge=0, le=4_503_599_627_370_495)]


class ModelParameters(Record):
    seed: Annotated[int, Field(strict=True, ge=0, le=2_147_483_647)] = 0
    max_output_bytes: Annotated[int, Field(strict=True, ge=1, le=64)] = 64


class PromptVersion(Record):
    text: PromptText
    sha256: Digest

    @classmethod
    def freeze(cls, text: str) -> "PromptVersion":
        return cls(text=text, sha256=snapshot_digest({"text": text}))


class ParameterVersion(Record):
    values: ModelParameters
    sha256: Digest

    @classmethod
    def freeze(cls, values: ModelParameters) -> "ParameterVersion":
        return cls(values=values, sha256=snapshot_digest(values.model_dump(mode="json")))


class TrialPriceList(Record):
    source: EvidenceId
    version: EvidenceId
    currency: Currency
    participant_per_call_micros: TrialRate | None = None
    scoring_per_call_micros: TrialRate | None = None


class SaveModelConnection(Record):
    agent_id: Key
    agent_version_id: Key
    model: ModelName
    participant_prompt: PromptText
    scoring_prompt: PromptText
    parameters: ModelParameters
    price_list: TrialPriceList | None = None


class ModelConnectionSelection(Record):
    name: ConnectionName
    version: Key


class ModelConnectionSnapshot(ModelConnectionSelection):
    registration: VersionRegistration
    model: ModelName
    participant_prompt: PromptVersion
    scoring_prompt: PromptVersion
    parameters: ParameterVersion
    scoring_model: ModelName
    scoring_parameters: ParameterVersion
    price_list: TrialPriceList | None


class FrozenModelConnection(Record):
    snapshot: ModelConnectionSnapshot
    sha256: Digest


def _read(row: RowMapping) -> FrozenModelConnection:
    if snapshot_digest(row["snapshot"]) != row["sha256"]:
        raise ManifestIntegrityError
    snapshot = ModelConnectionSnapshot.model_validate(row["snapshot"])
    registration = snapshot.registration
    if (
        snapshot.name,
        snapshot.version,
        registration.project_id,
        registration.agent_id,
        registration.version_id,
    ) != (
        row["name"],
        row["version"],
        row["project_id"],
        row["agent_id"],
        row["agent_version_id"],
    ):
        raise ManifestIntegrityError
    return FrozenModelConnection(snapshot=snapshot, sha256=row["sha256"])


def save_model_connection(
    conn: Connection,
    subject: str,
    project_id: str,
    name: str,
    version: str,
    body: SaveModelConnection,
) -> FrozenModelConnection:
    try:
        registration = get_version_registration(
            conn,
            subject,
            project_id,
            body.agent_id,
            body.agent_version_id,
        )
    except ConnectionNotFound:
        raise EvaluationNotFound from None
    snapshot = ModelConnectionSnapshot(
        name=name,
        version=version,
        registration=registration,
        model=body.model,
        participant_prompt=PromptVersion.freeze(body.participant_prompt),
        scoring_prompt=PromptVersion.freeze(body.scoring_prompt),
        parameters=ParameterVersion.freeze(body.parameters),
        scoring_model=DEFAULT_LOCAL_MODEL,
        scoring_parameters=ParameterVersion.freeze(ModelParameters()),
        price_list=body.price_list,
    )
    data = snapshot.model_dump(mode="json")
    digest = snapshot_digest(data)
    add_record(
        conn,
        model_connections,
        {
            "project_id": project_id,
            "name": name,
            "version": version,
            "agent_id": body.agent_id,
            "agent_version_id": body.agent_version_id,
            "snapshot": data,
            "sha256": digest,
        },
    )
    return FrozenModelConnection(snapshot=snapshot, sha256=digest)


def get_model_connection(
    conn: Connection,
    subject: str,
    project_id: str,
    name: str,
    version: str,
) -> FrozenModelConnection:
    row = (
        conn.execute(
            select(model_connections)
            .filter_by(project_id=project_id, name=name, version=version)
            .where(can_access_project(subject, project_id))
        )
        .mappings()
        .one_or_none()
    )
    if row is None:
        raise EvaluationNotFound
    return _read(row)


def list_model_connections(
    conn: Connection,
    subject: str,
    project_id: str,
    limit: int,
    offset: int,
) -> list[ModelConnectionSelection]:
    if not conn.scalar(select(can_access_project(subject, project_id))):
        raise EvaluationNotFound
    cols = model_connections.c
    rows = conn.execute(
        select(cols.name, cols.version)
        .where(cols.project_id == project_id)
        .order_by(cols.name, cols.version)
        .limit(limit)
        .offset(offset)
    ).mappings()
    return [ModelConnectionSelection.model_validate(row) for row in rows]
