# 工作包 16 · 候选 22 独立复测报告（关闭 P1-1 盲评投票守卫 / P1-2 关账可见待办）

- 候选：`s4-5-candidate-22`（工作包 16 定向返修，基线 `dev @ 74e36499efe26992eeb34789231b740d0a2218c2`）
- 原生会话：`bc3cbb2f-17df-4d71-addb-0304bd4a7391` 第 **2** 轮，原生选择 `workbuddy / deepseek-v4.1-flash / max`
- 主控：Gemini（`orca_session_id:97b93482-d3c7-4bb7-bfb6-e82a2278d78b`，Run `run_1b66df764517` 第 4 代）
- 验收目录：`E:/Codex存储/KEI-Fabric-audits/scenario-library/backend-wave-13/independent-16-candidate-22/`
- 结论：**PASS**（P1-1 / P1-2 均在候选 22 上关闭，并在候选 21 上独立复现原缺陷；回归 94/94 零跳过；契约与既有 Portal 无退化）

## 一、清单、精确差异与源码指纹

| 检查 | 结果 |
|---|---|
| 冻结清单 SHA-256 | `10a00797c179daadb81df3acc00673e956c10e7f752a7260bd190c4ad0128328`，与声明一致 |
| 清单条目 | 258 项，与声明一致 |
| 工作树 / `frozen-candidate-22/source` / 本人副本 | 零缺失、零差异（258/258） |
| 相对 `frozen-candidate-21` | **精确 4 个文件**：`api/calibration.py`、`modules/calibration.py`、`modules/project_cutover.py`、`tests/test_project_cutover.py`，与冻结记录一致 |
| 钉住不变项 | `0027_project_cutover.py`（`b81f6fad…`）、`frontend/openapi.json`（`0e839fdd…`）、`frontend/src/api/generated.ts`（`a223c31f…`）与候选 21 **逐字节一致** |
| 服务实际加载指纹 | `79b7f1ce7071f21485c51af124bcf273f9b0149010cc1e492f0eec6bea2ec952`（`src/**/*.py` 内容指纹，来自本人副本） |

## 二、P1-1 盲评投票单一权威守卫（关闭）

修复点：`cast_vote` 现在先做指派/样本校验，再以 `authorize_writer` 取项目策略行（与校准维护相同的锁序：策略行 → 研究行），写入改为 `on_conflict_do_nothing().returning()`，冲突时抛 `SnapshotRetryRequired` 由 `write_snapshot` 以新快照重试。

| 场景 | 结果 |
|---|---|
| `enforce_single_writer=true` + `authoritative_writer=legacy`，已指派盲评员投票 | **`409 CUTOVER_WRITER_LOCKED`**，返回 `mode=dual_read`、`authoritative_writer=legacy`；直查 `evaluation_calibration_votes` 确认**票据未写入**（0 行） |
| 同一场景下盲评只读 | 指派者 `GET /review-samples` 与拦截前逐字节一致 |
| 未指派角色（owner/member/readonly/curator/outsider/guest） | 投票与读取均 `404`；无会话 `401`；不存在样本 `404` |
| 切到 `scenario_primary`/`scenario` | 同一指派者投票 `200`，重放返回同一票据，改内容 `409 IDEMPOTENCY_CONFLICT`，回读一致 |
| 并发重复投票（两轮，两个 racer） | 两轮均返回同一票据且与回读一致 |
| 投票 × 切换真实竞争（6 轮） | 切换先提交，投票被正确拦为 `409 CUTOVER_WRITER_LOCKED`；PostgreSQL 日志记录 **6 条 `ERROR: 40001: could not serialize access due to concurrent update`**，**0 条 `40P01`（死锁）** |
| **候选 21 基线对照** | 同一流程在 `frozen-candidate-21` 上返回 **`200` 且票据落库** —— 原缺陷独立复现（`defect_reproduced=true`） |

## 三、P1-2 关账可见治理待办与受保护留出采用决定隔离（关闭）

