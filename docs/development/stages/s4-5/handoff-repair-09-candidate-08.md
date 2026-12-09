# 工作包 09 · 最终答复归属与降级兼容返修

本机 Run `run_1b66df764517`，dev @ `74e36499efe26992eeb34789231b740d0a2218c2`。本工单是 09 候选 `s4-5-candidate-08` 唯一产品写入者。先运行 context、check，核对本人原生 Sol / max、Task 和 Dispatch。以同工作树和[原 09 规格](handoff-backend-09.md)为基础。审计根为 E:/Codex存储/KEI-Fabric-audits/scenario-library/backend-wave-06。复核者的[两项 P1 与原始 HTTP 对照](<E:/Codex存储/KEI-Fabric-audits/scenario-library/backend-wave-06/technical-review-09-candidate-07/report.md>)及主控 09-candidate-07-need-fix.json 是本次验收依据。

**复判依据用户最终收到的内容。** 失败运行的最终答复为降级提示，正式 reports/v2 却取前次尝试的“120 万元”及第 2 页引用，把两条必过项均判通过。修复最终运行注解与评分来源的联系。核对是否交付答复、答复正文、引用和所属步骤。保留历次尝试、实际调用、用量与动作证据。涵盖成功、重试后成功、失败或降级、取消或缺少最终答案；覆盖返修前已保存的运行再次请求复判。按原规则处理未知／失败并保持原签署、旧快照与历史报告可读。

**降级后旧项目仍能列出原批次。** 同一计划含旧、新两种批次时，用已冻结的原 0018 服务验旧列表及明细。按现有迁移机制处理已存在的 0019 数据，使旧批次的编号、内容、顺序及读取权限保持兼容，同时保留新批次可追查的归档与恢复依据。再升级、重启或 Worker 领取都要防止归档业务重复执行。使用独立 0019 备份恢复，按原 UUID 对照在途和已完成记录、调用账、预占与动作。记录停写点、可恢复范围和相应版本的操作说明。沿用现有 PostgreSQL 与 [Alembic](https://github.com/sqlalchemy/alembic)。

在本人 E 盘隔离库、回环端口、正式 API 和真实 Worker 上验两项修复，加入可在仓库内复跑的定向回归。用同一计划对照升级、降级、再升级和另库恢复，旧客户端使用原版本。实跑必要的工作包 09 回归、全后端及前端契约检查；留存命令、退出码、逐个请求响应及哈希、改动清单和覆盖边界。当前任务只含上述两项修复，8187 是用户旧人工预览。

结果交 E:/Codex存储/KEI-Fabric-audits/scenario-library/backend-wave-06/repair-09-candidate-08/，由本 Task 的 worker_done 归还写权。主控收件后冻结新候选，另派 DeepSeek 独验及新 Sol / max 对同候选技术复核。

Placement: this machine (local), the user named this project and local backend repair.
