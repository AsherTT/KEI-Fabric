# S4.0b 候选 01 独立验收报告

**裁定为 `NEED_FIX`。** 冻结候选 154 项零漂移。后端 24 项、前端单测 4 项、Playwright 26 项全部通过。真实 Edge 双视口视觉验收完成。补测确认两处会话隔离问题，涉及退出后浏览器标签仍显示私有对比标题，以及退出响应丢失后其他标签仍显示已撤销会话的私有正文。

## 候选与验收环境

- 2026-12-02 本机 Orca 派单 `ctx_7f95081d88ac`。原生 worker 记录的模型为 `gpt-6.2-sol`，终端显示 `GPT-6.2-Sol ultra`。按用户授权由同族独立验收者单人执行。见 `orca-worker-active.json`、`orca-terminal-metadata.json` 和[模型分配](../../s4-0a/user-model-assignment.json)。
- 实际分支 `dev`，HEAD `acf019716ab9ef16172160a7ec6cd8ff19dbb033`。读取[阶段规格](../spec.md)及[交接](../handoff.md)。清单 `E:\通用Agent工作区\projects\evidence\s4-0b-candidate-01\manifest.json` 实算 SHA-256 为 `17c1c5e1c4b21f5fdbf0dfdfbc612ffcf0bccc08cbeee8468d3e4efddc35ac3d`，与派单一致。工作树和冻结 `source/` 各核对 154 项文件范围、SHA-256 和字节数，均零偏差。隔离运行副本后端与前端 105 项零偏差，构建文件 SHA-256 已留存。见 `integrity-before.json`、`integrity-after.json`。
- `collaboration.ps1 context` 和 `check` 各退出 1，均报告「实现漂移：AGENTS.md」。协作账本 revision 98 的 HEAD 是 `e9f9336e28f48e7485baeb99d826cffd80f83c3f`。本次使用派单冻结清单核验，清单中的 `AGENTS.md` 与实际工作树一致。见 `collaboration-context.log`、`collaboration-check.log`。
- 运行证据根目录为 `E:\Codex存储\KEI-Fabric-audits\s4-0b\sol-ultra-c01\`。使用独立复制的候选源码、Node 24.21.0、Python 3.12.10、PostgreSQL 18.6 和 Microsoft Edge 158.0.4370.45。前端生产构建及后端 API 由隔离 Uvicorn 同源提供。各轮用新建的 E 盘本地回环数据库，浏览器测试使用项目既有配置和真实 PostgreSQL 夹具。[Microsoft Playwright 仓库](https://github.com/microsoft/playwright)

## 测试矩阵

| 命令或校验 | 结果 | 原始证据 |
| --- | --- | --- |
| `oxlint src tests e2e --deny-warnings` | 退出 0，41 个文件，0 error、0 warning | `static/commands.json`、`static/oxlint-json.log` |
| `tsc --noEmit`、`vite build` | 各退出 0，生产构建通过 | `static/tsc.log`、`static/vite-build.log` |
| `npm test` | 4 通过、0 失败、0 跳过 | `static/npm-test.log` |
| `ruff check src tests migrations` | 退出 0 | `backend-full/ruff.log` |
| Alembic 空库升级、回滚至 0007、再升级及 `alembic check` | 均退出 0 | `backend-full/commands.json` 和分步骤日志 |
| 隔离 PostgreSQL 全量 `pytest` | 24 通过、0 失败、0 错误、0 跳过 | `backend-full/pytest.xml`、`backend-full/pytest.log` |
| `playwright test --workers=1 --retries=0` | 26 通过、0 失败、0 跳过、0 flaky。包含 `motion-shell.spec.ts` 5 项、认证 6 项及既有浏览器 15 项 | `browser-full/playwright.json`、`browser-full/playwright.log` |
| 独立会话与复制补测 | Edge 和真实 API 实跑，发现下述 2 项会话缺陷 | `supplemental-review/observations.json`、`supplemental-review/audit-browser.log` |
| 独立双视口视觉补测 | 12 张直接截图逐张查阅。0 console error、0 page error，所有页面宽度符合视口 | `supplemental-visual/visual-observations.json`、下表 |

全量浏览器日志保留了 Windows asyncio `WinError 10054` TCP 连接重置及 Node 的颜色环境变量提示。Playwright JSON 记录 26 项通过，视觉补测的控制台与页面异常计数均为 0。

## Standards

- 项目查询统一使用 `staleTime: 10_000` 和 `gcTime: 60_000`。工作区缓存由账号键控组件持有，在卸载时清除。私有读请求接受 TanStack Query 的 AbortSignal，服务端成功响应带 `Cache-Control: no-store`。正常会话广播、迟到查询和账号切换的缓存隔离获得浏览器测试支持。[API 客户端](../../../../../frontend/src/api/client.ts) · [Portal](../../../../../frontend/src/features/portal/Portal.tsx) · [项目 API](../../../../../backend/src/kei_hub/api/projects.py)
- 会话变化的影响还覆盖浏览器标签标题与退出故障恢复。两者分别绕过了工作区卸载和成功响应广播，详见下列发现。单人报告由派单指定的验收者完成。

## Spec

### P1　服务端注销成功但响应丢失时，另一标签仍显示私有正文

在标签 A 打开授权对比，标签 B 点击「退出登录」。补测让真实后端处理注销并返回 204，只在 B 丢弃响应，模拟连接重置。B 显示「退出失败」时，`/auth/me` 已返回 `authenticated: false`，同一私有对比 API 返回 401。此时 A 仍显示原私有对比正文和项目快切器。观察记录为 `revokedSessionWithLostLogoutResponse`。

`Portal.tsx:291–295` 只在退出请求成功回调中通知其他标签和更新本地会话。接收侧 `SessionAccess.tsx:12–14` 依赖通知触发认证查询重置。这个故障路径在会话已撤销时保留旧标签中的已加载数据，违反规格 §2.3 的立即清除要求。复验应覆盖成功撤销但响应丢失，以及请求未到服务端的退出失败，确认会话在重新确认前无法展示上一账号的内容。[Portal](../../../../../frontend/src/features/portal/Portal.tsx#L289) · [会话通知](../../../../../frontend/src/features/auth/SessionAccess.tsx#L7) · [退出 API](../../../../../backend/src/kei_hub/api/auth.py#L131)

### P2　同标签及跨标签正常退出后，私有对比标题残留

在授权对比页执行同标签退出，或由另一标签退出，受测页正文和快切器都已清空，`/auth/me` 显示匿名，私有对比 API 返回 401。标签标题仍为「财报问答 · 退化问题复测 · 改动对比 | KEI Fabric」。另一标签注册无项目账号后，原标签等待 `/auth/me` 期间仍显示该标题。验证完成及新账号 API 返回 404 后标题才恢复通用值。见 `observations.json` 中 `sameTabLogoutFromComparison` 与 `crossTabLogoutAndOtherAccount`。

`ProjectExperiments.tsx:59–62` 将私有题本标题写入 `document.title`，卸载时没有重设。外层 `Portal.tsx:98–102` 对实验路由直接返回，即使匿名工作区已重挂载也保留旧文档标题。该标签元数据包含上一账号的私有题本名称，违反规格 §2.3 的零残留要求。复验应在实际私有对比路由观察正文、`document.title` 与不同账号过渡。[对比页](../../../../../frontend/src/features/portal/ProjectExperiments.tsx#L53) · [Portal 标题](../../../../../frontend/src/features/portal/Portal.tsx#L98)

### 其余规格结果

- **CopyButton 通过。** 逐一核对项目版本、实验清单与版本、原文摘录、运行证据、试跑与历史记录 13 处接入，均传入业务记录完整原值。Edge 以原生剪贴板验证点击、Enter 和 Space，拒绝权限时弹窗内降级成功，缺少 Clipboard API 时保留键盘焦点，降级失败显示可读反馈。独立虚拟时钟验证 1599ms 仍显示、1600ms 清空。按钮在写请求拒绝前卸载，随后降级写入次数为 0。对勾颜色为 `rgb(41, 94, 58)`。代码序列标记与计时器清理保护卸载后的状态。[CopyButton](../../../../../frontend/src/components/CopyButton.tsx) · [剪贴板降级](../../../../../frontend/src/components/clipboard.ts)
- **StaggerRows 与既有动效通过。** 10 条真实持久化运行中前 8 条带错峰索引。项目列表、版本、实验筛选及运行历史按规格接入。26ms 行间隔，96ms 渐显，最后一行 278ms 完成，无位移。第 9 条起立即显示。减少动效模式计算样式为 `animation-name: none`，复制图标过渡也关闭。候选未引入 Elastic Slider、Hold to Confirm 或装饰性呼吸光球。470ms 正反向推页共用补间时间且中帧无叠印，CoverDeck 的翻转换层、快速切换和减少动效回归通过。[行错峰](../../../../../frontend/src/features/portal/staggerRows.ts) · [动效样式](../../../../../frontend/src/features/portal/portal.css#L2292) · [动效用例](../../../../../frontend/tests/browser/motion.spec.ts)
- **项目优先壳层通过。** 真实登录后面包屑原生选择框支持键盘切换和显示当前项目。授权项目出现在公开示例前，未授权的第四个项目无选项，匿名及已登录无项目时快切器不渲染。公开首页和既有财报、客服、发布示例保留匿名访问。[项目切换与目录](../../../../../frontend/src/features/portal/ProjectRegistry.tsx#L11)
- **同会话缓存通过。** 从 S4.0a 候选 02 的 11 处 `gcTime: 0` 降至当前候选源码的 0 处。切换项目再返回相同对比后，已读证据请求次数维持 1 次。超过 10 秒后，延迟刷新请求期间仍显示已有对比内容而无读取占位。现有 Playwright 跨标签测试中，注销成功通知后延迟的旧项目响应没有恢复私有正文，匿名无项目请求，新账号不显示旧账号列表。浏览器标签标题和退出响应丢失由上述补测另行覆盖。见 `static/gcTime-results.json` 和全量 Playwright 报告。[缓存用例](../../../../../frontend/e2e/motion-shell.spec.ts#L179)

## 已逐张查阅的视觉截图

下列 12 张来自同一冻结生产构建的 Edge 渲染，存放在证据根目录的 `supplemental-visual/`。桌面文档 `scrollWidth` 为 1425 px，窄屏为 390 px。此外查阅了全量截图中的目录总览双视口、窄屏复制反馈与推页中帧。

| 界面 | 1440×900 | 390×844 | 实查结论 |
| --- | --- | --- | --- |
| 已登录目录和面包屑快切器 | `catalog-project-switcher-1440x900.png` | `catalog-project-switcher-390x844.png` | 当前项目显示 TradeAgent，已授权项目和详情位于主区，键盘 End 选择成功。目录总览中公开区另有标题和分割线 |
| 复制反馈 | `copy-feedback-1440x900.png` | `copy-feedback-390x844.png` | 绿色对勾、紫色键盘焦点和「已复制」同时可见。窄屏摘要折行，按钮及提示完整 |
| 十条运行记录 | `history-ten-rows-1440x900.png` | `history-ten-rows-390x844.png` | 首行和第十行均可见。桌面列完整，窄屏长表格在容器内滚动且页面无横向溢出 |
| 实验对比 | `experiment-comparison-1440x900.png` | `experiment-comparison-390x844.png` | 面包屑保留项目名，统计、筛选和逐题表可见。桌面显示单题侧栏，窄屏表项保留独立阅读空间 |
| 正常退出后的目录 | `logged-out-1440x900.png` | `logged-out-390x844.png` | 面包屑快切器与私有列表消失，登录入口及两项公开示例可见 |
| 无项目的新账号 | `new-account-no-projects-1440x900.png` | `new-account-no-projects-390x844.png` | 已登录、空态文案明确，快切器无空壳，公开区保持可用 |

## 收尾

四组临时 PostgreSQL 均已停止并清理数据目录，Uvicorn 与浏览器实例已退出。检查 50094/50095、50111/50112、50831/50832 和 51615/51616，无监听。按进程 PID 和独立浏览器资料路径查得本轮残留进程及浏览器 profile 均为 0。见 `process-release.json` 与各轮 `postflight.json`。工作树本轮只新增本报告。
