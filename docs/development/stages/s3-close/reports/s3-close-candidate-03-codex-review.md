# S3 候选 03 Codex 技术复核

**NEED_FIX，尚未达到 S3 整阶段提交前人工审查条件。** 确认两处候选 03 的界面缺陷，以及两项固定验收的取证缺口。S2 规格仍可追溯。复测选取改动后已通过的对照题、API 保留 0 次复验、诊断证据降级和复验报告持久化均符合固定规格。

## 交审前处理

| 项 | 位置 | 通过条件 |
| --- | --- | --- |
| 1. 【采纳】存量运行记录升级回读缺证 | ［S1、T5］`backend/tests/test_experiment_comparison.py:239–256`、`backend/tests/test_run_queue.py:76–94,101–152` | 在隔离 PostgreSQL 的 `0005` 保存一条普通运行及其尝试回执，升到 `0006` 后通过正式读入口核对同一记录、结果和回执。可用定向证据闭合本项。现有 DDL 和回归支持普通运行可用，现有证据缺少这一条迁移前后读回。 |
| 2. 【采纳】候选 03 原生复测缺少发布判断后的追加 | `handoff-readability-layout-candidate-03.md:8`、`frontend/src/features/portal/RetestResults.tsx:152–159,193–213` | 原生 DSH 从已存判断追加一个新尝试，读取「最新尝试」与原判断快照，刷新后确认快照保持。原生 `proof-2/uvicorn.log:77–91` 有两题首次写入、判断和刷新读回。三份原生日志均未见发布后追加成功。候选 03 Playwright 已实测同一产品行为。 |
| 3. 【采纳】对照题选项可能显示相同文字 | `frontend/src/features/portal/CaseWorkflow.tsx:138–146,165–167`、`frontend/src/features/portal/recordLabels.ts:20–33` | 对显示文本消歧。覆盖原文相同及原文含不同空白但显示相同的两题，验证用户能分辨并选中预期 ID。 |
| 4. 【采纳】比较刷新被拒后浏览器标签仍显示旧评测集名 | `frontend/src/features/portal/ProjectExperiments.tsx:53–69`、`frontend/src/features/portal/Portal.tsx:89–93,184` | 从已加载详情进入读取错误时，标签与错误界面使用通用标题。恢复访问后显示实际评测集名。 |

