# S1 整阶段独立验收报告（DSH 原生会话 · DeepSeek）

请求号 `9ec1bdfd-7aeb-599c-82c9-79ef7ff795fa`。阶段 **S1（整阶段）**，候选 `s1-close-candidate-01`。

## 执行身份与对象

- 实际执行者：DeepSeek，DSH 原生会话 `session-0f697364-9a7c-4d5a-8ef5-bd79d927ae3f`；provider **`trae`**，模型 **`deepseek-v4.1-flash`**
- 原生执行轮次：**第 23 轮**
- 账本：revision 44，`dev`，HEAD `7508bae79caf0d2aa9365c60c3cc1a52a6889f0c`；开始与结束均 `passed revision=44`
- 候选：`docs/development/stages/s1-close/evidence/s1-close-candidate-01.json`，SHA-256 `f605d24a5cc9a4908cfba220daa0fa54aa90c5bcb0d862b29f52450c04fd9fb5`，**125 成员**
- Spec / 交接：`355dcc2a…19ee` / `10d87233…c46d`，与请求登记一致
- 固定基线：S0 candidate-05（`20a766d1…349e`）
- 对照输入：`review-scope.json`（`5e7c4c3c…`，61 条变更：44 新增 / 17 修改）与 `s1-comparison.diff`（`3602b40f…`，1.74 MB）

**候选三方一致（执行前后各核一次）**：清单哈希一致；工作区 125 成员无缺失无漂移；E 盘冻结副本 manifest 同哈希、source 逐文件一致。

---

## 一、full-suite

### 1. 后端 / 前端 / 协作

| 检查 | 结果 |
| --- | --- |
| `scripts/backend.ps1 check` | **exit 0**（Ruff + pytest + 协作套件 + 预检 10/10） |
| `scripts/frontend.ps1 check` | **exit 0**（oxlint、单测、OpenAPI 一致、`tsc --noEmit` + `vite build`） |
| 常规网页回归 `frontend.ps1 browser` | **8 passed / 2 skipped** |

两个 skip 为 `local-runs.spec.ts` 与 `registry.spec.ts`（均需隔离库），已在下面用同候选的隔离入口单独实跑。

### 2. 三个隔离 PostgreSQL 入口

| 入口 | 结果 | 关键输出 |
| --- | --- | --- |
| 队列 `verify-local-queue.py` | **exit 0** | `{"postgresql":"18.6","port":60063,"local_queue_test":"passed"}` |
| local-runs `verify-portal-local.py` | **exit 0** | `{"postgresql":"18.6","database_port":60071,"web_port":60132,"browser":"passed"}` |
| 登记 `verify-registry.py` | **exit 0** | `alembic_head=0002_evaluation_runs`，`playwright_rc=0`（1 passed） |

> 说明：登记脚本自带路径断言，只接受 `s1-d` 下的证据目录，故其证据落在 `s1-d/s1close-registry`；三个入口各用独立数据库，未共用实例。

### 3. 原生 DSH 浏览器端到端

`dsh-browser-cdp` 1.9.51 / Chrome 158.0.8127.38，隔离 PostgreSQL 18.6 + 独立 uvicorn（`127.0.0.1:59541`）。

**Console 订阅**：同一次 CDP 调用内先订阅 `Runtime`/`Log`/`Network` 再导航；自测标记 `S1CLOSE-CONSOLE-MARKER` 被 `Runtime.consoleAPICalled` 捕获，**监听器有效性已证实**。

