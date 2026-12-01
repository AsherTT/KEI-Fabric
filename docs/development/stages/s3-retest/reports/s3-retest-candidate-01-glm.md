# S3.3 问题单与修复复测 · 独立测试报告（GLM）

> 只报告真实执行结果。全部结论来自 2026-11-29 本会话实际执行的命令与留存证据；未运行、跳过与不适用逐项列明。

## 测试对象与计划

- 固定请求：93dc79ac-6df1-5ef6-8eb4-f6b612d3b109（independent-review，stage S3.3，revision 67）
- Spec：docs/development/stages/s3-retest/spec.md，SHA-256 30de97c9c665288b45475f1fb158e38cd2e27388fca961a65d68acf81ae7bc90，测试前实测一致
- 交接：docs/development/stages/s3-retest/handoff.md，SHA-256 4293e7a9f98196b644f6aafade0e8db0df5b13930ced5fd755ea2e97967503b6，测试前实测一致
- 候选：s3-retest-candidate-01，清单 SHA-256 ca4fef42c66fa3138c6682b3e22b9a8fcfefbfa36a7b5304cf4c7a07a15f4f28，HEAD e9f9336e28f48e7485baeb99d826cffd80f83c3f，分支 dev；基线为已验收的 S3.2（报告 065bd43e-0a37-5b3f-8510-cf032a13b66f，四项 pass）
- 测试角色：GLM 独立测试（testerFamily=glm，本请求 DSH 原生接收方）；实际模型 GLM-5.3-Flash（zcode-start-plan 路由）
- DSH 原生会话：session-7d75edb0-f9ac-478a-b34a-92ba6faf81a7；Codex 接收方 01a22261-ff86-7ba1-b698-55f9c64137ce；checkpoint 已按原请求号保存
- 是否参与该阶段开发：否。开发者 codex-s3-retest-01（GPT），本人仅独立测试
- 分支/HEAD/dirty：dev @ e9f9336（与 S3.2 相同 HEAD，全部改动仍未提交）；dirty 即候选范围（S3.2 遗留 + 本步 7 个实现路径变化：migrations/env.py、0007_issue_retests.py（新增）、api/experiments.py、modules/issues.py（新增）、tests/test_experiment_comparison.py、frontend/openapi.json、frontend/src/api/generated.ts，与 s3-retest-review-scope.json 一致）
- 候选快照一致性（无提交，必填）：测试前对清单 134 个成员逐一计算 SHA-256，工作区与 E 盘冻结副本（E:/Codex存储/KEI-Fabric-audits/s2-b/s3-retest/s3-retest-candidate-01/source）均 134/134 一致、0 问题；仓库清单与冻结 manifest.json 哈希一致；全部测试结束后复核仍 134/134 一致（E:/Codex存储/KEI-Fabric-audits/s2-b/s3-retest/glm-review-01/verify-manifest-result.json）
- 测试时间与环境：2026-11-29 04:01–04:35（UTC+8）。Windows win32 x64；后端 backend/.venv Python 3.12（uv.lock 锁定）；隔离 PostgreSQL 18.6 两轮（E 盘 pgdata，动态端口 55837 / 56461，每轮跑后停止并复核端口离线、pgdata 删除）；前端 oxlint + node:test + openapi-typescript + vite v8.3.7；Playwright channel=msedge（系统 Edge），视口 1440x900，locale zh-CN
- 计划范围：Spec 四项必测矩阵（issue-origin / retest-binding / retest-decision / upgrade-regression）；三项工程 check；以已验收 S3.2/S2 为基线的隔离完整回归（verify-comparison.py 入口：后端全套 pytest + 迁移链 0003→0007 + 浏览器 11 项）；另加一轮本人脚本驱动的独立隔离 pytest 实跑
- 浏览器/视觉验收判断：不适用。本步新增仅后端入口（issues/retests/decision 五个端点 + 0007 迁移），前端 delta 仅 openapi.json 与 generated.ts 契约类型，未新增页面、交互或视觉状态；Portal 问题和复测布局按原型评审约定留待后续小步
- 覆盖映射：见下方矩阵表（需求 → 测试断言 → 证据）
- 不在本轮范围：被测 Agent 线上调用、付费复验与问题修复闭环（后续阶段）；Portal 问题/复测 UI 与原型评审；整号阶段 Docker/K8s 双环境交付矩阵

## 执行记录

