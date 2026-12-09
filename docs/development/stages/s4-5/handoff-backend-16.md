# 工作包 16 · 项目切换与兼容演练

在当前工作区 `dev @ 74e36499efe26992eeb34789231b740d0a2218c2` 开发 **`s4-5-candidate-21`**（业务工作包 16，本期最后一个后端工作包，承接已放行的工作包 06 / 13 / 14 / 15 候选 `s4-5-candidate-20`）。领取先运行 `./scripts/collaboration.ps1 context` 和 `check`，核本工单与本人实际 `gpt-6.2-sol / max` 原生轮次。本轮主控为 Gemini（`orca_session_id:97b93482-d3c7-4bb7-bfb6-e82a2278d78b`，`run_1b66df764517` 第 4 代），你是工作包 16 后端的唯一产品写入者。[阶段规格](spec.md) · [固定排期第 16 项](<E:/Codex存储/KEI-Fabric-design/20261205-场景与标准库实施/全产品前后端清单与开发顺序.md:72>) · [15 放行原件](<E:/Codex存储/KEI-Fabric-audits/scenario-library/backend-wave-12/15-candidate-20-accepted.json>)

**要交付的业务结果**　为试点项目提供安全、可审计、可回退的**项目切换与兼容演练**后端能力：① 支持为指定试点项目配置切换阶段（`legacy_only` / `dual_read` / `scenario_primary`）、**单一权威写入**控制与一键开关回退，同时允许项目成员/记录人保留个人视图切换（切回旧视图）而不影响其他项目或破坏既有快照；② 在切换权威写入或回退前执行**在途工作关账检查**，存在运行中/排队中的旧运行、场景执行批次或未决试跑预占时拒绝不安全切换，清零后放行并落盘关账审计快照；③ 提供新旧报告**双读比对**快照（按总体状态、已判/总分母、通过/失败/待判计数、关联问题与决定逐项对账并区分一致/可解释差异/异常偏差）；④ 提供**旧链接直达解析**（覆盖既有 Portal 评测/实验/运行路径与对象编号），核验权限与受保护留出规则后返回旧直达路径、新目标路径、生效路径与直读 API；⑤ 通过增量迁移 `0027_*`、升级→回退→再升级及停写备份另库恢复演练，实证回退后老快照、权限与决定逐字节一致，新切换对象在备份恢复后完整可追查。

- **一、项目切换配置、单一权威写入、开关回退与视图偏好**：
  - 新增项目级切换配置与审计入口（如 `GET/PUT /api/v1/projects/{project_id}/cutover`、`GET /api/v1/projects/{project_id}/cutover/transitions` 与成员视图偏好 `GET/PUT /api/v1/projects/{project_id}/cutover/view-preference`）：
    1. **默认零侵入**：未登记切换配置的项目默认处于 `legacy_only`（`authoritative_writer = "legacy"`、`enforce_single_writer = false`），既有 S1–S4.5（工作包 01–15）全部行为与 91 项后端回归测试保持 100% 不变。
    2. **切换模式与单一权威写入**：支持 `legacy_only`、`dual_read`、`scenario_primary` 三种模式；每种模式均只允许**唯一一个** `authoritative_writer`（`"legacy"` 或 `"scenario"`，绝不双写）。启用 `enforce_single_writer = true` 后：当 `authoritative_writer == "scenario"` 时，旧版新增/修改评估运行、实验、旧问题/复测等非权威写入口统一返回 `409 CUTOVER_WRITER_LOCKED`（含当前模式与权威写入方说明），但所有旧版 `GET` 快照、报告、实验、问题与决定保持 `200` 完整可读；当 `authoritative_writer == "legacy"` 时，对应场景主写入口返回 `409 CUTOVER_WRITER_LOCKED`，而场景只读与双读比对保持可读。
    3. **并发、幂等、权限与回退审计**：切换写操作需项目维护/管理写权限（只读成员返回 `403`，非成员与跨项目返回 `404`），支持幂等与版本并发控制（`REPEATABLE READ` + `40001` 重试，过期版本或同键改内容返回 `409`）；每次正向切换或开关回退均落盘不可变切换记录（含前后模式、前后权威写入方、操作人、原因、关账计数快照与摘要），并允许任意有权项目成员（含记录人与只读成员）将自己的 `preferred_view` 切回 `"legacy"` 或 `"scenario"`（跨项目 `404`）。
- **二、在途工作关账检查（In-Flight Work Closeout）**：
  - 新增只读关账检查入口（如 `GET /api/v1/projects/{project_id}/cutover/closeout`），并在任何更改 `authoritative_writer` 或执行切换/回退的写请求中于同一 `REPEATABLE READ` 快照内自动校验：
    1. 精确统计并列出本项目的**在途执行阻塞项**：旧运行表 `runs` 中 `queued` / `running`、场景执行批次表 `assessment_execution_batches` 中 `exec_queued` / `exec_running` / `exec_cancelling`、以及配置试跑表 `configuration_trials` 中 `pending` / `unknown`（未结算调用/预算预占）。
    2. 同时汇报**待处理治理项**（未关闭 `evaluation_issues` 与待审核 `evaluation_case_candidates` 计数与可见清单），使操作者清楚区分“必须清零的在途执行”与“带入后续处理的待办治理项”。
    3. 存在任一在途执行阻塞项时，更改 `authoritative_writer` 必须返回 `409 IN_FLIGHT_WORK_ACTIVE`；返回明细遵循 `holdout_access` 可见性规则（无权调用方不看到未冻结受保护留出项详情，仅收到受保护阻塞计数或统一阻断提示）。在途项全部完成/取消/结算后，再次切换成功并固化关账核验快照。