修复点：`closeout_project` 对可见问题改用详情读取器判定 `open`/`verified`，仅在调用者不可见时回退到项目级 `unresolved`；查询条件放宽为「场景来源问题 或 无采用复测」，避免不可见的采用决定提前消除待办。

夹具：公开可读场景问题 + 仅由受保护留出复测（标为 `adoptable`）+ 该受保护计划的旧版排队批次。

| 角色 | 冻结前 issue / 关账待办 | 冻结后 issue / 关账待办 |
|---|---|---|
| 维护人 owner | `open` / 待办在列（counts.open_issues=1） | `verified` / 待办消除 |
| 普通成员 member | `open` / 待办在列 | `open` / 待办在列 |
| 只读 readonly | `open` / 待办在列 | `open` / 待办在列 |
| 编目人 curator（可见受保护复测） | `verified` / 待办消除，`in_flight` 显示受保护批次 | `verified` / 待办消除 |
| 非成员 outsider | 关账 `404` | — |
| 无 detail 权角色 | `protected_blocking_count=1`、`in_flight` 为空，但 `blocking_count=1` 仍计入 | 同上 |

受限视图 `restricted_view`：`blocking_count=1`、`protected_blocking_count=1`、`in_flight_ids=[]`、`counts.legacy_trial_batches=1` —— 受保护在途执行**计入汇总阻断但不暴露明细**。

**候选 21 基线对照**：同一夹具在 `frozen-candidate-21` 上，owner/member/readonly 的 issue 虽为 `open`，但关账待办被不可见的采用决定提前消除（`open_issues_governance=[]`、`counts.open_issues=0`）—— 原缺陷独立复现（`defect_reproduced=true`）。

## 四、候选 21 签署备份兼容恢复

| 备份 | SHA-256 | 恢复后 revision | 切换表行数（transitions / comparisons / preferences / settlements / policies） |
|---|---|---|---|
| 本人独立签署 `908c1c2f…` | 校验一致 | `0027_project_cutover` | 9 / 5 / 2 / 1 / 1 |
| 开发签署 `7209d121…` | 校验一致 | `0027_project_cutover` | 4 / 5 / 1 / 1 / 3 |

两份备份均在**独立库**恢复后经正式 HTTP 回读：切换配置、`GET /cutover/transitions`、`GET /cutover/view-preference`、`GET /cutover/dual-read-comparisons` 与库内计数逐项一致；开发签署备份的全局扫描显示 `cutover-audit`（4/5/1/1，`dual_read`+`legacy`+锁定）与 `cutover-peer`、`s2-comparison`（均为默认 `legacy_only`+`legacy`+未锁定）三个项目行，全部可追查。候选 22 的改动未破坏候选 21 历史对象的回读兼容。

## 五、回归、契约与前端

| 检查 | 结果 |
|---|---|
| 后端定向（含 `test_project_cutover.py`、`test_scenario_issues.py` 等 11 个文件） | **34 项**，0 失败 0 错误 **0 跳过**，JUnit `e1c824e3…` |
| 后端全量 `backend/tests/` | **94 项，0 失败 0 错误 0 跳过**，JUnit `a403ceeb…` |
| live OpenAPI | 86 paths / 334 schemas / **105 operations** |
| 既有契约（对比候选 21） | 105 个操作与全部 schema **零缺失、零 operationId 变更、零结构变更**（`added_operations=[]`） |
| `frontend/openapi.json` | `0e839fdd…`，与冻结一致；导出脚本重跑结果一致 |
| `frontend/src/api/generated.ts` | `a223c31f…`，与冻结一致 |
| `tsc --noEmit` / lint / test / build | 全部退出码 0；构建产物落在审计目录（29 文件，`index.html` `5d520ff4…`） |

live `/openapi.json` 为 FastAPI 紧凑序列化，与缩进格式的导出文件**语义等价**（同一 schema 对象），字节差异仅来自序列化格式。

