# S2.2 s2-b-candidate-01 独立验收报告（DSH 原生会话 · DeepSeek）

请求号 `a77ad9f6-ddb2-58a7-86b2-b75a4c1a0aa2`。阶段 S2.2（双版本逐题回归），候选 `s2-b-candidate-01`。

## 执行身份与对象

- 实际执行者：DeepSeek，DSH 原生会话 `session-a1a07f28-e53d-4ad8-af32-07044e643fa3`（以宿主 `DSH_SESSION_ID` 实测确认）；provider **`trae`**，模型 **`deepseek-v4.1-flash`**，reasoning **xhigh**
- 原生轮次：第 **2** 轮接收请求并开始验收，第 **3** 轮继续完成；本轮未触发容量接续，请求号保持原值
- 接收方 Codex 会话：`01a21d2f-08af-72b2-a702-26f3a12b6e41`（请求登记值）
- 账本：revision **53**，分支 `dev`，HEAD `e9f9336e28f48e7485baeb99d826cffd80f83c3f`；验收前后 `context` 与 `check` 均 **passed revision=53**
- 候选：`docs/development/stages/s2-b/evidence/s2-b-candidate-01.json`，SHA-256 `546d4c54c4fa6dc59439eda728cd24a1b6802bdc7d414558844ce74d34db094f`，**127 成员**
- Spec `6bd2f07c…6307` / 交接 `9db09c92…00fc`，与请求登记逐字一致

**候选三方一致**：清单哈希与请求一致；127 个成员文件逐个比对 SHA-256 **全部匹配**；E 盘冻结副本 `KEI-Fabric-audits/s2-b/s2-b-candidate-01/manifest.json` 同哈希。

**相对 S2.1 的增量**：新增 `0003_evaluation_experiments.py`、`0004_evaluation_outputs.py`、`api/experiments.py`、`modules/experiments.py`、`modules/experiment_comparison.py`、`tests/test_experiments.py`、`tests/test_experiment_comparison.py`、`ProjectExperiments.tsx`、`experiment-comparison.spec.ts`；变更 `migrations/env.py`、`api/app.py`、`Quality.tsx`、`shared.tsx`、`portal.css`、`openapi.json`、`generated.ts`。

---

## 五项验收结果

### pair-score — pass

隔离入口实跑（两轮，端口 61244/53988）：

| 检查 | 期望 | 实测 |
| --- | --- | --- |
| 基准与候选同题配对 | 各 3/4 | `基准通过 3 / 4`、`候选通过 3 / 4`（原生浏览器 `aria-label` 与 API `baseline_counts/candidate_counts` 双向一致） |
| 两版均 3/4 仍列出退化与修复 | 各 1 条 | `regressions=1`、`critical_regressions=1`、`fixes=1` |
| 金额按元/万元/亿元换算 | 换算后比较 | `1,200,000 元` vs `210 万元` → 退化；`3 万元` vs `0.003 亿元` → 修复；`0.012 亿元` 与冻结 `120 万元` 判定通过 |
| 页码按冻结来源验证 | 结构比对 | `citation` 用例 4 种错误（页码 3、版本 `other`、来源 `other`、无 citation）逐个判为未通过；正确 `2026-q3/第 2 页` 通过 |
| 拒答按冻结预期核对 | 文字比对 | `资料不足` 通过；`利润为 120 万元` 判未通过；全角空格包裹的 `　资料不足　` 归一化后通过 |
| 多值金额不得混写 | 判未通过 | `0.003 亿元或 3 万元` 判未通过 |

### missing-retry — pass

| 检查 | 期望 | 实测 |
| --- | --- | --- |
| 区分五类输出缺失 | 全区分 | 超时 `timeout`、运行失败 `run_failed`、评测失败 `evaluation_failed`、未运行 `not_run` 四类在候选版逐题呈现；第五类 `no_rule`（无可执行规则）在 S2.1 旧实验上呈现 |
| 按冻结题数统计 | 计划/已判/通过/未通过/未判 | 超时实验 `planned=4, judged=0, passed=0, failed=0, unjudged=4`；UI 显示 `候选通过 0 / 4`、`已判 0 · 未通过 0 · 未判 4` |
| 每题每版取序号最大的尝试 | 生效最大序号 | 提交 `outputs/v2/income/3` 后生效尝试为 3，候选 0/4 → **1/4**，`已判 1 · 未通过 0 · 未判 3` |
| 迟到的早期尝试不改变分母 | 保留历史不改判定 | 后补第 1 次（`999 元`）与第 2 次（`timeout`）后仍以第 3 次生效；库内 `attempt` 为 `[1,2,3]` |
| 重复提交同号同内容 | 幂等 | 2 线程并发 PUT 同号同内容 → 均 **200**，单条记录 |
| 同号不同内容 | 冲突 | **409**，且带 `Cache-Control: no-store` |