第 1、2 项是验收证据缺口。第 3、4 项涉及候选文件，修正后按现有流程重新冻结并由独立验收者对照补修和相关回归。当前 Spec 轴原始结论仍为未通过。以上均完成后才进入同一冻结候选的人工审查。 [S3 固定规格](../spec.md) · [候选 03 交接](../handoff-readability-layout-candidate-03.md) · [提交前审查流程](../../coordination-continuation-20261129.md#人工审查输出要求)

## 对象与证据

- 工作区 `E:\通用Agent工作区\projects\评测集中台`，`dev`，HEAD `e9f9336e28f48e7485baeb99d826cffd80f83c3f`，`s3-close-candidate-03`。清单 SHA-256 `eb6c1d92b5b70f17da9c53fd78ecfd9bc13391d63d732677d370de74fd455c61`。工作区与 E 盘冻结源树各核对 139 项，均 0 不符。S3.1 至 S3.5 与整阶段规格的 6 个 SHA-256、两份差异的 SHA-256，均与 `review-scope.json` 相符。 [冻结清单](../evidence/s3-close-candidate-03.json) · [差异与规格索引](<E:/Codex存储/KEI-Fabric-audits/s2-b/s3-portal-api/s3-close/readability-layout/followup-review/comparison/review-scope.json>)
- 原始独立验收执行身份按回执记录为 `deepseek-v4.1-flash`，DSH 会话 `c1170989-481c-4dba-89a9-5a7e59c618d8`，派发 `ctx_3a2383ccfa94`。本轮技术复核为 Orca 本机任务 `task_97d3e5760580`、派发 `ctx_df99a5122c61`。核对了三轮隔离日志、成功轮浏览器产物、原生写入与停机记录，并读取了「可采纳」、窄屏焦点及标为「仍未通过」的原始截图。技术复核采用源码阅读和两个无文件输出的内存探针。全量测试数据沿用独立验收原件。 [独立测试](s3-close-candidate-03-test-report.md) · [Standards](s3-close-candidate-03-standards.md) · [Spec](s3-close-candidate-03-spec.md) · [独立验收证据根](<E:/Codex存储/KEI-Fabric-audits/s2-b/s3-portal-api/s3-close/readability-layout/followup-review/independent-deepseek-c03>)
- 原报告 SHA-256 依次为 `90fd262ade673b444e9834582c663c9fdc87c7713f698cc967ca1f6fdf3250ff`（测试）、`526270f2f37e785f72f04be3774f40933ed065e997fc8b1f0a35b39a7896af59`（Standards）、`8aadcf47a129ecc969992176c38644a253b6c075a0f2acd608d9e8e938ef4fde`（Spec）。原生三个夹具的 `postflight.json` 均确认 PostgreSQL、Web 停止与隔离数据清理。入口 `collaboration.ps1 check` 返回 `passed revision=93`。本次只读复核的文件交付为本报告。
- 调研了活跃的开源工具 reviewdog。其差异过滤适用于定位 linter 输出。本任务需要依据固定规格、存量数据和浏览器证据裁定，使用项目现有的差异和测试产物。 [reviewdog](https://github.com/reviewdog/reviewdog) · [项目近期活跃记录](https://github.com/orgs/reviewdog/repositories)

## Spec 轴逐条裁定

顺序对应原报告第 17–35 行。 [Spec 原报告](s3-close-candidate-03-spec.md)

| 原条目 | 裁定 | 依据 |
| --- | --- | --- |
| S1 · 迁移后原运行记录回读 | **【采纳（S3 必修）】** | S3.2 `spec.md:10` 明确要求从 `0005` 升级并回读原实验、证据和运行记录，整阶段 `spec.md:15` 要核对原记录升级回读。`test_experiment_comparison.py:239–256` 对照了比较、原实验和执行证据。`test_run_queue.py:76–94` 先迁移到 `head`，第 101–152 行才创建新运行并回读详情和回执，验证升级后的正常入口。原生运行历史也是空态（独立测试报告第 79 行）。`0006_evaluation_diagnoses.py:13–45` 仅新增诊断表和索引，存量运行读回缺口目前在验收证据层。 |
| S2 · 对照题须同时在原 baseline 和 candidate 通过 | **【驳回】** | S3.3 `spec.md:3,8,12` 和 S3.5 `spec.md:3,8` 的「原来／原先通过」是相对本次修复。原实验的改动后版本就是**复测**的修复前版本。`issues.py:267–281,286–312` 用原 candidate 的通过尝试建立这个基线。`CaseWorkflow.tsx:138–141,157–167` 与其一致。固定规格要求一条不同的已通过题，未定义跨更早的两个版本均通过。当前 `expense` 实为由错变对（`test_experiment_comparison.py:52–56,98–105`、`experiment-comparison.spec.ts:102–103`），本轮浏览器测试明确断言它出现在选择项（`case-workflow.spec.ts:95–99`）。`test_experiment_comparison.py:692` 复用已绑定的复测 ID，冲突由 `issues.py:322–326` 的冻结请求比较触发。真正的非法对照负例见测试第 675、683–684 行。 |
| S3 · Portal 不能选择 0 次复验 | **【驳回】** | S3.2 `spec.md:9,12–14` 将 0/1 预算定义在诊断 API、报告和 Worker。S3.5 `spec.md:7` 接入真实退化题诊断和结果回读。`CaseWorkflow.tsx:188–193,230–235` 的按钮明确做一次规则复验。`verifier.py:83–89,171–189` 接受 0、默认 0，0 返回 `budget_exhausted`。`test_experiment_comparison.py:519–545,596–635` 走真实 POST、Worker、GET 及 0/1 报告断言。页面也能展示外部 API 已建立的 0 预算报告，见 `CaseWorkflow.tsx:40–45,182–187`。固定 Portal 合约未要求预算选择器。 |
| S4 · 有运行记录且无失败步骤仍为 `available` | **【驳回】** | S3.2 `spec.md:8` 要求保留原判并将诊断降为证据不足。`verifier.py:145–171` 用 `evidence_status` 记录证据可读性，用 `finding` 记录能否定位失败步骤。有可读记录时仍可保留完整性摘要和追踪号。无失败步骤的原判保留且 `finding=insufficient_evidence`，`test_experiment_comparison.py:568–576,616–635` 明确断言。界面同时表达「有运行记录」及「现有记录无法确定哪一步出错」（`CaseWorkflow.tsx:40–49`）。 |
| S5 · 删除 S2 结项规格 | **【驳回】** | 实际 `docs/development/stages/s2-close/spec.md` 为 1465 字节，SHA-256 `3e0272e21cd0c656d2720a198cd5fb2033e283150b79cf282db9f1394e5fef39`，与 S2 冻结成员相同。Git 显示该文件 `??`，对 HEAD 无删除差异。`scripts/collaboration/candidate.py:12–26,48–64` 过滤阶段文档前缀，只回添本次传入的 spec。S2 准入 S2 spec，S3 准入 S3 spec。`review-scope.json:110–114` 的 `after: null` 与全阶段差异 2661–2662 行的 `/dev/null` 描述冻结树成员差异。 |
| S6 · 协作角色、模板及技能清单扩大产品范围 | **【驳回】** | 流程改动有独立授权来源。`coordination-continuation-20261129.md:3,7–9,19–24` 明确用户确认的授权小步续做及整阶段人工门。`s3-close-candidate-01-codex-review.md:19,27` 留有原生授权核对和技能清单处置。`docs/collaboration/skills.md:5–7`、`skills-lock.json:19` 记录 S3.2 报告续投修复和 E 盘恢复源。全阶段差异纳入协作文件，候选 02 至 03 补修八路径均在前端和浏览器测试。 |
| S7 · 首页与全站措辞超出八条补修路径 | **【驳回】** | `user-readability-layout-request.json:8–15` 记录用户要求全面检索改为白话并调整版本号与对比布局。`handoff-readability-layout.md:7–15` 明列生效首页、Portal 文字和保留记录名称。`home/presentation.ts:1–4,13–16` 的改动已在较早候选，与 S2 比较时应出现。候选 03 的八路径是相对候选 02 的增量。固定整阶段 `spec.md:15` 保留首页行为，`Home.tsx:76–80,261–267` 改的是只读示例文案。 |
| S8 · 复测页应提示其余题缺测 | **【驳回】** | S3.3 `spec.md:3,8–9,12` 和 S3.5 `spec.md:8–9` 定义两题复测、两题缺测和两题判断。后端 `issues.py:219–247,282–314,328–336` 固定同一题本、修复版本及两题原输出，判断仅消费两题。前端 `RetestResults.tsx:151,174–194` 两题范围有表格标题及独立对比链接，任一复测题缺测且无失败时显示「待判断」。完整题本对比仍保留其他题的真实未判定。 |
| S9 · `_replay_rule` 实际结果未落库或未绑定原尝试 | **【驳回】** | S3.2 `spec.md:8–9,12` 要求对同一份输出执行冻结规则、记录结果并保留原判。`verifier.py:180–189` 使用冻结题、规则、原候选尝试，记录 `confirmed/different`、调用次数和实得判分。`verifier.py:67–72,240–267,311–345` 通过尝试外键和冻结快照关联并保存 JSONB 报告，GET 由 `api/experiments.py:243–248` 回读。`test_experiment_comparison.py:596–635` 实测报告回读且正式比较结果保持。 |

## Standards 轴逐条裁定

顺序对应原报告第 21、32–42 行。 [Standards 原报告](s3-close-candidate-03-standards.md)

| 原条目 | 裁定 | 依据 |
| --- | --- | --- |
| H1 · `judge_case` 104 字符 | **【驳回】** | `experiment_comparison.py:159` 确为 104 字符。`backend/pyproject.toml:31–33` 配置行宽，`scripts/backend.ps1:12` 执行 `ruff check`，本仓库未启用 E501 或格式门禁。保留行宽观察，当前证据不支持「硬性违规」。 |
| J1 · 项目权限表达式三处复用 | **【延后】** | `verifier.py:214–219`、`experiments.py:236–237`、`run_queue.py:155–156` 同构，但成员权限已集中在 `projects.py:172–173` 的 `permitted_projects`。S4.0 若演进权限规则，可统一按项目 ID 构建的存在性谓词。 |
| J2 · `issues.py` 多种职责 | **【延后】** | `issues.py:179–204,219–247,262–314,357–394,397–427` 分别覆盖登记、两题结果、建复测、工作流和决定。当前围绕同一问题到决定的事务边界。S4.0 扩展版本、规则和发布治理时再检验模块职责。 |
| J3 · 状态着色和冲突匹配绑定中文字符串 | **【延后】** | `shared.tsx:116–123` 用显示词选语义颜色。`Quality.tsx:82–105` 用后端 `detail` 做分派，需求改词时存在静默回落风险。已核实 `api/experiments.py:79–88` 与 `issues.py:173–175,271–281,418–419` 的文案仍能匹配。`case-workflow.spec.ts:59–65` 覆盖严重冲突提示和恢复。S4.0 可统一状态标识和稳定的错误码。 |
| J4 · 数据库行投影写法不同 | **【驳回】** | `verifier.py:203–211` 计算诊断状态，`issues.py:224–259` 选择实时结果或历史快照，`run_queue.py:151–152` 将普通运行直接校验成视图。三者投影字段和业务计算不同。目前不存在因两种 Pydantic 写法造成的行为错误。 |
| J5 · `findCause` 和 `node` 命名 | **【驳回】** | `CaseWorkflow.tsx:18,196–216,231–235` 将「找原因」用于步骤及焦点管理，动作按钮另有完整动词。`AttemptEvidence.tsx:6,31–36` 的「处理」与步骤名、结果和毫秒并排显示。原报告是文案精细度的判断。 |
| J6 · 未普遍使用 `AttemptReference` | **【驳回】** | `attempt_evidence.py:34–40,87–93` 的引用包含具体尝试号。`verifier.py:240–243` 在拿到五个字段时使用了该类型。`verifier.py:289–308` 查某题的最近诊断，`issues.py:357–363` 和 `experiment_comparison.py:107–111` 校验目标，此时尚未定位具体尝试。 |
| J7 · 多处技术记录折叠结构 | **【延后】** | `ProjectExperiments.tsx:144,164,213`、`ProjectRegistry.tsx:101`、`RunHistory.tsx:49`、`RetestResults.tsx:185`、`AttemptEvidence.tsx:39`、`CaseWorkflow.tsx:85` 复用原生 `details` 语义与 CSS，各自内容不同。S4.0 可在结构继续增长时统一折叠组件的可访问与显示约定。 |
| J8 · `damaged` 分支是推测性扩展 | **【驳回】** | S3.1 `spec.md:8` 和 S3.2 `spec.md:8` 明确要求损坏降级。`attempt_evidence.py:106–118` 在真实读路径检测摘要与格式异常，`AttemptEvidence.tsx:28–29` 将两种不可用状态分别显示。故障注入验证的是实际分支。 |
| J9 · Worker 两条队列串接 | **【延后】** | S3.2 `spec.md:10` 要求现有 Worker 处理新诊断且沿用普通运行入口。`run_worker.py:1,16–24,35–43` 先领取运行，无运行时领取诊断。单轮有限队列已覆盖。持续有普通运行时诊断可能等待，随 S4.0 队列调度和预算治理评估。 |
| J10 · GPT、Codex、GPT（Codex）称谓 | **【驳回】** | `roles-and-workflow.md:7,13–16` 定义 GPT/Codex 为同一开发与技术复核职责。`AGENTS.md:5` 与 `templates/handoff.md:46` 分别表述职责和工具入口，角色、授权与验收归因一致。 |
| J11 · `getCaseWorkflow` 未显式传 `response_model` | **【驳回】** | `api/experiments.py:220–225` 已标注 `-> CaseWorkflow`。实际 `frontend/openapi.json:1004–1051` 有 operation ID 及 200 响应模型，`frontend/src/api/generated.ts:436,1689` 与 `frontend/src/api/client.ts:80–83` 消费同一契约。 |

## 独立测试报告八条缺陷

顺序对应原报告第 120–127 行。 [独立测试原报告](s3-close-candidate-03-test-report.md)

| 原条目 | 裁定 | 依据 |
| --- | --- | --- |
| T1 · S2 规格被删除 | **【驳回】** | 同 S5。现行工作区文件哈希等于原 S2 冻结成员。 |
| T2 · 对照题只校验 candidate | **【驳回】** | 同 S2。复测的修复前基线是原 candidate。保留这个基线与已通过结果。 |
| T3 · 0 预算在 Portal 不可选 | **【驳回】** | 同 S3。UI 固定一次规则复验，0 预算已通过真实 API 与 Worker 覆盖。 |
| T4 · 有记录且证据不足 | **【驳回】** | 同 S4。两字段分别表达记录可用与诊断能否定因。 |
| T5 · 无迁移前运行记录的读回断言 | **【采纳（S3 必修）】** | 同 S1。最小补验对象为 `0005` 中已保存的普通运行及尝试回执。 |
| T6 · `motion.spec.ts:59` 采样抖动 | **【延后】** | 实际失败断言在第 75–82 行。独立 `proof` 和 `proof3` 的首次前向切换各采到 2 个中段帧，`proof2` 为 3 个，14 项全过。成功轮 `paper-turn-result.json` 记录前进／返回及 390px 均为 470ms，最大遮罩间隙约 0.0001%，无页面错误。开发侧同候选 14 项也通过。候选 02 至 03 的该文件 SHA-256 相同，旧交接第 21 行已记录相同抖动。保留两次失败记录，S4.0 改善确定性采样，单独这项不阻塞 S3。 |
| T7 · venv 对工作区外证据目录写入失败 | **【延后】** | 原报告第 35、47–50 行记录 Windows `WinError 5` 及替代解释器。独立三轮 PostgreSQL 均 `8 passed`，成功轮浏览器 `14 passed`，停机回执有效。S4.0 可收敛隔离运行器的工作区、证据根及解释器约定。这是工具链可移植性观察。本轮保留原报告的实测归因。 |
| T8 · `conflictMessages` 用后端中文作键 | **【延后】** | 同 J3。当前冲突键有效，文本及语义状态的耦合纳入 S4.0 一起治理。 |

测试报告第 148–151 行的全量实跑日志与原生主要流程有据。全量中仍有 S1/T5 的明确数据覆盖缺口。原生环节的「首次写入并刷新」与「发布后追加」见交审前处理第 2 项。独立原生 `16-keyboard-390.png` 的判断依据是人工录入，不能代替表格的实际两题判分。 [隔离成功轮](<E:/Codex存储/KEI-Fabric-audits/s2-b/s3-portal-api/s3-close/readability-layout/followup-review/independent-deepseek-c03/full-suite/proof2>) · [开发同候选实测](<E:/Codex存储/KEI-Fabric-audits/s2-b/s3-portal-api/s3-close/readability-layout/followup-review/full-suite-live>)

## 四项未测限制

顺序对应原报告第 155–158 行。 [独立测试原报告](s3-close-candidate-03-test-report.md)

| 原条目 | 裁定 | 证据与交审影响 |
| --- | --- | --- |
| N1 · 「仍未通过」真机视觉样式 | **【待验证】** | `ProjectExperiments.tsx:92–100,183–184` 从两版均失败且判定不变产生该状态，`shared.tsx:116–123` 渲染 `status fail` 与失败图标，`portal.css:619–622` 给出颜色。已查看 `27-not-passed-style-1440.png`，只有「由对变错」「已修复」「仍然通过」「未判定」。现有用例亦无这一状态的专门断言。原生 `proof-3/uvicorn.log:20–32` 的 409 是对已保存尝试 1 再写不同内容。正式追加入口接受新尝试号（`experiment_comparison.py:114–136,205–216`，对照 `experiment-comparison.spec.ts:109–117`）。候选 03 的该样式原生仍为 `not run`。整阶段固定矩阵对视觉和流程的覆盖已有证据，本状态无需成为单独交审门槛，可随原生追加补证一并实拍。 |
| N2 · `adoptable` 原生走通 | **【驳回】** | 驳回据此判断正式功能未验证。原生本轮只看到「暂缓」，保留 `not run`。`case-workflow.spec.ts:124–174` 在同一候选的真实 PostgreSQL 与 Portal 流程走完首填、失败、缺测、两题通过、记录采纳以及追加后快照不变。`proof2/browser.log:10` 通过，`workflow-observations.json` 有判断与后续写入 200，且已查看 `portal-decision-390.png` 的「可采纳」和两个结果表。`test_experiment_comparison.py:709–737` 另验证 API。S3.5 候选 01 的 GLM 原生报告第 45–46 行是历史旁证。S3 固定原生矩阵要求走通一次人工判断，独立专项缺少原生采纳本身不阻塞。 |
| N3 · Escape 关闭弹窗与回焦 | **【驳回】** | 驳回按整阶段缺测归类。原生本轮完成 Tab、焦点环，Escape 仍 `not run`。同候选 `experiment-comparison.spec.ts:119–142` 在 390px 验证两层 Escape 分别回到原文按钮及题目链接，第 278–287 行再次验证关闭及回焦，`proof2/browser.log:12–13` 均通过。实现见 `shared.tsx:142–155,176–184`。S3.1 和 S3.5 的规格（第 9、10 行）要求键盘和窄屏，本轮同候选原生和自动化在此组合覆盖，无单项阻塞。 |
| N4 · Docker 与 Kubernetes | **【延后】** | `docs/development/roadmap.md:13,17–19` 与 `AGENTS.md:9` 将同一候选的 Docker/Kubernetes 构建发布矩阵放在 S5 最终交付。保留当前未执行，随既定 S5 矩阵办，不计为 S4.0 治理任务或 S3 阻塞。 |

## 候选 03 的八个补修路径

逐一对照 [候选 02 至 03 差异](<E:/Codex存储/KEI-Fabric-audits/s2-b/s3-portal-api/s3-close/readability-layout/followup-review/comparison/candidate-02-to-03.diff>)。表中普通流程的实测来自 DeepSeek 与同候选开发证据。

| 路径 | 核对结果 |
| --- | --- |
| `frontend/src/features/home/Home.tsx:76–80,261–267` | 首页跑马灯和记录标题用题目、原文与评分的说法。变动在展示文本，首页示例导航仍指向原入口。原生主报告第 63 行有相应页面。 |
| `frontend/src/features/portal/AssetViews.tsx:22–38` | 目录数量、空态和字段文案修正。字段元组保留 `case_id`、`rule` 等键和数据来源，空态及清除搜索保留。 |
| `frontend/src/features/portal/CaseWorkflow.tsx:123–173,218–226` | 筛选仍基于复测起点的通过判定，排序取自冻结题本，提交仍是 `repair_version_id`、`control_case_id`。重试保留选择，诊断和问题阶段不受显示名影响。**有一处必修边界**。直接传原文到 `distinctRecordLabels`，它能处理完全相同的字符串和已有编号后缀，但 HTML `option` 将 ASCII 空白折叠。内存调用实际函数，用题目内单空格、双空格、换行三个合法 `CaseText`（`experiments.py:88–90,136–161`）得到三个不同原串，按 HTML 规则只得到一个显示名。移除可见 ID 后，用户无法按题目名称选对。应先按显示规则规范化文本再消歧，选择值继续使用题目 ID。 [HTML option 规则](https://html.spec.whatwg.org/multipage/form-elements.html#the-option-element) |
| `frontend/src/features/portal/Portal.tsx:89–93,184` | 比较路由的标题交给子页面，父页面维持普通 Portal 标题。比较子页面以项目和实验作 key，目录、不同实验、首页来回导航各有入口。与下一行同一个错误状态问题。 |
| `frontend/src/features/portal/ProjectExperiments.tsx:24–31,51–72` | 初载、读成功、重试恢复和目录的标题规则成立。**有一处必修边界**。已加载详情后刷新被拒，QueryObserver 的 `isSuccess` 为 false，但 `data` 保留上一次数据。用仓库锁定的 Query Core 5.107.1 在内存探针实测 `success → error` 仍持有旧标题。`ReadComparison` 的正文按 `isSuccess` 显示拒绝页，标题却直接取缓存。以当前读成功状态为标题来源，添加成功后被拒及重新获得结果的对照。已有自动化覆盖的是初次读失败及新匿名/跨项目页面（`experiment-comparison.spec.ts:40–55,144–151`）。 |
| `frontend/src/features/portal/shared.tsx:116–124` | 「仍未通过」进入与其他失败状态共用的 `fail` 和 `CircleAlert`。已核对生成分支和实际样式规则，真机直接覆盖见 N1。 |
| `frontend/tests/browser/case-workflow.spec.ts:95–123` | 验证可见题面、技术值、排除原错题及未判题、版本选择、服务端提交后断线重试。相同显示题面及空白折叠还没有断言，见交审前处理第 3 项。 |
| `frontend/tests/browser/experiment-comparison.spec.ts:40–55` | 读取故障后重试并断言实际评测集标题，独立成功轮实跑通过。未覆盖已成功页面的后续权限失败，见交审前处理第 4 项。 |

## S4.0 治理项

- 权限谓词复用与 `issues.py` 随功能扩展后的职责边界。多队列接入时评估 Worker 的优先级及诊断公平性。见 J1、J2、J9。
- 前后端稳定错误码、独立于文案的状态语义，以及技术记录折叠的公共约定。见 J3、J7、T8。
- 隔离证据运行器的路径与解释器可移植性，以及动效中段取样的确定性。见 T6、T7。

协作账本仍按本轮只读权限由主控处理。提交前按同候选报告和证据核对门禁。
