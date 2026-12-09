# 工作包 12 · 候选 14 四项返修独立复测

本单承接你的候选 13 独立验收，针对退修后的候选 `s4-5-candidate-14` 执行独立复测。本机 Run `run_1b66df764517`（Gemini 主控 `orca_session_id:97b93482-d3c7-4bb7-bfb6-e82a2278d78b`，第 4 代），`dev @ 74e36499efe26992eeb34789231b740d0a2218c2`。冻结清单 236 项，SHA-256 `fde8a4445f4191cec4cd83bfe9f2fc35d9572cb4d0d2840a473de516b77f61c4`（相对候选 13 变动 8 个文件）。领取先运行 `./scripts/collaboration.ps1 context` 和 `check`，核实本人原生 DSH 会话 `d78fdfa7-6d7e-423f-b70e-63e8a465c3aa`、实际宿主模型与推理档位（如实填写 `workbuddy / deepseek-v4.1-flash / max`，勿套用旧模板 `xhigh`）及本轮新 Dispatch。审计根 `E:/Codex存储/KEI-Fabric-audits/scenario-library/backend-wave-09`，在 `independent-12-candidate-14/` 使用本人候选 14 副本、隔离 PostgreSQL、回环服务与 E 盘缓存；产品工作树、冻结物与既有签署原件严格只读。[返修工单](handoff-repair-12-candidate-14.md) · [候选 13 退修裁定](<E:/Codex存储/KEI-Fabric-audits/scenario-library/backend-wave-09/12-candidate-13-need-fix.json>) · [主控开发回读](<E:/Codex存储/KEI-Fabric-audits/scenario-library/backend-wave-09/12-candidate-14-developer-readback.json>)

1. **四项裁定（3 P1 + 1 P2）独立实跑核验**：在本人候选 14 副本、隔离 PostgreSQL 与真实本机 Worker 上构造独立合成样本逐条验证：
   - **P1 业务 `pass@k` / `pass^k`**：实跑两轮执行恢复/成功但业务金额全失败（`judged=2, passed=0, failed=2`），核 `pass_at_k=failed`、`pass_all_k=failed` 且逐轮尝试归属与执行结果未丢失；再测两轮执行完成但缺关键证据，核 `pass_at_k=pending`、`pass_all_k=pending`；核对既有混合批次（2 通过 1 待判）返回 `passed / pending`。
   - **P1 单一快照与并发同 ID**：构造同一 `PUT` 多槽位指向活跃批次并与真实 Worker 提交交错，验证所有槽位共享同一提交前快照、无时间撕裂且新建 ID 随后可读提交后状态；验证同 ID 并发同正文重放返回字节一致 200、改正文返回 409、无效来源回滚后同 ID 可重用。
   - **P1 发布工作流只读权限判据**：分别测“仅发布工作流 `readonly=true`”和“同时显式配置计划只读判据”，核模拟写入轨迹均只计 1 项 `critical_regressions` 和 1 项 `regressions`（去重），权限证据返回 `failed` 且 `critical_permission=true`，反向恢复只读计 1 项 `fixes`。
   - **P2 重评证据链接**：沿用原并行规则时保留原诊断链接且打开仍 `passed`；允许 `rules` / `scenario` 变更重评为串行规则 `failed` 及关键退化时，核 `evidence_path=null` 且 `reevaluation` 中的 `standard_path`、`run_path`、`step_ids` 经正式 API 可达且与新规则结论一致。
2. **存量兼容与核心回归**：验证候选 13 构建保存的比较记录升级到候选 14 构建后，`GET` 与同正文 `PUT` 重放逐字节一致；回归验证冻结前后受保护留出隔离、三版本等分关键退化、条件不可比与对齐批次 `comparable`、CNY/USD 缺价 `null`、既有 `experiments/{id}/comparison` 及 `docs/development/release.md` 下的 `0022 → 0023 → 0022 → 0023` 与停写备份另库恢复。
3. **全量测试、契约与既有页面核验**：在本人候选 14 副本上运行后端定向与全量 pytest（核 85/85 零跳过）、OpenAPI 导出（含 `ComparisonReevaluation`）、`npm run generate:api` 摘要一致、`tsc --noEmit`、前端 lint / test / build。按 `docs/collaboration/roles-and-workflow.md` 使用原生 DSH `dsh-browser-cdp` 抽查可达的既有 Portal/比较页并亲自阅图，确保每一张最终落盘的截图都与本人入模阅图 SHA-256 逐字节一致（阅图后勿覆盖原图），单列 12 新增比较仅经 API 验证的边界。
4. **收尾与签署**：始末核对 236 项清单、服务源码指纹与工作树洁净，停止全部隔离库与服务，保护 `8187`。原始 HTTP 与命令按运行分目录留存（省略注册密码正文），耗时及计数与原始正文精确对齐。将 `report.md` 与 `independent-receipt.json` 写入 `independent-12-candidate-14/`，经本 Dispatch 的 `worker_done` 回传；主控核实后再交保留的独立 Sol / max 技术复核会话审定关闭四项问题。

Placement: this machine (local), the user authorized independent DeepSeek acceptance for this project.
