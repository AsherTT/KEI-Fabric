# S1.2 s1-b-candidate-01 独立验收报告（DSH 原生会话 · DeepSeek）

请求号 `d2432214-a8f1-5d17-8dec-eeeb5b43afb6`。阶段 S1.2（S1-B 项目与最小配置），候选 `s1-b-candidate-01`。

## 执行身份与对象

- 实际执行者：DeepSeek，DSH 原生会话 `session-0f697364-9a7c-4d5a-8ef5-bd79d927ae3f`（本会话，`DSH_SESSION_ID` 原生读取）
- 实际模型：`deepseek-v4.1-flash`
- 账本：revision 25，`dev`，HEAD `7508bae79caf0d2aa9365c60c3cc1a52a6889f0c`
- 候选：`docs/development/stages/s1-b/evidence/s1-b-candidate-01.json`，SHA-256 `6a558ae3bc55c5d3a806816bc6fa050ac99b1bee5c790a0d37c91dfb80827ef8`，**112 成员**
- Spec / 交接：`docs/development/stages/s1-b/spec.md`（`2e6a9287…7bd6`）、`handoff.md`（`ad37fd41…a3a4`），与请求登记一致
- 状态：`context` revision=25 通过；`check` `passed revision=25`

**候选三方一致（执行前后各核一次）**

| 核对项 | 执行前 | 执行后 |
| --- | --- | --- |
| 清单 SHA-256 | `6a558ae3…7ef8` | `6a558ae3…7ef8` |
| 工作区 112 成员 | 无缺失、无哈希不符 | 同 |
| E 盘冻结副本 manifest | 同哈希 | 同哈希 |
| E 盘冻结副本 source | 112 成员逐文件一致 | 同 |

---

## 六项验收结果

### migration — pass

在全新的独立 PostgreSQL 集群上实跑，不是复用既有实例：

- `initdb` 创建临时集群（`--auth=scram-sha-256`、UTF8、locale=C），随机端口，随机管理员口令，用后立即停止并删除数据目录。
- `alembic upgrade head` exit 0，`alembic_version` = **`0001_project_registry`**。
- **独立读取真实表结构**（不依赖被测脚本的断言）：6 张表 `agent_versions, agents, alembic_version, project_environments, project_memberships, projects`；`agent_versions` 14 列，其中 `credential_ref` 是唯一可空列；全库 6 主键、5 外键、26 检查约束。服务端版本 **18.6**。
- 另跑官方 `verify-candidate.py`：`migration.log`、`migration-consistency.log`（"No new upgrade operations detected"）。

### registry — pass

- 试点 `TradeAgent / 专业研究 Agent / source-aab5e7aecd0c` 登记 **两次**，两次输出相同（`register-1.log`、`register-2.log`），重复登记稳定。
- 同一版本 ID 改 `build_sha256` 再登记 → `EnrollmentConflict` **被拒绝**，版本不可改写。
- 读回内容含版本摘要与 M2/M3 引用（`model_ref`、`prompt_ref`、`tool_ref`、`source_ref`、`entry_ref`），均为 `git:…@aab5e7ae…` 形式。
- **真实源码版本独立复核**：`E:\Codex存储\TradeAgent` 的 HEAD 确为 `aab5e7aecd0c6cce80420d1eb6904e0f9ead7c71`；`git ls-tree -r -z -- backend pyproject.toml` **320 个文件**的字节流 SHA-256 = `256d0489bd7efe1062640c94f41b547fc47592c965697f5c5698332809d94a63`，与清单登记的 `build_sha256` **完全一致**；5 个引用文件的 SHA-256 逐条比对 **5/5 全部一致**（`research.py`、`policy.py`、`synthesis.py`、`contracts/research.py`、`research_sources.py`）。
- `call_authorization` 为 `null`、`credential_ref` 为 `null`，符合"仅登记版本、不授予调用能力"的阶段边界；实测外部 Agent 调用次数 **0**。

### access — pass

