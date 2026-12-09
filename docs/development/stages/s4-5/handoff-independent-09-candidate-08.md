# 09 候选 08 · 最终答复与降级兼容独立复测

本机 Run `run_1b66df764517`，dev @ `74e36499efe26992eeb34789231b740d0a2218c2`。全新原生 DeepSeek 会话先核实本人模型、轮次、Task、Dispatch，运行 context、check。审计根 E:/Codex存储/KEI-Fabric-audits/scenario-library/backend-wave-06。候选 08 的 217 项清单 `frozen-candidate-08/manifest.json` SHA-256 为 `125fab35148f87cd5bda8b968e8080f6f228a4c820be450fba9c1f2816bbe875`。始末核对文件集、摘要及实际服务加载版本。[修复工单](handoff-repair-09-candidate-08.md) · [09 原规格](handoff-backend-09.md)

用本人的隔离 PostgreSQL、回环 HTTP、真实 Worker 和合成财务资料复测；自有脚本、输出、备份和构建放 independent-09-candidate-08/。产品、账本、冻结物与前序签署只读。保护 8187。先读 09-candidate-07-need-fix.json。将前序证据的回读与本人新样本的执行分列。

1. **用户收到什么，评分就评什么。** 从原 07 后端保存失败／降级运行和当时的报告，切换到冻结 08。按原 UUID 核对运行、报告和原请求重放，再以新 UUID 复判同一运行。将用户最终正文、金额、出处、判定和 answer_step_id 与各次尝试的受评步骤逐项对应。覆盖一次成功、重试成功、前次产生金额而最终降级、取消或无答复、结果未确认，并核对调用、用量、动作与历史证据。用内容或出处能区分的尝试检验答案归属。确保历史导入和旧报告按原口径可读。
2. **原 0018 客户端读旧批次。** 以原冻结 06 的 0018 服务和原冻结 07 已启用的 0019 数据为版本参照；在同一计划中有旧批次、新的排队／在途／完成批次，经返修迁移停写降级，再用原版 0018 的成员、只读及其他项目入口回读。逐项核对旧列表顺序、详情和试次正文，以及归档批次的原 UUID、调用、动作和预算。验证重复降升、Worker 重启、同请求重放，以及按原版本备份另库恢复时的在途、待执行状态。检查同 UUID 发生合法历史冲突时的事务一致性。留存停写点、归档与恢复的逐行／逐请求依据。
3. **受影响的回归。** 正常项目 API 与独立 Worker 验预览、取消、租约接替、重复动作、费用及未知状态。记录正式入口的实际次数、业务效果和所用初态。实跑后端与前端契约；若复用 07 的兼容或回滚样本，另标 08 本人执行的范围。在本人 DSH 的 dsh-browser-cdp 走可达的旧批次列表、历史运行／评分与证据入口，按实际构建、服务、视口、错误恢复和本人阅图记录覆盖；评分字段只有 API 入口时按 API 签署。

在 independent-09-candidate-08/ 保存 report.md、independent-receipt.json、本人原生身份、命令和退出码、原始 HTTP、历史基线与收尾记录。针对两个原 P1 分别给出裁定并列出缺测和边界。关闭本人隔离实例，通过本工单 worker_done 回传主控。

Placement: this machine (local), the user named this project and local independent acceptance.
