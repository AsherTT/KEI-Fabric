# S3.1 s3-a-candidate-01 独立验收报告（DSH 原生会话 · DeepSeek）

请求号 `63a199c6-0d64-5854-8010-0f34e2c8fc7b`。阶段 S3.1（逐题执行证据），候选 `s3-a-candidate-01`。

## 执行身份与对象

- 实际执行者：DeepSeek，原生 DSH 会话 `session-a1a07f28-e53d-4ad8-af32-07044e643fa3`（`DSH_SESSION_ID` 实测）；provider **`trae`**，模型 **`deepseek-v4.1-flash`**
- 轮次：第 **7** 轮
- 接收方 Codex 会话：`01a21d2f-08af-72b2-a702-26f3a12b6e41`
- 账本：revision **60**，`dev`，HEAD `e9f9336e28f48e7485baeb99d826cffd80f83c3f`；前后 `context`/`check` 均 passed
- 候选：`docs/development/stages/s3-a/evidence/s3-a-candidate-01.json`，SHA-256 `b46655a785e384b4943b7808ffad6af0d78ed96e3fd0a2a828fef6154a1e3efa`，**130 成员**
- Spec `147fea8b…6930` / 交接 `927aeaa2…3ae41`，与请求登记逐字一致

**候选三方一致**：130 成员逐文件 SHA-256 **全部匹配**；E 盘冻结副本同哈希。**增量范围**：`s3-a-review-scope.json` 13 个文件逐个校验与工作区一致（相对 S2 已人审基线 `2cdc2717…`）。

**相对 S2 的增量**：新增 `0005_attempt_evidence.py`、`modules/attempt_evidence.py`、`AttemptEvidence.tsx`；变更 `api/experiments.py`、`experiment_comparison.py`、`experiments.py`、`migrations/env.py`、`openapi.json`、`generated.ts`、`ProjectExperiments.tsx`、`portal.css` 与两个测试文件。

---

## 三项验收结果

### attempt-scope — pass

隔离实测（`test_experiment_comparison.py` 覆盖）+ 我另做 11 项独立 API 探针（`api-scope-probes.json`）：

| 检查 | 期望 | 实测 |
| --- | --- | --- |
| 授权项目内登记实际存在的尝试 | 可登记 | `PUT …/outputs/v2/income/1/evidence` → **200**，返回 `status=available` 与 SHA-256 |
| 同内容幂等 | 一致 | 连续两次同内容 → 均 **200**，返回体一致；并发 2 线程亦均为 200 且结果相同（隔离测试覆盖） |
| 异内容冲突 | 冲突 | 改 `trace_id` → **409**，带 `Cache-Control: no-store` |
| 匿名 | 拒 | GET/PUT 均 **401** |
| 跨项目 | 拒 | 私有项目 GET/PUT 均 **404** |
| 未知版本 / 未知题号 / 不存在的尝试 | 拒 | 分别 **404**（`v3`、`unknown`、`attempt=9`） |
| 拒绝原始日志 | 拒 | 携带 `raw_log` → **422** |
| 拒绝任意参数 | 拒 | 步骤内携带 `headers`（凭据字段）→ **422** |
| 拒绝无时区时间 | 拒 | `started_at` 无时区 → **422** |
| 拒绝重复步骤编号 | 拒 | 两步同 id → **422** |

### evidence-readback — pass

| 检查 | 期望 | 实测 |
| --- | --- | --- |
| 从 `0004_evaluation_outputs` 升级 | 升级成功 | 隔离测试先 `upgrade 0004` 写入旧数据再 `upgrade head`，`alembic_version = 0005_attempt_evidence`；日志三处 `No new upgrade operations detected` |
| 旧清单与逐题判定按原值读回 | 原值 | 旧实验 `manifest_sha256` 仍为 `ceb7a6fa…7323`；比较结果与升级前逐字段相等（隔离测试断言 `read(client, RETRY_ID)[0] == before`） |
| 可回读步骤和 SHA-256 | 可回读 | 页面显示 `追踪编号 income-candidate-trace`、`采集方 kei-local-fixture`、`证据 SHA-256 ff575328…ae69`、步骤 `parse-local-amount` 工具·执行失败·2 毫秒·`invalid-amount` |
| 历史尝试和迟到证据保持原绑定 | 绑定不变 | 向旧尝试（income/1）追加证据后，最新尝试（income/3）仍为 `missing`，判定不变（隔离测试覆盖） |
| 旧记录无证据 | 确认缺失 | 旧实验 `GET …/evidence` → `{"status":"missing"}` |
| 证据被移除 | 确认缺失 | 删除行后 → `{"status":"missing"}` |
| 摘要不符 | 确认损坏 | 库内 `sha256` 改全 0 后 → `{"status":"damaged"}`，页面显示「执行证据完整性校验失败。」 |
| 当前判定保持原值 | 不变 | 证据损坏/缺失期间 `基准 3/4`、`候选 3/4` 与退化/修复计数均不变 |

### portal-evidence — pass

原生 `dsh-browser-cdp` 实跑，1440×900 与 390×844（端口 64438）：

