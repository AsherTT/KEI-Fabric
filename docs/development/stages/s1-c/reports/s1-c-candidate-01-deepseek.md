# S1.3 s1-c-candidate-01 独立验收报告（DSH 原生会话 · DeepSeek）

请求号 `6068e36b-c3e8-5d49-8f97-3f948349f0ef`。阶段 S1.3（S1-C 本地提交与执行基础），候选 `s1-c-candidate-01`。

## 执行身份与对象

- 实际执行者：DeepSeek，DSH 原生会话 `session-0f697364-9a7c-4d5a-8ef5-bd79d927ae3f`（本会话，`DSH_SESSION_ID` 原生读取）
- **实际 provider / 模型：`trae` / `deepseek-v4.1-flash`**。本会话中途发生 provider 切换（前段 `workbuddy`，现为 `trae`），与 `dsh-admitted.json` 的 `selection` 一致；`dispatch-recovery.json` 记录旧可选 pin（`workbuddy`/`max`）与原生选择不符，按 `route_policy` 保留原生 provider 与推理选择，`attempt_reserved=false`，未占用派发配额。
- 账本：revision 32，`dev`，HEAD `7508bae79caf0d2aa9365c60c3cc1a52a6889f0c`
- 候选：`docs/development/stages/s1-c/evidence/s1-c-candidate-01.json`，SHA-256 `e94ab4bb420a3b88b38e92b53828753ba41284855fda7e87ddb9bfa6f601c716`，**117 成员**
- Spec / 交接：`spec.md`（`c31a46d5…68d6`）、`handoff.md`（`c42394c8…224a5`），与请求登记一致
- 状态：`context` revision=32 通过；`check` `passed revision=32`

**候选三方一致（执行前后各核一次）**

| 核对项 | 执行前 | 执行后 |
| --- | --- | --- |
| 清单 SHA-256 | `e94ab4bb…c716` | `e94ab4bb…c716` |
| 工作区 117 成员 | 无缺失、无哈希不符 | 同 |
| E 盘冻结副本 manifest | 同哈希 | 同哈希 |
| E 盘冻结副本 source | 117 成员逐文件一致 | 同 |

---

## 五项验收结果

### migration — pass

不是直接跑到 head，而是**先停在 0001 写入旧登记，再升级到 head**，专门验证「从项目登记迁移升级」这一要求：

| 步骤 | 实测 |
| --- | --- |
| `alembic upgrade 0001_project_registry` | exit 0 |
| 写入 3 条旧登记（2 个项目、1 个第二版本） | 3 条 |
| `alembic upgrade head` | exit 0 |
| 升级后旧登记条数 | **仍为 3**（未被破坏） |
| 新表 | `evaluation_runs`、`evaluation_run_attempts` 均已建出 |
| `alembic check` | "No new upgrade operations detected" |

全库 8 张表：`agent_versions, agents, alembic_version, evaluation_run_attempts, evaluation_runs, project_environments, project_memberships, projects`。PostgreSQL **18.6**。

官方 `verify-local-queue.py` 同样 exit 0（`{"postgresql": "18.6", "port": 63418, "local_queue_test": "passed"}`）。

### submit — pass

| 场景 | 期望 | 实测 |
| --- | --- | --- |
| 相同项目 + 相同提交键 + 相同输入（连发两次） | 同一运行 | 两次均 **202**，`id` 相同 |
| 相同键换输入 | 冲突 | **409** |
| 运行可重新查询 | 可读 | 提交后 `queued`，执行后 `succeeded` |
| 匿名提交 | 拒绝 | **401** |
| 跨项目提交 | 拒绝 | **404** |
| 未配置本地执行入口的版本 | 明确状态 | **409**「此版本未登记本地测试入口」 |

并发提交也验过：2 个线程同时用同一提交键提交，均 202 且只产生 1 个运行 ID。

### worker — pass

**真实 worker 子进程**（`python -m kei_hub.modules.run_worker`），不是桩：

| 场景 | 期望 | 实测 |
| --- | --- | --- |
| 领取并产出真实本地结果 | 成功 | worker exit 0，输出运行 ID `91a27ef9…`；运行转 `succeeded`，`result` 与 `RunResult(character_count, input_sha256)` **逐字段一致** |
| 并发领取 | 只有一个胜者 | 4 线程并发，**1 个胜者**，且胜者对应被提交的运行 |
| 过期租约重领 | 可重领且编号递增 | 租约置为过期后重领，`number` **1→2**，同一运行 |
| 旧执行者无法覆盖新结果 | 拒绝 | `finish_run(old)` 返回 **False** |
| 新执行者写入 | 接受 | `finish_run(new)` 返回 **True** |
| 尝试记录保留 | 保留 | `attempt_history = expired, succeeded` |
| 取消 | 支持 | 排队中取消 → `cancelled` |
| 有上限的恢复 | 达上限失败 | 连续 3 次租约过期重领后，运行转 **`failed`**，`attempt_count = 3`（= `MAX_ATTEMPTS`） |

### access — pass

