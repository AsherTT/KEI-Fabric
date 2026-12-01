# S3.2 错题诊断与受控复验技术复核

四项必测通过。候选 s3-diagnosis-candidate-01，dev，HEAD e9f9336e28f48e7485baeb99d826cffd80f83c3f，冻结清单 SHA-256 c744f80a592f92f92b1f15e119e6a789ad64422308b9f2a918a10158a7d4f1cc。工作区和 E 盘冻结副本的 132 个候选成员逐项一致，相对 S3.1 的实现变化为 13 个路径。报告、Spec、交接和请求摘要一致。 [原始报告](s3-diagnosis-candidate-01-glm.md) · [候选与证据核对](<E:/Codex存储/KEI-Fabric-audits/s2-b/s3-diagnosis/codex-review-candidate-01/evidence-check.json>)

## 原生执行与回传

请求 065bd43e-0a37-5b3f-8510-cf032a13b66f 在指定 DSH 会话 session-7d75edb0-f9ac-478a-b34a-92ba6faf81a7 只出现一次。原生第 2 轮于上海时间 02:47:12 开始，03:24:07 正常完成，30 条模型响应均来自 glm / glm-5.3-flash。原报告所填 zcode-start-plan 已勘正。转发编号与 DSH 回执对应，当前 Codex 原生日志只收到一条同请求和报告摘要的输入。复核轮次为 01a2239d-1627-7be3-a796-fb29058d4add。 [DSH 原生核对](<E:/Codex存储/KEI-Fabric-audits/s2-b/s3-diagnosis/codex-review-candidate-01/dsh-native-verified.json>) · [Codex 原生收件](<E:/Codex存储/KEI-Fabric-audits/s2-b/s3-diagnosis/codex-review-candidate-01/codex-received.json>)

## 必测矩阵

| 必测 ID | 技术复核 |
|---|---|
| diagnosis-scope | 采纳。两轮隔离 PostgreSQL 原始日志覆盖授权、匿名、跨项目、未知尝试、非退化与并发提交。补测确认未知题号和版本均返回 404，确实存在的未判尝试返回 409。 |
| evidence-grounding | 采纳。原判、清单、来源及失败步骤留在提交时快照，新增尝试不会覆盖已存报告。证据缺失、损坏和无失败步骤三种场景均有实际断言。 |
| bounded-verification | 采纳。零预算执行零次复验，单次预算在原冻结输出执行一次确定性规则。真实 Worker 启动和并发领取均通过，重复提交保留同一记录。 |
| upgrade-and-worker | 采纳。先在 0005 保存证据，再升到 0006，旧实验、比较和证据回读一致。普通运行与新诊断分别实测，Alembic 检查没有待登记迁移。 |

独立测试的隔离 pytest 汇总为 8 项通过，既有 Portal Playwright 回归为 11 项通过。前端差异限于接口契约和生成类型，Portal 诊断页面依原型评审流程开展。两次独立 PostgreSQL 及复核实例的隔离进程均已停止，测试数据目录已清理。 [隔离后端日志](<E:/Codex存储/KEI-Fabric-audits/s2-b/s3-diagnosis/glm-review-01/glm-pytest-01/pytest-isolated.log>) · [浏览器回归](<E:/Codex存储/KEI-Fabric-audits/s2-b/s3-diagnosis/glm-review-01/db-browser-01/browser.log>) · [API 复验与停机](<E:/Codex存储/KEI-Fabric-audits/s2-b/s3-diagnosis/codex-review-candidate-01/api-probes.json>)

## 原报告观察项

- 驳回未知题号触发 500 的推断。提交先验证实验、版本、题号及尝试，再取冻结题目。实跑未知题号返回 404，引用不存在评分条件的题本在发布时返回 422。 [原始请求状态](<E:/Codex存储/KEI-Fabric-audits/s2-b/s3-diagnosis/codex-review-candidate-01/api-probes.json>)
- 采纳隔离回归入口缺少 pytest 汇总行的观察。原生工具记录、执行结果文件和 GLM 另跑的 8 项汇总支持测试结论。工程检查的两个日志为摘录，原生工具记录保留命令核对入口。 [命令定位](<E:/Codex存储/KEI-Fabric-audits/s2-b/s3-diagnosis/codex-review-candidate-01/dsh-native-verified.json>) · [隔离回归结果](<E:/Codex存储/KEI-Fabric-audits/s2-b/s3-diagnosis/glm-review-01/db-browser-01/result.json>)
- 前端保留 Quality.tsx 的既有正则转义告警。技能校验通过 45 技能、735 文件。候选工作区清单、E 盘副本和锁文件用于确认被测范围。 [前端检查](<E:/Codex存储/KEI-Fabric-audits/s2-b/s3-diagnosis/glm-review-01/frontend-check.log>) · [技能清单检查](<E:/Codex存储/KEI-Fabric-audits/s2-b/s3-diagnosis/glm-review-01/skills-check.log>)