### evidence-access — pass

| 检查 | 期望 | 实测 |
| --- | --- | --- |
| 同题配对绑定项目/实验/版本/题号 | 可绑定 | 路径 `/projects/{p}/experiments/{e}/outputs/{v}/{case}/{attempt}`，未知题号与未知版本均 **404** |
| 冻结清单与来源摘要可读 | 可读 | 页面回读 `冻结清单 SHA-256 0a4520f8…7940`；来源快照显示摘录 `33144dc1…fed076`（64 位十六进制） |
| 越权访问被拒 | 拒 | 私有项目 `s2-comparison-private` 列表与比较均 **404**；删除成员资格后同凭据亦 **404** |
| 未知题号/版本被拒 | 拒 | 均 **404**；尝试序号 0 → **422**；`missing/no_rule` 作为客户端输出 → **422** |
| S2.1 留存清单保持原摘要 | 原摘要 | 旧实验 `manifest_sha256` 恒为 `ceb7a6fa…7323`，与冻结常量逐字相等，同号重放一致 |
| 旧规则未指定判定方式 | 以未判呈现 | 旧规则用例 `baseline.reason = no_rule`，UI 呈现「无可执行规则」；候选侧无答复时为 `not_run` |
| 摘要被篡改 | 服务错误 | 库内 `manifest_sha256` 改为全 0 后，读比较与写输出均 **503** |
| 匿名访问 | 拒 | 列表/比较 **401**（页面导航）与 **403**（后台 fetch），UI 显示「请先验证本地操作者身份」与「验证身份」入口 |

### portal-regression — pass

原生 DSH 浏览器（`dsh-browser-cdp`）连隔离服务实查，端口 52456 / 56357 / 55968 / 58233，均以 1440×900 与 390×844 两种视口核对：

| 检查 | 实测 |
| --- | --- |
| 从项目目录进入回归实验 | 资产目录 → `s2-comparison` → 「回归实验」→ 实验列表 → 单实验，点击链路全程可用 |
| 实跑两版 3/4 | 页面 `03/04` × 2，判分条与统计文案一致 |
| 关键退化筛选 | 选「关键退化」后仅剩 `本期收入是多少？` 1 行，且筛掉已修复的支出题 |
| 单题证据 | 右侧 `aside[aria-label=单题证据]` 呈现冻结预期、两版回答、尝试序号、来源摘录与判定理由 |
| 样本字段 | 「样本字段」页签给出 7 个字段定义与示例值（含 `source` 结构化引用） |
| 来源血缘 | 「数据血缘」呈现 2 上游 / 2 下游，节点详情可回到样本字段 |
| 一次超时恢复 | 超时实验先显示候选 0/4；向 `outputs/v2/income/3` 提交 `{"kind":"answer","text":"0.012 亿元"}` 后刷新为 1/4，候选已判 1、未判 3，收入行显示「尝试 3」 |
| 读失败重试 | 阻断比较接口后显示「实验比较暂不可用。」+「重试读取」，恢复后回到 3/4 |
| 匿名 | 三个页面均显示「请先验证本地操作者身份」+「验证身份」，不泄露实验标题 |
| 390px | 文档 `scrollWidth = 390 = clientWidth`，无页面级横向溢出；键盘聚焦用例 → Enter 打开单题证据 → Escape 关闭并归还焦点 |
| network / console | 503、403、404 各出现一次且均被 UI 消费；`pageErrors` 为空；console 错误仅限这三类资源状态 |

### upgrade-contract — pass

| 检查 | 实测 |
| --- | --- |
| 从 `0003_evaluation_experiments` 升级 | 测试先 `upgrade 0003` 建旧实验，再 `upgrade head`，`alembic_version = 0004_evaluation_outputs` |
| 读回旧实验 | 升级后 `GET` 返回原 `manifest` 与 `manifest_sha256`，逐字节一致 |
| Alembic 校验 | 隔离测试内 `migrate("check")` 通过；日志三处均为 `No new upgrade operations detected` |
| 前后端检查 | `scripts/backend.ps1 check` **exit 0**（Ruff + pytest + 协作 37 项 + 预检 10 项）；`scripts/frontend.ps1 check` **exit 0**（oxlint 1 warning、单测、OpenAPI 类型一致、`tsc --noEmit` + `vite build`） |
| 生成的 OpenAPI 类型 | `openapi.json` 与 `src/api/generated.ts` 哈希一致（frontend check 内校验通过） |

---

## 环境与适用性

