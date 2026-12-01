# S3 候选 04 Codex 技术复核

**NEED_FIX，尚未达到 S3 整阶段提交前人工审查条件。** 候选 03 的 #1、#3、#4 和 N1 已闭合。#2 的原生追加、双表与刷新行为已证实，交接要求的 1440×900 关键画面仍需补证。独立全量入口四轮均以非零退出，开发自检 15/15 通过可作对照。Standards 与 Spec 两轴的代码审查结论均可采纳。 [整阶段规格](../spec.md) · [候选 04 交接](../handoff-readability-layout-candidate-04.md) · [候选 03 复核](s3-close-candidate-03-codex-review.md)

## 提交前必须闭合

1. **独立 `full-suite` 通过记录。** D-01 在独立环境四轮失败，前三轮 14/15，终轮 13/15。当前证据支持动效采样不稳定这一判断，但未确认抖动来源，也未取得同候选一次独立 15/15。先定位首轮前向推页的丢帧或取样原因。可在同一候选补齐有效的独立成功轮。若需改动冻结的测试或实现，重新冻结后交独立验收。`runtime.py:272–277,324–335` 要求必测出口为 0，接续指令要求如实记下失败轮次。 [独立终轮](<E:/Codex存储/KEI-Fabric-audits/s2-b/s3-portal-api/s3-close/readability-layout/candidate-04/independent-deepseek-c04/full-suite-final/browser.log>) · [开发成功轮](<E:/Codex存储/KEI-Fabric-audits/s2-b/s3-portal-api/s3-close/readability-layout/candidate-04/full-suite-dev/browser.log>) · [验收规则](../../../../collaboration/roles-and-workflow.md)
2. **原生桌面视口补证。** 在 DSH 1440×900 记录保存判断、追加新尝试和刷新后的关键画面，附当时的 `innerWidth`、`innerHeight`、双表及停机回执。现有 `c04-a5/a6/a7` 文件名写 1440，但 PNG 宽 485px 且截图是单列布局。桌面图 `c04-a1` 和 `c04-a4-decision` 显示开始流程和填写结果，桌面的 `c04-b3` 与 `c04-c*` 证明其他场景。若主控已有同候选的完整原件，可直接关联。沿用已验证的 390px 证据及现有候选。 [原生证据目录](<E:/Codex存储/KEI-Fabric-audits/s2-b/s3-portal-api/s3-close/readability-layout/candidate-04/independent-deepseek-c04/native-browser-2>)

## 候选与证据身份

- `s3-close-candidate-04`，`dev`，HEAD `e9f9336e28f48e7485baeb99d826cffd80f83c3f`，清单 SHA-256 `ca28caeca61c9101e390e7ea19a764a43f3c029e3df1a34c194053135ab9e237`。工作区与冻结 `source` 各核对 140 项的 SHA-256 和字节数，均 0 不符。03→04 为 5 项变更、1 项新增、0 项删除，逐项与索引的前后哈希一致。全阶段差异 49 个文件块，03→04 差异 6 个文件块，二者哈希及 6 份固定规格哈希与索引一致。 [冻结清单](../evidence/s3-close-candidate-04.json) · [核查范围索引](<E:/Codex存储/KEI-Fabric-audits/s2-b/s3-portal-api/s3-close/readability-layout/candidate-04/comparison/review-scope.json>)
- DeepSeek 实测为 `deepseek-v4.1-flash`，派发 `ctx_fb4345b74ba7`。双轴为同模型、同一独立审查会话 `637933da-b3b2-4586-85c6-808bab3e9200` 的两趟，派发 `ctx_9fc3771ace9b`。Orca 两个派发均已结单。独立角色与候选绑定以主控核对的原生身份和项目替代授权为据。双轴按本轮 Mode A 顺序完成，按原报告记录工具执行方式。 [DeepSeek 替代授权](../test-assignment-s3-deepseek-candidate-04.json)
- 原报告 SHA-256 为测试 `0aa4655281bb62d26a9eff22355d617a3deaea4ef1854e29857dca451f4c2238`、Standards `3d28b0e9012109a4be903f6c7ea31b29b68b0750d1d58f0714079b70e840564f`、Spec `a11d8c56b3403674424a01ff3977ed2ceee4d463b7764f87013a2758039d4dba`。本次 Codex 派发 `ctx_273171d78a35`，采用六文件差异、关键源码、原始截图和日志以及两项内存探针。全量与双轴沿用独立原件。 [测试报告](s3-close-candidate-04-test-report.md) · [Standards](s3-close-candidate-04-standards.md) · [Spec](s3-close-candidate-04-spec.md)

