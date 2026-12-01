# S3.2 错题诊断与受控复验 · 独立测试报告（GLM）

> 只报告真实执行结果。全部结论来自 2026-11-29 本会话实际执行的命令与留存证据；未运行、跳过与不适用逐项列明。

## 测试对象与计划

- 固定请求：065bd43e-0a37-5b3f-8510-cf032a13b66f（independent-review，stage S3.2，revision 64）
- Spec：docs/development/stages/s3-diagnosis/spec.md，SHA-256 e6e2d333e3f9448804c15905c54745454ca9ea4af64d8e351126c41134a7f668，测试前实测一致
- 交接：docs/development/stages/s3-diagnosis/handoff.md，SHA-256 2658c4b2911306f3d14c869545ea07837b2fb50fa3e94a695fc50ce5d782812c，测试前实测一致
- 候选：s3-diagnosis-candidate-01，清单 SHA-256 c744f80a592f92f92b1f15e119e6a789ad64422308b9f2a918a10158a7d4f1cc，HEAD e9f9336e28f48e7485baeb99d826cffd80f83c3f，分支 dev
- 测试角色：GLM 独立测试（testerFamily=glm，本请求 DSH 原生接收方）；实际模型 GLM-5.3-Flash（zcode-start-plan 路由）
- DSH 原生会话：session-7d75edb0-f9ac-478a-b34a-92ba6faf81a7，与 evidence/dsh-native-start.json 登记一致；Codex 接收方 01a22261-ff86-7ba1-b698-55f9c64137ce
- 是否参与该阶段开发：否。开发者 codex-s3-diagnosis-01（GPT），本人仅独立测试，无 DeepSeek 接替情形，无同模型子代理替代
- 分支/HEAD/dirty：dev @ e9f9336；dirty 即候选范围（18 个已修改路径 + 26 个未跟踪实现与文档路径，git status --porcelain 实录，与开发自检的 13 个实现 delta 及 S3.1 遗留未提交一致）
- 候选快照一致性（无提交，必填）：测试前对清单 132 个成员逐一计算 SHA-256，工作区与 E 盘冻结副本（E:/Codex存储/KEI-Fabric-audits/s2-b/s3-diagnosis/s3-diagnosis-candidate-01/source）均 132/132 一致、0 问题；仓库清单与冻结 manifest.json 哈希一致；全部测试结束后复核仍 132/132 一致（E:/Codex存储/KEI-Fabric-audits/s2-b/s3-diagnosis/glm-review-01/verify-manifest-result.json）
- 测试时间与环境：2026-11-29 02:40–03:15（UTC+8）。Windows win32 x64；后端 backend/.venv Python 3.12（uv.lock 锁定，ruff/pytest/alembic/uvicorn 均出自 venv）；隔离 PostgreSQL 18.6 两轮（E 盘 pgdata，动态端口 52363 / 54033，每轮跑后停止并复核端口离线、pgdata 删除）；前端 oxlint + node:test + openapi-typescript + vite v8.3.7；Playwright 经 @playwright/test cli，channel=msedge（系统 Edge），视口 1440x900，locale zh-CN
- 计划范围：Spec 四项必测矩阵（diagnosis-scope / evidence-grounding / bounded-verification / upgrade-and-worker）；交接第 2 条三项工程 check（backend / frontend / skills）；以已验收 S3.1、S2 为基线的隔离回归（E 盘 verify-comparison.py 入口：后端全套 pytest + 迁移链 + 既有浏览器 11 项）；另加一轮本人脚本驱动的独立隔离 pytest 实跑
- 浏览器/视觉验收判断：不适用。本步新增仅 API 与 Worker 诊断（后端 delta：api/experiments.py、modules/verifier.py（新增）、modules/run_worker.py、migrations/0006（新增）等 13 个实现路径），未新增页面、交互或视觉状态；前端 delta 仅 openapi.json 与 generated.ts 类型；新增端点不改变既有页面行为。Portal 诊断报告布局按原型评审约定留待后续小步，不在本步范围
- 覆盖映射：见下方矩阵表（需求 → 测试断言 → 证据）
- 不在本轮范围：被测 Agent 线上调用、付费复验与问题修复闭环（后续阶段）；Portal 诊断 UI 与原型评审；整号阶段 Docker/K8s 双环境交付矩阵

## 执行记录

