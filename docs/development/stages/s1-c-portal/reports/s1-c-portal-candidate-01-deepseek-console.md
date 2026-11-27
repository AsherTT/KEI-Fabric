# S1.4 浏览器 Console 补件报告（DSH 原生会话 · DeepSeek）

- 补件请求号：`6458e5d5-c115-5073-854a-6fa57f366be7`
- 原请求号：`75349974-1e1d-58e1-84b2-561b33129f97`（第 17 轮）；第 18 轮补件请求 `c4af5eda-26c3-56fa-84a9-b1921ff62cd6`
- 候选：`s1-c-portal-candidate-01`，SHA-256 `b1ec5a66ff7d9e41704fccc118be1bd55bfeaa3cf937a6950ea6def59ac34169`，**119 成员**
- 原生执行轮次：**第 19 轮**（本补件首次执行）
- 实际执行者：DeepSeek，DSH 原生会话 `session-0f697364-9a7c-4d5a-8ef5-bd79d927ae3f`；provider **`trae`**，模型 **`deepseek-v4.1-flash`**
- 账本：revision 36，`dev`，HEAD `7508bae79caf0d2aa9365c60c3cc1a52a6889f0c`；`context` 与 `check` 均通过（`passed revision=36`）
- 冻结核对：主 Spec `9b03ce0a…aad9`、handoff `c189eca4…0707`、本次测试计划 `189d44a1…eb29`，均与请求登记一致；候选执行前后各核一次，工作区与 E 盘冻结副本 **119 成员逐文件一致、无漂移**

本轮只补两份原始记录，**现有产品、账本和第 17/18 轮两份报告均未改动**。

---

## 1. 浏览器 Console

### 监听建立方式（按测试计划要求）

在**同一次浏览器调用内**，先 `page.goto('about:blank')` 清空事件缓冲，然后**先订阅** `Runtime.enable` 与 `Log.enable`，再导航到 Portal。这样 `Runtime.exceptionThrown`、`Runtime.consoleAPICalled`、`Log.entryAdded` 三类事件从页面加载一开始就被捕获，而不是事后补挂。

### 监听器确实收到浏览器事件

由评审者注入一条无敏感内容的标记 `console.info('CONSOLE-LISTENER-MARKER-390')`，捕获结果为 `Runtime.consoleAPICalled / level=info / text=CONSOLE-LISTENER-MARKER-390`，**`markerSeen = true`**。这证明监听器不是空转，后续的「零条」计数才有意义。该标记单列，不计入产品事件。

### 各阶段的实际事件

| 阶段 | 来源 | 内容 | 是否预期 |
| --- | --- | --- | --- |
| 正常打开（未认证） | `Log.entryAdded` | `Failed to load resource: 403 (Forbidden)` @ `/api/v1/projects` | **预期** —— candidate-02 的 403 分流，后台请求不触发质询 |
| 登录 | `Fetch.authRequired` | `/registry-access` → **401** 质询 | **预期** —— 顶层导航的真实 Basic 质询 |
| 提交（我中断响应） | `Log.entryAdded` | `Failed to load resource: net::ERR_CONNECTION_RESET` @ `/api/v1/projects/queue-check/runs` | **预期** —— 评审者注入，非产品缺陷 |
| 恢复后 | —— | **0 条** | 预期 —— 重试成功无报错 |

**浏览器 Console 事件合计 3 条**（403 ×1、401 质询 ×1、注入的 reset ×1），**意外错误 0 条**；另有监听自测标记 1 条。

原始事件 JSON：`events/browser-console.json`（含来源、阶段、`expected` 与 `why` 字段）。

### 390px 下的实际草稿提交与重试

每次关键动作前在同一调用内设置 CDP 视口并断言 `innerWidth == 390`，全部通过（`before-submit`、`after-fail`、`before-retry`、`after-retry`、`open-draft`、`catalog` 共 6 次，均为 390；`scrollWidth == 390`）。

| 检查 | 实测 |
| --- | --- |
| 提交失败对话框保持打开 | 是 |
| 错误提示 | 「运行服务暂不可用，请重试。」 |
| 输入保留 | 是（「集中台本地样本」仍在） |
| 按钮变「重试提交」 | 是 |
| 首次提交键 | `e948efda-7769-42a3-8201-df7ad2209664` |
| 首次运行 ID | `667ff281-7177-44c4-86d7-943b3a0c7c7f` |
| 键盘 Enter 重试后 | URL `?runProject=queue-check&run=667ff281…`，状态「已排队」，**同一运行** |
| 恢复后 Network | `202 /runs` 1 次 + `200 /runs/667ff281…` 5 次（轮询） |

Uvicorn 日志作为佐证保留在 `logs/uvicorn.log`，浏览器侧事件单独存于 `events/browser-console.json`。

---

## 2. 非空内部引用

### 数据库确已存入非空标记

在隔离夹具的已授权项目 `queue-check` 中，为**普通登记版本 v2** 写入纯测试标记 `TEST_ONLY_CREDENTIAL_MARKER_7F3A` 作为 `credential_ref`。直接查库确认：

