# 工作包 14 · 候选 18 独立复测（四路并发反馈入池返修）

本单对已冻结的工作包 14 返修候选 `s4-5-candidate-18` 执行 **DeepSeek 独立复测**（在本轮保留的原生 DSH 会话 `3d254515-7159-4c59-8663-9ed62bd7b4b2` 第 2 轮中继续执行，`trae / deepseek-v4.1-flash / xhigh`）。本机 Run `run_1b66df764517`（Gemini 主控 `orca_session_id:97b93482-d3c7-4bb7-bfb6-e82a2278d78b`，第 4 代），`dev @ 74e36499efe26992eeb34789231b740d0a2218c2`。冻结清单 **246 项**，SHA-256 `7f5e7ad48dc2b2e09280da8422a3a3bcfae817e479a3d98cdd498a0ce615e067`（相对候选 17 仅变动 5 个文件：`api/case_candidates.py`、`api/experiments.py`、`modules/case_candidates.py`、`modules/experiments.py`、`tests/test_case_candidates.py`；0025 迁移与 OpenAPI/TS 不变）。领取先运行 `./scripts/collaboration.ps1 context` 和 `check`。**产品工作树、冻结副本与既有原件严格只读**；全部自建副本、隔离 PostgreSQL、回环服务与报告写入 `E:/Codex存储/KEI-Fabric-audits/scenario-library/backend-wave-11/independent-14-candidate-18/`，收尾停清隔离进程并保护 `127.0.0.1:8187` 预览。[阶段规格](spec.md) · [退修裁定](<E:/Codex存储/KEI-Fabric-audits/scenario-library/backend-wave-11/14-candidate-17-need-fix.json>) · [冻结记录](<E:/Codex存储/KEI-Fabric-audits/scenario-library/backend-wave-11/14-candidate-18-freeze.json>) · [开发自检](<E:/Codex存储/KEI-Fabric-audits/scenario-library/backend-wave-11/repair-14-candidate-18/developer-handoff.md>)

1. **三方清单与源码指纹核对**：核对 `frozen-candidate-18/manifest.json` 246 项在工作树、冻结副本与本人独立副本三方始末 0 差异，核对相对候选 17 恰好 5 个文件变化，核对服务进程实际加载源码指纹与冻结副本逐字节一致。
2. **核心复测：关闭 P1-1（四路并发反馈入池零 503）**：在隔离 PostgreSQL + 本人候选 18 正式 HTTP 服务上独立构造测试（禁用客户端重试）：
   - **≥ 12 轮普通 HTTP 四路并发**：同一运行事件的报告判据、单运行诊断、版本比较、绑定该运行的人工反馈由四位具备写入权限的项目成员同时起发，验证 **全部首发返回 HTTP `201`、0 次 `503`**，每轮首次回读即为 **1 个候选、完整 4 条来源**（含各自 `source_key`、`authorization`、`submitted_by` 与证据摘要）。
   - **≥ 4 轮锁同步 / 高竞争四路并发（及宽并发如 8 路）**：在真实 PostgreSQL 并发竞争与 `40001` 重试触发条件下，验证所有首发请求仍全返回 `201`、0 次 `503`，数据库日志记录真实 `40001` 重试恢复。
3. **补齐真实无运行空版本槽比较（P2-1）与核心回归**：
   - 新建包含两个空版本槽（无 `run_id`）的比较，验证同槽两项待判检查归并到同一候选并保留 2 条 `source_key`，另一空槽形成独立候选，待判来源晋级问题单返回 `409`。
   - 复测同来源同内容并发重放（幂等、1 条出处）、同来源改内容并发（201 + 409 `IDEMPOTENCY_CONFLICT`）、受保护留出冻结前后角色可见性与隐藏冲突统一 `409`（仅 `code` / `detail`）、四类分诊与三路人工批准（含并发审批）。
   - 用候选 17 已签名停写备份（`quiesced-feedback-0025.dump`）恢复到隔离库，验证候选 18 回读既有反馈、晋级链路及旧 S3/09–13 历史对象完全兼容。
4. **回归测试、契约与既有 Portal 抽查**：
   - 运行后端定向 pytest 与全量 `backend/tests/`（必须 **88/88 通过、零跳过**，保存 JUnit XML 与 SHA-256）。
   - 核对 live OpenAPI（71 paths / 281 schemas / 85 operations）及 `frontend/openapi.json`、`frontend/src/api/generated.ts` 摘要与冻结副本逐字节一致，运行 `tsc --noEmit` / lint / test / build 退出 0。
   - 使用原生 DSH `dsh-browser-cdp` 抽查候选 18 既有 Portal 页面（桌面与窄屏），对每张落盘截图执行 `read_image` 核验落盘文件与入模附件 SHA-256 一致（注：工作包 14 新增反馈回流无产品前端页面，仅经 API 验收）。
5. **签署与回传**：收尾确认无残留 `postmaster.pid`、`127.0.0.1:8187` 保持原进程服务、工作树零改动；校验全部通过运行的 HTTP 响应/请求与命令退出码 0 失配。写入 `report.md`、`independent-receipt.json`（含本人原生会话/第 2 轮/实际 provider-model-effort、全部签署引用 SHA-256 与边界说明）存入 `independent-14-candidate-18/`，经本 Dispatch 的 `worker_done` 回传主控。
