# S3 s3-close-candidate-04 Standards 轴审查报告

- 角色：DeepSeek 独立双轴代码审查（Standards 轴），只读
- 实际模型：`deepseek-v4.1-flash`；DSH 原生会话 `637933da-b3b2-4586-85c6-808bab3e9200`；Orca 终端 `term_e21aa08c-2c12-4f44-87ff-9db111b10978`；任务 `task_6c603b9c15dc`，派发 `ctx_9fc3771ace9b`
- 候选：`s3-close-candidate-04`，`dev`，HEAD `e9f9336e28f48e7485baeb99d826cffd80f83c3f`
- 清单 SHA-256：`ca28caeca61c9101e390e7ea19a764a43f3c029e3df1a34c194053135ab9e237`（140 成员，审查前后一致）
- 只读：未修改任何产品代码、测试、脚本、spec.md、state.json；未执行 git commit/reset/checkout

## 一、双轴执行方式与前后一致性

Mode A 单工作区只读审查，**不启子代理**（派单要求）。两轴改为**两次互相隔离的独立审查趟**，各自只装载自己的依据：

| 趟次 | 依据集 | 产物 |
| --- | --- | --- |
| Standards 趟（本报告） | 仓库记录的工程约定 + `.agents/skills/code-review/SKILL.md` 的 smell baseline 全文 | `reports/s3-close-candidate-04-standards.md` |
| Spec 趟（独立文件） | S3.1–S3.5 与整阶段固定规格 + 交接 + 历史复核口径 | `reports/s3-close-candidate-04-spec.md` |

两趟之间不共享结论、不互相改写；本报告**不引用** Spec 趟的裁定，Spec 趟同样不引用本报告。Skill 要求的「并行 sub-agent 分支」在本任务被显式替换为「顺序、上下文隔离的两趟」，这是与 Skill 的唯一偏离，如实记录。

前后一致性（实跑 `./scripts/collaboration.ps1 check`）：

| 时机 | 输出 | 清单 SHA-256 |
| --- | --- | --- |
| 审查前 | `passed revision=95; 候选及投影一致；不授予 Git 权限` | `ca28caec…9e237` |
| 审查后 | `passed revision=95; 候选及投影一致；不授予 Git 权限` | `ca28caec…9e237` |

另核对：`review-scope.json` 的 2 份差异 SHA-256（`2705408d…394e` / `3b693061…2fa4`）与 6 份 spec SHA-256 全部相符；`followup_changes` 6 个文件的工作区实际哈希全部等于 `after`；冻结清单 140 项逐项重算 SHA-256，**0 项不符**。

## 二、Standards 来源（本趟实际读取）

- `AGENTS.md`（协作入口 7 条，含第 4 条「先交可操作原型和正常、失败、窄屏状态」、第 5 条技能与双轴审查归属）
- `docs/collaboration/roles-and-workflow.md`（角色、候选冻结、双轴独立审查、证据要求）
- `docs/collaboration/README.md`、`docs/collaboration/skills.md`
- `backend/pyproject.toml`：`[tool.ruff] target-version="py312"`、`line-length=100`；`[tool.pytest.ini_options] testpaths=["tests"]`
- `frontend/package.json`：`lint = oxlint src tests`、`build = tsc --noEmit && vite build`、`test = node --experimental-strip-types --test tests/unit/*.test.ts`、`test:browser = playwright test`、`engines.node >=24 <27`
- `frontend/playwright.config.ts`：`workers: 1`、`retries: 0`、`channel: msedge`、`trace: retain-on-failure`
- `.agents/skills/code-review/SKILL.md` 的 smell baseline 全文（Mysterious Name / Duplicated Code / Feature Envy / Data Clumps / Primitive Obsession / Repeated Switches / Shotgun Surgery / Divergent Change / Speculative Generality / Message Chains / Middle Man / Refused Bequest）

固定点说明：本阶段为**未提交候选**，HEAD 与固定点相同，故未做三点 `git diff`，改按冻结差异 `s2-to-s3-candidate-04.diff`（9080 行 / 49 个文件块）与 `candidate-03-to-04.diff`（271 行 / 6 个文件块）审查。这与候选 01–03 各轮的口径一致。

## 三、明确违规（硬性）

**0 条。**

| 检查 | 命令 | 结果 |
| --- | --- | --- |
| 后端风格 | `python -m ruff check .`（backend） | `All checks passed!`，exit 0 |
| 前端静态检查 | `npx --no-install oxlint src tests` | 0 error；1 warning，见下 |
| 前端类型 | `npx --no-install tsc --noEmit` | exit 0，无输出 |
| 前端单测 | `node --experimental-strip-types --test tests/unit/*.test.ts` | `tests 2 / pass 2 / fail 0`（含本轮新增 `recordLabels.test.ts`） |

