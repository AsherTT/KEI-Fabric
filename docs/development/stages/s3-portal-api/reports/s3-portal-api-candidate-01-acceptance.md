# S3.5 独立验收与技术复核

S3.5 验收通过。候选 `s3-portal-api-candidate-01`，`dev`，HEAD `e9f9336e28f48e7485baeb99d826cffd80f83c3f`。清单 SHA-256 `5b3a49720b9bbcf37560bf4e69e91f067fd73a38c3f16d4ea23f476ebd24e360`，工作树和 E 盘冻结副本各 138 项一致。候选保留未提交状态。

自定义 `glm / glm-5.3-flash` 完成功能全量和原生双视口操作。隔离 PostgreSQL 后端 8 项、浏览器 13 项通过。原生第 7 轮保存功能结果，第 10 轮取得 1440×900 与 390×844 度量和截图。 [主功能复核](<s3-portal-api-candidate-01-codex-review.md>) · [补测复核](<s3-portal-api-candidate-01-codex-supplement-review.md>) · [原生执行证据](../evidence/s3-portal-api-candidate-01-acceptance/native-execution-and-visual.json)

用户于 2026-11-29 20:31（上海时间）回复「授权吧」，同意由 `trae / deepseek-v4.1-flash` 代验本冻结候选的截图阅读、视觉结论与签署。实际读图和写入在第 12 轮，回传在第 13 轮。原报告的署名由原生执行证据校正。 [用户授权](../evidence/s3-portal-api-candidate-01-acceptance/user-visual-authorization.json) · [原始补测报告](<s3-portal-api-candidate-01-glm-supplement.md>)

| 必测项 | 复核结论 |
| --- | --- |
| portal-issue | 通过。自定义 GLM 验证退化题发起诊断、读回原判和来源、登记实际负责人、刷新及失败恢复。 |
| portal-retest | 通过。自定义 GLM 验证修复版本、两题选择、正式判分和中断重试的幂等。 |
| portal-decision | 通过。自定义 GLM 验证待判断、暂缓与可采纳，以及判断时的两题快照和后续追加。 |
| portal-regression | 通过。自定义 GLM 验证旧入口回归、键盘、错误恢复及原生双视口操作。Trae DeepSeek 按本次授权完成视觉项。 |

导航遮挡在同候选上复核为全页截图合成现象，实际滚动视口的导航保持顶部。未知题号在隔离环境实测返回 404。 [滚动度量](<E:/Codex存储/KEI-Fabric-audits/s2-b/s3-portal-api/codex-review-candidate-01/visual-supplement-review/sticky-observations.json>) · [未知题号探针](<E:/Codex存储/KEI-Fabric-audits/s2-b/s3-portal-api/codex-review-candidate-01/unknown-case.json>)

[独立验收回执](../evidence/s3-portal-api-candidate-01-acceptance/independent-test.json) · [技术复核回执](../evidence/s3-portal-api-candidate-01-acceptance/codex-review.json)
