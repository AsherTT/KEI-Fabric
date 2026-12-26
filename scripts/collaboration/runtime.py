"""KEI collaboration state, evidence gates and a reproducible context entrypoint.

Run with the existing backend Python (Pydantic). No product imports or database I/O.
Receipt identities are checked against retained host evidence.
"""

from __future__ import annotations

import argparse
import hashlib
import json
import os
import re
import subprocess
import sys
import tempfile
import uuid
from contextlib import contextmanager
from pathlib import Path
from typing import Annotated, Literal

from candidate import candidate_paths
from pydantic import BaseModel, ConfigDict, Field, ValidationError

STATE = "docs/collaboration/state.json"
PAGE = "docs/collaboration/current-state.md"
SCHEMA = "docs/collaboration/state.schema.json"
HISTORY = "docs/collaboration/history"
FORMAL_CHECKOUT = Path("E:/通用Agent工作区/projects/评测集中台-dev-new")
S45_SPEC = "docs/development/stages/s4-5/spec.md"
WORKSPACE = "frontend/prototypes/workspace/src/main.jsx"
CONTRACT = ("frontend/openapi.json", "frontend/src/api/generated.ts", "scripts/export-openapi.py")
WP16_FILES = {
    "accepted.json", "freeze.json", "manifest.json", "independent-readback.json",
    "independent-receipt.json", "independent-report.md", "technical-review.json",
    "technical-report.md", "repair-handoff.md",
}
BRIDGE_FILES = WP16_FILES | {
    "r98.json", "r311.json", "r311.md", "stage-spec.md", "dispatch.txt", "native-identity.json",
}
ARCHIVE_FILES = BRIDGE_FILES | {"evidence.json", "authorization.json", "before-page.md", "new-handoff.md"}
Digest = Annotated[str, Field(pattern=r"^[0-9a-f]{64}$")]
GitSha = Annotated[str, Field(pattern=r"^[0-9a-f]{40}$")]
Text = Annotated[str, Field(min_length=1, max_length=600)]
Result = Literal["not run", "blocked", "failed", "passed"]
NATIVE_HOSTS = {
    "gpt": "codex",
    "glm": "dsh",
    "deepseek": "dsh",
    "gemini": "antigravity",
}
REVIEWER_FAMILIES = {"gpt", "gemini"}


class Record(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True)


class Ref(Record):
    path: Text
    sha256: Digest


class Actor(Record):
    model_family: Literal["gpt", "glm", "deepseek", "gemini"]
    session_id: Text
    identity: Literal["unverified", "human_reviewed", "host_verified"] = "unverified"
    identity_evidence: Ref | None = None


class NativeIdentity(Record):
    host: Literal["codex", "dsh", "antigravity"]
    session_id: Text
    model: Text
    turn_id: Text
    log_sha256: Digest


class TestRun(Record):
    status: Result = "not run"
    actor: Text | None = None
    receipt: Ref | None = None
    reason: Text | None = None


class Review(Record):
    status: Result = "not run"
    actor: Text | None = None
    receipt: Ref | None = None


class Task(Record):
    stage: Text
    title: Text
    state: Literal["in_progress", "awaiting_glm", "awaiting_review", "accepted"]
    spec: Ref
    handoff: Text
    candidate_id: Text
    base: GitSha
    head: GitSha
    implementation: Ref | None
    developers: Annotated[list[Text], Field(min_length=1)]
    required_checks: Annotated[list[Text], Field(min_length=1)]
    test: TestRun = Field(default_factory=TestRun)
    review: Review = Field(default_factory=Review)
    tester_family: Literal["glm", "deepseek"] = "glm"
    replacement_authorization: Ref | None = None
    next_action: Text
    notes: list[Text] = Field(default_factory=list)


class Milestone(Record):
    stage: Text
    decision: Literal["accepted_by_user_substitution"]
    evidence: Ref


class State(Record):
    schema_version: Literal[1]
    state_revision: Annotated[int, Field(ge=1)]
    branch: Text
    head: GitSha
    actors: dict[Text, Actor]
    tasks: Annotated[list[Task], Field(min_length=1)]
    milestones: list[Milestone] = Field(default_factory=list)
    rebaseline: Ref | None = None


class RebaselineAuthorization(Record):
    scope: Literal["isolated-copy", "linked-worktree"]
    purpose: Literal["validation", "project"]
    checkout: Text
    git_dir: Text
    common_dir: Text
    coordinator: Text
    task: Text
    dispatch: Text
    operator: Text
    branch: Literal["dev-new"]
    head: GitSha
    revision: Annotated[int, Field(ge=1)]
    state_sha256: Digest
    page_sha256: Digest
    evidence: Ref
    candidate: Text
    handoff: Ref


class RebaselineEvidence(Record):
    backend_head: GitSha
    workspace_origin: GitSha
    frontend_sha256: dict[Text, Digest]
    changed_operations: list[list[Text]]
    files: dict[Text, Digest]


class GateError(ValueError):
    pass


def digest(path: Path) -> str:
    with path.open("rb") as handle:
        result = hashlib.file_digest(handle, "sha256")
    return result.hexdigest()


def json_read(path: Path):
    return json.loads(path.read_text(encoding="utf-8-sig"))


def local(root: Path, name: str) -> Path:
    if (
        "\\" in name
        or Path(name).is_absolute()
        or ".." in Path(name).parts
        or ":" in name
    ):
        raise GateError("仓库相对路径非法")
    path = (root / name).resolve()
    if not path.is_relative_to(root) or path == root:
        raise GateError("路径越过工作区")
    return path


def referenced(root: Path, ref: Ref) -> Path:
    path = Path(ref.path)
    if path.is_absolute():
        path = path.resolve()
        if not path.is_relative_to(root.parent):
            raise GateError("外部证据须位于当前 E 盘项目的同级存储区")
    else:
        path = local(root, ref.path)
    if not path.is_file() or digest(path) != ref.sha256:
        raise GateError(f"引用缺失或摘要不符：{ref.path}")
    return path


def manifest_check(root: Path, ref: Ref):
    value = json_read(referenced(root, ref))
    members = value.get("files") if isinstance(value, dict) else None
    if not isinstance(members, list) or not members:
        raise GateError("实现清单需要非空 files")
    seen = set()
    for member in members:
        if not isinstance(member, dict) or set(member) - {"path", "sha256", "bytes"}:
            raise GateError("实现成员格式非法")
        name, expected = member.get("path"), member.get("sha256")
        if not isinstance(name, str) or name.casefold() in seen:
            raise GateError("重复或非法实现路径")
        seen.add(name.casefold())
        path = local(root, name)
        if expected is None:
            if path.exists():
                raise GateError(f"预期删除的实现仍存在：{name}")
        elif (
            not re.fullmatch(r"[0-9a-f]{64}", str(expected))
            or not path.is_file()
            or digest(path) != expected
        ):
            raise GateError(f"实现漂移：{name}")
    if value.get("scope") == "git-worktree-v1":
        specs = value.get("specs", [])
        if not isinstance(specs, list) or not all(isinstance(s, str) for s in specs):
            raise GateError("Spec 范围无效")
        expected = {name.casefold() for name in candidate_paths(root, specs)}
        if seen != expected:
            raise GateError("候选文件集合漂移，核对新增及移除的实现")


