# S3.5 原生视觉补测技术复核

`s3-portal-api-candidate-01` 独立验收仍为 `blocked`。自定义 GLM 完成真实双视口操作与截图，随后两轮均收到插件资源上限 503。实际读图、写报告和回传由 Trae DeepSeek 完成。项目账本当前指定自定义 GLM，视觉结论和签署仍待指定验收者完成或取得用户明确替代授权。 [补测原报告](s3-portal-api-candidate-01-glm-supplement.md) · [原生归因及请求证据](<E:/Codex存储/KEI-Fabric-audits/s2-b/s3-portal-api/codex-review-candidate-01/visual-supplement-review/native-supplement-attribution.json>)

| 复核项 | 结论 | 证据 |
| --- | --- | --- |
| 固定候选和报告回传 | 通过 | 工作树和 E 盘冻结副本 138/138；主报告、补测报告、Spec、交接、测试计划摘要匹配。补测报告只进入原 Codex 会话一次。 [哈希与回执](<E:/Codex存储/KEI-Fabric-audits/s2-b/s3-portal-api/codex-review-candidate-01/visual-supplement-review/candidate-and-receipt.json>) |
| 原生视口和操作 | 采纳 | 第 10 轮的实际执行模型 `glm / glm-5.3-flash`。原始 CDP 事件 1668、1690 给出桌面 1440px 双列与窄屏 390px 单列。七张引用图片尺寸与原报告一致。隔离服务已停机。 [原生视觉证据](<E:/Codex存储/KEI-Fabric-audits/s2-b/s3-portal-api/glm-visual-supplement-01/visual-evidence.json>) |
| 亲自读图和签署 | 阻塞 | 自定义 GLM 第 10 轮导入三张截图后遇到 503，第 11 轮重试仍遇到 `plugin_resource_limit`。1793 切到 `trae / deepseek-v4.1-flash`；第 12 轮随后的图像输入有同一模型响应并写入报告，1881 由第 13 轮的同一模型回传。 |
| 导航遮挡观察 | 确认截图现象 | 同候选在 1440px、390px 分别滚动、读取实际视口。导航始终在 y=0，页面中段元素可命中；全页截图在滚动 160px 后将 56px 高导航画于 y=160，而视口截图始终从 y=0 开始。补测全页图的导航从 y=236 开始，行为与全页截图相符。 [实际视口测量](<E:/Codex存储/KEI-Fabric-audits/s2-b/s3-portal-api/codex-review-candidate-01/visual-supplement-review/sticky-observations.json>) · [视口截图](<E:/Codex存储/KEI-Fabric-audits/s2-b/s3-portal-api/codex-review-candidate-01/visual-supplement-review/viewport-1440-scrolled.png>)
| 未知题号 500 | 驳回引用 | 当前候选前次隔离实测返回 404，并记录 no-store。 [定向探针](<E:/Codex存储/KEI-Fabric-audits/s2-b/s3-portal-api/codex-review-candidate-01/unknown-case.json>)

主请求原生 GLM 后端 8 项、浏览器 13 项和功能矩阵的证据继续有效。历史报告原样留存。 [主报告技术复核](s3-portal-api-candidate-01-codex-review.md)
