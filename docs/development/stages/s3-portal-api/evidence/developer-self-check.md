# S3.5 开发自检

候选 s3-portal-api-candidate-01，dev，HEAD e9f9336e28f48e7485baeb99d826cffd80f83c3f。清单 SHA-256 `5b3a49720b9bbcf37560bf4e69e91f067fd73a38c3f16d4ea23f476ebd24e360`，冻结副本含 138 个成员。 [冻结清单](<E:/Codex存储/KEI-Fabric-audits/s2-b/s3-portal-api/s3-portal-api-candidate-01/manifest.json>) · [本步实现差异](<E:/Codex存储/KEI-Fabric-audits/s2-b/s3-portal-api/implementation-delta.json>)

| 必测项 | 开发自检结果 |
| --- | --- |
| portal-issue | 通过。真实退化题已排队并经后台诊断，回读原判、来源和执行失败步骤。登记 503 后保留负责人，重试与刷新可继续。匿名、跨项目和无效用例读取被拒。 |
| portal-retest | 通过。修复版本限定原 Agent，对照题须已通过。建立请求先在服务端提交，再模拟连接中断。同一选择重试只产生一个复测和独立实验。冻结题本、两题与缺测可回读。 |
| portal-decision | 通过。真实输出由现有确定性规则评分，覆盖待判断、暂缓、可采纳、引用及超时。回读操作者、时间、依据和两题尝试。追加失败输出后，已存判断与两题快照逐字段一致。 |
| portal-regression | 通过。PostgreSQL 18.6 隔离测试 8 项，浏览器 13 项含首页、旧实验、证据和 Portal 回归。核对键盘、空态、失败恢复、1440px 与 390px，截图和控制台记录已保存。 |

窄屏首次发现长引用继承旧表格的不换行规则。限制修复范围在复测表格，完整复跑后 390px 无横向溢出。隔离数据库及浏览器服务确认已停止。 [后端](<E:/Codex存储/KEI-Fabric-audits/s2-b/s3-portal-api/developer-run-06/backend-postgresql.log>) · [浏览器](<E:/Codex存储/KEI-Fabric-audits/s2-b/s3-portal-api/developer-run-06/browser.log>) · [执行命令](<E:/Codex存储/KEI-Fabric-audits/s2-b/s3-portal-api/developer-run-06/commands.json>) · [停机](<E:/Codex存储/KEI-Fabric-audits/s2-b/s3-portal-api/developer-run-06/postflight.json>)

[桌面发布判断](<E:/Codex存储/KEI-Fabric-audits/s2-b/s3-portal-api/developer-run-06/browser/case-workflow-真实退化题可登记和复测，失败重试、刷新与追加保留判定快照/portal-decision-1440.png>) · [390px 发布判断](<E:/Codex存储/KEI-Fabric-audits/s2-b/s3-portal-api/developer-run-06/browser/case-workflow-真实退化题可登记和复测，失败重试、刷新与追加保留判定快照/portal-decision-390.png>) · [390px 失败恢复](<E:/Codex存储/KEI-Fabric-audits/s2-b/s3-portal-api/developer-run-06/browser/case-workflow-真实退化题可登记和复测，失败重试、刷新与追加保留判定快照/portal-issue-recovery-390.png>) · [浏览器观察](<E:/Codex存储/KEI-Fabric-audits/s2-b/s3-portal-api/developer-run-06/browser/case-workflow-真实退化题可登记和复测，失败重试、刷新与追加保留判定快照/workflow-observations.json>)
