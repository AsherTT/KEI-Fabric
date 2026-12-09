# 工作包 11 · 留出样本可见性返修

本机 Run run_1b66df764517，dev @ 74e36499efe26992eeb34789231b740d0a2218c2。本单承接工作包 11 开发，目标候选 s4-5-candidate-12。先核本人本轮原生 gpt-6.2-sol / max 与 Dispatch，执行 context/check。候选 11 原件已归档，P1 裁定见 [主控记录](<E:/Codex存储/KEI-Fabric-audits/scenario-library/backend-wave-08/11-candidate-11-need-fix.json>)。沿用[工作包 11 原规格](handoff-backend-11.md)。

独立登记人保存留出材料时，服务端即须按样本用途与评审阶段保护它。评分标准冻结前，维护人的正常项目视图只能呈现该角色当时可见的数据；留出答复、轨迹、诊断和可推出这些内容的摘要都应服从同一规则。冻结后依现有角色与阶段开放所需内容。采用最小的存储或读取策略，使普通项目读取与校准读取遵守一致的角色规则，并处理登记到纳入留出名单之间的时间窗。

用本机合成数据对修复版本做角色可见性回归：独立登记、标准冻结、按指派盲评、验证后重开。包括普通非留出报告和历史对象的兼容行为；留出数据若在旧版本已向维护人展示，说明历史样本的适用边界。保存各阶段预期、实际结果和受影响契约。按实际改动补查并发/重放、迁移及备份恢复、后端全量和生成类型；核原报告、原票与仲裁仍可追溯。已核实的评分计数、恢复与既有页面结论可引用原件，区分本轮实跑与历史证据。

仅修改本次后端隔离缺陷与必要的测试、契约或恢复说明。保持 8187 和旧签署原件，产物、缓存和隔离库放 E:/Codex存储/KEI-Fabric-audits/scenario-library/backend-wave-08/repair-11-candidate-12/。在该目录提交开发交接、改动清单、命令与退出码、验证结果及未测项，经新 Dispatch 的 worker_done 交回唯一写权。Astra 核自检后冻结、重新派独验和独立技术复核。业务工作包 12 等 11 正式放行和 Gemini 接管。

Placement: this machine (local), the user authorized work package 11 fixes in this workspace.