```
credential_ref stored non-empty: True
entry_ref stored: local:registered-only
```

> 说明：首次尝试用 `TEST-ONLY-CREDENTIAL-MARKER-7f3a` 被产品校验拒绝（`^[A-Z_][A-Z0-9_]{0,119}$`）。这是**产品自带的安全约束**，属正确行为，故改用符合模式的全大写标记。

### 公开 JSON 未泄漏

读取 `/api/v1/projects/queue-check`（仅输出布尔值）：

| 检查 | 结果 |
| --- | --- |
| `credential_ref` 键存在 | **False** |
| 测试标记存在 | **False** |
| `entry_ref` 键存在 | **False** |
| 内部入口值 `local:kei-fabric-smoke-v1` 存在 | **False** |
| 普通版本入口值 `local:registered-only` 存在 | **False** |

即：数据库里**确实存有非空凭据引用与内部入口**，而公开响应**一个都没有带出**。这与第 18 轮「字段为空时不可见」的证据互补 —— 本轮证明了**字段非空时同样不可见**。

原始记录：`logs/internal-reference.log`。

---

## 服务停止笔录

`logs/shutdown.log`：

```
time: 2026-11-27T18:08:02+08:00
uvicorn 59511: stopped (pid 162616)
pg_ctl: server stopped
postgres processes left: 0
uvicorn 59511 listening: False
```

两个隔离服务均已停机，临时口令文件 `fixture/connection.json` 与 `fixture/data` 已在哈希前删除。

---

## 凭据与标记处理

- 临时口令：仅存在于隔离进程与 `connection.json`（已删除），**未写入报告、日志或事件 JSON**。
- 对全部 `.log` 与 `.json` 做 48 位十六进制扫描：唯一命中是夹具的 `build_sha256`（`2222…`，全部为 2），非凭据。
- 测试标记 `TEST_ONLY_CREDENTIAL_MARKER_7F3A`：**未写入任何证据日志**（仅在本报告与本轮对话中作为被测对象出现）。

---

## 覆盖与未执行

**本轮覆盖**：CDP 三类 Console 事件的订阅与实证、监听自测标记、正常打开/401 质询/注入中断/恢复四阶段的 Console 与 Network 记录、390px 下 6 次视口断言、草稿提交失败与键盘重试、非空 `credential_ref` 的入库与公开 JSON 边界。

**本轮未执行**（按测试计划明确不需要）：第 18 轮已通过的两个权限场景、既有网页套件、其余截图与 Playwright 用例。

---

## 观察（非阻塞）

1. **`credential_ref` 有严格模式约束**（`^[A-Z_][A-Z0-9_]{0,119}$`）。这条约束在写入侧生效，是好事；但也意味着凭据引用只能表达「环境变量名」形态，不能直接存路径或 URL —— 与 Spec「公开响应保留内部引用边界」的设计意图一致，记录备查。

2. **正常打开时会产生一条 403 的 `Log.entryAdded`**。这是 candidate-02 修复带来的必然结果（后台请求不再触发质询），属**设计内**行为。若后续希望 Console 更干净，可考虑对该预期 403 用 `fetch` 静默处理，但不影响验收。

3. **`dsh-browser-cdp` 的视口在调用间会重置**（第 18 轮已记录）。本轮继续采用「同一调用内设置 + 断言 + 操作 + 截图」，6 次断言全部为 390，未再出现 500px 宽截图。

4. **未发现产品缺陷**。两项补测均符合 Spec 与测试计划的预期。

---

## 结论

- **浏览器 Console：通过。** 监听器经自测标记证实有效；全程捕获 3 条浏览器 Console 事件，全部可归因（403 鉴权边界、401 质询、评审者注入的 reset），**意外错误 0 条**；恢复后为明确的零条计数。
- **非空内部引用：通过。** 数据库确存非空 `credential_ref` 与内部 `entry_ref`，公开 JSON 对这五项检查全部为 False。
- 候选 119 成员执行前后各核一次无漂移；`check` 恒为 `passed revision=36`；S1.4 任务保持 `awaiting_glm`。

## 证据

归档目录 `E:\Codex存储\KEI-Fabric-audits\s1-c-portal\independent-candidate-01-console\`：

- `events/browser-console.json`：浏览器 Console/Network 原始事件（分阶段、含预期标注）
- `logs/internal-reference.log`：非空引用的库内状态与公开 JSON 布尔检查
- `logs/uvicorn.log`、`logs/uvicorn.err`：服务端请求佐证
- `logs/shutdown.log`：服务停止笔录
- `screens/01-catalog-390.png`、`02-submit-failed-390.png`、`03-recovered-390.png`：390px 实拍（已亲看）
- `fixture.py`、`write_events.py`、`patch.py`：本轮自建脚本
- `EVIDENCE-SHA256.txt`：15 份产物哈希

检查点：`.tmp/review-checkpoints/cp-s14c-01.md`（经 `dsh-context-handoff/scripts/agent.mjs` 以 console store 记录，返回 `DSH_CHECKPOINT`）。
