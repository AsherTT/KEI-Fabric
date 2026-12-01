# S3 s3-close-candidate-02 独立验收报告（界面修正 · DSH 原生会话 · DeepSeek）

请求号 `f96e730a-a9de-5c19-8c25-8caebf91d70c`。阶段 S3（人工审查后的界面修正），候选 `s3-close-candidate-02`。

## 执行身份与对象

- 实际执行者：DeepSeek，原生 DSH 会话 `session-a1a07f28-e53d-4ad8-af32-07044e643fa3`（`DSH_SESSION_ID` 实测）；provider **`trae`**，模型 **`deepseek-v4.1-flash`**
- 轮次：第 **11–12** 轮
- 双轴审查分支：`c02-standards`、`c02-spec`（同一原生会话的独立子代理，同为 `deepseek-v4.1-flash`）
- 账本：revision **91**，`dev`，HEAD `e9f9336e28f48e7485baeb99d826cffd80f83c3f`；前后 `context`/`check` 均 passed
- 候选：`docs/development/stages/s3-close/evidence/s3-close-candidate-02.json`，SHA-256 `619f01d60be56c9ff79a94596d124426d32907c60d0a0c67c7dd478ba8a4deb1`，**139 成员**
- Spec `7b08bd2a…a0fb` / readability 交接 `33d9cb54…c413`，与请求登记逐字一致

**候选与范围一致**：139 成员逐文件 SHA-256 全部匹配；`review-scope.json` 48 条改动路径逐个校验与工作区相符；全量差异 `2b904de3…b653`（463940 字节），本轮增量差异 `3f5e07b8…c561`（167567 字节，22 条前端与浏览器测试路径）。

---

## 三项验收结果

### full-suite — pass

**四项检查套件（全部 exit 0）**

| 检查 | 结果 |
| --- | --- |
| `scripts/backend.ps1 check` | Ruff `All checks passed`；pytest `5 passed, 3 skipped`；协作 `Ran 37 tests OK`；预检 `Ran 10 tests OK` |
| `scripts/frontend.ps1 check` | oxlint 1 warning / 0 error；单测通过；OpenAPI 类型一致；`tsc --noEmit` + `vite build` |
| `scripts/skills.py check` | `45 skills, 735 files verified` |
| `node --test scripts/collaboration/test_dispatch_review.mjs` | `tests 3 / pass 3 / fail 0` |

**隔离集成入口 `verify-portal.py`（PostgreSQL 18.6，端口 61363/61364）**

`result.json` `6a552fcd…a2b3`：`backend_postgresql: passed`、`browser: passed`；`postflight.json`：`postgres_stopped`、`web_stopped`、`isolated_data_removed` 均 true。

- 后端 **8/8** 通过
- 浏览器 **14/14** 通过（较上轮多 1 项：`experiment-comparison.spec.ts:166` 多条对比记录和长回答、原文不会挤坏右栏，窄屏仍能查阅）

**原生 DSH 浏览器实跑**（`dsh-browser-cdp`，1440×900 与 390×844）

先发 `S3C02-CDP-MARKER`，在 `Runtime.consoleAPICalled` 中实际收到后才开始取证。

| 核对项 | 实测 |
| --- | --- |
| 首页文案 | 标题改为「Agent 评测集 ✳ 改动对比」；导航「逐题对比 / 原文依据 / 请求记录 / 改动记录 / 证据索引」；示例卡「收入题的两次回答」「检查运行过程」「修好后再测」 |
| 旧术语清除 | 1440 比较页残留关键词仅「退化」，且只出现在**用户可编辑的题本标题**「财报问答 · 退化问题复测」中，非界面术语；「基准版 / 增量版 / 候选回答 / 基准回答 / 关联运行 / 全量回归」**全部不再出现** |
| 新比较角色 | 统计区「改动前通过 / 改动后通过 / 答题变化 / 由对变错 / 由错变对 / 关键题由对变错」；表格列「题目 / 改动前回答 / 改动后回答 / 答题变化」 |
| 诊断页文案 | 「找原因并复测」「查找原因」「检查改动后第 1 次答题的运行记录，并按当时的规则重新评分」「开始找原因」「改动后的运行过程 · 第 1 次」 |
| 版本显示 | 登记页「本地测试执行器 · 已登记版本 · 隔离本地测试」「… · 可本地试跑 · 隔离本地测试（第 1/2/3 条）」，同名三条可区分 |
| 同名记录可区分 | 目录页两条同名「财报问答 · 长文和多道题（第 1 条）/（第 2 条）」，附评测截至时间；技术 ID 仍在 href 中服务路由 |
| 长内容 1440 | 32 题表格，`scrollWidth = clientWidth = 1425`，无横向溢出；单题详情 `aside` 内 `sw = cw = 467`；无元素内容溢出 |
| 长内容 390 | 列表与详情均 `scrollWidth = clientWidth = 390`；无空格长串自动换行，无溢出元素 |
| 390 操作区在前 | 详情抽屉顺序为「标题 → 改动前回答 → 改动后回答 → 来源摘录 → 改动后的运行过程」，操作与结论先于原始证据 |
| 键盘 | 弹窗内 Tab 序「关闭弹窗 → 找原因并复测 → 隔离财务摘要 → 改动后的运行过程 → 下一题」，焦点环 2px solid；Escape 关闭并归还焦点到原用例 |
| 匿名 | 「请先验证本地操作者身份」，比较接口 403 |
| 跨项目 | 「这条对比记录不存在或你没有访问权限。」，比较接口 404 |
| 运行历史 | 「这个项目暂无运行」空态正常 |
| 390 首页/登记 | 均 `scrollWidth = clientWidth = 390` |

