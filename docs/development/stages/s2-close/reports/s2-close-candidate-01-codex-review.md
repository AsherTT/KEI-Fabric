# S2 整阶段技术复核

候选 `s2-close-candidate-01`，HEAD `e9f9336e28f48e7485baeb99d826cffd80f83c3f`，清单 SHA-256 `2cdc271767ae74978a988994756ef80b7e0251ff6d2b12a88cff7e5613ff8768`。逐项校验了工作区和冻结副本的 127 个文件、完整差异的 20 个实现路径及原始独立索引的 65 项证据。已核对原报告、Spec、交接和两轴原件的 SHA-256。 [原报告](s2-close-candidate-01-deepseek.md) · [原件核对](<E:/Codex存储/KEI-Fabric-audits/s2-b/s2-close/codex-review-candidate-01/original-evidence-check.json>)

## 执行身份与报告回传

核实请求 `d6dd5f88-4b4d-52e9-8a8f-ab7a299fb7ef` 在用户指定的 E 盘 DSH `session-a1a07f28-e53d-4ad8-af32-07044e643fa3` 只出现一次。`trae / deepseek-v4.1-flash` 第 4 轮执行后遇到模型服务 502，第 5 轮在同一会话完成并回传。Standards 和 Spec 两个原生子分支采用同一冻结差异，分别完成，实际运行时间重叠。报告经原登记会话的已验证后继路由，送达当前 Codex `01a2213f-5396-7fc2-9154-7958ff583bda`，原生日志记录一次。 [DSH 原生记录](<E:/Codex存储/KEI-Fabric-audits/s2-b/s2-close/codex-review-candidate-01/dsh-native-original.json>) · [Codex 原生收件](<E:/Codex存储/KEI-Fabric-audits/s2-b/s2-close/codex-review-candidate-01/codex-received.json>)

两套隔离复跑均为后端 8 项和网页 11 项通过。旧清单迁移前后摘要一致，冻结的 OpenAPI 与后端当前生成内容逐字节一致，三个被质疑端点均有公开响应模型。 [隔离复跑](<E:/Codex存储/KEI-Fabric-audits/s2-b/s2-close/codex-review-candidate-01/postgresql-and-portal/result.json>) · [契约检查](<E:/Codex存储/KEI-Fabric-audits/s2-b/s2-close/codex-review-candidate-01/openapi-source-check.json>)

## 原生浏览器补证

原报告的网络和控制台统计来自 Playwright，原生操作的四段记录保留了交互和截图。指定 DeepSeek 在同一会话第 6 轮对同一候选完成补证。核对 19 项补证文件和原生日志，确认 `dsh-browser-cdp` 实际订阅到控制台自检标记，分别在桌面和窄屏捕获匿名 403，在私有项目捕获 404。授权读取和失败后恢复均收到 200，读失败为浏览器阻断的 Fetch 请求。独立 Playwright 的失败注入为 503。浏览流程有三条预期资源错误，自检另有一个 403，未发现页面异常。补证隔离端口关闭，临时口令副本已删除。 [补证报告](s2-close-candidate-01-native-browser-supplement.md) · [原生事件](<E:/Codex存储/KEI-Fabric-audits/s2-b/s2-close/independent-deepseek-native-supplement/native-browser-events.json>) · [补证核对](<E:/Codex存储/KEI-Fabric-audits/s2-b/s2-close/codex-review-candidate-01/supplement-evidence-check.json>)

## Standards

- 8211 定稿覆盖目录、资产页、质量、样本、血缘、来源快照和窄屏证据。实现复用这些 Portal 布局和组件。新增的项目实验选择入口和真实清单摘要字段缺少单独的前置原型确认记录，纳入此次人工审查。按布局复用判定可交审，保留程序记录缺口。 [8211 定稿范围](../s0/references/portal-paper-turn-approved-20261125.md) · [Standards 原件](s2-close-candidate-01-standards.md)
- 采纳三个端点依赖返回注解的事实。既有同类接口显式标注，三处为一致性留项，生成的响应和错误契约已核对。重复描述数据库表属于仓库现有迁移方式，Alembic 无漂移。其余复用、命名和枚举重复属维护判断，保留原文供审查。

## Spec

- `case.source` 可空，拒答题可登记“资料不足”。规则编号或已填写来源指向不存在的内容时会拒绝发布。原文“缺来源引用”可有不同读法，保留这一语义到人工审查。金额答复本身无法按冻结规则匹配会判未通过，冻结条件无法执行或没有输出时记录对应的未判原因。
- 清单详情和比较接口在摘要不符时返回错误。项目实验目录的摘要由存储字段读取，目录阶段未校验摘要。登记为当前校验边界，详情读取已有进一步校验。目录接口、Portal 选择路由和复用组件直接服务于固定的“项目实验目录提供选择入口”及质量、样本、血缘读回。
- 超时会显示为未判，分母仍为冻结题数。新增退化统计要求两版有判定，已判通过变成已判未通过才计入。实跑同为 3/4 时显示一条关键退化和一条修复。隔离 API 与浏览器测试核对了重试、同号冲突、非法尝试和数据库错误的状态区分。 [Spec 原件](s2-close-candidate-01-spec.md)

## 原报告差异与留项

- 样本字段实际为 6 项，完整差异实际覆盖 20 个实现路径。差异文件 SHA-256 与两轴原件一致，另有两个纯行尾差异未计入实现。网页端口为 `58288`，对应 PostgreSQL 端口为 `58287`。
- 前端仍有一条正则冗余转义告警。原始证据目录中有一个索引外的测试口令文件，原隔离服务的数据库和网页端口均已关闭。核对过程只记录文件存在及形态，原始报告、索引和证据保留。

## 结论

`full-suite`、`standards-review` 与 `spec-review` 均通过复核。整号 S2 停在提交前人工审查，向用户展示同一候选的逐模块实跑截图及留项。
