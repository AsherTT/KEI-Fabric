# S3.4 Portal 问题单与修复复测原型 · 独立测试报告（GLM）

> 只报告真实执行结果。全部结论来自 2026-11-29 本会话实际执行的浏览器实测与留存证据；未运行、跳过与不适用逐项列明，能力限制如实记录。

## 测试对象与计划

- 固定请求：1be36b98-77d6-55c8-8f6b-2ab1f21b8807（independent-review，stage S3.4，revision 72）
- Spec：docs/development/stages/s3-portal/spec.md，SHA-256 0f5d939c50f25584b2ee5f1404f7fc943893d546a278a9054542f98133c8fd9c，测试前实测一致
- 交接：docs/development/stages/s3-portal/handoff.md，SHA-256 91b67d2d5e0546b54e827320b326712379b9d85ca439c4861fb1984f8b6c06ea，测试前实测一致
- 候选：s3-portal-prototype-candidate-01，清单 SHA-256 678e76372ba764e290342b5a917ae8daa48099801125d99c9a136579e8c54b22，HEAD e9f9336e28f48e7485baeb99d826cffd80f83c3f，分支 dev；基线为已验收的 S3.3（93dc79ac-6df1-5ef6-8eb4-f6b612d3b109，四项 pass）
- 测试角色：GLM 独立测试（testerFamily=glm，本请求 DSH 原生接收方）；实际模型 GLM-5.3-Flash（zcode-start-plan 路由）；DSH 原生会话 session-7d75edb0-f9ac-478a-b34a-92ba6faf81a7，浏览器任务空间 dsh-agent-7d75edb0；Codex 接收方 01a22261-ff86-7ba1-b698-55f9c64137ce
- 是否参与该阶段开发：否。开发者 codex-s3-portal-prototype-01（GPT），本人仅独立测试
- 分支/HEAD/dirty：dev @ e9f9336（与前两步相同 HEAD，仍未提交）；相对 S3.3 实现范围变化仅原型文件 frontend/prototypes/s3-retest.html（24,655 字节，自包含、零外部依赖）与三份开发规范入口（s3-portal-review-scope.json）
- 候选快照一致性（无提交，必填）：测试前对清单 135 个成员逐一计算 SHA-256，工作区与 E 盘冻结副本（E:/Codex存储/KEI-Fabric-audits/s2-b/s3-portal/s3-portal-prototype-candidate-01/source）均 135/135 一致、0 问题；仓库清单与冻结 manifest.json 哈希一致；全部测试结束后复核仍 135/135 一致（E:/Codex存储/KEI-Fabric-audits/s2-b/s3-portal/glm-review-01/verify-manifest-result.json）
- 测试时间与环境：2026-11-29 14:03–14:25（UTC+8）。Windows win32 x64；原型经临时回环入口离线打开；浏览器为 DSH 内置 dsh-browser-cdp（ego-browser 运行时，系统 Chromium 内核）
- 计划范围：Spec 四项必测矩阵（prototype-origin / prototype-retest / prototype-decision / prototype-recovery），按交接在指定 DSH 原生会话用 dsh-browser-cdp 实测，覆盖正常、空态、登记失败与恢复、缺测和对照失败五类场景，桌面 1440×900 与 390×844 窄屏
- 浏览器/视觉验收判断：必测且已执行。页面与交互为本步新增（原型页面），按角色规则必须使用真实 DSH 浏览器（dsh-browser-cdp），本次为真实会话内真实交互实测
- 覆盖映射：见矩阵表（需求 → 实测步骤 → 证据）
- 不在本轮范围：正式业务 API 接入（用户确认原型后开展）；整号阶段 Docker/K8s 交付矩阵；S3.3 已验收后端接口回归（交接明确沿用 S3.3，本轮未改动后端）

## 执行记录