| 用例/套件 | 实际命令或操作 | 工具及版本 | 结果 | 证据绝对路径 |
| --- | --- | --- | --- | --- |
| 协作上下文与校验 | & ./scripts/collaboration.ps1 context、check | PowerShell 7 + 项目钩子 | pass（revision=67；dev；HEAD e9f9336；S3.3 awaiting_glm；候选及投影一致） | E:/Codex存储/KEI-Fabric-audits/s2-b/s3-retest/glm-review-01/collaboration-context.log（内容摘录） |
| 固定文档与清单哈希 | Get-FileHash spec/handoff/manifest + python -I verify_candidate.py（134 成员 × 工作区与冻结副本，测试前后各一轮） | PowerShell、Python 3.12 | pass（三文件与请求一致；134/134 一致 0 问题 ×2） | E:/Codex存储/KEI-Fabric-audits/s2-b/s3-retest/glm-review-01/hash-verify.log、verify-manifest-result.json |
| 后端工程 check | & ./scripts/backend.ps1 check | ruff、pytest、venv Python 3.12 | pass（ruff 全过；pytest 5 passed 3 skipped——3 项 DB 测试由隔离实跑覆盖；协作运行时 37 OK；交接预检 10 OK） | E:/Codex存储/KEI-Fabric-audits/s2-b/s3-retest/glm-review-01/backend-check.log |
| 前端工程 check | & ./scripts/frontend.ps1 check | oxlint、node:test、openapi-typescript、vite v8.3.7 | pass（lint 1 既有警告 0 错误；单测 1 pass；OpenAPI 契约哈希一致；构建成功） | E:/Codex存储/KEI-Fabric-audits/s2-b/s3-retest/glm-review-01/frontend-check.log |
| 技能清单 check | python -I scripts/skills.py check | Python 3.12 | pass（45 skills, 735 files verified） | E:/Codex存储/KEI-Fabric-audits/s2-b/s3-retest/glm-review-01/skills-check.log |
| S2/S3.1/S3.2 基线隔离完整回归 | & backend/.venv/Scripts/python.exe -X utf8 E:/Codex存储/KEI-Fabric-audits/s2-b/verify-comparison.py <glm-review-01/db-browser-01> | venv Python、PostgreSQL 18.6、alembic、@playwright/test（msedge） | pass（backend_postgresql=passed、browser=passed；迁移 0003→0007+check） | E:/Codex存储/KEI-Fabric-audits/s2-b/s3-retest/glm-review-01/db-browser-01/（result.json、backend-postgresql.log、browser.log、portal-migration.log、postflight.json） |
| 独立隔离 pytest 探针 | & backend/.venv/Scripts/python.exe -X utf8 <glm-review-01>/glm_isolated_pytest.py <glm-review-01/glm-pytest-01>（本人脚本：新建隔离 PG + 全套 pytest + alembic head） | venv Python、PostgreSQL 18.6 | pass（8 passed in 18.53s，完整汇总；alembic head=0007 通过） | E:/Codex存储/KEI-Fabric-audits/s2-b/s3-retest/glm-review-01/glm-pytest-01/（pytest-isolated.log、alembic-upgrade.log、summary.json、postflight.json） |
| 隔离数据与进程清理 | 两轮 postflight 复核 | pg_ctl、socket 探测 | pass（postgres_stopped=true、isolated_data_removed=true ×2） | db-browser-01/postflight.json、glm-pytest-01/postflight.json |

- 计数单位与去重规则：执行项按命令组计（9 组）；用例级计数不跨层混加
- 计划总数：执行项 9；用例级 67 = 后端 pytest 8 + 协作运行时 37 + 交接预检 10 + 前端单测 1 + 浏览器回归 11
- pass：9 组 / 67 用例；fail 0；blocked 0；skipped 0（普通 pytest 的 3 个 DB skip 已由隔离实跑覆盖，按同一套件不重复计数）；not run 0
- 核对：执行项 9 = 9+0+0+0+0 ✓；用例 67 = 67+0 ✓
- 失败/阻塞/跳过详情：无；重试记录：无重试，一次通过

## 四项矩阵逐项结论

断言引用文件为 backend/tests/test_experiment_comparison.py（隔离 PostgreSQL 18.6 实跑，两轮独立环境均通过）。

