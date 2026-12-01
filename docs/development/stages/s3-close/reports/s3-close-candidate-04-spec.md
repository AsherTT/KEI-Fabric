# S3 s3-close-candidate-04 Spec 轴审查报告

- 角色：DeepSeek 独立双轴代码审查（Spec 轴），只读
- 实际模型：`deepseek-v4.1-flash`；DSH 原生会话 `637933da-b3b2-4586-85c6-808bab3e9200`；Orca 终端 `term_e21aa08c-2c12-4f44-87ff-9db111b10978`；任务 `task_6c603b9c15dc`，派发 `ctx_9fc3771ace9b`
- 候选：`s3-close-candidate-04`，`dev`，HEAD `e9f9336e28f48e7485baeb99d826cffd80f83c3f`
- 清单 SHA-256：`ca28caeca61c9101e390e7ea19a764a43f3c029e3df1a34c194053135ab9e237`（140 成员）
- 只读：未修改任何产品代码、测试、脚本、spec.md、state.json；未执行 git commit/reset/checkout

## 一、执行方式与前后一致性

Mode A 单工作区只读审查，**不启子代理**。双轴拆为两次上下文互相隔离的独立趟次：本文件为 Spec 趟，只装载固定规格、交接与历史复核口径；Standards 趟另存 `s3-close-candidate-04-standards.md`，两趟不共享结论、不互相改写。与 `.agents/skills/code-review/SKILL.md` 的唯一偏离是「顺序隔离」替代「并行 sub-agent」，已在 Standards 报告记录。

`./scripts/collaboration.ps1 check` 审查前、审查后均为 `passed revision=95; 候选及投影一致；不授予 Git 权限`，清单 SHA-256 前后一致（`ca28caec…9e237`）。

## 二、Spec 来源（逐份实读并核对哈希）

| 文件 | 字节 | SHA-256 与 `review-scope.json` |
| --- | --- | --- |
| `docs/development/stages/s3-close/spec.md` | — | `7b08bd2a…a0fb` 相符 |
| `docs/development/stages/s3-a/spec.md` | — | `147fea8b…6930` 相符 |
| `docs/development/stages/s3-diagnosis/spec.md` | — | `e6e2d333…f668` 相符 |
| `docs/development/stages/s3-retest/spec.md` | — | `30de97c9…bc90` 相符 |
| `docs/development/stages/s3-portal/spec.md` | — | `0f5d939c…d9c` 相符 |
| `docs/development/stages/s3-portal-api/spec.md` | — | `0e0bf2ba…50da` 相符 |

另读 `docs/development/stages/s3-close/handoff-readability-layout-candidate-04.md`（补修范围与两步验收定义）、`docs/development/stages/s3-close/reports/s3-close-candidate-03-codex-review.md`（历史裁定口径，用于避免重复误报）、`docs/development/stages/s2-close/spec.md`（独立核实存在性）。

## 三、19 个必测 ID 逐项覆盖

S3.1–S3.5 共 3+4+4+4+4 = **19 个必测 ID**，逐个对到实现与证据：

