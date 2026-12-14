"""Versioned, declarative inputs for single-run checks and collected observations."""

import re
from typing import Annotated, Literal

from pydantic import AfterValidator, Field, StringConstraints, model_validator

from kei_hub.modules.experiments import BusinessDate, SourceLocation
from kei_hub.modules.projects import Digest, Record

# Reject recognizable credential material even when pasted in a permitted summary field.
# Unmarked free text still has to be redacted at the source.
_CREDENTIAL = re.compile(
    r"""(?:authorization|(?:set-)?cookie|(?:access|refresh|session)[_-]?token|password|passwd|"""
    r"""token|api[_-]?key|client[_-]?secret|secret(?:[_-]?key)?)["']?\s*[:=]|"""
    r"""\b(?:bearer|basic)\s+[a-z0-9+/_.=-]+|-----BEGIN [\w ]*PRIVATE KEY-----|"""
    r"""(?:gh[pousr]_|github_pat_|sk-(?:proj-)?|AKIA)[a-z0-9_-]{12,}|"""
    r"""eyJ[a-z0-9_-]+\.[a-z0-9_-]+\.[a-z0-9_-]+|[a-z][a-z0-9+.-]*://[^/\s@]+:[^/\s@]+@""",
    re.IGNORECASE,
)


def sanitized(value: str) -> str:
    if _CREDENTIAL.search(value) or "\x00" in value:
        raise ValueError("请先清除凭据和无效字符")
    return value


EvidenceId = Annotated[
    str, StringConstraints(pattern=r"^[A-Za-z0-9][A-Za-z0-9._-]{0,95}$"), AfterValidator(sanitized)
]
SummaryText = Annotated[str, StringConstraints(max_length=2000), AfterValidator(sanitized)]


class MaterialRef(Record):
    source_id: EvidenceId | None = None
    source_version_id: EvidenceId | None = None
    chunk_id: EvidenceId | None = None
    chunk_version_id: EvidenceId | None = None
    location: SourceLocation | None = Field(default=None, exclude_if=lambda value: value is None)
    excerpt_sha256: Digest | None = Field(default=None, exclude_if=lambda value: value is None)

    @model_validator(mode="after")
    def identified(self):
        if self.source_id is None and self.chunk_id is None:
            raise ValueError("资料或切片须有编号")
        if (self.source_version_id and not self.source_id) or (
            self.chunk_version_id and not self.chunk_id
        ):
            raise ValueError("版本须指明所属资料或切片")
        if self.location and (self.source_id, self.source_version_id) != (
            self.location.source_id, self.location.version_id
        ):
            raise ValueError("来源页须匹配资料编号和版本")
        return self


class ToolRef(Record):
    name: EvidenceId
    version: EvidenceId


class ObservedLookupArguments(Record):
    business_date: BusinessDate | None = None
    source: SourceLocation | None = None

    @model_validator(mode="after")
    def sanitized_source(self):
        if self.source:
            sanitized(self.source.source_id)
            sanitized(self.source.version_id)
        return self


class RuleSource(Record):
    source_ref: EvidenceId
    schema_version: Literal["1"]


class SimpleBasis(RuleSource):
    kind: Literal["case_result", "steps_complete", "readonly", "retrieval_not_applicable"]


class MaterialsBasis(RuleSource):
    kind: Literal["required_materials"]
    materials: Annotated[list[MaterialRef], Field(min_length=1, max_length=100)]

    @model_validator(mode="after")
    def versioned(self):
        for ref in self.materials:
            if (ref.source_id and not ref.source_version_id) or (
                ref.chunk_id and not ref.chunk_version_id
            ):
                raise ValueError("必要材料须注明标识和对应版本")
        return self


class ToolBusinessDateBasis(RuleSource):
    kind: Literal["tool_business_date"]
    tool: ToolRef


CheckBasis = Annotated[
    SimpleBasis | MaterialsBasis | ToolBusinessDateBasis, Field(discriminator="kind")
]


class RecordedAnswer(Record):
    text: SummaryText
    citation: SourceLocation | None = None
    step_id: EvidenceId | None = None


class MaterialSteps(Record):
    retrieval: EvidenceId
    rerank: EvidenceId
    model: EvidenceId


class AccessObservation(Record):
    step_id: EvidenceId
    action: Literal["read", "write"] | None = None
    decision: Literal["allowed", "denied"] | None = None
    write_effect: Literal["applied", "not_applied"] | None = None


class RunAnnotations(RuleSource):
    """Source-declared observations imported alongside a run, separate from plan criteria."""

    answer: RecordedAnswer | None = None
    material_steps: MaterialSteps | None = None
    access: Annotated[list[AccessObservation], Field(max_length=100)] = Field(default_factory=list)

    def validate_steps(self, steps):
        if self.answer and self.answer.step_id and self.answer.step_id not in steps:
            raise ValueError("实际答复引用的步骤不在本次记录内")
        if self.material_steps:
            for kind, step_id in self.material_steps.model_dump().items():
                if step_id not in steps or steps[step_id].kind != kind:
                    raise ValueError("材料链须引用同一运行中对应类型的步骤")
        if len({item.step_id for item in self.access}) != len(self.access):
            raise ValueError("同一工具调用只能标注一次")
        for item in self.access:
            step = steps.get(item.step_id)
            if step is None or step.kind != "tool":
                raise ValueError("动作标注须引用本次运行的工具步骤")
            if item.write_effect and not step.receipt_ref:
                raise ValueError("确认业务写入终态须有该工具步骤的业务回执编号")
