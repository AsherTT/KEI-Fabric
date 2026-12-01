# S3 候选 05 原生补证（DeepSeek 独立测试）

**结论：** 两项原生取证缺口均已闭合。补证项 A 用 Portal 标签点击完成 `quality → schema → quality`，反向推页由页面内点击触发（`direction: "back"`，87 帧，63 个中间帧，位移 202px，470ms，无掩码缝隙），全程未调用 `Page.navigate` / `goto`。补证项 B 用 CDP `Input.dispatchKeyEvent` 实按 `Tab`、`Escape`、`Enter` 与 `F5`，跑完 `s2-comparison` 完整闭环，并在同一持续采集的会话中记录 `Runtime.consoleAPICalled`、`Runtime.exceptionThrown` 与 `Log.entryAdded`：**零未捕获异常**。夹具三项停机回执全为 `true`，前后 `collaboration.ps1 check` 均为 `passed revision=97`，候选清单 SHA-256 未变。

## 1. 执行身份

| 项 | 值 |
| --- | --- |
| 实际模型 | `deepseek-v4.1-flash`（推理强度 `xhigh`） |
| DSH `session_id` | `ea9dba78-9d90-4c78-932c-67e150e5533d` |
| DSH 原生会话日志 | `E:\deepseek-Harness\dsh-home\sessions\--E-~901A~7528Agent~5DE5~4F5C~533A-projects-~8BC4~6D4B~96C6~4E2D~53F0--\ea9dba78-9d90-4c78-932c-67e150e5533d\session.v4.jsonl.zstd` |
| Orca 终端 | `term_0ef4435e-a1fe-4f26-b9a4-e88f31b147ae` |
| Orca 任务 / 派发 | `task_f32ab2c3a862` / `ctx_480b051f2137` |
| 候选 | `s3-close-candidate-05`，`revision=97` |
| 清单 SHA-256 | `2876d5a4de5a36b882446f73787b6806e7a613846b7d0402ac7d57d32288f34a`（补证前后一致） |

## 2. 前置与后置核对

| 阶段 | `collaboration.ps1 check` | 清单 SHA-256 |
| --- | --- | --- |
| 补证前 | `passed revision=97; 候选及投影一致；不授予 Git 权限` | `2876D5A4…88F34A` |
| 补证后 | `passed revision=97; 候选及投影一致；不授予 Git 权限` | `2876D5A4…88F34A` |

工作区全程只读：未修改产品代码、测试、脚本、`spec.md`、`docs/collaboration/state.json`，未执行任何 Git 写操作。仓库内唯一新增文件即本报告。

## 3. 视口与设备

- 连接 CDP 后、任何业务导航之前，用 `Browser.setWindowBounds` 把真实窗口设为 `1456×995`；实测 `window.outerWidth = 1456`、`outerHeight = 995`、`innerWidth = 1440`、`innerHeight = 900`、`devicePixelRatio = 1`。
- **全程未调用 `Emulation.setDeviceMetricsOverride`**；页面仅启用 `Emulation.setFocusEmulationEnabled`（焦点模拟，不改视口）。
- 三张 PNG 的 IHDR 实测均为 `1440×900`（见下表）。

## 4. 补证项 A：原生反向推页

路线 `/portal/finance/quality → /portal/finance/schema → /portal/finance/quality`。前向由点击 `.tabbar a[href$="/schema"]` 触发；**反向由点击 `.tabbar a[href$="/quality"]` 触发**，反向这一步没有 `Page.navigate`、没有 `goto`、没有 `history.back()`，仅靠 Portal 标签的真实点击走 `PaperTurn` 的 `order` 递减分支。

逐帧采样 `.turn-stage[data-travel]`（读取 `getComputedStyle` 的 `clip-path`、`transform`、`opacity` 与动画 `progress`）：

| 方向 | 帧数 | 中间帧 | `first_mid_p` | `last_mid_p` | `maxGap` | `travelPx` | 掩码缝隙 | 时长 | 不透明 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| `forward` | 87 | 63 | 0.0225 | 0.9776 | 6.0 ms | 1262 | 0.0001% | 470 ms | 是 |
| `back` | 87 | 63 | 0.0225 | 0.9776 | 7.8 ms | 202 | 0.0001% | 470 ms | 是 |

反向位移 202px ≈ 舞台宽 1440px × 0.14，与 `PaperTurn.tsx:96–98` 的 `parallax = round(width * .16)` 及反向 `entryX = -parallax` 一致；正向 1262px 为整幅换页位移。两方向各 63 个中间帧，掩码缝隙 0.0001%（远低于 0.2% 阈值），说明中间帧无叠印、无空白。

反向完成后 URL 回到 `/portal/finance/quality`，`h1` 为「财报问答评测集」，`documentElement.scrollWidth = 1425 ≤ innerWidth = 1440`，`main` 内无横向溢出元素，`data-travel` 已移除（动效收尾干净）。