| 小阶段 | 必测 ID | 实现位置 | 证据（本次实读核对） | 裁定 |
| --- | --- | --- | --- | --- |
| S3.1 | `attempt-scope` | `modules/attempt_evidence.py:87-103`、`api/experiments.py:185-200` | `test_experiment_comparison.py:418-454`：并发同内容双写均 200 且回读相等；异内容 409；匿名 401；未知版本/题号/不存在尝试 404；`headers`、`raw_log`、重复步骤号、无时区时间均 422；跨项目 404 见 `:519-521` | 通过 |
| S3.1 | `evidence-readback` | `attempt_evidence.py:106-118` | `:320-333`（0004 升级后清单/判定按原值）、`:456-473`（迟到证据仍绑定原尝试、`damaged`/`missing` 均保留原判 `read(...)[0] == before`）、`:421-423`（旧记录无证据为 missing） | 通过 |
| S3.1 | `portal-evidence` | `frontend/.../AttemptEvidence.tsx:20-49` | `experiment-comparison.spec.ts:70-81`（无记录、读取失败、重试恢复）；`portal.spec.ts:136`（390px 键盘） | 通过 |
| S3.2 | `diagnosis-scope` | `verifier.py:233-277`、`api/experiments.py:228-240` | `:558-587`：401、跨项目 404、不存在尝试 404、非退化题 409、预算 2 与 bool 尝试 422、并发幂等、同 ID 改内容 409 | 通过 |
| S3.2 | `evidence-grounding` | `verifier.py:145-173`、`:102-115` | `:635-672`：报告含冻结清单 SHA-256、原判分、来源位置、触发尝试与失败步骤引用；missing/damaged 均 `finding=insufficient_evidence` 且原判不变（`:674`）；追加新尝试后 `:617-619` 产生新比较、`:653` 旧提交仍返回同一快照 | 通过 |
| S3.2 | `bounded-verification` | `verifier.py:89, 176-189`、`migrations/0006` 的 `CheckConstraint` | `:648-652`（0 预算 → `budget_exhausted`/`calls_used=0`）、`:663-668`（1 预算 → `confirmed`/`calls_used=1`/`observed_status`）、`:629-633`（3 个并发 Worker 各领一次、不重复出报告） | 通过 |
| S3.2 | `upgrade-and-worker` | `migrations/0005→0006`、`run_worker.py:16-24` | **候选 04 补修**：`:246` 在 0005 阶段 `_seed_legacy_run`，`:259`（0006 后）与 `:276`（head 后）两处 `_read_run` 等值断言；`:621-628` 正常 Worker 处理新诊断；`:673` 空队列；普通运行入口由 `test_run_queue` 覆盖 | 通过（原 T5/S1 缺口已闭合） |
| S3.3 | `issue-origin` | `issues.py:179-204` | `:694-709`：401、跨项目 404、未知诊断 404、未知负责人 404、重复登记同负责人返回同一问题、改负责人 409；`:791` 未完成诊断 409 | 通过 |
| S3.3 | `retest-binding` | `issues.py:262-344` | `:717-742`：修复版本属同 Agent、原版本/原候选 409、未知版本 404、原错题作对照 409、未判通过对照 409、跨项目 404、并发双提交只建一个实验、题本相等且 baseline 等于原 candidate、原两题输出以第 1 次尝试迁入 | 通过 |
| S3.3 | `retest-decision` | `issues.py:397-427` | `:750-776`：缺测 pending、任一失败 hold、两题通过 eligible、非 eligible 采纳 409、操作者/时间/两题尝试快照落库、追加输出后 `get_retest` 仍等于 saved、重复提交幂等、改判 409 | 通过 |
| S3.3 | `upgrade-regression` | `migrations/0006→0007` | `:265-275`：`migrate("head")` 后 `alembic check` 无新操作、诊断按原值回读；旧实验/正式判分见 `:320-357` | 通过 |
| S3.4 | `prototype-origin` | `frontend/prototypes/s3-retest.html:219-245` | 原始证据栏含原题、原实验、基准/候选两版答案与未通过徽标、来源引文、已完成诊断；空态 `:348-352` 提供「载入财报样例」入口 | 通过 |
| S3.4 | `prototype-retest` | `:366-377`、`:274-285` | 同 Agent 修复版本下拉、对照题下拉（排除原错题）、冻结题本 `FIN-SET-01 · v1.0`、复测结果表含两题与修复版本 | 通过 |
| S3.4 | `prototype-decision` | `:287-300`、`:379-392` | 五场景（normal/empty/retry/missing/failed）覆盖 pending/hold/eligible；`adopt` 仅在 eligible 可选；依据必填；保存操作者、时间与两题快照；`appendAttempt` 后旧快照仍单独展示 | 通过 |
| S3.4 | `prototype-recovery` | `:266-272`、`:435-455` | `retry` 场景保留负责人并显示「本次登记失败…重试即可」；表单原生 required + 焦点转移；`@media` 1030/840/540 三档窄屏 | 通过 |
| S3.5 | `portal-issue` | `CaseWorkflow.tsx:98-121, 53-96` | `case-workflow.spec.ts:48-95`：真实退化题进入、原实验/原判/来源回读、登记失败 503 后保留负责人并重试、刷新后继续；`:211-237` 空态与匿名/跨项目 | 通过 |
| S3.5 | `portal-retest` | `CaseWorkflow.tsx:123-175` | `:96-124`：同 Agent 修复版本与不同对照题选择、排除原错题与未判题、正式 API 建独立实验、服务端已建但连接中断后重试不产生重复记录 | 通过 |
| S3.5 | `portal-decision` | `RetestResults.tsx:145-217` | `:125-175`：待判断/暂缓/可采纳三态、依据输入、操作者与时间回读、追加后「作出判断时的两题结果」不变、`最新尝试` 单独呈现 | 通过 |
| S3.5 | `portal-regression` | `RetestResults.tsx`、`ProjectExperiments.tsx`、`recordLabels.ts` | 隔离 PostgreSQL + 真实 Portal：`portal.spec.ts`、`registry.spec.ts`、`local-runs.spec.ts`、`experiment-comparison.spec.ts`（含 390px 与 Escape 回焦）、`case-workflow.spec.ts:189-198`（390px 无横向溢出） | 通过 |

