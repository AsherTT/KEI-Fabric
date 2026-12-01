# S3.1 开发自检

在隔离 PostgreSQL 18.6 从 `0004_evaluation_outputs` 升级到 `0005_attempt_evidence`。迁移前已写入的双版本比较、旧实验清单与原 SHA-256 按原值读回。新证据绑定准确的题、版本和尝试。 [迁移与测试](<E:/Codex存储/KEI-Fabric-audits/s2-b/s3-a/developer-integration-01/backend-postgresql.log>)

| 必测 ID | 开发结果 |
|---|---|
| `attempt-scope` | 并发重放同内容一致，同号异内容 409。匿名、已有私有项目证据、未知版本题号及不存在的尝试均按权限边界拒绝。原始日志和凭据字段被拒。 |
| `evidence-readback` | 回读本地数值解析故障、步骤时间和 SHA-256。证据损坏只返回状态，删除后返回缺失。旧尝试追加证据后，最新尝试和判分不变。 |
| `portal-evidence` | 原证据栏可展开、查看采集方与失败步骤。隔离网页实跑无证据、读取失败后重试、原有来源和比较、390px 键盘展开。 |

后端 8 项、网页 11 项通过，前后端检查和生成的 OpenAPI 类型核对通过。开发隔离服务已停止。网页展示用本地样例，后端故障验证使用受控的本地解析失败。 [实跑结果](<E:/Codex存储/KEI-Fabric-audits/s2-b/s3-a/developer-integration-01/result.json>) · [停机记录](<E:/Codex存储/KEI-Fabric-audits/s2-b/s3-a/developer-integration-01/postflight.json>)