def identity_check(root: Path, state: State, actor_id: str) -> str | None:
    actor = state.actors[actor_id]
    if actor.identity == "unverified" or actor.identity_evidence is None:
        raise GateError("执行者身份尚未核实，须提供有效身份凭证")
    if actor.model_family == "gemini" and actor.identity != "host_verified":
        raise GateError("Gemini 执行者须提供 host_verified 原生宿主身份记录")
    proof = json_read(referenced(root, actor.identity_evidence))
    if not isinstance(proof, dict):
        raise GateError("身份核实记录必须是对象")
    if any(
        proof.get(key) != value
        for key, value in {
            "actor": actor_id,
            "session_id": actor.session_id,
            "model_family": actor.model_family,
        }.items()
    ) or proof.get("source") not in {"host_record", "user_confirmation"}:
        raise GateError("身份核实记录与执行者不符")
    evidence = referenced(root, Ref.model_validate(proof.get("evidence")))
    if actor.identity == "human_reviewed":
        return None
    if proof["source"] != "host_record":
        raise GateError("执行者须提供原生宿主身份记录")
    try:
        native = NativeIdentity.model_validate(json_read(evidence))
    except ValidationError as exc:
        raise GateError("原生身份记录格式无效") from exc
    if actor.model_family == "gemini" and not (
        any(ch.isprintable() and not ch.isspace() for ch in native.session_id)
        and any(ch.isprintable() and not ch.isspace() for ch in native.turn_id)
    ):
        raise GateError("Gemini 原生身份记录缺少有效会话或轮次")
    host = NATIVE_HOSTS[actor.model_family]
    model_pattern = rf"{actor.model_family}-[a-z0-9][a-z0-9_.-]*"
    if (
        native.host != host
        or native.session_id != actor.session_id
        or not re.fullmatch(model_pattern, native.model, re.IGNORECASE)
    ):
        raise GateError("原生身份记录与执行者不符")
    return native.turn_id


def session_key(value: str) -> str:
    return value.strip().casefold()


def receipt_check(root: Path, state: State, task: Task, review=False):
    record = task.review if review else task.test
    if not record.actor or record.actor not in state.actors or not record.receipt:
        raise GateError("缺少执行者或实际执行记录")
    native_turn = identity_check(root, state, record.actor)
    receipt = json_read(referenced(root, record.receipt))
    if not isinstance(receipt, dict):
        raise GateError("执行记录必须是对象")
    if (
        not task.implementation
        or receipt.get("candidate_sha256") != task.implementation.sha256
    ):
        raise GateError("报告对应的候选身份不符")
    actor = state.actors[record.actor]
    if (
        receipt.get("actor") != record.actor
        or receipt.get("session_id") != actor.session_id
    ):
        raise GateError("执行记录与模型会话不符")
    if native_turn is not None and receipt.get("turn_id") != native_turn:
        raise GateError("执行记录与原生轮次不符")
    evidence = receipt.get("evidence")
    if not isinstance(evidence, list) or not evidence:
        raise GateError("执行记录缺少原始证据")
    for item in evidence:
        referenced(root, Ref.model_validate(item))
    developers = [state.actors[key] for key in task.developers]
    actor_session = session_key(actor.session_id)
    if review:
        if actor.model_family not in REVIEWER_FAMILIES or receipt.get("verdict") != "passed":
            raise GateError("缺少 GPT 或 Gemini 最终技术复核通过记录")
        if record.actor in task.developers or any(
            session_key(dev.session_id) == actor_session for dev in developers
        ):
            raise GateError("开发者或同会话别名不能担任最终技术复核")
        if not task.test.actor or task.test.actor not in state.actors:
            raise GateError("技术复核未绑定本次测试记录")
        tester = state.actors[task.test.actor]
        if (
            record.actor == task.test.actor
            or session_key(tester.session_id) == actor_session
        ):
            raise GateError("独立验收会话不能兼任最终技术复核")
        if (
            not task.test.receipt
            or receipt.get("test_receipt_sha256") != task.test.receipt.sha256
        ):
            raise GateError("技术复核未绑定本次测试记录")
    else:
        if record.actor in task.developers or any(
            dev.model_family == actor.model_family
            or session_key(dev.session_id) == actor_session
            for dev in developers
        ):
            raise GateError("开发者或同模型子代理不能占独立验收栏")
        if actor.model_family != task.tester_family:
            raise GateError("验收角色与指定角色不符")
        if task.tester_family != "glm":
            if task.replacement_authorization is None:
                raise GateError("替代 GLM 需要用户明确指定的证据")
            authorization = json_read(referenced(root, task.replacement_authorization))
            if not isinstance(authorization, dict) or any(
                authorization.get(key) != value
                for key, value in {
                    "decision": "replace_glm",
                    "stage": task.stage,
                    "model_family": task.tester_family,
                }.items()
            ):
                raise GateError("替代验收授权未指向本阶段与实际角色")
            referenced(root, Ref.model_validate(authorization.get("evidence")))
        checks = receipt.get("checks")
        if not isinstance(checks, dict) or any(
            type(checks.get(key)) is not int or checks[key] != 0
            for key in task.required_checks
        ):
            raise GateError("必测链路缺失、未执行或失败")


def validate(root: Path, state: State):
    stages = [task.stage for task in state.tasks]
    if len(stages) != len(set(stages)):
        raise GateError("阶段重复")
    for milestone in state.milestones:
        referenced(root, milestone.evidence)
    for task in state.tasks:
        if re.fullmatch(r"S\d+", task.stage):
            required = {"full-suite", "standards-review", "spec-review"}
            if task.stage == "S5":
                required.update(
                    {
                        "docker-build-test",
                        "docker-image-smoke",
                        "k8s-package",
                        "k8s-deploy-test",
                        "image-digest-match",
                        "release-artifacts",
                    }
                )
            if not required.issubset(task.required_checks):
                raise GateError("大阶段全量、双轴或最终 Docker/K8s 交付矩阵不完整")
        if task.head != state.head:
            raise GateError("任务与状态 HEAD 不一致")
        if len(task.required_checks) != len(set(task.required_checks)):
            raise GateError("必测项目重复")
        if len(task.developers) != len(set(task.developers)):
            raise GateError("开发者重复")
        if any(key not in state.actors for key in task.developers):
            raise GateError("开发者身份未知")
        for key in task.developers:
            if state.actors[key].model_family == "gemini":
                identity_check(root, state, key)
        referenced(root, task.spec)
        if not local(root, task.handoff).is_file():
            raise GateError("交接入口不存在")
        if task.state != "in_progress" and task.implementation is None:
            raise GateError("待验收或通过状态须固定实现清单")
        if task.implementation:
            manifest_check(root, task.implementation)
        if task.test.status == "blocked" and (
            not task.test.reason or not task.test.receipt
        ):
            raise GateError("blocked 须有实际阻塞原因与证据")
        if task.test.status == "blocked":
            referenced(root, task.test.receipt)
        if task.test.status == "passed":
            receipt_check(root, state, task)
        if task.review.status == "passed":
            if task.test.status != "passed":
                raise GateError("最终技术复核不能先于独立实测通过")
            receipt_check(root, state, task, review=True)
        if (
            task.state in {"awaiting_review", "accepted"}
            and task.test.status != "passed"
        ):
            raise GateError("独立实测未通过，拒绝提升状态")
        if task.state == "accepted" and task.review.status != "passed":
            raise GateError("最终技术复核未通过，拒绝 accepted")


