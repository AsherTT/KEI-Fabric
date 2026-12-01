# S2.1 s2-a-candidate-01 独立验收报告（DSH 原生会话 · DeepSeek）

请求号 `4214901e-4f4c-5db5-83b2-a690accd09bb`。阶段 S2.1（本地冻结题本与实验清单），候选 `s2-a-candidate-01`。

## 执行身份与对象

- 实际执行者：DeepSeek，DSH 原生会话 `session-0f697364-9a7c-4d5a-8ef5-bd79d927ae3f`；provider **`trae`**，模型 **`deepseek-v4.1-flash`**
- 原生执行轮次：**第 24 轮**
- 账本：revision 48，`dev`，**HEAD `e9f9336e28f48e7485baeb99d826cffd80f83c3f`**（S1 已提交，S2 基于该提交）；开始与结束均 `passed revision=48`
- 候选：`docs/development/stages/s2-a/evidence/s2-a-candidate-01.json`，SHA-256 `0ba75bcd6aaafb26e22990cd1a8459255cb31dd0e71e882e54c23e1eb0a94893`，**122 成员**
- Spec / 交接：`f2478558…099a` / `6d3c4337…5b53`，与请求登记一致

**候选三方一致（执行前后各核一次）**：清单哈希一致；工作区 122 成员无缺失无漂移；E 盘冻结副本 manifest 同哈希、source 逐文件一致。

**相对 S1 的增量**：新增 `0003_evaluation_experiments.py`、`api/experiments.py`、`modules/experiments.py`、`tests/test_experiments.py`；变更 `migrations/env.py`、`api/app.py`、`openapi.json`、`generated.ts`。

---

## 四项验收结果

### suite-frozen — pass

官方隔离入口 `verify-postgresql.py` **exit 0**（`{"postgresql": "18.6", "port": 56654, "frozen_experiment_test": "passed"}`），实际运行 `tests/test_experiments.py`。

| 检查 | 期望 | 实测 |
| --- | --- | --- |
| 发布并读取有序用例/输入/预期/关键标记/判定规则/来源版本/页码 | 一致 | 发布 v1 后读回与发布体一致；无 source 的用例规范化为 `null` |
| UTF-8 摘录摘要由服务端实算 | 实算 | 摘录 `sha256` 不符 → **422** |
| 相同内容重试可对账 | 幂等 | 重复 PUT 返回与 GET 相同结果 |
| 同一版本改内容返回冲突 | 409 | 改判定规则条件 → **409**；改摘录正文 → **409** |
| 新版本可保存 | 可存 | v2 发布 **200**，`cases` 反序后 `cases[1].expected` 为「140 万元」 |
| 旧版本不受影响 | 保持 | `GET v1` 仍等于原清单内容 |

### experiment-readback — pass

| 检查 | 期望 | 实测 |
| --- | --- | --- |
| 同一 Agent 两个不同登记版本生成清单 | 可生成 | **201**，`baseline.id=v1`、`candidate.id=v2` |
| 固定题本、规则、原文摘录 | 全含 | `manifest.suite` 含用例顺序 `income, profit` |
| 两个版本的公开配置引用 | 不含内部字段 | `baseline.build_sha256=2*`、`candidate.build_sha256=3*`、`candidate.model_ref=local:fixture-v2`；**无 `entry_ref`/`credential_ref`** |
| 带时区的评测时间口径 | 统一 UTC | 提交 `+08:00` → 清单 `2026-11-27T11:00:00Z` |
| `manifest_sha256` 算法 | 紧凑排序 JSON 的 SHA-256 | 与独立重算**逐字节一致** |
| 发布第二版后重开原实验 | 原清单与原摘要 | `GET` 仍返回原 `manifest_sha256` |
| 并发重复提交同一实验编号 | 只存一条 | 2 线程并发 → 均返回同一结果，表内 **1 条** |
| 变更原编号的实验输入 | 冲突 | 换 `suite_version_id` → **409** |

### integrity-access — pass

**官方测试已覆盖**：摘要不符、重复用例、未知规则引用、页码不符 → **422**；相同版本作候选 → **422**；无时区 `as_of` → **422**；未知题本/版本 → **404**；匿名 → **401**；跨项目题本与实验 → **404**。

**我另做独立探针，补验三项官方测试未覆盖的必测项**（`logs/probe.log`）：

| 必测项（spec.md 原文） | 我的验证方式 | 实测 |
| --- | --- | --- |
| 「持久化清单摘要不符时返回服务错误」 | 直接改库把 `manifest` 篡改为 `{"tampered":true}`，再 `GET /experiments/{id}` | **503**；恢复原值后 **200** 且 `manifest_sha256` 与创建时一致 |
| 「写入失败无部分登记」 | 对已存在的 v2 用不同内容重发（冲突路径），检查 `suite_versions` 表 | 返回 **409**，表中仅 `v1,v2`，**无第三个版本的部分残留** |
| 「权限撤销后的请求按现有项目权限处理」 | 删除 `project_memberships` 中该主体后，用同一凭据读实验与题本 | 实验 **404**、题本 **404** |