## 四、候选 04 三项补修的 Spec 核查

### 1. `backend/tests/test_experiment_comparison.py` 的 0005→0006→head 存量运行迁移回读

- 对应规格：S3.2 `upgrade-and-worker`「从 S3.1 的 0005 迁移可升级并回读原实验、证据和**运行记录**」；整阶段 `full-suite`「核对原记录升级回读」。
- 实现：`_seed_legacy_run`（`:293-317`）在 **0005 阶段**经 `POST /api/v1/projects/{project}/runs` 提交一次普通运行并 `execute_once` 执行，随后立即用三个正式读入口（`GET /runs`、`GET /runs/{id}`、`GET /runs/{id}/record`）取快照；`_read_run`（`:285-290`）在 0006 之后（`:259`）与 head 之后（`:276`）各比对一次。
- 断言强度：三视图 `id` 一致、`status` 均为 `succeeded`、`attempt_count` 为 1、`result` 的字符数与输入 SHA-256 正确、`input_text` 原样、`source_commit`/`build_sha256` 取自登记夹具、尝试号与起止时间单调。覆盖「记录、结果、回执」三类字段，正是 Codex 复核第 1 项要求的最小补验对象。
- 结论：**闭合**。补验发生在 0005 已建表、尚未升 0006 的时点，满足「迁移前后同一记录」的语义；未把运行创建放到 head 之后（那正是 `test_run_queue` 原有做法、也正是原缺口所在）。

### 2. `recordLabels.ts` 的 HTML 空白折叠规范化与消歧

- 对应规格：S3.3 `retest-binding`「一条不同的已通过对照题」与 S3.5 `portal-retest`「不同于原题的一个原先通过的对照题」——前提是用户能分辨并选中预期题。
- 实现：`normalizeDisplayLabel`（`recordLabels.ts:20-22`）用 `/[\t\n\f\r ]+/` 折叠后 `trim()`，字符集合与 HTML「ASCII whitespace」一致；`distinctRecordLabels`（`:24-39`）改为「先规范化 → 计数 → 按规范化文本编号」，并让 `used` 集合参与撞名回退。
- 关键点：**显示名与选择值分离**——`CaseWorkflow.tsx:167` 的 `<option value={item.id}>{controlLabels[index]}</option>` 仍以题目 ID 作为提交值，只改显示文本，未改动任何提交契约。
- 证据：`recordLabels.test.ts`（实跑通过，2/2）覆盖折叠与「已带编号后缀」撞名；`case-workflow.spec.ts:240-331` 用真实隔离库发布含「同名 ×2 + 单空格 + 双空格 + 换行」的对照题，断言下拉 label 依次为「核对 支出（第 1…4 条）」且 `value` 分别为 `ctrl-exact-1`、`ctrl-exact-2`、`ctrl-spaces`、`ctrl-newline`，并断言选第 3/4 条后提交的 `control_case_id` 正确。
- 结论：**闭合** Codex 复核第 3 项。

