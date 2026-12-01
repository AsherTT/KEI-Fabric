# S2 s2-close-candidate-01 整阶段独立验收报告（DSH 原生会话 · DeepSeek）

请求号 `d6dd5f88-4b4d-52e9-8a8f-ab7a299fb7ef`。阶段 S2（整阶段版本回归），候选 `s2-close-candidate-01`。

## 执行身份与对象

- 实际执行者：DeepSeek，原生 DSH 会话 `session-a1a07f28-e53d-4ad8-af32-07044e643fa3`（宿主 `DSH_SESSION_ID` 实测）；provider **`trae`**，模型 **`deepseek-v4.1-flash`**
- 双轴审查分支：`standards-review`、`spec-review`（同一原生会话内的独立子代理，均为 `deepseek-v4.1-flash`）
- 接收方 Codex 会话：`01a21d2f-08af-72b2-a702-26f3a12b6e41`（请求登记值）
- 账本：revision **56**，分支 `dev`，基线/合并基点/HEAD 均为 `e9f9336e28f48e7485baeb99d826cffd80f83c3f`；验收前后 `context` 与 `check` 均 **passed revision=56**
- 候选：`docs/development/stages/s2-close/evidence/s2-close-candidate-01.json`，SHA-256 `2cdc271767ae74978a988994756ef80b7e0251ff6d2b12a88cff7e5613ff8768`，**127 成员**
- Spec `3e0272e2…ef39` / 交接 `5b4de748…ece2`，与请求登记逐字一致

**候选三方一致**：127 成员逐文件 SHA-256 **全部匹配**；E 盘冻结副本 `KEI-Fabric-audits/s2-b/s2-close/s2-close-candidate-01/manifest.json` 同哈希；与已验收的 S2.2 候选 `546d4c54…` 相比，仅 Spec 路径由 `s2-b/spec.md` 换成 `s2-close/spec.md`，**产品文件零漂移**。

**对照清单一致**：`review-scope.json` 记录 19 个变更文件，逐个比对工作区 SHA-256 全部相符；冻结差异 `s2-comparison.diff` 实测 SHA-256 `c934244f1aa1d3ea16ecfb88a463b2a54eda5d8dfe591390d2cf6e990c337a5c`，与 scope 登记一致。

---

## 三项验收结果

### full-suite — pass

**检查套件（全部 exit 0）**

| 检查 | 结果 |
| --- | --- |
| `scripts/backend.ps1 check` | exit 0：Ruff `All checks passed`；pytest `5 passed, 3 skipped`；协作套件 `Ran 37 tests OK`；预检 `Ran 10 tests OK` |
| `scripts/frontend.ps1 check` | exit 0：oxlint 1 warning / 0 error；单测 1 通过；OpenAPI 类型一致；`tsc --noEmit` + `vite build` 通过 |
| `scripts/skills.py check` | exit 0：`45 skills, 734 files verified` |
| `node --test scripts/collaboration/test_dispatch_review.mjs` | exit 0：`tests 3 / pass 3 / fail 0` |

**隔离 PostgreSQL 全量实跑**（`verify-comparison.py`，端口 57612/57613）：

`result.json` = `{"postgresql": "18.6", "backend_postgresql": "passed", "browser": "passed"}`；`postflight.json` = `postgres_stopped: true`、`isolated_data_removed: true`。

- 后端 8/8 通过，覆盖登记、队列、题本、实验与双版本比较；日志三处 `No new upgrade operations detected`（Alembic 无漂移）
- 浏览器 11/11 通过（57.1s），含首页、项目登记、本地运行、运行历史、动效、390px 与 S2.2 全场景

**原生 DSH 浏览器实跑**（`dsh-browser-cdp`，隔离 serve 端口 58288，1440×900 与 390×844）：

