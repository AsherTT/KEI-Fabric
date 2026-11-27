# S1.4 同候选补测报告（DSH 原生会话 · DeepSeek）

- 补件请求号：`c4af5eda-26c3-56fa-84a9-b1921ff62cd6`
- 原请求号：`75349974-1e1d-58e1-84b2-561b33129f97`（第 17 轮报告与归档保持原样，未改动）
- 候选：`s1-c-portal-candidate-01`，SHA-256 `b1ec5a66ff7d9e41704fccc118be1bd55bfeaa3cf937a6950ea6def59ac34169`，**119 成员**
- 原生执行轮次：第 18 轮（本补件首次执行）；原请求第 17 轮；第 16 轮因上游 502 在测试前结束
- 实际执行者：DeepSeek，DSH 原生会话 `session-0f697364-9a7c-4d5a-8ef5-bd79d927ae3f`；provider **`trae`**，模型 **`deepseek-v4.1-flash`**
- 账本：revision 36，`dev`，HEAD `7508bae79caf0d2aa9365c60c3cc1a52a6889f0c`；`context` 与 `check` 均通过（`passed revision=36`）
- 冻结对象核对：主 Spec `9b03ce0a…aad9`、handoff `c189eca4…0707`、补件测试计划 `f80acca7…1b34`，均与请求登记一致；候选执行前后各核一次，工作区与 E 盘冻结副本 **119 成员逐文件一致、无漂移**

---

## 1. access

隔离环境（全新 PostgreSQL 18.6 + 独立 uvicorn）中登记：`queue-check` 的 v1（`local:kei-fabric-smoke-v1`，可本地执行）与 v2（`local:registered-only`，普通），另建**实际存在的私有项目** `private-ops`（成员为另一主体 `someone-else`）并提交**真实私有运行** `23af7883…`。

### 主体只能看到自己的项目

| 检查 | 期望 | 实测 |
| --- | --- | --- |
| 已认证列项目 | 仅自有 | `[{"id":"queue-check","name":"queue-check"}]`，**不含 private-ops** |
| 私有项目目录 | 拒绝 | **404** `{"detail":"项目不存在或无权访问"}` |
| 私有项目运行读取 | 拒绝 | **404** `{"detail":"运行或版本不存在或无权访问"}` |
| 私有项目运行取消 | 拒绝 | **404** |

拒绝响应与「项目不存在」**完全同形**，不泄漏项目是否存在。

### 自有项目目录 JSON 的实际内容

```json
{"id":"queue-check","name":"queue-check",
 "environments":[{"id":"local-test","name":"隔离本地测试"}],
 "agents":[{"id":"runner","name":"本地测试执行器","framework":"Python"}],
 "versions":[
  {"id":"v1", ... ,"local_run_available":true},
  {"id":"v2", ... }
 ]}
```

| 边界检查 | 期望 | 实测 |
| --- | --- | --- |
| v1 具备本地执行能力 | 是 | `local_run_available: true` |
| v2 不具备 | 是 | 该键**缺省**（false 语义） |
| 内部入口引用 | 不出现 | `entry_ref` **不存在**；`local:kei-fabric-smoke-v1` **不存在** |
| 测试凭据引用 | 不出现 | `credential_ref`、`DEVELOPMENT_SECRET_REF` **均不存在** |

### 已登录原生 DSH 浏览器访问受限目录

在 390×844 下以真实 Basic 登录后访问 `/portal/catalog?project=private-ops`：显示「项目不存在或无权访问。」+「重试读取」，**不显示任何版本摘要**（截图 `02-restricted-390.png`）。

### 普通登记版本与示例草稿

- 普通版本 v2：**没有**「建立本地试跑草稿」按钮，目录照常显示（与主 Spec「普通登记版本保留原有目录与示例草稿行为」一致）。
- 通用示例草稿：从 `/portal/finance/quality/FIN-01` 的「建立复测草稿」打开，预填「收入题修复复测 / v1.4.1 / 复测 FIN-01 本期收入，并以 FIN-02 本期支出作修复对照。」，保存后草稿页出现该条目 —— **示例行为沿用正常**。

