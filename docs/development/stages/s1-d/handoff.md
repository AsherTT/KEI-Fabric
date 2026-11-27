# S1-D 本地运行记录交接

1. 运行 `scripts/collaboration.ps1 context` 和 `check`，核对候选前后摘要及 [Spec](spec.md)。S1.4 双回执归档于 revision 38。
2. 在项目根加载 `scripts/project-env.ps1`，构建前端。使用后端虚拟环境的 Python 运行 [隔离队列用例](<E:/Codex存储/KEI-Fabric-audits/s1-c/verify-local-queue.py>) 和 [隔离 Portal 用例](<E:/Codex存储/KEI-Fabric-audits/s1-c-portal/verify-portal-local.py>)，参数为各脚本审计目录下的新证据目录。Portal 用例追加 `--serve` 可供原生 DSH 浏览器连接。按 S1.4 交接用新的隔离口令与动态回环端口。
3. 原生浏览器先订阅 Console/Network 并确认收到监听自测标记。同一次调用内设置和量测 390px，再操作与截图。访问已登记项目的空历史，实测列表或详情读取失败重试。由草稿提交并真实执行后，检查历史、输入、版本、回执和窄屏键盘关闭，刷新详情。亲自查看截图，保留浏览器侧事件。
4. 常规网页回归若跳过 `registry.spec.ts`，使用隔离库单独实跑，可用 [现行登记脚本](<E:/Codex存储/KEI-Fabric-audits/s1-d/developer-01/verify-registry.py>) 并传入 S1-D 审计下新的证据父目录。归档原始证据、停机记录和实际模型轮次，通过现有报告入口回传。