### s1-upgrade-regression — pass

| 检查 | 实测 |
| --- | --- |
| 从 S1 的数据库版本升级 | 先 `upgrade 0002_evaluation_runs` → 写入项目/版本/一条运行 → `upgrade head`，**exit 0** |
| 已有项目与运行记录可读 | 升级后 `GET /runs/{id}/record` 返回 `input_text=升级前的运行`、`status=queued` |
| Alembic 校验 | `alembic check` → 「No new upgrade operations detected」 |
| 后端检查 | `scripts/backend.ps1 check` **exit 0**（Ruff + pytest + 协作套件 + 预检 10/10） |
| 前端检查 | `scripts/frontend.ps1 check` **exit 0**（oxlint、单测、**OpenAPI 类型一致**、`tsc --noEmit` + `vite build`） |
| 生成的 OpenAPI 类型 | `openapi.json` 与 `src/api/generated.ts` 一致（frontend check 内校验通过） |

---

## 环境与适用性

- **HEAD 变化**：本轮 HEAD 为 `e9f9336e`（S1 已提交），不再是此前的 `7508bae7`；工作区条目由 22 降为 12。这是 S1 提交后的正常状态，已如实记录。
- **浏览器适用性**：按交接第 3 条，S2.1 交付物是**后端与接口契约**，Portal 现有导航与业务请求范围沿用 S1。本轮**未执行浏览器实测**，符合本步范围；浏览器证据留待接入 Portal 的阶段。
- **Docker/Kubernetes**：按 roadmap 属 S5，本轮未执行也未宣告。

---

## 观察（非阻塞）

1. **`manifest_sha256` 的规范化实现与 Spec 措辞完全对齐**。`_manifest_digest` 用 `json.dumps(sort_keys=True, separators=(",", ":"), ensure_ascii=False)`，我独立重算后逐字节一致。这一点在跨语言复现时很重要（Python 的 `ensure_ascii=False` 与 JS 的 `JSON.stringify` 对非 ASCII 的处理需保持一致），记录备查。

2. **`as_of` 时区归一化在入库前完成**。提交 `+08:00` 存为 `Z`，因此「同一实验不同时区表示」被判为同一请求（`2026-11-27T11:00:00Z` 与 `+08:00` 版本返回相同结果）。这是正确行为，也解释了为什么测试用两种写法断言相等。

3. **冲突路径的原子性依赖单个事务**。`_transaction` 用 `engine.begin()` 包裹整个请求，因此 409 时不会留下部分行。我的探针确认了 `suite_versions` 无残留，但这是**事务保证**而非显式回滚逻辑，若后续把发布拆成多事务需重新验证。

4. **权限撤销即时生效**。删除成员资格后同一凭据立即 404，说明权限判定是每次请求查库而非缓存在会话里。

5. **未发现产品缺陷**。四项必测全部符合 Spec。

---

## 结论

- S2.1 四项（suite-frozen / experiment-readback / integrity-access / s1-upgrade-regression）在 `s2-a-candidate-01` 上 **全部通过**。
- 官方隔离入口实跑通过；**三项官方测试未覆盖的必测项由我独立探针补验**（持久化摘要不符 503、写入失败无部分登记、权限撤销 404），均符合 Spec 原文。
- S1 数据库升级路径验证通过：旧运行记录在升级后可读，Alembic 无漂移，前后端与 OpenAPI 类型一致。
- 候选 122 成员执行前后各核一次无漂移；`check` 恒为 `passed revision=48`。

## 证据

归档目录 `E:\Codex存储\KEI-Fabric-audits\s2-a\independent-candidate-01\`（18 份产物）：

- `proof/`：官方入口产物（`experiments.log`、`result.json`、`postgres-init/start/stop.log`、`postgres.log`）
- `probe/`：独立探针（`initdb.log`、`start.log`、`stop.log`、`alembic.log`）
- `logs/`：`verify.log`、`probe.log`（三项补验）、`api.log`、`web.log`、`shutdown.log`
- `probe.py`：独立探针脚本
- `EVIDENCE-SHA256.txt`：18 份产物哈希

检查点：`.tmp/review-checkpoints/cp-s2a-01.md`、`cp-s2a-02.md`（经 `dsh-context-handoff/scripts/agent.mjs` 以 s2-a store 记录，均返回 `DSH_CHECKPOINT`）。

## 写入边界

本轮只写本报告与上述 E 盘证据目录；`state.json`、候选文件、交接文档均未修改。`check` 复跑仍 `passed revision=48`，工作区仍 12 条，S2.1 任务保持 `awaiting_glm`。测试用 PostgreSQL 均已停止（`postgres processes left: 0`），`data/` 目录已删除；48 位十六进制凭据扫描**无命中**。
