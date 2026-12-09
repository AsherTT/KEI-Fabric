# 工作包 13 · 候选 16 返修（关闭 1 项 P1 + 2 项 P2）

在当前工作区 `dev @ 74e36499efe26992eeb34789231b740d0a2218c2` 基于已退修的候选 `s4-5-candidate-15`（冻结清单 SHA-256 `25810b94424a89ff06f86ac52f4347d0551c99b7d0b780e13ff3c2601405e358`）开发返修候选 **`s4-5-candidate-16`**。本轮主控为 Gemini（`orca_session_id:97b93482-d3c7-4bb7-bfb6-e82a2278d78b`，`run_1b66df764517` 第 4 代），你是本轮唯一产品写入者。领取先运行 `./scripts/collaboration.ps1 context` 和 `check`，核实本工单与本人原生 `gpt-6.2-sol / max` 新轮次。[退修裁定](<E:/Codex存储/KEI-Fabric-audits/scenario-library/backend-wave-10/13-candidate-15-need-fix.json>) · [技术复核报告](<E:/Codex存储/KEI-Fabric-audits/scenario-library/backend-wave-10/technical-review-13-candidate-15/report.md>) · [技术复核回执](<E:/Codex存储/KEI-Fabric-audits/scenario-library/backend-wave-10/technical-review-13-candidate-15/technical-review-receipt.json>)

**必须逐项关闭的三项技术裁定（最小精确改动，禁止破坏已验证通过的 0023/0024、S3 兼容、单快照并发与基准历史）**：

1. **P1-1 · S4 问题状态汇总必须按调用方授权过滤受保护复测（`scenario_issues.py` / `issues.py`）**：
   - 根因：`_view_issue` 调用共享 `issue_state(conn, row)`，仅按 `(project_id, issue_id, decision.record.choice == 'adoptable')` 聚合，未检查当前调用方对每条 `adoptable` 复测证据的访问授权；当登记人对**公开问题**用**未冻结受保护留出**提交复测并采用时，无权查看该受保护复测的普通成员读取 `GET /issues/{id}` 会看到 `state="verified"`，形成受保护采用状态信号泄露。
   - 要求：保留旧 S3 问题的 `issue_state` 行为完全兼容；对 S4 场景问题（`_view_issue`），计算 `state` 时仅统计当前 `subject` 有权查看（通过与 `_view_retest` 相同的标准/证据授权校验）的 `adoptable` 复测记录。实测构造**利用复现与修复验证**：对一个公开问题采用一条引用未冻结受保护留出的复测——冻结前登记人读该问题返回 `verified`，维护人/普通成员/只读成员读同一公开问题仍返回 `open`（且无法读取该受保护复测）；通过正式接口冻结留出后，获准角色（维护人）读该问题转为 `verified`，仍无权查看该留出的角色保持 `open`。
2. **P2-1 · 比较来源建问题须校验真实退化而非未变化失败（`scenario_issue_evidence.py`）**：
   - 根因：`_comparison_source` 仅检查 `finding.status == "failed"`，未核对同条件比较结论，导致基线槽位、改动前后均失败的 `unchanged` 项或 `incomparable` 项仍能通过比较来源开单 201。
   - 要求：比较来源（`kind="comparison"`）仅接受**候选版本槽位**（拒绝 `baseline` 槽位）中在同条件比较里判定为**实际退化**（如该题可比性非 `incomparable`，且对应 `(case_id, round, check_id)` 或该检查在比较结论中属于退化/关键退化而非 `unchanged` / `fixed` / `passed`）的项；对 `baseline`、`unchanged` 失败、`fixed`、`passed`、`incomparable` 统一返回 409 `QualityActionConflict`（未变化的历史失败仍可经 `report` 或 `diagnostic` 来源合法开单）。核对现有合法比较退化建单用例不受破坏，并新增对 `baseline`、`unchanged` 失败、`incomparable` 均返回 409 的隔离 HTTP 与单测覆盖。
3. **P2-2 · 共享复测编号冲突统一返回 409、消除存在性侧信道（`issues.py` / `scenario_issues.py`）**：
   - 根因：旧 S3 `create_retest` 与 S4 `open_scenario_retest` 共享 `(project_id, id)` 复测主键；当调用方在有效问题上 `POST /retests` 碰撞到**当前调用方无权查看的受保护 S4 复测编号**或跨形态复测编号时，现代码分别返回 `404 EvaluationNotFound`（如 `issues.py:411-412,433-434` 及 `scenario_issues.py:209-210` 触发 `_view_retest` / `find_scenario_issue` 404），与碰撞到可见复测返回 `409 EnrollmentConflict` 形成状态码差异，泄露隐藏受保护复测编号的存在性。
   - 要求：在 S3 `create_retest` 与 S4 `open_scenario_retest` 遇到 `(project_id, id)` 主键已存在时，仅当该行属于同形态、同 `issue_id`、同请求正文且当前调用方有权查看时返回幂等重放；**其余一切冲突（含跨 S3/S4 形态、跨问题、改正文、或碰撞到当前调用方无权查看的受保护复测/受保护问题）一律统一返回 409 `EnrollmentConflict`**，绝不返回 404 也绝不返回对方记录元数据。`GET /issues/{id}/retests/{retest_id}` 与 `PUT /issues/{id}/retests/{retest_id}/decision` 保持无权/不存在统一返回 404 不变。实测从 S4 入口与 S3 入口分别用受保护复测的已知编号发 `POST /retests` 均返回 409（与碰撞公开复测编号响应完全一致），且 `GET` / `PUT decision` 仍返回 404。

**验证与返单门槛**：
- 无需新建数据库迁移（保持 `0024_scenario_repair_decisions`，无需修改 `0024` 结构除非确有必要；若 OpenAPI 无结构变更确认导出摘要一致，若有则同步 `generated.ts`）。
- 在隔离 PostgreSQL、正式 HTTP 与真实本机 Worker 上实测覆盖：上述 **P1-1 冻结前后多角色状态隔离实跑**、**P2-1 比较来源真退化 201 vs `baseline`/`unchanged`/`incomparable` 409**、**P2-2 S3/S4 双入口碰撞受保护编号均 409 且 GET/PUT 仍 404**，以及既有核心回归（4 类门禁、决定只写一次与并发 40001、0023↔0024 与停写另库恢复、候选 15 已保存记录升级兼容、后端定向与全量 pytest 零跳过、OpenAPI/TS/tsc/lint/test/build）。
- 返单目录为 `E:/Codex存储/KEI-Fabric-audits/scenario-library/backend-wave-10/repair-13-candidate-16/`。交付 `developer-handoff.md`、`verification-summary.json`、`changed-files.json`（相对候选 15）、命令与退出码、原始 HTTP 证据（省略密码正文）与 JUnit XML，通过本 Dispatch 的 `worker_done` 返还唯一写权。如实填写 `work_package=13`、`candidate=s4-5-candidate-16` 与 `role=developer_self_check`；勿改动 `docs/collaboration/state.json`、`current-state.md` 与 `8187` 人工预览。

Placement: this machine (local), the user authorized targeted backend repair in this workspace.