- **隔离实测两轮**：`independent-deepseek-run-01`（17:05–17:06）与 `independent-deepseek-run-02`（17:37–17:38），`result.json` 均为 `backend_postgresql: passed` / `browser: passed`；`postflight.json` 均为 `postgres_stopped: true`、`isolated_data_removed: true`。
- **浏览器用例 11/11 通过**，含 1440×900、390×844 的 S2.2 场景与首页、项目登记、本地运行、动效回归。
- **后端用例 8/8 通过**（`test_api` 2、`test_contract` 1、`test_experiment_comparison` 1、`test_experiments` 1、`test_project_api` 2、`test_run_queue` 1）。无数据库环境变量时 3 项按设计 skip，隔离环境下全部实跑。
- **Agent 调用**：按 Spec「本步通过本地已保存的答复验证实跑」，本轮未发起真实模型调用。
- **Docker/Kubernetes**：按 roadmap 属 S5，本轮未执行也未宣告。
- 本轮共起停 7 次隔离 PostgreSQL 18.6 实例，端口均避开 5432/55432/55433，结束后全部停机且数据目录删除。

---

## 观察（非阻塞）

1. **`oxlint` 有 1 条 warning**：`Quality.tsx:37` 的正则 `[+\-]` 中 `-` 转义多余。不影响行为，但 `frontend.ps1 check` 每次都会打印，建议顺手清理。
2. **`verify-comparison.py` 要求证据目录必须不存在**（`exist_ok=False`）。首次调用若目录已建会直接抛 `FileExistsError`；我按提示换用新目录后正常。交接文档可补一句「每次用全新子目录」。
3. **403 与 401 的分流是刻意设计**：`sec-fetch-dest: empty` 的后台 fetch 返回 403，页面导航返回 401 并带 `WWW-Authenticate`，让浏览器复用原生登录框。实查符合预期。
4. **单题证据在 1440px 是 `aside`、在 390px 是原生 `<dialog>`**，两者都通过可访问名「单题证据」暴露。我用 `[role=dialog]` 属性选择器探测时在窄屏取不到，是探针写法问题而非缺陷——`<dialog>` 的 `role` 来自隐式语义。
5. **拒答判定对全角空白做归一化**：`　资料不足　` 判通过。与 Spec「与冻结文字比较」不冲突，但属于实现选择，记录备查。
6. **未发现产品缺陷**。五项必测全部符合 Spec。

---

## 结论

- S2.2 五项（`pair-score` / `missing-retry` / `evidence-access` / `portal-regression` / `upgrade-contract`）在 `s2-b-candidate-01` 上 **全部通过**。
- 隔离入口两轮独立实跑通过；原生 DSH 浏览器另做一轮人工核对，覆盖双版本 3/4、关键退化、单题证据、样本字段、来源血缘、读取失败重试、超时 0/4 → 1/4、390px 键盘与匿名态。
- 升级路径验证通过：从 `0003` 升级后旧实验清单原摘要不变，Alembic 无漂移，前后端与 OpenAPI 类型一致。
- 候选 127 成员执行前后各核一次，无缺失无漂移。

## 证据

- 隔离实测：`E:\Codex存储\KEI-Fabric-audits\s2-b\independent-deepseek-run-01|02\`（`result.json`、`postgres-*.log`、`backend-postgresql.log`、`browser.log`、`browser/\`、`postflight.json`）
- 原生浏览器：`independent-deepseek-serve-03|04|05|07\`（截图 `shot-pair-quality-1440.png`、`shot-critical-filter.png`、`shot-retry-after-1440.png`、`shot-read-failure.png`、`shot-narrow-390.png`、`shot-source-dialog.png`、`shot-anonymous-comparison.png` 等）
- 检查与探针：`independent-deepseek-checks\`（`backend-check.log`、`frontend-check.log`、`api-access-checks.json`、`api-anonymous-ui-checks.json`、`pytest-local-verbose.log`）
- 全量哈希索引：`E:\Codex存储\KEI-Fabric-audits\s2-b\independent-deepseek-EVIDENCE-SHA256.txt`（141 条，自身 SHA-256 `664352444f3ef76c288f4be558953638accc278b7e7e3227f2ff939ce88314a0`）
- 检查点：`.tmp/collaboration-relay/s2-b-progress.md`，经 `agent.mjs checkpoint a77ad9f6-…` 记录（返回 `DSH_CHECKPOINT`）

## 写入边界

本轮只写本报告、上述 E 盘证据目录与检查点笔记；`state.json`、候选文件、交接文档均未修改。`check` 复跑仍 `passed revision=53`。所有隔离 PostgreSQL 已停止，数据目录已删除，48 位随机口令扫描**无命中**。