### 3. `ProjectExperiments.tsx` 标题仅依赖 `comparison.isSuccess`

- 对应规格：S3.5 `portal-issue`「刷新后可通过真实记录继续」与 `portal-regression`「失败恢复」；整阶段 `full-suite`「刷新」。
- 实现：`ProjectExperiments.tsx:58` 改为 `comparison.isSuccess ? comparison.data.manifest.suite.title : undefined`，与正文第 63 行 `if (!comparison.isSuccess)` 使用**同一判定**，消除「正文显示拒绝页、标题仍取缓存」的分裂。`main.tsx:8` 的 `retry: false` 与 `gcTime: 0` 保证失败态不残留成功数据。
- 证据：`experiment-comparison.spec.ts:50-61` 依次注入 404、403 刷新失败，断言标题回退为「改动对比 | KEI Fabric」且错误文案正确；再点「重试读取」断言标题还原为「财报问答 · 双版本比较 · 改动对比 | KEI Fabric」；`page.reload()` 后仍为实际评测集名。
- 结论：**闭合** Codex 复核第 4 项。

## 五、独立核实的历史误报口径（本轮未重复提出）

| 历史条目 | 本轮独立核实 | 结论 |
| --- | --- | --- |
| 「S2 结项规格被删除」（差异中 `--- before/docs/development/stages/s2-close/spec.md` → `/dev/null`） | 工作区实际存在该文件，1465 字节，SHA-256 `3e0272e21cd0c656d2720a198cd5fb2033e283150b79cf282db9f1394e5fef39`，与 S2 冻结成员一致；`git status` 为 `??`（未跟踪），对 HEAD 无删除。`scripts/collaboration/candidate.py:22-31` 以 `docs/development/stages/` 为前缀过滤，再只回添本次传入的 spec，故 S2 spec 不进 S3 冻结树；`review-scope.json` 的 `after: null` 描述的是**冻结树成员差异**，不是仓库删除 | 不成立，不报 |
| 「对照题须同时在原 baseline 与 candidate 通过」 | S3.3/S3.5 的「原来/原先通过」是相对**本次修复**；复测的修复前基线就是原 candidate。`issues.py:275-281` 取原实验 `case.candidate.status == "passed"`，与 `CaseWorkflow.tsx:138-140` 一致；`test_experiment_comparison.py:723`（profit 未判）与 `:722`（原错题）是真正的负例 | 不成立，不报 |
| 「Portal 不能选 0 次复验」 | S3.2 把 0/1 预算定义在诊断 API、报告与 Worker（`verifier.py:89` 默认 0、`:176-189` 路由、`0006` 的 `CheckConstraint`），S3.5 只要求接入真实退化题诊断与结果回读。Portal 入口 `CaseWorkflow.tsx:190-191` 固定 `max_rechecks: 1`，页面也能展示外部 API 已建的 0 预算报告（`:40-45`）。固定 Portal 合约未要求预算选择器 | 不成立，不报 |
| 「有运行记录且无失败步骤仍为 available 是缺陷」 | S3.2「证据缺失、损坏或无失败步骤时保留原判并降为证据不足」被拆成两个正交字段：`evidence_status`（记录可读性）与 `finding`（能否定因）。`verifier.py:160-164` 在无失败步骤时置 `finding=insufficient_evidence`，`:669-672` 明确断言 `evidence_status=available` 且 `finding=insufficient_evidence`，界面 `CaseWorkflow.tsx:44-45` 同时表达「有运行记录」与「无法确定哪一步出错」 | 不成立，不报 |
| 「协作文件/首页文案扩大产品范围」 | 有独立授权来源（`coordination-continuation-20261129.md`、`user-readability-layout-request.json`），且整阶段 spec 明确要求「保留首页」。本轮不重复提出 | 不成立，不报 |