| 场景 | 期望 | 实测 |
| --- | --- | --- |
| 匿名 `GET /api/v1/projects` | 401 + Basic challenge | **401**，`WWW-Authenticate: Basic realm="KEI Fabric"` |
| 错误口令 | 401 | **401** |
| 认证用户列项目 | 仅成员项目 | **200**，仅 `[{"id":"tradeagent","name":"TradeAgent"}]` |
| 跨项目直接访问 `/api/v1/projects/hidden-project` | 拒绝 | **404**，且与不存在项目 `nonexistent` 的响应体**完全相同**（不泄漏存在性） |
| 公开字段限定 | 不含内部字段 | 响应中无 `credential_ref`、`entry_ref`、`DEVELOPMENT_SECRET_REF`（在浏览器 390px 视口内实测 innerText，0 命中） |
| 缓存 | 不缓存 | `cache-control: no-store` |
| `/registry-access` 已认证 | 303 → `/portal/catalog` | **303, location=/portal/catalog** |
| `/registry-access` 匿名 | 401 | **401**，含 Basic challenge |

身份用 `secrets.compare_digest` 分别比较用户名与口令，非短路比较。

### web — pass

- `scripts/frontend.ps1 check` exit 0：oxlint 无警告无错误、单元测试通过、`openapi-typescript` 产物与 `src/api/generated.ts` 一致、`tsc --noEmit` + `vite build` 通过。
- `scripts/backend.ps1 check` exit 0：Ruff + pytest + 协作套件 + 预检 10/10。
- 目录页在既有布局下工作：选择登记项目后 `?project=tradeagent`，选择 Agent 后 `?project=tradeagent&agent=research&version=source-aab5e7aecd0c`，**刷新后选择与版本摘要都保持**。
- 错误态（503）显示"项目登记服务暂不可用。"+「重试读取」，点击后恢复 `TradeAgent` 列表；未认证态显示"请先验证本地操作者身份。"+「验证身份」（`/registry-access`）；跨项目态显示"项目不存在或无权访问。"。三种状态均可操作。

### browser — pass

用真实 DSH 浏览器（`dsh-browser-cdp` 1.9.51，Chrome 158.0.8127.38，CDP 1.3）访问带隔离 PostgreSQL 数据的本机 Portal（`127.0.0.1:8531`）。

- **认证方式**：用 CDP `Fetch.authRequired` + `continueWithAuth` 提供 Basic 凭据，等价于浏览器原生登录，未改动应用代码。
- **目录**：`/portal/catalog` 显示「已登记项目 → TradeAgent / tradeagent」。
- **三级选择**：TradeAgent → Agent 版本 → 专业研究 Agent，逐步落到深链接 `?project=tradeagent&agent=research&version=source-aab5e7aecd0c`。
- **刷新恢复**：reload 后 URL 与「版本摘要」区块均保持。
- **跨项目拒绝**：`?project=hidden-project` 显示"项目不存在或无权访问。"，且不显示版本摘要。
- **失败与恢复**：CDP 注入 503 → "项目登记服务暂不可用。"；撤销注入后点「重试读取」→ 恢复 `TradeAgent`。
- **未认证**：注入 401 → "请先验证本地操作者身份。"+「验证身份」链接指向 `/registry-access`。
- **390px**：`scrollWidth == innerWidth == 390`，无横向溢出；长哈希与 git 引用正常折行。
- **键盘**：Tab 顺序含跳转链接 → 品牌 → 搜索 → 侧栏 → 面包屑 → **TradeAgent**（焦点环 2px `rgb(114,80,193)`）→ 搜索输入 → 两个评测集 → 重新检查；Enter 在 TradeAgent 上触发选择，URL 变为 `?project=tradeagent`。
- **固定样例回归**：四个资产视图（用例质量 / 样本字段 / 数据血缘 / 运行历史）与首页样式在本轮 Playwright 8 项中全部通过。

**已亲自查看的截图（4 张）**：`registry-1440.png`（登记项目 + 完整版本摘要 + 下方固定样例）、`registry-390.png`（窄屏折行与无溢出）、`registry-need-auth.png`（未认证态）、`registry-error.png`（503 错误态）。

