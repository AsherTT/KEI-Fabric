# 工作包 15 · 候选 20 独立复测（关闭 P1-1 部分回执合并与 P1-2 实际同期对照）

本单对已冻结的工作包 15 返修候选 `s4-5-candidate-20` 执行 **DeepSeek 独立复测**（在当前保留的原生 DSH 会话 `3d254515-7159-4c59-8663-9ed62bd7b4b2` 中继续执行，`trae / deepseek-v4.1-flash / xhigh`）。本机 Run `run_1b66df764517`（Gemini 主控 `orca_session_id:97b93482-d3c7-4bb7-bfb6-e82a2278d78b`，第 4 代），`dev @ 74e36499efe26992eeb34789231b740d0a2218c2`。冻结清单 **251 项**，SHA-256 `6b057bab0eb246593cf9beaf14d568f07d3e960c8c0a12b54f822366a855532b`（相对候选 19 仅变动 3 个文件：`modules/operations.py`、`modules/operations_metrics.py`、`tests/test_operations.py`；0026 迁移与 OpenAPI/TS 不变）。领取先运行 `./scripts/collaboration.ps1 context` 和 `check`。**产品工作树、冻结副本与既有原件严格只读**；全部自建副本、隔离 PostgreSQL、回环服务与报告写入 `E:/Codex存储/KEI-Fabric-audits/scenario-library/backend-wave-12/independent-15-candidate-20/`，所有运行索引务必准确标注 `candidate: "s4-5-candidate-20"` 与 `work_package: 15`，收尾停清隔离进程并保护 `127.0.0.1:8187` 预览。[阶段规格](spec.md) · [退修裁定](<E:/Codex存储/KEI-Fabric-audits/scenario-library/backend-wave-12/15-candidate-19-need-fix.json>) · [冻结记录](<E:/Codex存储/KEI-Fabric-audits/scenario-library/backend-wave-12/15-candidate-20-freeze.json>) · [开发自检](<E:/Codex存储/KEI-Fabric-audits/scenario-library/backend-wave-12/repair-15-candidate-20/developer-handoff.md>)

1. **三方清单与源码指纹核对**：核对 `frozen-candidate-20/manifest.json` 251 项在工作树、冻结副本与本人独立副本三方始末 0 差异，核对相对候选 19 恰好 3 个文件变化，核对服务进程实际加载源码指纹与冻结副本逐字节一致。
2. **核心复测一：关闭 P1-1（运营总览多份部分遥测回执逐字段合并）**：在隔离 PostgreSQL + 本人候选 20 正式 HTTP 服务上独立构造测试：
   - 对同一运行与观测来源依次提交：① 完整遥测（`47 / 13 / 60` + `21.5ms`）；② 仅含费用回执（`1250`）；③ 仅含 TTFT 回执（`29.75ms`）；④ 仅含 Token 回执（`53 / 17 / 70`）。
   - 验证每一步之后回读总览：① 仅补费用后四字段与费用均完整；② 仅补 TTFT 后仍保留 `47 / 13 / 60` 且 TTFT 更新为 `29.75ms`；③ 仅补 Token 后更新为 `53 / 17 / 70` 且仍保留 `29.75ms` 与 `1250`；④ 真正未采集字段保持 `null`（不记零），零值作为已采计量正常保留，`provider` 优先级与不同来源去重正确。
3. **核心复测二：关闭 P1-2（运营对比实际观察时段重叠门禁）**：
   - 构造 v1 仅在 12 月 1 日、v2 仅在 12 月 3 日的错峰样本，分别以**分离时间窗**与**扩大至包含两天的共同宽窗口 + `concurrent_control=true`** 提交对比，验证两者均返回 `missing_concurrent_control` 且保留描述性变化值（`-1.0`），不被误标为有效同期对照。
   - 验证**同日顺序运行**（如同一 UTC 日内相隔数小时的基线与候选运行）以及既有**样本构成变化（`sample_mix_shift`）**与**同类质量退化（`quality_regression`）**正例仍返回 `concurrent_control` 与准确分层指标；验证共享运行、非重叠任务类型与无流量门禁保持有效。
4. **权限、兼容、回归与既有 Portal 抽查**：
   - 复测受保护留出冻结前后在总览、巡检与对比中的角色可见性及只读 403 / 跨项目 404；用候选 19 已签名停写备份（`quiesced-operations-0026.dump`）恢复到隔离库，验证候选 20 回读既有运营快照与旧 S3/09–14 历史对象完全兼容。
   - 运行后端定向 pytest 与全量 `backend/tests/`（必须 **91/91 通过、零跳过**，保存 JUnit XML 与 SHA-256）；核对 live OpenAPI（77/307/92）及 `frontend/openapi.json`、`frontend/src/api/generated.ts`、0026 迁移摘要与冻结副本逐字节一致，`tsc --noEmit` / lint / test / build 退出 0。
   - 使用原生 `dsh-browser-cdp` 抽查候选 20 既有 Portal 页面（桌面 1264 与窄屏 500），每张落盘 PNG 经 `read_image` 核验落盘与入模附件 SHA-256 一致（标明工作包 15 无产品前端页面，仅经 API 验证）。
5. **签署与回传**：收尾确认所有通过运行 HTTP/命令 0 失配 0 非零、无残留 `postmaster.pid`、`127.0.0.1:8187` 保持 PID 6956、工作树零改动；写入 `report.md` 与 `independent-receipt.json`，经本 Dispatch 的 `worker_done` 回传主控。