### standards-review — pass（2 项硬性 + 10 项判断题）

- **硬性 1**：`Quality.tsx:82-90` `conflictMessages` 的**键**仍是旧术语（「请选择当前退化的候选尝试」「对照题须在原基准和候选的修复版本」「对照题须在原候选中判为通过」），只有值改成了新文案。**我复核属实**：键必须与后端 `experiments.py:82`、`issues.py:272,281` 的原文逐字匹配，后端改措辞就会静默回落到通用提示。这是真实的可维护性缺陷。
- **硬性 2**：`experiment_comparison.py:159` 一行 104 字符超 ruff `line-length=100`。但 ruff 未启用 E501，仓库既有 16 处同类，**不构成 CI 失败**，记录备查。
- **判断题 10 项**：`shared.tsx:117` tone 表缺「仍未通过」；`recordLabels.ts` 与 `ProjectRegistry.tsx` 两套可用状态措辞；运行名硬编码三处；`manualReference` 与数字下标共用 select value；`findCause` 命名与渲染不符；对照题选项含技术 ID；长内容两套判据；焦点策略不一致；测试与文案强耦合。

### spec-review — pass（3 项缺失 + 3 项 scope creep + 3 项实现方式问题）

**我逐条复核后的判定**：

| 发现 | 复核结论 |
| --- | --- |
| (a)1 「用例」这一同类术语未换净 | **属实**。`AssetViews.tsx:25`「4 条用例 / 暂无用例」、`:33` 字段名「用例编号」、`Home.tsx:79`「四道固定用例」、`CaseWorkflow.tsx:221`「用例不存在或无权访问。」共 5 处，我在 1440 登记页实测看到「4 条用例」直接露出。**这是本轮最实在的未完成项**——用户要求换的是"和同类术语"，不只列举的那几个词。 |
| (a)2 版本名为纯版本号时退化为空 | **属实**。`recordLabels.ts:17` 的 `versionNumber` 正则匹配 `v1`/`v2`，`versionName()` 返回 fallback。我实测比较页 `Score` 区只显示「改动前通过 / 改动后通过」而无版本身份，血缘节点也退为通用措辞。**与"版本显示用人能辨认的用途、名字和必要的时间"存在落差**。 |
| (a)3 版本列表缺时间 | **属实**。`registeredVersionLabels()` 无时间字段，实测登记页三条同名版本只靠「（第 N 条）」区分。 |
| (b)1-3 scope creep | `RunHistory` 多一次 `getProject` 查询、`CaseWorkflow` 新增 `scrollTo(0,0)`、`Quality` 在 >16 题时隐藏 tick 条。均属实，影响小。 |
| (c)1 同名靠位置编号 | **属实且有漂移风险**：`distinctRecordLabels()` 的「（第 N 条）」随列表顺序变化。但**提交键正确**——`<option value={version.id}>`，`toHaveValue('v3')` 断言通过，路由与记录绑定未使用展示名。符合"技术 ID 继续服务选择与绑定"的要求。 |
| (c)2 同一步骤三种叫法 | **属实**：「查找原因」（步骤条）/「找原因并复测」（入口）/「开始找原因」（按钮），我在 1440 诊断页实测三者同屏可见。 |
| (c)3 页面标题丢信息 | **属实**：`Portal.tsx` 把 `回归实验 · {project}` 改为固定「改动对比 | KEI Fabric」，浏览器标签不再显示项目名。 |