| 用例/套件 | 实际命令或操作 | 工具及版本 | 结果 | 证据绝对路径 |
| --- | --- | --- | --- | --- |
| 协作上下文与校验 | & ./scripts/collaboration.ps1 context、check | PowerShell 7 + 项目钩子 | pass（revision=72；dev；HEAD e9f9336；S3.4 awaiting_glm；候选及投影一致） | E:/Codex存储/KEI-Fabric-audits/s2-b/s3-portal/glm-review-01/browser-evidence.json |
| 固定文档与清单哈希 | Get-FileHash spec/handoff/manifest + python -I verify_candidate.py（135 成员 × 工作区与冻结副本，测试前后各一轮） | PowerShell、Python 3.12 | pass（三文件与请求一致；135/135 一致 0 问题 ×2） | E:/Codex存储/KEI-Fabric-audits/s2-b/s3-portal/glm-review-01/hash-verify.log、verify-manifest-result.json |
| 临时回环服务与目录隔离 | backend/.venv/Scripts/python.exe -u -m http.server --bind 127.0.0.1 --directory frontend/prototypes 0（动态端口 59562） | Python 3.12 http.server | pass（s3-retest.html=200；../AGENTS.md=404；backend/pyproject.toml=404——仅原型目录可读） | browser-evidence.json（server 节） |
| 桌面正常全流程 | dsh-browser-cdp：1440×900，goto ?scene=normal，真实鼠标/键盘事件走完 登记→复测→采纳→追加尝试，截图 5 张 | ego-browser facade（locator/keyboard/mouse/evaluate/screenshot）+ CDP Network/Runtime/Log | pass（详见矩阵表；console 0 条；网络仅本地文档 GET） | shots/desktop-01…05；browser-evidence.json |
| 键盘 skip 链接 | 首次 Tab 聚焦 + Enter | 同上 | pass（clip-path inset(100%)→none，焦点移至 #workflow） | shots/desktop-06-skip-focused.png |
| 空态场景 | goto ?scene=empty + 载入财报样例 | 同上 | pass（空态文案/布局、evidence 隐藏、载入恢复登记流） | shots/desktop-07、08 |
| 登记失败与恢复（键盘） | goto ?scene=retry，纯键盘 Tab 序列 + ArrowDown 选负责人 + Enter | 同上 | pass（role=alert 聚焦、负责人保留、重试登记成功） | shots/desktop-09、10；browser-evidence.json（Tab 序录） |
| 对照题缺测 | goto ?scene=missing 全流程 + 暂缓判断 | 同上 | pass（缺测行/待判断/采纳禁用/暂缓保存） | shots/desktop-11、12 |
| 对照题失败 | goto ?scene=failed 全流程 + 暂缓判断 | 同上 | pass（未通过行/暂缓/采纳禁用/暂缓保存） | shots/desktop-13、14 |
| 390×844 窄屏全键盘 | CDP Emulation.setDeviceMetricsOverride 390×844，纯键盘完成登记→失败→重试→复测→采纳→保存 | 同上 + Emulation 域 | pass（无横向溢出 scrollWidth 375≤390；rail 隐藏；按钮 44px；console 0 条） | shots/narrow-01…05 |
| 布局度量取证（双视口） | 两视口对 h1/flow/evidence/对比表/判断区/按钮取 getBoundingClientRect 与 computed style，越界元素扫描 | 同上 | pass（桌面 1425≤1440、窄屏 375≤390；关键元素全部可见、无越界） | browser-evidence.json（layout_metrics 节） |
| 服务停机与端口核对 | job 终止 + TCP 连接探测 59562 | PowerShell | pass（端口不再监听） | browser-evidence.json（server.stopped） |

- 计数单位与去重规则：执行项按命令组计（12 组）；必测项按 Spec 矩阵计（4 项）
- 计划总数：执行项 12；必测项 4
- pass：12 组 / 4 项；fail 0；blocked 0；skipped 0；not run 0
- 核对：12 = 12+0+0+0+0 ✓；4 = 4+0 ✓
- 失败/阻塞/跳过详情：无。测试脚本两次返工（变量遮蔽、选择器误写）均为测试方自身脚本缺陷并已修正，原型行为未发现缺陷
- 重试记录与最终结果：无原型缺陷重试；测试脚本按轮询校验加固后一次通过

## 四项矩阵逐项结论

全部断言来自 DSH 原生会话内真实交互（真实鼠标/键盘事件 + DOM 状态回读），场景经 ?scene= 查询参数与页面内选择器双通道触发。

| 必测 ID | 结论 | 关键实测证据 |
| --- | --- | --- |
| prototype-origin | pass | 证据面板同屏展示退化原题（本期收入是多少？）、原实验（FIN-01 · EXP-FIN-01）、原判（基准 120 万元 通过 / 候选 210 万元 未通过）、来源证据（财务摘要 v1 · 第 2 页：本期收入为 120 万元）及已完成诊断明细（D-FIN-01 / RUN-1048 / RULE-01 金额与单位等价）；键盘 ArrowDown 选择负责人后登记成功，问题编号 D-FIN-01 与负责人在复测步骤元数据回读（问题单/负责人/冻结题本 FIN-SET-01 · v1.0）；空态场景提供载入财报样例入口并恢复正常登记流 |
| prototype-retest | pass | 复测表单仅提供同 Agent 修复构建（v1.5 金额换算修复 / v1.6 金额与来源修复）与原先通过对照题（FIN-02 / FIN-03），原错题固定 FIN-01；提交后复测编号 RET-FIN-01、问题单、冻结题本、修复构建在结果页元数据可查；两题对照表展示原判 v1.4 与修复版结果（原错题 210 万元 未通过 → 120 万元 通过；对照 30 万元 通过 → 通过） |
| prototype-decision | pass | 三种状态实测：缺测→待判断（暂无输出/等待本题结果，statusCopy 两题结果尚未齐备可先记录暂缓）、对照失败→暂缓（至少一题未通过）、双通过→可采纳；非 eligible 时可采纳选项禁用（missing/failed 两场景实测 disabled）；判断依据必填；采纳保存操作者（财报项目评审员）与记录时间（2026年11月29日 14:11/14:20/14:22 上海时区）及两题快照；追加一条演示尝试后历史判断与快照不变（快照表保持通过，最新尝试区显示未通过/暂缓） |
| prototype-recovery | pass | 登记失败场景：首次提交出现 role=alert 失败提示且自动聚焦（issue-error），负责人选择保留，按钮变为重试登记；Tab+Enter 重试成功进入建立复测；键盘可完成全流程（Tab 序录 skip→rail→scenario→owner、ArrowDown 选择、Enter 提交，桌面与窄屏均实测）；空态可载入样例恢复；390×844 实测无横向溢出（scrollWidth 375≤390）、rail 隐藏、按钮 44px、关键内容与操作全部可见（布局度量取证） |

