# S2.2 s2-b-candidate-01 技术复核

五项必测通过。复核对象为 `s2-b-candidate-01`，清单 SHA-256 为 `546d4c54c4fa6dc59439eda728cd24a1b6802bdc7d414558844ce74d34db094f`。逐一校验了工作区和 E 盘冻结副本的 127 个候选成员，以及独立证据索引的 141 个文件。报告、Spec、交接和回执摘要与已固定的请求相符。 [原始独立报告](s2-b-candidate-01-deepseek.md) · [冻结清单](../evidence/s2-b-candidate-01.json) · [证据核对](<E:/Codex存储/KEI-Fabric-audits/s2-b/codex-review-candidate-01/evidence-check.json>)

## 原生执行身份和回传

请求 `a77ad9f6-ddb2-58a7-86b2-b75a4c1a0aa2` 在用户指定的 E 盘 DSH 会话 `session-a1a07f28-e53d-4ad8-af32-07044e643fa3` 的原生日志中只出现一次。两轮实际响应皆为 `trae / deepseek-v4.1-flash`，配置为 `xhigh`。第 2 轮在模型服务返回 502 后中断，第 3 轮沿用同一会话和请求完成测试并回传。 [DSH 原生证据](<E:/Codex存储/KEI-Fabric-audits/s2-b/codex-review-candidate-01/dsh-native-verified.json>)

固定任务的回传登记指向原 Codex 会话。实际发送沿已验证的后继路由，目标为 `01a2213f-5396-7fc2-9154-7958ff583bda`。第一次因目标已归档而未入队，失败回执仍在。恢复后成功入队一次，已在当前 Codex 原生轮次 `01a221ad-4095-70a0-b77c-26e5e11a8000` 查到一条该报告和对应 SHA-256。 [Codex 原生收件核对](<E:/Codex存储/KEI-Fabric-audits/s2-b/codex-review-candidate-01/codex-received.json>)

## 五项复核

| 必测 ID | 结论与核对范围 |
|---|---|
| `pair-score` | 采纳。两版各 3/4，收入题关键退化，支出题修复。隔离测试覆盖元、万元、亿元的等值换算，以及来源页码、版本、来源编号和拒答的负例。 |
| `missing-retry` | 采纳。五种未判原因均有 API 证据。并发重放同号同内容仍为同一记录，同号不同内容为 409。迟到的第 1 次和重复的第 2 次保留历史，第 3 次生效，候选通过数从 0/4 到 1/4。 |
| `evidence-access` | 采纳。隔离测试与请求记录核对了身份、项目、实验、题号和版本边界，也覆盖了撤销权限与清单摘要损坏。旧规则的无可执行规则状态由 API 断言确认。来源原文、页码和摘录 SHA-256 已从原生浏览器截图读到。 |
| `portal-regression` | 采纳。确认 DSH 浏览器插件走过项目目录、退化筛选、来源、血缘、样本、超时和读取恢复。在 390×844 用键盘 Enter 打开单题证据，Escape 后焦点回到原用例。独立 Playwright 日志另覆盖旧入口和 503、403、404 的请求及控制台记录。 |
| `upgrade-contract` | 采纳。实际从 `0003_evaluation_experiments` 升级至 `0004_evaluation_outputs`。S2.1 原清单摘要 `ceb7a6fa…7323` 一致，Alembic 检查通过。后端生成的 OpenAPI 与冻结 JSON 逐字节一致，重新生成的 TypeScript 与仓库类型一致。 |

复核在新的隔离 PostgreSQL 18.6 上重跑后端 8 项、浏览器 11 项和前端契约检查。实跑和停机记录均已保存。 [复跑结果](<E:/Codex存储/KEI-Fabric-audits/s2-b/codex-review-candidate-01/postgresql-and-portal/result.json>) · [浏览器日志](<E:/Codex存储/KEI-Fabric-audits/s2-b/codex-review-candidate-01/postgresql-and-portal/browser.log>) · [契约核对](<E:/Codex存储/KEI-Fabric-audits/s2-b/codex-review-candidate-01/openapi-source-check.json>)

## 原报告中的差异

- 样本字段实际为 6 项，原报告写成 7 项。旧规则只采纳 API 未判证据。静态页面外壳返回 200，受保护的 API 才按访问情况返回 401、403 或 404。 [样本字段截图](<E:/Codex存储/KEI-Fabric-audits/s2-b/independent-deepseek-serve-03/shot-schema.png>)
- 相对 S2.1 已验收基线有 17 个实现路径变化。`0003` 迁移和 S2.1 实验测试已经在基线内。 [证据核对](<E:/Codex存储/KEI-Fabric-audits/s2-b/codex-review-candidate-01/evidence-check.json>)
- 独立证据实际记录 9 次隔离数据库起停，包括 2 次完整套件和 7 次浏览器服务。18 个数据库与网页端口均已停止监听。原索引仍包含一个停机隔离服务使用过的测试口令文件，报告中的无命中结论有误。核对只记录文件是否存在及其形态，证据按原件留存。 [停机与索引核对](<E:/Codex存储/KEI-Fabric-audits/s2-b/codex-review-candidate-01/evidence-check.json>)
- `Quality.tsx` 有一条正则冗余转义告警，构建与浏览器检查通过。该项随候选记录保留。 [前端检查](<E:/Codex存储/KEI-Fabric-audits/s2-b/codex-review-candidate-01/frontend-check.log>)

本次验收使用本地保存的答复。整号 S2 的全量测试、双轴审查和人工提交审查仍待进行。