def load(root: Path, *, projection_repair: tuple[str, str] | None = None) -> State:
    raw = (root / STATE).read_bytes()
    state = State.model_validate(json.loads(raw.decode("utf-8-sig")))
    check_bridge_activity(root, state, sha256(raw), projection_repair=projection_repair)
    validate(root, state)
    return state


def line(value: str) -> str:
    return value.replace("\n", " ").replace("\r", " ").replace("|", "\\|")


def page_link(path: str, label: str) -> str:
    target = os.path.relpath(path, "docs/collaboration").replace("\\", "/")
    return f"[{label}]({target})"


def render(state: State) -> str:
    out = [
        "# 当前交接状态",
        "",
        "<!-- generated: scripts/collaboration/runtime.py render; edit state.json -->",
        "",
        f"状态版本：{state.state_revision}。当前事实由 [state.json](state.json) 维护；本页为生成投影。",
        "",
        f"分支 `{state.branch}`，HEAD `{state.head}`。含既有未提交及未跟踪实现，按阶段清单确认范围。",
        "",
    ]
    if state.rebaseline:
        out += [f"基线衔接记录 {page_link(state.rebaseline.path, '原件与授权')}。", ""]
    for task in state.tasks:
        heading = "当前产品任务" if task.stage.startswith("S") else "并行维护任务"
        out += [
            f"## {heading}",
            "",
            f"**{task.stage}：{line(task.title)}**",
            "",
            "| 字段 | 当前事实 |",
            "|---|---|",
            f"| 状态 / 候选 | `{task.state}` / `{task.candidate_id}` |",
            f"| 开发参与者 | {', '.join(task.developers)} |",
            f"| 独立验收 | {task.tester_family.upper()}：`{task.test.status}`；执行者 {task.test.actor or '尚未执行'} |",
            f"| 独立验收报告复核 | `{task.review.status}`；执行者 {task.review.actor or '尚未执行'} |",
            f"| 下一合法动作 | {line(task.next_action)} |",
            "",
            f"Spec：{page_link(task.spec.path, task.stage + ' Spec')}；固定交接：{page_link(task.handoff, '领取任务')}。",
            "",
        ]
        if task.implementation:
            out += [
                f"实现清单：`{task.implementation.path}`，SHA-256 `{task.implementation.sha256}`。",
                "",
            ]
        for note in task.notes:
            out += [f"- {line(note)}"]
        out.append("")
    if state.milestones:
        out += ["## 已验收节点与后续范围", ""]
    for milestone in state.milestones:
        out += [
            f"- {milestone.stage}：本次用户指定替代验收；依据 `{milestone.evidence.path}`，不改写成 GLM 实测。"
        ]
    out += [
        "",
        "## 接手与发布",
        "",
        "先运行 `scripts/collaboration.ps1 context`，核对[角色规则](roles-and-workflow.md)和[开发路线](../development/roadmap.md)。",
        "日常开发在 dev，main 用于发布。最终交付需要同一候选的 Docker 和 Kubernetes 实测证据。",
        "所有产物在 E 盘。验收结果和 Git 操作授权分别记录。",
        "",
    ]
    return "\n".join(out)


def context(state: State, limit: int) -> str:
    out = [
        f"KEI 接手上下文 revision={state.state_revision}；{state.branch}；HEAD={state.head}",
        "当前事实：docs/collaboration/state.json；规则：docs/collaboration/roles-and-workflow.md。",
    ]
    if state.rebaseline:
        out.append(f"基线衔接记录 {state.rebaseline.path}。")
    for task in state.tasks:
        out += [
            (
                f"{task.stage} {task.state}，候选 {task.candidate_id}；开发 {','.join(task.developers)}；"
                f"独立测试 {task.tester_family}:{task.test.status}；复核 {task.review.status}。"
            ),
            f"下一步：{task.next_action}",
            f"读取 {task.spec.path} 与 {task.handoff}。",
        ]
        if task.implementation:
            out.append(
                f"实现范围 {task.implementation.path}，SHA-256={task.implementation.sha256}。"
            )
    out += [
        "同模型子代理不替代 GLM；未执行记 not run，确认阻塞才记 blocked。",
        f"产物在 E 盘。当前分支 {state.branch}，main 发布。最终 Docker/K8s 双环境实测，Git 操作另按授权。",
    ]
    result = "\n".join(out)
    if len(result) > limit:
        raise GateError("上下文超过长度预算，须缩短状态字段，不能截掉门禁")
    return result


def atomic(path: Path, data: bytes):
    temporary = path.with_name(path.name + "." + uuid.uuid4().hex + ".tmp")
    try:
        with temporary.open("xb") as handle:
            handle.write(data)
            handle.flush()
            os.fsync(handle.fileno())
        os.replace(temporary, path)
    finally:
        temporary.unlink(missing_ok=True)


def state_bytes(state: State) -> bytes:
    exclude = {"rebaseline"} if state.rebaseline is None else None
    return json_bytes(state.model_dump(exclude=exclude))


def json_bytes(value) -> bytes:
    return (json.dumps(value, ensure_ascii=False, indent=2) + "\n").encode()


@contextmanager
def lock(root: Path):
    folder = root / ".tmp/collaboration"
    folder.mkdir(parents=True, exist_ok=True)
    path = folder / "state.lock"
    with path.open("x", encoding="utf-8") as handle:
        handle.write(str(os.getpid()))
    try:
        yield
    finally:
        path.unlink(missing_ok=True)


def update(root: Path, proposal: State, expected_revision: int):
    with lock(root):
        original = (root / STATE).read_bytes()
        old = State.model_validate(json.loads(original.decode("utf-8-sig")))
        if (
            old.state_revision != expected_revision
            or proposal.state_revision != expected_revision + 1
        ):
            raise GateError("state_revision 冲突；重新读取当前状态")
        before = {task.stage: task for task in old.tasks}
        if (
            proposal.head != old.head
            or proposal.branch != old.branch
            or proposal.milestones != old.milestones
            or proposal.rebaseline != old.rebaseline
        ):
            raise GateError("当前转换不能改写 Git 基线或历史验收决定")
        check_bridge_activity(root, old, sha256(original))
        for task in proposal.tasks:
            if task.stage in before and not set(before[task.stage].developers).issubset(
                task.developers
            ):
                raise GateError("开发历史只能追加，不能删除参与者")
            if (
                task.stage in before
                and task.required_checks != before[task.stage].required_checks
            ):
                raise GateError("不能在状态推进时删改必测矩阵")
            if task.stage in before and task.spec != before[task.stage].spec:
                raise GateError("Spec 变化须先固定新的任务基线")
            previous = before.get(task.stage)
            if (
                previous
                and previous.implementation
                and task.implementation != previous.implementation
                and (
                    task.state != "in_progress"
                    or task.candidate_id == previous.candidate_id
                    or task.test.status != "not run"
                    or task.review.status != "not run"
                )
            ):
                raise GateError(
                    "更换候选须回到开发态、使用新候选名并清空旧测试/复核状态"
                )
        if set(before) != {task.stage for task in proposal.tasks}:
            raise GateError("本步不提供删除或新增任务的状态转换")
        for key, actor in old.actors.items():
            if key not in proposal.actors or any(
                getattr(proposal.actors[key], attr) != getattr(actor, attr)
                for attr in ("model_family", "session_id")
            ):
                raise GateError("已有执行者的模型与会话身份不可重写")
            if actor.model_family == "gemini":
                updated_actor = proposal.actors[key]
                if actor.identity == "host_verified" and (
                    updated_actor.identity != "host_verified"
                    or updated_actor.identity_evidence is None
                ):
                    raise GateError("已有 Gemini 执行者的身份核验档位不可降级")
                if updated_actor.identity_evidence != actor.identity_evidence:
                    identity_check(root, proposal, key)
        validate(root, proposal)
        payload = state_bytes(proposal)
        page = render(proposal).encode()
        atomic(root / STATE, payload)
        try:
            atomic(root / PAGE, page)
        except OSError as exc:
            raise GateError(
                "JSON 已更新，Markdown 投影未写入；执行 render --write 恢复，勿重放旧 revision"
            ) from exc


