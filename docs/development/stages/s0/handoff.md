# S0.1 交接

容量接续按 [2026-11-27 接续决议](../context-handoff-decision-20261127.md) 执行，70% 宿主信号触发保存交接、原生创建和后继验证。

当前对象为 `candidate-05`，冻结 SHA-256 为 `20a766d17f8153a964700aa0b57ff279a6308e8b40b360eed85f67519ec5349e`。本轮只修改协作门禁及其文档和测试。Codex 对照 DSH 与 Codex 原生日志核实执行会话并登记身份。[开发自检](reports/candidate-05-native-identity.md) · [冻结清单](evidence/candidate-05.json)

DeepSeek 接手先核对 context、check、候选和真实会话，按 [S0.1 Spec](spec.md) 实测五项。协作重点验证原生证据与回执的宿主、实际模型、会话、轮次校验及旧状态兼容。浏览器按项目规则实测，报告保留原生模型、会话及执行轮次。Codex 在回传后主动核对原生日志和正式回执。[现行协作决议](../coordination-decision-20261126.md)

整号阶段用户人审只列改动与问题。报告、原始证据和回执继续归档和流转。S1-A 以 [8211 定稿](references/portal-paper-turn-approved-20261125.md)移植，首批工作见 [S1-A 开工稿](../s1/s1-a-preparation.md)。

## candidate-04 交接历史

当前对象为 candidate-04，冻结 SHA-256 为 2293d8f047f529331c77f12d1fdce6b1d422401aa371105f9954b83b184145e4。本轮修复旧版接棒回执查询及直接运行预检时的临时目录问题。工作区与 E 盘冻结副本的 74 个成员逐文件一致。[复核与自检](reports/candidate-03-codex-review.md) · [冻结清单](evidence/candidate-04.json)

DeepSeek 与 GLM 均可做独立测试。本轮按默认分派 DeepSeek。正式接手先核对 context、check、候选摘要和 DSH 实际身份，按 [S0.1 Spec](spec.md) 跑五项。确认直接预检的临时文件在 E 盘，复测旧版布尔、新版对象回执、错误请求号、技能全新恢复和原地升级。安装可用[已校验的固定技能源](<E:/Codex存储/KEI-Fabric-audits/s0/candidate-04/skill-upstream>)。浏览器使用 dsh-browser-cdp 实测并查看截图，记录键盘焦点，保存命令、原始日志和会话证据。[现行协作决议](../coordination-decision-20261126.md)

已存同候选 DeepSeek 实测及补验的技术核对结果见[复核报告](reports/candidate-04-codex-review.md)。按实际执行记录核对正式回执，再走 S0 全量回归及 Standards、Spec 双轴审查。大阶段提交前交用户人工审查。只呈交改动与问题的摘要，完整报告、证据和回执继续归档和流转。[S0 人审摘要](reports/candidate-04-human-review.md)

新会话可读取 [报告流转技能](../../../../.agents/skills/codex-dsh-report-relay/SKILL.md)。本轮路径沿用固定 DSH 会话、原生 Codex 队列和 E 盘回执。 DSH 容量接续使用 [DSH 续接技能](../../../../.agents/skills/dsh-context-handoff/SKILL.md)。接棒验证后沿原请求号切换接收会话。隔离宿主已实测接续和重启，正式宿主以 E 盘启用记录为准。

S0.1 的浏览器验收对象为工程底座。S1 正式移植使用[用户确认的 8211 Portal 定稿](references/portal-paper-turn-approved-20261125.md)，首批工作已记入 [S1-A 开工稿](../s1/s1-a-preparation.md)。

## 历史候选

candidate-03 修复项目检查入口继承 TMPDIR 导致的预检失败。DeepSeek 原始实测保存在[报告](reports/deepseek-candidate-03-check.md)，GPT 对照原始记录的结论见本轮复核。

`candidate-02` 重冻针对自动交接的宿主审核预检和技能安装还原，见[增量自检](reports/candidate-02-handoff-preflight.md)与[冻结清单](evidence/candidate-02.json)。

范围、检查编号见 [Spec](spec.md)。开发在 dev；基线为首次建仓提交和已有设计文档。正式候选、原始证据与独立验收状态由 [当前状态](../../collaboration/current-state.md) 和本目录 reports/ 记录。复验先核对候选清单，以及独立运行环境的项目、端口和权限。

浏览器链路必须执行。开发者的 Edge/Playwright 是自检，GLM 使用实际 DSH 的 dsh-browser-cdp 验证首页交互、移动端和 Portal API 连接、错误恢复、视觉表现。阶段范围不包含真实模型调用，也不在此处宣告 Docker/K8s 最终实跑。配置验证和集群执行分开留证。

已交接 candidate-01。先执行 `./scripts/collaboration.ps1 context` 与 `check`，再核对[冻结清单](evidence/candidate-01.json)和[开发自检报告](reports/developer-check.md)。当前 `awaiting_glm`，S0.1 功能实测与 GPT 报告复核均待实际执行。S0 大阶段全量及 Standards/Spec 双轴单独留证；S1 等待原型确认和前置门禁。
