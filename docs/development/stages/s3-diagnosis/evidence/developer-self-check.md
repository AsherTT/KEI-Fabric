# S3.2 开发自检

候选 s3-diagnosis-candidate-01，dev，HEAD e9f9336e28f48e7485baeb99d826cffd80f83c3f，清单 SHA-256 c744f80a592f92f92b1f15e119e6a789ad64422308b9f2a918a10158a7d4f1cc。冻结副本 132 个成员，相对 S3.1 有 13 个实现路径变化。 [冻结副本](<E:/Codex存储/KEI-Fabric-audits/s2-b/s3-diagnosis/s3-diagnosis-candidate-01/manifest.json>) · [变化清单](<E:/Codex存储/KEI-Fabric-audits/s2-b/s3-diagnosis/s3-diagnosis-review-scope.json>)

| 必测 ID | 开发结果 |
|---|---|
| diagnosis-scope | 通过。正常提交和回读、相同请求并发幂等、冲突、匿名、跨项目、未知尝试和已通过用例均覆盖。 |
| evidence-grounding | 通过。原判、来源、失败步骤与摘要按提交时快照回读。覆盖证据缺失、损坏和无失败步骤。追加新尝试后诊断仍绑定原判。 |
| bounded-verification | 通过。零预算保留结果，一次预算产生一次本地规则复验。普通 Worker 进程和并发领取各处理不同任务，队列清空且原比较不受诊断写入影响。 |
| upgrade-and-worker | 通过。先在 0005 写入原证据，再升到 0006。旧实验、证据和运行测试通过，Alembic 无未登记迁移。 |

后端常规检查、迁移与隔离 PostgreSQL 18.6 的 8 项测试、前端构建及 11 项浏览器回归均通过。PostgreSQL 和页面服务已停止，隔离数据已清理。首次隔离运行的诊断断言排在既有故障注入之后，命中已损坏的实验。调整测试顺序后，在新的隔离库重新实跑。前端保留 Quality.tsx 的既有正则转义告警。 [成功实跑](<E:/Codex存储/KEI-Fabric-audits/s2-b/s3-diagnosis/developer-db-browser-02/result.json>) · [停机证据](<E:/Codex存储/KEI-Fabric-audits/s2-b/s3-diagnosis/developer-db-browser-02/postflight.json>) · [后端日志](<E:/Codex存储/KEI-Fabric-audits/s2-b/s3-diagnosis/developer-db-browser-02/backend-postgresql.log>) · [浏览器日志](<E:/Codex存储/KEI-Fabric-audits/s2-b/s3-diagnosis/developer-db-browser-02/browser.log>)

技能清单通过 45 技能、735 文件校验。与报告回传有关的 8 项测试通过。此次覆盖后端本地规则复验，Portal 新页面按原型评审流程开展。 [技能清单](../../../../collaboration/skills-lock.json) · [回传回归日志](<E:/Codex存储/KEI-Fabric-audits/s2-b/s3-diagnosis/developer-checks/relay-check.log>)
