# S2 s2-close-candidate-01 Standards 轴审查报告

- 分支：独立原生审查分支 `standards-review`
- 模型：`deepseek-v4.1-flash`（provider `trae`）
- 固定点 `e9f9336e28f48e7485baeb99d826cffd80f83c3f`；冻结差异 SHA-256 `c934244f1aa1d3ea16ecfb88a463b2a54eda5d8dfe591390d2cf6e990c337a5c`
- 请求号 `d6dd5f88-4b4d-52e9-8a8f-ab7a299fb7ef`

## Standards

状态：完成（只读，未修改任何文件）。固定点 `e9f9336`；HEAD 相同，三点 diff 为空，因此按项目规则以冻结差异为准；我已核验其 SHA-256 与 `review-scope.json` 一致。

**已记录标准来源**：`AGENTS.md` 第 4 条（原型先行、正常、空态、失败、窄屏）、`roles-and-workflow.md`「原型和指定浏览器」与「大阶段与交付」、`templates/code-review.md`（两轴不混排、判断项须标 possible smell）、`backend/pyproject.toml` 的 `[tool.ruff] line-length = 100`、既有 `api/runs.py`、`modules/run_queue.py`、`modules/projects.py` 约定。

### (a) 已记录标准违规

| 严重性 | 文件:行 | 标准出处 | 发现 |
| --- | --- | --- | --- |
| 中 | `ProjectExperiments.tsx:1-214`（整文件新增） | AGENTS.md 第 4 条；roles-and-workflow「原型和指定浏览器」 | 新增 214 行 Portal 关键布局，含 `ExperimentDirectory`、`Comparison`、`JudgedOutput`，但交接与 Spec 均无"用户已确认原型"记录；`handoff.md` 只写"沿用已批准布局"。既批准范围仅限质量、样本、血缘三页，目录与比较头部属新增布局。判为**硬性**（流程标准），证据缺口在交接文档而非代码。 |
| 低 | `api/experiments.py:95`、`:114`、`:140` | 既有 `api/runs.py:51-69` 每端点均写 `response_model=` | `listExperiments`、`saveExperimentOutput`、`compareExperiment` 只靠返回注解，与前两者风格不一致（`openapi.json` 仍正确生成）。判为**硬性**一致性偏差，风险低。 |
| 低 | `modules/experiment_comparison.py:34-49` 对照 `migrations/versions/0004_evaluation_outputs.py` | 既有 `run_queue.py:50-87` 表定义与 `0002` 迁移逐列对齐 | `output_attempts` 与 `0004` 重复描述同一张表（表名、五列、外键、CheckConstraint 各写两遍）。这是仓库既定模式（`run_queue` 同样如此），因此**不判违规**，仅记录为判断题。 |

未发现越界：全部 Python 文件无超 100 字符行（逐文件核验：`env.py` 0、`experiments.py` 0、`experiment_comparison.py` 0、测试 0），ruff 已强制的格式项不再报告。

### (b) Baseline smell（均为判断题）

1. **possible Duplicated Code** — `experiment_comparison.py:51-52`：`MissingReason` 与 `UnjudgedReason` 前四个字面量完全相同，后者仅多 `"no_rule"`。两处需同步改动。建议 `UnjudgedReason = MissingReason | Literal["no_rule"]`。
2. **possible Mysterious Name** — `experiment_comparison.py:150` `def _refusal(value: str) -> str` 实际做 NFKC 归一化加空白折叠，与"拒答"语义无关；调用处 `_judge` 的 else 分支也用它处理任意文本。命名误导。
3. **possible Feature Envy / Duplicated Code** — `modules/experiments.py:236` `_can_access()` 与 `run_queue.py:155` `_can_read()` 逐字同构（同一 `permitted_projects(...).where(projects.c.id == ...).exists()`）。两个模块各自持有项目权限判定，权限规则变更需同时改两处（shotgun surgery 前兆）。
4. **possible Speculative Generality** — `AssetViews.tsx:42` `SampleFields` 与 `:106` `LineageGraph` 被泛型化以同时服务原型样例与真实数据；`Quality.tsx:97` `QualityTable` 与 `:33` `QualityAnswer` 同理。`SampleFields` 的 `fields: string[][]` 是未约束的字符串矩阵（possible Primitive Obsession）。抽取本身合理，但泛型参数 `T extends { id; input; expected; page? }` 由调用方隐式满足，`Schema` 处靠 `{ ...row, expected: row.source }` 现场改造对象来凑形状，属可疑的通用化。
5. **possible Divergent Change** — `Quality.tsx:106` `options` 在 `comparison` 存在时拼入 `'关键退化'`、`'保持未通过'`、`'未判'`，而 `filters` 常量仍是原四项；`Quality.tsx:115` 用 `comparison ? '_closed' : 'closed'` 区分关闭哨兵。原型与真实比较两条路径在同一函数内用三元分叉，未来任一侧改动都需回到此处。

无硬性 smell；上述五条均引自差异原文，供复核判断。
