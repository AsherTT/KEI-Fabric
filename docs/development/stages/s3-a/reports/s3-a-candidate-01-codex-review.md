# S3.1 s3-a-candidate-01 技术复核

三项必测通过。复核对象为 `dev` 上的 `s3-a-candidate-01`，HEAD `e9f9336e28f48e7485baeb99d826cffd80f83c3f`，清单 SHA-256 `b46655a785e384b4943b7808ffad6af0d78ed96e3fd0a2a828fef6154a1e3efa`。工作区与 E 盘冻结副本的 130 个成员逐项匹配，65 项独立证据的摘要均匹配。Spec、交接和原报告与固定请求核对一致。 [候选清单](../evidence/s3-a-candidate-01.json) · [原报告](s3-a-candidate-01-deepseek.md) · [证据核对](<E:/Codex存储/KEI-Fabric-audits/s2-b/s3-a/codex-review-candidate-01/evidence-check.json>)

## 原生测试身份与回传

请求 `63a199c6-0d64-5854-8010-0f34e2c8fc7b` 在用户指定的 E 盘 DSH 会话 `session-a1a07f28-e53d-4ad8-af32-07044e643fa3` 只出现一次。第 7 轮的 52 条模型响应均为 `trae / deepseek-v4.1-flash`，该轮原生结束原因为 `completed`。 [原生 DSH 记录定位](<E:/Codex存储/KEI-Fabric-audits/s2-b/s3-a/codex-review-candidate-01/dsh-native-verified.json>)

原报告所列 `01a21d2f-08af-72b2-a702-26f3a12b6e41` 是请求登记的 Codex 路由起点。报告沿接续链实际送达 `01a2213f-5396-7fc2-9154-7958ff583bda` 的原生轮次 `01a22259-8808-7433-9bce-8ac242e867f1`，收件恰好一条。报告 SHA-256 `e7e553cd424bb3ef322f4a8fa0932967b4eb130f67cd7ccb1ad88aa034674f93` 与文件、DSH 回执及 Codex 收件一致。技术复核由后继 `01a22261-ff86-7ba1-b698-55f9c64137ce` 的 `gpt-6.2-sol / max` 在原生轮次 `01a22262-004e-7462-ad43-8c13b5dd7296` 完成。 [原生收件核对](<E:/Codex存储/KEI-Fabric-audits/s2-b/s3-a/codex-review-candidate-01/codex-received.json>) · [复核身份](../evidence/s3-a-candidate-01-acceptance/codex-native.json)

## 验收矩阵

| 必测 ID | 结论与依据 |
|---|---|
| `attempt-scope` | 通过。实际尝试可登记，同内容顺序与并发写入均幂等，异内容返回 409。匿名、跨项目及未知版本、题号和尝试被拒。隔离测试覆盖原始日志、凭据字段、无时区时间和重复步骤编号。 [API 检查](<E:/Codex存储/KEI-Fabric-audits/s2-b/s3-a/independent-deepseek/api-scope-probes.json>) · [后端实跑](<E:/Codex存储/KEI-Fabric-audits/s2-b/s3-a/independent-deepseek/full-suite/backend-postgresql.log>) |
| `evidence-readback` | 通过。隔离 PostgreSQL 从 `0004_evaluation_outputs` 升到 `0005_attempt_evidence`，旧清单和比较判定按原值读回。证据可回读步骤和 SHA-256，迟到证据留在原尝试。缺失、删除和摘要损坏由 API 断言确认，比较判定保持原值。损坏状态的页面文案由组件实现确认，原生浏览器现场覆盖无证据、可用和读取失败。 [后端断言](../../../../../backend/tests/test_experiment_comparison.py) · [证据组件](../../../../../frontend/src/features/portal/AttemptEvidence.tsx) |
| `portal-evidence` | 通过。DSH 原生浏览器收到控制台自检标记，实际阻断候选收入题的证据读取，解除后重试返回 200。桌面实跑显示步骤、状态、耗时和错误编号。390×844 下键盘展开，Escape 关闭后焦点归还原用例。原有比较、来源与运行历史入口均实跑。 [原生事件定位](<E:/Codex存储/KEI-Fabric-audits/s2-b/s3-a/codex-review-candidate-01/dsh-native-verified.json>) · [读取失败](<E:/Codex存储/KEI-Fabric-audits/s2-b/s3-a/independent-deepseek/03-evidence-read-failure-1440.png>) · [窄屏键盘](<E:/Codex存储/KEI-Fabric-audits/s2-b/s3-a/independent-deepseek/05-evidence-390-keyboard.png>) |

## 原报告勘正

- 相对已人审的 S2 冻结基线有 14 个实现路径变化。原报告写作 13 个，差异列表漏列 `frontend/src/api/client.ts`。 [增量清单](<E:/Codex存储/KEI-Fabric-audits/s2-b/s3-a/s3-a-review-scope.json>)
- 额外 API 检查文件有 10 条。重复步骤、匿名写入及并发幂等由隔离后端测试证明。 [API 检查](<E:/Codex存储/KEI-Fabric-audits/s2-b/s3-a/independent-deepseek/api-scope-probes.json>) · [后端断言](../../../../../backend/tests/test_experiment_comparison.py)
- 独立原始证据有 7 张截图。DSH 原生日志可确认 DeepSeek 打开了前 5 张。第 6、7 张的原生操作、结果和截图齐备，Codex 已查看全部 7 张。 [窄屏焦点归还](<E:/Codex存储/KEI-Fabric-audits/s2-b/s3-a/independent-deepseek/06-evidence-390-closed.png>) · [运行历史](<E:/Codex存储/KEI-Fabric-audits/s2-b/s3-a/independent-deepseek/07-run-history-1440.png>)
- 独立实测有 3 次隔离起停，包括 1 次完整套件和 2 次浏览器服务。相应的停机与清理记录齐备。 [完整套件](<E:/Codex存储/KEI-Fabric-audits/s2-b/s3-a/independent-deepseek/full-suite/postflight.json>) · [第一次浏览器服务](<E:/Codex存储/KEI-Fabric-audits/s2-b/s3-a/independent-deepseek/serve-01/postflight.json>) · [第二次浏览器服务](<E:/Codex存储/KEI-Fabric-audits/s2-b/s3-a/independent-deepseek/serve-02/postflight.json>)

## 复跑与观察

接续前，Codex 在同一候选上隔离复跑 PostgreSQL 后端 8 项和 Playwright 浏览器 11 项，全部通过。前端类型与构建检查通过，`Quality.tsx` 留有 1 条既有的正则冗余转义告警。隔离服务已停止，复核时相关 8 个端口均无监听。 [复跑结果](<E:/Codex存储/KEI-Fabric-audits/s2-b/s3-a/codex-review-candidate-01/postgresql-and-portal/result.json>) · [停机记录](<E:/Codex存储/KEI-Fabric-audits/s2-b/s3-a/codex-review-candidate-01/postgresql-and-portal/postflight.json>) · [前端检查](<E:/Codex存储/KEI-Fabric-audits/s2-b/s3-a/codex-review-candidate-01/frontend-check.log>)

折叠时组件继续挂载，再展开时由 `enabled` 变更对陈旧查询触发读取。页面对 404 和网络故障使用相同的读取失败提示，从未登记和已移除的证据均返回 `missing`，符合当前 Spec 的状态要求。验收使用本地确定性样例，结果适用于 S3.1 的三项矩阵。 [证据组件](../../../../../frontend/src/features/portal/AttemptEvidence.tsx) · [Spec](../spec.md)
