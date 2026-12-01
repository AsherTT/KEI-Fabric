# S2.2 双版本逐题回归

同一个冻结实验接收基准与候选的本地答复及运行状态。服务端按冻住的判定条件逐题比较。Portal 的质量、样本字段和数据血缘沿用已批准的布局，读回项目内的记录。

| 必测 ID | 验收 |
|---|---|
| pair-score | 金额按元、万元、亿元换算，页码按冻结来源验证，拒答按冻结预期核对。两版均 3/4 时仍列出一条关键退化和一条修复。 |
| missing-retry | 输出缺失须区分未运行、超时、运行失败、评测失败和无可执行规则。按冻结题数统计计划、已判、通过、未通过、未判。每题每版取序号最大的尝试，迟到的早期尝试和重复提交均不改变计划分母，同号不同内容返回冲突。 |
| evidence-access | 同题配对绑定项目、实验、版本和题号，冻结清单与来源摘要可读。越权、未知题号或版本被拒。S2.1 留存的清单保持原摘要，未指定判定方式的旧规则以未判呈现。 |
| portal-regression | 从项目目录进入回归实验。实跑两版 3/4、关键退化筛选、单题证据、样本字段、来源血缘和一次超时恢复。覆盖匿名、读失败重试、窄屏键盘及已有入口回归。 |
| upgrade-contract | 从 `0003_evaluation_experiments` 升级后读回旧实验。校验 Alembic、前后端检查及生成的 OpenAPI 类型。 |

`PUT /api/v1/projects/{project_id}/experiments/{experiment_id}/outputs/{version_id}/{case_id}/{attempt}` 保存一条尝试。调用方追加尝试序号。运行结果包括 `answer` 与带具体原因的 `missing`。`GET /api/v1/projects/{project_id}/experiments/{experiment_id}/comparison` 返回冻结清单和分析，项目实验目录提供选择入口。本步通过本地已保存的答复验证实跑，Agent 调用仍按各自授权入口执行。

逐题确定性判定参考 Promptfoo，固定数据集版本的实验比较参考 Phoenix。[Promptfoo 断言](https://github.com/promptfoo/promptfoo/blob/main/site/docs/configuration/expected-outputs/index.md) · [Phoenix 实验](https://github.com/Arize-ai/phoenix/blob/main/docs/phoenix/datasets-and-experiments/tutorial/run-experiments-with-code-evals.mdx)
