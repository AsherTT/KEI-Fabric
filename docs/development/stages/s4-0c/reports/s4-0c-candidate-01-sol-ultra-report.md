# S4.0c 候选 01 独立全量验收与 Ultra 架构审查

**裁定 `NEED_FIX`。** v2 实验的同一请求跨 PostgreSQL 会话时区重试会误报 409。无参实验列表也改变了旧客户端收到的 `as_of` 字符串。另有分页整数边界返回 503。后端 31/31、前端单测 4/4、Edge Playwright 30/30 通过，真实 Edge 双视口工作流和只读读取通过。

## 冻结候选与执行环境

- `dev` HEAD 为 `acf019716ab9ef16172160a7ec6cd8ff19dbb033`。派单清单 `E:\通用Agent工作区\projects\evidence\s4-0c-candidate-01\manifest.json` SHA-256 实算为 `6971827989400811f11018d1bddbef04add1ff7d557af136035552bd17a24e3d`。156 个路径逐一校验字节数和 SHA-256，工作树与冻结副本全部一致，冻结副本无清单外文件。运行副本包含前后端、部署和脚本的 127 个清单文件，执行后复算一致。工作树清单外文件为协作及阶段文档。
- 独立执行身份为 `gpt-6.2-sol`、`ultra`，已从当前 Codex 进程参数核实。Orca dispatch `ctx_38b348ca5ce8`。执行使用 E 盘源码副本和工作区已安装的依赖，确认 `kei_hub` 从运行副本导入。Python 3.12.10、PostgreSQL 18.6、Node 24.21.0、Playwright 1.65.0、Microsoft Edge 158.0.4370.45。证据见 `hash-before.json`、`hash-after.json`、`audit-process-ancestry.json`、`orca-worker-metadata.json`。
- `collaboration.ps1 context` 和 `check` 均退出 1，报告 `实现漂移：AGENTS.md`。账本仍引用 S3 冻结件，其该文件哈希以 `301b0e9c` 开头。本轮工作树和 S4.0c 候选均以 `2df1aa20` 开头，按派单固定的 [Spec](../spec.md) 和 [交接](../handoff.md) 执行。证据见 `collaboration-context.log`、`collaboration-check.log`。

