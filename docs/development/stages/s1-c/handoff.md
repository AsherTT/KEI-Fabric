# S1-C 本地运行交接

运行 scripts/collaboration.ps1 context 和 check，核对本轮固定候选和 [Spec](spec.md)。S1-B 基线及其独立报告已在 revision-30 归档。

在项目根加载 scripts/project-env.ps1。用 backend/.venv/Scripts/python.exe -X utf8 -B 执行 E:/Codex存储/KEI-Fabric-audits/s1-c/verify-local-queue.py，参数为同目录下的新证据目录。该入口创建独立 PostgreSQL，升级已有登记数据，执行并发提交、领取、恢复和取消检查，再关闭实例。利用既有后端和前端入口完成其余检查。该步验收 API 与执行进程。

使用项目内固定报告请求回传。核对候选前后摘要，并在报告中记录实际测试会话、实际模型、命令和原始证据。临时凭据用于隔离进程。

送测入口使用 node scripts/collaboration/dispatch_review.mjs S1.3。已启用的本机登录链接从标准输入读取。发送前出现连接异常或会话暂忙时，按同一请求最多检查三次。发送结果不明时查原生会话记录。先确认原生接收，再确认测试轮启动。可运行 node --test scripts/collaboration/test_dispatch_review.mjs 验证重试和去重路径。
