# S0 收口 · candidate-05

1. 在 DSH 原生会话执行 collaboration.ps1 context 和 check。核对 dev HEAD、请求号、实际模型与轮次。核验 [冻结清单](evidence/candidate-05.json)、E 盘冻结副本和实际执行源的 74 个文件，执行前后各一次。清单 SHA-256 为 20a766d17f8153a964700aa0b57ff279a6308e8b40b360eed85f67519ec5349e，HEAD 为 7508bae79caf0d2aa9365c60c3cc1a52a6889f0c。
2. 按 [固定 Spec](spec.md)、[工作流](../../../collaboration/roles-and-workflow.md) 和 [路线](../../roadmap.md) 执行 full-suite。实跑锁文件安装、api、web、browser、collaboration、packaging-config，含异常恢复、回归、E 盘技能清单和 43 项逐文件核对。用 dsh-browser-cdp 实跑并查看桌面、窄屏和错误恢复截图，包含首页与 Portal 键盘操作，记录 console、network、焦点及视口。保存原始命令、退出码和证据。Docker 与 Kubernetes 在 S0 验证配置，S5 的两套真实发布另按路线执行。
3. 按 [双轴审查流程](../../../../.agents/skills/code-review/SKILL.md) 开两个并行、上下文隔离的审查子任务，分别输出 Standards 和 Spec 原始报告。完整 diff 与基线见 [审查范围](<E:/Codex存储/KEI-Fabric-audits/s0/review-candidate-05/change-scope.json>) 和同目录 baseline-to-candidate.diff。核对记录中的固定点、空的已提交范围、预开发基线来源和 68 个未提交差异文件。Standards 查明仓库规范来源并传达流程中的完整 smell baseline。Spec 查固定 Spec 的五项、路线和工作流。逐项给路径、行号、依据和严重性。按实际宿主能力记录子任务身份与限制，分别保存两轴结论。
4. 归档到 E:/Codex存储/KEI-Fabric-audits/s0/review-candidate-05 下的独立实测子目录。仓内报告写入 reports/deepseek-candidate-05-s0-close-review.md。按原生接收的请求号回传，绑定 S0、候选清单和实际执行身份。测试期间按 E 盘 DSH 接续流程保存检查点，保留报告、截图、摘要和回执。阶段修订、候选修复和最终技术复核由 Codex 根据证据处理。
5. 独立验收后由 Codex 对照 DSH 和 Codex 原生日志复核。整号阶段提交前交用户审查改动与问题。容量接续依 [2026-11-27 决议](../context-handoff-decision-20261127.md)，独立角色依 [协作决议](../coordination-decision-20261126.md)。

S0.1 的 [独立验收](reports/deepseek-candidate-05-check.md) 和 [技术复核](reports/candidate-05-codex-review.md) 提供回归参照。S0 新执行的检查与历史证据各按实际轮次登记。S1-A 以 [8211 Portal 定稿](references/portal-paper-turn-approved-20261125.md) 为基线。