- 提交、读取、取消均受既有身份 + 项目成员资格约束：匿名 401、跨项目 404（读与取消都是 404，与不存在同形，不泄漏存在性）。
- 未配置本地执行入口的版本返回 **409** 且文案明确，不是静默失败。
- 本地执行仅对 `local:kei-fabric-smoke-v1` + `registration_only` + 无凭据引用的版本启用（`run_queue.py:141-142`），与 Spec「仅对明确登记的本地测试入口启用执行」一致。

### contract — pass

| 检查 | 实测 |
| --- | --- |
| `scripts/backend.ps1 check` | exit 0（Ruff + pytest + 协作套件 + 预检 10/10） |
| `scripts/frontend.ps1 check` | exit 0（oxlint、单测、**OpenAPI 类型一致**、`tsc --noEmit` + `vite build`） |
| 原有项目登记接口保留 | health **200**、匿名项目列表 **401**、后台请求 **403**、成员列表 **200** `[tradeagent]`、详情 **200**（1 个版本）、跨项目 **404**、`/registry-access` **303**、响应无 `credential_ref`/`entry_ref`/`DEVELOPMENT_SECRET_REF` |

S1-B 的 401/403 分流在 S1-C 迁移后仍然生效，未被新表或新路由破坏。

### 派发链路（交接要求的附加项）

`node --test scripts/collaboration/test_dispatch_review.mjs`：**3/3 通过** —— 忙等重试、连接异常最多三次、发送结果不明时留给对账。与 `dispatch-recovery.json` 记录的恢复行为一致。

`scripts/skills.py check`：**45 skills / 734 files verified**。

---

## 观察（非阻塞）

1. **`claim_run` 按 `created_at, id` 取最旧的可用运行，不按调用方指定**。这是队列语义（先来先服务），本身合理；但意味着测试里若想「精确领取某条运行」，必须先清空或让其它运行不可领取。我第一版独立探针就踩了这个坑（先领取再启动 worker，导致 worker 报「当前没有可完成的本地任务」），第二版调整顺序后全部符合预期。这不是缺陷，是**队列语义需要被测试正确使用**，记录以便后续写测试的人注意。

2. **`attempt_count` 在运行失败后保留为 3**。我实测 `failed` 状态的运行 `attempt_count = 3`，与 `MAX_ATTEMPTS` 一致，符合「有上限的恢复」预期；`evaluation_run_attempts` 同时保留逐次记录。

3. **`verify-local-queue.py` 的 `run-queue.log` 只有两行**（`No new upgrade operations detected.` + `.`），因为 pytest 以 `-q` 运行且测试内所有断言都通过。真正有信息量的是 `result.json`。若希望日志更可读，可去掉 `-q` 或加 `-rA`。

4. **本会话 provider 切换**。前段由 `workbuddy` 承载、后段为 `trae`，两者都是 `deepseek-v4.1-flash`。`dispatch-recovery.json` 的 `native_probe` 记录的正是切换后的 `trae`，与 `dsh-admitted.json` 一致。这一条如实记录，供 Codex 侧核对原生身份。

---

## 结论

- S1-C 五项（migration / submit / worker / access / contract）在 `s1-c-candidate-01` 上 **全部通过**。
- 关键语义均已独立实测且符合 Spec：**迁移保留旧登记**、**提交幂等与冲突**、**并发领取单胜者**、**过期租约重领且旧执行者无法覆盖**、**尝试记录保留**、**取消**、**重试上限**、**跨项目拒绝**、**未配置入口明确报错**。
- 原有 S1-B 项目登记接口在 S1-C 迁移后行为不变。
- 候选 117 成员执行前后各核一次无漂移；`check` 恒为 `passed revision=32`。

## 证据

归档目录 `E:\Codex存储\KEI-Fabric-audits\s1-c\independent-candidate-01\`：

- `proof/`：官方脚本产物（`postgres-init.log`、`postgres-start.log`、`run-queue.log`、`result.json`、`postgres.log`）
- `probe2/`：我自建的独立探针（含 `alembic-0001.log`、`alembic-head.log`、`initdb.log`、`start.log`）
- `contract/`：S1-B 接口回归（`alembic.log`、`register.log`）
- `logs/`：`verify-local-queue.log`、`independent-probe.log`（16 项独立断言）、`contract.log`、`api.log`、`web.log`、`dispatch-test.log`、`skills.log`
- `probe.py`、`contract.py`：本轮自建脚本
- `EVIDENCE-SHA256.txt`：34 份产物哈希

检查点：`.tmp/review-checkpoints/cp-s13-01.md`、`cp-s13-02.md`（经 `dsh-context-handoff/scripts/agent.mjs` 记录，均返回 `DSH_CHECKPOINT`）。

## 写入边界

本轮只写本报告与上述 E 盘证据目录；`state.json`、候选文件、交接文档均未修改。`check` 复跑仍 `passed revision=32`，工作区仍 22 条，S1.3 任务保持 `awaiting_glm`。测试用的 PostgreSQL 实例已停止，临时数据目录已删除，凭据仅用于隔离进程。
