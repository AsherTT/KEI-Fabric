# S3.4 原生浏览器视觉复测报告（独立测试）

- 请求号：1aa756d4-8298-5c5f-889e-a7815e8fac89（沿用，另含 S3.4-VIEWPORT-CHECK 25f70e50-c3b4-4bd6-82bc-7e72d4db1676 补采要求）
- 候选：s3-portal-prototype-candidate-01，清单 SHA-256 678e76372ba764e290342b5a917ae8daa48099801125d99c9a136579e8c54b22（实测一致）
- 测试提供者：WorkBuddy · GLM（glm-5.3-flash），DSH 原生会话 session-c5df7940-baea-4ffe-aaa6-2d9a46746f90（root agent "lead"）
- 执行时间：2026-11-29 16:03–16:26 Asia/Shanghai，两轮执行（首轮全流程 + 视口补采轮）
- 测试计划：.tmp/collaboration-relay/s3-portal-visual-retest-01/visual-retest-plan.md（SHA-256 59f89a47…318d5，实测一致）

## 1. 预检与候选核验

- collaboration.ps1 context：revision=74；dev；HEAD=e9f9336e28f48e7485baeb99d826cffd80f83c3f；S3.4 awaiting_glm。check：passed revision=74；候选及投影一致。
- 逐项哈希核验：manifest 678e76…54b22 ✅、spec 0f5d93…8fd9c ✅、handoff 91b67d…c06ea ✅、test plan 59f89a…318d5 ✅。
- 测试前清单比对：135/135 文件 SHA-256 与字节数全部一致（manifest-files-before.json 留存）。
- 测试后清单比对：135/135 全部一致，无缺失、无哈希漂移、未修改任何候选文件。

## 2. 服务与端口行为（如实记录）

1. 首轮自行用 backend\.venv python http.server 启动临时回环端口：61363（Start-Process 子进程随父进程退出而终止）、62448（后台任务，探得后主动停止）。两端口均未进入正式测试，仅用于连通性验证。
2. 正式测试使用 Codex 提供的回环入口 http://127.0.0.1:62297/s3-retest.html（HTTP 200，LEN 24655，页面标题「问题单与修复复测 · KEI Fabric」）。以下全部交互均在该端口完成。
3. 测试结束：按约定创建 stop-codex-preview 标记，核验 Get-NetTCPConnection 无 62297 监听 → PORT 62297 CLOSED。

## 3. 功能矩阵（四项必测 × 桌面/窄屏）

| 必测 ID | 结果 | 关键证据（DOM 状态实测回读） |
| --- | --- | --- |
| prototype-origin | PASS | 侧栏「原始证据」含 FIN-01 · EXP-FIN-01、基准 v1.3 通过 120 万元 / 候选 v1.4 未通过 210 万元、财务摘要 v1·第 2 页引用、诊断 D-FIN-01/RUN-1048/RULE-01。登记后问题单 D-FIN-01、负责人、冻结题本 FIN-SET-01·v1.0 均可回读 |
| prototype-retest | PASS | 修复版本 v1.5/v1.6 下拉，对照题 FIN-02/FIN-03；运行后两题表：原错题 FIN-01 通过 + 对照题结果随场景变化；复测编号 RET-FIN-01 |
| prototype-decision | PASS | 正常场景两题通过→可采纳可记录（adopt option disabled=false），记录后显示操作者「财报项目评审员」、记录时间（上海）与依据；对照失败/缺测场景 adopt disabled=true，仅可暂缓/待判断；追加尝试后「作出判断时的两题结果」快照保留，另出「最新尝试」表（尝试 2，原错题翻为未通过），已存判断与依据不被覆盖 |
| prototype-recovery | PASS | retry 场景首次提交失败：notice「本次登记失败。已保留负责人，重试即可。」，按钮变「重试登记」，owner 保留为「财报评测负责人」，焦点落 issue-error（role=alert）；再次提交成功进入建立复测。empty 场景证据栏隐藏、布局切 empty-layout，「载入财报样例」恢复 normal |

## 4. 键盘操作（桌面 + 390×844 窄屏均实测）

- 全流程仅用键盘完成：focus #owner → ArrowDown 选中「财报评测负责人」→ Tab/Enter 提交；#version/#control ArrowDown 选择；#verdict ArrowDown 选 adopt；#reason 键盘输入依据；Enter 记录判断。桌面与窄屏各完整跑通一遍，判断均落「判断已记录 · 可采纳」。
- 窄屏键盘重试：失败提示出现、owner 保留、Enter 重试成功（RETRIED: heading=建立复测，meta 含 D-FIN-01/财报评测负责人）。
- 空态、缺测、对照失败三场景亦在窄屏复核（pill 分别为空态视图 / 待判断 / 暂缓）。

## 5. 视口与截图证据（初始窗口截图 vs 精确视口补采，如实说明）

- 初始窗口截图：bcdp_screenshot 按浏览器面板固定 500×881 视口成像，PNG 实际尺寸 500×881（desktop-retry-failure、desktop-empty、desktop-missing-pending、desktop-failed-hold、desktop-keyboard-decision、narrow-* 等均如此）。这批图内容真实、流程状态真实，但像素尺寸不等于声明的模拟视口。
- 精确视口补采（应用户 S3.4-VIEWPORT-CHECK 要求）：改用单次 bcdp_script 调用内完成 Emulation.setDeviceMetricsOverride → 回读 window.innerWidth/innerHeight/scrollWidth → 键盘驱动 → page.screenshot，避免跨调用视口被浏览器面板复位（复位现象已在 desktop1280-* 批次实测复现：跨调用后 innerWidth 回落 500）。补采均先回读度量再截图：