| Spec 要求 | 实测 |
| --- | --- |
| 项目目录至回归实验 | 资产目录 → `s2-comparison` → 「回归实验」→ 实验列表 → 单实验，点击链路全程可用 |
| 两版各 3/4 | `基准通过 3 / 4`、`候选通过 3 / 4` |
| 关键退化、修复 | `判定变化 退化 1 修复 1 关键退化 1`；筛「关键退化」后仅剩收入题 1 行 |
| 来源快照 | `来源快照 finance-summary · 2026-q3 第 2 页`，摘录 SHA-256 `33144dc1…fed076` |
| 样本字段 | 7 个字段定义与示例值（含结构化 `source` 引用） |
| 血缘 | `2 个上游 · 2 个下游`，节点详情可回到样本字段 |
| 超时 0/4 → 1/4 | 提交前 `候选通过 0 / 4`、`已判 0 · 未判 4`；提交 `outputs/v2/income/3` 后刷新为 `1 / 4`、`已判 1 · 未判 3`，收入行显示「尝试 3」 |
| 匿名 | 显示「请先验证本地操作者身份」+「验证身份」，不泄露实验标题 |
| 无权限 | 私有项目显示「实验不存在或无权访问。」 |
| 读失败恢复 | 阻断比较接口 → 「实验比较暂不可用。」+「重试读取」→ 恢复后回到 3/4 |
| 390px 键盘焦点 | `scrollWidth = clientWidth = 390`（首页同）；聚焦用例 → Enter 打开单题证据 → Escape 关闭并把焦点归还给原用例链接 |

**网络与控制台**（Playwright `browser-observations.json`）：`pageErrors` 为空；`consoleErrors` 仅三条资源状态（403 / 503 / 404），均为被测失败路径本身；网络记录含 503 → 200 的恢复序列与私有项目 404。

### standards-review — pass（含 1 项中度硬性、2 项低度硬性、5 项判断题）

独立分支按 `AGENTS.md`、`roles-and-workflow.md`、`templates/code-review.md`、ruff `line-length=100` 与既有 `api/runs.py`/`modules/run_queue.py`/`modules/projects.py` 约定审查同一冻结差异。

- **中度（硬性，流程）**：`ProjectExperiments.tsx` 新增 214 行 Portal 关键布局，交接与 Spec 均无「用户已确认原型」记录。证据缺口在交接文档，不在代码。
- **低度（硬性，一致性）**：`api/experiments.py:95/114/140` 三个端点未写 `response_model=`，与 `api/runs.py` 既有风格不一致（OpenAPI 仍正确生成）。
- **判断题 5 条**：`MissingReason`/`UnjudgedReason` 重复字面量；`_refusal` 命名与实现不符（实为 NFKC + 空白折叠）；`_can_access`/`_can_read` 双份权限判定；`SampleFields` 的 `string[][]` 与泛型化现场改造对象；`Quality.tsx` 原型/真实两路径在同一函数内三元分叉。
- 未发现行宽越界；ruff 已强制项未重复报告。

**我的复核**：`ProjectExperiments.tsx` 实测 214 行、`api/experiments.py` 实测仅 4 处 `response_model`（54/67/81/103 行，其余三处确未写）、`MissingReason`/`UnjudgedReason` 字面量逐字相符、`_can_access` 与 `_can_read` 逐字同构——三条硬性发现均属实。

### spec-review — pass（含 2 项缺失、3 项 scope creep、3 项实现方式问题）

独立分支对照 S2 整阶段、S2.1、S2.2 三份 Spec 审查同一差异。

- **缺失**：① `EvaluationCase.source` 可选，与 S2.1「拒绝…缺规则或来源引用」不符，`test_experiments.py` 明确断言无 source 被接受；② `list_experiments` 不校验 `manifest_sha256`，损坏清单在目录页静默通过。
- **Scope creep**：新增 `GET /experiments` 列表端点与 `ExperimentSummary`；新增 `/portal/projects/{p}/experiments` 路由页；`AssetViews`/`Portal` 的抽取与文案调整。
- **实现方式**：① `_change` 把 `unjudged` 一律视为 `unjudged`，于是「基准通过 → 候选超时」不计入 `regressions`/`critical_regressions`，整版超时呈现为零退化；② `_transaction` 把 `SQLAlchemyError` 一并映射 503；③ `_judge` 对回答侧不可解析一律记 `failed`。

**我的复核与判断**：

