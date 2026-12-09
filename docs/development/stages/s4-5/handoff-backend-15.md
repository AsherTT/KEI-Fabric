# 工作包 15 · 运营与使用效果（分层交付）

在当前工作区 `dev @ 74e36499efe26992eeb34789231b740d0a2218c2` 开发 **`s4-5-candidate-19`**（业务工作包 15，承接已放行的工作包 09 / 13 / 14 候选 `s4-5-candidate-18`）。领取先运行 `./scripts/collaboration.ps1 context` 和 `check`，核本工单与本人实际 `gpt-6.2-sol / max` 原生轮次。本轮主控为 Gemini（`orca_session_id:97b93482-d3c7-4bb7-bfb6-e82a2278d78b`，`run_1b66df764517` 第 4 代），你是工作包 15 后端的唯一产品写入者。[阶段规格](spec.md) · [固定排期第 15 项](<E:/Codex存储/KEI-Fabric-design/20261205-场景与标准库实施/全产品前后端清单与开发顺序.md:71>) · [14 放行原件](<E:/Codex存储/KEI-Fabric-audits/scenario-library/backend-wave-11/14-candidate-18-accepted.json>)

**要交付的业务结果（分层交付）**　为项目提供面向维护人与成员的**运营与使用效果**后端能力：① 项目运营总览按 Agent 版本、任务类型（场景）与时间窗聚合展示通过/失败/缺证计数与明确分母、真实计价口径下的费用与用量（含真实供应方 Token 与首 Token 时延字段，缺价记未知不记零、缺实采不估算伪造）、异常样本直达列表及问题单/反馈候选负责人负载；② 接入一个**授权只读巡检**通道，按采样规则与明确分母幂等保存巡检快照与实采指标，严禁巡检修改业务数据或触发线上构建；③ 提供**样本构成变化（sample-mix shift）与同类任务质量退化（within-type quality regression）分离对比**，并强制要求线上效果推断必须具备**同期对照**，无同期对照或无流量时显式保留待验证范围；④ 将“构建自动触发”、“写隔离影子”、“线上 A/B 分流”明确列为后续按条件启用的分层能力状态，本期不假装已启用。

- **一、项目运营总览与维度聚合**：
  - 新增项目级只读运营总览入口（如 `GET /api/v1/projects/{project_id}/operations/overview`，支持按时间窗、`agent_id`、`scenario_id` 等参数筛选），基于既有项目运行/报告（06/09）、问题与采用决定（13）、反馈候选（14）及授权只读巡检快照汇总：
    1. **按版本与任务类型（场景）分组指标**：严格区分已判通过（`passed`）、已判失败（`failed`）、待判断/缺证（`pending` / `missing_evidence`），显式输出每组 `evaluated_denominator`（已判分母）与 `total_denominator`（总样本分母），不把缺证混计为失败或通过；空项目/无流量时显式返回空聚合与 `verification_status: "no_traffic"`（保留待验证范围说明）。
    2. **费用与真实供应方计量字段**：沿用既有 `Charge` 语义（`actual` / `estimated` / `unknown`、按币种分列、缺价保持 `unknown` 绝不记零），同时将字节计量（`input_bytes`/`output_bytes`）与供应方原生遥测字段（`prompt_tokens`、`completion_tokens`、`total_tokens`、`ttft_ms` 及其 `telemetry_source`）分开呈现；仅采录真实观测字段，未采集到时保持 `null` 并标明 `unmeasured`，绝不拿字节数换算冒充供应方 Token。
    3. **异常样本与负责人清单**：列出近期失败、关键退化或缺证异常样本及直达链接（指向原报告、运行、问题或反馈候选），并按负责人汇总未关闭 S4 问题单数与待处理反馈候选数。
    4. **权限与受保护留出过滤**：只读成员可读所属项目总览，非成员与跨项目返回 404；严格复用 `holdout_access` 规则——未冻结的受保护留出记录对无权调用方绝不计入总览分母、通过率、费用、异常样本或巡检统计，且校准冻结后按既定角色规则（登记人/维护人可读、普通成员与只读保持过滤）保持一致。
