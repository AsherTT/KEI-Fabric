# S4.0a 候选 02 独立复验报告

**裁定为 `PASS`。** 候选 01 的两项 P1 均通过复验。候选 02 后端全量 24 项、前端单元 2 项、Playwright 全量 21 项全部通过，零跳过。桌面登录副标题为单行。

## 候选与环境

- 本机 Orca Dispatch `ctx_339820c6f727`。原生 worker 记录确认是该终端，provider 为 `gpt-6.2-sol`，终端显示 `GPT-6.2-Sol ultra`。本次 launch 选项未记录显式模型或推理强度，证据见 `orca-worker-identity.json`。这是用户指定的 GPT 同族独立复验。
- 实际分支 `dev`，HEAD `acf019716ab9ef16172160a7ec6cd8ff19dbb033`。以阶段 `spec.md`、`handoff.md`、用户模型分配、上轮报告及候选 02 清单为输入。
- `E:\通用Agent工作区\projects\evidence\s4-0a-candidate-02\manifest.json` 的实算和预期 SHA-256 均为 `52410eeccb62ddc2505548b63c98e7b9e0707615822810bfdf65d3bc4449b886`。工作树与冻结 `source/` 各核验 149 项 SHA-256 和字节数，均零漂移。候选范围一致，前端隔离副本 62 项零漂移。候选 01 至 02 共 11 个文件内容变化，文件集合一致。见 `integrity-and-results.json` 和 `candidate-01-to-02.json`。
- `collaboration.ps1 context` 和 `collaboration.ps1 check` 各退出 1，均报告 `实现漂移：AGENTS.md`。机器账本 revision 98 仍指向 S3 收尾 HEAD `e9f9336e28f48e7485baeb99d826cffd80f83c3f`。候选 02 冻结清单中的 `AGENTS.md` 核对通过，本轮使用派单所给清单复验。见 `collaboration-context.json` 和 `collaboration-check.json`。

## 全量命令与原始证据

证据根目录为 `E:\Codex存储\KEI-Fabric-audits\s4-0a\sol-ultra-c02`。后端使用 PostgreSQL 18.6 本地回环实例，在 E 盘新建数据库与日志。前端冻结副本重新构建为证据目录内的 `frontend/dist`，由 Uvicorn 以同源方式提供页面和 API。复用项目依赖和已冻结的测试夹具，每轮独立生成数据。

| 命令 | 退出码 | 结果与证据 |
| --- | --- | --- |
| `initdb`、`pg_ctl start` | 各 0，三个隔离实例 | 后端全量、浏览器全量、桌面补验。每轮完整参数见各自的 `commands.json` |
| `alembic upgrade head` | 0 | 空库迁移至 0008，`backend-full/upgrade-head.log` |
| `alembic downgrade 0007_issue_retests` | 0 | 0008 回滚至 0007，`backend-full/downgrade-0007.log` |
| `alembic upgrade head` | 0 | 回升至 0008，`backend-full/upgrade-head-again.log` |
| `alembic check` | 0 | 无新增迁移操作，`backend-full/alembic-check.log` |
| `ruff check src tests migrations` | 0 | 通过，`backend-full/ruff.log` |
| `pytest -o addopts= -v -ra -o cache_dir=… --junitxml …` | 0 | 24 通过、0 失败、0 错误、0 跳过，`test_auth.py` 16 项，`test_contract.py` 1 项。见 `backend-full/pytest.log`、`backend-full/pytest.xml` |
| `oxlint src tests e2e` | 0 | `static/oxlint.log` |
| `tsc --noEmit` | 0 | `static/tsc.log` |
| `vite build --outDir dist` | 0 | 生产构建通过，`static/vite-build.log` |
| `npm test` | 0 | 2 通过、0 失败、0 跳过，`static/npm-test.log` |
| OpenAPI 导出、`openapi-typescript` 生成、`git diff --no-index --exit-code` | 各 0 | 实际 API schema 与冻结 `openapi.json` 解析相等。重新生成的 `generated.ts` 字节相等。见 `static/commands.json`、`integrity-and-results.json` |
| 浏览器全量和桌面补验的 `alembic upgrade head` | 各 0 | `browser-full/upgrade-head.log`、`browser-visual/upgrade-head.log` |
| `playwright test --workers=1 --retries=0 --reporter=list,json --output …` | 0 | 21 通过，既有 15 项、认证 6 项，0 失败、0 跳过、0 flaky。见 `browser-full/playwright.log`、`browser-full/playwright.json` |
| `node frontend/audit-visual.mjs <输出目录>` | 0 | 对实际生产构建补查副标题、页面边界和旧 Basic 浏览器入口，`browser-visual/browser-observations.json` |
| `pg_ctl -m fast -w stop` | 各 0，三个隔离实例 | 各轮 `pg-stop.log`、`postflight.json` |
| `verify-integrity.py`、`git diff --check` | 各 0 | 最终完整性、测试计数、契约与工作树检查 |

