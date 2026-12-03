# S4.0c 候选 02 独立全量复验

**裁定 `PASS`。** 候选 01 的三项缺陷均通过独立复验。隔离 PostgreSQL 后端 34/34、前端单测 4/4、真实 Edge Playwright 30/30。OpenAPI 和 TypeScript 类型与冻结件逐字节一致。逐张检查了 8 张真实 Edge 截图，覆盖两种视口下的登录后目录、只读项目和独立问题单的复测与裁定。

## 冻结范围与环境

- 分支 `dev`，HEAD `acf019716ab9ef16172160a7ec6cd8ff19dbb033`。候选清单 `E:\通用Agent工作区\projects\evidence\s4-0c-candidate-02\manifest.json` 的 SHA-256 实算为 `41a3c31e9415cd74e1b47b72ca8992ccda19d1a80134230920d8f9dd504aa9a0`，与派单一致。
- 运行前后分别验证 156 个清单文件的字节数和 SHA-256。工作树、冻结副本和工作树实现文件集合均零漂移。运行副本包含 127 个清单文件，核查结束后复算亦一致。对比候选 01 清单确认为五个文件有差异，分别是 `backend/src/kei_hub/api/projects.py`、`backend/src/kei_hub/modules/experiments.py`、`backend/src/kei_hub/modules/projects.py`、`backend/tests/test_s4_0c_hardening.py`、`frontend/openapi.json`。见 `hash-before.json`、`hash-after.json`。
- 实际执行者为 `gpt-6.2-sol`、`ultra`，由本机 Codex 进程参数核实。Orca dispatch `ctx_9a1d1062948d`。使用 E 盘冻结运行副本与现有依赖，确认 Python 从副本导入产品代码。版本为 Python 3.12.10、PostgreSQL 18.6、Node 24.21.0、Playwright 1.65.0、Microsoft Edge 158.0.4370.45。见 `audit-identity.json`、`orca-worker-metadata.json`、`verified-results.json`。
- `collaboration.ps1 context` 与 `check` 仍退出 1，报 `实现漂移：AGENTS.md`。协作账本引用 S3 候选 05，其 `AGENTS.md` 哈希以 `301b0e9c` 开头，S4.0c 冻结清单和工作树实值均以 `2df1aa20` 开头。本轮采用派单固定的 S4.0c 清单、Spec 与交接。S3 账本漂移仍待维护。见 `collaboration-context.log`、`collaboration-check.log`。[S4.0c Spec](../spec.md) · [S4.0c 交接](../handoff.md)

