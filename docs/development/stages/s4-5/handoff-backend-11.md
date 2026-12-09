# 工作包 11 · 专家校准与独立留出样本

在当前工作区 dev @ 74e36499efe26992eeb34789231b740d0a2218c2 开发 s4-5-candidate-11。领取时运行 collaboration.ps1 context 和 check，核本工单及本人实际 gpt-6.2-sol / max 的原生轮次。10 已放行，本单是 11 后端的唯一产品写入者。[阶段规格](spec.md) · [固定排期第 11 项](<E:/Codex存储/KEI-Fabric-design/20261205-场景与标准库实施/全产品前后端清单与开发顺序.md:67>) · [10 放行原件](<E:/Codex存储/KEI-Fabric-audits/scenario-library/backend-wave-07/10-candidate-10-accepted.json>)

**要交付的业务结果**　项目维护人可以核对评分器把哪些样例判错、漏判或留作待判，查看原始专家意见与仲裁依据，并在同一条旧轨迹上验证规则校准的效果。专家经正式 API 盲评；冻结校准标准后，才用独立留出样本验证该版本。

- 按来源分组，保存样本用途与访问范围。开发、校准与独立留出集的同源记录须可识别。盲评时按项目权限控制可见的参考答案、已有评分与他人投票。保留分歧时各自的原票、仲裁与最终依据；涉及写入的正常入口应支持重试并处理竞争。
- 复用现有场景版本、逐项判定、固定报告与原轨迹。绑定使用的评分器版本、冻结标准和精确样本来源。回读校准前后的分母、误报、漏判、待判及具体错例，覆盖合理替代路径。重判旧证据应可追溯到原报告，原版仍能按原 ID 重开。规则复判与外部模型调用分别记录。对照活跃项目的公开模型并采用满足本单的最小实现。[Langfuse](https://github.com/langfuse/langfuse) · [Label Studio](https://github.com/HumanSignal/label-studio)
- 使用本机合成数据和独立角色账号实跑正式 HTTP、隔离 PostgreSQL 与受影响的契约，留存原始请求/响应、预期与实际、命令及退出码。覆盖分歧仲裁、同源样本隔离、冻结前后权限、空样本、历史报告和两个项目；按改动检查迁移往返、备份恢复、后端全量及 OpenAPI/TypeScript 契约。合成投票要标明来源，真人专家标签、真实留出表现与供应方费用依实际授权和证据另列。
- 返单目录为 E:/Codex存储/KEI-Fabric-audits/scenario-library/backend-wave-08/11/。提交开发交接、变更清单、自检原件与未覆盖项，通过本 Dispatch 的 worker_done 返还唯一写权。保护 8187 与既有未提交工作。本单限后端及所需契约，前端选型、Git、真实供应方和部署遵循项目原门禁。

Placement: this machine (local), the user authorized backend-first development in this workspace.