**网络与控制台**：目录页仅 `/api/v1/projects` 与 `/api/v1/health` 两次调用；首页与资产页无额外后端请求；未观察到 console 报错或 4xx 资源。

### skills — pass

`python -X utf8 -B scripts/skills.py check` exit 0：**45 skills / 734 files verified**。三个通用交接技能 `context-handoff`、`dsh-context-handoff`、`codex-dsh-report-relay` 均在 `.agents/skills` 下并通过校验。本报告使用项目内通用派发入口（`codex-dsh-report-relay/scripts/relay.mjs`）回传。

---

## 观察（非阻塞）

1. **Playwright 套件按设计跳过 1 项**。`frontend.ps1 browser` 运行 9 项：8 通过，`registry.spec.ts` 因未设 `KEI_HUB_TEST_REGISTRY=1` 而 **skip**。该项在 `verify-candidate.py` 内以隔离数据库单独跑过并通过（`registry-browser.log`：1 passed）。即该项并非未覆盖，而是在不同入口下运行；若希望 `frontend.ps1 browser` 一次跑全 9 项，需要为该入口准备隔离库。

2. **浏览器端 Basic 认证的首个请求会挂起**。未提供凭据时，Chromium 对 `401 + WWW-Authenticate` 的响应保持在 pending 状态，页面停在"正在读取项目…"而非渲染错误态；只有显式取消或提供凭据后才继续。这是浏览器对 Basic 质询的标准行为，但意味着**在真实浏览器里，未认证用户不会自然看到"验证身份"提示**，除非质询被取消。本轮我通过 CDP 显式处理质询后才观察到 401 分支的 UI：**该分支的 UI 代码存在，但不必然在真实浏览器中显现**，须如实记录。

3. **`verify-candidate.py` 的路径断言**要求从项目根运行（`work.is_relative_to(root.parent / "KEI-Fabric-audits")`）；从 `backend/` 运行会直接断言失败。交接文档写的是"在项目根加载 project-env 后执行"，与实现一致，但错误信息不直观。

4. **`verify-candidate.py` 会在证据目录里留下完整 PG 数据目录**（约 150 MB）。本轮已清理 `data/` 子目录只保留日志与结果，证据目录降到 0.5 MB。后续建议脚本自行清理或在文档中说明。

---

## 结论

- S1-B 六项（migration / registry / access / web / browser / skills）在 `s1-b-candidate-01` 上 **全部通过**。
- 真实试点登记可核对：源码仓库 HEAD、320 文件树哈希、5 个引用文件哈希均与登记一致，未发现伪造或漂移。
- 候选 112 成员执行前后各核一次，无漂移；`check` 恒为 `passed revision=25`。
- 两处需如实说明的实现细节见「观察」第 1、2 条，均不构成阻塞。

## 证据

归档目录 `E:\Codex存储\KEI-Fabric-audits\s1-b\independent-candidate-01\`：

- `proof/`：官方脚本产物（`migration.log`、`migration-consistency.log`、`register-1.log`、`register-2.log`、`registry-browser.log`、`registry-result.json`、`postgres-init.log` 等）
- `logs/`：`verify-candidate.log`、`schema-check.log`（独立表结构读取）、`api.log`、`web.log`、`browser-suite.log`、`skills.log`、`uvicorn.log`
- `screens/`：4 张截图（已亲看）
- `schema_probe.py`、`browser_db.py`：本轮自建的独立验证脚本
- `EVIDENCE-SHA256.txt`：41 份产物哈希

检查点：`.tmp/review-checkpoints/cp-s12-01.md`、`cp-s12-02.md`（经 `dsh-context-handoff/scripts/agent.mjs` 记录，均返回 `DSH_CHECKPOINT`）。

## 写入边界

本轮只写本报告与上述 E 盘证据目录；`docs/collaboration/state.json`、候选文件、交接文档均未修改。`check` 复跑仍 `passed revision=25`，工作区仍 22 条，S1.2 任务保持 `awaiting_glm`。测试用的 PostgreSQL 实例与 API 进程均已停止，临时数据目录已删除。