def git_identity(root: Path, state: State | RebaselineAuthorization):
    for command, expected in (
        (["branch", "--show-current"], state.branch),
        (["rev-parse", "HEAD"], state.head),
    ):
        actual = subprocess.run(
            ["git", *command], cwd=root, check=True, capture_output=True, text=True
        ).stdout.strip()
        if actual != expected:
            raise GateError("实际 Git 身份与状态不一致")


def advance(root: Path, proposal: State, expected_revision: int):
    """Open the next step only after independent acceptance; retain the original state."""
    with lock(root):
        old = load(root)
        if (
            old.state_revision != expected_revision
            or proposal.state_revision != expected_revision + 1
        ):
            raise GateError("state_revision 冲突")
        if len(old.tasks) != 1 or old.tasks[0].state != "accepted":
            raise GateError("前一阶段尚未独立验收并复核")
        if (
            len(proposal.tasks) != 1
            or proposal.branch != old.branch
            or proposal.milestones != old.milestones
            or proposal.rebaseline is not None
        ):
            raise GateError("新阶段分支或历史无效")
        task = proposal.tasks[0]
        previous = old.tasks[0].stage
        parts = [int(v) for v in previous.removeprefix("S").split(".")]
        if len(parts) == 2:
            allowed = {f"S{parts[0]}.{parts[1] + 1}", f"S{parts[0]}"}
        else:
            allowed = {f"S{parts[0] + 1}.1", f"S{parts[0] + 1}"}
        if (
            task.stage not in allowed
            or task.state != "in_progress"
            or task.implementation
            or task.test != TestRun()
            or task.review != Review()
        ):
            raise GateError("新阶段必须按顺序从未验收的开发态开始")
        for key, actor in old.actors.items():
            if key not in proposal.actors or proposal.actors[key] != actor:
                raise GateError("已记录的执行者身份不可改写")
        git_identity(root, proposal)
        if subprocess.run(
            ["git", "merge-base", "--is-ancestor", old.head, proposal.head],
            cwd=root,
            check=False,
        ).returncode:
            raise GateError("新 Git 基线不是原候选的后继")
        validate(root, proposal)
        archive = (
            root / "docs/collaboration/history" / f"revision-{old.state_revision}.json"
        )
        archive.parent.mkdir(parents=True, exist_ok=True)
        original = (root / STATE).read_bytes()
        if archive.exists() and archive.read_bytes() != original:
            raise GateError("归档已存在且内容不同")
        atomic(archive, original)
        atomic(root / STATE, state_bytes(proposal))
        atomic(root / PAGE, render(proposal).encode())


def require(condition: bool, message: str):
    if not condition:
        raise GateError(message)