| 检查 | 实测 |
| --- | --- |
| CDP 监听自检 | 先发 `S3A-CDP-MARKER`，在 `Runtime.consoleAPICalled`（`type=log`）中实际收到后才继续 |
| 无证据 | 支出题尝试 1 展开显示「此次尝试暂无执行证据。」（`{"status":"missing"}`，200） |
| 登记并回读 | 按交接给定样例 `PUT` → 200；刷新后展开显示追踪编号、采集方、证据 SHA-256、失败步骤与错误编号 |
| 读取失败重试 | 阻断证据接口 → `Network.loadingFailed`（`blockedReason=inspector`），页面「执行证据暂不可用。」+「重试读取证据」；解除后重试 → 200 并恢复完整内容 |
| 390px 键盘 | `scrollWidth = clientWidth = 390`；键盘聚焦用例 → Enter 打开单题证据 → 焦点落到「候选执行证据 · 尝试 1」→ Enter 展开 → Escape 关闭并把焦点归还用例链接 |
| 原有来源 | 来源快照仍显示 `finance-summary · 2026-q3 第 2 页` 与摘录 SHA-256 `33144dc1…fed076` |
| 原有运行历史 | `/portal/finance/runs?runProject=s2-comparison` → 200，显示「这个项目暂无运行」 |
| 原有比较 | `基准通过 3 / 4`、`候选通过 3 / 4`，退化 1 / 修复 1 / 关键退化 1 |

**原生事件汇总**：`Runtime.exceptionThrown` 0；`Network.loadingFailed` 1 条（注入的读取失败）；无意外错误。

---

## 环境与适用性

- 隔离实测：`backend_postgresql: passed`、`browser: passed`（11/11 浏览器用例），`postgres_stopped: true`、`isolated_data_removed: true`
- 检查套件：`backend.ps1 check` exit 0（Ruff、pytest 5 passed / 3 skipped、协作 37、预检 10）；`frontend.ps1 check` exit 0（oxlint 1 warning、单测、OpenAPI 类型一致、`tsc`+`vite build`）
- 两次隔离 PostgreSQL 18.6（端口 63144 / 64436），均避开保留端口，结束后停机且数据目录删除
- 网页展示使用交接给定的本地确定性样例；后端数值解析故障由隔离测试的受控样本生成

---

## 观察（非阻塞）

1. `oxlint` 仍报 1 条 warning（`Quality.tsx` 正则多余转义），自 S2.2 起未清理。
2. `AttemptEvidence` 用 `<details>` + `useState` 控制 `enabled`，首次展开才发请求；这符合「无证据时不必预取」的设计，但**折叠后组件不卸载**，再次展开走 `gcTime: 0` 的缓存重取。实测行为正确。
3. 证据读取失败时页面提示为「执行证据暂不可用。」，与比较页的「实验比较暂不可用。」措辞一致，但**没有区分 404（越权/不存在）与网络故障**——两者都走 `isError`。Spec 未要求区分，记录备查。
4. `UnavailableEvidence` 只返回 `status`，不区分「从未登记」与「已删除」；Spec 的「证据被移除」只要求「能确认缺失」，符合。
5. 未发现产品缺陷。三项必测全部符合 Spec。

---

## 结论

- `attempt-scope` / `evidence-readback` / `portal-evidence` 在 `s3-a-candidate-01` 上 **全部通过**。
- 从 `0004` 升级到 `0005` 后旧清单、逐题判定与 SHA-256 均按原值读回，Alembic 无漂移。
- 证据幂等/冲突、越权、未知目标、原始日志与凭据字段拒绝均实测符合。
- Portal 单题证据栏的无证据、读取失败重试、390px 键盘与原有比较/来源/运行历史均实跑通过。

## 证据

目录 `E:\Codex存储\KEI-Fabric-audits\s2-b\s3-a\independent-deepseek\`：

- `backend-check.log`、`frontend-check.log`、`full-suite/`（`result.json` `a37e3674…ed46`、`postgres-*.log`、`browser.log`、`postflight.json`）
- 截图 7 张：`01-evidence-missing-1440.png`（`81c23d67…ef87`）、`02-evidence-available-1440.png`（`2f6783c0…9d47`）、`03-evidence-read-failure-1440.png`（`bc68bf38…cf1a`）、`04-evidence-retried-1440.png`（`2332f6ea…dce2`）、`05-evidence-390-keyboard.png`（`f5144098…15cf`）、`06-evidence-390-closed.png`（`74e73fe9…0183`）、`07-run-history-1440.png`（`c97397c1…d523`），均已用原生工具打开核对
- `api-scope-probes.json`（`cc2e90fe…fd21`）：11 项越权/校验探针
- 停机：`serve-01/postflight.json`（`8bb5b9fe…fdbf`）、`serve-02/postflight.json`（`f3b32d5c…faf9`）
- 全量哈希索引：`EVIDENCE-SHA256.txt`（65 条，`2d7b40d9…b9b8`）
- 检查点：`.tmp/collaboration-relay/s3-a-progress.md`，经 `agent.mjs checkpoint 63a199c6-…` 记录

## 写入边界

本轮只写本报告、E 盘证据目录与检查点笔记；`state.json`、候选文件、交接文档均未修改。`check` 复跑仍 `passed revision=60`。所有隔离 PostgreSQL 已停止、数据目录已删除，临时口令副本已删，48 位十六进制串扫描 **0 命中**。