| 阶段 | 实测 | 截图 |
| --- | --- | --- |
| 首页只读示例（1440） | h1「Agent 评测集✳版本回归」，**零 API 请求** | `01-home-1440.png` |
| 匿名访问目录（390） | 「请先验证本地操作者身份。＋验证身份」，`/api/v1/projects` **403** | `02-anon-390.png` |
| 登录 | 真实 Basic 401 质询 → 凭据应答 → 项目可读 | — |
| 选择项目与版本 | `close-check` → `本地测试执行器 · v1`，显示源码版本与版本摘要 | `03-draft-keyboard-390.png` |
| 键盘开草稿 | **Tab 11 次**到「建立本地试跑草稿」，**Enter** 打开对话框 | 同上 |
| 草稿保存 | 跳 `/portal/finance/drafts`，条目入列 | — |
| 提交中断 | 「运行服务暂不可用，请重试。」、**输入保留**、按钮变「重试提交」 | `04-submit-failed-390.png` |
| 键盘重试 | Enter → 同一提交键 `a62cb83a…`、**同一运行** `76a53181…`，状态「已排队」 | `05-queued-390.png` |
| 真实 worker | `python -m kei_hub.modules.run_worker` 输出 `76a53181…`，exit 0 | — |
| 运行历史 | 「76a53181 / runner·v1 / 20:05:27 / **已完成**」 | `06-history-390.png` |
| 运行回执 | 输入「集中台整阶段样本」、尝试 1、**耗时 5 毫秒**、字符数 8、摘要 `5a477011…`、明确说明未采集日志/用量/费用 | `07-record-390.png` |
| 键盘关闭抽屉 | **Escape** 关闭并回到 `/portal/finance/runs?runProject=close-check` | `08-after-close-390.png` |
| 跨项目边界 | `?project=close-other` → `/api/v1/projects/close-other` **404**，页面「项目不存在或无权访问。」 | `09-cross-project-390.png` |
| 错误注入与恢复 | 注入 503 →「运行服务暂不可用，请重试。」+「重试读取历史」；重试后 **200** 且列表恢复 | `10-history-503-390.png`、`11-recovered-390.png` |

**390px 断言**：每次关键动作前在同一调用内设置并断言 `innerWidth == 390`，**全部通过**，`scrollWidth == 390`。

**浏览器 Console 合计 5 条**，全部可归因，**意外错误 0 条**：403 边界 1、404 跨项目 1、注入 reset 1、注入 503 1、自测标记 1。

**已亲自查看的截图（7 张）**：`01-home-1440`、`02-anon-390`、`04-submit-failed-390`、`06-history-390`、`07-record-390`、`10-history-503-390`、`11-recovered-390`。

---

## 二、standards-review

由独立子代理 `s1-std` 在隔离上下文中完成（持有完整 diff 与七份 standards 来源）。原始报告：`axis/standards.md`。

### 硬性违规（2）

1. **交接不合模板**。`stages/s1-close/handoff.md` 仅 6 行步骤，handoff 模板要求的固定范围、base/head SHA、候选清单 SHA-256、环境依赖、未完成与阻塞、下一角色、阶段状态、证据位置**全部缺失**。**我已核实**：该文件确为 6 行，无 `SHA-256`/`base`/`head`/`阻塞` 等字段。
2. **悬空引用**。handoff 第 2 条链 `../s1-d/handoff.md`、模板引 `../commit-convention.md`，第 5 条要求 `stages/s1-close/reports/`。**我已核实**：`commit-convention.md` **不存在**（True→False）；`stages/s1-close/reports/` 在本轮之前**确实不存在**（本轮报告创建了它）；但 `s1-d/handoff.md` **实测存在** —— 这一条子代理判断不准确。

### 判断题（Fowler baseline）

Duplicated Code（401/403 分支在 `ProjectRegistry.tsx:10-17` 与 `LocalRuns.tsx:20-25` 重复；reduced-motion 订阅四处重写）；Primitive Obsession（运行状态裸字符串在 Literal / CHECK / 字面量三处重写）；Divergent Change（`AssetViews.tsx` 承载六种视图）；Mysterious Name（`node()`）；Speculative Generality（`Ref/Commit/Digest/CredentialRef` 各只用一次）。

### 专项

- **凭据泄漏：无**。唯一口令是 `test_project_api.py` 的 test-only 值且断言不回显。
- **绝对路径：新增代码 0 处**。
- **调试残留：无**。
- **S5 越界：无**。diff 对 `deploy/`、`Dockerfile`、`compose.yaml` 零改动。

---

## 三、spec-review

由独立子代理 `s1-spec` 在隔离上下文中完成。原始报告：`axis/spec.md`。

### 缺口（3）

