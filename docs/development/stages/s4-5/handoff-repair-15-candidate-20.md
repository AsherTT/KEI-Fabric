# 工作包 15 · 候选 20 定向修订（关闭 P1-1 部分回执合并与 P1-2 实际同期对照门禁）

本单针对工作包 15（运营与使用效果）候选 `s4-5-candidate-19` 技术复核裁定的 **2 项 P1 阻塞问题**做最小范围定向修订，形成候选 `s4-5-candidate-20`。本机 Run `run_1b66df764517`（Gemini 主控 `orca_session_id:97b93482-d3c7-4bb7-bfb6-e82a2278d78b`，第 4 代），`dev @ 74e36499efe26992eeb34789231b740d0a2218c2`，你是本轮唯一产品写入者。领取先运行 `./scripts/collaboration.ps1 context` 和 `check`，严禁修改 `docs/collaboration/state.json`、`current-state.md`、冻结副本或既有独验/复核原件，严禁执行 Git 提交/推送，保护 `127.0.0.1:8187` 预览。全部自检产物写入 `E:/Codex存储/KEI-Fabric-audits/scenario-library/backend-wave-12/repair-15-candidate-20/`。[阶段规格](spec.md) · [原工作包工单](handoff-backend-15.md) · [退修裁定](<E:/Codex存储/KEI-Fabric-audits/scenario-library/backend-wave-12/15-candidate-19-need-fix.json>) · [候选 19 技术复核报告](<E:/Codex存储/KEI-Fabric-audits/scenario-library/backend-wave-12/technical-review-15-candidate-19/report.md>)

## 两项精确修订目标（保持 0026 迁移与 OpenAPI / TS 契约不变）

1. **关闭 P1-1 · 运营总览按字段合并同一运行的多份部分遥测回执**（[operations.py](../../../backend/src/kei_hub/modules/operations.py#L329-L363)）：
   - **现状问题**：`operations_overview` 当前按最新非 `unmeasured` 回执整条替换 `readings[run_id]`；当同一运行与观测来源先后提交“四字段全有 → 仅补计价 → 仅补 TTFT → 仅补 Token”的回执时，仅含 TTFT 的回执会把已采 `prompt_tokens / completion_tokens / total_tokens` 覆盖为 `null`，仅含 Token 的回执会把已采 `ttft_ms` 覆盖为 `null`。
   - **修复要求**：对同一运行的多个可见巡检观测，保持 `origin` 优先级与时间顺序，改为**逐字段合并非空遥测值**（`prompt_tokens`、`completion_tokens`、`total_tokens`、`ttft_ms` 及对应来源）：后续部分回执只更新其自身实际提供的非空字段，保留先前已采录的其他非空字段；从未采集的字段保持 `null`（绝不记零或估算）；费用回执更新继续保持去重与独立口径；确认同一运行的不同来源（或真实 `provider` vs `synthetic`）优先级清晰一致。
2. **关闭 P1-2 · 运营对比校验实际样本观察时段重叠，拒绝宽窗掩盖错峰运行**（[operations.py](../../../backend/src/kei_hub/modules/operations.py#L370-L426)）：
   - **现状问题**：`_comparison_result` 当前仅检查声明时间窗的交集（`start < end`），未校验 `before` 与 `after` 两批实际样本的观察时间是否真正同期重叠；导致 v1 全部运行在 12 月 1 日、v2 全部运行在 12 月 3 日（错峰 48 小时）时，只要把声明窗口放宽到包含两天，即被误判为 `concurrent_control`。
   - **修复要求**：在声明 `concurrent_control=true` 且声明窗有交集后，进一步核验 `before` 与 `after` **实际已判样本（或实际可读运行）的观察时段是否具备真实同期重叠**（注意兼容常规同期正例：例如测试中同日/同一观察时段内顺序生成的基线与候选运行仍属有效同期对照；而实际落在互不重叠的错峰日期/时段、双方在对方实际观察日均无运行的样本必须判为 `missing_concurrent_control`，保留描述性的分层变化值但绝不宣称线上同期结论成立）。同时保持非重叠任务类型、共享运行、无流量及错峰声明窗的既有门禁行为不变。

## 最小自检与交接门槛

1. **新增定向回归与正式 HTTP 实测**：在 `backend/tests/test_operations.py` 与隔离 PostgreSQL 正式 HTTP 自检中，精确复现并验证关闭两项 P1：
   - **P1-1**：对同一运行先后提交完整遥测、仅计价、仅 TTFT、仅 Token 四次巡检回执，验证总览中四个原生字段与最新费用全部准确可读且不被抹空，另验真正未采字段仍为 `null`。
   - **P1-2**：构造 v1 仅在 12 月 1 日、v2 仅在 12 月 3 日的错峰样本，分别用分离窗口与**共同宽窗口 + `concurrent_control=true`** 提交对比，验证两者均返回 `missing_concurrent_control`；同时验证同日/实际共同观察时段的正例（样本构成变化与同类质量退化）仍返回 `concurrent_control` 与准确分层指标。
   - **兼容回归**：恢复候选 19 停写备份（`quiesced-operations-0026.dump`）验证回读兼容；不新增迁移，保持 `0026_project_operations.py`、`frontend/openapi.json`（77/307/92）与 `frontend/src/api/generated.ts` 与候选 19 逐字节一致。
2. **全量与契约复核**：运行定向 pytest 与全量 `backend/tests/`（**全通过、零跳过**，保存 JUnit XML），运行 `tsc --noEmit` / lint / test / build 退出 0。
3. **归档与归还写权**：停清全部隔离 PostgreSQL 与服务进程，确认 `postmaster.pid` 为 0、`127.0.0.1:8187` 仍由 PID 6956 服务。在 `E:/Codex存储/KEI-Fabric-audits/scenario-library/backend-wave-12/repair-15-candidate-20/` 写入 `developer-handoff.md`、`verification-summary.json`、`changed-files.json`（相对候选 19）、`candidate-manifest-for-freeze.json` 及预期 251 项清单 SHA-256，经本 Dispatch 的 `worker_done` 归还唯一写权。
