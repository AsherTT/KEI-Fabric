# S3.3 开发自检

候选 s3-retest-candidate-01，dev，HEAD e9f9336e28f48e7485baeb99d826cffd80f83c3f。清单 SHA-256 ca4fef42c66fa3138c6682b3e22b9a8fcfefbfa36a7b5304cf4c7a07a15f4f28，冻结副本含 134 个成员，相对 S3.2 有 7 个实现路径变化。 [冻结清单](<E:/Codex存储/KEI-Fabric-audits/s2-b/s3-retest/s3-retest-candidate-01/manifest.json>) · [变化清单](<E:/Codex存储/KEI-Fabric-audits/s2-b/s3-retest/s3-retest-review-scope.json>)

| 必测项 | 结果 |
|---|---|
| issue-origin | 通过。完成诊断登记问题，回读原报告和负责人。匿名、跨项目、未知诊断、未知负责人和排队中诊断均拒绝，重复提交绑定同一个问题。 |
| retest-binding | 通过。新版本和原题本及规则绑定单独实验，使用原错题和已通过对照题。并发重复请求复用同一实验，非法版本和对照选择被拒。 |
| retest-decision | 通过。缺测时待判断，失败时暂缓，两题通过时可人工采纳。记录实际操作者、时间和两题尝试。后续尝试和冲突决定不会覆盖已存判断。 |
| upgrade-regression | 通过。0006 先实际存入诊断，升级 0007 后回读一致。全套后端 8 项和既有浏览器 11 项通过。 |

隔离 PostgreSQL 18.6 实跑通过，服务停止并清理隔离数据。第一次实跑发现旧检查已使用同一尝试编号，改成追加新编号后使用新实例实跑。前端保留既有 Quality.tsx 的正则转义告警。前端变更为已生成的 API 契约与类型。 [实跑结果](<E:/Codex存储/KEI-Fabric-audits/s2-b/s3-retest/developer-db-browser-02/result.json>) · [后端日志](<E:/Codex存储/KEI-Fabric-audits/s2-b/s3-retest/developer-db-browser-02/backend-postgresql.log>) · [浏览器日志](<E:/Codex存储/KEI-Fabric-audits/s2-b/s3-retest/developer-db-browser-02/browser.log>) · [清理](<E:/Codex存储/KEI-Fabric-audits/s2-b/s3-retest/developer-db-browser-02/postflight.json>)