## 候选 03 阻塞项与 N1

| 项 | 裁定 | 代码与原始证据 |
| --- | --- | --- |
| #1 存量运行和尝试回执 | **【采纳，闭合】** | `test_experiment_comparison.py:242–276,285–317` 在 `0005` 用正式 `POST /runs` 和 Worker 实际完成普通运行，三个正式 GET 读出摘要、详情、完整回执。先断言成功、同 ID、输入 SHA-256、构建来源和尝试序号、时间，再在 `0006` 与 `0007`（head）比对同一份完整 JSON。独立终轮 PostgreSQL 18.6 为 8/8，`alembic check` 无新增操作。 [PG 原始日志](<E:/Codex存储/KEI-Fabric-audits/s2-b/s3-portal-api/s3-close/readability-layout/candidate-04/independent-deepseek-c04/full-suite-final/backend-postgresql.log>) |
| #2 判断后追加与刷新 | **【采纳，行为闭合】**，**【待验证】** 桌面状态 | `RetestResults.tsx:149–159,193–213` 分别读已存判断与实时尝试。`native-browser-2/uvicorn.log:28–42` 先写两题初次结果，再存 `hold`、写 `v3/income/2`，并在文档重载后读回工作流与复测对比。亲看 `a5/a6/a7`，快照为 `120 万元 / 尝试 1 / 通过`，最新为 `210 万元 / 尝试 2 / 未通过`。判断仍为暂缓，依据、操作者和时间一致。`e1` 在 390px 也显示双表。`a5` 为 485×1830，`a6/a7` 为 485×2121，且「原始证据」在双表下方，对应 `portal.css:2427–2431,2506–2507` 的窄屏单列。 [原生服务日志](<E:/Codex存储/KEI-Fabric-audits/s2-b/s3-portal-api/s3-close/readability-layout/candidate-04/independent-deepseek-c04/native-browser-2/uvicorn.log>) |
| #3 同名及 ASCII 空白消歧 | **【采纳，闭合】** | `recordLabels.ts:20–39` 先折叠 ASCII 空白再计数、避开已有编号，`CaseWorkflow.tsx:138–141,165–167` 仍提交原 ID。`recordLabels.test.ts:5–24` 验证同名、空白和后缀相撞。`case-workflow.spec.ts:240–331` 在真实隔离库中验证四个不同标签，第 3/4 项选中 `ctrl-spaces`/`ctrl-newline`，正式复测回读第 4 项 ID。原生补派允许使用 Playwright 结果，本项据独立 Playwright 连续通过闭合。 [HTML 选项文本规则](https://html.spec.whatwg.org/multipage/form-elements.html#the-option-element) |
| #4 403/404 刷新标题复位 | **【采纳，闭合】** | `ProjectExperiments.tsx:53–69` 让标题和正文共用 `isSuccess`。锁定版本 Query Core 内存探针观察到 `success → error → success`，失败时旧 `data` 仍在，候选代码正确选择通用标题。`experiment-comparison.spec.ts:44–61` 实测 503 初读恢复、404 同页重试、403 后完整重载。亲看 `c1/c2-403/c2-404/c3`，分别为成功页、两种拒绝提示和恢复页。PNG 记录页面标题，浏览器 `document.title` 以 DSH 读取记载与 Playwright `toHaveTitle` 断言为据。 |
| N1 仍未通过红色样式 | **【采纳，闭合】** | 原生日志 43–44 行两版 `profit/2` 均为 200。亲看 `b1/b2/b3`，尤其 1440×900 的 `b3`，该行两版均为错误答案，显示「仍未通过」红色感叹号和浅红底。`ProjectExperiments.tsx:92–100`、`shared.tsx:116–123` 与 `portal.css:609–622` 对应 `status fail`、`CircleAlert` 和色值 `#8e3d28` / `#f8e5dc`。原报告的 `border-color` 读值仅描述计算属性，样式证据以图标和徽标为准。 |

