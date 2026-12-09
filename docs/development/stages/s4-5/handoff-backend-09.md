# S4.5 工作包 09 · 真实执行、取消、恢复与费用

本机 Run `run_1b66df764517`，dev @ `74e36499efe26992eeb34789231b740d0a2218c2`。先用 context、check 及原生首轮核实工作区、本人 `gpt-6.2-sol / max`、Task 与 Dispatch。06、07、08 已通过各自小步验收。由本单担任 09 后端候选 `s4-5-candidate-07` 唯一产品写入者。保护 8187 旧人工预览，保留当前工作树及已验收的冻结副本。[固定排期第 09 项](../scenario-library-implementation-20261205.md) · [08 放行记录](<E:/Codex存储/KEI-Fabric-audits/scenario-library/backend-wave-05/08-accepted.json>)

**业务出口。** 项目成员在提交前可从正式接口核对将执行的版本、环境、初态、配置、工具、动作与预算。提交后能按原任务查看进度，识别排队、执行、取消、预算停止及可恢复状态。按冻结场景执行本机获准的合成财务任务，独立轮从相同初态开始，连续会话轮带入此前上下文。将物理调用、尝试和业务动作分别留证。费用注明计量来源、单位、币种和适用价目，缺少实际用量、实账或价格时如实保留未知。

先核实现有 API、run_worker、run_queue 的租约和取消、assessment_trials 的批次和会话、07 的持久化预占与检查点、08 的工具与来源回执。复用已经满足需求的入口和逻辑，补齐差距。重复提交及租约接替不能重复生效；超时、重试、取消和预算停止时保留已经发生的调用、成本依据及业务动作。执行端结果未知时保留可核对的状态。让运行、尝试、原回执和报告能定位到同一冻结对象。持久队列恢复的实现可参考 [DBOS](https://github.com/dbos-inc/dbos-transact-py)，本期沿用项目 Worker 与 PostgreSQL。

**验收交接。** 在自己的 E 盘隔离 PostgreSQL 和回环端口，通过项目 HTTP API 与独立 Worker 进程实跑。保存正常提交及刷新重开、同 UUID 重放与冲突、独立轮复位和连续轮上下文、排队与执行中取消、超时与重试、Worker 中断后租约接替、预算触顶与未知费用的可复核样本。对照实际执行端调用数、账内预占或已知费用、已生效动作和最终回执，覆盖并发领取及执行后落账前中断。核对项目角色、跨项目隔离，保留原计划、06 报告、07 试跑和 08 查询回执的历史读法。按实际变更检查数据库迁移往返与备份恢复、全后端测试、OpenAPI、TS 和合法写操作清单。前端选型、真实供应方调用和部署分别遵守原授权。

开发报告、实际执行身份、变更指纹、运行命令及退出码、可复查的输入输出和未覆盖项保存到 E:/Codex存储/KEI-Fabric-audits/scenario-library/backend-wave-06/09/。用本工单 worker_done 交回。主控核实后冻结、派 DeepSeek 独验，再由另一位 Sol / max 技术复核。

Placement: this machine (local), the user named this project and local backend development.