**已保住的部分**：旧比较与刷新、来源读回、跨项目 404 文案、409 冲突映射与重试、判断快照与最新尝试分离，均有实现与用例，未发现回退。

---

## 观察（非阻塞）

1. `oxlint` 仍报 1 条 warning（`Quality.tsx` 正则多余转义），自 S2.2 起未清理。
2. **隔离 `--serve` 有 900 秒硬上限**。本轮 `serve-02`（51058）与 `serve-03`（55345）都在我串行取证期间到期自动结束，我随后在浏览器里读到 `ERR_CONNECTION_REFUSED`。最终改用「一次起、一次取完」的批处理方式（`serve-05`，49185）完成全部剩余取证。这不是候选缺陷，但交接文档可提示取证需在 15 分钟窗口内完成。
3. `serve-01`（64016）与 `serve-04`（61669）同样在工具调用间隙结束，五次 `postflight.json` 均为三项 true，无残留进程。
4. 长内容种子脚本 `seed-long-portal.py` 工作正常：两条同名实验、32 道题、无空格长回答与长原文均按预期注入。

---

## 结论

- `full-suite`：**通过**。四项检查套件 exit 0，隔离集成 8 后端 + 14 浏览器用例全过，原生浏览器在 1440/390 双视口覆盖首页、登记、比较、诊断、长内容、匿名、跨项目与键盘。
- `standards-review`：**通过**，2 项硬性中 1 项（`conflictMessages` 键）值得修，1 项仅记录。
- `spec-review`：**通过**，9 项发现经复核全部属实，无阻塞缺陷。

**建议提交前处理（按优先级）**：
1. 把 `conflictMessages` 的键改成与后端新文案一致（或后端同步改措辞），否则错误提示会静默失效。
2. 清掉残留的「用例」术语（5 处，其中 catalog 计数与 schema 字段在正常页面直接可见）。
3. 让 `versionName()` 在纯版本号时也给出可辨识标签（如「改动后 · v2」），并给版本列表补时间。
4. 统一「查找原因」的三处叫法，恢复页面标题中的项目名。

## 证据

根目录 `E:\Codex存储\KEI-Fabric-audits\s2-b\s3-portal-api\s3-close\readability-layout\independent-deepseek\`：

- 检查套件：`backend-check.log`、`frontend-check.log`、`skills-check.log`、`dispatch-check.log`
- 隔离集成：`full-suite/`（`result.json` `6a552fcd…a2b3`、`backend-postgresql.log` 8 passed、`browser.log` 14 passed、`postflight.json`、`commands.json`）
- 原生浏览器截图 15 张：`01-home-1440.png`（`fdad718a…352f`）、`02-experiment-directory-1440.png`（`9fcf2ea7…c2be`）、`03-long-comparison-1440.png`（`7e2a1bf2…d27a`）、`04-long-detail-1440.png`（`2a9d97d8…b122`）、`05-long-comparison-390.png`（`73b657f4…4d5e`）、`06-long-detail-390.png`（`8056d3f6…0c39`）、`07-comparison-terms-1440.png`（`0e44cd96…5858`）、`08-repair-1440.png`（`37b9fe20…d0ef`）、`09-registry-versions-1440.png`（`37878cad…f1da`）、`10-run-history-1440.png`（`52f7886e…0f1a`）、`11-anonymous-1440.png`（`83581e05…0871`）、`12-cross-project-1440.png`（`920430b1…85bd`）、`13-home-390.png`（`b79b10b1…152d`）、`14-registry-390.png`（`6ea65a2e…f431`）、`15-comparison-keyboard-390.png`（`8794f553…2a10`），均已用原生 `read_image` 逐张打开核对
- 长内容种子：`seed-long-03.log`、`seed-long-02.log`
- 停机：`serve-01|02|03|04|05/postflight.json`，均三项 true
- 全量哈希索引：`EVIDENCE-SHA256.txt`（150 条，`d12dfc6a…afc6`）
- 双轴原始报告：`docs/development/stages/s3-close/reports/s3-close-candidate-02-standards.md`（`c667db9e…5f0a`）、`s3-close-candidate-02-spec.md`（`4e5d0d2d…1c39`）
- 检查点：`.tmp/collaboration-relay/s3-close-02-progress.md`，经 `agent.mjs checkpoint f96e730a-…` 记录

## 写入边界

本轮只写本报告、两份双轴原始报告、E 盘证据目录与检查点笔记；`state.json`、候选文件、交接文档均未修改。`check` 复跑仍 `passed revision=91`。所有隔离 PostgreSQL 已停止、数据目录已删除；临时口令副本已删，48 位十六进制串扫描 **0 命中**。