def sha256(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()


def checked_bytes(path: Path, expected: str) -> bytes:
    if not path.is_file():
        raise GateError(f"缺少衔接证据：{path.name}")
    data = path.read_bytes()
    require(sha256(data) == expected, f"衔接摘要不符：{path.name}")
    return data


def bridge_path(root: Path, name: str) -> Path:
    path = local(root, name)
    require(path == root / name, "衔接路径不能经过工作区内的链接或别名")
    return path


def bridge_git(root: Path, *args: str, data: bytes | None = None) -> bytes:
    result = subprocess.run(
        ["git", "--no-replace-objects", *args], cwd=root, input=data, capture_output=True,
    )
    require(result.returncode == 0, f"Git 衔接校验失败：{args[0]} {args[-1]}")
    return result.stdout


def check_bridge_checkout(root: Path, approval: RebaselineAuthorization):
    def git_path(*args: str) -> Path:
        return Path(bridge_git(root, *args).decode("utf-8").strip()).resolve()

    require(Path(approval.checkout).is_absolute() and Path(approval.checkout).resolve() == root,
            "衔接授权只适用于指定检出")
    actual_git = git_path("rev-parse", "--absolute-git-dir")
    actual_common = git_path("rev-parse", "--path-format=absolute", "--git-common-dir")
    require(git_path("rev-parse", "--show-toplevel") == root
            and Path(approval.git_dir).is_absolute() and Path(approval.git_dir).resolve() == actual_git
            and Path(approval.common_dir).is_absolute() and Path(approval.common_dir).resolve() == actual_common,
            "每检出 Git 目录或公共目录与衔接授权不一致")
    formal = root == FORMAL_CHECKOUT.resolve()
    require((approval.purpose == "project") == formal
            and (not formal or approval.scope == "linked-worktree"), "衔接授权的作用范围与检出不符")
    marker = root / ".git"
    if approval.scope == "isolated-copy":
        require(marker.is_dir() and actual_git == actual_common == marker, "衔接授权要求独立 Git 对象库")
    else:
        require(marker.is_file() and marker.resolve() == marker
                and actual_git.parent == actual_common / "worktrees" and actual_common.is_dir()
                and (actual_git / "gitdir").is_file()
                and (actual_git / (actual_git / "gitdir").read_text(encoding="utf-8").strip()).resolve() == marker,
                "衔接授权要求匹配的链接工作树")
    require(not (actual_common / "objects/info/alternates").exists()
            and not os.getenv("GIT_ALTERNATE_OBJECT_DIRECTORIES")
            and not os.getenv("GIT_OBJECT_DIRECTORY"), "衔接对象库与授权布局不一致")
    git_identity(root, approval)


def check_r98(root: Path, old: State):
    require(len(old.tasks) == 1, "目标历史须为 S3 已签署状态")
    task = old.tasks[0]
    require(task.stage == "S3" and task.state == "accepted" and task.head == old.head
            and task.implementation is not None and task.test.status == task.review.status == "passed"
            and task.replacement_authorization is not None, "目标历史须为 S3 已签署状态")
    for ref in (task.spec, task.implementation, task.replacement_authorization):
        checked_bytes(bridge_path(root, ref.path), ref.sha256)
    for receipt in (task.test, task.review):
        signed = json.loads(checked_bytes(bridge_path(root, receipt.receipt.path), receipt.receipt.sha256))
        require(signed["stage"] == "S3" and signed["candidate_id"] == task.candidate_id
                and signed["candidate_sha256"] == task.implementation.sha256
                and signed["actor"] == receipt.actor
                and signed["session_id"] == old.actors[receipt.actor].session_id
                and signed["turn_id"] == identity_check(root, old, receipt.actor),
                "S3 原签署身份或候选不符")
    require(signed["verdict"] == "passed" and signed["test_receipt_sha256"] == task.test.receipt.sha256,
            "S3 原复核未绑定原独验")


def check_wp16(source: State, files: dict[str, bytes]) -> list[dict]:
    task = source.tasks[0]
    accepted, freeze, readback, independent, review, manifest = (
        json.loads(files[name + ".json"]) for name in (
            "accepted", "freeze", "independent-readback", "independent-receipt",
            "technical-review", "manifest",
        )
    )
    require(all(str(row["work_package"]) == "16" for row in (accepted, freeze, readback, independent, review))
            and accepted["stage"] == readback["stage"] == review["stage"] == task.stage
            and accepted["accepted_candidate"] == freeze["candidate_id"] == readback["candidate_id"]
            == independent["candidate"] == review["candidate"] == task.candidate_id
            and (accepted["decision"], independent["verdict"], review["decision"])
            == ("accepted", "passed", "PASS"), "WP16 原签署范围或结论不符")
    require(all((row["branch"], row["head"]) == (source.branch, source.head)
                for row in (accepted["baseline"], freeze, independent["base"], review["baseline"]))
            and task.base == source.head, "WP16 原签署 Git 身份不符")
    require(sha256(files["manifest.json"]) == accepted["baseline"]["manifest_sha256"]
            == freeze["manifest_sha256"] == readback["verification"]["manifest_sha256"]
            == independent["manifest"]["sha256"] == review["baseline"]["manifest_sha256"]
            and len(manifest["files"]) == accepted["baseline"]["files"] == freeze["files_count"]
            == independent["manifest"]["files"] == review["baseline"]["manifest_entries"] == 258,
            "WP16 原签署清单不符")
    references = {
        "coordinator_independent_readback": "independent-readback.json",
        "dsh_receipt": "independent-receipt.json", "dsh_report": "independent-report.md",
        "freeze": "freeze.json", "c22_manifest": "manifest.json",
        "stage_spec": "stage-spec.md", "repair_handoff": "repair-handoff.md",
    }
    require(all(review["references"][key]["sha256"] == sha256(files[name])
                for key, name in references.items())
            and sha256(files["technical-report.md"]) == review["report_sha256"]
            == accepted["technical_reviewer"]["report_sha256"]
            and sha256(files["independent-report.md"]) == readback["verification"]["report_sha256"]
            == independent["artifacts"]["report"]["sha256"], "WP16 原回执或附件引用不符")
    tester, reviewer, developer = (
        accepted[key] for key in ("independent_tester", "technical_reviewer", "developer")
    )
    observed = readback["independent_tester"]
    require(all(tester[key] == observed[key] for key in ("native_session", "host_provider", "model", "effort"))
            and observed["native_session"] == independent["auditor"]["native_session"]
            == review["independent"]["native"]["session"]
            and observed["turn"] == independent["auditor"]["native_turn"]
            and independent["auditor"]["native_selection"]
            == " / ".join(observed[key] for key in ("host_provider", "model", "effort"))
            and tester["c22_message_id"] == observed["message_id"] == review["independent"]["message"]["id"]
            and all(reviewer[key] == review["reviewer"][key]
                    for key in ("native_session", "native_turn_id", "native_turn_number", "model", "effort"))
            and reviewer["dispatch_id"] == review["orca"]["dispatchId"]
            and reviewer["task_id"] == review["orca"]["taskId"]
            and developer["actor"] in task.developers
            and developer["native_session"] == source.actors[developer["actor"]].session_id
            == review["reviewer"]["independent_of_developer_session"]
            and len({developer["native_session"], tester["native_session"], reviewer["native_session"]}) == 3,
            "WP16 原开发、独验或复核身份不符")
    require(accepted["contract_summary"]["accepted_backend_packages"]
            == ["01", *(f"{n:02}" for n in range(3, 17))]
            and accepted["next_gate"].startswith("WP 02 human review pause"),
            "WP16 已放行范围或 WP02 人审门禁不符")
    return manifest["files"]


def git_blobs(root: Path, commit: str, paths: list[str]) -> dict[str, bytes]:
    data = bridge_git(root, "cat-file", "--batch", data="".join(f"{commit}:{p}\n" for p in paths).encode())
    position = 0
    blobs = {}
    for path in paths:
        newline = data.index(b"\n", position)
        parts = data[position:newline].split()
        require(len(parts) == 3 and parts[1] == b"blob", f"Git 源文件不存在：{path}")
        end = newline + 1 + int(parts[2])
        require(data[end:end + 1] == b"\n", f"Git 源文件读取不完整：{path}")
        blobs[path] = data[newline + 1:end]
        position = end + 1
    require(position == len(data), "Git 源文件输出长度不符")
    return blobs


def check_bridge_sources(root: Path, approval: RebaselineAuthorization,
                         evidence: RebaselineEvidence, source: State, original: bytes, members: list[dict]):
    backend = evidence.backend_head
    front = approval.head
    require(bridge_git(root, "rev-parse", "refs/remotes/origin/dev").decode().strip() == backend,
            "独立后端来源 origin/dev 不符")
    require(bridge_git(root, "merge-base", front, backend).decode().strip() == source.head,
            "前后端来源未从原 Git HEAD 共同继承")
    archive_path = f"{HISTORY}/revision-{source.state_revision}.json"
    r311 = bridge_git(root, "hash-object", "--stdin", data=original).decode().strip()
    require(not bridge_git(root, "log", "--root", "--full-history", "--format=%H", f"--find-object={r311}",
                           front, backend, "--", STATE, archive_path),
            "导入原件已存在于钉住的 Git 历史，来源声明不符")

    mapping = {}
    names = set()
    for row in members:
        name = row["path"]
        require(Path(name).as_posix() == name and "\n" not in name and "\r" not in name
                and name.casefold() not in names, "WP16 清单存在非法或重复路径")
        local(root, name)
        names.add(name.casefold())
        if name.startswith("backend/") or name in CONTRACT:
            mapping[name] = (row["sha256"], row["bytes"])
    published = set(bridge_git(root, "ls-tree", "-r", "--name-only", "-z", backend,
                               "--", "backend/", *CONTRACT).decode().split("\x00")) - {""}
    require(len(mapping) == 126 and mapping.keys() == published, "独立后端 126 项来源集合不符")
    back = git_blobs(root, backend, sorted(mapping))
    for path, data in back.items():
        require((sha256(data), len(data)) == mapping[path], f"独立后端文件不符：{path}")

    front_paths = [*CONTRACT[:2], WORKSPACE]
    require(set(evidence.frontend_sha256) == set(front_paths), "前端来源路径不符")
    frontend = git_blobs(root, front, front_paths)
    for path, data in frontend.items():
        require(sha256(data) == evidence.frontend_sha256[path]
                and bridge_path(root, path).read_bytes() == data, f"前端来源文件不符：{path}")
    require(bridge_git(root, "log", "-1", "--diff-filter=A", "--format=%H", front, "--",
                       WORKSPACE).decode().strip() == evidence.workspace_origin,
            "Workspace 原型来源提交不符")

    def operations(data: bytes, counts: tuple[int, int]) -> dict:
        paths = json.loads(data)["paths"]
        ops = {(method.upper(), path): value for path, items in paths.items()
               for method, value in items.items()
               if method in {"get", "put", "post", "delete", "patch", "head", "options", "trace"}}
        require((len(paths), len(ops)) == counts, "前后端契约规模不符")
        return ops

    front_ops = operations(frontend[CONTRACT[0]], (25, 29))
    back_ops = operations(back[CONTRACT[0]], (86, 105))
    require(front_ops.keys() <= back_ops.keys(), "已推后端缺少前端既有操作")
    changed = sorted([method, path, value["operationId"]] for (method, path), value in front_ops.items()
                     if value != back_ops[method, path])
    require(len(changed) == 5 and changed == sorted(evidence.changed_operations), "五项共享契约变动不符")


def rebaseline_record(root: Path, binding: Ref) -> dict:
    path = bridge_path(root, binding.path)
    record = json.loads(checked_bytes(path, binding.sha256))
    if not isinstance(record, dict) or not isinstance(record.get("files"), dict):
        raise GateError("衔接归档记录格式不符")
    execution = record.get("execution_id")
    require(isinstance(execution, str) and re.fullmatch(r"[0-9a-f]{64}", execution)
            and binding.path == f"{HISTORY}/rebaseline-{execution}/record.json"
            and record["files"].get("authorization.json") == execution
            and set(record["files"]) == ARCHIVE_FILES
            and isinstance(record.get("initial_revision"), int)
            and isinstance(record.get("target"), dict) and {"branch", "head"} <= record["target"].keys(),
            "衔接归档记录格式不符")
    for name, expected in record["files"].items():
        checked_bytes(bridge_path(root, f"{path.parent.relative_to(root).as_posix()}/{name}"), expected)
    return record


def continued_state(approval: RebaselineAuthorization, source: State, binding: Ref) -> State:
    source.state_revision += 1
    source.branch, source.head, source.rebaseline = approval.branch, approval.head, binding
    task = source.tasks[0]
    task.base = task.head = approval.head
    task.candidate_id, task.handoff = approval.candidate, approval.handoff.path
    task.next_action = "WP02 等待用户确认前端选型与原型。"
    if approval.purpose == "validation":
        task.next_action += "此隔离状态用于协作工具复核。"
    return source


def prepare_rebaseline(root: Path, approval: RebaselineAuthorization, authorization: bytes,
                       archive: Path, execution: str) -> tuple[dict[str, bytes], Ref, bytes, bytes]:
    evidence_path = bridge_path(root, approval.evidence.path)
    raw_evidence = checked_bytes(evidence_path, approval.evidence.sha256)
    evidence = RebaselineEvidence.model_validate_json(raw_evidence)
    require(set(evidence.files) == BRIDGE_FILES, "衔接证据包文件集合不符")
    files = {name: checked_bytes(bridge_path(root, f"{evidence_path.parent.relative_to(root).as_posix()}/{name}"), expected)
             for name, expected in evidence.files.items()}
    dispatch = files["dispatch.txt"].decode("utf-8-sig")
    identity = json.loads(files["native-identity.json"])
    require(all(value in dispatch for value in (approval.coordinator, approval.task, approval.dispatch))
            and (identity["thread_id"], identity["dispatch"], identity["task"])
            == (approval.operator, approval.dispatch, approval.task), "缺少与执行对象绑定的衔接授权证据")
    old = State.model_validate_json(files["r98.json"])
    source = State.model_validate_json(files["r311.json"])
    require(old.state_revision == approval.revision and sha256(files["r98.json"]) == approval.state_sha256
            and old.state_revision < source.state_revision, "目标 revision 或摘要已过期")
    target = git_blobs(root, approval.head, [STATE, PAGE])
    require(target[STATE] == files["r98.json"] and sha256(target[PAGE]) == approval.page_sha256,
            "目标账本或投影与已批准 Git 对象不符")
    require(source.branch == "dev" and old.branch == "dev" and len(source.tasks) == 1
            and source.rebaseline is None and old.rebaseline is None,
            "原记录不是允许衔接的历史来源")
    archived98 = git_blobs(root, source.head, [STATE])[STATE]
    require(archived98 == files["r98.json"], "原 Git 祖先中的 r98 不符")
    bridge_git(root, "merge-base", "--is-ancestor", old.head, source.head)
    task = source.tasks[0]
    require(task.stage == "S4.5" and task.state == "in_progress" and task.head == source.head
            and task.implementation is None and task.test == TestRun() and task.review == Review()
            and approval.candidate not in {old.tasks[0].candidate_id, task.candidate_id},
            "S4.5 须用新候选接续未验收的开发态")
    require(files["r311.md"] == render(source).encode(), "r311 原投影与原件不符")
    require(task.spec.path == S45_SPEC and sha256(files["stage-spec.md"]) == task.spec.sha256
            and git_blobs(root, evidence.backend_head, [S45_SPEC])[S45_SPEC] == files["stage-spec.md"]
            and bridge_path(root, S45_SPEC).read_bytes() == files["stage-spec.md"],
            "S4.5 Spec 与原签署或已推后端来源不符")
    require(approval.handoff.path.startswith("docs/development/stages/s4-5/")
            and approval.handoff.path not in {S45_SPEC, task.handoff}, "须提供新的 S4.5 交接入口")
    require(all(source.actors.get(key) == actor for key, actor in old.actors.items())
            and all(item in source.milestones for item in old.milestones), "原历史执行者或里程碑被改写")
    check_r98(root, old)
    members = check_wp16(source, files)
    check_bridge_sources(root, approval, evidence, source, files["r311.json"], members)
    files.update({
        "authorization.json": authorization, "evidence.json": raw_evidence, "before-page.md": target[PAGE],
        "new-handoff.md": checked_bytes(bridge_path(root, approval.handoff.path), approval.handoff.sha256),
    })
    record = {
        "execution_id": execution, "scope": approval.scope, "purpose": approval.purpose,
        "target": {"branch": approval.branch, "head": approval.head, "revision": old.state_revision},
        "target_recorded": {"branch": old.branch, "head": old.head},
        "source": {"branch": source.branch, "head": source.head, "revision": source.state_revision,
                   "origin": "uncommitted"},
        "common_ancestor": source.head, "backend": {"ref": "origin/dev", "head": evidence.backend_head},
        "frontend": {"head": approval.head, "workspace_origin": evidence.workspace_origin,
                     "changed_operations": sorted(evidence.changed_operations)},
        "work_package": "16", "mapped_backend_files": 126,
        "coordinator": approval.coordinator, "operator": approval.operator, "dispatch": approval.dispatch,
        "initial_revision": source.state_revision + 1, "candidate": approval.candidate,
        "files": {name: sha256(data) for name, data in sorted(files.items())},
    }
    files["record.json"] = json_bytes(record)
    binding = Ref(path=(archive / "record.json").relative_to(root).as_posix(), sha256=sha256(files["record.json"]))
    state = continued_state(approval, source, binding)
    return files, binding, state_bytes(state), render(state).encode()


def receipt_path(root: Path, archive: Path, name: str) -> Path:
    return bridge_path(root, f"{archive.relative_to(root).as_posix()}/{name}")


def archived_application(root: Path, archive: Path, binding: Ref | None = None):
    path = receipt_path(root, archive, "record.json")
    name = path.relative_to(root).as_posix()
    if binding is None:
        binding = Ref(path=name, sha256=digest(path))
    require(binding.path == name, "活动状态与衔接归档路径不符")
    record = rebaseline_record(root, binding)
    execution = record["execution_id"]
    approval = RebaselineAuthorization.model_validate_json(
        checked_bytes(receipt_path(root, archive, "authorization.json"), execution),
    )
    evidence = RebaselineEvidence.model_validate_json(
        checked_bytes(receipt_path(root, archive, "evidence.json"), approval.evidence.sha256),
    )
    require(record["target"] == {"branch": approval.branch, "head": approval.head, "revision": approval.revision}
            and (record["scope"], record.get("purpose"), record["candidate"])
            == (approval.scope, approval.purpose, approval.candidate)
            and set(evidence.files) == BRIDGE_FILES
            and all(record["files"][name] == expected for name, expected in evidence.files.items())
            and record["files"]["r98.json"] == approval.state_sha256
            and record["files"]["before-page.md"] == approval.page_sha256
            and record["files"]["new-handoff.md"] == approval.handoff.sha256,
            "归档衔接记录与原授权不一致")
    source = State.model_validate_json(checked_bytes(
        receipt_path(root, archive, "r311.json"), evidence.files["r311.json"],
    ))
    expected = continued_state(approval, source, binding)
    require(expected.state_revision == record["initial_revision"], "归档衔接 revision 不符")
    state, page = state_bytes(expected), render(expected).encode()
    return approval, application_result(archive, binding, approval, state, page), state, page


def application_result(archive: Path, binding: Ref, approval: RebaselineAuthorization, state: bytes, page: bytes):
    return {
        "execution_id": archive.name.removeprefix("rebaseline-"), "phase": "applied",
        "record": binding.model_dump(), "before": {"state": approval.state_sha256, "page": approval.page_sha256},
        "after": {"state": sha256(state), "page": sha256(page)},
    }


def rollback_records(applied: dict) -> tuple[dict, dict]:
    identity = {"execution_id": applied["execution_id"], "applied_sha256": sha256(json_bytes(applied))}
    return identity, {
        **identity, "phase": "rolled-back", "before": applied["after"], "after": applied["before"],
        "record": applied["record"],
    }


def verify_receipt(path: Path, expected: dict):
    checked_bytes(path, sha256(json_bytes(expected)))


def write_receipt(path: Path, data: bytes):
    if path.exists():
        require(path.read_bytes() == data, f"已有执行回执内容不同：{path.name}")
    else:
        atomic(path, data)


def reject_pending_bridge(root: Path, *, except_archive: Path | None = None, state_digest: str | None = None):
    for candidate in bridge_path(root, HISTORY).glob("rebaseline-*"):
        if not re.fullmatch(r"rebaseline-[0-9a-f]{64}", candidate.name) or candidate == except_archive:
            continue
        archive = bridge_path(root, candidate.relative_to(root).as_posix())
        applied = receipt_path(root, archive, "applied.json")
        intent = receipt_path(root, archive, "rollback-start.json")
        finished = receipt_path(root, archive, "rolled-back.json")
        require(applied.is_file(), "基线衔接应用未结算，使用原执行 ID 恢复应用")
        _, result, _, _ = archived_application(root, archive)
        verify_receipt(applied, result)
        if intent.exists() or finished.exists():
            require(intent.is_file() and finished.is_file(), "基线衔接回退未结算，使用原执行 ID 恢复回退")
            start, rolled_back = rollback_records(result)
            verify_receipt(intent, start)
            verify_receipt(finished, rolled_back)
        else:
            require(state_digest != result["before"]["state"], "活动状态已恢复原件但缺少回退回执")


def check_bridge_activity(root: Path, state: State, state_digest: str,
                          *, projection_repair: tuple[str, str] | None = None):
    binding = state.rebaseline
    archive = bridge_path(root, binding.path).parent if binding else None
    reject_pending_bridge(root, except_archive=archive, state_digest=state_digest)
    if state.rebaseline is None:
        require(projection_repair is None, "当前活动状态没有衔接执行 ID")
        return
    approval, result, initial, _ = archived_application(root, archive, binding)
    check_bridge_checkout(root, approval)
    require(not receipt_path(root, archive, "rollback-start.json").exists()
            and not receipt_path(root, archive, "rolled-back.json").exists(), "活动衔接已进入回退")
    verify_receipt(receipt_path(root, archive, "applied.json"), result)
    initial_revision = State.model_validate_json(initial).state_revision
    require((state.branch, state.head) == (approval.branch, approval.head)
            and [task.stage for task in state.tasks] == ["S4.5"]
            and (state.state_revision > initial_revision or state_digest == result["after"]["state"]),
            "活动状态与衔接记录不一致")
    if projection_repair:
        require(projection_repair == (result["execution_id"], state_digest),
                "修复投影须匹配活动执行 ID 和状态 SHA-256")
    else:
        projection = bridge_path(root, PAGE)
        require(projection.is_file() and digest(projection) == sha256(render(state).encode()),
                "current-state 投影漂移；按活动执行 ID 和状态 SHA-256 修复")
    checked_bytes(bridge_path(root, STATE), state_digest)


def finish_application(root: Path, archive: Path, result: dict, page: bytes):
    checked_bytes(bridge_path(root, STATE), result["after"]["state"])
    projection = bridge_path(root, PAGE)
    if not projection.is_file() or digest(projection) != result["after"]["page"]:
        try:
            atomic(projection, page)
        except OSError as exc:
            raise GateError("衔接 JSON 已写入；使用同一授权和执行 ID 重试 --apply 恢复投影") from exc
    checked_bytes(projection, result["after"]["page"])
    write_receipt(receipt_path(root, archive, "applied.json"), json_bytes(result))
    return result


def apply_rebaseline(root: Path, archive: Path, files: dict[str, bytes], binding: Ref,
                     result: dict, state: bytes, page: bytes):
    active = bridge_path(root, STATE)
    before = result["before"]
    checked_bytes(active, before["state"])
    checked_bytes(bridge_path(root, PAGE), before["page"])
    validate(root, State.model_validate_json(state))
    created = not archive.exists()
    if created:
        archive.parent.mkdir(parents=True, exist_ok=True)
        with tempfile.TemporaryDirectory(dir=bridge_path(root, ".tmp/collaboration")) as staging:
            packet = Path(staging) / "archive"
            packet.mkdir()
            for name, data in files.items():
                atomic(packet / name, data)
            os.replace(packet, archive)
    else:
        rebaseline_record(root, binding)
    try:
        atomic(active, state)
    except OSError:
        if created and digest(active) == before["state"]:
            for name in files:
                (archive / name).unlink()
            archive.rmdir()
        raise
    return finish_application(root, archive, result, page)


def rollback_rebaseline(root: Path, archive: Path, applied: dict, *, preview=False):
    verify_receipt(receipt_path(root, archive, "applied.json"), applied)
    before, after = applied["before"], applied["after"]
    intent = receipt_path(root, archive, "rollback-start.json")
    finished = receipt_path(root, archive, "rolled-back.json")
    start, restored = rollback_records(applied)
    active, projection = bridge_path(root, STATE), bridge_path(root, PAGE)
    current = digest(active)
    if finished.exists():
        verify_receipt(finished, restored)
        verify_receipt(intent, start)
        if not preview:
            checked_bytes(active, before["state"])
            checked_bytes(projection, before["page"])
        return restored
    if intent.exists():
        verify_receipt(intent, start)
        require(current in {after["state"], before["state"]}, "活动状态已变化，回退须重新决策")
    else:
        require(current == after["state"], "活动状态已变化，回退须重新决策")
        checked_bytes(projection, after["page"])
    if preview:
        return {**restored, "phase": "rollback-pending"}
    old_state = checked_bytes(receipt_path(root, archive, "r98.json"), before["state"])
    old_page = checked_bytes(receipt_path(root, archive, "before-page.md"), before["page"])
    write_receipt(intent, json_bytes(start))
    if current == after["state"]:
        atomic(active, old_state)
    if not projection.is_file() or digest(projection) != before["page"]:
        atomic(projection, old_page)
    checked_bytes(active, before["state"])
    checked_bytes(projection, before["page"])
    write_receipt(finished, json_bytes(restored))
    return restored


def read_applied_bridge(root: Path, result: dict):
    active = load(root)
    require(active.rebaseline == Ref.model_validate(result["record"]), "活动状态与本次应用回执不一致")
    return result


def rebaseline(root: Path, args):
    execution = args.authorization_sha256
    require(re.fullmatch(r"[0-9a-f]{64}", execution) is not None, "须提供独立核对的授权 SHA-256")
    authorization_path = bridge_path(root, args.authorization)
    authorization = checked_bytes(authorization_path, execution)
    approval = RebaselineAuthorization.model_validate_json(authorization)
    archive = bridge_path(root, f"{HISTORY}/rebaseline-{execution}")
    applied = receipt_path(root, archive, "applied.json")
    rolling_back = receipt_path(root, archive, "rollback-start.json")
    rolled_back = receipt_path(root, archive, "rolled-back.json")
    if args.apply or args.rollback:
        require(args.execution_id == execution, "apply 或 rollback 须指定预检返回的执行 ID")
        check_bridge_checkout(root, approval)

    def execute():
        checked_bytes(authorization_path, execution)
        check_bridge_checkout(root, approval)
        reject_pending_bridge(root, except_archive=archive)
        current = digest(bridge_path(root, STATE))
        if archive.is_dir():
            _, result, _, page = archived_application(root, archive)
            if rolling_back.exists() or rolled_back.exists():
                require(not args.apply, "同一次衔接已进入回退")
                return rollback_rebaseline(root, archive, result, preview=not args.rollback)
            if applied.exists():
                verify_receipt(applied, result)
                if args.rollback:
                    return rollback_rebaseline(root, archive, result)
                return read_applied_bridge(root, result)
            if current == result["after"]["state"]:
                require(not args.rollback, "应用回执未结算，使用原执行 ID 恢复应用")
                if args.apply:
                    return finish_application(root, archive, result, page)
                return {**result, "phase": "application-pending"}
        require(not args.rollback, "缺少本次应用回执")
        require(current == approval.state_sha256, "目标活动状态 revision 或摘要已过期")
        checked_bytes(bridge_path(root, PAGE), approval.page_sha256)
        files, binding, state, page = prepare_rebaseline(root, approval, authorization, archive, execution)
        result = application_result(archive, binding, approval, state, page)
        if args.apply:
            check_bridge_checkout(root, approval)
            return apply_rebaseline(root, archive, files, binding, result, state, page)
        if archive.exists():
            rebaseline_record(root, binding)
        return {**result, "phase": "preflight", "scope": approval.scope, "purpose": approval.purpose}

    if not args.rollback and applied.is_file() and not rolling_back.exists() and not rolled_back.exists():
        check_bridge_checkout(root, approval)
        _, result, _, _ = archived_application(root, archive)
        verify_receipt(applied, result)
        return read_applied_bridge(root, result)
    if args.apply or args.rollback:
        with lock(root):
            return execute()
    return execute()


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument(
        "--root", type=Path, default=Path(__file__).resolve().parents[2]
    )
    sub = parser.add_subparsers(dest="command", required=True)
    sub.add_parser("schema")
    sub.add_parser("check")
    rendering = sub.add_parser("render")
    rendering.add_argument("--write", action="store_true")
    rendering.add_argument("--execution-id")
    rendering.add_argument("--expected-state-sha256")
    ctx = sub.add_parser("context")
    ctx.add_argument("--limit", type=int, default=4500)
    sub.add_parser("hook")
    updating = sub.add_parser("update")
    updating.add_argument("--proposal", type=Path, required=True)
    updating.add_argument("--expected-revision", type=int, required=True)
    advancing = sub.add_parser("advance")
    advancing.add_argument("--proposal", type=Path, required=True)
    advancing.add_argument("--expected-revision", type=int, required=True)
    bridge = sub.add_parser("rebaseline")
    bridge.add_argument("--authorization", required=True)
    bridge.add_argument("--authorization-sha256", required=True)
    bridge.add_argument("--execution-id")
    mutation = bridge.add_mutually_exclusive_group()
    mutation.add_argument("--apply", action="store_true")
    mutation.add_argument("--rollback", action="store_true")
    args = parser.parse_args()
    root = args.root.resolve(strict=True)
    try:
        if args.command == "schema":
            print(json.dumps(State.model_json_schema(), ensure_ascii=False, indent=2))
            return
        if args.command == "rebaseline":
            try:
                result = rebaseline(root, args)
            except (KeyError, TypeError, AttributeError) as exc:
                raise GateError("衔接证据结构不完整") from exc
            print(json.dumps(result, ensure_ascii=False, indent=2))
            return
        if args.command == "advance":
            advance(
                root,
                State.model_validate(json_read(args.proposal)),
                args.expected_revision,
            )
            print("已归档既有验收并进入下一开发阶段")
            return
        if args.command == "update":
            proposal = State.model_validate(json_read(args.proposal))
            git_identity(root, proposal)
            update(root, proposal, args.expected_revision)
            print(f"updated revision={proposal.state_revision}; Git 操作未获授权")
            return
        if args.command == "render":
            repair = None
            if args.execution_id or args.expected_state_sha256:
                require(args.write and bool(args.execution_id) and bool(args.expected_state_sha256),
                        "投影恢复须同时指定 --write、--execution-id 和 --expected-state-sha256")
                repair = (args.execution_id, args.expected_state_sha256)
            if args.write:
                with lock(root):
                    state = load(root, projection_repair=repair)
                    git_identity(root, state)
                    atomic(root / PAGE, render(state).encode())
                return
        state = load(root)
        git_identity(root, state)
        if args.command == "check":
            if json_read(root / SCHEMA) != State.model_json_schema():
                raise GateError("schema 与执行模型不一致")
            if (root / PAGE).read_text(encoding="utf-8") != render(state):
                raise GateError("current-state 投影漂移；执行 render --write 恢复")
            print(
                f"passed revision={state.state_revision}; 候选及投影一致；不授予 Git 权限"
            )
        elif args.command == "render":
            print(render(state), end="")
        elif args.command == "context":
            print(context(state, args.limit))
        else:
            event = json.load(sys.stdin)
            if event.get("hook_event_name") != "SessionStart":
                raise GateError("此入口仅接收 SessionStart")
            print(
                json.dumps(
                    {
                        "hookSpecificOutput": {
                            "hookEventName": "SessionStart",
                            "additionalContext": context(state, 4500),
                        }
                    },
                    ensure_ascii=False,
                )
            )
    except (
        GateError,
        ValidationError,
        OSError,
        ValueError,
        subprocess.CalledProcessError,
    ) as exc:
        # Avoid echoing evidence bodies, credentials or Pydantic input values.
        message = (
            "状态格式非法；请核对 schema"
            if isinstance(exc, ValidationError)
            else str(exc)
        )
        print(f"collaboration: {message}", file=sys.stderr)
        raise SystemExit(1)


if __name__ == "__main__":
    main()