唯一 lint 告警：`frontend/src/features/portal/Quality.tsx:44` 正则 `[+\-]` 的不必要转义。该行在 `s2-to-s3-candidate-04.diff` 第 7017 行是**上下文行（未改动）**，属既有代码，候选 04 未引入，不计入本候选违规（与候选 03 报告 D-03 同源）。

行宽：新模块中仅 `backend/src/kei_hub/modules/experiment_comparison.py:159` 的 `judge_case` 为 104 字符，超过记录的 `line-length=100`。**但 ruff 默认规则集未启用 E501，仓库无格式门禁**，与候选 03 的 H1 裁定一致：保留观察，不构成硬性违规。

## 四、判断项（baseline smell，均为 judgement call）

按 Skill 规则：仓库记录的约定优先于 baseline；baseline 项一律标注为可能 smell，不升级为硬违规；tooling 已强制的项目跳过。

| # | 类型 | 位置 | 判断 | 依据与处置 |
| --- | --- | --- | --- | --- |
| J1 | Duplicated Code（possible） | `backend/src/kei_hub/modules/verifier.py:214-215`、`backend/src/kei_hub/api/experiments.py:237`、`backend/src/kei_hub/modules/run_queue.py:156,209` | **保留观察（延后）** | 三处同构的「项目存在且在授权集合内」谓词。成员授权已收敛在 `projects.py:172` 的 `permitted_projects`，此处是同一谓词的三次调用而非三套规则。S4.0 若演进权限模型再抽公共谓词。 |
| J2 | Divergent Change（possible） | `backend/src/kei_hub/modules/issues.py:179-204, 219-259, 262-314, 317-344, 397-427` | **保留观察（延后）** | 427 行的单模块同时承担：登记问题、两题结果投影、冻结复测、建立复测、记录判断。当前围绕「一个问题 → 一个决定」的同一事务边界，属同一变更原因；S4.0 扩展发布治理时再拆。 |
| J3 | Duplicated Code（possible） | `frontend/src/features/portal/ProjectExperiments.tsx:144,164,213`、`ProjectRegistry.tsx:101`、`RunHistory.tsx:49`、`RetestResults.tsx:185`、`AttemptEvidence.tsx:39`、`CaseWorkflow.tsx:85` | **保留观察（延后）** | 6 个文件 7 处 `<details className="record-details">` + `<dl className="registry-version">` 折叠块。内容各不相同，共享的是原生 `details` 语义与 CSS，不是逻辑形状；继续增长时再抽统一折叠组件。 |
| J4 | Duplicated Code（possible） | `frontend/tests/browser/case-workflow.spec.ts:240-331`（新增用例） | **记录（低）** | 新用例重复了第 1 个用例的套件发布、实验冻结、逐题写入、Worker 执行与问题登记样板（约 40 行）。这是 Playwright 单 worker、无 fixture 注入下的常规做法，且两用例断言目标不同（消歧 vs 全流程）。可抽 helper，但不阻塞。 |
| J5 | Speculative Generality（possible） | `frontend/src/features/portal/recordLabels.ts:20-22` `normalizeDisplayLabel` 导出 | **驳回为 smell** | 该导出被 `recordLabels.test.ts:3` 直接断言，且是「HTML ASCII 空白折叠」这一领域概念的自有命名点。属于为可测性保留的最小 seam，不是无需求抽象。 |
| J6 | Primitive Obsession（possible） | `backend/src/kei_hub/modules/verifier.py:108-113` `evidence_status` / `finding` 用 `Literal` 字符串 | **驳回** | 两字段语义正交（记录可读性 vs 能否定因），用受限 `Literal` 已获得穷举与校验；升级为枚举不会增加安全性，反而扩散序列化面。 |
| J7 | Repeated Switches（possible） | `frontend/src/features/portal/shared.tsx:116-123`（`Status` 按中文显示词选色） | **保留观察（延后）** | 与候选 03 的 J3/T8 同源：状态语义绑定显示文案。已核实 `api/experiments.py:79-88` 与 `issues.py:173-175, 271-281, 418-419` 的文案当前仍可匹配，`case-workflow.spec.ts:59-65` 覆盖严重冲突提示与恢复。S4.0 收敛稳定错误码时一并治理。 |
| J8 | Middle Man（possible） | `backend/src/kei_hub/modules/experiment_comparison.py:107-113` `require_output_target` | **驳回** | 它把「版本必须是 baseline/candidate 且题号存在于冻结题本」的两条校验从 `save_attempt` 中抽出，供 `attempt_evidence._checked_attempt` 复用。是共享校验，不是纯转发。 |
| J9 | Mysterious Name（possible） | `backend/src/kei_hub/modules/verifier.py:311` `execute_diagnosis_once`；`run_worker.py:16` `execute_once` | **驳回** | 前者只处理一次诊断、后者处理一次队列项（运行优先、诊断兜底），命名已表达「一次」与对象差异；S3.2 要求「现有 Worker 处理新诊断且沿用普通运行入口」，两函数名正对应这条规格。 |
| J10 | Feature Envy（possible） | `backend/src/kei_hub/modules/issues.py:219-259` `_retest_view` 大量读取 `diagnosis` / `frozen` / `row` | **驳回** | 该函数就是「把诊断 + 复测行 + 实验比较投影成 `Retest` 视图」的组装点，组装者读多方数据是本职；被羡慕的数据分属三张表，无单一归属可迁移。 |
| J11 | Data Clumps（possible） | `backend/src/kei_hub/api/experiments.py:198,215` 反复构造 `AttemptReference(project_id, experiment_id, version_id, case_id, attempt)` | **驳回** | 五个字段已被 `AttemptReference` 收拢成类型，正是 baseline 建议的修法；此处是构造点，不是裸参数串。 |
| J12 | Divergent Change（possible） | `backend/tests/test_experiment_comparison.py`（504 行变更，单文件承载 6 个必测 ID 的迁移链） | **保留观察（延后）** | 单测试函数 `test_comparison_in_postgresql` 串起 0003→0004→0005→0006→head 全链，是本阶段「同一冻结候选、同一隔离库」的刻意设计；拆分会破坏迁移顺序的单一事实来源。文件已用 `_check_*` 分节，可读性可接受。 |

