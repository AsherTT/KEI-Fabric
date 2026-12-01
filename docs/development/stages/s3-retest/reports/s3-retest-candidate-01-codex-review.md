# S3.3 问题单与修复复测技术复核

四项必测通过。候选 `s3-retest-candidate-01`，`dev`，HEAD `e9f9336e28f48e7485baeb99d826cffd80f83c3f`。清单 SHA-256 `ca4fef42c66fa3138c6682b3e22b9a8fcfefbfa36a7b5304cf4c7a07a15f4f28`。工作区与 E 盘冻结副本的 134 个成员逐项一致，相对 S3.2 有 7 个实现路径变化。独立报告、Spec、交接与原生请求的摘要相符。 [原始报告](s3-retest-candidate-01-glm.md) · [候选与报告核对](<E:/Codex存储/KEI-Fabric-audits/s2-b/s3-retest/codex-review-candidate-01/candidate-and-report.json>)

## 原生执行与回传

请求 `93dc79ac-6df1-5ef6-8eb4-f6b612d3b109` 在指定 DSH 会话 `session-7d75edb0-f9ac-478a-b34a-92ba6faf81a7` 只进入一次。第 3 轮在上海时间 2026-11-29 04:01:39 开始，04:09:35 正常结束，15 条模型响应的原生来源均为 `glm / glm-5.3-flash`。据此修正原报告的路由和测试时段。12 条相关工具命令的完成记录退出码均为 0。回传通过前驱会话解析到当前 Codex 后继 `01a223bb-2e33-7d71-b83c-4ff222567913`，原生日志仅有一条同请求和报告摘要的输入。Codex 复核轮次为 `01a223c6-be54-7d90-aa74-f1fb75d67631`。 [DSH 原生核对](<E:/Codex存储/KEI-Fabric-audits/s2-b/s3-retest/codex-review-candidate-01/dsh-native-verified.json>) · [Codex 原生收件](<E:/Codex存储/KEI-Fabric-audits/s2-b/s3-retest/codex-review-candidate-01/codex-received.json>)

## 必测矩阵

| 必测 ID | 技术复核 |
| --- | --- |
| issue-origin | 采纳。隔离测试覆盖已完成诊断登记、原始诊断回读、同一请求幂等和更换负责人冲突。匿名、跨项目、未知诊断、未知负责人和未完成诊断被拒。 |
| retest-binding | 采纳。独立实验复用同一冻结题本和规则，保存原错题、已通过对照和修复版本。并发重复请求复用同一实验。定向补测在同一项目登记另一个 Agent 的真实版本，提交返回 404。原编号随后可用合法版本创建复测。 |
| retest-decision | 采纳。隔离实测覆盖缺测、失败、两题通过、权限、决定幂等与历史快照。补测确认原错题通过而对照题失败时结论为暂缓，采纳请求返回 409。登记暂缓后追加对照题通过的输出，既有决定与两题结果快照保持一致。 |
| upgrade-regression | 采纳。隔离套件先在 0006 实际完成诊断，再升 0007 并逐字回读。旧实验、正式判分与诊断均覆盖。旧 Portal 的 11 项 Playwright 回归通过。 |

独立环境两次运行后端套件，另一次探针日志明确记录 8 项通过。既有 Portal 回归 11 项全过。通过前后两次清单检查。前端变化限于 OpenAPI 与生成类型，既有页面调用未变，因此按阶段交接执行 Playwright 回归。GLM 和 Codex 的隔离 PostgreSQL、网页监听及临时数据均已清理。 [后端实跑](<E:/Codex存储/KEI-Fabric-audits/s2-b/s3-retest/glm-review-01/glm-pytest-01/pytest-isolated.log>) · [浏览器日志](<E:/Codex存储/KEI-Fabric-audits/s2-b/s3-retest/glm-review-01/db-browser-01/browser.log>) · [补测结果](<E:/Codex存储/KEI-Fabric-audits/s2-b/s3-retest/codex-review-candidate-01/api-probes.json>)

## 原报告观察项

- 驳回未知题号触发 500 的推断。在本候选的隔离 PostgreSQL 上实际提交返回 404，与 S3.2 的复验一致。 [定向请求记录](<E:/Codex存储/KEI-Fabric-audits/s2-b/s3-retest/codex-review-candidate-01/api-probes.json>)
- 采纳共用隔离回归入口缺少 pytest 汇总行的观察。原生运行记录给出退出码 0，另一轮隔离实跑保留完整的 8 项通过汇总。 [共用入口日志](<E:/Codex存储/KEI-Fabric-audits/s2-b/s3-retest/glm-review-01/db-browser-01/backend-postgresql.log>) · [独立汇总](<E:/Codex存储/KEI-Fabric-audits/s2-b/s3-retest/glm-review-01/glm-pytest-01/pytest-isolated.log>)
- 前端工程检查记录 `Quality.tsx` 既有的正则转义告警，构建通过。 [前端检查](<E:/Codex存储/KEI-Fabric-audits/s2-b/s3-retest/glm-review-01/frontend-check.log>)
- Codex 第一轮补测选中的对照题已被前置测试改为失败，创建复测按规则返回 409。补测夹具先追加合法对照输出，再用新隔离实例重跑通过。 [首次运行](<E:/Codex存储/KEI-Fabric-audits/s2-b/s3-retest/codex-review-candidate-01/isolated-recheck-01/pytest-isolated.log>) · [重跑日志](<E:/Codex存储/KEI-Fabric-audits/s2-b/s3-retest/codex-review-candidate-01/isolated-recheck-02/pytest-isolated.log>)
