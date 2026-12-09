# 工作包 16 · 候选 22 定向修订（关闭 P1-1 盲评投票写入守卫与 P1-2 关账可见待办口径）

本单针对工作包 16（项目切换与兼容演练）候选 `s4-5-candidate-21` 技术复核裁定的 **2 项 P1 问题**做最小范围定向修订，形成候选 `s4-5-candidate-22`。本机 Run `run_1b66df764517`（Gemini 主控 `orca_session_id:97b93482-d3c7-4bb7-bfb6-e82a2278d78b`，第 4 代），`dev @ 74e36499efe26992eeb34789231b740d0a2218c2`，你是本轮唯一产品写入者（在保留原生 `gpt-6.2-sol / max` 开发会话 `01a2566b-05b3-7502-bfe0-0e9129918424` 第 2 轮中继续执行）。领取先运行 `./scripts/collaboration.ps1 context` 和 `check`，严禁修改 `docs/collaboration/state.json`、`current-state.md`、冻结副本或既有独验/复核原件，严禁执行 Git 提交/推送，保护 `127.0.0.1:8187` 预览。全部自检产物写入 `E:/Codex存储/KEI-Fabric-audits/scenario-library/backend-wave-13/repair-16-candidate-22/`。[阶段规格](spec.md) · [原工作包工单](handoff-backend-16.md) · [退修裁定](<E:/Codex存储/KEI-Fabric-audits/scenario-library/backend-wave-13/16-candidate-21-need-fix.json>) · [候选 21 技术复核报告](<E:/Codex存储/KEI-Fabric-audits/scenario-library/backend-wave-13/technical-review-16-candidate-21/report.md>)

## 两项精确修订目标（保持 0027 迁移与 OpenAPI / TS 契约不变）

1. **关闭 P1-1 · 为盲评投票写入补齐场景单一权威守卫**（`backend/src/kei_hub/api/calibration.py`、`backend/src/kei_hub/modules/calibration.py`、`backend/src/kei_hub/api/projects.py`）：
   - **现状问题**：`write_vote` 使用未绑定写入项目的校准事务，而项目事务仅在指定写入项目时执行 `cutover_guard`；因此在 `enforce_single_writer=true` 且 `authoritative_writer="legacy"` 时，已指派盲评员提交投票未被 `409 CUTOVER_WRITER_LOCKED` 拦截，仍会写入可参与校准结论的票据。
   - **修复要求**：保持既有盲评指派身份校验与未指派拒绝语义不变；在同一 `REPEATABLE READ` 事务内串行核验项目的场景权威写入权限（注意与切换事务共享项目策略行序列化语义）：当 `enforce_single_writer=true` 且 `authoritative_writer="legacy"` 时，对已指派盲评员的投票写入返回结构化 `409 CUTOVER_WRITER_LOCKED`（含当前模式与权威写入方）；当 `authoritative_writer="scenario"` 或未启用单一写入锁时，已指派盲评员可正常投票；两种模式下均保留全部盲评只读 `GET` 规则不变，且确保未指派主体仍按既有权限逻辑返回，不因新增守卫改变无关错误码。
2. **关闭 P1-2 · 关账治理待办按调用者可见复测计算场景问题状态**（`backend/src/kei_hub/modules/project_cutover.py`、`backend/src/kei_hub/modules/scenario_issues.py`）：
   - **现状问题**：`closeout_project` 当前先按全项目范围的 `adoptable` 复测排除问题，再做调用者可见性过滤；而 `scenario_issues.py` 按调用者可见复测判定场景问题为 `open` 或 `verified`。导致当某公开可读场景问题仅因一份调用者不可见的受保护留出复测被标记 `adoptable` 时，该问题在调用者的 `GET /issues` 中仍为 `open`，却提前从 `GET /cutover/closeout` 的待办治理清单和计数中消失。
   - **修复要求**：在 `closeout_project` 中改为复用与 `scenario_issues.py` 一致的按调用者可见复测判定逻辑汇总可见未关闭场景问题，使同一调用者在 `GET /issues` 与 `GET /cutover/closeout` 看到的可见未关闭问题集合与状态严格一致；同时保持受保护留出在途阻断项继续按既定汇总计数口径保护，不向无权调用方展示受保护明细。

## 最小自检与交接门槛

1. **新增定向回归与正式 HTTP 实测**：在 `backend/tests/test_project_cutover.py` 与隔离 PostgreSQL 正式 HTTP 自检中，精确覆盖两项 P1 的关闭与正反对照：
   - **P1-1**：在启用 `enforce_single_writer=true` 时，分别于 `authoritative_writer="legacy"`（拦截已指派盲评投票返回 `409 CUTOVER_WRITER_LOCKED`，盲评只读读取仍 `200`）与 `authoritative_writer="scenario"`（已指派盲评投票正常成功，回读一致）实测，并验证未指派/非成员权限语义不变。
   - **P1-2**：构造公开可读场景问题 + 仅含受保护留出复测（标为 `adoptable`）的场景：在留出标准冻结前，验证对维护人/成员/只读调用方，该问题在 `GET /issues` 与 `GET /cutover/closeout` 中均保持可见未关闭（不被不可见的受保护采用决定提前消除），而对可见该受保护复测的编目人/登记人则按已验证口径排除；标准冻结后，维护人按既定角色规则看到更新后的状态，普通成员与只读仍保持过滤一致。
   - **兼容回归**：恢复候选 21 签署备份（`quiesced-cutover-0027.dump`）验证回读逐字节兼容；不新增迁移，保持 `0027_project_cutover.py`、`frontend/openapi.json`（86 paths / 334 schemas / 105 operations）与 `frontend/src/api/generated.ts` 与候选 21 逐字节一致。
2. **全量与契约复核**：运行定向 pytest 与全量 `backend/tests/`（**全通过、零跳过**，保存 JUnit XML），运行 `tsc --noEmit` / lint / test / build 全部退出 0。
3. **归档与归还写权**：停清全部隔离 PostgreSQL 与服务进程（`postmaster.pid` 为 0），保护 `127.0.0.1:8187`（PID 6956）。在 `E:/Codex存储/KEI-Fabric-audits/scenario-library/backend-wave-13/repair-16-candidate-22/` 写入 `developer-handoff.md`、`verification-summary.json`、`changed-files.json`（相对候选 21）、`candidate-manifest-for-freeze.json` 及预期 258 项清单 SHA-256，经本 Dispatch 的 `worker_done` 归还唯一写权。

Placement: this machine (local), the user authorized backend-first development in this workspace.