## 独立实测裁定

基础检查原件支持 ruff、后端 `5 passed, 3 skipped`、协作行为 37 项、钩子 10 项、前端单测 2/2、类型、构建、技能 45/735 和派测 3/3。后端 `test_contract.py:7–9` 校验 OpenAPI 与应用一致，前端日志记录重新生成类型并通过文件哈希门。独立 `full-suite` 和 `full-suite-final` 分别保留 PG 8/8（16.68s、17.49s）以及 Playwright 14/15、13/15。较早两轮用同一输出目录，保留独立入口错误日志及报告的分项计数。`full-suite-attempt3-motion-flaky/browser.log` 与 `full-suite/browser.log` 哈希相同，计为同一轮归档。开发侧独立目录保留 8/8、15/15 和完整动效结果。 [独立证据根](<E:/Codex存储/KEI-Fabric-audits/s2-b/s3-portal-api/s3-close/readability-layout/candidate-04/independent-deepseek-c04>) · [开发自检](<E:/Codex存储/KEI-Fabric-audits/s2-b/s3-portal-api/s3-close/readability-layout/candidate-04/full-suite-dev>)

| 发现 | 裁定 | 依据 |
| --- | --- | --- |
| D-01 推页采样 | **【采纳】** 为独立全量阻塞，原因 **【待验证】** | `motion.spec.ts:59` 的首个前向切换在 `:79` 只取得两个中段帧。终轮 `paper-turn-frames.json` 中段 `progress≈0.7711/0.8360`，取样帧均为 470ms、遮罩间隙 0、不透明、位移约 82px。断言在帧数处中止，反向和移动端后续步骤没有运行。开发成功轮含双向及 390px 测量，03→04 的该测试及 `PaperTurn.tsx` 均未变。帧原件确认取样缺口，原因仍可能涉及首次切换的实际掉帧。候选 03 对此延后的依据还包括其独立 14/14 成功轮。候选 04 四轮实测均未退出 0，不能沿用该处置记作通过。 |
| D-02 对照题追加超时 | **【延后】** 至 S4.0 | 前三轮通过见报告，留存的第 3 轮为 8.5s，终轮 `case-workflow.spec.ts:167` 在禁用的 `textarea` 等待，随后该节点卸载。终轮之前的成功轮已通过对照题追加、快照和刷新，终轮之后未见复跑原件。`RetestResults.tsx:58,88,206–213` 先刷新再关闭前一个编辑器，`locator.press('Enter')` 不会等下一按钮启用，符合日志呈现的竞争时序。可以随 S4.0 明确等待前一编辑器关闭并确认新编辑器题目。后续独立全量成功仍需该用例通过。 [Playwright 动作等待](https://playwright.dev/docs/actionability) |
| D-03 `Quality.tsx:44` | **【驳回】** 为候选缺陷 | 1 条 `no-useless-escape` 警告确实存在。同一正则在全阶段差异中是上下文行，lint 为 0 error。按既有警告记录。 |
| D-04 CDP 视口 | **【采纳】** 为验收取证问题 | `a5/a6/a7` 的原始宽度和实际布局支持当前截图存在视口不一致。页面跳转后校对真实窗口、文档视口与图像尺寸，再保存桌面结论。现有证据未确定视口变化发生于哪次浏览器操作。 |

原生报告的 390×844 度量及 Tab 焦点记录与 `c04-e1/e2` 的 390px 全页图相容。原生 run1 日志有认证 401、比较拒绝 403 及恢复 200，终轮 `c2` 是注入的 403/404 错误状态。真实跨项目 404 的可重放断言见同候选独立 `case-workflow.spec.ts:211–236` 与 `experiment-comparison.spec.ts:153–175`。原生归档缺少对应的跨项目操作者说明，补证时一并关联该次原生权限证据。成功业务请求按原始日志分别为诊断 202、登记/建立复测 201、判断/追加/读回 200。原生 `pageerror` 和控制台结论按 DeepSeek 记录，原始 Uvicorn 日志能确认服务端请求，Orca 未保留此派发的可读完整 transcript。两套原生与实际留存的独立运行 `postflight.json` 均为 PostgreSQL 停止、Web 停止、隔离数据清理三项 true。 [停机回执](<E:/Codex存储/KEI-Fabric-audits/s2-b/s3-portal-api/s3-close/readability-layout/candidate-04/independent-deepseek-c04/native-browser-2/postflight.json>)

## Standards 轴裁定

**【采纳】Standards `passed`。** 旧 lint 告警按 D-03 处理。`judge_case` 104 字符【驳回】为硬违规，当前 ruff 配置记录目标 100 字符，规则未启用 E501。新增迁移用例复用 `submit_body`，前端标题补修直接使用当前查询状态。下表沿用 04 原报告编号。

| 项 | 裁定 | 依据 |
| --- | --- | --- |
| J1 项目权限谓词 | **【延后】** | `projects.py:172` 集中成员授权，调用处分用 `exists` 或子查询。随权限模型演进评估共用谓词。 |
| J2 `issues.py` 职责 | **【延后】** | 登记、复测、判断围绕同一问题生命周期与事务。发布治理扩展时再核对职责。 |
| J3 技术记录折叠 | **【延后】** | 复用 `details` 原生交互和 CSS，条目内容及数据源各异。随折叠结构增长整理公共约定。 |
| J4 浏览器夹具重复 | **【延后】** | 新用例有实际套件、实验、结果、Worker 和问题单搭建样板。业务断言独立，随稳定性治理评估最小共享夹具。 |
| J5 `normalizeDisplayLabel` 导出 | **【驳回】** | 单测直接验证规范化，并与消歧规则组合。没有扩出业务接口。 |
| J6 `Literal` 双字段 | **【驳回】** | `evidence_status` 为记录可读性，`finding` 为定位结论，受限值已由模型校验。 |
| J7 着色与文案耦合 | **【延后】** | `shared.tsx` 按中文状态取色，`Quality.tsx` 按响应文案分派提示。当前失败、冲突和恢复有实测，随稳定状态键与错误码治理。 |
| J8 `require_output_target` | **【驳回】** | 集中校验冻结实验的目标版本、题号，保存输出和证据路径都复用。 |
| J9 Worker 命名 | **【驳回】** | `execute_diagnosis_once` 与 `execute_once` 对应一次诊断与一次队列消费，具体队列入口有可查实现。历史优先级观察仍可随队列调度评估。 |
| J10 `_retest_view` 投影 | **【驳回】** | 聚合诊断、冻结实验和复测行是该函数职责，支撑最新结果与保存判断两种视图。 |
| J11 `AttemptReference` 构造 | **【驳回】** | 具体尝试的五个字段已经封装，API 两处负责构造并传入读写逻辑。 |
| J12 迁移链测试组织 | **【延后】** | 同库对比 0003 至 head 需要连续执行，已有 `_check_*` 分节，随迁移覆盖增长评估组织方式。 |

## Spec 轴裁定

**【采纳】Spec `passed` 的 19 项实现覆盖。** 按原报告逐项交叉核对固定规格与取证位置，未重复执行双轴。S3.4 四项沿用已审原型的行为与本轮源码核对。S3.5 的流程覆盖与 `full-suite` 的出口状态分别记录。

| 小阶段 | 原报告必测 ID | 本轮对照 |
| --- | --- | --- |
| S3.1 | `attempt-scope`、`evidence-readback`、`portal-evidence` | 已存在尝试绑定、幂等与拒绝、缺失及损坏保持原判、证据失败重试都有对应断言。 |
| S3.2 | `diagnosis-scope`、`evidence-grounding`、`bounded-verification`、`upgrade-and-worker` | 诊断快照、0/1 次预算、Worker 领取与存量升级有覆盖，新增的正式普通运行回读已核。 |
| S3.3 | `issue-origin`、`retest-binding`、`retest-decision`、`upgrade-regression` | 登记幂等、修复版本、对照题边界、不可改写的判断快照及升级回读都有正式 API 实测。 |
| S3.4 | `prototype-origin`、`prototype-retest`、`prototype-decision`、`prototype-recovery` | 冻结原型保留样例、登记重试、两题选择、判断和响应式状态，沿用已确认原型。 |
| S3.5 | `portal-issue`、`portal-retest`、`portal-decision`、`portal-regression` | 独立 Playwright 成功用例与原生正向闭环支持业务功能，剩余的独立全量出口和 1440×900 原生证据见交审条件。 |

历史五项判断沿用 **【驳回】**。S2 规格仍存于工作区，哈希 `3e0272e21cd0c656d2720a198cd5fb2033e283150b79cf282db9f1394e5fef39`，差异中的缺席来自阶段快照过滤。对照题的修复前基线为原 candidate，API 支持 0 次复验且 Portal 固定一次受控复验。可读记录和证据不足可同时成立。协作及首页文案有独立授权和基线，03→04 的清单仅含指定六个文件。历史 N2 的 `adoptable` 由同候选 Playwright 完成，原生执行 `hold`。N3 的 Escape 回焦有同候选 Playwright 断言，原生报告记录的是 Tab 和可见焦点。Docker 与 Kubernetes 矩阵按 S5 路线保留。 [路线图](../../../roadmap.md)

| 发现 | 裁定 | 依据 |
| --- | --- | --- |
| S-01 U+00A0 | **【延后】** 至 S4.0 | 实际函数内存探针确认题面中间的 U+00A0 与普通空格仍得不同标签而可视觉相似。末端 `trim()` 还会去掉首尾 NBSP，所以准确描述是「折叠 HTML ASCII 字符集合，再按 JS `trim()` 去首尾」。此边界不影响原 #3 约定的 ASCII 折叠用例，提交值仍与原 ID 对应。 [ASCII 折叠定义](https://infra.spec.whatwg.org/#strip-and-collapse-ascii-whitespace) |
| S-02 新消歧用例超时预算 | **【延后】** 至 S4.0 | `case-workflow.spec.ts:240` 采用默认 30s，前置有 10 次输出写入和上限 15s 的 Worker。留存独立轮为 3.1s 与 3.2s，均通过。D-02 发生在另一个已设 55s 的用例，现有失败无法证明新用例超时。与 D-02、J4 一起评估步骤等待和预算。 |

## 延后项与工作区核对

S4.0 记录 D-02、S-01、S-02 和 J1/J2/J3/J4/J7/J12，包括追加编辑器等待、选项 Unicode 判重、浏览器用例预算及重复夹具、权限谓词、问题模块职责、技术记录折叠、稳定错误码与迁移链测试组织。D-01 的独立通过证据与 D-04 的桌面补证属于本阶段交审条件。动效测试可沿用当前用例中已用的 Web Animations 定点检查做稳定性定位，保留对真实动作与浏览器表现的验证。 [Playwright 测试工具](https://github.com/microsoft/playwright)

协作入口返回 `passed revision=95`，候选摘要与投影一致。账本为 `awaiting_glm`，独立结论及技术复核字段由主控按验收记录处理。本任务的唯一写入为本报告。