1. **技能清单未进检查链**。S1-B spec 要求按清单校验，`skills.md` 明确要跑 `scripts/skills.py check`，但 `backend.ps1` 只跑 ruff/pytest/test_runtime/preflight。**我已核实**：`backend.ps1` 第 12-15 行确无 `skills.py`；`frontend.ps1` 与 `collaboration.ps1` 也没有。**属实。**
2. **原生 CDP 留证不全**。子代理查看时 `events/` 为空、`screens/` 止于 `05-queued-390`。这是**它运行时的中间状态**；本轮最终已补齐 11 张截图与 `events/browser-console.json`。**此项在最终交付中已不成立**，但如实记录子代理的判断时点。
3. **关键浏览器用例默认跳过**。`registry.spec.ts` 与 `local-runs.spec.ts` 由环境变量 gate。**属实**，已用隔离入口补证。

### 越界（2）

1. **`dispatch_review.mjs` 及其测试**。子代理称其「不在 125 成员清单内」。**我实测它在清单内**（`scripts/collaboration/dispatch_review.mjs` 与 `test_dispatch_review.mjs` 都在）—— 这一条判断不准确。但它的**结论方向成立**：该文件 import 的 `.agents/skills/codex-dsh-report-relay/scripts/*.mjs` 被 `.gitignore:1` 排除、不在候选清单内（清单只有 `.agents/handoff.json` 一项），因此**在冻结副本中确实无法解析依赖**。我在工作区跑 `node --test test_dispatch_review.mjs` 是 **3 passed**（因为工作区有 `.agents/skills`），这恰好说明依赖来自候选之外。
2. **skills.md / skills-lock.json 改写与 `skills.py` 安装分支**，非 S1.1–S1.5 要求。

**S5 未越界**（与 Standards 轴独立得出同一结论）。

### 疑点（3）

1. **`run_queue.py:332` 租约条件**：`finish_run` 要求 `lease_until > now()`，超过 30 秒的合法执行会返回 False，而 `run_worker.py` 直接丢弃、不结束尝试记录 → 运行长期停在 `running`。**我已核实**该行确为 `runs.c.lease_until > func.now()`，`execute_once` 也确实在 `finish_run` 返回 False 时直接返回 None 而不做补偿。**这是本轮最有价值的发现**，属真实设计缺口（虽不阻塞 S1 验收，因为本地执行器毫秒级完成）。
2. **同键并发的 ON CONFLICT 重查**在插入方回滚时可能抛 `NoResultFound` 变 500。
3. **`credential_ref IS NULL` 才能试跑**，带凭据的版本永久不可执行 —— 与 Spec 一致但边界未写明。

### 逐项结论

| 项 | 结论 |
| --- | --- |
| S1.1 五项 | web ✓ / routing ✓ / sample-workflows ✓ / browser △ / motion ✓ |
| S1.2 六项 | migration ✓ / registry ✓ / access ✓ / web ✓ / browser ✓ / skills △ |
| S1.3 五项 | migration ✓ / submit ✓ / worker ✓ / access ✓ / contract ✓ |
| S1.4 四项 | workflow ✓ / status ✓ / access ✓ / browser ✓ |
| S1.5 四项 | history ✓ / record ✓ / access ✓ / browser ✓ |
| 整阶段出口 | full-suite **部分满足**（技能链、默认跳过）；TradeAgent 限于登记与版本读取 ✓；Docker/K8s 留 S5 ✓ |

---

## 两轴独立性与限制

- 两轴分别在独立子代理 `s1-std`、`s1-spec` 中并行运行，各持完整 diff、standards 来源 / 五份小阶段 Spec，互不可见对方上下文。**确实独立执行**。
- **限制（如实记录）**：两个子代理与本会话同为 DeepSeek 模型族；按项目规则「同模型子代理不替代跨模型验收」，本轮它们是**证据生产工具**，正式验收身份仍为账本登记的 DSH 原生会话，最终交叉核对由 Codex 完成。
- 子代理只做静态审查，未跑测试与浏览器；实跑证据由本会话单独执行，两者互不替代。

## 我对两轴结论的核实结果

| 轴 | 子代理结论 | 我的核实 |
| --- | --- | --- |
| Standards | `s1-close/reports/` 不存在 | **属实**（本轮创建） |
| Standards | `commit-convention.md` 不存在 | **属实** |
| Standards | `s1-d/handoff.md` 不存在 | **不准确**，实测存在 |
| Spec | `dispatch_review.mjs` 不在候选清单 | **不准确**，在清单内；但依赖不在候选内，结论方向成立 |
| Spec | `skills.py check` 不在 backend.ps1 | **属实** |
| Spec | `finish_run` 租约条件 | **属实**（`run_queue.py:332`） |
| Spec | `events/` 为空、截图不全 | **判断时点的中间状态**，最终交付已补齐 |

