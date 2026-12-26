# S4.5 数据库迁移回退核对表

适用于 `dev-new` 中 0013–0027 的迁移链。以下是回退准备与核验要求。实际操作另按目标环境和授权执行；本表不代表已完成演练。

## 先确认要恢复什么

- 只需要恢复项目旧流程时，核对[项目切换入口](../../backend/src/kei_hub/api/cutover.py)的 `POST /api/v1/projects/{project_id}/cutover/rollback`。核对配置版本、变更 ID、权限、关账与在途记录，确认回执中的模式及唯一写入方。未结算试跑保留原始回执，不能以删除记录替代关账。
- 需要更换应用构建时，先验证目标构建能否解析现有库中的新格式记录。健康检查通过不足以证明历史数据可读。
- 只有确需改变数据库结构时才按下面的迁移链复核。协作账本的[基线衔接与回退](../collaboration/README.md#s45-基线衔接)不操作业务数据库。

## 执行顺序

1. 明确源库、目标库、构建、当前修订、目标修订和恢复点。按当前构建的 [迁移文件](../../backend/migrations/versions/) 逐级列出会经过的 `down_revision`。跨多级回退时，先在副本检查全路径，特别是 0024、0022 两道数据保护，再考虑原库操作。
2. 停止 API、Worker、巡检、登记和外部写入，核对在途事务、执行租约、已发调用、预占及未知回执。固定项目、角色、原始 ID、快照摘要和可见范围。未结请求沿用原 ID 对账，避免再次触发外部动作。
3. 对停写库做完整备份。在 E 盘独立目录保存备份、目录清单、构建版本和 SHA-256，记录所需的角色、扩展和恢复参数，不写入密钥。用 `pg_dump -Fc` 生成的备份先核对摘要和 `pg_restore --list`，再用 `pg_restore --exit-on-error --single-transaction` 在独立空库验证恢复。任何步骤失败均保持停写并查明原因。
4. 用备份对应的服务按原项目、身份和 ID 回读。再用隔离副本及配套迁移代码演练目标修订，核对实际结构、旧服务读取、权限和下表的专项记录。遇到受保护数据或缺失可信恢复点，停止原库降级。不得清除业务记录、跳过保护或伪造迁移版本。
5. 切换前核对备份点后的新写入及外部结果。只允许一套库接受写入，确认 API、Worker、登记与巡检均指向该库，旧队列保持停用。归档原始回执、未恢复项和实际验证结果。重新升级建回空表或空列不会找回已删除的数据。

## 逐级核对

每行链接指向源修订。目标是该文件的直接前驱。按实际变更路径选用，不默认连续降到底。

| 源 → 目标 | 数据影响及必须核对的内容 |
| --- | --- |
| [0027](../../backend/migrations/versions/0027_project_cutover.py) → 0026 | 移除项目切换、切换历史、个人视图、配置试跑结算及双读对账。另库保留配置版本与五类原始记录，核对旧报告、问题、采用历史和留出可见性。 |
| [0026](../../backend/migrations/versions/0026_project_operations.py) → 0025 | 移除巡检配置、巡检运行和运营比较。保留采样范围、统计分母、费用来源、对照时间窗和可读权限。 |
| [0025](../../backend/migrations/versions/0025_case_candidates.py) → 0024 | 移除反馈候选与出处关联。核对候选 ID、事件键、审批和晋级目标，另查题本、校准样本及问题单是否仍可独立回读。 |
| [0024](../../backend/migrations/versions/0024_scenario_repair_decisions.py#L38) → 0023 | **有场景修复数据时拒绝原库降级。** 先执行下方专项检查。允许降级时才移除基准历史和场景扩展，恢复复测的实验 ID 非空约束。 |
| [0023](../../backend/migrations/versions/0023_scenario_comparisons.py) → 0022 | 删除场景比较。保留比较 ID、条件、计数和证据地址，核验原报告、批次和保护范围。 |
| [0022](../../backend/migrations/versions/0022_holdout_evidence.py) → 0021 | **留出证据表有任何记录即拒绝降级**，包括迁移补登记的历史记录。保持停写，选择已验证、与目标服务匹配的独立恢复库，核实留出数据没有扩大可见范围。 |
| [0021](../../backend/migrations/versions/0021_expert_calibration.py) → 0020 | 移除专家校准、样本及投票。核对样本分组、盲评票、仲裁、冻结摘要及原轨迹。 |
| [0020](../../backend/migrations/versions/0020_build_source_map.py) → 0019 | 移除助手登记中的源码映射。分别验证旧记录读取和新格式解析。冻结计划中的副本不能恢复登记列，重新升级后需核对新建计划实际取得的映射。 |
| [0019](../../backend/migrations/versions/0019_assessment_execution.py) → 0018 | 新执行批次、调用和动作保存在归档表。再升级按原 ID 恢复为 `exec_archived`，不恢复可领取租约。先查重号冲突；要保留原执行状态须验证停写备份及外部回执。 |
| [0018](../../backend/migrations/versions/0018_tool_lookup_receipts.py) → 0017 | 删除工具查询回执。保持相关入口停写，核对同 UUID 的请求摘要、返回和响应正文，防止重放生成第二份回执。复验旧服务对新字段的读取。 |
| [0017](../../backend/migrations/versions/0017_configuration_trial_claims.py) → 0016 | 删除配置试跑检查点及其摘要。核对预占、未结束请求和 `unknown` 回执；重新升级不能自动恢复进度。 |
| [0016](../../backend/migrations/versions/0016_configuration_trials.py) → 0015 | 删除配置试跑及模型连接。核对版本和计价快照、试跑记录及结算依据。 |
| [0015](../../backend/migrations/versions/0015_scenario_reports.py) → 0014 | 删除场景报告。核对原报告 ID、正文摘要和原运行链接。 |
| [0014](../../backend/migrations/versions/0014_scenario_library.py) → 0013 | 删除场景草稿和已发布版本。核对关联题本、冻结规则及适用范围。 |
| [0013](../../backend/migrations/versions/0013_connection_checks.py) → 0012 | 删除版本连接检查回执。核对原项目、助手构建、环境和检查 ID。 |

## 0024 的专项保护

当前迁移先锁定问题、复测、基准历史三表并检查事务隔离级别。演练使用 `READ COMMITTED`，固定快照事务会被拒绝。以下任一条件成立都不能原地降至 0023。

- 问题的 `scenario_source_key`、`scenario_source` 或 `scenario_source_sha256` 非空。
- 复测的 `scenario_snapshot`、`scenario_sha256` 或 `scenario_request_sha256` 非空，或 `experiment_id` 为空。
- `evaluation_baseline_history` 存在记录。

触发后保存并保留当前库。确需旧版时，使用**经验证的 0024 之前的备份**恢复到另一独立数据库，核对备份之后的业务差异、外部动作与数据保留方案。仅有当前版本备份时，不能据此认定具备切回旧版本的条件。