## 六、范围蔓延核查

对 `s2-to-s3-candidate-04.diff` 的 49 个文件块逐一归类：后端 S3.1–S3.3 实现与迁移（`attempt_evidence.py`、`verifier.py`、`issues.py`、`api/experiments.py`、`0005/0006/0007`）、前端 S3.1/S3.4/S3.5（`AttemptEvidence.tsx`、`CaseWorkflow.tsx`、`RetestResults.tsx`、`recordLabels.ts`、`s3-retest.html`）、OpenAPI 与生成客户端、测试与协作治理文件，均在 S3.1–S3.5 固定规格或交接授权范围内。`uv.lock` 变动对应 `pyproject.toml` 新增 `langgraph`/`langsmith`（S3.2 明确要求 LangGraph 编排）。**未发现无规格依据的功能增量**；`candidate-03-to-04.diff` 的 6 个文件与交接列出的三项补修逐一对应，无夹带。

## 七、新发现的真实缺陷

| 编号 | 严重度 | 位置 | 描述 | 是否阻塞 |
| --- | --- | --- | --- | --- |
| S-01 | 低（边界，不阻塞） | `frontend/src/features/portal/recordLabels.ts:20-22`、`frontend/src/features/portal/CaseWorkflow.tsx:141,167` | 空白折叠只覆盖 HTML 的 ASCII 空白集合（TAB/LF/FF/CR/SPACE）。不换行空格 U+00A0 不在其中，且 HTML 对 `<option>` 不做折叠，故「核对 支出」与「核对\u00a0支出」两道合法 `CaseText`（`experiments.py:88-90` 的 `NonBlank` 允许 NBSP）会得到两个**视觉相同**但取值不同的选项，用户仍无法凭显示名分辨。内存探针实测：`normalizeDisplayLabel('核对\u00a0支出')` 与 `normalizeDisplayLabel('核对 支出')` 不相等。**注**：Codex 复核第 3 项引用的是 HTML「ASCII 空白折叠」规则，本实现与所引规则一致，因此**不重开该阻塞**；此条为同一缺陷类的残余边界，建议 S4.0 将折叠集合扩为 `\s` 或改用 `textContent` 宽度比较时一并处理 | 否 |
| S-02 | 低（测试健壮性，不阻塞） | `frontend/tests/browser/case-workflow.spec.ts:240` | 新增消歧用例未设置 `test.setTimeout`，沿用 Playwright 默认 30s；其前置含发布题本、冻结实验、10 次输出写入、诊断提交与 Worker 子进程（`timeout: 15000`）、问题登记，链路长度与同文件第 23 行用例相当，而后者显式设了 55s。候选 04 独立测试报告已记录同类超时 1 次（D-02），本用例存在同源偶发风险。建议显式设 55000 | 否 |

其余未发现缺失、部分实现或实现错误。历史「仍未通过」样式（N1）、`adoptable` 原生走通（N2）、Escape 回焦（N3）三项在候选 04 已分别由原生实测（`c04-b*`、`c04-a*`）与自动化（`case-workflow.spec.ts:150-175`、`experiment-comparison.spec.ts:119-142`）覆盖，本轮复核结论与候选 03 技术复核一致，不再列为缺口。Docker/Kubernetes 矩阵按路线图归 S5，不计入 S3。

## 八、结论

**Spec 轴：passed。**

- 19 个必测 ID 全部有实现与可核对证据，逐项通过（见第三节表）。
- 候选 04 三项补修逐项闭合 Codex 复核第 1、3、4 项：迁移前后运行记录回读、显示名折叠消歧（选择值仍为题目 ID）、刷新被拒标题复位。
- 未重复提出 5 类历史误报（S2 规格「删除」、对照题基线、0 预算 Portal、证据双字段、协作/文案范围），均以工作区实文件、源码行号与测试断言独立驳回。
- 新发现 2 项低severity、均**不阻塞**：NBSP 残余边界（S-01）与新增浏览器用例超时预算（S-02）。
