# S1-C Portal 本地运行交接

先执行 scripts/collaboration.ps1 context 和 check，核对候选与 [Spec](spec.md)。本地提交与执行基础的独立验收记录在 revision-34。

在项目根加载 scripts/project-env.ps1。构建前端后，用 backend/.venv/Scripts/python.exe -X utf8 -B 执行 E:/Codex存储/KEI-Fabric-audits/s1-c-portal/verify-portal-local.py，参数为同审计目录下的新证据目录。该入口启动独立 PostgreSQL 并验证 390px 的实际草稿提交、失败重试、刷新、完成与取消。

追加 --serve 可在同一测试入口托管独立 Portal，供原生 DSH 浏览器实测。仅在测试进程环境中向 KEI_HUB_PORTAL_FIXTURE_PASSWORD 传入随机的 48 位十六进制口令。以输出中的回环端口登录 queue-review。用同一隔离口令和输出的数据库端口配置 kei_portal_s1c_test 的 kei_portal 用户，按需要运行 python -m kei_hub.modules.run_worker 一次或使用 scripts/backend.ps1 worker 持续领取。

记录正常、失败、终态与 390px 键盘操作，亲自查看截图。保留前后端检查、候选前后摘要、原始证据及实际服务结束记录。

通过集中台项目原有的报告入口送测及回传，确认同一请求的原生输入、实际模型和测试轮次。
