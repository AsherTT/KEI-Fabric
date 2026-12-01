# S3 s3-close-candidate-03 Standards 轴审查报告

- 分支：独立审查子代理 `std-review`（与 Spec 轴并行、互不污染上下文）
- 模型：`deepseek-v4.1-flash`；主会话 DSH 原生会话 `c1170989-481c-4dba-89a9-5a7e59c618d8`，Orca 终端 `term_1913ed68-0904-40d6-8051-da4359dd88ef`
- 候选：`s3-close-candidate-03`，`dev`，HEAD `e9f9336e28f48e7485baeb99d826cffd80f83c3f`
- 清单 SHA-256：`eb6c1d92b5b70f17da9c53fd78ecfd9bc13391d63d732677d370de74fd455c61`（139 成员，审查前后一致）
- 全阶段差异：`s2-to-s3-candidate-03.diff`（47 个文件块 / 466742 字节）；本轮增量：`candidate-02-to-03.diff`（8 路径）
- 范围清单：`review-scope.json`（48 条 changed_files + 8 条 followup_changes）
- 只读：未修改任何源码、测试、spec.md 或 state.json

## 审查依据（Standards 来源）

`AGENTS.md`、`docs/collaboration/roles-and-workflow.md`、`docs/collaboration/templates/code-review.md`、`docs/development/stages/coordination-continuation-20261129.md`、`backend/pyproject.toml`（`[tool.ruff] target-version="py312"`、`line-length=100`）、`frontend/package.json`（`tsc --noEmit && vite build`、`oxlint src tests`），加 `.agents/skills/code-review/SKILL.md` 的 smell baseline 全文（Mysterious Name / Duplicated Code / Feature Envy / Data Clumps / Primitive Obsession / Repeated Switches / Shotgun Surgery / Divergent Change / Speculative Generality / Message Chains / Middle Man / Refused Bequest）。

固定点说明：本阶段为**未提交候选**，HEAD 与固定点一致，按冻结差异审查，未做三点 `git diff`（模板「未提交代码验收」的项目适配）。

## 明确违规（硬性）

| 严重性 | 类型 | 文件与行号 | 标准出处 | 发现与影响 |
| --- | --- | --- | --- | --- |
| 低 | 明确违规（仅记录） | `backend/src/kei_hub/modules/experiment_comparison.py:159` | `backend/pyproject.toml` `[tool.ruff] line-length = 100` | `def judge_case(case: EvaluationCase, method: str \| None, attempt: OutputAttempt \| None) -> CaseJudgment:` 共 104 字符，超过记录的 100。**但 ruff 默认规则集未启用 E501**，仓库既有 8 处同类超长行，不构成 CI 失败，仅记录备查。 |

已复核**不**构成违规：
- `AGENTS.md` 第 3/6 条、`roles-and-workflow.md` 小阶段 2/4、`templates/handoff.md` 的流程改写与 `coordination-continuation-20261129.md`「独立验收和 Codex 技术复核均通过后…接着执行授权范围内已明确的下一小步」一致，非越权改写。
- 新增 `frontend/prototypes/s3-retest.html` 具备 normal / empty / retry / missing / failed 五态与 1030 / 840 / 540 三档窄屏，符合 `AGENTS.md` 第 4 条「先交可操作原型和正常、失败、窄屏状态」。
- `Quality.tsx` 的 `conflictMessages` **键**仍为后端中文原文（`api/experiments.py:82`、`issues.py:175/272/274/281/419`），本轮只改值。这是**有意设计**：键必须与后端 `detail` 逐字匹配才能映射，改为「旧术语残留」是误判；真正的维护风险见判断项 3。

## 判断项（possible smell，均为 judgement call）

