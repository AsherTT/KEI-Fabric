# S2 s2-close-candidate-01 原生浏览器事件补证

补证号 `32a91bed-d97e-5641-b5a5-1543024b21fd`，沿用原请求 `d6dd5f88-4b4d-52e9-8a8f-ab7a299fb7ef`。原报告与两轴报告保持原样，本文件只补 `full-suite` 中的原生 DSH 浏览器事件与匿名页证据。

## 补证原因

Codex 核到原报告中引用的 403 / 404 / 503 与控制台计数来自独立 Playwright（`browser-observations.json`），而原生 `bcdp_script` 的交互没有留下事件记录。本次在同一原生连接上重新订阅 CDP 事件并留证。

## 执行身份

- 执行者：DeepSeek，原生 DSH 会话 `session-a1a07f28-e53d-4ad8-af32-07044e643fa3`（`DSH_SESSION_ID` 实测）
- 模型：`deepseek-v4.1-flash`（provider `trae`）
- 轮次：第 6 轮（补证请求接收轮）
- 工具：`bcdp_script`（ego-browser 运行时），事件取自 `page.drainEvents()` 缓冲的 CDP 事件
- 候选：`s2-close-candidate-01`，清单 SHA-256 `2cdc271767ae74978a988994756ef80b7e0251ff6d2b12a88cff7e5613ff8768`（本轮重新核验一致）
- 原生会话日志：`session.v4.jsonl.zstd`，SHA-256 `79c785256050f44f7bcd346c46e7211eb40abedbb91b5d8e16a992920010926b`

## 事件订阅方式

同一次 `bcdp_script` 调用、同一个原生连接内，在**任何导航之前**依次执行：

```
Runtime.enable → Log.enable → Network.enable → Emulation.setDeviceMetricsOverride
→ page.drainEvents()（清空订阅前缓冲）→ 各阶段导航
```

订阅的事件源为 `Network.responseReceived`、`Network.loadingFailed`、`Log.entryAdded`、`Runtime.consoleAPICalled`、`Runtime.exceptionThrown`。`Network.enable` 本身不产证据，因此先做监听自检。

**监听自检**：在 `/portal/catalog` 执行 `console.log('S2CLOSE-CDP-MARKER')`，在 `Runtime.consoleAPICalled` 中实际收到 `type=log text=S2CLOSE-CDP-MARKER`，确认监听生效后才继续后续阶段。

## 各阶段实测

| 阶段 | 视口 | 关键事件 | 页面/结果 | 截图 |
| --- | --- | --- | --- | --- |
| 自检 | 1440×900 | `Runtime.consoleAPICalled S2CLOSE-CDP-MARKER` | marker 可见 | — |
| 匿名 | 1440×900 | `Network.responseReceived 403 /api/v1/projects/…/comparison` + `Log.entryAdded error "Failed to load resource: … 403 (Forbidden)"` | 显示「请先验证本地操作者身份。」+「验证身份」；实验标题**不可见** | `01-anonymous-comparison-1440.png` |
| 匿名 | 390×844 | 同上 403 + Log 错误 | 同上；`scrollWidth = clientWidth = 390` | `02-anonymous-comparison-390.png` |
| 授权 | 1440×900 | `200 /api/v1/projects/…/comparison`、`200 /api/v1/health` | `基准通过 3 / 4`、`候选通过 3 / 4` | `03-authorized-comparison-1440.png` |
| 读失败 | 1440×900 | `Network.loadingFailed`（`blockedReason=inspector`、`errorText` 为空、`type=Fetch`），URL 为比较接口 | 「实验比较暂不可用。」+「重试读取」 | `04-read-failure-1440.png` |
| 恢复 | 1440×900 | `200 /api/v1/projects/…/comparison` | 回到 `3 / 4`、`3 / 4` | `05-read-recovered-1440.png` |
| 无权限 | 1440×900 | `404 /api/v1/projects/s2-comparison-private/…/comparison` + `Log.entryAdded error "… 404 (Not Found)"` | 「实验不存在或无权访问。」 | `06-private-forbidden-1440.png` |
| 真实离线 | 1440×900 | `Network.loadingFailed net::ERR_INTERNET_DISCONNECTED`、`net::ERR_ABORTED`（`type=Document`） | 文档级失败 | `07-offline-document-1440.png` |

**汇总**：`Log.entryAdded` / console 错误事件 3 条（403 匿名、404 私有、自检阶段的 403），`Network.loadingFailed` 4 条（1 条请求级阻断 + 3 条离线文档失败），`Runtime.exceptionThrown` **0** 条，自检 marker 1 条，**无意外事件**。

## 与 Playwright 证据的差异说明

1. **读失败的机制不同**。Playwright 用例用 `route.fulfill({status: 503})` 注入 503；本轮原生补证用 `Network.setBlockedURLs` 做请求级阻断，原生记录为 `Network.loadingFailed`（`blockedReason=inspector`）而非 503 响应。二者触发的是同一条 UI 失败路径（「实验比较暂不可用。」+「重试读取」），但**事件形态不同**，不可互相替代。
2. **原生 403 与 Playwright 403 一致**：匿名页受保护 API 均为 `403 Forbidden`，并各带一条 `Log.entryAdded` 资源错误。原因是 `sec-fetch-dest: empty` 的后台 fetch 走 403 分支，页面导航走 401。
3. **404 一致**：私有项目比较接口原生同样记录 `404` 与一条 Log 错误。
4. 本轮**未复现 503**：原报告中的 503 来自 Playwright 注入，原生侧本轮以 `loadingFailed` 与离线文档失败作为读失败证据，已在上面第 1 条说明。

## 证据

目录 `E:\Codex存储\KEI-Fabric-audits\s2-b\s2-close\independent-deepseek-native-supplement\`：

- `native-browser-events.json`（SHA-256 `7a8957b3f558b053da060291246b5194f4f72ad74270e6f318a350cf540d6ac9`）：逐阶段方法、相对路径、状态或错误
- 7 张截图，逐张哈希见 `EVIDENCE-SHA256.txt`（19 条，逐文件哈希以该文件为准）
- `native-browser-summary.json`：供 Codex 复核的机器可读摘要（哈希见索引）
- `serve-01/postflight.json`（SHA-256 `af60e2a9a23522a31e5cfb90d0e459f829808784042930017b90829ef5080dac`）：`postgres_stopped: true`、`isolated_data_removed: true`；端口 49548 已不监听
- `serve-console.log`：隔离服务启动记录（PostgreSQL 18.6，端口 49547/49548）

**敏感值**：临时口令仅在启动进程的环境变量中传递，落地副本在停机后删除；对全部 `.json`/`.log` 做 48 位十六进制串扫描，**0 命中**。证据中只保留回环地址与相对路径。

## 写入边界

本轮只新增本补证报告、`native-browser-events.json`、7 张截图与哈希索引；原报告、两轴报告、候选与 `state.json` 均未修改。隔离 PostgreSQL 已停止并删除数据目录。
