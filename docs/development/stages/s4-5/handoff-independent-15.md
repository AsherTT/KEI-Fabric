# 工作包 15 · 候选 19 独立验收（运营与使用效果 · 分层交付）

本单对已冻结的工作包 15 候选 `s4-5-candidate-19` 执行 **DeepSeek 独立验收**（在当前保留的原生 DSH 会话 `3d254515-7159-4c59-8663-9ed62bd7b4b2` 中继续执行，`trae / deepseek-v4.1-flash / xhigh`）。本机 Run `run_1b66df764517`（Gemini 主控 `orca_session_id:97b93482-d3c7-4bb7-bfb6-e82a2278d78b`，第 4 代），`dev @ 74e36499efe26992eeb34789231b740d0a2218c2`。冻结清单 **251 项**，SHA-256 `aa62b91cedb49b7e91dc483b717c3827bbbde782e30271993fee909501dbcd8c`（相对候选 18 变动 11 个文件，含 `0026_project_operations.py`、`api/operations.py`、`modules/operations.py`、`modules/operations_metrics.py`、`test_operations.py`、`release.md` 及 OpenAPI 77/307/92）。领取先运行 `./scripts/collaboration.ps1 context` 和 `check`。**产品工作树、冻结副本与既有原件严格只读**；全部自建副本、隔离 PostgreSQL、回环服务与报告写入 `E:/Codex存储/KEI-Fabric-audits/scenario-library/backend-wave-12/independent-15-candidate-19/`，所有运行索引务必准确标注 `candidate: "s4-5-candidate-19"` 与 `work_package: 15`，收尾停清隔离进程并保护 `127.0.0.1:8187` 预览。[阶段规格](spec.md) · [开发工单](handoff-backend-15.md) · [冻结记录](<E:/Codex存储/KEI-Fabric-audits/scenario-library/backend-wave-12/15-candidate-19-freeze.json>) · [开发自检](<E:/Codex存储/KEI-Fabric-audits/scenario-library/backend-wave-12/15/developer-handoff.md>)

1. **三方清单与源码指纹核对**：核对 `frozen-candidate-19/manifest.json` 251 项在工作树、冻结副本与本人独立副本三方始末 0 差异，核对相对候选 18 恰好 11 个文件变化，核对服务进程实际加载源码指纹与冻结副本逐字节一致。
2. **项目运营总览、费用与原生计量实测**：在隔离 PostgreSQL 与本人候选 19 服务上自建双项目多角色数据，验证：
   - 按 Agent 版本、任务类型（场景）与时间窗分组返回 `passed / failed / pending / missing_evidence` 与双分母（已判分母与总分母），不将缺证混入通过或失败，每条可见运行只计入一次分母；空项目/无流量返回空聚合与 `no_traffic` 待验证状态。
   - 异常样本清单给出失败、关键退化或缺证记录及直达路径；负责人负载汇总未关闭 S4 问题单与待处理反馈候选数。
   - 费用按币种与 `actual / estimated / unknown` 分列（缺价金额为 null 绝不记零）；本机字节计量与供应方原生 `prompt_tokens / completion_tokens / total_tokens / ttft_ms` 分离呈现，未采录时明确标 `unmeasured` 而不以字节估算冒充；验证仅含计价的后续回执更新费用而不覆盖先前已采 Token/TTFT。
3. **授权只读巡检、并发与延迟能力状态**：
   - 验证项目级巡检配置（授权主体、范围、采样比例/上限、`read_only=true`）与巡检执行记录（总样本池分母、采样数、已判分母、缺证数、逐条原证据路径）；核对巡检执行前后业务表内容零改动。
   - 验证同 ID 并发幂等重放（返回同一记录，含并发竞争下无重复行与真实 `40001` 重试恢复）、同 ID 改内容返回 `409 IDEMPOTENCY_CONFLICT`；验证分层延迟能力状态（`auto_build_trigger`、`write_isolated_shadow`、`online_ab_rollout` 均为 `deferred` 并带前置条件）。
4. **样本构成变化 vs 同类质量退化、同期对照门禁与权限/留出过滤**：
   - 独立构造两组合成数据并经正式 HTTP 验证：① **样本构成变化**：各任务类型同类通过率不变但高难占比上升导致总通过率显著下降，返回同类质量效应为 0、构成变化效应准确且识别为构成变化非质量退化；② **同类质量退化**：任务占比一致但同类通过率下降，识别为同类质量退化并给出准确分层分子/分母/权重。
   - 验证 **同期对照门禁**：错峰时间窗（无同期对照）、两组共享同一运行或无流量/缺少可判覆盖时，线上推断显式保留待验证状态而不宣称线上结论成立。
   - 验证 **权限与受保护留出过滤**：只读写入巡检配置/执行/对比返回 403，非成员与跨项目读写返回 404；受保护留出在未冻结前对维护人/普通成员/只读均不进入总览分母、费用、异常、巡检与对比；校准冻结后维护人可读，普通成员与只读继续保持过滤。
5. **迁移 `0025 ↔ 0026`、停写恢复、回归契约与既有 Portal 抽查**：
   - 以候选 18（0025 构建）种入旧 S3 与 09–14 历史对象，再升级候选 19 执行 `0025 → 0026 → 0025 → 0026` 往返与停写备份（`other_clients=0`）另库恢复：验证历史对象五阶段一致可读、降级后运营路由 404、再升 0026 三张运营表为空、独立空库恢复完整找回巡检配置/执行与对比快照且 HTTP 回读与停写前逐字节一致。
   - 运行后端定向与全量 pytest（必须 **89/89 通过、零跳过**，保存 JUnit XML 与 SHA-256）；核对 live OpenAPI（77 paths / 307 schemas / 92 operations，原 85 操作与 281 schema 不变）与导出文件/`generated.ts` 一致，`tsc --noEmit` / lint / test / build 退出 0。
   - 使用原生 `dsh-browser-cdp` 抽查候选 19 既有 Portal 页面（桌面 1264 与窄屏 500），对每张落盘 PNG 亲自 `read_image` 核验落盘与入模附件 SHA-256 逐字节一致（标明工作包 15 无产品前端页面，仅经 API 验证）。
   - 收尾确认所有通过运行 HTTP/命令 0 失配 0 非零、无残留 `postmaster.pid`、`127.0.0.1:8187` 保持原进程、工作树零改动；写入 `report.md` 与 `independent-receipt.json`，经本 Dispatch 的 `worker_done` 回传主控。
