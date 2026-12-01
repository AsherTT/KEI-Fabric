# S3 s3-close-candidate-02 Standards 轴审查报告

- 分支：独立审查子代理 `c02-standards`
- 模型：`deepseek-v4.1-flash`（provider `trae`，原生会话 `session-a1a07f28-e53d-4ad8-af32-07044e643fa3`）
- 全量差异 `2b904de3…`（48 路径）；本轮增量 `3f5e07b8…`（22 前端/测试路径）
- 请求号 `f96e730a-a9de-5c19-8c25-8caebf91d70c`

## Standards

**依据**：`AGENTS.md`、`docs/collaboration/roles-and-workflow.md`、`docs/collaboration/templates/code-review.md`、`docs/development/stages/s3-close/handoff-readability-layout.md`、`backend/pyproject.toml`（ruff line-length=100）、`frontend/package.json`；smell baseline 按技能全文。范围：`candidate-01-to-02.diff` 22 条路径（全量 48 条中本轮增量）。

### 明确违规（引用出处）

1. `Quality.tsx:82-90` `conflictMessages` 键仍为「请选择当前退化的候选尝试」「对照题须在原基准和候选的修复版本」「对照题须在原候选中判为通过」——值已改，键未改，旧术语仍留在生效文案表。出处：handoff「把『退化』『候选回答』…换成描述实际动作的短句」。键来自 `experiments.py:82`、`issues.py:272,281`，后端措辞一改即静默回落通用提示。**硬性（本轮范围内文字）**。
2. `experiment_comparison.py:159` `def judge_case(...)` 104 字符，超 `[tool.ruff] line-length=100`。**硬性但仅记录**：ruff 未启用 E501，仓库既有 16 处同类超长行。
3. 新增原型 `prototypes/s3-retest.html:223,228-229,242` 仍用「新增退化」「基准 v1.3」「候选 v1.4」「原候选回答」，与本轮统一比较角色相反。原型不生效，**范围外判断项**。

### 判断项 / baseline smell

- **Repeated Switches（名单未同步）**：`shared.tsx:117` tone 表已加「由对变错」，但缺「仍未通过」；`ProjectExperiments.tsx:94` 新文案落入 stable 中性色，与「未通过」语义冲突。本轮改文案未同步判定表。
- **Duplicated Code**：同一「可用状态」两套措辞——`recordLabels.ts:44`「可本地试跑/已登记版本/历史记录」vs `ProjectRegistry.tsx:98`「可在本地试跑/可查看历史结果/已登记，暂不能试跑」。`record-details` 手写 5 处（ProjectExperiments:139,159,208；RunHistory；RetestResults；ProjectRegistry:100），可抽一组件。
- **Data Clumps**：运行名「改动后答完四道题」硬编码三处（exampleData:49、Portal:214、AssetViews:93）。
- **Primitive Obsession**：`RetestResults.tsx:18,50` `manualReference='manual'` 与数字下标共用同一 select value。
- **Mysterious Name**：`CaseWorkflow.tsx:18` `findCause='查找原因'` 却渲染为「开始找原因」「找原因并复测」；`AttemptEvidence.tsx:6` `node:'处理'` 语义空泛。
- **技术 ID 当名称**（handoff 明列检查项）：CaseWorkflow:166 对照题选项 `{item.id} · {input_text}`；ProjectExperiments:130 `{criterion.id}` 在血缘详情而非技术记录内。判断项。
- **长内容判据两套**：Quality.tsx:46 `data-long`（160 字符）与 portal.css:693/:2377（容器 370px）各判各的；对比表改 `table-layout:fixed`+ellipsis（portal.css:2309-2327）无展开入口，与「长内容自然换行」不一致。
- **焦点策略不一致**：Quality.tsx:257 `tabIndex={0}` 恒真，CaseWorkflow.tsx:64 仅宽屏。
- **测试与文案强耦合**：case-workflow.spec.ts:99 硬编码完整标签、local-runs.spec.ts:134 依赖「已登记版本」、registry.spec.ts 依赖「构建校验值」可见性。

### 结论

明确违规 2 条（1 条仅记录）+ 范围外 1 条；判断项 10 条。本轴最严重：conflictMessages 旧术语键未随本轮文案统一，以及 Status 判定表未同步新文案。旧术语（退化/基准版/增量版/候选回答/基准回答/关联运行/全量回归）在生效前端源码中已基本清除，残留集中在这两处与原型。

