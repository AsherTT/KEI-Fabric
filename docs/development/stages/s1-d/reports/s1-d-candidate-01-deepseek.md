# S1.5 s1-d-candidate-01 独立验收报告（DSH 原生会话 · DeepSeek）

请求号 `a719a9ed-a769-513b-8642-975fdfea57ff`。阶段 S1.5（S1-D 本地运行记录与回执），候选 `s1-d-candidate-01`。

## 执行身份与对象

- 实际执行者：DeepSeek，DSH 原生会话 `session-0f697364-9a7c-4d5a-8ef5-bd79d927ae3f`；provider **`trae`**，模型 **`deepseek-v4.1-flash`**
- 原生执行轮次：**第 20–21 轮**（本会话）
- 账本：revision 40，`dev`，HEAD `7508bae79caf0d2aa9365c60c3cc1a52a6889f0c`；`context` 与 `check` 均通过（`passed revision=40`）
- 候选：`docs/development/stages/s1-d/evidence/s1-d-candidate-01.json`，SHA-256 `3623d05ea702166308385d72efd16b15911698cd9c3fbab4c59357a6642a379f`，**120 成员**
- Spec / 交接：`ff096892…e339` / `f9e09a15…b8ea5`，与请求登记一致

**候选三方一致（执行前后各核一次）**：清单哈希一致；工作区 120 成员无缺失无漂移；E 盘冻结副本 manifest 同哈希、source 逐文件一致。

**相对 S1.4 的增量**：新增 `RunHistory.tsx` 与 S1-D 的 spec/handoff/assignment；变更 `runs.py`、`run_queue.py`、`test_run_queue.py`、`openapi.json`、`client.ts`、`generated.ts`、`LocalRuns.tsx`、`Portal.tsx`、`ProjectRegistry.tsx`、`portal.css`、`shared.tsx`、`local-runs.spec.ts`。

---

## 四项验收结果

### history — pass

| 检查 | 期望 | 实测 |
| --- | --- | --- |
| 最近 50 条上限 | ≤50 | 造 55 条运行，列表返回 **50 条** |
| 排序 | 新→旧 | 时间严格倒序 |
| 刷新可重读 | 保持 | 深链接 reload 后列表与详情均保持 |
| 空项目 | 明确空态 | API **200 + `[]`**；页面「这个项目暂无运行」 |
| 读取失败与重试 | 可恢复 | 注入 503 →「运行服务暂不可用，请重试。」+「重试读取历史」→ 重试后恢复完整列表 |
| 样例原入口 | 不变 | 四个资产视图回归 8 项通过（见下） |

### record — pass

按运行编号 `ae9f6121-f053-4845-9904-b1a95e890834` 打开详情，实测显示：

| 字段 | 实测值 |
| --- | --- |
| 任务输入 | 「集中台历史样本」（真实提交内容） |
| 登记版本 | `runner · v1`（可点击回目录） |
| 源码版本 / 版本摘要 | `aaaa…` / `bbbb…`（来自登记版本，非运行副本） |
| 提交时间 | 2026/11/27 19:02:36 |
| 执行尝试 | 尝试 1 · 已完成，开始 19:02:49、结束 19:02:49、**耗时 6 毫秒** |
| 本地执行回执 | 输入字符数 **7**、输入摘要 `11371dfb…f73d` |
| 缺失项说明 | 「本地执行器未采集详细日志、模型用量和调用费用。」 |

重试尝试按编号保留也已在隔离队列用例中验证（`attempts` 为 `(1, expired), (2, succeeded)`，见 `test_run_queue.py:178-181` 与我的独立探针）。

### access — pass

| 场景 | 期望 | 实测 |
| --- | --- | --- |
| 跨项目列表 | 拒绝 | **404** |
| 跨项目详情 | 拒绝 | **404** |
| 跨项目 record | 拒绝 | **404** |
| 已知运行 ID + 错配项目 | 拒绝 | 详情 **404**、record **404** |
| 匿名访问历史 | 拒绝 | **401** |
| 列表仅摘要 | 5 字段 | `agent_id, created_at, id, status, version_id`；**无** `input_text`/`result`/`receipt` |
| 详情公开字段 | 可核对 | 含 `input_text`、`version_id`、`source_commit`、`build_sha256`、`attempts`、`created_at`/`updated_at` |

### browser — pass

真实 DSH 浏览器（`dsh-browser-cdp` 1.9.51，Chrome 158.0.8127.38），隔离 PostgreSQL 18.6 + 独立 uvicorn，入口 `127.0.0.1:59521`。

**Console 订阅**（按交接要求）：先 `about:blank` 清空、**先订阅** `Runtime`/`Log`/`Network` 再导航。注入自测标记 `S1D-CONSOLE-LISTENER-MARKER`，被 `Runtime.consoleAPICalled` 捕获（`markerSeen: true`）。

**全程浏览器 Console 事件 2 条**：

| 阶段 | 事件 | 是否预期 |
| --- | --- | --- |
| 首次访问 | `403 Forbidden` @ `/api/v1/projects` | 预期（S1.2 起的分流设计） |
| 自测 | `console.info` 标记 | 评审者注入 |
| 空态 / 有运行 / 注入 503 / 恢复 | **0 条** | 预期 |

**意外错误 0 条。**

