# 开发接手

在项目根目录运行 `./scripts/collaboration.ps1 context`，然后运行 `check` 验证状态与候选。优先查看当前 Spec 和交接。角色职责见[角色规范](roles-and-workflow.md)，阶段顺序见[路线](../development/roadmap.md)。

首次派单、续单或遇到容量信号时核对[派单与容量交接](roles-and-workflow.md#worker-派单与容量交接)。前端工作先读[界面规范](../design/README.md)。按[文档导航](../README.md)查找当前任务的产品、验收和发布依据。

本工作区校验器支持 schema、render 和修订号受控的 update。提交新状态前使用 `./scripts/collaboration.ps1 update --proposal <文件> --expected-revision <当前值>`。它校验候选、Spec、开发者历史、模型族、独立验收与最终复核的回执。若 JSON 已保存而投影写入中断，使用 `render --write` 重建投影。会话启动钩子从同一状态读取接手上下文；宿主是否批准及触发以实际会话记录为准，手工 context 始终可用。

独立测试回执包含 actor、session_id、candidate_sha256、指向原始材料的 evidence 和每个必测项的 checks。主控从原生宿主日志核对执行身份。从 B07.07 起按 [D4](roles-and-workflow.md#d4-适用范围)登记，小步核准写入当前任务进展，整阶段验收回执单列。开发与技术复核可用 `gpt`（Codex）或 `gemini`（Antigravity），分别核原生会话、实际模型与轮次。优先交叉复核，参与本项开发的会话不得自审，独验者不得兼任技术复核。用 `host_verified` 登记时，身份凭据的 `source` 为 `host_record`，所引用的核对记录包含 `host`、`session_id`、`model`、`turn_id`、`log_sha256`。实测或复核回执的 `turn_id` 须与原生轮次一致。详细格式见 `scripts/collaboration/test_runtime.py`。测试 fixture 不能用于实际验收。产品运行角色和开发流程中的 GPT、Gemini、GLM、DeepSeek 分别管理。

原阶段已 accepted 后，在 `.tmp/` 准备下一阶段的状态提案，使用 `collaboration.ps1 advance --proposal <文件> --expected-revision <修订号>`。工具核对原独立验收证据、Git 基线继承和阶段顺序，把原状态归档至 history/。小阶段之后可进入本阶段的下一小步或本阶段收口，全量收口通过后才能进入下一大阶段。大阶段必测 ID 为 full-suite、standards-review、spec-review；最终 S5 还必须包含 docker-build-test、docker-image-smoke、k8s-package、k8s-deploy-test、image-digest-match、release-artifacts。

## S4.5 基线衔接

本入口支持获准的独立副本与链接工作树。用派单明确指定的检出、执行对象与协调者核对过的授权摘要执行默认预检。

```powershell
./scripts/collaboration.ps1 rebaseline --authorization <工作区内相对路径> --authorization-sha256 <已核对的摘要>
```

授权记录的 `scope` 指定 `isolated-copy` 或 `linked-worktree`，`purpose` 指定 `validation` 或 `project`。固定规范化的 `checkout`、当前检出的 `git_dir`、`common_dir`、分支与提交、旧状态 revision 和状态／投影摘要、新候选、交接、派单及执行人。正式 `project` 目标为 `E:/通用Agent工作区/projects/评测集中台-dev-new` 的链接工作树，须用该路径和两处 Git 目录取得新授权。

授权引用检出内证据索引及其摘要。索引固定未提交的 r311 原件和投影、r98 原件、WP16 签署、S4.5 Spec、独立后端提交及前端契约。协调者确认的摘要是信任入口。预检输出执行 ID、归档路径与前后 SHA-256。

在同一命令追加 `--apply --execution-id <执行 ID>` 应用。首次应用持现有状态锁复验检出、证据与来源，按原字节归档，写入 S4.5 开发态、投影和回执。WP02 等待用户确认。回执完整后分别运行 `context`、`check`。同 ID 重试核对当前检出、授权、活动状态和投影后读回原应用回执。随后叠加 A04/A05 仍可读回此前的应用回执。

应用或回退未结算期间，普通入口拒绝提供活动上下文或推进状态。应用写入 JSON 后中断时，核对活动 JSON 摘要和归档，使用同一授权及执行 ID 重试 `--apply` 补齐投影和回执。后续常规更新的投影失败，且原应用回执完整时，可用 `render --write --execution-id <执行 ID> --expected-state-sha256 <活动 JSON 摘要>` 恢复。进程异常退出留下状态锁时，先核对原锁持有进程已结束。

回退将原命令的 `--apply` 改为 `--rollback`。工具持锁核对应用回执与活动摘要，按原字节恢复旧状态和投影，保留应用及回退回执。回退中断时重试原请求。完成后默认预检显示 `rolled-back`。若活动状态已由常规更新推进，协调者需重新决定回退点。若后续提交改变 HEAD，先核对新基线和已归档的衔接引用，再确定获准的接续步骤。
