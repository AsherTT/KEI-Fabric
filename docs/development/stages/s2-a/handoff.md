# S2.1 本地冻结题本交接

1. 运行 `scripts/collaboration.ps1 context` 与 `check`，对照 [Spec](spec.md)、当前任务的实现清单和仓库外冻结副本。基线为已授权提交的 S1 本地 `dev`。保留验证前后摘要。
2. 加载 `scripts/project-env.ps1`。使用后端虚拟环境的 Python 运行 [隔离实测入口](<E:/Codex存储/KEI-Fabric-audits/s2-a/verify-postgresql.py>)，传入 S2-A 审计目录下新的证据子目录。该入口启动只监听动态回环端口的 PostgreSQL，以 `KEI_HUB_S2A_TEST_DATABASE_URL` 运行 `tests/test_experiments.py`。从 `0002_evaluation_runs` 升级，随后校验权限、旧运行、清单、重试和回滚负例。保留命令、结果和测试数据库停止记录。
3. 运行 `scripts/backend.ps1 check` 与 `scripts/frontend.ps1 check`，核对 OpenAPI 和生成类型。S2.1 入口为后端 API，Portal 现有导航和业务请求范围沿用 S1。本步通过 API 实测新增权限、状态码、持久化与读回，记录浏览器适用性。
4. 按账本指定的实际独立验收角色执行。保存按 Spec ID 对应的证据、原生会话与实际模型轮次，通过项目报告入口回传。缺测和已确认的阻塞分别登记。