| 场景 | 实测 |
| --- | --- |
| 390px | 每次关键动作前同一次调用内设置并断言 `innerWidth == 390`，多次断言全部通过，`scrollWidth == 390` |
| 空态 | 「这个项目暂无运行」 |
| 提交后历史 | 草稿提交 → 真实 worker 执行 → 历史显示 `ae9f6121 / runner·v1 / 19:02:36 / 已完成` |
| 详情抽屉 | 390px 下为全屏抽屉，内容完整 |
| 键盘关闭 | **Escape** 关闭抽屉并回到 `/portal/finance/runs?runProject=history-check` |
| 刷新详情 | 深链接 reload 后输入与回执均保持 |
| 桌面 1440 | 左侧列表 + 右侧记录面板并排，`scrollWidth 1425 ≤ 1440` |

**已亲自查看的截图（6 张）**：`02-empty-history-390`、`04-history-with-run-390`、`05-record-detail-390`、`07-history-failed-390`、`08-record-desktop-1440`、`08b-record-desktop-reduced`。

---

## 回归

| 检查 | 结果 |
| --- | --- |
| `scripts/backend.ps1 check` | exit 0（Ruff + pytest + 协作套件 + 预检 10/10） |
| `scripts/frontend.ps1 check` | exit 0（oxlint、单测、OpenAPI 一致、tsc + vite build） |
| 隔离队列用例 `verify-local-queue.py` | exit 0，`local_queue_test: passed` |
| 既有网页回归 `frontend.ps1 browser` | **8 passed / 2 skipped**（skip 为需隔离库的 `local-runs` 与 `registry`） |
| `registry.spec.ts` 隔离实跑 | **1 passed**，库为全新实例、Alembic head **`0002_evaluation_runs`** |

---

## 观察（非阻塞）

1. **桌面 1440 截图中记录面板偏淡，但不是缺陷**。我最初怀疑对比度问题，实测后排除：记录面板及全部祖先元素 `opacity = 1`、无 `filter`/`mix-blend-mode`、无运行中动画，文字色为正常的 `rgb(33,30,28)`。在 `prefers-reduced-motion: reduce` 下重拍（`08b-record-desktop-reduced.png`）**完全清晰**。结论：这是推页动画残留的中间帧，截图时机问题，非产品问题。建议后续截桌面详情时等推页动画结束或启用减少动效。

2. **空项目返回 200 + `[]`，不存在的项目返回 404**。`list_runs` 用 `permitted_projects(...).outerjoin(...)`，成员项目即使无运行也会命中一行 `id IS NULL` 再被过滤掉；而不可读项目 `permitted` 为空则返回 404。这个区分是正确的（空态与无权访问不混淆），记录实现方式备查。

3. **`record` 的版本字段来自 `agent_versions` 联表**，不是运行行上的副本。这意味着登记版本若被修改，历史记录会显示新值；但 S1-B 已实现版本不可变（`EnrollmentConflict`），所以实际不会漂移。记录这层依赖关系。

4. **两个 Playwright 用例需隔离库**，常规 `frontend.ps1 browser` 会跳过。本轮已按交接要求用隔离库单独跑 `registry.spec.ts`（1 passed）；`local-runs.spec.ts` 由 `verify-portal-local.py` 覆盖（第 18 轮已记录通过）。

5. **未发现产品缺陷**。四项验收全部符合 Spec。

---

## 结论

- S1-D 四项（history / record / access / browser）在 `s1-d-candidate-01` 上 **全部通过**。
- 关键语义独立实测：**50 条上限与倒序**、**空态与 404 的区分**、**注入 503 的可恢复性**、**记录含真实输入/版本/尝试/耗时/回执并明确说明缺失项**、**跨项目与错配项目三重拒绝**、**列表仅摘要而详情公开可核对字段**。
- 浏览器 Console 有实证（监听自测 + 2 条可归因事件 + 0 条意外）。
- 候选 120 成员执行前后各核一次无漂移；`check` 恒为 `passed revision=40`。

## 证据

归档目录 `E:\Codex存储\KEI-Fabric-audits\s1-d\independent-candidate-01\`：

- `logs/`：`queue.log`、`api.log`、`web.log`、`browser-regression.log`、`worker.log`、`probe.log`（独立探针 20 项断言）、`shutdown.log`、`uvicorn.log`
- `screens/`：6 张截图（已亲看）
- `events/browser-console.json`：分阶段浏览器 Console/Network 记录（含预期标注）
- `registry-run/`：`registry.spec.ts` 隔离实跑（含 `registry-spec.log`、`result.json`）
- `probe/`、`fixture/`：隔离夹具与独立探针脚本
- `probe.py`、`fixture.py`、`write_events.py`：本轮自建脚本
- `EVIDENCE-SHA256.txt`：43 份产物哈希

检查点：`.tmp/review-checkpoints/cp-s15-01.md`、`cp-s15-02.md`（经 `dsh-context-handoff/scripts/agent.mjs` 以 s1-d store 记录，均返回 `DSH_CHECKPOINT`）。

## 写入边界

本轮只写本报告与上述 E 盘证据目录；`state.json`、候选文件、交接文档均未修改。`check` 复跑仍 `passed revision=40`，工作区仍 22 条，S1.5 任务保持 `awaiting_glm`。测试用 PostgreSQL 与 uvicorn 均已停止（`postgres processes left: 0`），临时口令文件与 `data/` 目录已删除；48 位十六进制凭据扫描**无命中**。
