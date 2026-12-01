# S3.5 Portal 问题单与修复复测正式接入 · 独立测试报告（GLM）

> 只报告真实执行结果。全部结论来自 2026-11-29 本会话实际执行的隔离运行与 DSH 原生浏览器实测；未运行、受限与观察项逐项列明。

## 测试对象与计划

- 固定请求：9d59b358-17d9-50c3-8771-42f9aed03850（independent-review，stage S3.5，revision 78）
- Spec：docs/development/stages/s3-portal-api/spec.md，SHA-256 0e0bf2badd63b33f4723c69670372cf7daea99ad4bec749a50e6f17947ba50da，测试前实测一致
- 交接：docs/development/stages/s3-portal-api/handoff.md，SHA-256 a642f235b51644d514cbd5ada8fd9ea5fcd4d2af89354fe431ad10e0c885e9ca，测试前实测一致
- 候选：s3-portal-api-candidate-01，清单 SHA-256 5b3a49720b9bbcf37560bf4e69e91f067fd73a38c3f16d4ea23f476ebd24e360，HEAD e9f9336e28f48e7485baeb99d826cffd80f83c3f，分支 dev；基线为已验收 S3.4 原型（1be36b98-77d6-55c8-8f6b-2ab1f21b8807）
- 测试角色：GLM 独立测试（testerFamily=glm）；实际模型 glm-5.3-flash（自定义 zcode-start-plan 路由，按用户本轮指定）；DSH 原生会话 session-7d75edb0-f9ac-478a-b34a-92ba6faf81a7，浏览器任务空间 dsh-agent-7d75edb0；Codex 接收方 01a22674-8e5f-7282-8397-3d6902215c21
- 是否参与该阶段开发：否（开发 codex-s3-portal-api-01 及 successor）。本人仅独立测试
- 分支/HEAD/dirty：dev @ e9f9336（延续未提交）；相对 S3.4 实现差异 14 路径（后端 api/experiments.py、modules/issues.py、modules/verifier.py、tests；前端新增 CaseWorkflow.tsx、RetestResults.tsx、case-workflow.spec.ts 及 client/generated/openapi/ProjectExperiments/Quality/portal.css/shared）
- 候选快照一致性（无提交，必填）：测试前对清单 138 个成员逐一 SHA-256，工作区与 E 盘冻结副本均 138/138 一致、0 问题；仓库清单与冻结 manifest.json 哈希一致；全部测试结束后复核仍 138/138 一致（glm-review-01/verify-manifest-result.json）
- 测试时间与环境：2026-11-29 17:08–17:56（UTC+8）。Windows x64；后端 backend/.venv（uv.lock）；隔离 PostgreSQL 18.6 两轮（run-01 端口 63088/63089；run-02 端口 54119/54120），均跑后停机、双端口离线、pgdata 删除；前端 oxlint+node:test+openapi-typescript+vite；浏览器 Playwright（msedge）与 dsh-browser-cdp（ego-browser）
- 计划范围：Spec 四项矩阵（portal-issue / portal-retest / portal-decision / portal-regression）；交接指定的 verify-portal.py 全矩阵与 --serve 夹具；1440 与 390 双视口、键盘、失败恢复、刷新、缺测与正式判分、追加尝试
- 浏览器/视觉验收判断：必测且已执行（真实 DSH 原生浏览器 dsh-browser-cdp）。本轮读图能力实际可用，已亲阅 6 张截图（S3.4 轮该路由读图失败，本轮恢复，差异如实保留）
- 不在本轮范围：整号阶段 Docker/K8s 交付矩阵；被测 Agent 线上调用

## 执行记录