| 用例/套件 | 实际命令或操作 | 工具及版本 | 结果 | 证据绝对路径 |
| --- | --- | --- | --- | --- |
| 协作上下文核对 | & ./scripts/collaboration.ps1 context | PowerShell 7 + 项目钩子 | pass（revision=64；dev；HEAD e9f9336；S3.2 awaiting_glm；钩子预检 definitions_match 4/4） | E:/Codex存储/KEI-Fabric-audits/s2-b/s3-diagnosis/glm-review-01/collaboration-context.log |
| 协作校验 | & ./scripts/collaboration.ps1 check | 同上 | pass（候选及投影一致；不授予 Git 权限） | E:/Codex存储/KEI-Fabric-audits/s2-b/s3-diagnosis/glm-review-01/collaboration-check.log |
| 固定文档与清单哈希 | Get-FileHash spec/handoff/manifest + python -I verify_candidate.py（132 成员 × 工作区与冻结副本） | PowerShell、Python 3.12 | pass（三文件与请求一致；132/132 一致 0 问题） | E:/Codex存储/KEI-Fabric-audits/s2-b/s3-diagnosis/glm-review-01/hash-verify.log、verify-manifest-result.json |
| 后端工程 check | & ./scripts/backend.ps1 check | ruff、pytest、venv Python 3.12 | pass（ruff 全过；pytest 5 passed 3 skipped——3 项 DB 测试由隔离实跑覆盖；协作运行时 37 OK；交接预检 10 OK） | E:/Codex存储/KEI-Fabric-audits/s2-b/s3-diagnosis/glm-review-01/backend-check.log |
| 前端工程 check | & ./scripts/frontend.ps1 check | oxlint、node:test、openapi-typescript、vite v8.3.7 | pass（lint 1 既有警告 0 错误；单测 1 pass；OpenAPI 契约哈希一致；构建成功） | E:/Codex存储/KEI-Fabric-audits/s2-b/s3-diagnosis/glm-review-01/frontend-check.log |
| 技能清单 check | python -I scripts/skills.py check | Python 3.12 | pass（45 skills, 735 files verified） | E:/Codex存储/KEI-Fabric-audits/s2-b/s3-diagnosis/glm-review-01/skills-check.log |
| S2/S3.1 基线隔离回归 | & backend/.venv/Scripts/python.exe -X utf8 E:/Codex存储/KEI-Fabric-audits/s2-b/verify-comparison.py <glm-review-01/db-browser-01> | venv Python、PostgreSQL 18.6、alembic、@playwright/test（msedge） | pass（backend_postgresql=passed、browser=passed；迁移 0003→0006+check） | E:/Codex存储/KEI-Fabric-audits/s2-b/s3-diagnosis/glm-review-01/db-browser-01/（result.json、backend-postgresql.log、browser.log、portal-migration.log、postflight.json） |
| 独立隔离 pytest 探针 | & backend/.venv/Scripts/python.exe -X utf8 <glm-review-01>/glm_isolated_pytest.py <glm-review-01/glm-pytest-01>（本人脚本：新建隔离 PG + 全套 pytest + alembic head） | venv Python、PostgreSQL 18.6 | pass（8 passed in 16.02s，完整汇总；alembic head 通过） | E:/Codex存储/KEI-Fabric-audits/s2-b/s3-diagnosis/glm-review-01/glm-pytest-01/（pytest-isolated.log、alembic-upgrade.log、summary.json、postflight.json） |
| 隔离数据与进程清理 | 两轮 postflight 复核 | pg_ctl、socket 探测 | pass（postgres_stopped=true、isolated_data_removed=true ×2） | db-browser-01/postflight.json、glm-pytest-01/postflight.json |

- 计数单位与去重规则：执行项按命令组计（9 组）；用例级计数不跨层混加
- 计划总数：执行项 9；用例级 67 = 后端 pytest 8 + 协作运行时 37 + 交接预检 10 + 前端单测 1 + 浏览器回归 11
- pass：9 组 / 67 用例
- fail：0
- blocked（未能执行）：0
- skipped（明确跳过）：0（普通 pytest 的 3 个 DB skip 已由隔离实跑覆盖，按同一套件不重复计数）
- not run（尚未执行）：0
- 核对：执行项 9 = 9+0+0+0+0 ✓；用例 67 = 67+0 ✓
- 失败/阻塞/跳过详情：无
- 重试记录与最终结果：无重试，一次通过

## 四项矩阵逐项结论

断言引用文件为 backend/tests/test_experiment_comparison.py（隔离 PostgreSQL 实跑，两轮独立环境均通过）。

| 必测 ID | 结论 | 关键实测证据 |
| --- | --- | --- |
| diagnosis-scope | pass | 匿名 POST/GET 401（L498、L513）；跨项目 404（L499、L514）；未知尝试 attempt=99 404（L500）；非退化题（expense，change=fixed）409（L501）；max_rechecks=2 与 attempt 布尔 422（L502-L503）；两线程同请求并发提交返回同一诊断（L505-L508）；同 ID 不同 max_rechecks 409（L509）；同请求重放幂等（L510）；按诊断 ID 回读一致（L512） |
| evidence-grounding | pass | 报告记录 manifest_sha256=提交时清单哈希、comparison=提交时快照、source 来源位置、evidence_path/evidence_sha256/trace_id、failed_steps（L562-L574）；提交时证据缺失/损坏（sha256 改 0）/无失败步骤三种快照，Worker 均按提交时快照降级 insufficient_evidence 并保留原判（L516-L542、L580-L595）；追加新尝试（L544-L546）后已完成诊断回读不变（L578），比较本身不受诊断写入影响（L597） |
| bounded-verification | pass | 预算 0：verification=budget_exhausted、calls_used=0（L575-L577、L591）；预算 1：在同一份已保存输出上重放冻结规则一次，confirmed、calls_used=1、observed_status=failed（L588-L590；重放实现 modules/verifier.py L176-L196 调 judge_case，冻结规则 modules/experiment_comparison.py L159-L178）；子进程 run_worker 领取首条诊断（L548-L555）；3 个并发 execute_once 各处理不同任务、互不重复（L556-L560）；队列清空（L596） |
| upgrade-and-worker | pass | 0005 迁移后写入原证据（L228-L230），升到 head 后读回一致（L234）；alembic_version=0006_evaluation_diagnoses 且 check 无新升级操作（L232-L241）；S3.1 旧实验读回与冻结清单一致（L243、L258-L259）；比较结果升级前后一致（L242）；run_worker 子进程实际处理新诊断（L548-L555），普通运行继续走 claim_run 原入口（modules/run_worker.py L16-L24，test_run_queue.py 保持通过） |

