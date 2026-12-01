# S3 候选 05 Codex 技术复核

**PASS。** 同一冻结候选上的原生补证闭合了反向推页、键盘闭环、F5 文档重载和控制台取证。结合初轮独立 PostgreSQL 8/8、Playwright 15/15、原生双视口和 D-01/D-02 代码复核，采纳 Standards `passed`（0 项违规）及 Spec `passed`（22/22，含 `s3-close` 三项）。 [固定规格](../spec.md) · [候选 05 交接](../handoff-readability-layout-candidate-05.md) · [DeepSeek 原生补证](s3-close-candidate-05-native-supplement.md)

## 候选、身份与基线

| 核验项 | 实测 |
| --- | --- |
| 工作区 | `dev`，HEAD `e9f9336e28f48e7485baeb99d826cffd80f83c3f`，协作入口与复核结束时均为 `passed revision=97`。当前 S3 为 `awaiting_glm`。 |
| 候选 05 | 工作区与冻结 `source` 各复算 140 项 SHA-256 和字节数，均无缺失或不符。仓库清单与冻结清单 SHA-256 均为 `2876d5a4de5a36b882446f73787b6806e7a613846b7d0402ac7d57d32288f34a`。 |
| 候选 04 → 05 | 04 冻结 `source` 140 项哈希和字节数相符。04 清单 SHA-256 `ca28caeca61c9101e390e7ea19a764a43f3c029e3df1a34c194053135ab9e237` 与处置单相符。两份清单同名成员 140 项，138 项完全一致，2 项内容更新，增删均为 0。从两份冻结源码重建的差异与存档逐行一致。 |
| 审查索引 | `review-scope.json` 的两项补修前后哈希均相符。04→05 的 2 个差异块摘要为 `51e9bde648576513feb1aebb056e70d70defa6f8ebbfa5e68c7a391ff2e4bc12`。S2→05 的 50 个差异块摘要为 `463deda76b81dd4fb11e5fa967a5952764dc9bc08649260a45556d5124c0ce7d`。6 份固定规格摘要均相符。 |
| 首轮技术复核 | Codex `gpt-6.2-sol`，`max`，会话 `01a232cc-6bbe-7661-a804-38b3d8379b94`，轮次 `01a232cc-85bb-7ee3-8c10-cf2f97ce3d6a`，Orca 派发 `ctx_3273a94b7d27`。初版裁定 `NEED_FIX` 的报告 SHA-256 为 `06519312fafcd70968f6186c88fc5a2da33cf3d0f162185a19ad8f9b995d44c0`。 |
| 补证复核 | Codex `gpt-6.2-sol`，`max`，会话 `01a232cc-6bbe-7661-a804-38b3d8379b94`，轮次 `01a2330a-426c-74b1-b8c0-400584f50ffa`，Orca 任务 `task_53b67ea8e837`、派发 `ctx_70b43d34b17f`、终端 `term_a222a657c159297da53f778d6e1e29bf`。会话与轮次经 Codex 原生 `session_meta`、`task_started`、`turn_context` 核对。 |
| DeepSeek 身份 | 两个 DSH 原生会话的会话头均指向本工作区，`model/selection` 与实际请求头均为 `deepseek-v4.1-flash`（`xhigh`）。全量派发 `ctx_c8ab0f1cca3e`，双轴派发 `ctx_bfd2ed169254`，替代授权及原 GLM 阻塞文件摘要与授权单相符。 |

[冻结清单](../evidence/s3-close-candidate-05.json) · [候选 04 复核](s3-close-candidate-04-codex-review.md) · [候选 04 处置](../evidence/s3-close-candidate-04-disposition.json) · [审查索引](<E:/Codex存储/KEI-Fabric-audits/s2-b/s3-portal-api/s3-close/readability-layout/candidate-05/comparison/review-scope.json>) · [04→05 差异](<E:/Codex存储/KEI-Fabric-audits/s2-b/s3-portal-api/s3-close/readability-layout/candidate-05/comparison/candidate-04-to-05.diff>) · [DeepSeek 授权](../test-assignment-s3-deepseek-candidate-05.json)