下文证据路径相对于 `E:\Codex存储\KEI-Fabric-audits\s4-0c\sol-ultra-c02\`。

## 候选 01 三项缺陷的独立复验

| 验收项 | 结果 | 原始证据 |
| --- | --- | --- |
| P2 · v2 跨 PostgreSQL 会话时区重试 | 同一数据库、同一实验 ID 和请求体。分别用 `Asia/Shanghai` 和 `UTC` 的独立连接池提交，数据库后端 PID 分别为 `142756` 和 `143036`，两个 POST 均返回 201，随后 GET 返回 200。三份响应体逐字节一致，v2 摘要实算为 `1c0952cc67d2a80687de7df23e89b94c8bb653d364e84390ded48500fc03db1e`。同一数据库中的历史 v1 原始快照与摘要保持，摘要实算为 `ceb7a6fa02ed8311921a6dd9bafa2adee285e693d0b8a0d4005b9bb6e4967323`。另将一份 v2 快照按候选 01 格式保存为 `+08:00`，GET 和同请求重试都返回原快照和原摘要，改变候选顺序仍返回 `409 IDEMPOTENCY_CONFLICT`。 | `supplemental-full/v2-timezone-retry.json`、`supplemental-full/v2-previous-format.json` |
| P2 · 无参列表兼容及按时间排序 | 核验 S4.0b 候选 03 的清单和 17 个后端源码文件后，用它在同一隔离数据库写入两条历史 v1 数据，随后对比新旧无参 GET 的五条完整结果。旧 API 与候选 02 两种会话时区的行顺序和每个字段均相同，保留原始 `Z` 字符串。升序将 `2026-11-28T01:00:00Z` 排在 `2026-11-28T01:00:00.500000Z` 前，降序相反。 | `supplemental-full/v1-list-ab.json` |
| P3 · 三个列表的分页整数边界 | `/api/v1/projects`、项目实验列表和运行列表传入 `offset=9223372036854775808` 均返回 422，校验位置为 `query.offset`。传入最大合法值 `9223372036854775807` 均返回 200、空数组及原总数。实时 OpenAPI 的三个参数均声明同一上界。 | `supplemental-full/offset-boundaries.json`、`frontend/openapi-byte-check.json` |

三项修复对应的 PostgreSQL 回归测试也在后端全量中通过。同一轮还覆盖诊断的短事务、租约回收、检查点和僵尸写入拒绝，以及多候选冻结、结构化冲突、独立问题单和存量迁移、分页及项目角色。

## 全量执行结果

| 检查 | 结果 | 原始证据 |
| --- | --- | --- |
| Alembic 空库往返 | `upgrade head → downgrade 0008_auth_users_sessions → upgrade head → alembic check`，四步退出 0，无待生成操作。全量中的带存量数据往返用例也通过。 | `backend-full/commands.json`、`backend-full/alembic-check.log`、`backend-full/pytest.xml` |
| Ruff、pytest | `ruff check src tests migrations` 退出 0。真实隔离 PostgreSQL 上 34/34，0 失败、0 错误、0 跳过。 | `backend-full/ruff.log`、`backend-full/pytest.log`、`backend-full/pytest.xml` |
| 实时 OpenAPI 和 TypeScript | 从候选应用调用 `app.openapi()` 导出，JSON 为 121,649 字节，SHA-256 `ddf50ef290711ebc82a9e7528737d3717f65f87f7087d1183f765fa4d9ee9cf2`。用 `openapi-typescript` 7.13.0 生成类型，为 74,059 字节，SHA-256 `5eb884a311073b85e3be646cbf8bf248ed4224a74386857d21c74272593b52a6`。两个文件均与冻结件逐字节相同。第一次生成遇到 Windows 中文绝对路径的 URI 转义问题，复跑时通过同一输入文件的 ASCII 短路径生成。 | `frontend/openapi-byte-check.json`、`frontend/openapi-typescript.log`、`frontend/openapi-typescript-ascii.log` |
| 前端静态检查和单测 | `oxlint src tests e2e --deny-warnings` 检查 41 个文件，0 error、0 warning。`tsc --noEmit`、`vite build` 退出 0。`npm test` 4/4，0 失败、0 跳过。 | `frontend/oxlint-json.log`、`frontend/commands.json`、`frontend/tsc.log`、`frontend/vite.log`、`frontend/npm-test.log` |
| 全量 Edge Playwright | 30/30，单 worker、0 重试、0 跳过、0 flaky。逐项检查 JSON，每例只有一次通过记录。全量回环服务器日志有 5 条 Windows Proactor 连接关闭回调 `WinError 10054`，套件退出码 0。独立视觉轮日志无该异常。 | `browser-full/playwright.json`、`browser-full/playwright.log`、`verified-results.json` |

## 真实 Edge 双视口视觉复查

通过 Playwright `msedge` 通道实际运行 Edge，CDP 回报 `Edg/158.0.4370.45`。浏览器直接访问候选 Vite 构建产物、Uvicorn API 和隔离 PostgreSQL，视觉流程中未拦截请求。登录回跳、诊断执行、问题单、两题复测、裁定、刷新后读回和只读账号查询均实际完成，页面异常、控制台错误和失败请求各为 0。诊断 ID 为 `19cc30ff-f15d-583c-8976-9c59f8d36531`，独立问题单 ID 为 `3f7cad66-3440-4000-b048-d91c73d14667`，与复测的 `issue_id` 一致。两道复测题均通过，裁定为 `adoptable`。见 `supplemental-full/observations.json` 和 `supplemental-full/uvicorn.log`。[Playwright Edge 通道文档](https://github.com/microsoft/playwright/blob/main/docs/src/browsers.md)

以下八张截图已逐张打开检查。PNG 尺寸及哈希见 `verified-results.json`。两种视口均无横向溢出。

| 页面状态 | 1440×900 截图 | 390×844 截图 | 视觉核验 |
| --- | --- | --- | --- |
| 登录后目录 | `supplemental-full/catalog-1440x900.png` | `supplemental-full/catalog-390x844.png` | 桌面已授权项目、TradeAgent 选中态、版本区和公开样例层次清楚。窄屏同一选择和版本卡入口可见，项目逐行堆叠。 |
| 已开独立问题单，建立复测 | `supplemental-full/issue-opened-1440x900.png` | `supplemental-full/issue-opened-390x844.png` | 两端都可读完整折行的独立 UUID、负责人、两个选择控件和建立按钮。原始证据在桌面右列，窄屏移到表单下方。 |
| S3 裁定录入后刷新 | `supplemental-full/recorded-verdict-1440x900.png` | `supplemental-full/recorded-verdict-390x844.png` | 两端可读「判断已记录」「可采纳」、同一问题单 UUID 与判断依据。原错题从 210 万元未通过变为 120 万元通过，对照题修复前后均通过。窄屏三列表格内文字正常折行，记录时间仍可见。 |
| 只读成员项目 | `supplemental-full/readonly-project-1440x900.png` | `supplemental-full/readonly-project-390x844.png` | 只读账号的授权目录仅列出 `s2-comparison`。两端均可辨认四条版本、改动对比及运行历史入口。另通过该账号读回同一问题单和已裁定复测。 |

## 清理

三套临时 PostgreSQL 均由 `pg_ctl stop` 正常停机，数据目录已移除。Edge 和其临时 profile 已退出，视觉补测 Uvicorn 在截图完成后由运行器终止，Playwright 测试服务器随套件退出。本轮为后端、全量浏览器和视觉补测分别记录的六个端口 `63771`、`63772`、`63972`、`63973`、`64431`、`64432` 均无监听，进程清单无本次试验残留。证据见各轮 `postflight.json`、`supplemental-full/uvicorn-lifecycle.json`、`process-observation.json` 和 `verified-results.json`。

交付仅为本报告及 E 盘审计证据。产品及测试源码复算为零漂移。S4.0c 独立验收结束，按固定交接停在本阶段。
