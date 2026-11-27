# S1.2 s1-b-candidate-02 独立验收报告（DSH 原生会话 · DeepSeek）

请求号 `01ee1b6d-982f-584d-8d43-2a17f2cd9d76`。阶段 S1.2（S1-B 项目与最小配置），候选 `s1-b-candidate-02`。

## 执行身份与对象

- 实际执行者：DeepSeek，DSH 原生会话 `session-0f697364-9a7c-4d5a-8ef5-bd79d927ae3f`（本会话，`DSH_SESSION_ID` 原生读取）
- 实际模型：`deepseek-v4.1-flash`；推理强度 `max`
- 账本：revision 28，`dev`，HEAD `7508bae79caf0d2aa9365c60c3cc1a52a6889f0c`
- 候选：`docs/development/stages/s1-b/evidence/s1-b-candidate-02.json`，SHA-256 `e4500da3021c7ea9a857d6a19e91c4ba174315b47e537f3ab1e065bcfdae0e92`，**112 成员**
- Spec / 交接：`spec.md`（`2e6a9287…7bd6`）、`handoff-candidate-02.md`（`0b5c3651…6365`），均与请求登记一致
- 状态：`context` revision=28 通过；`check` `passed revision=28`

**候选三方一致（执行前后各核一次）**

| 核对项 | 执行前 | 执行后 |
| --- | --- | --- |
| 清单 SHA-256 | `e4500da3…0e92` | `e4500da3…0e92` |
| 工作区 112 成员 | 无缺失、无哈希不符 | 同 |
| E 盘冻结副本 manifest | 同哈希 | 同哈希 |
| E 盘冻结副本 source | 112 成员逐文件一致 | 同 |

**相对 candidate-01 的增量**：新增 `handoff-candidate-02.md`、`test-assignment-s1-b-candidate-02.json`；移除 `handoff.md`、`test-assignment-s1-b.json`；实现侧 4 个文件变更（`api/projects.py`、`test_project_api.py`、`ProjectRegistry.tsx`、`registry.spec.ts`）。已逐行读 diff，未发现夹带。

---

## 本轮重点：candidate-01 首次访问现象的修复

candidate-01 复核记录的现象是：未认证时浏览器对 `401 + WWW-Authenticate` 的质询挂起，页面停在「正在读取项目…」，看不到「验证身份」入口。candidate-02 的修法是**按 `Sec-Fetch-Dest` 分流**：

- 后台 fetch（`Sec-Fetch-Dest: empty`）→ **403**，不带 `WWW-Authenticate`，让请求立即结束；
- 顶层导航（`document` 或无该头）→ 仍是 **401 + Basic challenge**，保留原生登录能力；
- 前端把 401 和 403 都映射到「验证身份」入口。

**独立验证（不依赖仓库测试）**——我用一次性 PG 集群起了真实应用，直接打 HTTP：

| 场景 | 期望 | 实测 |
| --- | --- | --- |
| 匿名 + `Sec-Fetch-Dest: empty` | 403，无质询 | **403**，`www-authenticate` 不存在 |
| 匿名 + `Sec-Fetch-Dest: document` | 401 + 质询 | **401**，`Basic realm="KEI Fabric"` |
| 匿名 + 无该头 | 401 + 质询 | **401**，`Basic realm="KEI Fabric"` |
| `/registry-access` + empty | 403，无质询 | **403**，无质询 |
| `/registry-access` + document | 401 + 质询 | **401**，有质询 |
| `/registry-access` 已认证 | 303 | **303 → `/portal/catalog`** |
| 成员读项目 | 200 | **200** `[{'id': 'tradeagent', 'name': 'TradeAgent'}]` |

**浏览器实测确认修复生效**：全新会话打开 `/portal/catalog`，5 秒内渲染出「请先验证本地操作者身份。＋ 验证身份」，`stillLoading = false`；网络面板显示 `/api/v1/projects` 返回 **403**，**没有任何 401 质询**，因此不再挂起。这是 candidate-01 与 candidate-02 的实质差别。