| 用例/套件 | 实际命令或操作 | 工具及版本 | 结果 | 证据绝对路径 |
| --- | --- | --- | --- | --- |
| 协作上下文与校验 | & ./scripts/collaboration.ps1 context、check | PowerShell + 项目钩子 | pass（revision=78；dev；HEAD e9f9336；S3.5 awaiting_glm；候选及投影一致） | glm-review-01/browser-evidence.json |
| 固定文档与清单哈希 | Get-FileHash ×3 + python -I verify_candidate.py（138 成员 × 工作区与冻结副本，前后各一轮） | PowerShell、Python 3.12 | pass（三文件与请求一致；138/138 一致 0 问题 ×2） | glm-review-01/verify-manifest-result.json |
| 前端常规检查 | & ./scripts/frontend.ps1 check | oxlint、node:test、openapi-typescript、vite | pass（exit 0；契约哈希一致；构建产出 dist） | 本报告执行记录 |
| 隔离全矩阵 run-01 | PYTHONPATH=backend/src+venv site-packages；python -X utf8 -B verify-portal.py glm-review-01/run-01 | Python312、PostgreSQL 18.6、alembic、Playwright(msedge) | pass（后端 pytest 8 passed in 17.69s；浏览器 13 passed (1.2m) 含 case-workflow 2 用例；alembic head+check） | glm-review-01/run-01/（backend-postgresql.log、browser.log、portal-migration*.log、commands.json、postflight.json） |
| 隔离 serve 夹具 run-02 | KEI_HUB_PORTAL_FIXTURE_PASSWORD=本轮48位hex；python -X utf8 -B verify-portal.py glm-review-01/run-02 --serve | 同上 + uvicorn + run_worker --poll | pass（fixture.json 就绪；stop-fixture 收尾；postflight 双停机） | glm-review-01/run-02/（fixture.json、uvicorn.log、diagnosis-worker.log、postflight.json、commands.json） |
| portal-issue（浏览器） | dsh-browser-cdp：URL 凭据→/registry-access→证据页→诊断与复测→发起诊断→等待 worker→登记（失败注入→重试）→刷新 | ego-browser facade + CDP Network/Fetch | pass（详见矩阵表） | shots/portal-evidence-1440、portal-workflow-initial-1440、portal-issue-1440、portal-issue-failure-1440 |
| portal-retest（浏览器） | 选择 v3 + citation 建立复测；读取结果与缺测 | 同上 | pass（独立实验 d5555f1e…；冻结题本保留；两题实际判分读回） | shots/portal-retest-form-1440、portal-retest-results-1440；run-01/portal-issue-1440 等 |
| portal-decision（浏览器） | 四段真实输出（失败/通过/超时/引用）→记录判断→追加尝试 | 同上 | pass（暂缓→待判断→待判断→可采纳；判断已记录 operator/时间/快照 2/2；追加后历史不变） | shots/portal-output-hold-1440、portal-output-timeout-1440、portal-eligible-1440、portal-append-1440；run-01/portal-decision-1440 与 -390 |
| portal-regression（浏览器） | 空态、跨项目、错误口令、390 布局度量与 Tab 走查、刷新重入 | 同上 + CDP Emulation | pass（空态无写入入口；跨项目 UI+404；错误口令 403；scrollWidth 375≤390、越界元素 0） | shots/portal-empty-1440、portal-decision-390；run-01/portal-empty-390、portal-issue-recovery-390 |
| 停机与清理 | stop-fixture + 端口探测 ×2 轮 | PowerShell socket | pass（两轮 postgres_stopped/web_stopped=true、isolated_data_removed=true；端口 63088/63089、54119/54120 均离线） | run-01/postflight.json、run-02/postflight.json |

- 计数单位：执行项按命令组计（10 组）；必测项按 Spec 矩阵计（4 项）
- pass：10 组 / 4 项；fail 0；blocked 0；skipped 0；not run 0（执行项 10 = 10+0+0+0+0；必测 4 = 4+0）
- 失败/阻塞详情：无。测试脚本若干次返工（身份验证顺序、React 受控 checkbox 与 DOM 勾选失步、决策表单选择器 #verdict 实为 select[name=choice]、API 响应 decision 为扁平结构）均为测试方脚本假设错误并已修正，产品行为未发现缺陷
- 重试记录：无产品缺陷重试；测试脚本按实际 DOM/API 结构修正后通过

