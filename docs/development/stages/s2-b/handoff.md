# S2.2 双版本逐题回归交接

1. 运行 `scripts/collaboration.ps1 context` 与 `check`。对照 [Spec](spec.md)、台账中的实现清单和 [E 盘冻结副本](<E:/Codex存储/KEI-Fabric-audits/s2-b/s2-b-candidate-01/manifest.json>)，保留测试前后摘要。S2.1 的已验收基线留在 [revision 50](../../../collaboration/history/revision-50.json)。
2. 运行 `scripts/backend.ps1 check` 和 `scripts/frontend.ps1 check`。加载 `scripts/project-env.ps1`，用项目 `backend/.venv/Scripts/python.exe -X utf8 -B` 运行 [隔离实测入口](<E:/Codex存储/KEI-Fabric-audits/s2-b/verify-comparison.py>)，位置参数为 `E:/Codex存储/KEI-Fabric-audits/s2-b/` 下新的证据目录。默认运行 PostgreSQL 升级、后端和网页回归，最后记录数据库停机。若单独运行 `--serve`，在启动进程设置 `KEI_HUB_COMPARISON_FIXTURE_PASSWORD` 为随机 48 位十六进制串，使用 `fixture.json` 给出的端口和操作者名。用完后在本次证据目录创建空文件 `stop-fixture`，等待 `postflight.json` 记录停机。
3. 在原生 DSH 用 `dsh-browser-cdp` 进入项目 `s2-comparison` 的回归实验。检查两版 3/4、关键退化、单题证据、样本字段、血缘和错误重试。超时实验先显示候选 0/4，向该实验的 `outputs/v2/income/3` 提交 `{"kind":"answer","text":"0.012 亿元"}` 后刷新比较，应为 1/4，候选已判 1、未判 3。核对匿名和 `s2-comparison-private` 的访问、390px 键盘、network/console 和已亲自查看的截图，保留服务结束记录。
4. 沿固定请求回传结果。记录实际模型、DSH 会话和轮次，逐项对应 Spec。容量接续时保留原请求号，新会话核对原生接棒后将旧 ID、新 ID 和验证记录回传 Codex。

显式判定方式用 `method` 冻结。`amount` 读取单一金额及元、万元或亿元，`citation_page` 核对结构化 `citation` 的 `source_id`、`version_id`、`page`，`refusal` 与冻结文字比较。缺少 `method` 的旧用例有答复时显示无可执行规则。开发记录见 [开发自检](evidence/developer-self-check.md)。
