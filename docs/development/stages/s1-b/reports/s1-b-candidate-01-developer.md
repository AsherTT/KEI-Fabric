# S1-B candidate-01 开发自检

已冻结未提交候选 s1-b-candidate-01。dev HEAD 为 7508bae79caf0d2aa9365c60c3cc1a52a6889f0c。清单 112 项，SHA-256 为 6a558ae3bc55c5d3a806816bc6fa050ac99b1bee5c790a0d37c91dfb80827ef8。工作区与 E 盘归档逐项一致。TradeAgent 登记文件、源码证据和阶段交接一并纳入摘要。[冻结清单](../evidence/s1-b-candidate-01.json) · [自检证据](../evidence/s1-b-candidate-01-developer.json)

| 检查 | 开发实测 |
|---|---|
| migration | 独立 PostgreSQL 18.6 迁移到 0001_project_registry。Alembic 检查与实际数据库迁移记录吻合。 |
| registry | 两次 CLI 登记同一 TradeAgent 版本均成功。同一版本 ID 用不同摘要登记时被拒。核对了固定源码提交、320 条树记录和 5 个引用。 |
| access | 匿名和错误密码返回 401，跨项目读取与未知项目返回相同的 404。已授权项目可读取，公开响应省去私有配置字段。 |
| web | 后端测试、前端检查、OpenAPI 类型和生产构建通过。8 项固定样例浏览器回归通过，实际 PostgreSQL 下单跑登记项目用例通过。 |
| browser | 开发侧在 390px 验证版本选择、刷新、跨项目拒绝和故障恢复。独立 DSH 浏览器验收待执行。 |
| skills | 项目技能清单核验通过，覆盖 45 个技能和 734 个文件。 |

冻结后重跑隔离登记和浏览器用例，结果一致。两次有效 PostgreSQL 测试实例均已关闭。TradeAgent 外部调用次数为 0。由已指定的 DeepSeek 按固定 Spec 做独立验收。

对照了开源目录登记和版本登记方式，沿用项目现有 Portal 和 PostgreSQL。[Backstage Software Catalog](https://github.com/backstage/backstage/blob/master/docs/features/software-catalog/index.md) · [MLflow Model Registry](https://github.com/mlflow/mlflow/blob/master/docs/docs/classic-ml/model-registry/index.mdx)
