# S1.5 同候选回归补件报告（DSH 原生会话 · DeepSeek）

- 补件请求号：`bfd3d87f-4201-501b-8466-961369e3df26`
- 原请求号：`a719a9ed-a769-513b-8642-975fdfea57ff`（原生第 20、21 轮）
- 候选：`s1-d-candidate-01`，SHA-256 `3623d05ea702166308385d72efd16b15911698cd9c3fbab4c59357a6642a379f`，**120 成员**
- 原生执行轮次：**第 22 轮**（本补件首次执行）
- 实际执行者：DeepSeek，DSH 原生会话 `session-0f697364-9a7c-4d5a-8ef5-bd79d927ae3f`；provider **`trae`**，模型 **`deepseek-v4.1-flash`**
- 账本：revision 40，`dev`，HEAD `7508bae79caf0d2aa9365c60c3cc1a52a6889f0c`；开始与结束均执行 `context`/`check`，结果 `passed revision=40`
- 冻结核对：Spec `ff096892…e339`、handoff `f9e09a15…b8ea5`、本次测试计划 `70afd9a7…33e5` 均与请求登记一致；候选开始与结束各核一次，**工作区与 E 盘冻结副本 120 成员逐文件一致、无漂移**

**原报告、候选与账本均未改动。** 本轮只补两项证据。

---

## 1. 当前候选 local-runs 网页回归

按固定交接**直接运行** `E:/Codex存储/KEI-Fabric-audits/s1-c-portal/verify-portal-local.py`，参数为该脚本审计目录下的新证据目录 `s1d-local-runs`。

| 项 | 值 |
| --- | --- |
| 命令 | `backend/.venv/Scripts/python.exe -X utf8 -B .../s1-c-portal/verify-portal-local.py .../s1-c-portal/s1d-local-runs` |
| 实际运行用例 | **`local-runs.spec.ts`**（当前候选构建产物） |
| 结果 | **1 passed**（`登记版本的草稿可重试、刷新、完成和取消`，12.8s） |
| 退出码 | 0 |
| PostgreSQL | **18.6**，独立端口 53307，Web 端口 53310 |
| PostgreSQL 停止记录 | `postgres-stop.log`：`waiting for server to shut down.... done / server stopped` |
| 数据目录 | 已由脚本清理（`data dir removed: True`） |

原始证据（保留在脚本审计目录）：

| 文件 | 大小 | SHA-256 前缀 |
| --- | --- | --- |
| `browser.log` | 583 B | `615bbce0396ec94d` |
| `result.json` | 172 B | `e49c1d4349cbcfcc` |
| `postgres-stop.log` | 58 B | `3589d2bd01f8295c` |

`result.json` 内容：`{"postgresql": "18.6", "database_port": 53307, "web_port": 53310, "operator": "queue-review", "database": "kei_portal_s1c_test", "browser": "passed"}`。

> 说明：原报告引用的 local-runs 证据属第 18 轮（S1.4 候选）。本轮是**当前 S1.5 候选**的实际复跑，两者不可互替。其他 S1.5 已通过的套件按测试计划未重跑。

---

## 2. 原生浏览器历史失败与恢复事件

### 订阅方式

在**同一次 CDP 调用内**，先 `about:blank` 清空，再**先订阅** `Runtime.consoleAPICalled`、`Runtime.exceptionThrown`、`Log.entryAdded`、`Network.responseReceived`（通过 `Runtime.enable` / `Log.enable` / `Network.enable`），然后才导航。

**监听器有效性验证**：注入无敏感标记 `S1D-REG-CONSOLE-MARKER`，被 `Runtime.consoleAPICalled / level=info` 捕获，`markerSeen: true`。

### 390px 与视口

每次关键动作前在同一调用内设置 CDP 视口并断言 `innerWidth == 390`，**全部动作时断言均为 390**，`scrollWidth == 390`。

> 诚实记录：本轮第一次探针（`tag: start`，尚未导航）读到 **980**，说明该工具在调用之间确实会重置宽度；随后的所有动作时断言均为 390。这与第 18/19 轮的观察一致。

### 各阶段实际记录

| 阶段 | HTTP 状态 | 浏览器 Console | 页面状态 |
| --- | --- | --- | --- |
| 首次访问 | `403 /api/v1/projects` + `200 /api/v1/health` | **1 条** `Log.entryAdded error`：`403 (Forbidden)` | 登录入口可见（预期边界） |
| 登录 | `200 /api/v1/projects` | **0 条** | 项目可读 |
| 历史正常 GET | **`200 /api/v1/projects/reg-check/runs`** | **0 条** | 「运行历史 reg-check / 最近运行 最多 50 条 / `6aa8400d` runner·v1 19:40:27 已排队」 |
| 主动注入 503 | **`503`**（同一 URL） | **1 条** `Log.entryAdded error`：`503 (Service Unavailable)` | 「运行服务暂不可用，请重试。」+「重试读取历史」 |
| 重试与恢复 | **`200`**（同一 URL） | **0 条** | 列表恢复，`6aa8400d` 重新可见 |

