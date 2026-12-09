# 工作包 12 · 同条件的多版本比较

在当前工作区 `dev @ 74e36499efe26992eeb34789231b740d0a2218c2` 开发 `s4-5-candidate-13`（业务工作包 12，独立于工作包 11 的最终候选号 12）。领取时运行 `./scripts/collaboration.ps1 context` 和 `check`，核本工单与本人实际 `gpt-6.2-sol / max` 原生轮次。本轮主控已交接为 Gemini（`orca_session_id:97b93482-d3c7-4bb7-bfb6-e82a2278d78b`，`run_1b66df764517` 第 4 代）。工作包 09、10、11 已放行，本单是 12 后端的唯一产品写入者。[阶段规格](spec.md) · [固定排期第 12 项](<E:/Codex存储/KEI-Fabric-design/20261205-场景与标准库实施/全产品前后端清单与开发顺序.md:68>) · [11 放行原件](<E:/Codex存储/KEI-Fabric-audits/scenario-library/backend-wave-08/11-candidate-12-accepted.json>)

**要交付的业务结果**　项目成员可在同一业务场景下，将基线与多个候选版本（含旧/新及第三候选）按同题、同条件进行比较；即使总分相同，仍能定位关键退化、普通退化、修复、不变与缺证/待判项，并核查允许变更项、不可比原因、轮次与已判分母、重试归属、费用、耗时及原证据地址。

- **条件冻结与不可比判定**：持久化多版本比较及各参与候选（基线 + 两个及以上候选）的条件摘要，覆盖 Agent 版本与构建摘要、模型/提示词/参数配置、初态（输入、业务截点 `as_of`、会话/标记初态）、场景与规则/评分器版本（兼容已发布的校准标准）、采集器与工具数据版本/摘要、环境与权限声明。创建与读取时按显式声明的允许变更项逐项核对；当题目输入、规则或评分器版本、数据版本或截点、初态、采集口径或环境发生未允许变化时，将该比较或受影响维度明确标为不可比并列出差异项与原因。
- **轮次聚合、已判分母与重试归属**：复用 06、09、10、11 的既有报告、运行记录、执行批次、框架诊断与校准标准。区分单次记录与多轮批次：独立轮次按同题、同 `k`、同初态聚合“至少成功一次”和“每次都成功”，与会话模式分开呈现；同一轮内的多次重试归属到原试验与尝试，绝不将重试计作独立样本。逐版本、逐题与逐判据显式返回 `planned`、`judged`（已判分母）、`passed`、`failed`、`pending/unjudged`、`critical_regressions`、`regressions`、`fixes` 及直达原报告/批次/逐项证据路径；分币种汇总已知费用并区分真实与本机估算，缺价保持 `unknown` 不记零，同步保留耗时与缺证原因。对照成熟开源实践采用满足本单的最小实现。[Promptfoo](https://github.com/promptfoo/promptfoo) · [Langfuse](https://github.com/langfuse/langfuse)
- **隔离、幂等与历史兼容**：强制沿用 `holdout_access` / `visible_evidence`，冻结前的受保护留出数据不得经比较入口泄露给无权角色。比较创建支持幂等重放与并发冲突检测，校验项目成员、只读与跨项目隔离。保持既有 `experiments/{id}/comparison` 及 01–11 历史对象按原版本回读；如新增迁移（`0023_*`），在 `docs/development/release.md` 补充停写备份、降级与另库恢复步骤。
- **隔离实测与自检门槛**：用本机合成数据和独立角色账号实跑正式 HTTP、隔离 PostgreSQL 与受影响契约，留存原始请求/响应、预期与实际、命令及退出码。必测覆盖：三候选同条件比较（含总分相同但存在关键退化）；数据版本/截点、规则或初态不一致触发不可比并列出差异项；含多次重试的多轮批次（核重试归属原试验、不膨胀样本数、pass@k / pass^k / 已判分母 / 耗时 / 已知费用与缺价 `unknown`）；缺证待判与未冻结留出隔离；幂等重放、冲突、只读/跨项目与两个项目；既有 `experiments/{id}/comparison` 及 09/10/11 历史回读；迁移往返（`0022 → 新 head → 0022 → 新 head`）、停写备份另库恢复、后端全量 pytest（零跳过）及 OpenAPI/TypeScript 契约生成与前端类型检查。自检索引与报告如实标记 `work_package=12`、`candidate=s4-5-candidate-13` 与开发者身份；合成样本标明来源，真实供应方、真人专家与部署单列未覆盖项。
- **返单与边界**：返单目录为 `E:/Codex存储/KEI-Fabric-audits/scenario-library/backend-wave-09/12/`。提交开发交接、变更清单、自检原件与未覆盖项，通过本 Dispatch 的 `worker_done` 返还唯一写权。保护 8187 人工预览、已有 Portal/方案 C 登录及既有未提交改动；勿改动 `docs/collaboration/state.json` 与 `current-state.md`；本单限后端及所需契约，前端选型、Git、真实供应方和部署遵循项目原门禁。

Placement: this machine (local), the user authorized backend-first development in this workspace.