## P1-01　诊断提交主体与 0007 存量

**通过。** `backend/migrations/versions/0008_auth_users_sessions.py:42–48` 新增可空的 `submitted_by`，回滚移除该列。`backend/src/kei_hub/api/experiments.py:228–251` 将鉴权得到的主体传给诊断模块，`backend/src/kei_hub/modules/verifier.py:205–242,266–283` 写入服务端主体并在读回时保留。

- `test_experiment_comparison.py:265–295` 在真实 0007 库写入存量诊断后迁移到 0008。迁移后 API、工作流响应和 PostgreSQL 均读到 `NULL`，后台完成诊断后仍保持 `NULL`。
- 同一全量测试在 `test_experiment_comparison.py:854–904` 覆盖另一名已注册项目成员用 Cookie 提交新诊断。客户端提供主体字段时返回 422，正常创建返回 202，响应与数据库均记录该成员。由另一授权操作者读取或重试，及 worker 完成诊断后，提交者保持原值。

## P1-02　本地操作者禁用与旧 Basic

**通过。** `backend/src/kei_hub/api/projects.py:98–160,167–186` 让 Basic 在已建档且禁用时拒绝，Cookie 会话继续校验账号激活状态。`backend/src/kei_hub/api/auth.py:140–145` 的 `/auth/me` 使用同一鉴权条件。

- `test_auth.py:218–265` 在真实隔离库先验证未建档时 Basic 可读项目并保持无用户记录，再建档并禁用该操作者。两种凭据的 `/auth/me` 均返回 200 与匿名体，项目直访 401、后台请求 403，旧入口 401 且无 `Location`、无 `Set-Cookie`。原有 Cookie 与 Basic 凭据同时出现也被拒绝，重新登录为 401。
- 在另一组已迁移的空账号库，旧 Basic 先完成项目及对照夹具初始化，实查 `users` 仍为 0 行。随后真实 Edge 访问 `/registry-access`，完成 Basic 导航，进入 `/portal/catalog` 并显示既有项目、收到 HttpOnly 会话。登出后恢复访客入口。见 `browser-visual/account-preflight.json` 和 `browser-visual/browser-observations.json`。
- 诊断迁移测试也在从 0003 至 0007 的过程中使用旧 Basic 验证既有项目 API。验收覆盖迁移后的新前端和迁移前的旧项目 API。

## 桌面登录副标题和回归

实查 1440×900 浏览器截图，标题下「输入工作邮箱或本地操作者账号，继续上次的项目与对比。」完整显示在一行。独立布局检测读取文本布局矩形，副标题为 1 行，文本宽 351 px，完整落在 376 px 宽的容器内。页面宽高均为 1440×900，两张厚卡与右侧表单没有重叠。正常桌面补验中无 console 错误或警告、页面异常或 HTTP 错误。见 `browser-visual/login-1440x900.png`、`browser-visual/login-cockpit-detail.png` 与 `browser-visual/browser-observations.json`。

全量 Playwright 覆盖桌面与 390×844 登录注册、断连恢复、注册聚焦、匿名示例、Portal 登录及登出，以及 15 项既有工作流。全量 Uvicorn 日志记录一次 Windows asyncio `WinError 10054` TCP 连接重置，服务继续运行，21 项全部通过。保留完整原始日志。

## 清理

三个临时 PostgreSQL 已停止并清理数据目录。全量及补验 Uvicorn 已退出，测试浏览器已关闭，本轮分配的端口 `52092/52093`、`52190/52191`、`52985/52986` 均无监听。桌面补验脚本请求关闭 Uvicorn 后 Windows 返回退出码 1，进程与端口均已确认释放。见各轮 `postflight.json`、`browser-visual/uvicorn-lifecycle.json` 和 `process-release.json`。

工作树中只新增本报告。产品、测试、协作账本和 Git HEAD 均保持原值。本报告支持 S4.0a 小阶段复验裁定，整号 S4 验收和人工审查仍按项目规定执行。