- **三、新旧报告双读比对（Dual-Read Comparison）**：
  - 新增项目级双读比对持久化入口（如 `POST/GET /api/v1/projects/{project_id}/cutover/dual-read-comparisons` 及单条读取 `.../dual-read-comparisons/{comparison_id}`）：
    1. 接收本项目的一份旧报告/评估记录（如 S4.2/S4.3 冻结 `assessment_reports` 或旧实验/决定记录）与一份新版场景报告（工作包 06 `scenario_reports` v2），支持幂等保存不可变比对快照（同 ID 同内容重放返回原快照，改内容返回 `409 IDEMPOTENCY_CONFLICT`）。
    2. 逐项核对 `overall_status`、`evaluated_denominator`、`total_denominator`、`passed_count`、`failed_count`、`pending_count`、检查项差异、关联问题单与采用决定状态，以及两侧冻结原文 SHA-256；输出明确 `parity_status`（`matched` / `explained_delta` / `mismatch`）与原因明细。
    3. 严格执行权限与留出边界：只读成员可读不可写（POST `403`、GET `200`），跨项目统一 `404`；未冻结的受保护留出报告对无权调用方返回 `404`（冻结后按既定角色规则一致）。
- **四、旧链接直达解析（Legacy Deep-Link Resolution）**：
  - 新增项目级只读旧链接解析入口（如 `GET /api/v1/projects/{project_id}/cutover/resolve-link`）：
    1. 支持解析既有 Portal 路由（`/portal/projects/{project}/assessments/{workspace|prepare|plan|run|record|results|reasons}[/{id}]`、`/portal/projects/{project}/experiments[/{id}/{quality|schema|lineage}[/{detail}]]`、`/portal/finance/runs[/{run}]?runProject={project}`）以及旧对象直查参数（报告/计划/运行/实验/问题编号）。
    2. 校验项目归属、对象存在性与 `holdout_access` 权限（不存在、跨项目或未冻结受保护对象统一返回 `404`）；返回 `legacy_path`（始终保留可直达旧视图）、`target_path`（对应新工作区路径）、`effective_path`（综合项目切换模式与当前用户 `preferred_view`）、`object_kind`、`object_id`、`api_read_path`（可直接回读原快照的既有 API）与 `cutover_mode`。
- **五、增量迁移 `0027_*`、升级→回退→再升级与备份恢复演练**：
  - 新增数据库迁移 `0027_project_cutover.py`（承接 `0026_project_operations`），仅建工作包 16 所需表与索引/唯一约束；在 `docs/development/release.md` 补充 `0027 → 0026` 停写备份、降级、再升级与另库恢复说明（明确说明回退后旧快照、权限与决定保持不变，新切换对象由停写备份另库恢复可完整追查）。
  - 在隔离 PostgreSQL 与正式 HTTP 上用双项目多角色合成数据实测覆盖：① 试点项目预置旧 S3/S4.2/S4.3 快照、权限、决定及工作包 06–15 业务对象并录制基线摘要；② `0026 → 0027` 升级后全量历史回读逐字节一致；③ 在途工作关账拦截（`409 IN_FLIGHT_WORK_ACTIVE`）→ 清零放行 → `legacy_only → dual_read → scenario_primary` 切换、单一权威写入 `409 CUTOVER_WRITER_LOCKED`（旧只读仍 `200`）、并发 `40001` 重试与版本冲突 `409`、成员切回旧视图与项目开关回退；④ 双读比对（`matched` 与 `explained_delta`/`mismatch`、幂等与 409、受保护留出冻结前后权限）与旧链接直达解析（评测/实验/运行/问题、跨项目与留出 404）；⑤ 采集停写备份 `quiesced-cutover-0027.dump`，执行 **`0027 → 0026 → 0027`** 往返与另库恢复：确认降回 `0026` 后全部老快照、权限、问题与决定与基线逐字节一致，再升 `0027` 为空表，另库恢复后全部切换配置、回退历史、视图偏好与双读比对快照完整可追查；⑥ 后端定向与全量 pytest（**零跳过**）、OpenAPI（保留既有 92 个操作契约不变）与 `frontend/src/api/generated.ts` 同步生成、`tsc --noEmit`、前端 lint / test / build 全部退出 0。
  - 索引与摘要如实填写 `work_package=16`、`candidate=s4-5-candidate-21` 与 `role=developer_self_check`；真实生产项目切流、前端页面联调与 Docker/Kubernetes 矩阵单列未覆盖项。
- **返单与边界**：返单目录为 `E:/Codex存储/KEI-Fabric-audits/scenario-library/backend-wave-13/16/`。提交 `developer-handoff.md`、`verification-summary.json`、`changed-files.json`（相对候选 20）、预期清单文件与 SHA-256、命令与退出码、原始 HTTP 证据（省略密码正文）与 JUnit XML，通过本 Dispatch 的 `worker_done` 返还唯一写权。保护 `127.0.0.1:8187`（PID 6956）人工预览、已有 Portal/方案 C 登录及既有未提交改动；勿改动 `docs/collaboration/state.json` 与 `current-state.md`；本单限后端及所需契约。

Placement: this machine (local), the user authorized backend-first development in this workspace.