## 四项矩阵逐项结论

| 必测 ID | 结论 | 关键实测证据 |
| --- | --- | --- |
| portal-issue | pass | 真实退化题证据页打开「诊断与复测」（真实路由 ?repair=1）；原始证据面板同屏：原实验 00000000-…-0004、冻结题本 finance/portal-workflow、冻结预期 120 万元、基准回答 v1 1,200,000元 通过 vs 候选 210万元 未通过、来源引用（隔离财务摘要·第2页 finance-summary/2026-q3）、候选执行证据·尝试1；发起诊断→诊断已排队，等待处理 + 真实排队 19cc30ff-…（API state=queued）；随夹具 run_worker 处理完成→退化原判 v2 徽标 + 诊断记录（观察到执行失败步骤 / 已采集·规则核对·与原判一致 / parse-local-amount·invalid-amount）；刷新后持久；CDP 屏蔽 issues 端点注入失败→role=alert 登记问题失败，请重试 + 负责人 repair-owner 保留 + 重试登记按钮；重试成功→问题单 id=诊断 id、opened_by=s2-comparison-operator、assignee=repair-owner；再次刷新仍可继续；跨项目 404、错误口令 403、未验证身份仅显示验证入口（run-01 自动化覆盖） |
| portal-retest | pass | 复测表单由真实登记版本过滤（同 Agent 仅 v3 可选，v1/v2/other-agent 不出现）；对照题仅原先通过的用例可选；建立后复测编号 7a44b17c…、复测实验 d5555f1e…（≠原实验）、修复构建 v3、冻结题本 finance/portal-workflow 全部回读；两题结果表呈现原判 v2 与修复版 v3 实际判分，缺测显示未运行/未判并驱动待判断；重复提交不重复创建由 API 确定性幂等键 uuid5(issue_id, retest:版本:对照) 保证（open_retest 端点实测代码），run-01 自动化用例另以 route.abort 模拟连接中断后重试验证 retest 与首次一致且实验总数仅 +1 |
| portal-decision | pass | 四段真实输出经正式 API（PUT outputs）与正式判分：210万元→暂缓（可采纳禁用）、120万元→待判断、timeout 缺测→待判断且表格显示超时、引用输出 finance-summary/2026-q3/2→可采纳且可采纳选项解禁；记录判断→判断已记录 + 可采纳徽标 + 判断依据 + 操作者 s2-comparison-operator + 记录时间 2026-11-29 17:46（decided_at=2026-11-29T09:46:27.819Z）+ 快照两题尝试 2/2；追加原错题输出 210万元→复测实验比较 live 尝试 3、最新尝试表并列显示，已存判断 reason/decided_at 与快照（仍为尝试 2）逐字段不变；刷新并从单题证据重入后判断仍为已记录 |
| portal-regression | pass | 隔离 PostgreSQL 18.6 + 真实 Portal：run-01 后端 pytest 8 项通过（含 3 个 DB 套件）、浏览器 13 项通过（首页、旧实验比较、证据抽屉、草稿生命周期、登记版本、动效、390 窄屏等全部保留）；run-02 夹具实测正常、空态（expense 无发起诊断按钮、显示此题暂无可继续的退化诊断）、失败恢复（503 注入→提示+保留负责人+重试成功）、刷新（排队态与已登记态均可恢复）、缺测与正式判分、已存判断与追加尝试；390×844 布局度量 scrollWidth 375≤390、关键元素全可见、越界元素 0、Tab 走查可达；console 仅失败注入期间的预期资源错误；网络全部为本地隔离服务 |

## DSH 浏览器测试