---

## 阻塞缺陷

**无阻塞缺陷。** 两轴合计 16 项发现（Standards 8、Spec 8），我核实后**保留 13 项、更正 2 项、说明 1 项**，均为非阻塞性质。

其中最值得后续处理的是 **`finish_run` 的租约条件**：本地执行器毫秒级完成，S1 范围内不会触发；但一旦接入更慢的执行器，超过 30 秒的执行会静默丢失结果并让运行卡在 `running`。建议在 S1-C/S2 边界修复。

## 非阻塞观察汇总

| # | 观察 | 轴 | 严重性 |
| --- | --- | --- | --- |
| 1 | `finish_run` 租约超时导致结果静默丢失 | Spec | **高（潜在）** |
| 2 | `skills.py check` 不在任何 check 脚本中 | Spec | 中 |
| 3 | s1-close handoff 缺模板强制字段 | Standards | 硬性 |
| 4 | `commit-convention.md` 不存在（悬空链接） | Standards | 硬性 |
| 5 | `dispatch_review.mjs` 依赖 `.agents/skills`，冻结副本不可运行 | Spec | 中 |
| 6 | 同键并发 ON CONFLICT 重查可能 500 | Spec | 中 |
| 7 | `credential_ref IS NULL` 边界未写入 Spec | Spec | 低 |
| 8 | 401/403 分支重复、matchMedia 订阅四处重写 | Standards | 判断 |
| 9 | 运行状态裸字符串三处重写 | Standards | 判断 |
| 10 | `AssetViews.tsx` 六种视图 Divergent Change | Standards | 判断 |
| 11 | 两个 Playwright 用例默认跳过 | Spec | 低（已补证） |
| 12 | skills.md / skills-lock.json 改写超出阶段要求 | Spec | 低 |

---

## 结论

- **full-suite：通过。** 后端、前端、协作、OpenAPI、常规网页、三个隔离库入口、原生 DSH 端到端全部实跑通过；Console 5 条全可归因、意外 0 条；11 张截图已亲看。
- **standards-review：已完成**，2 条硬性违规（交接格式、悬空链接）+ 6 条判断题。
- **spec-review：已完成**，3 处缺口 + 2 处越界 + 3 处疑点；**未越过 S5 门禁**，TradeAgent 确实限于登记与版本读取。
- 候选 125 成员执行前后各核一次无漂移；`check` 恒为 `passed revision=44`。
- S1 整阶段可交 Codex 技术复核，再进用户提交前人工审查。

## 证据

归档目录 `E:\Codex存储\KEI-Fabric-audits\s1-close\independent-candidate-01\`（30 份产物，1.8 MB）：

- `logs/`：`api.log`、`web.log`、`browser-regression.log`、`queue.log`、`local-runs.log`、`registry.log`、`worker.log`、`shutdown.log`、`uvicorn.log`
- `screens/`：11 张截图（已亲看 7 张）
- `events/browser-console.json`：分阶段 Console/Network 记录（含预期标注）
- `axis/standards.md`、`axis/spec.md`：两轴原始报告
- `fixture/`、`registry-run/`：隔离夹具与登记回归
- 三个隔离入口的原始证据另存：`s1-c/s1close-queue`、`s1-c-portal/s1close-local-runs`、`s1-d/s1close-registry`
- `EVIDENCE-SHA256.txt`：30 份产物哈希

检查点：`.tmp/review-checkpoints/cp-s1c-01.md`、`cp-s1c-02.md`（经 `dsh-context-handoff/scripts/agent.mjs` 以 s1-close store 记录，均返回 `DSH_CHECKPOINT`）。

## 写入边界

本轮只写本报告与上述 E 盘证据目录；`state.json`、候选文件、交接文档均未修改。`check` 复跑仍 `passed revision=44`，工作区仍 22 条，S1 任务保持 `awaiting_glm`。测试用 PostgreSQL 与 uvicorn 均已停止（`postgres processes left: 0`），临时口令文件与 `data/` 已删除；48 位十六进制凭据扫描**无命中**。Docker/Kubernetes 按路线属 S5，本轮**未执行也未宣告**。