**合计浏览器 Console 事件 3 条**：403 边界 1、自测标记 1、注入 503 1。**意外错误 0 条。**

**已亲自查看的截图（3 张）**：`02-history-normal-390.png`（正常列表）、`03-history-503-390.png`（503 错误态）、`04-history-recovered-390.png`（恢复后），尺寸均为 **390×844**。

原始事件 JSON：`events/history-console.json`（含阶段、来源、`expected` 与 `why`）。

### 环境隔离

- 新回环端口 **59531**（Web）与 **59961**（PostgreSQL），与第 20/21 轮使用的 59521/59951 不同。
- 临时口令为本次新生成的随机值，仅存在于隔离进程作用域；`fixture/connection.json` 已在哈希前删除。
- 截图与 Console 记录**不含任何认证数据**。

---

## 服务停止笔录

`logs/shutdown.log`：

```
time: 2026-11-27T19:44:25+08:00
uvicorn 59531: stopped (pid 172912)
pg_ctl: waiting for server to shut down.... done
pg_ctl: server stopped
postgres processes left: 0
uvicorn 59531 listening: False
```

Web 服务与 PostgreSQL **均已关闭**并留笔录；`local-runs` 那侧的 PostgreSQL 停止记录见 `s1d-local-runs/postgres-stop.log`。

---

## 覆盖与未执行

**本轮实际执行**：当前候选 `local-runs.spec.ts` 全流程；浏览器 Console 订阅与自测；390px 断言；历史正常 GET、注入 503、重试恢复的 HTTP 状态、页面状态与 Console 事件；两个隔离服务停机与笔录。

**本轮未执行**（按测试计划明确不需要）：真实 worker 执行、跨项目权限场景、第 20/21 轮已留存的截图与其余套件。

---

## 观察（非阻塞）

1. **`verify-portal-local.py` 非 serve 模式只跑 `local-runs.spec.ts`**。本轮确认这是脚本的固定行为（`verify-portal-local.py:116-117` 硬编码该文件），因此它无法覆盖 `registry.spec.ts` —— 后者需按 S1-D 交接用 `verify-registry.py` 单独跑（第 20 轮已完成，1 passed）。两个脚本的分工需要在交接中保持清晰。

2. **注入 503 时浏览器产生一条 `Log.entryAdded` error**，属浏览器对非 2xx 响应的标准记录，不是应用异常（无 `Runtime.exceptionThrown`）。应用侧正确捕获并渲染为可重试的错误态。

3. **`dsh-browser-cdp` 在调用之间会重置视口**（本轮 `start` 读到 980）。继续采用「同一调用内设置 + 断言 + 操作 + 截图」的做法是必要的，本轮所有动作时断言均为 390。

4. **未发现产品缺陷**。两项补证均符合预期。

---

## 结论

- **local-runs 网页回归：通过。** 当前 S1.5 候选上 `local-runs.spec.ts` 1 passed，PostgreSQL 正常停止、数据目录已清理。
- **历史失败与恢复的浏览器事件：通过。** 监听器经自测标记证实有效；正常 GET 零条 Console，注入 503 产生恰好一条预期记录，恢复后零条，**意外错误 0 条**。
- 候选 120 成员开始与结束各核一次无漂移；`check` 恒为 `passed revision=40`；S1.5 任务保持 `awaiting_glm`。

## 证据

两个证据目录：

**A. `E:\Codex存储\KEI-Fabric-audits\s1-d\regression-supplement\`**（浏览器 Console 补证，15 份产物）

- `logs/`：`local-runs.log`、`uvicorn.log`、`shutdown.log`
- `screens/`：3 张 390×844 截图（已亲看）
- `events/history-console.json`：分阶段 Console/Network 记录
- `fixture/`：隔离夹具脚本与日志（`connection.json` 已删除）
- `fixture.py`、`write_events.py`：本轮自建脚本
- `EVIDENCE-SHA256.txt`：15 份产物哈希

**B. `E:\Codex存储\KEI-Fabric-audits\s1-c-portal\s1d-local-runs\`**（local-runs 回归原始证据）

- `browser.log`、`result.json`、`postgres-stop.log`、`postgres-init.log`、`postgres.log`、`migration.log`
- 数据目录已由脚本清理

检查点：`.tmp/review-checkpoints/cp-s15r-01.md`、`cp-s15r-02.md`（经 `dsh-context-handoff/scripts/agent.mjs` 以 s1-d-regression store 记录，均返回 `DSH_CHECKPOINT`）。

## 写入边界

本轮只写本报告与上述两个 E 盘证据目录；`state.json`、候选文件、交接文档、**原请求第 20/21 轮报告与归档均未改动**。`check` 复跑仍 `passed revision=40`，工作区仍 22 条。临时口令未写入报告、日志或事件 JSON；48 位十六进制凭据扫描**无命中**。
