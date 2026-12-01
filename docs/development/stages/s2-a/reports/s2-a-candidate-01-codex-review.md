# S2.1 技术复核

通过。复核对象为 `s2-a-candidate-01`，`dev` 基线 `e9f9336e28f48e7485baeb99d826cffd80f83c3f`，清单 SHA-256 `0ba75bcd6aaafb26e22990cd1a8459255cb31dd0e71e882e54c23e1eb0a94893`。工作区与冻结副本的 122 个成员逐一一致，独立验收归档列出的 18 份原始产物逐一符合摘要和字节数。

请求 `4214901e-4f4c-5db5-83b2-a690accd09bb` 在原生 DSH 会话 `session-0f697364-9a7c-4d5a-8ef5-bd79d927ae3f` 的第 24 轮只接收一次。该轮 24 条原生模型响应均记录为 `trae` 的 `deepseek-v4.1-flash`。执行、核对、回传以及本 Codex 轮次的实际接收均匹配此请求。原报告 SHA-256 `a02f614a042732ed3cbcc0326849410ead9178de627fabf7da44ce57a692c968`。[独立报告](s2-a-candidate-01-deepseek.md) · [原生事件核对](<E:/Codex存储/KEI-Fabric-audits/s2-a/codex-review-candidate-01/dsh-native-verified.json>)

| 必测 ID | 复核结论 |
|---|---|
| suite-frozen | 通过。隔离 PostgreSQL 实跑涵盖有序用例、规则、版本化摘录、重复发布与版本冲突。 |
| experiment-readback | 通过。实验清单固定两个登记版本，时间归一到 UTC。旧实验读回原内容和摘要，并发重试只落一条记录。 |
| integrity-access | 通过。核对摘要、引用、权限和原子性断言。定向复跑证实冲突后新规则、新来源均无残留，项目成员撤销后读写均被拒绝，清单摘要不符时返回 503。 |
| s1-upgrade-regression | 通过。S1 数据迁移后旧运行可读，Alembic 校验、后端检查、前端构建与生成的 OpenAPI 类型通过。既有 7 个 API 路径和 13 个契约模型逐项一致。 |

原报告将持久化摘要异常、事务回滚和成员撤销列为隔离测试未覆盖。冻结的 `test_experiments_in_postgresql` 对三项均有断言。DeepSeek 补测进一步验证篡改清单正文后的拒读及恢复，并核对冲突后的题本版本列表。Codex 定向复跑冻结测试，JUnit 记录 1 项通过、0 项失败、0 项跳过，隔离 PostgreSQL 已正常停止。[冻结测试](../../../../../backend/tests/test_experiments.py) · [定向复跑 JUnit](<E:/Codex存储/KEI-Fabric-audits/s2-a/codex-review-candidate-01/experiment-review.xml>)

S2.1 浏览器适用性为后端接口阶段。已有 Portal 请求及契约沿用 S1，新增接口当前由 API 测试覆盖。整号 S2 的浏览器和双轴审查仍走对应的阶段门禁。
