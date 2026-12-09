# 工作包 13 · 候选 16 常规业务逻辑修订

在当前工作区 `dev @ 74e36499efe26992eeb34789231b740d0a2218c2` 基于已冻结的候选 `s4-5-candidate-15`（240 项，清单 SHA-256 `25810b94424a89ff06f86ac52f4347d0551c99b7d0b780e13ff3c2601405e358`）完成候选 **`s4-5-candidate-16`** 的三项后端业务规则修订与测试自检。本轮主控为 Gemini（`orca_session_id:97b93482-d3c7-4bb7-bfb6-e82a2278d78b`，`run_1b66df764517` 第 4 代），你是本轮唯一产品写入者。领取先运行 `./scripts/collaboration.ps1 context` 和 `check`，核实本工单与本人原生 `gpt-6.2-sol / max` 首轮身份。[阶段规格](spec.md) · [工作包 13 业务工单](handoff-backend-13.md) · [候选 15 冻结记录](<E:/Codex存储/KEI-Fabric-audits/scenario-library/backend-wave-10/13-candidate-15-freeze.json>)

## 三项精确业务修订范围

1. **S4 问题状态按当前成员可读复测汇总（`backend/src/kei_hub/modules/scenario_issues.py`、`backend/src/kei_hub/modules/issues.py`）**
   - 现状：`_view_issue` 直接调用共享函数 `issue_state(conn, row)`，只要 `(project_id, issue_id)` 存在任意 `decision.record.choice == "adoptable"` 的复测行即返回 `"verified"`，未按当前调用方 `subject` 对复测标准与证据的读取权限做过滤。
   - 要求：保持旧 S3 问题的 `issue_state` 行为完全兼容；对 S4 场景问题（`_view_issue`），计算 `state` 时仅统计当前 `subject` 可正常通过 `_view_retest` 读取校验的 `adoptable` 复测（`_view_retest` 抛出 `EvaluationNotFound` 时跳过该条复测，不计入当前主体的 `verified` 状态）。
   - 实测：对公开 S4 问题提交并采用一条引用未冻结留出样本的复测——冻结前登记人读取该问题返回 `verified`，维护人、普通成员与只读成员读取同一公开问题均返回 `open`（且无法读取该复测）；通过正式校准接口冻结后，获准维护人读取该问题转为 `verified`，仍无权查看该留出复测的只读成员保持 `open`。

2. **比较来源建单校验候选版本真实退化（`backend/src/kei_hub/modules/scenario_issue_evidence.py`）**
   - 现状：`_comparison_source` 仅判断 `finding.status != "failed"`，未核对同条件比较的对比结论，因此选择 `baseline` 槽位、改动前后均失败（`unchanged`）或 `incomparable` 的用例仍返回 HTTP 201。
   - 要求：对 `kind == "comparison"` 来源，要求 `ref.variant_id` 必须指向候选版本槽位（拒绝 `baseline` 槽位），对应题目的比较可比性不得为 `incomparable`，且所选 `(case_id, round, check_id)` 在该候选版本的比较结论中属于实际退化项（按 `scenario_comparison_results.py` / `scenario_comparisons.py` 的比较结果定义，排除 `unchanged`、`fixed`、`passed`）；不满足时统一抛出 `QualityActionConflict`（HTTP 409）。未变化的失败项仍可通过 `report` 或 `diagnostic` 来源正常建单。
   - 实测：合法比较退化建单保持 201；`baseline` 槽位、改动前后均失败的 `unchanged` 项以及 `incomparable` 比较均返回 409。

3. **S3 与 S4 复测创建接口对已存在复测 ID 统一返回 409（`backend/src/kei_hub/modules/issues.py`、`backend/src/kei_hub/modules/scenario_issues.py`）**
   - 现状：`retests` 表主键为 `(project_id, id)`。当前 `create_retest`（S3）遇到已存在的 S4 复测行时抛出 `EvaluationNotFound`（404），`open_scenario_retest`（S4）遇到当前主体无权查看的已有复测行时也抛出 `EvaluationNotFound`（404），与遇到可见冲突返回 `EnrollmentConflict`（409）不一致。
   - 要求：在 S3 `create_retest` 与 S4 `open_scenario_retest` 中，当 `(project_id, id)` 已存在时，仅当该记录与本次请求形态一致、`issue_id` 一致、请求内容一致且当前主体有权查看该记录时返回幂等重放；其余所有已存在冲突（跨 S3/S4 形态、跨问题、请求体不同、或当前主体无权查看已有记录）一律统一抛出 `EnrollmentConflict`（HTTP 409），且不返回已有记录的任何字段。`GET /issues/{id}/retests/{retest_id}` 与 `PUT /issues/{id}/retests/{retest_id}/decision` 保持原有无权或不存在统一返回 404 不变。
   - 实测：分别从 S4 `POST /retests` 与 S3 `POST /retests` 提交已被其他受保护 S4 复测占用的编号，均返回 HTTP 409（与提交公开复测编号一致）；对同一编号执行 `GET` 与 `PUT decision` 仍返回 404。

## 自检、回归与返单要求

- 保持 `0024_scenario_repair_decisions` 迁移不变（如未改契约结构则确认重新导出 `frontend/openapi.json` 与 `frontend/src/api/generated.ts` 摘要一致；如有变更则同步生成）。
- 在隔离 PostgreSQL、正式 HTTP 与本机 Worker 上实测覆盖：上述 3 项修订的全部正反用例、既有四类采用门禁、决定只写一次与并发 40001、0023↔0024 迁移及停写另库恢复、候选 15 归档数据回读兼容、后端定向与全量 pytest（零跳过）、OpenAPI/TS、`tsc --noEmit`、前端 lint / test / build。
- 返单目录：`E:/Codex存储/KEI-Fabric-audits/scenario-library/backend-wave-10/repair-13-candidate-16/`。提交 `developer-handoff.md`、`verification-summary.json`、`changed-files.json`（相对候选 15）、命令与退出码、原始 HTTP 证据（省略注册密码正文）与 JUnit XML，通过本 Dispatch 的 `worker_done` 返还唯一写权。如实填写 `work_package=13`、`candidate=s4-5-candidate-16` 与 `role=developer_self_check`；保护 `127.0.0.1:8187`（PID 6956）与既有未提交改动，勿改动 `docs/collaboration/state.json` 与 `current-state.md`。

Placement: this machine (local), the user authorized targeted backend revision in this workspace.