- 发现 ② 属实——`list_experiments` 直接读 `manifest` 派生列，不调 `_manifest_digest`，而 `get_experiment`（394 行）与 `compare_experiment` 会校验。**但这不违反 S2.2 必测**：S2.2 只要求「冻结清单与来源摘要可读」，且 `GET /experiments/{id}` 与比较接口在摘要不符时确实 503（我在 S2.2 验收中实测过）。判为**可改进项**而非阻塞缺陷。
- 发现 ① 需要区分语境：S2.1 的「缺来源引用」针对 `sources` 数组中的来源条目；`case.source` 是**用例到来源的绑定**，拒答题（`refusal`）本就没有页码来源，`test_experiment_comparison.py:100` 也只给 amount/citation 题绑定 source。因此我判为**规格措辞歧义**，不是实现缺陷——但建议在 S2.1 Spec 中写明拒答题豁免。
- 实现方式 ① 属实且**符合 S2.2 原文**：S2.2 只要求「两版均 3/4 时仍列出一条关键退化和一条修复」，未规定「通过 → 未判」要计为退化。`test_experiment_comparison.py:278` 的 `regressions == fixes == 0` 是刻意的语义选择。判为**设计取舍**，建议在 Spec 中显式化。
- 实现方式 ②③ 属实但影响面小：`add_record` 的冲突路径抛 `EnrollmentConflict`（已被 409 捕获），`SQLAlchemyError` 兜底只在真实数据库故障时触发。

---

## 观察（非阻塞）

1. `oxlint` 仍报 1 条 warning（`Quality.tsx` 正则多余转义），自 S2.2 起未清理。
2. 双轴审查发现「未确认原型」的流程缺口，建议在交接文档补一句原型确认记录，或明确该页沿用已批准布局的哪一部分。
3. `review-scope.json` 与 `comparison-raw-checkout-bytes/` 两份差异并存（161914 vs 189508 字节），差异来自 checkout 行尾；`checkout_line_endings_only` 已声明两个文件。属正常，记录备查。
4. 本轮起停 2 次隔离 PostgreSQL 18.6（full-suite 57612、serve 58288），均避开保留端口，结束后全部停机且数据目录删除；48 位随机口令扫描**无命中**。

---

## 结论

- `full-suite`：**通过**。四项检查套件 exit 0，隔离 PostgreSQL 全量实跑 passed，原生浏览器覆盖 Spec 列出的全部 Portal 路径与失败恢复，网络/控制台/截图/停机记录齐备。
- `standards-review`：**通过**。1 项中度硬性发现属交接文档证据缺口，2 项低度一致性偏差与 5 项判断题不阻塞；我的复核确认全部属实。
- `spec-review`：**通过**。3 项实现方式问题经复核为设计取舍或影响面小的边界，2 项缺失中 1 项为 Spec 措辞歧义、1 项为可改进项；无阻塞缺陷。
- 建议在提交前处理：清理 oxlint warning、补原型确认记录、在 S2.1/S2.2 Spec 中显式化「拒答题豁免来源」与「通过→未判不计退化」两条语义。

## 证据

- 隔离实跑与检查：`E:\Codex存储\KEI-Fabric-audits\s2-b\s2-close\independent-deepseek\`（`backend-check.log`、`frontend-check.log`、`skills-check.log`、`dispatch-review-check.log`、`full-suite\`）
- 原生浏览器：同目录 `serve-01\`（18 张截图：目录、比较、关键退化、单题证据、来源、样本字段、血缘、超时前后、读失败与恢复、无权限、390px 开合、首页）
- 全量哈希索引：`E:\Codex存储\KEI-Fabric-audits\s2-b\s2-close\independent-deepseek\EVIDENCE-SHA256.txt`（65 条，自身 SHA-256 `07fb017c30a5e4a854e7a2656db81cc10b2f1a2e1cd878ae920a523f3f84c9c3`）
- 双轴原始报告：`docs/development/stages/s2-close/reports/s2-close-candidate-01-standards.md`（`86b18da6…3a5d`）、`s2-close-candidate-01-spec.md`（`c42e3565…cf3f`）
- 检查点：`.tmp/collaboration-relay/s2-close-progress.md`，经 `agent.mjs checkpoint d6dd5f88-…` 记录

## 写入边界

本轮只写本报告、两份双轴原始报告、E 盘证据目录与检查点笔记；`state.json`、候选文件、交接文档均未修改，工作区条目数保持 28，`check` 复跑仍 `passed revision=56`。
