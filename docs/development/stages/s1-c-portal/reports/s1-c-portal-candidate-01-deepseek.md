# S1.4 s1-c-portal-candidate-01 独立验收报告（DSH 原生会话 · DeepSeek）

请求号 `75349974-1e1d-58e1-84b2-561b33129f97`。阶段 S1.4（S1-C Portal 草稿与本地运行），候选 `s1-c-portal-candidate-01`。

## 执行身份与轮次

- 实际执行者：DeepSeek，DSH 原生会话 `session-0f697364-9a7c-4d5a-8ef5-bd79d927ae3f`（本会话，`DSH_SESSION_ID` 原生读取）
- 实际 provider / 模型：**`trae` / `deepseek-v4.1-flash`**（与 `dsh-admitted.json`、`native-retry-01-admitted.json` 的 `selection` 一致）
- **轮次说明**：原生第 16 轮在本轮开始前因模型服务 502 结束，`dsh-execution-failure-turn-16.json` 记录 `error_status: 502`、`error: "all available Trae pool accounts excluded as unavailable"`、`native_retry_count: 5`、**`ended_before_any_test: true`**。因此第 16 轮**没有产生任何测试结果**，本轮为 `native-retry-01` 恢复后的首次实测，所有结论均来自本轮。
- 账本：revision 36，`dev`，HEAD `7508bae79caf0d2aa9365c60c3cc1a52a6889f0c`
- 候选：`docs/development/stages/s1-c-portal/evidence/s1-c-portal-candidate-01.json`，SHA-256 `b1ec5a66ff7d9e41704fccc118be1bd55bfeaa3cf937a6950ea6def59ac34169`，**119 成员**
- Spec / 交接：`spec.md`（`9b03ce0a…aad9`）、`handoff.md`（`c189eca4…0707`），与请求登记一致
- 状态：`context` revision=36 通过；`check` `passed revision=36`

**候选三方一致（执行前后各核一次）**

| 核对项 | 执行前 | 执行后 |
| --- | --- | --- |
| 清单 SHA-256 | `b1ec5a66…4169` | `b1ec5a66…4169` |
| 工作区 119 成员 | 无缺失、无哈希不符 | 同 |
| E 盘冻结副本 manifest | 同哈希 | 同哈希 |
| E 盘冻结副本 source | 119 成员逐文件一致 | 同 |

---

## 四项验收结果

### workflow — pass

| 场景 | 期望 | 实测 |
| --- | --- | --- |
| 本地执行能力由服务器公开判断 | 页面据此显示入口 | v1 显示「接入状态：可本地试跑」+「建立本地试跑草稿」；v2（`local:registered-only`）**不显示**该按钮 |
| 为对应项目版本保存草稿 | 草稿入列 | 保存后跳 `/portal/finance/drafts`，列表出现「本地运行回归 / v1 · queue-check」 |
| 提交失败保留输入 | 输入不丢 | 对话框保持打开，「任务输入：集中台本地样本」**仍在** |
| 提交失败保留原提交键 | 键不变 | 首次 `submission_key = 356895e1-e5e1-4bbb-94f0-f2b3efa2992c`；重试时**同一键** |
| 重试确认同一运行 | 同 ID | 重试返回 **202**，`id = b0987981-326e-4987-9298-7435004bc4b0`，与失败前服务端已创建的一致 |

失败注入方式：用 CDP `Fetch` 在 **Response 阶段**先取到真实响应体（拿到已提交的运行 ID 与提交键），再把响应中断，模拟「服务端已受理但客户端未收到」。这比单纯拦截请求更严格 —— 它同时验证了幂等键真的让重试命中同一条运行，而不是新建一条。

### status — pass

| 场景 | 期望 | 实测 |
| --- | --- | --- |
| 提交后展示持久化运行 | 有状态 | 跳 `?runProject=queue-check&run=b0987981…`，`role=status` = 「已排队」 |
| 刷新可重新读取 | 状态保持 | reload 后 URL 不变，「已排队」仍显示，运行编号一致 |
| 排队/执行中定期更新 | 轮询 | 4.5 秒内 4 次 `GET …/runs/b0987981…`；服务端日志全程 196 次 GET |
| 终态停止轮询 | 停止 | worker 执行后状态转「已完成」，此后 10 秒内轮询 **0 次** |
| 结果来自实际隔离队列 | 真实数据 | 真实 `run_worker` 子进程领取并执行，输出运行 ID；页面显示「输入字符数 7」「输入摘要 `26d061fa…f150`」 |
| 可取消 | 支持 | 提交后「已排队」→ 点「取消运行」→「已取消」；刷新后仍「已取消」 |
| 终态后不可取消 | 按钮消失 | 已完成状态下「取消运行」按钮**不存在** |

轮询停止由 `LocalRuns.tsx:58` 的 `refetchInterval: active(run) ? 1000 : false` 控制，实测行为与该实现一致。

### access — pass

- 项目成员权限沿用既有接口：未认证时先出现「验证身份」，登录后 `queue-check` 可见。
- 普通登记版本保留原有行为：`本地测试执行器 · v2`（`local:registered-only`）**没有**「建立本地试跑草稿」按钮，与 Spec「普通登记版本保留原有目录与示例草稿行为」一致。
- 公开响应边界：页面 innerText 中 `credential_ref`、`entry_ref`、`DEVELOPMENT_SECRET_REF` **0 命中**。

