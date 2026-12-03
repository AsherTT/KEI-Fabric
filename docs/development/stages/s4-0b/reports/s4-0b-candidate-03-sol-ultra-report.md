# S4.0b 候选 03 独立全量与 Edge 视觉复验

**裁定 `PASS`。** 候选 02 的零项目目录回跳缺陷在两个视口均已修复。全量 Playwright 30/30、隔离 PostgreSQL 后端 24/24、前端单测 4/4 通过。四张 Edge 截图均已逐张查阅。

## 候选与执行环境

- `s4-0b-candidate-03` 清单 `E:\通用Agent工作区\projects\evidence\s4-0b-candidate-03\manifest.json` 的 SHA-256 实算为 `1c97f72faf1157343ac0429e5ba0ff1fcd940b00369cdaf65adaff8d42b96368`，与派单一致。`dev` HEAD 为 `acf019716ab9ef16172160a7ec6cd8ff19dbb033`。执行前后核对 154 个清单成员的路径范围、字节数和 SHA-256，工作树、冻结源码和运行副本各自覆盖的范围均无漂移。对比候选 02 的清单，仅 `frontend/src/features/portal/ProjectRegistry.tsx` 和 `frontend/e2e/motion-shell.spec.ts` 改变。见 `integrity-before.json`、`integrity-after.json`、`candidate-02-to-03.json`。
- 按派单 GPT 6.2 Sol Ultra 执行，Orca dispatch `ctx_d15b3e6aae1e`。在 E 盘复制冻结前后端源码，按 `package-lock.json` 离线安装依赖。复用相同 `uv.lock` 的候选 02 Python 依赖，核对 `kei_hub` 实际从候选 03 运行副本导入。隔离 Uvicorn 同源提供 Vite 生产构建。运行时为 Node 24.21.0、Python 3.12.10、PostgreSQL 18.6、Playwright 1.65.0、Microsoft Edge 158.0.4370.45。见 `orca-worker-metadata.json` 和 `static/`。 [Microsoft Playwright](https://github.com/microsoft/playwright)
- `collaboration.ps1 context`、`check` 均退出 1，并报告 `实现漂移：AGENTS.md`。账本仍引用旧 `s3-close-candidate-05` 清单，其中 `AGENTS.md` 哈希为 `301b0e9c85753a40b7373fdf38831eb3ed457744e0c9a5ee5a38a653379d9edc`。工作树及候选 03 冻结清单中的该文件均为 `2df1aa20ebb83136fb0e86588ca9d93ab79794e46b01e10d975ffec21e4877f1`。本轮据派单的固定清单和 [S4.0b Spec](../spec.md) 执行。见 `collaboration-context.log`、`collaboration-check.log`。

## 全量回归

证据目录为 `E:\Codex存储\KEI-Fabric-audits\s4-0b\sol-ultra-c03\`。表中证据路径均相对该目录。

| 检查 | 实测结果 | 原始证据 |
| --- | --- | --- |
| `oxlint src tests e2e --deny-warnings` | 41 个文件，0 error、0 warning，退出 0 | `static/oxlint-json.log`、`static/oxlint-json.exit` |
| `tsc --noEmit` | 退出 0 | `static/tsc.exit`、`static/tsc.log` |
| `vite build` | 退出 0，生成生产构建 | `static/vite-build.log` |
| `npm test` | 4/4 通过，0 跳过 | `static/npm-test.log` |
| `ruff check src tests migrations` | 通过，退出 0 | `backend-full/ruff.log` |
| 隔离 PostgreSQL 全量 `pytest` | 24/24 通过，0 失败、0 错误、0 跳过。另验 Alembic 降级至 `0007_issue_retests` 后重升与 `alembic check` | `backend-full/pytest.xml`、`backend-full/commands.json` |
| 全量 `playwright test --workers=1 --retries=0` | 30/30 通过，0 失败、0 跳过、0 重试。包含认证、缓存回访、跨标签退出、470ms PaperTurn 中段帧及 CoverDeck | `browser-full/playwright.json`、`browser-full/playwright.log` |

`verified-results.json` 汇总了原始结构化结果，并逐例确认 Playwright 每条用例只有一次运行记录。全量运行服务端日志记录了一次 Windows asyncio `ConnectionResetError [WinError 10054]`，该轮全部用例通过。目录回跳的浏览器错误计数见下节。

## 目录回跳与访问边界

- **零项目新账号。** 双视口均实际选择 `TradeAgent`，点击退出并收到 HTTP 204，从保持原选择的登录链接进入注册。注册收到 HTTP 201，浏览器先到 `/portal/catalog?project=trade-agent`，授权列表返回 HTTP 200 和 `[]` 后将 URL 收敛为 `/portal/catalog`。从发起退出到新账号页面稳定，`GET /api/v1/projects/trade-agent` 为 0 次，控制台错误和 JavaScript 页面异常均为 0。项目区唯一状态是「当前身份没有可查看的项目。」，无项目快切器、旧项目详情、无权提示或「重试读取」。两次注册的服务端访问日志也确认列表返回后未读取旧项目。
- **原授权账号。** 退出新账号后走相同带参目录的登录回跳，双视口均保留 `/portal/catalog?project=trade-agent`，详情请求返回 HTTP 200，快切器选中 `TradeAgent`，项目行标注为当前页面，Agent 版本卡可见。控制台错误和 JavaScript 页面异常均为 0。
- **有项目账号跨项目访问。** 打开 `?project=hidden-project` 时，实际详情请求返回 HTTP 404，目录显示「项目不存在或无权访问。」，无未授权详情。点击可见的 `TradeAgent` 恢复到正常详情。主动访问未授权项目时，Edge 记录了对应的 404 资源错误。全量 `registry.spec.ts` 同时通过故障后重试和恢复用例。
- 独立 Edge 补测使用真实 Edge 二进制、真实账号表和 PostgreSQL 授权数据，全程无浏览器路由拦截。冻结套件的 `motion-shell.spec.ts` 另验证空目录收敛时保留无关查询参数和锚点、浏览器返回历史正确。证据见 `supplemental-visualc03/visual-observations.json`、`supplemental-visualc03/uvicorn.log` 和 `browser-full/playwright.json`。

## 逐张查阅的 Edge 截图

以下四张是回跳完成后的稳定页面。PNG 尺寸与 SHA-256 记录在 `verified-results.json`。桌面文档宽度与可用宽度均为 1425 px，窄屏均为 390 px，四张均无横向溢出。

| 状态 | 证据路径 | 视觉核验 |
| --- | --- | --- |
| 零项目新账号，1440×900 | `supplemental-visualc03/catalog-zero-project-retained-return-1440x900.png` | 已登记项目区只有零项目提示。公开只读示例在分隔线下方，两个示例可见。无快切器、TradeAgent 详情或重试按钮。 |
| 零项目新账号，390×844 | `supplemental-visualc03/catalog-zero-project-retained-return-390x844.png` | 窄屏完整显示空态和两个公开示例，空态与示例区层级清楚，标题及正文无挤压。无快切器或重试按钮。 |
| 原授权账号，1440×900 | `supplemental-visualc03/catalog-authorized-tradeagent-return-1440x900.png` | 面包屑快切器选中 TradeAgent，三个授权项目及所选项目的 Agent 版本卡可辨，公开示例接在项目区下方。 |
| 原授权账号，390×844 | `supplemental-visualc03/catalog-authorized-tradeagent-return-390x844.png` | 快切器、TradeAgent 项目行与版本卡同时可见，改动对比、运行历史链接易辨，随后显示公开示例区。 |

另查阅 `browser-full/browser/tests-browser-motion-470ms-正文推页双向位移，中间帧无叠印/paper-turn-mid.png`。旧页与新页内容在推页边界分别裁切，未见叠印。

## 清理

三轮隔离 PostgreSQL 数据目录均已移除。复查本轮记录的六个回环端口，监听数为 0。Uvicorn、Node、Edge、PostgreSQL 临时进程与浏览器 profile 残留数为 0。见 `process-release.json` 和各轮 `postflight.json`。工作树仅新增本报告，产品及测试源码按清单复算零漂移。
