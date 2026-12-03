# S4.0c 阶段规格：后端 6 项架构隐患加固（S4 业务模块前置底座）

## 1. 目标与向后兼容原则

本小阶段在进入 S4 主业务模块选型前，一次性彻底消除 S1–S3 遗留的 **6 项后端架构隐患**。所有改动必须**100% 保持既有 API、既有 v1 实验快照哈希、既有全部 24 项后端测试与 30 项 Playwright 浏览器测试零回归**。

全部数据库结构变更统一收口在单份可完整往返的 Alembic 迁移：`backend/migrations/versions/0009_s4_0c_backend_hardening.py`（`down_revision = "0008_auth_users_sessions"`，支持完整 `upgrade()` 与 `downgrade("0008_auth_users_sessions")`）。

## 2. 六项架构隐患交付范围

### 2.1 隐患 1：`verifier.py` 短事务认领 + 租约回收 + LangGraph PostgreSQL 持久化检查点
- `evaluation_diagnoses` 新增租约字段：`claimed_by` (`String(64), nullable=True`)、`claimed_at` (`DateTime(timezone=True), nullable=True`)、`lease_expires_at` (`DateTime(timezone=True), nullable=True`)、`attempt_count` (`Integer, nullable=False, server_default="0"`)，并建立覆盖待处理/过期租约的索引。
- 新增 `diagnosis_checkpoints` 表（主键 `(thread_id, checkpoint_ns, checkpoint_id)`，存储序列化的 LangGraph checkpoint 状态与元数据、时间戳），在 `backend/src/kei_hub/modules/verifier.py` 中实现基于 PostgreSQL 的轻量 `BaseCheckpointSaver`（复用仓库已安装 `langgraph` + `sqlalchemy`/`psycopg`，不新增外部 PyPI 依赖）。
- 将诊断执行拆为**三段短事务**：
  1. **短事务认领**：`FOR UPDATE SKIP LOCKED` 认领未认领或租约已过期的待诊断行，写入 `claimed_by`、`claimed_at`、`lease_expires_at` 并递增 `attempt_count` 后立即提交释放行锁；
  2. **无锁执行与持久检查点**：在事务外运行 LangGraph 诊断图，每步写入 `diagnosis_checkpoints`；
  3. **短事务 CAS 落盘**：仅当 `claimed_by == worker_id AND report IS NULL` 时写入 `report` 并清空租约，防止过期僵尸 Worker 覆盖已被重新认领的诊断。

### 2.2 隐患 2：`ExperimentManifest` v2 支持 ≥3 候选版本对比（完全兼容 v1）
- `backend/src/kei_hub/modules/experiments.py` 与 `experiment_comparison.py`：
  - `ExperimentRequest` 在保留既有 `baseline_version_id` + `candidate_version_id`（v1 路径）的基础上，新增可选 `candidate_version_ids: list[Key] | None = None`（允许传入 2–10 个互异且不等于基线的候选版本，总计 ≥3 个版本参与同一冻结实验）。
  - 既有 v1（2 版本）请求继续产出完全一致的 v1 `manifest` 与 `manifest_sha256`（保证 S2/S3 历史哈希零变化）；多候选（≥3 版本）请求产出包含 `schema_version: 2` 与 `candidates: list[VersionInfo]`（首候选兼容填充 `candidate`）的确定性冻结清单与 `manifest_sha256`。
  - `GET /api/v1/projects/{project_id}/experiments/{experiment_id}/comparison` 支持可选查询参数 `?candidate_version_id=<key>`（不传默认对比首候选），响应可携带 `available_candidates` 供多候选对比直接读取；`PUT .../outputs/{version_id}/...` 允许写入该实验冻结清单中的任一基线或候选版本答题结果。

### 2.3 隐患 3：409 冲突响应结构化 `{ code, detail }`
- 所有业务 `409 Conflict` 响应（重复注册邮箱、幂等冲突、重复诊断/问题单、已裁定复测不可改写、版本冲突等）统一返回 `{"code": "<UPPER_SNAKE_CODE>", "detail": "<可读中文说明>"}`（保留顶层字符串 `detail` 确保既有调用方零破坏，同时新增稳定机器码 `code` 如 `EMAIL_ALREADY_REGISTERED`、`CONFLICT`、`IDEMPOTENCY_CONFLICT`、`RETEST_ALREADY_DECIDED` 等）。
- 前端 `frontend/src/api/client.ts` 中 `ProjectRequestError` 同步解析并保留可选 `code?: string`（不破坏现有前端行为）。