- 采样与摘要：`native-supplement\reverse-turn.json`，SHA-256 `9D8813B4C2FCFCC9A8FFF5120F4E2690FA130FEBAD0B8A44B72B0D022C7C5D70`
- 截图：`native-supplement\c05-sup-turn-back-quality-1440.png`，`1440×900`，SHA-256 `127BAC3FBEE6B2B3B8958E42E942E1B92DBD1260624A426AA694D59EDAC9D75F`
- 看图结论：反向推页结束后是完整的「财报问答评测集」答题结果页——标题、四张指标卡、四行逐题对比、右栏「单题详情 income」全部对齐，没有残留的 schema 页、没有半透明叠印、没有错位或空白带。

## 5. 补证项 B：原生键盘与实按 F5

同一持续采集的 `1440×900` 真实窗口中，带夹具 Basic 凭据，覆盖 `s2-comparison` 完整闭环。所有按键均走 CDP `Input.dispatchKeyEvent`（`rawKeyDown` + `keyUp`，`Enter` 附 `char`），未使用 `page.reload()`、未用脚本 `click()` 代替键盘推进。

### 5.1 键盘事件序列（`keyboard-events.json`）

| 步骤 | 键 | 触发前 | 触发后 |
| --- | --- | --- | --- |
| `tab` | `Tab` | `BODY` 无焦点，抽屉打开 | `A.skip`「跳到工作区」，`:focus-visible` 为真，焦点环可见 |
| `escape` | `Escape` | `A.skip`，抽屉打开，URL `…/quality/income` | 抽屉消失，URL `…/quality/_closed`，焦点回到表格链接 |
| `reopen-detail` | 真实鼠标点击首行链接 | — | URL 回 `…/quality/income`，抽屉重新打开 |
| `enter-repair-link` | `Enter` | 经 7 次 `Tab` 聚焦「找原因并复测」链接 | 进入 `?repair=1`，`h1` 为「找原因并复测」 |
| `enter-start-cause` | `Enter` | 聚焦「开始找原因」 | 提交诊断，轮询后进入「登记问题」 |
| `enter-register-issue` | `Enter` | `select[name=assignee]` 用 `ArrowDown` 选 `repair-owner`，聚焦「登记问题」 | 进入「建立复测」 |
| `enter-establish-retest` | `Enter` | 修复版本 `v3`、对照题 `citation` 均用 `ArrowDown` 选定 | 进入「发布判断」，出现「两题复测结果」 |
| `fill-wrong-1` | `Enter` | 原错题填 `120 万元` | 保存成功，状态「待判断」 |
| `fill-control-timeout` | `Enter` | 对照题结果类型切到「超时」 | 表格出现「超时」 |
| `fill-control-answer` | `Enter` | 对照题填 `财务摘要第 2 页`，勾选「回答引用了原文」，选「隔离财务摘要 · 第 2 页」 | 状态转为「可采纳」 |
| `record-decision` | `Enter` | 判断选「可采纳」，依据填「冻结金额和来源页码均已核对」 | 标题变「判断已记录」 |
| `append-attempt-2` | `Enter` | 为原错题追加结果填 `210 万元` | 出现「最新尝试」表，原错题为「尝试 2」 |
| `f5-reload` | `F5` | 见 5.2 | 见 5.2 |

### 5.2 实按 F5 的文档级重载佐证

按键参数为 `key: "F5"`、`code: "F5"`、`windowsVirtualKeyCode: 116`、`nativeVirtualKeyCode: 116`。

| 观察点 | 触发前 | 触发后 |
| --- | --- | --- |
| `performance.timeOrigin` | `1796152306667.5` | `1796152326896.7` |
| `window.__beforeF5` | `true`（脚本刚写入） | `undefined`（`?? null` 读为 `null`） |
| `performance.getEntriesByType('navigation')[0].type` | — | `reload` |

时间原点改变 + 页面级标记被清除 + 导航类型为 `reload`，三者同时成立，证明发生了真实的文档级 F5 重载，而非 SPA 内部状态刷新。

刷新后核对（`1440×900` 双栏）：

- 「作出判断时的两题结果」表保留：原错题 income 修复前 210 万元 / 未通过 / 尝试 1，修复后 120 万元 / 通过 / 尝试 1；对照题 citation 修复前 财务摘要第 2 页 / 通过 / 尝试 1，修复后 财务摘要第 2 页 / 通过 / 尝试 2。
- 「最新尝试」表出现：原错题 income 尝试 2（210 万元 / 未通过），对照题 citation 尝试 2（通过，附「隔离财务摘要 · 第 2 页」）。
- 右栏「原始证据」完整：本期收入是多少、评测集「财报问答 · 退化问题复测」、预期回答 120 万元、改动前回答 1,200,000 元（通过 / 尝试 1）、查找原因时的回答 210 万元（未通过 / 尝试 1）、原文引用、改动后的运行过程 · 第 1 次、查找原因的记录（发现有步骤运行失败 · 有运行记录 · 与原结果一致 · `parse-local-amount` / `invalid-amount`）。
- 判断依据「冻结金额和来源页码均已核对」、操作者 `s2-comparison-operator`、记录时间 `2026/12/2 03:12:04` 全部保留。

