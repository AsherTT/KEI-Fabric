# S2.1 开发自检

基线为本地 `dev` 的 `e9f9336`，对应 S1 本地验收归档提交。自检用隔离样本及 PostgreSQL 18.6，提交内容和接口类型依照 [Spec](../spec.md)。

| 必测 ID | 开发自检 |
|---|---|
| suite-frozen | 实跑项目内发布、读回、原编号重放与新版本。按页核对 UTF-8 摘录、关键题与资料不足题。复用规则版本或来源版本改内容、以及改写已发布题本版本均取得冲突。 |
| experiment-readback | 实跑两个不同登记版本、UTC 时间、旧版清单重新打开。并发两次提交返回相同内容，数据库只保存一条。对返回清单独立重算摘要；发布第二版后再次核对旧规则、旧题和旧摘录。 |
| integrity-access | 实跑错误摘录摘要、重复题号、缺评分条件、缺页、同版或其他项目的候选、匿名和跨项目权限。撤销成员权限后读写被拒绝。实证冲突事务未留下部分规则或来源，损坏的清单摘要返回 503。 |
| s1-upgrade-regression | 从 S1 迁移版本起步，前置项目和运行在迁移后可读，Alembic 结构校验通过。前后端检查通过，原有 7 个 OpenAPI 路径和 13 个契约模型逐项一致。S1 本地队列另开隔离库通过。普通网页回归 8 项通过，依赖真实登记和 Worker 的 2 项按普通入口条件跳过。 |

后端标准入口报告 5 项通过、2 项隔离库用例跳过。S2.1 与 S1 队列的隔离库用例均在单独入口实跑通过并停库。协作状态与交接预检分别通过 37 项和 10 项，报告投递回归通过 3 项。前端检查通过单元测试、生成类型核对与构建。

本步新增入口通过 API 实测，现有 Portal 交互另走上述普通网页回归。开发自检之外的验收由账本指定角色执行。

[S2.1 隔离实测](<E:/Codex存储/KEI-Fabric-audits/s2-a/developer-postgresql-02/experiments.log>) · [S1 队列回归](<E:/Codex存储/KEI-Fabric-audits/s2-a/developer-queue-regression-01/run-queue.log>) · [后端检查](<E:/Codex存储/KEI-Fabric-audits/s2-a/backend-check.log>) · [前端检查](<E:/Codex存储/KEI-Fabric-audits/s2-a/frontend-check.log>) · [浏览器回归](<E:/Codex存储/KEI-Fabric-audits/s2-a/browser-regression.log>)