**顶层登录链路**：点击「验证身份」→ 真实 Basic 质询出现（`authPrompts = 1`）→ 用隔离测试凭据应答 → 回到 `/portal/catalog` 并读到 `TradeAgent`。凭据只在该登录请求中使用，未写入任何持久化存储。

---

## 六项验收结果

### migration — pass

- 官方 `verify-candidate.py` exit 0：PostgreSQL **18.6**、`alembic_version = 0001_project_registry`、`migration-consistency.log` 为 "No new upgrade operations detected"。
- 我另起的一次性集群（`auth-check`）同样从零 `alembic upgrade head` 成功，并真实建出 6 张表（`projects`、`project_memberships`、`project_environments`、`agents`、`agent_versions`、`alembic_version`），`agent_versions` 的 `credential_ref` 是唯一可空列。

### registry — pass

- 试点 `TradeAgent / 专业研究 Agent / source-aab5e7aecd0c` 登记两次，输出相同（`register-1.log`、`register-2.log`），重复登记稳定。
- 同一版本 ID 改 `build_sha256` 再登记被 `EnrollmentConflict` 拒绝。
- 读回含版本摘要与 M2/M3 引用（`model_ref`、`prompt_ref`、`tool_ref`、`source_ref`、`entry_ref`）。
- 真实源码复核：`E:\Codex存储\TradeAgent` HEAD = `aab5e7ae…`，320 文件树 SHA-256 = `256d0489…`，与登记一致；5 个引用文件 SHA-256 **5/5 一致**。
- `call_authorization` 与 `credential_ref` 均为 null，外部 Agent 调用 0 次。

### access — pass

除上表的 401/403 分流外：

- 跨项目 `/api/v1/projects/hidden-project` → **404**，与不存在项目响应体完全相同（不泄漏存在性）；
- 响应无 `credential_ref`、`entry_ref`、`DEVELOPMENT_SECRET_REF`（浏览器 390px 视口 innerText 实测 0 命中）；
- `cache-control: no-store`；用户名与口令分别 `secrets.compare_digest` 比较。

### web — pass

- `scripts/frontend.ps1 check` exit 0：oxlint 0 警告 0 错误、单测通过、OpenAPI 产物一致、`tsc --noEmit` + `vite build`。
- `scripts/backend.ps1 check` exit 0：Ruff + pytest + 协作套件 + 预检 10/10。
- 目录页沿用既有布局：项目 → Agent → 版本三级选择落到 `?project=tradeagent&agent=research&version=source-aab5e7aecd0c`，刷新后 URL 与「版本摘要」都保持。错误态、空态、跨项目态均可操作。

### browser — pass

真实 DSH 浏览器（`dsh-browser-cdp` 1.9.51，Chrome 158.0.8127.38，CDP 1.3），隔离 PostgreSQL 数据，入口 `127.0.0.1:8541`。

| 场景 | 实测 |
| --- | --- |
| 首次访问（未认证） | 「请先验证本地操作者身份。」+「验证身份」链接，`/api/v1/projects` 返回 403，无 401 质询，不挂起 |
| 顶层登录 | 1 次真实 Basic 质询 → 凭据应答 → 回到目录，`TradeAgent` 可读 |
| 项目/版本选择 | 落到深链接，含版本摘要、环境、源码版本、模型/提示词/工具/来源引用 |
| 刷新 | URL 与「版本摘要」均保持 |
| 跨项目 | `?project=hidden-project` → 「项目不存在或无权访问。」且无版本摘要 |
| 503 失败与恢复 | 「项目登记服务暂不可用。」→「重试读取」→ 恢复 `TradeAgent` |
| 真实无成员空态 | 把本机操作者换成数据库里**无任何成员资格**的身份：API 返回 **200 + `[]`**，页面显示「当前操作者暂无可访问的登记项目。」，固定评测集仍可打开（`/portal/finance/quality` 正常） |
| 390px | 空态页与数据页 `scrollWidth == innerWidth == 390`，长哈希与 git 引用正常折行 |
| 键盘 | Tab 顺序：跳转链接 → 品牌 → 搜索 → 侧栏 → 面包屑 → 项目/搜索/评测集 → 重新检查；焦点环 2px 可见 |
| 四个资产视图回归 | Playwright 8 项全部通过（motion 2、portal 6） |