## DSH 浏览器测试

- 本轮必测页面/用户流程/视觉状态：frontend/prototypes/s3-retest.html 全部五类场景（正常、空态、登记失败与恢复、缺测、对照失败）× 双视口（1440×900、390×844）——已实测
- 实际使用的插件：DSH / dsh-browser-cdp（可用，ego-browser 运行时；任务空间 dsh-agent-7d75edb0）；调用工具：bcdp_status、bcdp_space、bcdp_script、bcdp_screenshot 及 facade（page.locator/keyboard/mouse/evaluate/screenshot/drainEvents）与 CDP 域（Network/Runtime/Log/Emulation.setDeviceMetricsOverride）
- 入口 URL：http://127.0.0.1:59562/s3-retest.html（临时回环，仅原型目录可读，结束已停机并核对端口关闭）；账号权限：不涉及（本地原型，内存样例）
- 视口：桌面 1440×900；窄屏经 CDP 设备模拟 390×844（媒体查询实测生效：rail 隐藏、h1 30px、单列表单、按钮 44px）
- Console/网络：全部场景 console 0 条（含 pageerror 监听）；网络仅本地文档 GET 200 text/html——零外部请求，符合离线原型要求
- 视觉检查方式与限制（如实记录）：实际模型 GLM-5.3-Flash 无图像输入，read_image 不可用，本轮未能以查看图像方式亲阅截图。视觉完整性改以量化布局取证：两视口对关键元素逐一取 getBoundingClientRect 与 computed style（全部可见、无越界、无横向溢出、按钮高度 42/44px）。20 张截图已留存于证据目录及 DSH 原生会话日志，供具备视觉能力的复核者（Codex/用户）核阅。据此，本报告的视觉子项结论为布局度量通过 + 截图留存待阅，不冒充图像目视结论

## 观察与风险（非阻塞）

1. 原型行为未发现缺陷。测试方脚本两次返工（waitForHeading 参数遮蔽外层函数、decisionForm 说明段落误写为表单后代选择器）均为测试方自身脚本问题，已在证据 JSON 的 tooling_notes 中如实登记。
2. S3.2 遗留开放观察项（verifier 未知 case_id 500、verify-comparison 缺 pytest 汇总行）与本步无关，继续保持开放。
3. 原型样例状态仅存于页面内存（按 Spec 约定），刷新即重置——符合原型定位，接入正式 API 后由后端持久化。

## 结论与交接

- 对验收条件的结论：Spec 四项必测矩阵全部 pass（真实 DSH 浏览器、真实交互、双视口、五类场景）；临时回环服务隔离与停机核对通过；候选清单测试前后 135/135 一致。本候选独立实测结论：通过，待 Codex 技术复核与用户原型确认。
- 必测浏览器交互/视觉项：交互与键盘项全部通过；视觉项为布局度量通过 + 截图留存待阅（模型无视觉输入的限制已如实记录，见上）。
- 全量对应套件：本步为原型交付，验证范围即四项矩阵 × 五类场景 × 双视口；后端与既有页面沿用 S3.3 已验收状态，本轮未改动。
- 剩余风险/修复后需重测范围：无本步遗留缺陷。正式接入业务 API 时按下一小步流程另行验收。
- 报告、日志和截图位置（均在 E:\Codex存储 下）：
  - 本报告：E:/Codex存储/评测集中台/docs/development/stages/s3-portal/reports/s3-portal-prototype-candidate-01-glm.md
  - 独立证据目录：E:/Codex存储/KEI-Fabric-audits/s2-b/s3-portal/glm-review-01/（verify_candidate.py、verify-manifest-result.json、browser-evidence.json、shots/ 20 张截图）
- 下一角色与任务：Codex 技术复核本报告与证据（含截图核阅）；用户确认原型后按阶段续做规范进入正式业务 API 接入。本报告由 DSH 原生会话按原请求号 1be36b98-77d6-55c8-8f6b-2ab1f21b8807 回传 Codex 队列。测试方未改动 state.json，未执行任何 Git 写操作。
