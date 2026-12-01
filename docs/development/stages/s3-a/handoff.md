# S3.1 逐题执行证据交接

1. 运行 `scripts/collaboration.ps1 context` 和 `check`，核对 [Spec](spec.md)、分支与 [E 盘候选副本](<E:/Codex存储/KEI-Fabric-audits/s2-b/s3-a/s3-a-candidate-01/manifest.json>)。清单 SHA-256 `b46655a785e384b4943b7808ffad6af0d78ed96e3fd0a2a828fef6154a1e3efa`，HEAD `e9f9336e28f48e7485baeb99d826cffd80f83c3f`。以已人审的 S2 冻结实现作为阶段基线。
2. 加载 `scripts/project-env.ps1`。运行 `scripts/backend.ps1 check`、`scripts/frontend.ps1 check`，再用项目 Python 执行 [已有隔离测试入口](<E:/Codex存储/KEI-Fabric-audits/s2-b/verify-comparison.py>)，证据写到 `E:/Codex存储/KEI-Fabric-audits/s2-b/s3-a/` 下新的子目录。核对从 `0004` 升级、旧记录、同号幂等、越权、证据破损及页端回读。记录停机与证据摘要。
3. 以相同入口 `--serve` 启动隔离回环服务。按 [S2 启动方式](../s2-b/handoff.md) 配置本次临时口令。用原生 `dsh-browser-cdp` 在旧实验的单题证据栏检查无证据，为候选收入题尝试 1 登记一次脱敏执行步骤，再刷新并展开查看。确认 390px 键盘、失败重试、原有来源及运行历史入口。保存实际网络、控制台和亲自查看的截图。结束后停止隔离服务并清理临时口令副本。
4. 用户指定的 E 盘 DSH 执行独立实测。按固定请求回传原始报告、实际模型、会话与轮次。Codex 核对三个必测项及候选摘要后登记复核。

隔离浏览器夹具的实验为 `00000000-0000-4000-8000-000000000002`，项目 `s2-comparison`，使用 `outputs/v2/income/1/evidence` 路径。先展开「候选执行证据 · 尝试 1」确认无记录，再登记下面的本地样例并查看回读。后端实测另以本地数值解析故障生成步骤。

```json
{
  "collector": "kei-local-fixture",
  "trace_id": "income-candidate-trace",
  "steps": [{"id": "parse-1", "name": "parse-local-amount", "kind": "tool", "started_at": "2026-11-28T01:00:00Z", "duration_ms": 2, "status": "failed", "error_code": "invalid-amount"}]
}
```

保存原生浏览器的网络响应、失败恢复、视口及键盘事件。先验证 CDP 控制台订阅能收到无敏感自检标记，再开始截图和请求核对。 [开发自检](evidence/developer-self-check.md)