| 文件 | 视口度量（截图前回读） | PNG 实际尺寸 | SHA-256 |
| --- | --- | --- | --- |
| desktop1440-decision.png | innerW=1440 innerH=900 scrollW=1440→1425 dpr=1 | 1440×900 | 0af19c557e313f816cc34e239e31f3a26b46e3d0f08086d4d4d3da65f9593c09 |
| desktop1440-registered.png | innerW=1280 innerH=900 scrollW=1280 | 1280×900 | c3503d4b84e9e93108554dd5c37feda01dcd1751b03635050aad24d1b4923746 |
| desktop1440-retest.png | innerW=1280 | 1280×900 | 7df4456090cfdcc983f8d8004c2fa7c699e00e0216239ef155faf4b519768ffc |
| desktop1440-decision2.png | innerW=1280 | 1280×900 | 0950b5704b104d5fe5abd408f3b139c634843226adfda7edf46883a6a52b7133 |
| desktop1440-append.png | innerW=1280 | 1280×900 | fe96a8a735f9e44eebd77361dbe6fac72fc2c900475cafe2965e1be1b049c213 |
| desktop1440-retry-failure.png | innerW=1440 | 1440×900 | 3f89e9220cd5f51a2cbe1bd6708728d6555cf447bcbe5ee61b1732302aaff074 |
| desktop1440-empty.png | innerW=1440 | 1440×900 | 06127b3414508e07ddc3b879f0c294b854fc1f6fbc3421541fde352ee94fbbf7 |
| desktop1440-missing-pending.png | innerW=1440 | 1440×900 | f4cdc4b2e2d107a3227fafcba2edf2ee4d55095a1d4669c9d3d161e43a4155dd |
| desktop1440-failed-hold.png | innerW=1440 | 1440×900 | 26cec563724917b066af8eebb20b827b4e7127a2fdb530087156b2b22e178298 |
| narrow390-registration.png | innerW=390 innerH=844 scrollW=390 dpr=2 | 390×844 | 4c52ad29975ae4958dc5a522bdc65d9cc959653f7818222a3752c8aac3497ed3 |
| narrow390-retest.png | innerW=390 scrollW=390 | 390×844 | 4afbf61cd9a5f41684e86e659c5628f1d8af33bbd527e71ccc97efce3a2d7e97 |
| narrow390-decision.png | innerW=390 | 390×844 | 962ff2b2ffc9df9c912b297759642975fd3b8c8013dbd2493fab71e11151f1a8 |
| narrow390-decision2.png | innerW=390 | 390×844 | c60264d267f8b4c9af2bc9924e6791eddecf91e3c01ab6210a9eca6dfc47b959 |
| narrow390-retry-failure.png | innerW=390 | 390×844 | b288f76d9c8c22a5143404a91e3b22d8dbc6fdff91a77d9ad31c6d7b14de430b |
| narrow390-empty.png | innerW=390 | 390×844 | cff25316ef4152777f2890da8268373c5cada2f7e87d577290596a2255e76ef3 |

## 6. 亲阅读图（read_image 工具证据）

- 用本会话 read_image 亲阅以下原图并确认画面内容与流程状态一致（工具均返回 image/png 及实际尺寸，无报错）：capability-preview.png（375×1074，预检）、desktop-keyboard-decision.png（500×881）、narrow-registration/decision/retry-failure（500×881）、desktop-retry-failure/empty/missing-pending/failed-hold（500×881）、desktop1440-decision（1440×900）、desktop1440-registered/retest/append（1280×900）、desktop1440-retry-failure/empty/missing-pending/failed-hold（1440×900）、narrow390-registration/retest/decision/decision2/retry-failure/empty（390×844）。
- 亲阅实见：正常流程判断已记录·可采纳（两题均通过·尝试 1，依据与操作者/时间可读）；对照失败场景对照题「3 万元 未通过」且判「暂缓」；缺测场景对照题「暂无输出 缺测」判「待判断」；重试场景红条全文「本次登记失败。 已保留负责人，重试即可。」+「重试登记」主按钮 + 负责人保留；空态「暂无可登记的问题」+「载入财报样例」。窄屏 390 布局单列正常，步骤条、表单、按钮均可见可操作，无横向溢出（scrollW=390）。
- 桌面 1440/1280 布局为双栏（工作区 + 原始证据侧栏），rail 导航、流程步骤高亮均正常。

## 7. 网络与控制台证据

- 页面仅加载 s3-retest.html（transferSize 24955）与 favicon.ico，无外部请求；HTTP 200。
- 全程无 JS 报错（页面健康：readyState=complete，标题正确）；无 CAPTCHA/人工验证拦截。

## 8. 结论

四项必测（origin / retest / decision / recovery）在桌面与 390×844 窄屏、鼠标与键盘两条路径全部通过；候选文件在测试前后 135/135 无变化。S3.4 独立视觉复测结论：PASS，建议进入人工原型确认环节。初始 500×881 窗口截图与精确视口补采截图均已留存于本目录，可逐张复核。

—— 独立测试：GLM（WorkBuddy），DSH 原生浏览器 dsh-browser-cdp 实测，证据目录 .tmp/collaboration-relay/s3-portal-visual-retest-01/