下文运行证据及截图路径相对于 `E:\Codex存储\KEI-Fabric-audits\s4-0c\sol-ultra-c01\`。

## 经实跑确认的问题

| 优先级 | 现象及影响 | 根因与验收条件 | 原始证据 |
| --- | --- | --- | --- |
| P2 | 同一 v2 请求、同一实验 ID、同一数据库。初次在 `Asia/Shanghai` 返回 201，同会话条件下重提仍为 201。仅把另一套连接的会话时区设为 `UTC`，重提变成 `409 IDEMPOTENCY_CONFLICT`。原冻结清单和摘要仍可读取。跨环境重试或数据库会话设置变化会把相同请求误判为内容冲突。 | `modules/experiments.py:378` 直接将数据库返回的 `created_at` 时区表示写入 v2 待哈希对象。相同版本时间分别为 `2026-12-03T00:46:35.895984+08:00` 和 `2026-12-02T16:46:35.895984Z`。冻结及重试需要稳定的时间序列化，并覆盖已有 v2 清单的读取和同请求重试。 | `supplemental-final/v2-timezone-retry.json` |
| P2 | 同一套 PostgreSQL 数据与同一无参请求，S4.0b 候选 03 的三条实验摘要均返回 `2026-11-28T01:00:00Z`，本候选均返回 `2026-11-28T09:00:00+08:00`。时间点相同，响应字符串发生变化。历史 v1 manifest 与 SHA-256 另验保持一致。 | `modules/experiments.py:299` 把排序用的 `timestamptz` 转换同时用于响应投影，原 API 直接读取冻结 JSON 的文本。验收应同时对比旧无参响应和新增 `as_of` 顺序。 | `supplemental-listab/v1-project-list-ab.json` |
| P3 | 三个列表在 `offset=9223372036854775807` 均返回 200、空列表和准确总数。再增 1 均返回 503，且缺少总数。接口声明允许非负整数，超出数据库整数范围的输入被当作服务故障。 | `api/projects.py:42` 仅声明下界，`modules/projects.py:197` 将值传入 SQL `OFFSET`。应对超范围参数返回明确的校验结果，或按已超出末页返回空页。 | `supplemental-offset/offset-boundary.json` |

## 六项架构与安全审查

| 隐患 | 结论和依据 |
| --- | --- |
| 1. 诊断租约与检查点 | 通过。认领事务以 `FOR UPDATE SKIP LOCKED` 更新并提交，规则复核暂停期间由独立连接用 `FOR UPDATE NOWAIT` 实际取得同一行。锁内只负责认领、检查点落盘或 CAS 写回，图执行在事务外。真实 PostgreSQL 上过期可重领，`attempt_count` 可区分复用 worker 名称后的新旧认领，旧尝试写报告失败，旧检查点写入被拒绝。新 saver 通过相同项目与诊断 thread 读取历史、父节点及 pending writes，图以 `durability="sync"` 恢复，只存在一条 input 检查点，最终复核调用计数为 1，报告完成后租约字段清空。实现的同步接口覆盖当前图执行路径，并显式限制 MessagePack 类型反序列化。[LangGraph checkpoint 接口](https://github.com/langchain-ai/langgraph/blob/main/libs/checkpoint/README.md) |
| 2. v2 多候选与 v1 摘要 | 需修复跨时区幂等。真数据库冻结基线 `v1` 与候选 `v3`、`v2`。三版本均能写答题，默认对比 `v3`，参数切换 `v2` 后得到不同退化数，未登记版本拒绝读取和写入。历史 v1 摘要实算保持 `ceb7a6fa02ed8311921a6dd9bafa2adee285e693d0b8a0d4005b9bb6e4967323`。 |
| 3. 结构化 409 | 返回形状通过，v2 幂等误判见上表。检查注册、运行和实验路由的冲突出口，业务 409 经公共处理器输出顶层字符串 `detail` 和稳定 `code`。邮箱重复、重复提交键、诊断不适用、负责人变更及已裁定改写均有实测。版本没有本地入口使用 `RUN_UNAVAILABLE`，复测业务前置条件使用 `CONFLICT`。前端 `src/api/client.ts:31` 以字符串类型判断保留 `ProjectRequestError.detail` 和 `code`。 |
| 4. 问题单主键解耦 | 通过。迁移回填存量 `diagnosis_id=id`，新建问题单为独立 UUID。部分唯一索引限制同项目同诊断，两个并发同负责人开单请求返回同一问题单，不同已登记负责人返回结构化 409。浏览器验证两题复测、裁定请求和复测读回都关联 `issue.id`，误用诊断 UUID 查问题单返回 404。 |
| 5. 版本时间与分页 | 需修复无参摘要兼容及分页边界。版本 `created_at` 包含时区。三处 `sort` 均用字面枚举与 SQLAlchemy 列选择，排序带 ID tie-breaker，未使用用户字符串拼装 SQL。等值排序、空页、限制值和非法参数实测。授权条件计入总数，分页与计数用同一 `REPEATABLE READ` 事务。运行列表无参仍返回最近 50 条并报告全部 51 条。 |
| 6. 项目角色 | 0009 上通过。核对全部 10 个项目写入口及路由清单，覆盖运行提交和取消、题本发布、实验冻结、答题及证据写入、诊断、问题单、复测、裁定。合法输入下 `readonly` 全部返回 403、`FORBIDDEN_READONLY_ROLE` 与字符串 `detail`，非成员全部 404。真实账号的成员、管理员写入及只读账号的授权查询成功，已有角色在重复登记后保留。权限检查使用同写事务内的成员行共享锁，将并发变更角色与业务写入按锁顺序执行。回退至 0008 时只读角色停在迁移归档，0008 在线服务无法执行 0009 角色约束，实际带角色数据回退需要停写至角色生效。 |

## 全量执行记录

| 项目 | 结果 | 原始证据 |
| --- | --- | --- |
| Alembic 空库往返 | `upgrade head → downgrade 0008_auth_users_sessions → upgrade head → check` 全部退出 0，check 无待生成操作。 | `backend-full/commands.json`、`backend-full/alembic-check.log` |
| 存量迁移 | `test_populated_migration_round_trip` 通过。0008 存量问题单恢复诊断关联、成员默认 `member`，保留已登记复测。含新旧问题单的 0009 数据降级再升回后，恢复独立 ID、复测引用、readonly 角色、版本时间、租约、checkpoint 与 v2 原摘要。 | `backend-full/pytest.log`、`backend-full/pytest.xml` |
| Ruff 和后端全量 | `ruff check src tests migrations` 通过。隔离 PostgreSQL 上 31/31，零失败、错误、跳过。 | `backend-full/ruff.log`、`backend-full/pytest.xml` |
| OpenAPI | 从候选 API 实时导出，通过 `openapi-typescript` 7.13.0 生成类型。两份输出与冻结件逐字节一致。 | `openapi-byte-check.log`、`openapi-hashes.json` |
| 前端静态检查和单测 | `oxlint src tests e2e --deny-warnings` 检查 41 个文件，0 error、0 warning。`tsc --noEmit`、`vite build` 退出 0。`npm test` 4/4，零跳过。 | `oxlint-json.log`、`frontend-exits.json`、`tsc.log`、`vite-plain.log`、`npm-test.log` |
| Edge 全量 Playwright | 默认 Vite 构建的完整套件 30/30，单 worker、零跳过、零重试，JSON 中每例恰有一次通过记录。采用 Vite runner 的前一轮也为 30/30，Windows 回环连接关闭出现了已记录的 `WinError 10054`，默认构建那轮未出现。 | `browser-plain/playwright.json`、`browser-plain/playwright.log`、`browser-full/playwright.log`、`verified-results.json` |

## 真实 Edge 双视口视觉复查

使用 Microsoft Edge 158.0.4370.45 和同源 Uvicorn、独立 PostgreSQL。登录、授权目录、诊断、开单、两题答题、裁定与只读项目读取均走真实 API。补测的浏览器路由没有拦截，页面异常、控制台错误和失败请求各为 0。诊断 ID `19cc30ff-f15d-583c-8976-9c59f8d36531`，问题单 ID `b392d2d5-65b1-46d3-a9a7-2dcbb47a07f0` 与复测 `issue_id` 相同。两题均判为通过，刷新后显示已记录的 `adoptable` 裁定。证据见 `supplemental-final/observations.json` 和同目录 `uvicorn.log`。[Microsoft Playwright](https://github.com/microsoft/playwright)

以下 14 张截图逐张查看，PNG 尺寸、SHA-256 和视口宽度核验见 `verified-results.json`。两个视口的文档均无横向溢出。

| 状态 | 1440×900 路径 | 390×844 路径 | 视觉结论 |
| --- | --- | --- | --- |
| 登录 | `supplemental-final/login-1440x900.png` | `supplemental-final/login-390x844.png` | 桌面表单和在线状态同时可辨。窄屏表单位于说明卡下方，滚动后邮件、密码与提交按钮完整可见。 |
| 登录后目录回跳 | `supplemental-final/catalog-1440x900.png` | `supplemental-final/catalog-390x844.png` | TradeAgent 保持选中，授权项目、版本卡及公开示例在两端顺序一致。 |
| 诊断完成 | `supplemental-final/diagnosis-1440x900.png` | `supplemental-final/diagnosis-390x844.png` | 登记标题与负责人入口清楚。原始证据中改动前通过、改动后未通过和来源页码可辨，窄屏呈纵向堆叠。 |
| 独立问题单与建立复测 | `supplemental-final/issue-opened-1440x900.png` | `supplemental-final/issue-opened-390x844.png` | UUID 在可用宽度内折行，负责人、修复版本、对照题和建立按钮完整。 |
| 两题复测 | `supplemental-final/two-retest-results-1440x900.png` | `supplemental-final/two-retest-results-390x844.png` | 原错题修复后通过，引用题修复前后均通过。两题、前后值和可采纳状态可区分。窄屏结果按钮折行，判断表单可继续下滚。 |
| 裁定刷新后 | `supplemental-final/recorded-verdict-1440x900.png` | `supplemental-final/recorded-verdict-390x844.png` | 已记录标题、可采纳状态、先前两题快照、依据及记录时间均可辨。 |
| 只读成员项目页 | `supplemental-final/readonly-project-1440x900.png` | `supplemental-final/readonly-project-390x844.png` | 只显示该账号获准的项目，版本区与改动对比、运行历史入口可见，页面无权限错误。 |

## 清理与下一步

临时 PostgreSQL、Uvicorn、Edge 及运行器已退出，测试数据目录和浏览器临时 profile 已移除。复查本轮记录的 17 个回环端口，监听数为 0。见 `process-release.json` 和各轮 `postflight.json`。工作树交付为本报告，候选产品与测试源码清单复算一致。

修复后冻结新候选，至少重验两种 PostgreSQL 会话时区的 v2 重试、旧版无参实验列表逐字段比较、三列表超范围 `offset`，再跑阶段全量验收。

