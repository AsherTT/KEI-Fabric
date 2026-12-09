# S4.5 首批后端开发 · 03 与 04

**两单额度中断后续做（2026-12-05）。** 用户已要求恢复原有两项工作。原 03 派单 ctx_92627045910d、原 04 派单 ctx_0d405d38a0ee 均已停止，两份停止回执和中断点文件指纹在 E:/Codex存储/KEI-Fabric-audits/scenario-library/backend-wave-01/quota-recovery-01/。同一 Run、同一 Task 的替代开发者在新首轮核实本人 gpt-6.2-sol / max 与分工后直接续做，主控按原生记录补登身份。此段适用于两个 Task，优先于下方较早的首次入场说明。

- 03 续用现有 0013、project_connections、projects 路由和 test_project_connections，先核实已接线部分，重点补实际数据库/API 自检、审阅代码和开发报告。
- 04 续用现有场景模块，接通路由、0014 迁移、元数据及测试，实跑草稿并发、不可变发布、访问权限和旧版本。不得重新生成或覆盖另一单的文件。先读现状并保留既有改动。
- 若仍出现配额错误，保留实际输出和阶段状态。合同约定的模型适用于实际开发轮次；其他模型不接替产品写入。完成后用本次派单 worker_done 回同一主控。

**04 同单重试的写权。** 首个 04 派单 ctx_8136ac1d319f 在消息唤醒时实际降为 Luna，已证实 stopped，原候选 189 项无改动、04 指定的新文件均未出现。本机同一 Task task_6b28b8c2b5dc 的新原生 Sol / max 首轮为替代开发者。rev151 已合法进入 S4.5。新 04 线程读取本交接并核对本人本轮为 gpt-6.2-sol / max 后，直接开始 04 已划分范围的开发，主控同轮补登记其真实身份。用首次开发轮完成实现、测试、worker_done；无需申请再次唤醒。03 表固定在 kei_hub.modules.project_connections，04 独占 env.py 接入。后续若模型不符，停止产品写入并回报实际状态。

主控原生线程 01a242b5-c7e3-7432-accd-1ec59c28cbf4，本机 Orca Run run_c11cd89c895b。工作区 dev，HEAD 74e36499efe26992eeb34789231b740d0a2218c2。源候选未提交，源工作树含 S4.1–4.4。读取[固定规格](spec.md)、[产品排期入口](../scenario-library-implementation-20261205.md)和本工单分工。先核对 context、check 与原生模型身份。

- 03 负责项目／环境／Agent 构建身份与本机连接检查。入口放在现有 projects router；拥有 projects 注册相关实现、独占迁移 0013 和自己的测试文件。[具体工单](<E:/Codex存储/KEI-Fabric-audits/scenario-library/backend-wave-01/03-task.md>)
- 04 负责场景草稿、不可变发布和条件版本。新的 scenario_library 模块与路由，独占迁移 0014（父版本 0013_connection_checks）、路由装配和元数据导入。[具体工单](<E:/Codex存储/KEI-Fabric-audits/scenario-library/backend-wave-01/04-task.md>)
- 相同目录按文件归属分开，模型／路由／迁移顺序清楚后才做成对集成。生成的前端契约统一在本批集成时由一名开发者处理，页面外观与交互留在后端出口之后。独立验收和最终技术复核另派。首批产品改变前由主控从 rev150 归档并推进 S4.5，原阶段签名继续可查。
- 01 本机隔离集群实跑，历史归档恢复到 0012。36 个读取结果备份恢复前后相符，其中 30 个与历史归档原响应相符。角色状态码为 200/403/404。试验临时集群和数据已停机清理，逻辑备份保存在 E 盘。开发阶段不得改原件、未授权外部调用或做 Git 写操作。