## DSH 浏览器测试

- 本轮必测页面/用户流程/视觉状态：无新增（影响分析见上：本步为 API + Worker，前端仅类型生成物）；Portal 诊断报告布局按原型评审约定延后
- 实际使用的插件：未使用 DSH / dsh-browser-cdp（不适用，见排除依据）
- 既有页面回归：按交接第 4 条使用隔离 Playwright（channel=msedge，系统 Edge，视口 1440x900 zh-CN），11 项全部通过，覆盖：真实 Portal 逐题比较与证据读取恢复、草稿重试/刷新/取消、跨项目拒绝与错误恢复、动效帧序、首页只读样例键盘访问、四个资产视图深链接、用例筛选与来源快照、失败重试保留输入、真实健康接口与请求失败恢复、390px 窄屏无横向溢出且减动效时键盘可用
- 证据：E:/Codex存储/KEI-Fabric-audits/s2-b/s3-diagnosis/glm-review-01/db-browser-01/browser.log（11 passed (58.6s)，含 uvicorn 隔离服务端口 52364）
- 未测页面/浏览器与理由：未做 DSH 原生浏览器核对——本步无可核对的新页面或交互变化，替代工具为交接文档明确规定的隔离 Playwright，非 DSH 结果冒充

## 观察与风险（非阻塞）

1. modules/verifier.py submit_diagnosis 对未知 case_id（以及 criterion 缺配）使用 next(...) 直取，会抛 StopIteration 由 FastAPI 转为 500，而非 404/422（代码审读发现，未做运行时复现——该输入不在 Spec 必测列表，Spec 仅要求未知尝试被拒且已由 404 覆盖）。建议后续小步将未知 case_id 归一为 404。
2. verify-comparison.py 入口的 pytest 输出缺汇总行（backend-postgresql.log 仅 121 字节：8 个进度点 + 3 条 alembic check 输出）。不影响结论（subprocess check=True + result.json=passed + 本人独立探针同套件 8 passed 16.02s 佐证），建议后续让该入口保留 pytest 汇总输出便于复核。
3. frontend Quality.tsx:37 存在既有 oxlint no-useless-escape 警告（开发自检已声明保留），非本步引入。
4. 清单外工作区文件 1023 个：.agents/skills 资产与历史阶段协作文档等，不属本候选范围；collaboration check 投影一致。

## 结论与交接

- 对验收条件的结论：Spec 四项必测矩阵全部 pass（两轮隔离 PostgreSQL 18.6 独立环境实测）；三项工程 check 与 S2/S3.1 基线隔离回归（后端 8 用例 + 浏览器 11 用例）全部通过。本候选独立实测结论：通过，待 GPT 技术复核。
- 必测浏览器交互/视觉项：本步无新增必测项（不适用成立）；既有页面回归全部通过，无未完成项。
- 全量对应套件：backend pytest 全套 8 项（含 3 个 DB 测试隔离实跑）、协作运行时 37、交接预检 10、前端 lint/单测/契约/构建、浏览器 11 项——无遗漏本步应测项。
- 剩余风险/修复后需重测范围：观察项 1（未知 case_id 500）为低风险增强项，如修复需按 diagnosis-scope 补一条 404 断言并重跑隔离套件；其余无。
- 报告、日志和证据位置（均在 E:\Codex存储 下）：
  - 本报告：E:/Codex存储/评测集中台/docs/development/stages/s3-diagnosis/reports/s3-diagnosis-candidate-01-glm.md
  - 独立证据目录：E:/Codex存储/KEI-Fabric-audits/s2-b/s3-diagnosis/glm-review-01/（verify_candidate.py、verify-manifest-result.json、glm_isolated_pytest.py、各 check 日志、db-browser-01/、glm-pytest-01/）
  - 开发侧既有证据（未改动）：E:/Codex存储/KEI-Fabric-audits/s2-b/s3-diagnosis/developer-db-browser-02/ 等
- 下一角色与任务：GPT/Codex 对本原始报告及证据做技术复核，核对实现、版本、结论与证据，登记独立测试结果与身份；本报告由 DSH 原生会话按原请求号 065bd43e-0a37-5b3f-8510-cf032a13b66f 回传 Codex 队列。测试方未改动 state.json，未执行任何 Git 写操作。
