# S3 s3-close-candidate-03 Spec 轴审查报告

- 分支：独立审查子代理 `spec-review`（与 Standards 轴并行、互不污染上下文）
- 模型：`deepseek-v4.1-flash`；主会话 DSH 原生会话 `c1170989-481c-4dba-89a9-5a7e59c618d8`，Orca 终端 `term_1913ed68-0904-40d6-8051-da4359dd88ef`
- 候选：`s3-close-candidate-03`，`dev`，HEAD `e9f9336e28f48e7485baeb99d826cffd80f83c3f`
- 清单 SHA-256：`eb6c1d92b5b70f17da9c53fd78ecfd9bc13391d63d732677d370de74fd455c61`（139 成员）
- 只读：未修改任何源码、测试、spec.md 或 state.json

## Spec 来源（逐份实读）

`docs/development/stages/s3-close/spec.md`（整阶段，SHA-256 `7b08bd2a…a0fb`）、`s3-a/spec.md`、`s3-diagnosis/spec.md`、`s3-retest/spec.md`、`s3-portal/spec.md`、`s3-portal-api/spec.md`，以及本轮交接 `handoff-readability-layout-candidate-03.md`。

## 一、缺失或部分实现

| 严重性 | 类型 | Spec 原句与位置 | 文件与行号 | 发现、影响与证据 |
| --- | --- | --- | --- | --- |
| 中 | 部分实现 | S3.2「从 S3.1 的 0005 迁移可升级并回读原实验、证据和**运行记录**」（`s3-diagnosis/spec.md` upgrade-and-worker） | `backend/tests/test_experiment_comparison.py:228-275` | 迁移测试覆盖 0003→0004→0005→0006→head，但 0005→0006 只断言 `GET` 证据回读（L247）、`read(client, PAIR_ID)` 比较结果（L255）与 legacy `freeze`（L256）；**全文无迁移后 `/runs`、`RunRecord` 的回读断言**（`grep "runs|RunRecord|run_queue"` 仅命中 L19 的 import）。「迁移后回读运行记录」这一项未落实。 |
| 中 | 部分实现 | S3.3「原来通过的一道对照题」/ S3.5「原先通过…的对照题」 | `backend/src/kei_hub/modules/issues.py:275-281`；`frontend/src/features/portal/CaseWorkflow.tsx:136-140` | 后端只校验 `control.status != "passed"`（**candidate** 状态），未校验 baseline 也通过；前端同样只按 `item.candidate.status === 'passed'` 过滤。因此「改动前未通过、改动后通过（由错变对）」的题可以当对照题，"原来通过"被弱化为"现在通过"。测试 `test_experiment_comparison.py:692` 只验证 `expense`（由对变错）被拒，未覆盖此边界。 |
| 中 | 部分实现 | S3.2「复验上限为 0 或 1…预算为 0 时保留已知结论，标记预算耗尽」 | `backend/src/kei_hub/modules/verifier.py:78-90`；`frontend/src/features/portal/CaseWorkflow.tsx:186-188` | 后端 `max_rechecks` 支持 0 且 `_verification_route` 能走 `budget_exhausted`；但 Portal 唯一入口硬编码 `max_rechecks: 1`，界面无法提交 0 预算诊断。规格允许的 0 分支在正式 Portal 路径不可达（仅后端单元可达）。 |
| 低 | 部分实现 | S3.2「证据缺失、损坏或无失败步骤时保留原判并降为证据不足」 | `backend/src/kei_hub/modules/verifier.py:145-174` | 证据可用但**无失败步骤**时 `evidence_status` 仍返回 `"available"`（L150），仅 `finding` 降为 `insufficient_evidence`。前端 `CaseWorkflow.tsx:46-50` 会同时显示「有运行记录 · 与原结果一致」与「现有记录无法确定哪一步出错」，与「降为证据不足」的单一口径不一致。 |

## 二、范围蔓延（diff 里 Spec 没要求的）

| 严重性 | 类型 | 位置 | 发现 |
| --- | --- | --- | --- |
| 中 | 范围蔓延 | 全阶段差异中 `--- before/docs/development/stages/s2-close/spec.md` / `+++ /dev/null` | **删除 S2 结项规格**。S3 整阶段规格明确「以已人工审查的 S2 `s2-close-candidate-01` 为比较基线」，删除基线规格没有任何必测项要求支持，且损害可追溯性。 |
| 低 | 范围蔓延 | `00_AGENTS.md.diff`、`15_docs_collaboration_roles-and-workflow.md.diff`、`16_…skills-lock.json.diff`、`17_…skills.md.diff`、`18_…templates/handoff.md.diff` | 协作治理文件在 S3 期间被改写。S3.1–S3.5 均未要求改角色/技能流程；虽与 `coordination-continuation-20261129.md` 一致，但属本阶段范围外。 |
| 低 | 范围蔓延 | `26_frontend_src_features_home_presentation.ts.diff`、`31_…Portal.tsx.diff` | 首页与全站文案重写（`'回归检测'→'检查答题变化'`、`REGRESSION→BEFORE / AFTER`、移除 `v1.0`/`RUN-1048` 等技术标识）。S3-close 只要求「保留首页」，本轮交接只要求修文案，首页 presentational 常量改写超出交接列举的 8 条补修路径。 |

