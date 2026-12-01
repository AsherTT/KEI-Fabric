# S3.5 原生视觉补测

沿用主请求 9d59b358-17d9-50c3-8771-42f9aed03850 和候选 `s3-portal-api-candidate-01`。使用指定 DSH 会话 session-7d75edb0-f9ac-478a-b34a-92ba6faf81a7 的 `glm / glm-5.3-flash`。复核日志已确认该模型完成全量测试和原生浏览器交互，第 7、8 轮遭限流，随后另一个模型阅读了截图并回传报告。原有功能实测记录可引用。 [技术复核](../reports/s3-portal-api-candidate-01-codex-review.md)

1. 对照新补测请求与原请求的 Spec、交接、候选 SHA-256。前后核对工作区与 E 盘冻结副本的 138 项清单。依交接的 `verify-portal.py --serve` 开新隔离夹具，证据留在 `E:/Codex存储/KEI-Fabric-audits/s2-b/s3-portal-api/glm-visual-supplement-01`。结束后停机并记录回执。
2. 按原生 `dsh-browser-cdp` 的 ego-browser 说明，实际测试 1440×900 与 390×844。可用 `page.cdp("Emulation.setDeviceMetricsOverride", {width, height, deviceScaleFactor: 1, mobile: false})` 和 `Page.getLayoutMetrics` 验证宽高。桌面宽度得实际进入两列布局，窄屏逐列验证和键盘走查。用原生工具截取真实待判断或判断已记录、原始证据、失败恢复。保存 DOM 度量、network/console 与 PNG 宽高。截图通道若返回宿主窗口宽度，可在核实实际页面视口后使用 `page.cdp("Page.captureScreenshot", ...)` 直接保存原始 PNG。
3. 自定义 GLM 在该轮亲阅截图并写出每张关键图的观察结论，逐张读图以便定位限流或工具受阻。复用已有 GLM 的全量与行为证据，补当前模型签署的结论与限制。遇到限流保留实际状态及已完成项，沿用原模型和请求。
4. 原报告保持原样。在 `docs/development/stages/s3-portal-api/reports/s3-portal-api-candidate-01-glm-supplement.md` 保存补测报告，再由完成补测的本会话用新请求号回传 Codex。交付前确认原始图片与实际视口相符。