- 必测流程：真实退化题 → 诊断 → 登记问题（含失败恢复）→ 建立复测（含中断重试）→ 两题判分 → 发布判断 → 追加尝试 → 刷新重入 → 空态/跨项目
- 插件与工具：DSH / dsh-browser-cdp（ego-browser），bcdp_status/bcdp_space/bcdp_script/bcdp_screenshot + facade（locator/keyboard/mouse/evaluate）+ CDP 域（Network.setBlockedURLs、Fetch.enable/failRequest、Emulation.setDeviceMetricsOverride、Runtime/Log）
- 入口：http://127.0.0.1:54120（本轮隔离夹具，随机 48 位口令 basic auth；不记录凭据）；账号：s2-comparison-operator（隔离夹具操作者）
- 视口：真实 1440×900（run-01 Playwright 截图，已亲阅）与 390×844（设备模拟度量 + run-01 390 截图，已亲阅）；手动 dsh-browser-cdp 截图实际为 485px 窗口宽，文件名含 1440 但不是真实 1440，已在证据 JSON 标注，真实 1440 以 run-01 为准
- Console/Network：仅失败注入期间的预期 4xx/连接错误；无脚本异常；网络全部指向 127.0.0.1 隔离服务
- 视觉检查（本人亲阅）：本轮读图能力实际可用，已查看 6 张截图——1440 桌面四步进度、元数据双列、两题结果表、判断区与右侧原始证据卡片布局清晰无重叠；失败恢复红色提示与重试登记层级正确；判断已记录页可采纳徽标、快照（尝试2/2）与最新尝试（尝试3未通过）并列区分清楚；390 单列堆叠、表格压缩可读、无横向溢出；空态明确且无写入入口
- 观察项（非阻塞）：390 窄屏首屏内原始证据卡片位于复测操作区之下，需滚动查看；内容完整、操作可达，不构成缺陷

## 观察与风险（非阻塞）

1. 响应阶段连接中断（Fetch responseStage）在本轮未能触发暂停，复测与判断的响应丢失后重试路径未能以该方式复现；该语义由 API 确定性幂等键（uuid5）+ run-01 自动化用例（route.abort 后重试 retest 与首次一致、实验数仅 +1）覆盖。建议后续如需更强证据，可用 Playwright 用例或网络层代理复现。
2. S3.2 遗留观察项（verifier 未知 case_id 500）与 S3.5 无关，仍未关闭；本步 verifier.py 有改动但未涉及该分支。
3. frontend Quality.tsx 既有 oxlint 转义告警保持（非本步引入）。

## 结论与交接

- 对验收条件的结论：Spec 四项矩阵全部 pass——真实隔离 PostgreSQL 18.6（两轮）+ 真实 Portal + 真实 DSH 浏览器实测；候选清单测试前后 138/138 一致。本候选独立实测结论：通过，待 Codex 技术复核。
- 必测浏览器交互/视觉项：交互、键盘、失败恢复、刷新、双视口均通过；视觉已亲阅 6 张截图并给出结论。
- 全量对应套件：后端 pytest 8、浏览器 13（run-01）；夹具实测覆盖 4 项矩阵；无遗漏本步应测项。
- 剩余风险：见观察项 1-3，均非阻塞。
- 报告与证据位置（均在 E:\Codex存储 下）：
  - 本报告：E:/Codex存储/评测集中台/docs/development/stages/s3-portal-api/reports/s3-portal-api-candidate-01-glm.md
  - 证据目录：E:/Codex存储/KEI-Fabric-audits/s2-b/s3-portal-api/glm-review-01/（run-01 全矩阵、run-02 夹具、shots/、browser-evidence.json、verify-manifest-result.json）
- 下一角色与任务：Codex 技术复核本报告与证据；通过后按阶段续做规范推进。本报告由 DSH 原生会话按原请求号 9d59b358-17d9-50c3-8771-42f9aed03850 回传 Codex 队列。测试方未改动 state.json，未执行任何 Git 写操作。