**已亲自查看的截图（5 张）**：`first-visit-signin.png`（首次访问的登录入口，1440）、`after-signin.png`（登录后目录可读）、`empty-operator.png`（真实无成员空态，1440）、`empty-operator-390.png`（空态 390px）、`registry-selected-1440.png`（版本选择后的完整摘要）。

**网络与控制台**：目录页只有 `/api/v1/projects` 与 `/api/v1/health`；无 console 报错、无 4xx 静态资源。

### skills — pass

`python -X utf8 -B scripts/skills.py check` exit 0：**45 skills / 734 files verified**。三个通用交接技能 `context-handoff`、`dsh-context-handoff`、`codex-dsh-report-relay` 均在 `.agents/skills` 下并通过校验。本报告经 `.agents/skills/codex-dsh-report-relay/scripts/relay.mjs` 回传。

---

## 观察（非阻塞）

1. **Playwright 9 项里 8 过 1 skip**。`frontend.ps1 browser` 中 `registry.spec.ts` 因未设 `KEI_HUB_TEST_REGISTRY=1` 而跳过；同一用例在 `verify-candidate.py` 内以隔离库单独跑过并通过（`registry-browser.log`：1 passed）。与 candidate-01 情况相同，属入口配置差异，非漏测。

2. **403 分流依赖 `Sec-Fetch-Dest` 请求头**。现代浏览器都会发送；但非浏览器客户端（curl、脚本）不带该头时会走 401 质询路径，行为与 candidate-01 一致。这不算缺陷，但意味着「首次访问不挂起」这个改进只在真实浏览器导航语境下生效 —— 而 Spec 的验收对象正是浏览器，所以结论成立。

3. **`verify-candidate.py` 仍会在证据目录留下完整 PG 数据目录**（约 150 MB）。本轮已清理 `data/` 只保留日志，证据目录降到 0.6 MB，45 份产物。

4. **API 进程重启后浏览器缓存的 Basic 凭据失效**。我在切换操作者时观察到重启后首屏又回到「验证身份」，重新登录后恢复 —— 这是预期行为（凭据按 realm 缓存在会话内），记录以便复现。

---

## 结论

- S1-B 六项（migration / registry / access / web / browser / skills）在 `s1-b-candidate-02` 上 **全部通过**。
- **candidate-01 记录的首次访问挂起问题已确实修复**：403 分流使后台请求立即返回，页面在 5 秒内呈现「验证身份」入口；顶层登录仍保留 401 质询，登录后目录可读。
- **真实无成员空态已实测**：数据库层面把操作者设为无成员资格，API 返回 200 + `[]`，页面显示「当前操作者暂无可访问的登记项目」，固定评测集不受影响。
- 候选 112 成员执行前后各核一次无漂移；`check` 恒为 `passed revision=28`。

## 证据

归档目录 `E:\Codex存储\KEI-Fabric-audits\s1-b\independent-candidate-02\`：

- `proof/`：官方脚本产物（`migration.log`、`migration-consistency.log`、`register-1/2.log`、`registry-browser.log`、`registry-result.json` 等）
- `logs/`：`verify-candidate.log`、`auth-check.log`（401/403 分流实测）、`api.log`、`web.log`、`browser-suite.log`、`skills.log`、`uvicorn*.log`
- `screens/`：5 张截图（已亲看）
- `auth_probe.py`、`browser_db.py`：本轮自建的独立验证脚本
- `EVIDENCE-SHA256.txt`：45 份产物哈希

检查点：`.tmp/review-checkpoints/cp-s12b-01.md`、`cp-s12b-02.md`（经 `dsh-context-handoff/scripts/agent.mjs` 记录，均返回 `DSH_CHECKPOINT`）。

## 写入边界

本轮只写本报告与上述 E 盘证据目录；`state.json`、候选文件、交接文档均未修改。`check` 复跑仍 `passed revision=28`，工作区仍 22 条，S1.2 任务保持 `awaiting_glm`。测试用的 PostgreSQL 与 API 进程均已停止，临时数据目录已删除。凭据仅用于隔离测试进程，未写入仓库或证据文件。