| 原始报告 | DSH 会话 | 复算 SHA-256 |
| --- | --- | --- |
| [独立实测](s3-close-candidate-05-test-report.md) | `b74a5867-14b4-48d2-bf6a-0c20712221d7` | `8923050ef6b3152554d83dd5dc7e1d22397c0dc5b32eee30f0dc55eaa33f3b6b` |
| [Standards](s3-close-candidate-05-standards.md) | `c8c89c87-032f-4c74-9c83-38e35c37dd33` | `2c1cbe04814d6c5a4d69bf694001819d8bafd3d6237ec7e98961d2b313cdcde7` |
| [Spec](s3-close-candidate-05-spec.md) | `c8c89c87-032f-4c74-9c83-38e35c37dd33` | `362f1a0c1556487248146cf005e7bdb1cd6135f7186f6158e9cc5b752a7561b2` |
| [原生补证](s3-close-candidate-05-native-supplement.md) | `ea9dba78-9d90-4c78-932c-67e150e5533d` | `b03ef44befee582ca0ff7c2120d66e3706645c59f02bcfbcf9248e898e3645c5` |

本报告整文件 SHA-256 和落盘后协作检查结果随 Orca 回执提供。

## 两处补修

| 项 | 裁定与源码依据 |
| --- | --- |
| D-01 共享起点 | `PaperTurn.tsx:104–130` 等待本批全部 `Animation.ready`，取同一个文档时间线值设置各轨道起点。470ms、缓动、前后方向、互补遮罩和出页的 `inert`、`aria-hidden` 继续生效。Web Animations 的就绪条件含首帧渲染准备，本轮实际连续性由帧数据验证。 [源码](../../../../../frontend/src/features/portal/PaperTurn.tsx) · [Web Animations 规范](https://www.w3.org/TR/web-animations-1/#waiting-for-the-associated-effect) |
| D-01 取消、卸载、连点 | `PaperTurn.tsx:75–89,123–146` 的新切换先保存必要画面，再取消旧轨并换数组。完成、卸载及切换为减少动效均走 `finish()`，使旧数组引用失效。迟到的就绪回调首先比对引用，结束回调按 `reveal` 属于当前批次检查。就绪聚合与 `finished` 都已接收取消拒绝，覆盖待执行动画的 `AbortError`。 [源码](../../../../../frontend/src/features/portal/PaperTurn.tsx) · [Web Animations 取消规则](https://www.w3.org/TR/web-animations-1/#canceling-an-animation-section) |
| D-01 暂停、类型与清理 | `PaperTurn.tsx:125–130` 仅在全部轨道为 `running` 时对齐。若测试先暂停并设置 `currentTime = 185`，暂停轨使整批跳过写入。若对齐先执行，随后测试仍可定点暂停。时间线值经 `typeof clock === 'number'` 收窄，时间未就绪时保留浏览器的自动起点。字段、rAF 注册及取消均已移除，前端源码和测试搜索 `startFrame` 为 0。 [动效用例](../../../../../frontend/tests/browser/motion.spec.ts) |
| D-02 等待和键盘 | `RetestResults.tsx:55–61,82–88,160–170,204–213` 保存后等待刷新再关闭编辑器，这期间新入口仍禁用。旧用例超时日志确实记录了禁用的旧 textarea。 `case-workflow.spec.ts:130–152,169–174` 先等入口启用，仍用 Playwright 的真实 `Enter`，再等单实例编辑器的标题可见。逐条点数为 **6 次**打开，3 次经 `answer()`、3 次直接调用，覆盖全部打开动作。原交接及两轴写为 5 次。 [编辑器源码](../../../../../frontend/src/features/portal/RetestResults.tsx) · [浏览器用例](../../../../../frontend/tests/browser/case-workflow.spec.ts) · [候选 04 失败日志](<E:/Codex存储/KEI-Fabric-audits/s2-b/s3-portal-api/s3-close/readability-layout/candidate-04/independent-deepseek-c04/full-suite-final/browser.log>) · [Playwright 动作等待](https://playwright.dev/docs/actionability) |
| D-02 业务断言 | 两份冻结源码的差异只增加入口启用、标题可见及回答可用等待，并复用入口动作。失败重试、幂等、待判断/暂缓/可采纳、采纳禁用、操作者与时间、追加后快照相等、刷新和窄屏断言均原样保留。独立用例 `case-workflow.spec.ts:23` 首轮 8.5s 通过，Playwright 配置为 0 重试。 [浏览器用例](../../../../../frontend/tests/browser/case-workflow.spec.ts) · [Playwright 配置](../../../../../frontend/playwright.config.ts) |

## 静态复跑和全量原始记录

| 项 | 结果 |
| --- | --- |
| Codex 前端复跑 | 在 E 盘核过 140 项摘要的副本执行 `./scripts/frontend.ps1 check`，退出 0。单测 2/2，OpenAPI 类型生成摘要一致，`tsc --noEmit` 与 Vite 构建通过。唯一 lint 告警见下表。 [复跑日志](<E:/Codex存储/KEI-Fabric-audits/s2-b/s3-portal-api/s3-close/readability-layout/candidate-05/codex-review-task-801ca54b2832/frontend-check.log>) |
| Codex 后端复跑 | 在同一副本复跑 Ruff、应用 pytest、钩子预检，分别通过、5 passed / 3 skipped、10/10。钩子入口为工作区已安装的同哈希文件，初次副本缺安装件，补齐后通过。完整入口本轮记 `not run`。`backend.ps1:12–16` 会执行 `test_runtime.py:17–38`，其夹具对临时仓库运行 `git init` 和 `git commit`，与本派单的 Git 写入限制相冲突。DeepSeek 完整入口的原始结果为 0，包含 37/37 协作测试、10/10 钩子和应用 5 passed / 3 skipped。 [Codex 复跑日志](<E:/Codex存储/KEI-Fabric-audits/s2-b/s3-portal-api/s3-close/readability-layout/candidate-05/codex-review-task-801ca54b2832/backend-readonly-rerun.log>) · [DeepSeek 基础检查](<E:/Codex存储/KEI-Fabric-audits/s2-b/s3-portal-api/s3-close/readability-layout/candidate-05/independent-deepseek-c05/checks>) |
| DeepSeek 隔离全量 | DSH `seq 299` 回执同时记录入口退出 0 和作业退出 0。`result.json` 两项为 `passed`，原始 PostgreSQL 18.6 日志为 **8 passed**，独立 Playwright / Edge 为 **15 passed**，`.last-run.json` 无失败。浏览器日志的 Windows 连接重置出现在 Web 服务传输层，该轮用例及停机均正常完成。 [结果文件](<E:/Codex存储/KEI-Fabric-audits/s2-b/s3-portal-api/s3-close/readability-layout/candidate-05/independent-deepseek-c05/full-suite/result.json>) · [PostgreSQL 日志](<E:/Codex存储/KEI-Fabric-audits/s2-b/s3-portal-api/s3-close/readability-layout/candidate-05/independent-deepseek-c05/full-suite/backend-postgresql.log>) · [Playwright 日志](<E:/Codex存储/KEI-Fabric-audits/s2-b/s3-portal-api/s3-close/readability-layout/candidate-05/independent-deepseek-c05/full-suite/browser.log>) |
| 帧数据 | 按 `motion.spec.ts:75–83` 重算，首推页 66 帧、中段 **28**、`first_mid_p=0.11154445512890573`、`max_gap=0`，位移 986.135px。随后前向和反向分别为 87/85 帧、中段 44/42、最大遮罩差各约 0.00005%。`paper-turn-result.json` 另有 390px 前向 88 帧、302px、最大遮罩差约 0.0001%，`errors: []`。 [帧原件](<E:/Codex存储/KEI-Fabric-audits/s2-b/s3-portal-api/s3-close/readability-layout/candidate-05/independent-deepseek-c05/full-suite/browser/motion-470ms-正文推页双向位移，中间帧无叠印/paper-turn-frames.json>) · [汇总原件](<E:/Codex存储/KEI-Fabric-audits/s2-b/s3-portal-api/s3-close/readability-layout/candidate-05/independent-deepseek-c05/full-suite/browser/motion-470ms-正文推页双向位移，中间帧无叠印/paper-turn-result.json>) |
| 停机 | 全量（50597/50598）和原生（51098/51099）的 `postgres_stopped`、`web_stopped`、`isolated_data_removed` 都为 `true`。原生会话有停机标记和完成回执。 [全量回执](<E:/Codex存储/KEI-Fabric-audits/s2-b/s3-portal-api/s3-close/readability-layout/candidate-05/independent-deepseek-c05/full-suite/postflight.json>) · [原生回执](<E:/Codex存储/KEI-Fabric-audits/s2-b/s3-portal-api/s3-close/readability-layout/candidate-05/independent-deepseek-c05/native-1440/postflight.json>) |

## 原生浏览器证据

DSH 实测会话的 `seq 418/425/432` 记录 Chrome 158、真实外窗 1456×995、内容视口 1440×900 和 DPR 1。原生调用未见设备指标覆盖。逐张读取 PNG 的 IHDR 并看图，像素尺寸如下。 `seq` 指原生会话的工具记录序号。 [DSH 实测原生会话](<E:/deepseek-Harness/dsh-home/sessions/--E-~901A~7528Agent~5DE5~4F5C~533A-projects-~8BC4~6D4B~96C6~4E2D~53F0--/b74a5867-14b4-48d2-bf6a-0c20712221d7/session.v4.jsonl.zstd>) · [原生截图目录](<E:/Codex存储/KEI-Fabric-audits/s2-b/s3-portal-api/s3-close/readability-layout/candidate-05/independent-deepseek-c05/native-1440>)

| 截图 | PNG 实际像素 | 画面和原始记录 |
| --- | --- | --- |
| `c05-turn-quality-1440.png` | 1440×900 | 答题结果四行和单题详情并列。 |
| `c05-turn-schema-1440.png` | 1440×900 | 字段表与 Schema 封面到位。`seq 467` 记录前向推页中段 44 帧，最大遮罩差约 0.00005%，观察片段异常数组为空。 |
| `c05-a5-decision-1440.png` | 1440×900 | 人工「可采纳」已记录。左侧快照保存原错题修复后尝试 1、依据、操作者和时间，右侧显示原始证据。 |
| `c05-a6-append-1440.png` | 1440×900 | 左侧快照仍为尝试 1，最新尝试表为尝试 2，右侧原始证据保留。 |
| `c05-a7-reload-1440.png` | 1440×900 | 刷新后保存的依据、操作者、时间、快照表及最新尝试并存。`seq 875/909` 记录列宽 578.781px、445.219px，最终截取时 `scrollY=483`。 |
| `c05-b-still-failing-1440.png` | 1440×900 | `profit` 两版均为错误答案，「仍未通过」为红褐感叹号和浅红底。颜色由 `status fail` 规则及截图相互印证。 |
| `c05-c-cross-project-404-1440.png` | 1440×900 | 拒绝提示和重试入口清楚可见。原生 Uvicorn 第 141、144 行均为跨项目比较 API 的 404。 |
| `c05-d-narrow-390.png` | 390×844 | 同源 iframe 内工作流采用单栏，`seq 1129` 记录内宽 390、内高 844、根节点滚动宽 375。 |

Uvicorn 第 92–114 行确认诊断 202，登记和建立复测各 201，两题保存、判断与追加各 200。第 115–126 行记录重载后文档、工作流和复测比较重新读取成功。页面重载由原生 `seq 868` 的 `page.reload()` 触发，可采纳持久化结论。 [原生服务日志](<E:/Codex存储/KEI-Fabric-audits/s2-b/s3-portal-api/s3-close/readability-layout/candidate-05/independent-deepseek-c05/native-1440/uvicorn.log>)

| 原报告的说明 | 裁定 |
| --- | --- |
| 516px 窗口下限与同源 iframe | **采纳。** `seq 1080/1108` 请求 390px 后真实窗口宽仍为 516px。`seq 1122/1129` 的 iframe 度量及截图支持根节点无横向滚动。独立 Playwright `case-workflow.spec.ts:80,197–205` 另有顶层 390×844 用例，实测业务路径和根节点宽度，390px 的布局证据成立。 |
| Basic 凭据挑战 | **采纳鉴权与恢复的实际观察。** 原生有匿名入口的 401 和业务请求的 403，注入正确的夹具凭据后，`seq 766/787/815` 确实点击页面的重试按钮并成功。代码中 401 才附 Basic 挑战头，403 是 API 拒绝，请求中缺有效凭据的具体浏览器原因未定；成功码按上文原始日志计。 [鉴权实现](../../../../../backend/src/kei_hub/api/projects.py) |
| 既有 oxlint 告警 | **采纳。** `Quality.tsx:44:35` 的 `no-useless-escape` 在 04→05 未改动。DeepSeek 记录 1 warning / 0 error，Codex 同样复现一条。 |
| A7 滚动取景 | **采纳。** 原生记录文档高 1383px，最终取景纵向滚动 483px。早期同名截图在 DSH `seq 877` 有独立读图附件，归档目录的同名 PNG 与 `seq 911` 的最终附件摘要一致。当前截图足以读清两张表和右侧证据。 |

## 同候选原生补证

补证会话 `ea9dba78-9d90-4c78-932c-67e150e5533d` 的原生会话头指向本工作区，模型选择和实际请求头为 `deepseek-v4.1-flash`（`xhigh`），任务 `task_f32ab2c3a862`、派发 `ctx_480b051f2137`。该会话 `seq 22/1524/1559` 前后均为 `passed revision=97`。本轮重算清单和工作区全部 140 项，摘要与字节数均相符。DSH 启动浏览器后，留存驱动连接其 CDP 端点并设置真实窗口。 [DSH 补证原生会话](<E:/deepseek-Harness/dsh-home/sessions/--E-~901A~7528Agent~5DE5~4F5C~533A-projects-~8BC4~6D4B~96C6~4E2D~53F0--/ea9dba78-9d90-4c78-932c-67e150e5533d/session.v4.jsonl.zstd>) · [完整取证目录](<E:/Codex存储/KEI-Fabric-audits/s2-b/s3-portal-api/s3-close/readability-layout/candidate-05/independent-deepseek-c05/native-supplement>)

| 待补项 | 补证复核 |
| --- | --- |
| 原生反向推页 | **闭合。** DSH `seq 1504` 对应 `step4-console.mjs:25–45`，起始页加载后由 Portal 标签的页内点击完成 `quality → schema → quality`。对 87 帧反向原始数据重算，63 帧在 0.02–0.98 区间，按 `motion.spec.ts` 的 0.08–0.92 区间仍有 44 帧。各帧时长 470ms、方向 `back`、画面不透明。最大遮罩缝隙 0.0001%，低于项目用例的 0.002% 门槛。全程位移 202px 对应实际舞台宽 1262px 的 16%。返回时路径、标题和无横向滚动的度量相符。 [反向原始帧](<E:/Codex存储/KEI-Fabric-audits/s2-b/s3-portal-api/s3-close/readability-layout/candidate-05/independent-deepseek-c05/native-supplement/reverse-turn.json>) · [取证脚本](<E:/Codex存储/KEI-Fabric-audits/s2-b/s3-portal-api/s3-close/readability-layout/candidate-05/independent-deepseek-c05/native-supplement/step4-console.mjs>) |
| 原生键盘与 F5 | **闭合。** DSH `seq 1467` 的同一 CDP 目标以 `Input.dispatchKeyEvent` 发送 Tab、Escape、Enter 和 F5。Tab 焦点可见，Escape 关闭抽屉，Enter 打开工作流并推进诊断、登记、复测、判断与追加。鼠标用于重新打开抽屉，部分表单用脚本定焦并以 CDP 输入文字，业务提交由 Enter 触发。Uvicorn 第 20–44 行对应诊断 202、两次创建 201、两题保存、判断、追加和刷新回读 200。F5 后 `timeOrigin` 从 1796152306667.5 变为 1796152326896.7，页面标记被清除，`navigation.type=reload`。重载后快照、最新尝试、判断依据、操作者和时间均可读。`seq 1504` 在同一夹具再次按 F5，三项重载指标一致。 [键盘原始记录](<E:/Codex存储/KEI-Fabric-audits/s2-b/s3-portal-api/s3-close/readability-layout/candidate-05/independent-deepseek-c05/native-supplement/keyboard-events.json>) · [业务服务日志](<E:/Codex存储/KEI-Fabric-audits/s2-b/s3-portal-api/s3-close/readability-layout/candidate-05/independent-deepseek-c05/native-supplement/uvicorn.log>) · [第二次 F5 记录](<E:/Codex存储/KEI-Fabric-audits/s2-b/s3-portal-api/s3-close/readability-layout/candidate-05/independent-deepseek-c05/native-supplement/turn-f5-summary.json>) |
| 控制台与异常 | **闭合。** `step3-keyboard.mjs:9–22,275–307` 在首次业务导航前为目标开启 Runtime 和 Log，采集持续至 F5 后。`step4-console.mjs` 另一个 CDP 连接记录双向推页及第二次 F5。复算两份 NDJSON 与 `seq 1515` 汇总完全一致，共 11 条浏览器 `console.info` 阶段标记（5+6 条），`Runtime.exceptionThrown` 和 `Log.entryAdded` 均为 0。在该次正常闭环检查中使用已认证夹具身份，初轮的匿名和跨项目证据仍适用。 [闭环原始记录](<E:/Codex存储/KEI-Fabric-audits/s2-b/s3-portal-api/s3-close/readability-layout/candidate-05/independent-deepseek-c05/native-supplement/console-events.ndjson>) · [反向与 F5 原始记录](<E:/Codex存储/KEI-Fabric-audits/s2-b/s3-portal-api/s3-close/readability-layout/candidate-05/independent-deepseek-c05/native-supplement/console-events-all.ndjson>) · [事件汇总](<E:/Codex存储/KEI-Fabric-audits/s2-b/s3-portal-api/s3-close/readability-layout/candidate-05/independent-deepseek-c05/native-supplement/console-and-errors.json>) |
| 视口与停机 | `Browser.setWindowBounds` 外窗 1456×995，页内 1440×900、DPR 1。逐张看图和读取 PNG IHDR，三图均为 1440×900，并与 DSH 的同名附件摘要一致。反向图回到答题结果，Tab 图显示「跳到工作区」焦点环，F5 图可见判断快照与右侧证据；第二张结果表位于首屏下方，由重载后 DOM 原件核实。`seq 1524` 回执确认 PostgreSQL、Web 停止及隔离数据清理三项均为 `true`。 [反向截图](<E:/Codex存储/KEI-Fabric-audits/s2-b/s3-portal-api/s3-close/readability-layout/candidate-05/independent-deepseek-c05/native-supplement/c05-sup-turn-back-quality-1440.png>) · [Tab 截图](<E:/Codex存储/KEI-Fabric-audits/s2-b/s3-portal-api/s3-close/readability-layout/candidate-05/independent-deepseek-c05/native-supplement/c05-sup-kbd-tab-focus-1440.png>) · [F5 截图](<E:/Codex存储/KEI-Fabric-audits/s2-b/s3-portal-api/s3-close/readability-layout/candidate-05/independent-deepseek-c05/native-supplement/c05-sup-kbd-f5-reload-1440.png>) · [停机回执](<E:/Codex存储/KEI-Fabric-audits/s2-b/s3-portal-api/s3-close/readability-layout/candidate-05/independent-deepseek-c05/native-supplement/postflight.json>) |

| 补证原件 | 复算 SHA-256 |
| --- | --- |
| `reverse-turn.json` | `9d8813b4c2fcfcc9a8fff5120f4e2690fa130febad0b8a44b72b0d022c7c5d70` |
| `keyboard-events.json` | `5bd84070c023bd125b7f55b64c31980034d1ad6bd0f09e6d1d26063f9fcdfe62` |
| `console-and-errors.json` | `547fd6ca966fdff0dcf32c9d12dad98066943a71d82ca64180272e27d8044dcf` |

## 双轴最终裁定

| 项 | 技术复核 |
| --- | --- |
| Standards | **采纳 `passed`、0 项明确违规。** DSH 双轴会话 `seq 235` 写出 Standards，`seq 251–261` 加载六份规格，`seq 409` 写出 Spec，符合派单的顺序逻辑分开审查。告警与代码结论可以复核。后端统计按应用 pytest 5/3、协作 unittest 37/37、钩子 unittest 10/10 分别读。 [Standards](s3-close-candidate-05-standards.md) · [DSH 双轴原生会话](<E:/deepseek-Harness/dsh-home/sessions/--E-~901A~7528Agent~5DE5~4F5C~533A-projects-~8BC4~6D4B~96C6~4E2D~53F0--/c8c89c87-032f-4c74-9c83-38e35c37dd33/session.v4.jsonl.zstd>) |
| Spec 的实现覆盖 | **采纳 19 项小阶段实现覆盖。** S3.1 的尝试绑定和证据回读对应 PostgreSQL 测试与证据抽屉用例。S3.2 的迁移、快照及 0/1 次预算对应 PostgreSQL 诊断用例，`run_worker.py:16–24` 实际先领普通运行，队列无任务时才处理诊断，修正原报告的次序描述。S3.3 的登记、复测、不可变判断对应 PostgreSQL 与 Portal 实测。S3.4 对应已人工确认的原型。S3.5 的闭环、回读、权限和失败恢复对应三条 case-workflow 和独立比较回归。 [Spec 报告](s3-close-candidate-05-spec.md) · [PostgreSQL 测试](../../../../../backend/tests/test_experiment_comparison.py) · [已确认的原型](../../../../../frontend/prototypes/s3-retest.html) |
| Spec 的整阶段覆盖 | **采纳 `passed`、22/22。** 在 19 项小阶段实现覆盖之外，`full-suite` 由首轮全量、原生双视口和本轮补证共同闭合。`standards-review` 和 `spec-review` 均有同一冻结差异、原始报告与独立执行身份，`s3-close` 三项全部通过。 [S3 整阶段规格](../spec.md) |

## S4.0 延后登记

| 来源编号 | 本轮复核状态 |
| --- | --- |
| D-02 | 04 原报告曾延后，04 处置单随后将该竞争时序确认进入本轮补修。候选 05 的代码及独立用例已闭合。 |
| S-01 / S-02 | 保留 U+00A0 显示名消歧边界和新增浏览器消歧用例的预算治理。 |
| J1 / J2 / J3 | 保留权限谓词复用、问题模块职责、技术记录折叠。 |
| J4 / J7 / J12 | 保留浏览器夹具复用、稳定状态键及错误码、迁移链测试组织。 |

候选 04 的原生桌面视口取证缺口已闭合。S4.0 项均可追溯到原报告，S5 的 Docker 与 Kubernetes 最终实测按既定路线。 [候选 04 延后登记](s3-close-candidate-04-codex-review.md#延后项与工作区核对) · [候选 04 处置](../evidence/s3-close-candidate-04-disposition.json) · [路线图](../../../roadmap.md)
