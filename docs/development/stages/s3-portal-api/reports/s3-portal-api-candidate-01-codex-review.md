# S3.5 原始报告技术复核

候选 `s3-portal-api-candidate-01` 保持待验收。自定义 GLM 完成了功能测试。限流后 Trae DeepSeek 阅读截图、撰写并回传了报告。原报告的全程 GLM 归因不成立，原生 1440px 视觉证据待补。同一候选的 138 项清单、冻结副本、原报告、Spec 和交接摘要全部相符，报告已实际进入原 Codex 会话一次。 [原始报告](s3-portal-api-candidate-01-glm.md) · [候选与收件校验](<E:/Codex存储/KEI-Fabric-audits/s2-b/s3-portal-api/codex-review-candidate-01/candidate-and-report.json>)

| 复核项目 | 处置 | 原因 |
| --- | --- | --- |
| 后端与 Portal 功能 | 采纳实测证据 | 自定义 `glm / glm-5.3-flash` 第 5 轮启动隔离全量，后端 8 项、浏览器 13 项通过。第 7 轮执行原生 DSH 交互。两轮夹具均有真实停机及临时库清理。 |
| 重复复测与快照 | 采纳独立实测 | GLM 发起的 Playwright 测试让首个请求提交成功后中断响应，再经 Portal 重试，实验数只增加 1。原生夹具记录真实诊断、两题输出、人工判断和追加尝试。原生响应阶段暂停本轮未复现。 |
| 视觉证据与报告签署 | 待补 | 第 7、8 轮的自定义 GLM 遭 429；第 9 轮实际使用 `trae / deepseek-v4.1-flash`，读取文件截图、写原始报告并回传。标作 1440px 的原生关键图片实测 485px；独立 Playwright 有真实 1440px 和 390px 图片。 |
| 未知题号 500 | 驳回 | 在当前候选的 PostgreSQL 隔离环境，通过正式诊断接口提交未知题号返回 404，且响应为 no-store。 |

原生事件 1121 和 1235 关联两轮隔离运行，1465、1490 记录 GLM 限流，1491 记录模型切换，1558、1577 关联报告写入和回传。1585 已恢复指定会话的自定义 GLM。 [按轮次归因](<E:/Codex存储/KEI-Fabric-audits/s2-b/s3-portal-api/codex-review-candidate-01/dsh-native-attribution.json>) · [后端全量](<E:/Codex存储/KEI-Fabric-audits/s2-b/s3-portal-api/glm-review-01/run-01/backend-postgresql.log>) · [浏览器全量](<E:/Codex存储/KEI-Fabric-audits/s2-b/s3-portal-api/glm-review-01/run-01/browser.log>) · [未知题号复测](<E:/Codex存储/KEI-Fabric-audits/s2-b/s3-portal-api/codex-review-candidate-01/unknown-case.json>)