## 六、既有 Portal 页面抽查（原生 `dsh-browser-cdp`）

桌面 1264×805、窄屏 500×805，每张均由本人 `read_image` 实读，落盘与入模附件 SHA-256 逐字节一致，三页窄屏 `document.documentElement.scrollWidth ≤ innerWidth`（无横向溢出）。

| 截图 | 尺寸 | SHA-256 |
|---|---|---|
| `01-workspace-1264.png` | 1264×805 | `b12d26343bce3c0926f7a2cb5677ff05205003c7c575cfd7030f1e174382fdb7` |
| `02-results-1264.png` | 1264×805 | `2b08338366b1d213a05c396eb9db376598759c35a290ab4bf1d43de80fdd2826` |
| `03-experiment-quality-1264.png` | 1264×805 | `dc508e8947d67b87c15f1fe514165efa505426234f094ab70de2a54275d71806` |
| `04-legacy-quality-1264.png` | 1264×805 | `3a320a9b16b71a76983f652edd5884696c48fa89190ba41319b9685b7d2d7765` |
| `05-workspace-narrow.png` | 500×805 | `f74d7ce5578ee8c705a6ed140441ed249ca59f899d25cd8119825c7c79842837` |
| `06-results-narrow.png` | 500×805 | `6b35f24eae4ab2db6c9a6a0810bca2c56dc4ab629610626d81545ec2caeddea3` |
| `07-experiment-narrow.png` | 500×805 | `f7c7ac2d4d984908ff912ecabefe2b5c2b435a61e877deb8ed6a375a64fbf16e` |

**如实说明**：工作包 16 的切换/关账/双读/旧链接界面在产品前端**尚未接入**，本单只做既有 Portal 页面在候选 22 下的回归抽查。

## 七、收尾

- 隔离 PostgreSQL 与 HTTP 服务全部停止：审计目录 `postmaster.pid` 计数 0，无残留 `postgres.exe` / `python.exe`。
- 人工预览 `127.0.0.1:8187`（PID 6956）保持运行，健康 `200 {"service":"kei-fabric","status":"ok"}`。
- 258 项清单与 `dev` HEAD `74e36499efe26992eeb34789231b740d0a2218c2` 始末未变（141 行未提交变更与验收前一致）。
- 产品工作树、`frozen-candidate-21`、`frozen-candidate-22` 与候选 21 前序原件全程只读；本单产出全部在 `independent-16-candidate-22/`。
- 权威运行目录 6 个，索引均标注 `candidate=s4-5-candidate-22`、`work_package=16`、`role=independent_acceptance`：`run-backend-focused-19fea7fc`、`run-backend-full-ccb7440b`、`run-retest-ba86c930`（128 条 HTTP）、`run-baseline-6a42b50f`（37 条 HTTP，候选 21 对照）、`run-frontend-694c2569`、`run-browser-e423f712`。迭代失败的中间运行已清理。

## 八、边界与未覆盖

**边界**

1. 盲评投票守卫的并发覆盖为「投票 × 切换」6 轮与「重复投票」2 轮，均落在本机隔离库与 loopback HTTP 上，未做分布式多节点压力。
2. 关账待办夹具的受保护复测为合成留出登记（`purpose=holdout` + 受保护 intake），未使用真人专家标注。
3. 备份恢复为独立库整库恢复 + HTTP 回读 + 表级指纹，未做跨版本（0026↔0027）二次往返（该轴已在候选 21 验收与开发自检中覆盖，本单仅复验签署备份兼容）。
4. 迁移逐字节比较不含 `auth_sessions.last_seen_at`（按设计随认证访问更新）。

**未覆盖**

1. 真实生产项目切流、真实外部供应商流量与账单。
2. 工作包 16 切换/关账/双读/旧链接的 Portal 前端页面（产品尚未接入，仅 API 验证）。
3. Docker / Kubernetes 发布矩阵。
4. 真人专家留出标注与真实留出集表现。