---

## 2. browser

### 视口一致性（补测重点）

测试计划指出：主报告里已完成截图是 390×844，而失败/排队/取消截图是 500×881。本轮**每次关键动作前，都在同一次工具调用内先设 CDP 视口、再断言 `innerWidth == 390`、然后操作与截图**，共 **26 次断言，全部为 390**。

该工具确实会在调用间重置宽度：本轮第一次断言（`before-first-visit`）读到 **980**，设置后立即恢复 390 —— 这印证了测试计划的判断，也说明「同一次调用内设置 + 量测 + 操作」的做法是必要的。

### 全部 9 张截图的真实尺寸

| 截图 | 实测尺寸 |
| --- | --- |
| 01-first-visit-390 | **390×844** |
| 02-restricted-390 | **390×844** |
| 03-draft-keyboard-390 | **390×1304**（整页，宽 390） |
| 05-submit-failed-390 | **390×844** |
| 06-queued-390 | **390×844** |
| 07-running-390 | **390×844** |
| 08-cancelled-390 | **390×844** |
| 09-sample-draft-390 | **390×880**（宽 390） |
| 10-sample-saved-390 | **390×844** |

**宽度全部为 390**，主报告中的 500px 问题在本轮未复现。`scrollWidth == innerWidth == 390` 在每次量测中均成立。

### 键盘实际激活草稿入口

不使用鼠标：从 `body` 起按 **Tab 12 次**到达「建立本地试跑草稿」（焦点环 `2px solid`），按 **Enter** 打开「新建任务草稿」对话框。随后用键盘填表（Tab 到 textarea 输入），保存成功，草稿进入列表。

### 提交失败保留输入、重试命中同一运行

在 CDP `Fetch` 的 **Response 阶段**先读真实响应体（拿到服务端已创建运行与提交键），再中断响应：

| 检查 | 实测 |
| --- | --- |
| 对话框保持打开 | 是 |
| 错误提示 | 「运行服务暂不可用，请重试。」 |
| 输入保留 | 「集中台本地样本」仍在 |
| 按钮变「重试提交」 | 是 |
| 首次提交键 | `8daccce5-b6c3-46d1-815c-2cdd7bfc875e` |
| 首次运行 ID | `a0ea49df-ae85-4a65-9e8e-f72b1e01ffb3` |
| 键盘 Enter 重试后 | 同一键、同一运行 ID，URL `?runProject=queue-check&run=a0ea49df…` |

### 排队、正在执行、取消、刷新

| 状态 | 实测 |
| --- | --- |
| 排队 | 「已排队」，4 秒内 **9 次**轮询 |
| 正在执行 | 用候选既有 `claim_run` 真实领取维持，显示「正在执行」「执行次数 1」，4.5 秒内 **7 次**轮询 |
| 取消 | 点「取消运行」→「已取消」 |
| 刷新 | reload 后仍「已取消」 |

服务端日志佐证：该运行共收到大量 `GET …/runs/a0ea49df…` 200，以及 `POST …/cancel` 200。

### Network / Console 说明

- **预期的鉴权响应**：首次访问时 `/api/v1/projects` 返回 **403**（无 `WWW-Authenticate`），随后通过「验证身份」触发 **401 质询**并以隔离凭据应答 —— 这两类响应是本轮有意制造并观察的。
- **预期的注入错误**：提交失败由我主动中断响应造成（`ConnectionReset`），属测试注入，不是产品错误。
- 除上述注入外，未观察到 console 报错或非预期 4xx。

---

## 3. 既有网页回归（registry.spec.ts）

主报告里 `registry.spec.ts` 被 skip 且无对应隔离证据。本轮**单独**运行它：

