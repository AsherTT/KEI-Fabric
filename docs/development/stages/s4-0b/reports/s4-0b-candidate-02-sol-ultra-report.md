# S4.0b 候选 02 独立复验报告

**裁定为 `NEED_FIX`。** 原 P1 退出响应丢失和原 P2 对比标题残留均已修复。后端 24/24、前端单测 4/4、全量 Playwright 29/29、P1/P2 专项 3/3 均通过。新增视觉验收发现一项目录状态缺陷。无项目新账号注册回跳保留上一账号的项目选择时，目录在确认授权列表为空后仍读取旧项目，收到 HTTP 404，并同时显示空态和「重试读取」。1440×900、390×844 均复现，390×844 的正常退出流程也复现。

## 候选与执行环境

- `s4-0b-candidate-02` 清单 SHA-256 实算 `92104d9579de116eaf3432508746c356f8a9fd18910273df3aab59926bffd4e2`，与派单一致。工作树、冻结源码的 154 个清单成员在测试前后按路径、字节数和 SHA-256 全部吻合。`dev` HEAD 为 `acf019716ab9ef16172160a7ec6cd8ff19dbb033`。与候选 01 相比 4 个文件变化，分别为 `SessionAccess.tsx`、`Portal.tsx`、`ProjectExperiments.tsx`、`motion-shell.spec.ts`，新增 Playwright 用例 3 项。见 `integrity-before.json`、`integrity-after.json` 和 `candidate-01-to-02.json`。
- 按派单使用 GPT 6.2 Sol Ultra，Orca dispatch 为 `ctx_dd684e121a70`。在 E 盘独立复制候选前后端源码，安装同锁的 npm 依赖，生产构建由隔离 Uvicorn 同源提供。Python 离线同步缺少缓存，在线同步下载未完成，改用候选 01 相同 `uv.lock` 的已安装依赖，验证 `kei_hub` 实际从候选 02 副本导入。运行时为 Node 24.21.0、Python 3.12.10、PostgreSQL 18.6、Microsoft Edge 158.0.4370.45。见 `static/`、`audit-process-ancestry.json` 和 `orca-worker-identity.json`。[Microsoft Playwright](https://github.com/microsoft/playwright)
- `collaboration.ps1 context` 与 `check` 均退出 1，报告 `实现漂移：AGENTS.md`。当前账本仍指向 S3 候选 05，旧清单的 `AGENTS.md` SHA-256 为 `301b0e9c85753a40b7373fdf38831eb3ed457744e0c9a5ee5a38a653379d9edc`。本次 S4.0b 候选清单、工作树与冻结源码上的该文件哈希均为 `2df1aa20ebb83136fb0e86588ca9d93ab79794e46b01e10d975ffec21e4877f1`。测试以派单的固定清单和 [S4.0b Spec](../spec.md) 为准。见 `collaboration-context.log` 与 `collaboration-check.log`。

## 机器回归

证据根目录为 `E:\Codex存储\KEI-Fabric-audits\s4-0b\sol-ultra-c02\`。以下路径均相对于该目录。

| 检查 | 实测结果 | 原始证据 |
| --- | --- | --- |
| `oxlint src tests e2e --deny-warnings` | 41 个文件，0 error、0 warning，退出 0 | `static/oxlint.exit`、`static/oxlint-json.log` |
| `tsc --noEmit`、`vite build` | 两项均退出 0，生成生产构建 | `static/tsc.exit`、`static/vite-build.log` |
| `npm test` | 4/4 通过，0 跳过 | `static/npm-test.log` |
| `ruff check src tests migrations` | 通过，退出 0 | `backend-full/ruff.log` |
| 隔离 PostgreSQL 全量 `pytest` | 24/24 通过，0 失败、0 错误、0 跳过。另验 Alembic 升级、降级至 0007 后再升级及 `alembic check` | `backend-full/pytest.xml`、`backend-full/pytest.log`、`backend-full/commands.json` |
| 全量 `playwright test --workers=1 --retries=0` | 29/29 通过，0 失败、0 跳过、0 flaky。包含 470ms 推页双向中帧、CoverDeck、缓存回访与认证 | `browser-full/playwright.json`、`browser-full/playwright.log` |
| 独立 Playwright 专项 | 3/3 通过，独立数据库、单 worker、零重试、零跳过 | `browser-targeted/playwright.json`、`browser-targeted/playwright.log` |

## 原 P1 与 P2 复验

- **P1 已注销但响应丢失。** 独立 HTTP 客户端收到真实退出 HTTP 204，Edge 注入连接重置并保留旧 Cookie。发起和同源第二标签各自请求 `/api/v1/auth/me`，服务端均返回匿名。扣住两份重查响应期间已清除私有对比正文和项目快切器。释放后两个标签显示登录入口，退出失败提示计数为 0。双视口视觉补测分别用对比页发起退出、已选项目目录作为第二标签，结果一致。见 `browser-targeted/playwright.json` 与 `supplemental-visualconfirm/visual-observations.json`。
- **P1 请求未送达。** 浏览器在发出请求前终止退出，两标签均重查且真实会话仍有效。重查期间清除私有内容，确认身份后恢复，发起标签显示「退出失败，请检查连接后重试。」第二标签无该提示。重试正常退出成功。见 `browser-targeted/playwright.json`。
- **P2 私有标题复位。** 同标签退出请求仍被暂扣时，标题已恢复 `改动对比 | KEI Fabric`。跨标签重查以及注册零项目账号期间同样使用通用标题。独立视觉脚本在重查响应扣留期间启动 `MutationObserver`，直到旧对比页以新账号显示无权提示，两视口的 `document.title` 序列均只有通用标题。PNG 记录视口，标签标题以 DOM 观测为证据。见 `browser-targeted/playwright.json` 与 `supplemental-visualconfirm/visual-observations.json`。

## 新发现 P2：保留项目选择的目录回跳触发无效重试

1. 操作者在目录选择 `TradeAgent` 后退出，从原目录的「前往登录工作台」进入注册，创建无项目账号。注册按 [S4.0a 回跳约定](../../s4-0a/spec.md) 返回带 `project=trade-agent` 的目录。
2. 浏览器实测当前账号的 `GET /api/v1/projects` 返回 200 和 `[]`，随后自动请求 `GET /api/v1/projects/trade-agent` 并收到 404。已登记项目区同时显示「当前身份没有可查看的项目。」和「项目不存在或无权访问。」以及「重试读取」。项目快切器隐藏，后端授权拒绝正确，页面未回显上一账号的私有详情。
3. 已选目录的自动回跳在两个视口均多出一条非故障注入的 404 控制台资源错误。切到普通 `/portal/catalog` 后只呈现空态，新增控制台错误 0。独立 390×844 补测全程无路由拦截，浏览器收到真实退出 204，注册后同样复现。见 `supplemental-visual/visual-browser.log`、`supplemental-visualconfirm/visual-observations.json`、`supplemental-visualconfirm/uvicorn.log`、`supplemental-normal/normal-logout-observations.json`。
4. [ProjectRegistry.tsx](../../../../../frontend/src/features/portal/ProjectRegistry.tsx#L66) 在授权列表查询成功且 URL 含项目 ID 时启用项目详情查询，因此空列表也会再次读取旧选择。修复后复验同一注册回跳，核对空态、旧项目详情请求次数为 0，以及有权限账号依然能回到其已选项目。

## 已逐张查阅的真实 Edge 截图

以下 20 张 PNG 来自同一生产构建，路径相对于 `supplemental-visualconfirm/`。1440×900 的文档宽度为 1425–1440 px，390×844 为 390 px。各状态均无页面横向溢出。两视口均无 JavaScript 页面异常。每个视口的资源错误包含一次注入的连接重置、一次旧对比直达的预期授权 404，以及上节确认的目录回跳 404。

| 状态 | 1440×900 | 390×844 | 逐图核验 |
| --- | --- | --- | --- |
| 快切器选择后 | `catalog-project-switcher-1440x900.png` | `catalog-project-switcher-390x844.png` | 键盘选中 TradeAgent，焦点环与三个授权项目可辨，登记内容排在公开示例前 |
| 复制反馈 | `copy-feedback-1440x900.png` | `copy-feedback-390x844.png` | 绿勾、「已复制」与焦点环可见。窄屏的 64 位摘要自动换行。剪贴板读回与数据库夹具完整摘要一致 |
| 退出前对比 | `comparison-signed-in-1440x900.png` | `comparison-signed-in-390x844.png` | 已授权标题、题目和快切器可见。桌面含右侧详情，窄屏保留摘要与逐题表格 |
| 发起标签重查中 | `comparison-logout-session-check-1440x900.png` | `comparison-logout-session-check-390x844.png` | 仅显示「正在退出登录…」，比较正文和快切器已清除 |
| 目录标签重查中 | `catalog-logout-session-check-1440x900.png` | `catalog-logout-session-check-390x844.png` | 「正在确认登录状态…」可见。旧项目清除，公开示例仍可见 |
| 退出后目录 | `catalog-signed-out-1440x900.png` | `catalog-signed-out-390x844.png` | 登录入口及公开示例保留，旧项目、详情和快切器清除 |
| 退出后对比 | `comparison-signed-out-1440x900.png` | `comparison-signed-out-390x844.png` | 通用面包屑和登录入口可见，上一账号对比正文清除 |
| 新账号，保留旧项目选择 | `catalog-new-account-retained-project-1440x900.png` | `catalog-new-account-retained-project-390x844.png` | 两张均看见空态与无权错误、重试按钮同屏，复现本次缺陷 |
| 新账号，普通目录 | `catalog-new-account-no-projects-1440x900.png` | `catalog-new-account-no-projects-390x844.png` | 清晰的零项目空态和公开示例，快切器与详情重试按钮均未渲染 |
| 新账号，旧对比直达 | `comparison-new-account-denied-1440x900.png` | `comparison-new-account-denied-390x844.png` | 通用「改动对比」与授权提示可读，旧正文及快切器清除 |

另查阅 `browser-full/browser/tests-browser-motion-470ms-正文推页双向位移，中间帧无叠印/paper-turn-mid.png`，中段画面两侧内容分别裁切，边界清楚。帧位移与无叠印由全量测试断言。

## 清理与交付

六组临时 PostgreSQL 均已停止并移除本轮数据目录。复查 12 个回环端口，监听数为 0。本轮 Uvicorn、Node、Edge 和 PostgreSQL 残留进程与浏览器 profile 均为 0。见 `process-release.json` 及各轮 `postflight.json`。工作树的唯一新增为本报告，产品和测试源码按冻结清单复算零漂移。
