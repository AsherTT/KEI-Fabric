# S3.5 正式接入交接

1. 运行 context 和 check，核对 [Spec](spec.md)、分支、HEAD、历史 revision 76、用户继续指令与自定义 GLM 复核。基线为 S3.4 已验收原型。
2. 从真实实验的 ProjectExperiments 和 QualityTable 证据入口接入，复用现有 registry、诊断、问题、复测、实验输出及比较。用项目既有前端 API、组件和错误模式，最小改动补齐读回。
3. E 盘隔离运行后端、前端和浏览器矩阵，核对跨项目权限、刷新、失败重试与两题快照。留存命令、截图、停机和摘要。自检后冻结。
4. 将同候选交 E 盘 DSH 现有自定义 glm / glm-5.3-flash 的指定会话。独立浏览器与读图能力按实际记录。该自定义路由在 S3.4 读图失败，用户本轮要求后续用自定义 GLM。保留真实受阻证据，新的模型或视觉替代按用户实际授权。 [角色规则](../../../collaboration/roles-and-workflow.md)


## 固定候选与独立实测

候选 s3-portal-api-candidate-01，HEAD `e9f9336e28f48e7485baeb99d826cffd80f83c3f`，清单 SHA-256 `5b3a49720b9bbcf37560bf4e69e91f067fd73a38c3f16d4ea23f476ebd24e360`。验收前后核对工作树与 E 盘冻结副本的 138 项 SHA-256。 [冻结副本](<E:/Codex存储/KEI-Fabric-audits/s2-b/s3-portal-api/s3-portal-api-candidate-01/manifest.json>) · [差异路径](<E:/Codex存储/KEI-Fabric-audits/s2-b/s3-portal-api/implementation-delta.json>) · [Codex 开发自检](evidence/developer-self-check.md)

1. 在新隔离 PostgreSQL 上执行固定 Spec 四项。使用 [E 盘运行入口](<E:/Codex存储/KEI-Fabric-audits/s2-b/s3-portal-api/verify-portal.py>)。先执行 `./scripts/frontend.ps1 check`，再加载 `./scripts/project-env.ps1`。将 `PYTHONPATH` 指向项目的 `backend/src` 与 `backend/.venv/Lib/site-packages`，用本机 `python -X utf8 -B` 运行该入口，参数为上述审计目录下本轮独立证据子目录。运行入口要求新目录，保留命令、后端与浏览器日志、结果和停机回执。
2. DSH 原生浏览器连接使用隔离入口的 `--serve`、本轮随机的 `KEI_HUB_PORTAL_FIXTURE_PASSWORD` 和输出的 `fixture.json`。进入真实单题证据，验证本地身份后打开「诊断与复测」。隔离运行结束后在本轮证据子目录创建 `stop-fixture`，核对 `postflight.json`。
3. 使用原生 `dsh-browser-cdp` 实跑 1440px 和 390px，记录键盘、失败恢复、network、console、截图及本人读图所得。覆盖登记失败后原负责人、连接中断后同一复测、页面刷新、缺测和正式判分、已存判断与追加尝试。使用自定义 `glm / glm-5.3-flash`。能力受阻须保留原始证据并继续其余可执行检查，报告必测项和限制。