| 项 | 值 |
| --- | --- |
| 隔离数据库 | 全新 PostgreSQL 18.6，随机端口 53875 |
| Alembic head | **`0002_evaluation_runs`**（当前 head，不是 S1-B 的 0001） |
| 数据准备 | 升级到 head + 登记 TradeAgent + 插入 `hidden-project` |
| 运行命令 | `node node_modules/@playwright/test/cli.js test registry.spec.ts`（cwd `frontend`，env 含 `KEI_HUB_TEST_REGISTRY=1`） |
| 结果 | **1 passed**（`真实项目和 Agent 版本可刷新，拒绝跨项目并能从错误恢复`，4.4s） |
| 退出码 | 0 |

原始日志：`registry-regression/registry-spec.log`；结果：`registry-regression/result.json`。

按测试计划要求，**未重跑**已有原始通过记录的 8 个常规网页用例与 `local-runs.spec.ts`。

---

## 覆盖与未执行

**本轮实际覆盖**：私有项目与运行的拒绝（目录/读取/取消）、自有项目 JSON 字段边界、受限目录页面、v2 无本地入口、示例草稿保存与查看、390px 视口 26 次断言、键盘激活与填表、提交失败保留输入与原键、重试同运行、排队/执行中轮询、取消、刷新保持、`registry.spec.ts` 单独回归。

**本轮未执行**（按测试计划明确不需要）：8 个常规网页用例、`local-runs.spec.ts`、真实 worker 完整执行到成功（主报告已覆盖，本轮只到「正在执行」后取消）、Docker/Kubernetes（属 S5）。

---

## 观察（非阻塞）

1. **ego 运行时在调用之间会重置视口宽度**。第一次断言读到 980，说明若不显式设置就会回到默认宽度 —— 这正好解释了主报告中 500×881 截图的成因。建议后续用该工具做窄屏证据时，一律采用「同一次调用内设置 + 断言 + 截图」的模式。

2. **`claim_run` 按 `created_at` 取最旧可领取运行**。我第一次调用时领取到的是私有项目的运行，而非我自己的。这是队列的先来先服务语义，不是缺陷；测试若要精确维持某条运行，需先调整其它运行的可领取状态（本轮通过回退私有运行 + 前移目标运行的 `created_at` 实现，未改动产品代码）。

3. **示例草稿的「保存草稿」按钮位于第二层对话框**。在 `FIN-01` 详情面板之上再弹出草稿表单，因此同时存在 2 个 `dialog[open]`。功能正常（保存后草稿入列），但嵌套对话框对键盘用户的焦点管理值得后续留意。

4. **未发现产品缺陷**。三项补测全部符合 Spec 与测试计划的预期。

---

## 证据

归档目录 `E:\Codex存储\KEI-Fabric-audits\s1-c-portal\independent-candidate-01-supplement\`：

- `logs/`：`access-json.log`（JSON 边界实测）、`uvicorn.log`（真实请求记录）、`claim.log`（真实领取）
- `screens/`：9 张 390px 截图（已亲看）
- `registry-regression/`：`registry-spec.log`、`result.json`、`alembic.log`、`register.log`、`initdb.log`
- `fixture/`、`registry-regression/`：夹具脚本与日志（`connection.json` 含临时口令，**已在哈希前删除**）
- `fixture.py`、`claim.py`、`registry_regression.py`：本轮自建脚本
- `EVIDENCE-SHA256.txt`：31 份产物哈希

**凭据处理**：临时口令仅在隔离进程内使用，未写入报告、日志或证据摘要。对全部 `.md`/`.log` 做 48 位十六进制扫描，唯一命中是夹具的 `build_sha256`（`2222…`，全部为 2），非凭据。

检查点：`.tmp/review-checkpoints/cp-s14s-01.md`、`cp-s14s-02.md`（经 `dsh-context-handoff/scripts/agent.mjs` 以补件 store 记录，均返回 `DSH_CHECKPOINT`）。

## 写入边界

本轮只写本报告与上述 E 盘证据目录；`state.json`、候选文件、交接文档、**原请求第 17 轮报告与归档均未改动**。`check` 复跑仍 `passed revision=36`，工作区仍 22 条，S1.4 任务保持 `awaiting_glm`。测试用 PostgreSQL 与 uvicorn 均已停止，`data/` 目录已删除。
