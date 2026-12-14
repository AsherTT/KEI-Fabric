"""Bounded, sanitized observations that a framework collector can submit."""

from typing import Annotated, Literal

from pydantic import AfterValidator, Field, StrictBool, StrictInt

from kei_hub.modules.assessment_inputs import EvidenceId, SummaryText, sanitized
from kei_hub.modules.projects import Digest, FrameworkName, Key, Record

Coverage = Literal["complete", "partial"]


class FrameworkAttempt(Record):
    id: EvidenceId
    status: Literal["completed", "failed", "stopped", "unknown"]
    coverage: Coverage


class FrameworkCapture(Record):
    framework: FrameworkName
    version: EvidenceId
    capture_method: EvidenceId
    source_ref: EvidenceId
    source_sha256: Digest | None = None
    build_sha256: Digest | None = None
    attempts: Annotated[list[FrameworkAttempt], Field(min_length=1, max_length=100)]


class StepTrace(Record):
    attempt_id: EvidenceId
    node_id: EvidenceId | None = None
    action: Key | None = None
    # Explicit completion dependencies. A span parent can enclose its child in time.
    depends_on: Annotated[list[EvidenceId], Field(max_length=100)] = Field(default_factory=list)


class ObservedMessage(Record):
    role: Literal["system", "user", "assistant", "tool"]
    content: SummaryText


ObservedMessages = Annotated[list[ObservedMessage], Field(max_length=25)]
ObservedNumber = Annotated[float, Field(strict=True, allow_inf_nan=False)]
ObservedValue = StrictBool | StrictInt | ObservedNumber | SummaryText | None


def sanitized_fields(fields):
    for key in fields:
        sanitized(f"{key}:")
    return fields


ObservedFields = Annotated[
    dict[EvidenceId, ObservedValue], Field(max_length=25), AfterValidator(sanitized_fields)
]


class RouteObservation(Record):
    condition: StrictBool | None = None
    selected_action: Key | None = None


class DelegationDetails(Record):
    recipient: EvidenceId
    delegated_context: ObservedMessages | None = None
    receipt_ref: EvidenceId | None = None
    result: ObservedFields | None = None
