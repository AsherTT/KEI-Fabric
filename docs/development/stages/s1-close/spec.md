# S1 真实运行整阶段验收

集中台在隔离 PostgreSQL 上完成登记、选择版本、提交、执行、回执和运行历史。累计范围由已经验收的 [S1.1](../s1/spec.md)、[S1.2](../s1-b/spec.md)、[S1.3](../s1-c/spec.md)、[S1.4](../s1-c-portal/spec.md)、[S1.5](../s1-d/spec.md) 固定。整阶段使用同一冻结候选，以用户批准的 S0 candidate-05 为固定比较基线。

| ID | 验收 |
|---|---|
| full-suite | 对当前候选实跑后端、前端、OpenAPI、协作回归、常规网页与隔离 PostgreSQL 的队列、登记和 local-runs 用例。原生 DSH 浏览器实际走通首页只读示例、Portal 选择项目和版本、草稿、真实本地执行、历史与回执。覆盖 390px、键盘、错误恢复和匿名、跨项目边界。保留实跑日志、控制台与网络事件、已查看截图和停机笔录。 |
| standards-review | 独立审查者用同一份冻结差异，按项目约定和 code-review 规定的 Standards 维度评审。保存原始结论、实际执行身份、范围与发现。 |
| spec-review | 另一独立审查分支同时评审固定差异与 S1.1–S1.5 Spec。保存原始结论、实际执行身份、范围与发现。 |

全程使用集中台本地测试执行器和隔离环境。TradeAgent 在 S1 的覆盖为登记与版本读取。Docker 与 Kubernetes 双环境发布验收按 [开发路线](../../roadmap.md) 的 S5 执行。

整阶段独立验收与 Codex 技术复核通过后，交用户作提交前人工审查。[协作决议](../coordination-decision-20261126.md)
