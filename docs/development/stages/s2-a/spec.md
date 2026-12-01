# S2.1 本地冻结题本与实验清单

在已登记的项目内发布、读取本地题本版本，并为同一 Agent 的两个已登记版本固定实验清单。操作者提供获准使用的来源摘录、原文页码及摘录摘要。沿用当前项目成员权限和已批准的 Portal 设计。

| 必测 ID | 验收 |
|---|---|
| suite-frozen | 在同一项目发布并读取有序用例、输入、预期、关键标记、判定规则、来源版本和页码。UTF-8 摘录摘要由服务端实算。相同内容重试可对账，同一版本改内容返回冲突，新版本可保存。 |
| experiment-readback | 同一 Agent 的两个不同登记版本可以生成实验清单。清单固定题本、规则、原文摘录、两个版本的公开配置引用和带时区的评测时间口径。发布第二版后重新打开原实验仍读到原清单和相同摘要。并发重复提交同一实验编号只保存一条，变更原编号的实验输入返回冲突。 |
| integrity-access | 拒绝摘要不符、重复用例、缺规则或来源引用、相同或未知登记者版本。匿名、跨项目及权限撤销后的请求按现有项目权限处理。写入失败无部分登记。持久化清单摘要不符时返回服务错误。 |
| s1-upgrade-regression | 从 S1 的数据库版本升级，已有项目与运行记录可读。Alembic 校验、前后端检查和生成的 OpenAPI 类型通过。 |

入口位于 `/api/v1/projects/{project_id}` 下。使用 `PUT /suites/{suite_id}/versions/{version_id}` 发布，使用对应的 `GET` 读取。`POST /experiments` 接收调用方生成的 UUID `id`，使用 `GET /experiments/{id}` 读取。响应内 `manifest_sha256` 基于 `manifest` 的紧凑 JSON UTF-8 表示，按对象键排序并保留数组顺序。时间口径统一为 UTC。

本步交付后端与接口契约。逐题评分和比较走 S2-B，来源发布系统与撤回治理走各自阶段。[任务拆分](../s0/references/Portal前后端开发顺序与模块任务-20261125.md)

版本固定参考 Phoenix 的数据集版本与实验绑定设计，评测用例与断言组织参考 Promptfoo。持久化沿用项目的 PostgreSQL、Alembic 和登记逻辑。[Phoenix 数据集](https://github.com/Arize-ai/phoenix/blob/main/docs/phoenix/datasets-and-experiments/concepts-datasets.mdx) · [Promptfoo 配置](https://github.com/promptfoo/promptfoo/blob/main/site/docs/configuration/reference.md)