| 必测 ID | 结论 | 关键实测证据 |
| --- | --- | --- |
| issue-origin | pass | 匿名 POST 401（L627）；跨项目 404（L628）；未知诊断 404（L629）；未知负责人 404（L630）；完成诊断建问题且 issue.id=diagnosis.id、diagnosis 完整内嵌、state=open（L632-L637）；同诊断+同负责人重放返回同一问题（L638）；按 ID 回读（L639）；跨项目读 404（L640）；同诊断换负责人 409（L641-L642）；排队中（未完成）诊断登记 409（L712） |
| retest-binding | pass | 跨项目 404（L651）；修复版本取原基准 v1 或原候选 v2 → 409（L652-L653，原版本被拒）；未知修复版本 404（L654）；对照=原错题 income → 409（L655）；对照=未通过题 profit → 409（L656）；两线程并发同请求均 201 且返回同一实验（L658-L663，issue 行锁串行化，重复请求不创建新实验）；复测存在后换对照 → 409（L664）；复测实验清单与原实验 suite 逐字一致、baseline=原候选、candidate=修复版本、repair_manifest_sha256 一致（L666-L673）；基线原判：income failed、citation passed（L674-L675）；wrong_case.original=诊断报告原判（L676） |
| retest-decision | pass | 两题缺测 assessment=pending（L665）；错题修复首测失败 → hold，此时采纳 409（L680-L684）；错题修复通过但对照缺测 → pending（L685-L686）；对照补齐 → eligible（L687-L688）；决定前 issue 仍 open（L689）；匿名 401（L690）、跨项目 404（L691）；采纳记录 operator=SUBJECT、decided_at 带时区、快照保存两题尝试（wrong=2、control=1）（L693-L699）；issue → verified（L700）；不同决定（hold）409（L701）；追加新输出（attempt 3）后回读不变（L702-L703，追加输出不改写历史决定）；同决定重放幂等（L704） |
| upgrade-regression | pass | 0006 期间 _check_diagnoses 实际产生并完成诊断（含 worker 子进程处理，L246）；0007 升级前 evaluation_issues 不存在（L247）；升 head + alembic check，alembic_version=0007_issue_retests（L248-L253）；存量诊断按 ID 回读与升级前逐字一致（L254-L255）；比较与旧实验读回不变（L241-L242）；S3.2 全部诊断断言在 0007 上继续通过（L246）；既有 Portal 浏览器 11 项回归通过 |

## DSH 浏览器测试

- 本轮必测页面/用户流程/视觉状态：无新增（影响分析见上：本步为后端入口 + 迁移，前端仅契约类型）；Portal 问题/复测布局按原型评审约定延后
- 实际使用的插件：未使用 DSH / dsh-browser-cdp（不适用，见排除依据）
- 既有页面回归：隔离 Playwright（channel=msedge，系统 Edge，1440x900 zh-CN）11 项全部通过（11 passed, 1.0m），覆盖逐题比较与证据恢复、草稿生命周期、跨项目拒绝与恢复、动效帧序、首页只读样例键盘访问、资产视图深链接、筛选与来源快照、失败重试保留输入、真实健康接口失败恢复、390px 窄屏与键盘
- 证据：E:/Codex存储/KEI-Fabric-audits/s2-b/s3-retest/glm-review-01/db-browser-01/browser.log
- 未测页面/浏览器与理由：未做 DSH 原生浏览器核对——本步无可核对的新页面或交互变化，隔离 Playwright 为交接第 4 条明确规定的既有回归方式，非 DSH 结果冒充

## 观察与风险（非阻塞）

1. S3.2 报告的观察项 1（modules/verifier.py submit_diagnosis 对未知 case_id 抛 StopIteration → 500）本候选未涉及该文件，保持开放，建议后续小步归一为 404；观察项 2（verify-comparison.py 入口 pytest 输出缺汇总行）同样保持开放，本轮仍由本人独立探针补全汇总证据。
2. frontend Quality.tsx:37 既有 oxlint no-useless-escape 警告保持存在（开发自检声明保留），非本步引入。
3. issues/retests 实现审读未发现新的阻塞性问题：并发幂等由 issue 行 FOR UPDATE 串行化保证；决定快照不可改写；QualityActionConflict 统一映射 409（api/experiments.py L79-L80）。

## 结论与交接

- 对验收条件的结论：Spec 四项必测矩阵全部 pass（两轮隔离 PostgreSQL 18.6 独立环境实测）；三项工程 check 与基线隔离完整回归（后端 8 用例含迁移链 0003→0007 + 浏览器 11 用例）全部通过。本候选独立实测结论：通过，待 GPT 技术复核。
- 必测浏览器交互/视觉项：本步无新增必测项（不适用成立）；既有回归全部通过。
- 全量对应套件：backend pytest 全套 8 项（含 3 个 DB 测试隔离实跑）、协作运行时 37、交接预检 10、前端 lint/单测/契约/构建、浏览器 11 项——无遗漏本步应测项。
- 剩余风险/修复后需重测范围：S3.2 遗留开放观察项（未知 case_id 500）不阻塞本步；如修复需按 diagnosis-scope 补 404 断言并重跑隔离套件。
- 报告、日志和证据位置（均在 E:\Codex存储 下）：
  - 本报告：E:/Codex存储/评测集中台/docs/development/stages/s3-retest/reports/s3-retest-candidate-01-glm.md
  - 独立证据目录：E:/Codex存储/KEI-Fabric-audits/s2-b/s3-retest/glm-review-01/（verify_candidate.py、verify-manifest-result.json、glm_isolated_pytest.py、各 check 日志、db-browser-01/、glm-pytest-01/）
- 下一角色与任务：GPT/Codex 对本原始报告及证据做技术复核，登记独立测试结果与身份；本报告由 DSH 原生会话按原请求号 93dc79ac-6df1-5ef6-8eb4-f6b612d3b109 回传 Codex 队列。测试方未改动 state.json，未执行任何 Git 写操作。
