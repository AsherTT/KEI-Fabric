# 工作包 10 · 候选 10 并行资料归属与回退独立复测

本机 Run `run_1b66df764517`，dev @ `74e36499efe26992eeb34789231b740d0a2218c2`，候选 `s4-5-candidate-10`，清单 223 项，SHA-256 `a65f4126dfbaa468ab5a5d108f3fdbb6a8ef0a3b22d7f2b598cffaed421efb26`。读取 context、check 并核本人 DeepSeek 原生会话、轮次、实际模型和派单。使用 E:/Codex存储/KEI-Fabric-audits/scenario-library/backend-wave-07/independent-10-candidate-10/ 的自有候选副本、输出、缓存及隔离库；按运行分目录保存原始请求与响应。保护 8187。[返修需求](handoff-repair-10-candidate-10.md) · [原缺陷裁定](<E:/Codex存储/KEI-Fabric-audits/scenario-library/backend-wave-07/10-candidate-09-need-fix.json>)

1. **资料归属。** 从正式 API 核对原来的两份同次并行对照，再用可区分的不同页或资料版本建立本人样例。对照合法链、同一分支的召回／重排／实收缺口、声明与已观察依赖不符、依赖缺失／不唯一和重试。逐项比对判定、查因焦点、报告证据及原声明。确认仅从能归属于回答的步骤推断覆盖情况，保留失败和待判的不同依据。
2. **历史与恢复。** 用冻结候选 09 保存的真实运行及已签报告，在 10 按原编号读回；对照实时 V1 诊断、新复判与 V2 已存评分的语义及来源。复测关联到 09 的历史重试和原回执。使用独立 PostgreSQL 从停写点分别走原 0019、混合 0020、降级、原库再升与备份另库恢复，核对旧列表／详情、新字段 503、路由 404、登记映射、新计划与既有冻结计划的定位；核对备份点以后写入仅在哪一库存在。按 release.md 逐项裁定恢复说明是否可执行。
3. **受影响回归。** 验证构建、项目、尝试及三类框架观察的归属，分列复用的历史原件、本人重新采集和修改的导入声明。按修复触及范围，用完整测试库执行后端全量、定向回归及前端生成类型／契约检查。本人原生 DSH 浏览器走可达的既有查因或运行详情，说明哪些字段经 API 核验；保存真实视口、网络、截图和显式阅图范围。

始末比对工作树与冻结清单，保持上版独验和复核原件只读。保留失败和修正后运行，注明服务源指纹、退出码和待验项。在本候选独验目录保存 report.md、independent-receipt.json，并经本工单 worker_done 回传。两项返修由另一名 Sol / max 技术复核后交主控裁定。

Placement: this machine (local), the user named this project and independent retesting.
