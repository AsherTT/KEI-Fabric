# 工作包 14 · 候选 17 只读技术复核（反馈回流与题本维护）

本单对已冻结且完成 DeepSeek 独立验收的工作包 14 候选 `s4-5-candidate-17` 执行**只读技术复核**。本机 Run `run_1b66df764517`（Gemini 主控 `orca_session_id:97b93482-d3c7-4bb7-bfb6-e82a2278d78b`，第 4 代），`dev @ 74e36499efe26992eeb34789231b740d0a2218c2`。冻结清单 **246 项**，SHA-256 `5deac6a467c6fa5a50841cc8dec90e9c72b187d29b60768fcdd8e4065c8a175f`（相对已放行候选 16 变动 14 个文件）。领取先运行 `./scripts/collaboration.ps1 context` 和 `check`，核实本人全新独立原生 `gpt-6.2-sol / max` 会话（必须与开发会话 `01a25008-410a-7e61-929b-b9b6b056ad2f` 独立）及本轮 Dispatch。**产品工作树、冻结副本、开发及独验签署原件均严格只读**；全部隔离实跑与报告归档写入 `E:/Codex存储/KEI-Fabric-audits/scenario-library/backend-wave-11/technical-review-14-candidate-17/`。[阶段规格](spec.md) · [开发工单](handoff-backend-14.md) · [冻结记录](<E:/Codex存储/KEI-Fabric-audits/scenario-library/backend-wave-11/14-candidate-17-freeze.json>) · [开发自检](<E:/Codex存储/KEI-Fabric-audits/scenario-library/backend-wave-11/14/developer-handoff.md>) · [独验报告](<E:/Codex存储/KEI-Fabric-audits/scenario-library/backend-wave-11/independent-14-candidate-17/report.md>) · [主控独验回读](<E:/Codex存储/KEI-Fabric-audits/scenario-library/backend-wave-11/14-candidate-17-independent-readback.json>)

1. **源码级与契约复核（14 项变更）**：通读相对候选 16 的全部 14 个变更文件（`backend/migrations/env.py`、`backend/migrations/versions/0025_case_candidates.py`、`backend/src/kei_hub/api/app.py`、`backend/src/kei_hub/api/calibration.py`、`backend/src/kei_hub/api/case_candidates.py`、`backend/src/kei_hub/modules/calibration.py`、`backend/src/kei_hub/modules/case_candidate_evidence.py`、`backend/src/kei_hub/modules/case_candidate_promotions.py`、`backend/src/kei_hub/modules/case_candidates.py`、`backend/tests/test_case_candidates.py`、`backend/tests/test_s4_0c_hardening.py`、`docs/development/release.md`、`frontend/openapi.json`、`frontend/src/api/generated.ts`），重点检查：
   - **多来源入池、去重与幂等边界**：核对报告、单运行诊断、多版本比较（含无运行槽位比较）与人工反馈的 `event_key`、`source_key` 规范化及同源去重逻辑；确认同一运行事件四路归并保留全部 `sources`、`authorization`、`submitted_by` 与证据摘要；核对同内容重放幂等、改内容冲突返回 409 `IDEMPOTENCY_CONFLICT`、以及 `REPEATABLE READ` + `40001` 重试下并发写入的唯一约束与行锁是否完备。
   - **四类归因分诊、乐观并发控制与终态锁定**：核对 `assistant_error / case_error / capture_error / environment_change` 分诊与 `held / rejected` 处置的权限角色（负责人 / 管理员）与 `expected_revision` 校验；核对 `promoted` 与 `rejected` 终态后再次分诊或处置是否可靠返回 409 且保留既有出处与决定历史。
   - **三路受控晋级与原子性**：
     - 晋级下一版题本：确认在 `evaluation_suite_versions` 新建不可变版本、旧题本与已发布旧场景版本不被修改、场景草稿修订号冲突时整个事务干净回滚且不遗留新题本版本、`provenance_path` 与 `GET /suites/{suite_id}/versions/{version_id}/case-candidates` 双向追溯一致。
     - 晋级专家校准集：确认只能登记到未冻结校准集、严格复用工作包 11 的同源/分组/留出约束、以及新增的 `GET /calibrations/{id}/samples/{sample_id}` 权限与留出可见范围校验与工作包 11 原有规则一致。
     - 晋级问题单：确认建立或复用 S4 问题单、拒绝通过项/待判项作为失败来源、且与工作包 13 的 S4 问题来源及可见范围规则一致（特别核查：含受保护留出源的反馈候选晋级为问题单或已公开候选合入受保护源后的各角色读取与状态汇总是否一致）。
   - **角色、项目与受保护留出可见范围**：核对候选列表、详情、分诊、处置、批准、题本反向溯源与 `GET /calibrations/{id}/samples/{sample_id}` 在未冻结前与校准冻结后的多角色行为（登记人 / 维护人 / 普通成员 / 只读 / 非成员 / 跨项目）；核对同编号/同事件与不可见记录冲突时是否统一返回 409 且不附加不可见字段；核查已晋级公开题本的候选后续合入受保护来源时的行为是否符合预期与规格。
   - **迁移、兼容与文档核对**：核对 `0025_case_candidates.py` 升级/降级表结构、约束、索引、OpenAPI 8 个新增操作（总计 71 paths / 281 schemas / 85 operations，原有 77 个操作契约不变）以及 `docs/development/release.md` 0025 停写与恢复说明是否准确。
2. **隔离环境定向复验（使用本人冻结副本 + 隔离 PostgreSQL）**：在 `technical-review-14-candidate-17/` 独立运行定向验证：
   - **并发、事务与边界用例实测**：在隔离 PostgreSQL 上验证并发多来源归并、并发同内容/改内容批准、草稿修订冲突整事务回滚、以及 `40001` 重试；对源码复核中发现的任何可疑边界构造独立 HTTP 测试用例验证。
   - **权限与受保护留出全路径复验**：实测 `GET /calibrations/{id}/samples/{sample_id}` 与候选正反向路由在未冻结前和冻结后的各角色返回，确认受保护记录与公开对象之间无状态或可见范围偏差。
   - **原件与迁移交叉核验**：核对 246 项冻结清单与工作树一致、独验报告及回执关键引用（含 `0024 → 0025 → 0024 → 0025` 往返与停写备份恢复）一致；如对迁移或历史回读存疑，在隔离库上补跑验证。
3. **独立裁定与归档**：按 P0/P1/P2 给出清晰可复现的技术裁定（`PASS` 或 `NEED_FIX`）；若存在任一 P0/P1 问题必须附隔离实跑复现证据。始末核对 246 项冻结清单与工作树只读未改、停止全部隔离进程并保护 `127.0.0.1:8187`。将 `report.md`、`technical-review-receipt.json`（含本人原生会话/轮次/模型与全部引用 SHA-256）及原始证据存入 `technical-review-14-candidate-17/`，经本 Dispatch 的 `worker_done` 回传主控。

Placement: this machine (local), the user authorized independent GPT technical review for this project.