### browser — pass

真实 DSH 浏览器（`dsh-browser-cdp` 1.9.51，Chrome 158.0.8127.38，CDP 1.3），**全程 390×844 视口**，隔离 PostgreSQL 18.6 + 独立 uvicorn，入口 `127.0.0.1:59476`。

| 场景 | 实测 |
| --- | --- |
| 首次访问 | 「请先验证本地操作者身份。＋验证身份」，无挂起 |
| 登录 | 真实 Basic 质询 → 凭据应答 → `queue-check` 可读 |
| 版本选择 | v1「可本地试跑」+ 草稿按钮；v2 无按钮 |
| 草稿 | 表单默认 `Agent 版本 = v1`，保存后入任务草稿列表 |
| 失败恢复 | 对话框保持、错误文案、输入保留、按钮变「重试提交」 |
| 提交与刷新 | 已排队 → 刷新仍已排队 → 已完成 |
| 取消 | 已排队 → 已取消 → 刷新仍已取消 |
| 390px | `scrollWidth == innerWidth == 390`，长哈希正常折行 |
| 键盘 | Tab 顺序含「建立本地试跑草稿」（第 10 个焦点），可达可激活 |

**已亲自查看的截图（6 张）**：`first-visit-390.png`、`version-selected-390.png`、`submit-failed-390.png`、`run-queued-390.png`、`run-done-390.png`、`run-cancelled-390.png`。

**前后端检查与既有回归**：`backend.ps1 check` exit 0；`frontend.ps1 check` exit 0（含 OpenAPI 类型一致与构建）；`frontend.ps1 browser` **8 passed / 2 skipped** —— 两个 skip 是 `registry.spec.ts` 与 `local-runs.spec.ts`，都需要隔离库，本轮已分别在 `verify-portal-local.py` 与我的 DSH 实测中单独覆盖。

---

## 观察（非阻塞）

1. **`--serve` 模式结束时脚本报 uvicorn 非零退出**（`exit status 4294967295`）。原因是我主动结束了 uvicorn 进程，`verify-portal-local.py:113` 的 `check=True` 因此抛 `CalledProcessError`。数据库已正常停止、`data/` 目录已清理，属预期收尾噪音，不影响测试结论。若希望 serve 模式优雅退出，可捕获该异常或在文档中说明「Ctrl+C 结束会报非零」。

2. **轮询频率为 1 秒**（`LocalRuns.tsx:58`）。196 次 GET 全部 200，服务端无异常；单用户场景没问题，但多草稿并发时请求量会线性增长。Spec 只要求「定期更新、终态停止」，实现满足，记录供后续容量评估。

3. **`page.route` 在 ego 运行时不可用**，我改用 CDP `Fetch` 在 Response 阶段注入失败。这是工具差异，不是产品问题，但意味着后续若要复现「提交失败」场景，需要走 CDP 而非 Playwright 的 route API。

4. **第 16 轮的 502 是上游模型服务问题**，与本候选无关。`dsh-execution-failure-turn-16.json` 明确记录 `ended_before_any_test: true`，本轮报告不引用任何第 16 轮的测试结论。

---

## 结论

- S1-C Portal 四项（workflow / status / access / browser）在 `s1-c-portal-candidate-01` 上 **全部通过**。
- Spec 的四条关键语义均已独立实测：**服务器判断本地执行能力**、**失败保留输入与原提交键且重试命中同一运行**、**持久化运行 + 刷新可读 + 终态停轮询 + 可取消**、**成员权限与内部引用边界**。
- 候选 119 成员执行前后各核一次无漂移；`check` 恒为 `passed revision=36`。

## 证据

归档目录 `E:\Codex存储\KEI-Fabric-audits\s1-c-portal\independent-candidate-01\`：

- `proof/`：官方脚本非 serve 模式产物（`browser.log`、`result.json`、`migration.log`、`postgres-*.log`）
- `serve/`：serve 模式产物（`uvicorn.log` 含 244 行真实请求记录、`postgres.log`）
- `logs/`：`verify-portal-local.log`、`frontend-build.log`、`api.log`、`web.log`、`browser-regression.log`、`worker.log`
- `screens/`：6 张截图（已亲看）
- `EVIDENCE-SHA256.txt`：31 份产物哈希

检查点：`.tmp/review-checkpoints/cp-s14-01.md`、`cp-s14-02.md`（经 `dsh-context-handoff/scripts/agent.mjs` 记录，均返回 `DSH_CHECKPOINT`）。

## 写入边界

本轮只写本报告与上述 E 盘证据目录；`state.json`、候选文件、交接文档均未修改。`check` 复跑仍 `passed revision=36`，工作区仍 22 条，S1.4 任务保持 `awaiting_glm`。测试用的 PostgreSQL 与 uvicorn 均已停止，`data/` 目录已删除。隔离测试口令仅用于本次进程，写在 `fixture-password.txt` 供复现，未用于任何真实环境。
