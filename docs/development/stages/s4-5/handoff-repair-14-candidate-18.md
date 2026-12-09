# 工作包 14 · 候选 18 定向修订（四路并发反馈入池稳定性）

本单针对工作包 14（反馈回流与题本维护）候选 `s4-5-candidate-17` 技术复核裁定的 **1 项 P1 阻塞问题**做最小范围定向修订，形成候选 `s4-5-candidate-18`。本机 Run `run_1b66df764517`（Gemini 主控 `orca_session_id:97b93482-d3c7-4bb7-bfb6-e82a2278d78b`，第 4 代），`dev @ 74e36499efe26992eeb34789231b740d0a2218c2`，你是本轮唯一产品写入者。领取先运行 `./scripts/collaboration.ps1 context` 和 `check`，严禁修改 `docs/collaboration/state.json`、`current-state.md`、冻结副本或既有独验/复核原件，严禁执行 Git 提交/推送，保护 `127.0.0.1:8187` 预览。全部自检产物写入 `E:/Codex存储/KEI-Fabric-audits/scenario-library/backend-wave-11/repair-14-candidate-18/`。[阶段规格](spec.md) · [原工作包工单](handoff-backend-14.md) · [退修裁定](<E:/Codex存储/KEI-Fabric-audits/scenario-library/backend-wave-11/14-candidate-17-need-fix.json>) · [候选 17 技术复核报告](<E:/Codex存储/KEI-Fabric-audits/scenario-library/backend-wave-11/technical-review-14-candidate-17/report.md>)

## 唯一修订目标（关闭 P1-1）

- **复现现象**：在真实隔离 PostgreSQL 18.6 上，同一运行事件的四路来源（报告判据、单运行诊断、版本比较、绑定该运行的人工反馈）由四位具备写入权限的项目成员经正式 HTTP 同时并发上报时，12 轮普通并发中有 9 轮（锁同步组 4/4 轮）出现其中一路返回 HTTP `503`（`{"detail":"评测记录暂不可用"}`），首次回读该候选仅含 3 条出处，需调用方重发失败请求才能补齐第 4 条。
- **定位代码**：
  - [api/experiments.py](../../../backend/src/kei_hub/api/experiments.py#L141) 中 `write_snapshot` 仅允许最多 3 次完整事务尝试（`for retries_left in (2, 1, 0):`），第 4 路并发事务在 `REPEATABLE READ` 下连续遭遇 `40001` 序列化冲突时耗尽重试并走通用 `503`。
  - [modules/case_candidates.py](../../../backend/src/kei_hub/modules/case_candidates.py#L268) 中 `submit_case_feedback` 在 `REPEATABLE READ` 快照下先执行 `insert(case_candidates)...on_conflict_do_nothing`，当并发事务先插入并提交同一 `(project_id, event_key)` 时，后续旧快照事务遇到 `identifier is None` 后立刻执行 `query.with_for_update().mappings().one()`，可能因旧快照尚未看到新插入行而触发 `NoResultFound`（同样被外层映射为 `503`）或在行锁更新 `revision` 时连环触发 `40001`。
- **修复要求**：
  - 确保同一运行事件的 **4 路（及合理多路）正常并发入池请求**在真实 PostgreSQL 并发调度与事务同步竞争下，无需客户端重试即可**首发全部返回 HTTP `201`**，最终在单个 `evaluation_case_candidates` 记录下完整保留全部 4 条 `sources`（含各自 `authorization`、`submitted_by`、证据摘要与规范化 `source_key`）。
  - 注意检查：① 处理 `on_conflict_do_nothing` 在 `REPEATABLE READ` 旧快照下看不到竞态新行时的安全重试（绝不抛出未处理的 `NoResultFound` 转 `503`）；② 评估并合理设计事务并发协调或重试预算（例如针对反馈入池采用足够重试次数及/或事务级有序协调，同时保持单次请求内证据解析快照一致性，避免不必要的死锁或无界自旋）；③ 不改变既有 0025 表结构、OpenAPI 契约（保持 71 paths / 281 schemas / 85 operations 零契约变化）及既有业务语义。
  - 完整保留所有已验证行为：同来源同内容重放幂等、同来源改内容返回 `409 IDEMPOTENCY_CONFLICT`、不可见保护记录冲突统一 `409` 且不附带额外字段、无运行空版本槽比较归并、四类归因乐观修订号 `409`、三路人工批准及并发同内容/改内容审批、受保护留出冻结前后角色过滤、以及 S3 与 09–13 历史兼容。

## 最小自检与交接门槛

1. **定向回归测试**：在 `backend/tests/test_case_candidates.py` 补充真实并发测试，在隔离 PostgreSQL 上经正式 HTTP 连续跑多轮（例如 ≥ 12 轮普通 HTTP 四路并发 + 并发锁/同步触发场景），验证**每轮四路首发全 201、单候选 4 条来源完整、0 次 503**；同时保留并发同来源同内容重放、并发改内容 `409`、无运行空版本槽归并与受保护留出过滤用例。
2. **全量与契约复核**：
   - 运行定向 pytest 与全量 `backend/tests/`（必须全通过、**零跳过**，保存 JUnit XML）。
   - 验证 live OpenAPI 与 `frontend/openapi.json`、`frontend/src/api/generated.ts` 摘要与候选 17 完全一致，运行 `tsc --noEmit` / lint / test / build 退出 0。
   - 保持候选 17 的 `0025` 停写备份回读兼容，无需新增迁移文件。
3. **归档与归还写权**：
   - 停止全部自检隔离 PostgreSQL 与服务进程，确认无 `postmaster.pid`，确认 `127.0.0.1:8187` 仍由原进程提供服务。
   - 在 `E:/Codex存储/KEI-Fabric-audits/scenario-library/backend-wave-11/repair-14-candidate-18/` 写入 `developer-handoff.md`、`verification-summary.json`、`changed-files.json`（仅记录相对候选 17 的精确改动文件清单与新 SHA-256），计算新的 246 项预期清单 SHA-256，经本 Dispatch 的 `worker_done` 归还唯一写权供主控正式冻结、交 DeepSeek 独立复测与保留独立 Sol / max 技术复核。