### 5.3 控制台与异常（`console-and-errors.json`）

在连接 CDP 后、第一次业务导航之前开启 `Runtime.enable` 与 `Log.enable`，覆盖补证 A 与补证 B 两段会话（含 F5 重载前后）。

| 来源 | 条数 |
| --- | --- |
| `Runtime.consoleAPICalled` | 11 |
| `Runtime.exceptionThrown` | **0** |
| `Log.entryAdded` | 0 |
| 合计 | 11 |

11 条全部是本轮脚本主动写入的 `console.info` 阶段标记（`KEI-SUPPLEMENT-MARK …` 与 `PHASE …`），用于证明监听在页面操作前已生效。**未捕获异常为 0**（`exceptionThrown: []`），浏览器日志通道也为 0 条。

关于预期鉴权：本轮在首次导航前就注入了夹具 Basic 凭据（`Network.setExtraHTTPHeaders`），因此没有出现匿名访问的 401/403 控制台日志；若出现会按原样保留并单独标注为预期鉴权。此外 F5 重载后浏览器会重建请求头，脚本在重载后立即重新注入，重载期间未产生鉴权失败日志。

### 5.4 产物与哈希

| 文件 | 大小 | SHA-256 |
| --- | --- | --- |
| `keyboard-events.json` | 10 KB 级 | `5BD84070C023BD125B7F55B64C31980034D1AD6BD0F09E6D1D26063F9FCDFE62` |
| `console-and-errors.json` | — | `547FD6CA966FDFF0DCF32C9D12DAD98066943A71D82CA64180272E27D8044DCF` |
| `turn-f5-summary.json` | — | `45F309E320602046EEB479B71EA47193A93C0B9133D5C24B67752276E15C36DB` |
| `c05-sup-kbd-tab-focus-1440.png` | `1440×900` | `8DC268020E35D64FBB8F7FC6E732926CC3F1C3E420B77331051E8CFFED4FBBD9` |
| `c05-sup-kbd-f5-reload-1440.png` | `1440×900` | `3A87ED1300398CE4DCB4EB2840AEAB45B9FC4F47396C25B12C4A411A113219B5` |

看图结论：

- `c05-sup-kbd-tab-focus-1440.png`：`Tab` 后焦点落在页首「跳到工作区」跳转链接，可见紫色焦点环；右栏「单题详情 income」抽屉同时打开，表格、指标卡与证据面板均无错位。
- `c05-sup-kbd-f5-reload-1440.png`：F5 重载后左栏「判断已记录」标题带焦点环，「可采纳」状态、问题单号、负责人、复测详情、修复版本齐备；「作出判断时的两题结果」表四行数值完整；右栏「原始证据」全量保留。双栏布局在 `1440×900` 下无横向溢出、无遮挡。

## 6. 停机与隔离

| 项 | 值 |
| --- | --- |
| 数据库端口 / 网页端口 | 64486 / 64487 |
| `postgres_stopped` | `true` |
| `web_stopped` | `true` |
| `isolated_data_removed` | `true` |

`native-supplement\postflight.json` 为夹具自身写出的原始回执；`stop-fixture` 标记由本轮写入，夹具退出后端口不再监听、隔离数据目录已删除。

## 7. 遗留与说明

1. 本轮仅补两项原生取证，**未重跑** 4 项检查、full-suite 与双轴审查；Codex 复核中的其余结论（独立 PostgreSQL 8/8、Playwright 15/15、原生桌面快照）沿用原报告。
2. 夹具每次 `--serve` 都会新建隔离数据库，因此本轮的判断、复测与尝试记录都产生在新库中，与候选 05 原报告里的 ID 不同，属预期。
3. 为在 `s2-comparison` 闭环中拿到「可采纳」，对照题选用了 `citation`（修复前即通过），原错题首存直接填入正确答案 `120 万元`，追加第 2 次尝试时再填 `210 万元`——这样「最新尝试」中显示「尝试 2」，与派单要求一致。
4. 证据目录 `native-supplement\` 下另有本轮驱动脚本与中间采样文件（`driver\`、`p1..p5.mjs`、`step2..step6`、`console-events*.ndjson` 等），保留以便复核复现；此前若干次调试尝试归档在 `native-supplement-attempt1..14\`。
