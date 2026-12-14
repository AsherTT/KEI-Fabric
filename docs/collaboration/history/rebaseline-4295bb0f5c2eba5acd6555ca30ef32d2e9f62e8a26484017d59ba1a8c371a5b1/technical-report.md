# S4.5 工作包 16 · 候选 22 技术复核

**裁定 PASS。原 P1-1 盲评投票守卫和 P1-2 关账可见待办均关闭。未发现新增 P0 或 P1 产品缺陷。** 本次复核对应 `s4-5-candidate-22`，`dev @ 74e36499efe26992eeb34789231b740d0a2218c2`。由独立原生 Codex 会话 `01a25658-ad10-7460-96b8-295c1b38cf38` 第 3 轮 `01a257ae-12a8-7c62-bf29-5e7f108ab69b` 执行，实际模型 `gpt-6.2-sol / max`，与开发会话独立。[原生身份](native-review-identity.json) · [冻结清单](integrity-start.json)

## P1-1 盲评投票守卫 · 关闭

`api/calibration.py` 将投票交给既有的可重复读重试入口。模块先核对指派、样本和留出阶段，再取项目策略共享锁，然后取得研究行锁并读取或写入票据。校准维护事务采用相同锁序。并发撞上唯一键或实际 `40001` 时重新读取快照，使同内容重放与改内容冲突各自返回原有语义。

| 正式 HTTP 场景 | 结果 |
|---|---|
| 旧权威独占且已指派 | 投票返回 `409 CUTOVER_WRITER_LOCKED`，响应含 `dual_read / legacy`。该评审员的目标票据在库中仍为 0 条。盲评清单和既有票据可读。 |
| 指派或样本条件不满足 | 未指派和缺样本返回 404，无会话返回 401，盲评 GET 继续按指派可见。 |
| 场景权威独占及旧权威关闭独占 | 已指派投票返回 200，原样重放与回读一致，改内容返回 `409 IDEMPOTENCY_CONFLICT`。 |
| 同一评审并发提交 | PostgreSQL 产生 1 次 `40001`，两次 HTTP 200 返回同一票据。 |
| 切换先取得策略写锁 | 投票等待策略行后产生 1 次 `40001`。重试看到旧权威并返回 409，目标票据仍为空。 |
| 投票先取得策略共享锁 | 切换等待投票事务，票据提交后切换成功。切换后回读已提交票据，数据库恰有 1 条。 |

本次定向运行的 PostgreSQL 日志出现 2 条 `40001` 和 0 条 `40P01`。锁等待、SQLSTATE 和正式 HTTP 原件均已归档。[投票守卫](candidate/backend/src/kei_hub/modules/calibration.py) · [正式 HTTP 与锁等待](run-technical-http-eb97e7e7/replay-result.json) · [PostgreSQL 项目](https://github.com/postgres/postgres) · [可重复读](https://www.postgresql.org/docs/18/transaction-iso.html)

## P1-2 关账可见待办 · 关闭

`closeout_project` 将场景问题交给原问题读取器判定调用者可见的状态。读取器会核查采用决定对应的复测权限。调用者可见的 `open` 问题进入待办及计数，`verified` 问题退出待办。不可见问题的治理汇总沿用原项目口径。受保护批次的总量照常阻断切换。

| 角色 | 冻结前问题状态 / 关账待办数 | 冻结后问题状态 / 关账待办数 |
|---|---|---|
| 维护人 | `open` / 1 | `verified` / 0 |
| 成员 | `open` / 1 | `open` / 1 |
| 只读 | `open` / 1 | `open` / 1 |
| 编目人 | `verified` / 0 | `verified` / 0 |
| 非成员 | 问题详情与关账均 404 | 问题详情与关账均 404 |

冻结前，维护人的正式切换请求返回 `409 IN_FLIGHT_WORK_ACTIVE`，阻断总数与受保护阻断数均为 1，明细为空。冻结后仍阻断，维护人可读批次明细。成员和只读在两个阶段均只获知阻断汇总，编目人可读受保护复测和批次。[关账统计](candidate/backend/src/kei_hub/modules/project_cutover.py) · [五角色 HTTP 与切换响应](run-technical-http-eb97e7e7/replay-result.json)

## 契约、历史回读与签署原件

| 检查 | 结果 |
|---|---|
| 候选范围 | 258 项清单在工作树、冻结源、DeepSeek 副本和本次副本逐项对齐。相对候选 21 精确变动 `api/calibration.py`、`modules/calibration.py`、`modules/project_cutover.py` 和 `tests/test_project_cutover.py`，四项均已审阅。 |
| 迁移与契约 | `0027_project_cutover.py`、`frontend/openapi.json` 和 `frontend/src/api/generated.ts` 与候选 21 逐字节一致。实时 OpenAPI 与冻结导出内容相同，为 86 paths、334 schemas、105 operations。 |
| 两份 0027 停写备份 | 分别恢复候选 21 开发与独验签署原件。切换及历史表指纹与签署快照一致，恢复后复查迁移结构通过。开发档 34 条、独验档 31 条 HTTP 回读与各自原件逐字节一致。 |
| 独验正式证据 | 核对 5 个候选 22 运行和 1 个候选 21 基线对照，187 份请求、187 份响应及 78 项命令记录。JUnit 定向 34/34、全量 94/94，零失败、错误和跳过。候选 21 的两项原缺陷依据签署的基线对照归档。 |
| DeepSeek 原生证据 | `workbuddy / deepseek-v4.1-flash / max` 第 2 轮的 7 张截图均与该轮入模附件 SHA-256、尺寸一致。主控记录对应的日志前缀摘要一致，追加的收尾事件确认第 2 轮于序号 4205 完成。开发证据清单 568 项摘要一致。 |

**P2 文档归属**　独验报告收尾对运行标签的总述涵盖 6 个运行。签署索引明确区分 5 个候选 22 运行和 1 个标记为候选 21 的基线对照。本次按索引标记归档。[独验回单](independent-worker-done.json) · [摘要、原件与截图对账](independent-originals-readback.json)

## 收尾与边界

最终隔离 PostgreSQL 18.6 实跑保存 178 条正式 HTTP 响应，含 65 条签署备份回读。首次补充试跑复用了一个合成轨迹，触发样本来源冲突。改用独立轨迹后完整通过，再补齐冻结前后的正式切换阻断检查。[首次夹具记录](run-technical-http-83b4bcda/replay-result.json) · [最终原件](run-technical-http-eb97e7e7/replay-result.json)

始末检查通过 revision 302。工作树状态、文件和 Git 索引摘要一致。16 个隔离端口均已停止监听，数据库无残留 `postmaster.pid`。8187 仍由同一 PID 6956 持有，进程启动时间一致。[清单收尾](integrity-end.json) · [运行收尾](closeout.json)

本次通过覆盖合成数据、单机隔离 PostgreSQL 与正式 HTTP。真实项目切流、多节点压力、新切换页面的 Portal 联调及 Docker / Kubernetes 发布矩阵仍待各自阶段验收。