## 五、候选 04 三处补修的 Standards 视角核查

| 补修 | 文件 | 核查结论 |
| --- | --- | --- |
| 1. 迁移前存量运行回读 | `backend/tests/test_experiment_comparison.py:246, 259, 276, 285-317` | 新增 `_read_run` / `_seed_legacy_run` 两个私有 helper，命名说明用途；`_seed_legacy_run` 在 0005 阶段提交并执行一次普通运行，断言摘要/详情/回执三视图一致后返回快照，供 0006 与 head 之后两处等值比对。复用 `test_run_queue.submit_body` 而非复制请求体，**未新增重复代码**。断言覆盖 `status`、`attempt_count`、`result`（字符数与输入 SHA-256）、`input_text`、`source_commit`、`build_sha256`、尝试序号与起止时间单调性，属「对冻结契约的完整断言」而非过度断言。 |
| 2. 显示标签空白折叠消歧 | `frontend/src/features/portal/recordLabels.ts:20-39` | `normalizeDisplayLabel` 使用 `/[\t\n\f\r ]+/` 精确对应 HTML 的 ASCII 空白集合（不含 U+00A0），再 `trim()`，与 `<option>` 渲染规则一致；`distinctRecordLabels` 改为「先规范化 → 计数 → 按规范化文本消歧」，`used` 集合也改为规范化文本，避免与既有「（第 N 条）」后缀撞名。选择值仍在 `CaseWorkflow.tsx:167` 使用 `item.id`，**显示名与选择值分离**，符合候选 03 复核第 3 项要求。`recordLabels.test.ts` 覆盖纯空白折叠与「已带编号后缀」的撞名回落。 |
| 3. 刷新被拒标题复位 | `frontend/src/features/portal/ProjectExperiments.tsx:58-61` | `comparison.isSuccess ? comparison.data.manifest.suite.title : undefined` 使标题与正文错误分支（第 63 行 `if (!comparison.isSuccess)`）共用同一判定，消除「正文显示拒绝页、标题仍用缓存」的不一致。`gcTime: 0` + `retry: false`（`main.tsx:8`）使失败态不残留成功态。无新增抽象，改动最小。 |

## 六、结论

**Standards 轴：passed。**

- 明确违规 **0 条**：ruff 全通过、oxlint 0 error（唯一告警为未改动的上下文行）、tsc 0 错误、前端单测 2/2 通过。
- 判断项 **12 条**：0 条升级为违规；3 条（J1/J3/J7）沿用候选 03 的延后口径，2 条（J2/J12）为本轮新记的延后项，1 条（J4）为低severity 记录，6 条驳回。
- 候选 04 的三处补修在 Standards 视角均**未引入新的重复、过度抽象或命名问题**；新代码与既有 `Record` / `add_record` / `distinctRecordLabels` 约定一致。
- 遗留风险均属 S4.0 治理项（权限谓词、`issues.py` 职责、状态语义与文案耦合、折叠组件约定），不构成本候选阻塞。