| # | 严重性 | smell / 类型 | 位置 | 发现 |
| --- | --- | --- | --- | --- |
| 1 | 中 | possible Duplicated Code / Shotgun Surgery | `verifier.py:214-226` | 内联 `permitted_projects(subject).where(projects.c.id == project_id).exists()`，与既有 `experiments.py:236-237 _can_access`、`run_queue.py:155-156 _can_read` 逐字同构；权限规则变更需改三处。 |
| 2 | 中 | possible Divergent Change | `issues.py`（427 行） | 单文件同时承担登记（L181）、复测冻结（L262）、两题评分（L219）、决策快照（L399）、workflow 聚合（L359）五种变化理由。 |
| 3 | 中 | possible Primitive Obsession / Repeated Switches | `shared.tsx:117`、`Quality.tsx:82-90` | `Status` 用字符串白名单定色，本轮两次追加（已加「仍未通过」「暂缓」「可采纳」）；`conflictMessages` 直接拿后端中文原句当 409 分派键，后端改文案即静默回落通用提示，无编译期约束。 |
| 4 | 低 | possible Duplicated Code | `verifier.py:206-213`、`issues.py:249-259` | 行→视图重建两套写法：前者 `_view`，后者 `**{k: row[k] for k in X.model_fields}`，而 `run_queue.py:151-152 _run_view` 用 `model_validate`。 |
| 5 | 低 | possible Mysterious Name | `CaseWorkflow.tsx:18`、`AttemptEvidence.tsx:6` | `findCause = '找原因'` 是文案常量却当步骤名，同屏渲染「开始找原因」「找原因并复测」；`node: '处理'` 语义空泛。 |
| 6 | 低 | possible Data Clumps | `attempt_evidence.py:36-42` | 已封装 `AttemptReference`，但 `verifier.py:290-292`、`issues.py:359-361`、`experiment_comparison.py:108` 仍传裸 `project_id/experiment_id/version_id/case_id`。 |
| 7 | 低 | possible Duplicated Code（UI） | 8 处 | `<details className="record-details"><summary>技术记录</summary>` 手写在 `ProjectExperiments.tsx:144,164,213`、`ProjectRegistry.tsx:101`、`RunHistory.tsx:49`、`RetestResults.tsx:185`、`AttemptEvidence.tsx:39`、`CaseWorkflow.tsx:85`。 |
| 8 | 低 | possible Speculative Generality | `attempt_evidence.py:80-84` + `AttemptEvidence.tsx:31` | `damaged` 分支仅测试手工改 sha256 可触发，前端仍为其保留 UI 分支。 |
| 9 | 低 | possible Middle Man | `run_worker.py:15-19` | 无 run 时直接 `return execute_diagnosis_once(engine)`，两条队列串进一个入口，函数名与职责不符。 |
| 10 | 低 | 风格判断：治理角色命名三套 | `AGENTS.md:7`、`roles-and-workflow.md:10`、`templates/handoff.md:46` | 同 diff 内出现「GPT 开发及技术复核」「Codex 收到报告后」「GPT（Codex）」三种称呼。 |
| 11 | 低 | 风格判断：端点声明不一致 | `api/experiments.py:220` | 新增 `read_case_workflow` 未写 `response_model=`，而同文件 11 个端点与 `api/runs.py` 均显式声明。 |

## 工具已强制检查，不重复报告

实跑 `ruff check src tests` → **All checks passed!**；`tsc --noEmit` → exit 0；`oxlint src tests` → **0 error / 1 warning**（`Quality.tsx:44` 正则多余转义，既有且非本 diff 引入）。导入排序/未用导入（F/E 规则）、`openapi.json` 与 `generated.ts`（`npm run generate:api` 生成物，`scripts/frontend.ps1` 校验哈希）、`vite build` 产物、migrations 与 ORM 表定义的重复列声明（仓库既定模式）均不计。

## 分轴结论

- **Standards：通过（附 1 条仅记录的低级违规）**。明确违规 1 条（低级、工具未强制、不阻塞），判断项 11 条（中 3、低 8）。
- 本轴最严重问题：权限 helper 三处重复（可能 Shotgun Surgery）与 `issues.py` 单文件五职责（可能 Divergent Change）。
- 限制：本子代理未跑 pytest / Playwright（需隔离 PostgreSQL 与浏览器，由主验收实跑）；未做三点 git diff（HEAD 与固定点一致）。
- 证据：拆分差异 `E:\Codex存储\KEI-Fabric-audits\s2-b\s3-portal-api\s3-close\readability-layout\followup-review\independent-deepseek-c03\review\diff-split\`（47 个文件块）。