### 2.4 隐患 4：`evaluation_issues` 主键与 `evaluation_diagnoses` 解耦
- 在 `0009_s4_0c_backend_hardening.py` 中：
  - 为 `evaluation_issues` 新增 `diagnosis_id` (`Uuid, nullable=True`)，并将存量行的 `diagnosis_id` 回填为既有 `id`；
  - 移除旧的 `(project_id, id) -> evaluation_diagnoses(project_id, id)` 主键外键强耦合，改为 `(project_id, diagnosis_id) -> evaluation_diagnoses(project_id, id)`，并建立部分唯一索引 `uq_evaluation_issues_project_diagnosis`（`WHERE diagnosis_id IS NOT NULL`）保持同一诊断开单的幂等去重；
  - `open_issue` 新建问题单时生成独立 `issue.id = uuid4()`（不再等于 `diagnosis_id`），同一 `diagnosis_id` 重复提交仍幂等返回已存在问题单（不同 `assignee` 仍返回结构化 409）。

### 2.5 隐患 5：`agent_versions.created_at` 与列表接口显式分页、确定性排序
- `agent_versions` 新增 `created_at` (`DateTime(timezone=True), nullable=False, server_default=func.now()`)，在 `VersionInfo`/`ProjectVersion` 中作为可选字段暴露（并在 v1 清单序列化时保持未设 `created_at` 的历史记录摘要不变）。
- 为列表接口 `/api/v1/projects`、`/api/v1/projects/{project_id}/experiments`、`/api/v1/projects/{project_id}/runs` 增加向后兼容的查询参数：`limit`（`1..100`）、`offset`（`>= 0`）、`sort`（白名单字段，配确定性 tie-breaker 排序），响应头附带 `X-Total-Count`；未传参数时返回结构与默认结果与既有测试 100% 兼容。

### 2.6 隐患 6：项目级多主体角色边界（`project_memberships.role`）
- `project_memberships` 新增 `role` (`String(24), nullable=False, server_default="member"`, `CheckConstraint("role IN ('readonly', 'member', 'admin')")`)，确保所有既有 S1–S3 成员平滑升级为 `'member'`。
- 在所有项目写入路由（提交本地运行、取消运行、写入答题结果、提交诊断、创建问题单、发起复测、记录复测裁定等）强制校验当前认证主体在该项目的 `project_memberships.role`：
  - 非项目成员：继续返回 `404 Not Found`（绝不泄露项目存在性）；
  - `readonly` 成员：允许全部项目只读查询（`200 OK`），但执行任意项目写入操作统一返回 `403 Forbidden`，响应体为 `{"code": "FORBIDDEN_READONLY_ROLE", "detail": "当前项目成员角色为只读，无权执行写入操作"}`；
  - `member` / `admin` 成员：完整读写权限。

## 3. 契约同步与测试自检要求
- 重新导出 `frontend/openapi.json` 与 `frontend/src/api/generated.ts`，确保 `test_contract.py` 与前端构建零漂移。
- 新增 `backend/tests/test_s4_0c_hardening.py`（隔离 PostgreSQL），逐项实测上述全部 6 项隐患：
  1. 短事务认领 + 租约过期重领 + 僵尸 Worker CAS 拒绝覆盖 + `diagnosis_checkpoints` 落库；
  2. 3 候选版本（基线 + 2 候选）冻结实验 v2 清单写入、任意候选对比查询与 v1 摘要不变；
  3. 409 结构化 `{ code, detail }` 校验；
  4. `evaluation_issues.id != diagnosis_id` 解耦、幂等复提交与 0008→0009 存量回填；
  5. `agent_versions.created_at` 与列表 `limit`/`offset`/`sort`/`X-Total-Count` 实测；
  6. `readonly` 成员可读不可写（403 + `FORBIDDEN_READONLY_ROLE`）、非成员 404、`member`/`admin` 正常写入；
  7. Alembic `upgrade head -> downgrade 0008_auth_users_sessions -> upgrade head` + `alembic check`。
- 跑完**全量回归**（后端 `ruff` + 全量 `pytest`、前端 `oxlint --deny-warnings` + `tsc` + `vite build` + `npm test` + 全量 Playwright 30 项单 worker 零重试零跳过）。
