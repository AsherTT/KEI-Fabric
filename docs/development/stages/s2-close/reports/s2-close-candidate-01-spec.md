# S2 s2-close-candidate-01 Spec 轴审查报告

- 分支：独立原生审查分支 `spec-review`
- 模型：`deepseek-v4.1-flash`（provider `trae`）
- 固定点 `e9f9336e28f48e7485baeb99d826cffd80f83c3f`；冻结差异 SHA-256 `c934244f1aa1d3ea16ecfb88a463b2a54eda5d8dfe591390d2cf6e990c337a5c`
- 请求号 `d6dd5f88-4b4d-52e9-8a8f-ab7a299fb7ef`

## Spec

### (a) 缺失或不完整

1. **来源引用可缺省**。S2.1 `integrity-access` 要求"拒绝摘要不符、重复用例、**缺规则或来源引用**、相同或未知登记者版本"。差异中 `EvaluationCase.source: SourceLocation | None = None` 为可选，`test_experiments.py` 明确断言无 `source` 的用例被接受并回写 `"source": None`。缺来源引用未被拒绝（拒答题是否豁免 Spec 未说明）。
2. **`GET /experiments` 未做清单校验**。S2.1 要求"持久化清单摘要不符时返回服务错误"；`get_experiment`/`compare_experiment` 校验 `manifest_sha256`，而 `list_experiments` 直接读取 `manifest` 的 `suite.title`、`baseline.id`、`as_of` 返回目录，损坏清单在目录页静默通过（仅 `GET /experiments/{id}` 才 503）。

### (b) 未被要求的行为（scope creep）

1. 新增 `GET /api/v1/projects/{project_id}/experiments` 列表端点、`ExperimentSummary` 模型与 `listExperiments` 客户端。S2.1/S2.2 只固定了 PUT/GET suite、POST/GET experiment、PUT outputs、GET comparison；S2.2 仅要求"项目实验目录提供选择入口"，未要求新增公共读取端点。
2. `ProjectExperiments.tsx` 新增独立路由页 `/portal/projects/{p}/experiments` 目录视图，同样超出"入口"字面要求。
3. `AssetViews.tsx` 将 `Schema`/`Lineage` 抽为 `SampleFields`/`LineageGraph`，`Portal.tsx` 改标题、面包屑与页脚文案——为复用与识别所需，但 Spec 未要求。

### (c) 实现方式有问题

1. **超时被排除在退化之外**。S2.2 要求"关键退化筛选"与"两版均 3/4 时仍列出一条关键退化和一条修复"；`_change` 对 `"unjudged" in (baseline, candidate)` 直接返回 `unjudged`，于是"基准通过 → 候选超时"不计入 `regressions`/`critical_regressions`，也不进"关键退化"筛选。`test_experiment_comparison.py` 断言 `regressions == fixes == 0`，把整版超时呈现为零退化。
2. **异常归类过宽**。`_transaction` 将 `SQLAlchemyError` 一并映射为 503"评测记录暂不可用"，客户端可触发的约束冲突会被报成服务端故障，与 Spec 对 409/422 的区分口径不符。
3. `_judge` 中 `amount` 分支只对 `case.expected` 不可解析时给 `evaluation_failed`，回答侧不可解析一律记为 `failed`，与"输出缺失须区分…评测失败"的语义边界不一致（可辩护，但未在 Spec 中得到支持）。

未修改任何文件。