## 三、看似实现但实现有误

| 严重性 | 类型 | Spec 原句 | 文件与行号 | 发现 |
| --- | --- | --- | --- | --- |
| 中 | 实现错误 | S3.3「复测生成新的实验 ID，并**留存原输出和修复构建的引用**」 | `backend/src/kei_hub/modules/issues.py:296-314`；`frontend/.../RetestResults.tsx:175` | 新实验只 `save_attempt` 原错题与对照题两题，其余题在 `compare_experiment` 中为 `unjudged`。`RetestResults` 直接用 `results.assessment` 渲染「可采纳」，页面对「这次复测试验其余题仍缺测」没有任何提示，与 S3.3「两题缺测时待判断」的意图容易被读成"整体已完整"。 |
| 低 | 实现错误 | S3.2「预算为 1 时，在同一份已保存输出上执行一次冻结规则并记录实际结果」 | `backend/src/kei_hub/modules/verifier.py:196-206` `_replay_rule` | 只在内存中对 `snapshot.comparison.candidate.attempt` 重新 `judge_case`，**不落库、不更新原判定**。规格说「记录实际结果」，实现只写进报告的 `verification.observed_status`，未与该次尝试的正式判定建立可回读绑定。属口径争议，建议在复核时确认。 |

## 四、逐必测 ID 覆盖（19 项）

| 必测 ID | 判定 |
| --- | --- |
| attempt-scope（S3.1） | 覆盖 |
| evidence-readback（S3.1） | 覆盖 |
| portal-evidence（S3.1） | 覆盖 |
| diagnosis-scope（S3.2） | 覆盖 |
| evidence-grounding（S3.2） | **部分** |
| bounded-verification（S3.2） | **部分** |
| upgrade-and-worker（S3.2） | **部分** |
| issue-origin（S3.3） | 覆盖 |
| retest-binding（S3.3） | **部分** |
| retest-decision（S3.3） | 覆盖 |
| upgrade-regression（S3.3） | 覆盖 |
| prototype-origin（S3.4） | 覆盖 |
| prototype-retest（S3.4） | 覆盖 |
| prototype-decision（S3.4） | 覆盖 |
| prototype-recovery（S3.4） | 覆盖 |
| portal-issue（S3.5） | 覆盖 |
| portal-retest（S3.5） | 覆盖 |
| portal-decision（S3.5） | 覆盖 |
| portal-regression（S3.5） | 覆盖 |

另：S3-close 整阶段三项必测（`full-suite` / `standards-review` / `spec-review`）由本轮独立验收主报告覆盖，不在本轴重复。

## 五、本轴对「可见系统文案 vs 保存的记录名称 vs 技术键」的区分

- **可见系统文案（本轮要求改写）**：`Home.tsx:79`「同一套四道题」、`Home.tsx:263`「一道题的三份记录 / 从原文到评分」、`AssetViews.tsx:25`「4 道题 / 暂无题目」、`AssetViews.tsx:33`「题目编号 / 评分规则」、`CaseWorkflow.tsx:221`「这道题不存在或你没有访问权限」、`shared.tsx:39-40`「答题结果 / 题目与字段 / 资料与记录」。**在 1440 与 390 原生浏览器实测中，8 个页面/视图的「用例 / 样本字段 / 数据血缘 / 回归实验 / 基准版 / 候选版 / 候选回答 / 基准回答 / 新增退化 / 保持通过」逐词扫描均为 0 命中**（见主报告第 3 节）。候选 02 报告的 5 处「用例」残留已全部清除。
- **保存的记录名称（本轮新增，须保留原义）**：`recordLabels.ts` 的 `registeredVersionLabels` 用「Agent 名 · 版本用途 · 环境名」拼接，测试中的 `隔离本地测试（第 3 条）` 即实际渲染值；`distinctRecordLabels` 的「（第 N 条）」是**同名消歧**，随列表顺序变化，不承诺稳定标识。
- **技术键（不得被展示名污染）**：`<option value={version.id}>`、`<option value={item.id}>`、路由 `href` 中的 experiment/case/version id 全部保持技术 ID。浏览器实测 `toHaveValue('v3')` 与刷新后判定回读均正确；「改动对比」页浏览器标题已显示实际评测集名称 `财报问答 · 长文和多道题 · 改动对比 | KEI Fabric`，不再固定为「改动对比 | KEI Fabric」。

## 六、结论

**Spec 未通过（需复核口径）**：缺失/部分实现 4 条（中 3、低 1）、范围蔓延 3 条（中 1、低 2）、实现错误 2 条（中 1、低 1）。

其中 `retest-binding`（对照题只校验 candidate 通过）与 `upgrade-and-worker`（迁移后未断言运行记录回读）是本轴最值得在 Codex 复核时定口径的两条；`bounded-verification` 的 0 预算、`evidence-grounding` 的 available+insufficient 双口径、以及删除 S2 结项规格，建议作为提交前处理项。

- 限制：本子代理未跑测试套件（由主验收实跑），未做三点 git diff（HEAD 与固定点一致）。
- 证据：拆分差异 `E:\Codex存储\KEI-Fabric-audits\s2-b\s3-portal-api\s3-close\readability-layout\followup-review\independent-deepseek-c03\review\diff-split\`。
