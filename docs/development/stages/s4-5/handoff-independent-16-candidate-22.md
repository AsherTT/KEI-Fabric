# 工作包 16 · 候选 22 独立复测（关闭 P1-1 盲评投票守卫与 P1-2 关账可见待办）

本单对已冻结的工作包 16 返修候选 `s4-5-candidate-22` 执行**独立定向复测**（在当前保留的原生 DeepSeek 会话 `bc3cbb2f-17df-4d71-addb-0304bd4a7391` 第 2 轮中继续执行，请在报告与签署回执中按本机实际原生会话日志如实登记 `workbuddy / deepseek-v4.1-flash / max` 及实际轮次）。本机 Run `run_1b66df764517`（Gemini 主控 `orca_session_id:97b93482-d3c7-4bb7-bfb6-e82a2278d78b` 第 4 代），`dev @ 74e36499efe26992eeb34789231b740d0a2218c2`。冻结清单 **258 项**，SHA-256 `10a00797c179daadb81df3acc00673e956c10e7f752a7260bd190c4ad0128328`（相对候选 21 仅变动 4 个文件：`api/calibration.py`、`modules/calibration.py`、`modules/project_cutover.py`、`tests/test_project_cutover.py`；`0027_project_cutover.py`、`frontend/openapi.json`（86/334/105）与 `frontend/src/api/generated.ts` 均与候选 21 逐字节一致）。领取先运行 `./scripts/collaboration.ps1 context` 和 `check`。**产品工作树、冻结副本与前序原件全程严格只读**；全部实跑与报告写入 `E:/Codex存储/KEI-Fabric-audits/scenario-library/backend-wave-13/independent-16-candidate-22/`，且**所有权威运行索引必须准确标注 `candidate=s4-5-candidate-22`、`work_package=16`**。[阶段规格](spec.md) · [候选 21 退修裁定](<E:/Codex存储/KEI-Fabric-audits/scenario-library/backend-wave-13/16-candidate-21-need-fix.json>) · [候选 22 冻结记录](<E:/Codex存储/KEI-Fabric-audits/scenario-library/backend-wave-13/16-candidate-22-freeze.json>) · [开发自检](<E:/Codex存储/KEI-Fabric-audits/scenario-library/backend-wave-13/repair-16-candidate-22/developer-handoff.md>) · [主控开发回读](<E:/Codex存储/KEI-Fabric-audits/scenario-library/backend-wave-13/16-candidate-22-developer-readback.json>)

1. **清单、精确差异与源码指纹**：
   - 始末核对 `258` 项清单在工作树、`frozen-candidate-22/source` 与本人副本三方零差异；核对相对 `frozen-candidate-21` 精确为上述 4 个文件，`0027_project_cutover.py`、`frontend/openapi.json`、`frontend/src/api/generated.ts` 逐字节不变；记录服务实际加载源码指纹并与冻结副本比对一致。
2. **隔离 PostgreSQL + 正式 HTTP 定向关闭 P1-1 与 P1-2（含候选 21 基线缺陷对照）**：
   - **P1-1 盲评投票单一权威守卫**：
     - 在 `enforce_single_writer=true` 且 `authoritative_writer="legacy"` 时，已指派盲评员提交投票返回 `409 CUTOVER_WRITER_LOCKED`（含模式与权威方）且票据未写入；同时在相同场景下以 `frozen-candidate-21` 对照复现原缺陷（错误返回 200）。
     - 切回 `authoritative_writer="scenario"`（或默认未启用独占锁）后，同一已指派盲评员投票正常 `200/201` 且回读一致；两种模式下盲评只读 `GET`、未指派拒绝、无会话与缺样本规则保持不变；并发竞争（切换先提交或并发重复投票）触发真实 `40001` 重试并得出正确结果、0 死锁。
   - **P1-2 关账可见治理待办与受保护留出采用决定隔离**：
     - 构造公开可读场景问题 + 仅含受保护留出复测（标为 `adoptable`）：
       - 留出标准冻结前：验证维护人、普通成员与只读在 `GET /issues` 与 `GET /cutover/closeout` 中均看到该问题为可见未关闭待办（同时以 `frozen-candidate-21` 对照复现原缺陷——待办被不可见的采用决定提前消除）；对可见受保护复测的编目人则按 `verified` 排除。
       - 留出标准冻结后：验证维护人与编目人按角色规则看到 `verified`（关账待办更新），普通成员与只读继续过滤该受保护复测并保持同一未关闭待办；受保护在途执行阻断仍计入汇总阻断数但不暴露明细。
   - **候选 21 签署备份兼容恢复**：恢复候选 21 签署的 `quiesced-cutover-0027.dump`（本人签署 `908c1c2f…` 及/或开发签署 `7209d121…`）验证切换、历史、视图偏好、试跑结算与双读快照回读逐字节兼容。
3. **回归、契约与既有 Portal 抽查**：
   - 运行后端定向（含 `test_project_cutover.py`）与全量 `backend/tests/`（**94/94 零跳过**，保存 JUnit XML）；校验 live OpenAPI（86/334/105）与 `frontend/openapi.json`、`frontend/src/api/generated.ts` 逐字节一致；运行 `tsc --noEmit` / lint / test / build 全退出 0。
   - 使用原生 `dsh-browser-cdp` 抽查既有 Portal 页面（桌面 1264 与窄屏 500），每张落盘 PNG 须由本人 `read_image` 实读且落盘与原生 Turn 2 入模附件 SHA-256 逐字节一致（明示工作包 16 前端界面尚未接入）。
4. **收尾与签署归档**：
   - 停清全部隔离服务与 PostgreSQL（`postmaster.pid` 为 0），保护 `127.0.0.1:8187`（PID 6956），复核 258 项清单与 HEAD 未变。在 `independent-16-candidate-22/` 写入 `report.md` 与 `independent-receipt.json`（如实登记原生会话、`workbuddy / deepseek-v4.1-flash / max`、实际轮次与全部制品 SHA-256），经本 Dispatch 的 `worker_done` 回传主控。

Placement: this machine (local), the user authorized independent DeepSeek acceptance for S4.5.