- **二、授权只读巡检（Read-Only Patrol）与采样/分母留证**：
  - 新增项目级授权只读巡检配置与记录接口（如 `PUT/GET /api/v1/projects/{project_id}/operations/patrols` 及巡检执行记录 `POST/GET .../patrol-runs`）：
    1. 巡检配置持久化授权主体（须与项目写权限操作人/授权声明一致）、巡检只读范围（目标场景/版本、采样方式与比例/上限、时间窗）、以及明确标示 `read_only = true`；只读成员写配置或发起巡检返回 403，跨项目返回 404。
    2. 巡检执行记录支持幂等键（同 ID 同内容重放返回原记录、改内容返回 409 `IDEMPOTENCY_CONFLICT`），记录**总样本池分母（`population_count`）、实际采样数（`sampled_count`）、有效已判分母（`evaluated_count`）、缺证数（`missing_evidence_count`）**、逐条巡检观察摘要（关联原运行/报告/反馈地址，或记录接入的授权只读供应方观测字段 `prompt_tokens`/`completion_tokens`/`total_tokens`/`ttft_ms` 及实采时间），以及分层扩展能力状态清单（明确列出 `auto_build_trigger`、`write_isolated_shadow`、`online_ab_rollout` 均为 `deferred` 及其启用前置条件）。
    3. 巡检过程严格只读既有业务表（不修改任何场景、题本、运行、基准或问题单），并发同 ID 提交采用 `REPEATABLE READ` + `40001` 重试与数据库唯一约束保证不产生重复记录。
- **三、样本构成变化 vs 同类质量退化分离 + 同期对照门禁**：
  - 新增项目级运营效果对比入口（如 `POST/GET /api/v1/projects/{project_id}/operations/comparisons` 或趋势分解接口，幂等持久化快照）：
    1. 接收基准窗口/对照切片（`baseline`）与目标窗口/候选切片（`candidate`），按任务类型（`scenario_id` 或 `task_type`）分层统计两组已判分母、权重占比与同类通过率。
    2. 执行确定性分解计算：给出总通过率变化（`overall_rate_delta`）、**同类质量效应（`within_type_quality_delta`）** 与 **样本构成变化效应（`sample_mix_shift_delta`）**，明确区分两类典型情形：① 各任务类型内部通过率持平或微升，但高难任务占比上升拉低总通过率 → 判为 `sample_mix_shift`（非质量退化）；② 样本构成不变或控制占比后同类任务通过率下降 → 判为 `quality_regression`；同时保留各分层的分子、分母与权重供复算。
    3. **线上效果推断的同期对照要求**：对比输入显式区分是否具备**同期对照（`concurrent_control`：同一时间窗内的对照版本/流量切片，非错峰前后对比）**；若缺少同期对照（如时间窗不重叠或未声明同期对照）或有效分母为空/无流量，必须将线上推断裁定为 `not_conclusive` / `missing_concurrent_control` / `no_traffic`，保留待验证范围说明，不得宣称“线上效果成立”。
- **四、迁移 `0026_*`、恢复、契约与隔离回归门槛**：
  - 新增数据库迁移 `0026_*`（承接 `0025_case_candidates`），仅建工作包 15 所需表及索引/唯一约束；在 `docs/development/release.md` 补充 `0026 → 0025` 停写备份、降级与另库恢复步骤。
  - 在隔离 PostgreSQL 与正式 HTTP 上用双项目多角色合成数据实测覆盖：① `0025 → 0026 → 0025 → 0026` 往返与停写备份另库恢复（确认降回 0025 后旧 S3 及 09–14 历史对象完整可读，再升 0026 为空，另库恢复完整找回巡检配置/记录与运营对比快照）；② 项目运营总览（按版本/任务类型成功、缺证、费用、真实 Token/TTFT 字段与未采集留空、异常样本、负责人统计、无流量空态）；③ 授权只读巡检（配置与幂等执行、并发 40001 重试、同 ID 改内容 409、采样与分母、分层延迟能力状态）；④ 样本构成变化（总体下降但同类未退化）与同类质量退化（控制构成后真实下降）两种典型对照及缺同期对照/无流量门禁；⑤ 只读 403、跨项目 404、受保护留出冻结前后在总览与对比中的严格过滤；⑥ 后端定向与全量 pytest（**零跳过**）、OpenAPI（原有 85 操作契约不变）与 `frontend/src/api/generated.ts` 同步生成、`tsc --noEmit`、前端 lint / test / build。
  - 索引与摘要如实填写 `work_package=15`、`candidate=s4-5-candidate-19` 与 `role=developer_self_check`；真实供应方实盘账单/流量、真人专家、线上 A/B 与自动构建触发、生产迁移及部署矩阵单列未覆盖项。
- **返单与边界**：返单目录为 `E:/Codex存储/KEI-Fabric-audits/scenario-library/backend-wave-12/15/`。提交 `developer-handoff.md`、`verification-summary.json`、`changed-files.json`（相对候选 18）、预期清单文件与 SHA-256、命令与退出码、原始 HTTP 证据（省略密码正文）与 JUnit XML，通过本 Dispatch 的 `worker_done` 返还唯一写权。保护 `127.0.0.1:8187`（PID 6956）人工预览、已有 Portal/方案 C 登录及既有未提交改动；勿改动 `docs/collaboration/state.json` 与 `current-state.md`；本单限后端及所需契约。

Placement: this machine (local), the user authorized backend-first development in this workspace.
