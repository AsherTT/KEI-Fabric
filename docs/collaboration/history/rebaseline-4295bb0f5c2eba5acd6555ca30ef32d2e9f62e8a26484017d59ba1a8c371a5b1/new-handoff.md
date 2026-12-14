# S4.5 · dev-new 正式基线交接

## A03 入场

目标检出为 `dev-new@8d57c774e1be6559feb45c1264f6ea4872312d99`。独立后端来源为 `origin/dev@bf8c6d4bd6eff891263542cb4eb2e500cd2541f2`。读取固定 [S4.5 Spec](spec.md) 和[正式预检报告](<E:/Codex存储/KEI-Fabric-audits/20261213-A/01a26ff2/project-preflight/report.md>)。

1. **预检。** 本轮完成条件为工具、Spec、交接和证据均按清单固定，默认预检成功，实际账本和投影仍为 r98。在主控核准 `.tmp/a03-project-01/authorization-pending.json` 的真实摘要并授权正式应用前，停在预检。
2. **入场。** 取得正式应用授权后，按[协作入口](../../../collaboration/README.md#s45-基线衔接)核对同一检出、执行 ID 和前后摘要。以应用回执完整及 `context`、`check` 均读取获准状态为完成条件。预期新记录为 r312，候选 `s4-5-a03-dev-new-01`，S4.5 `in_progress`，实现清单为空，整阶段独验与技术复核为 `not run`。保留 r98、未提交的 r311、WP16 签署和原角色历史。
3. **产品工作。** WP02 等待用户确认选型和原型。正式叠加 A04 和 A05 各按授权范围进行，A06 在同一正式候选上复跑。派测前核对历史 DeepSeek 两级依据的可读性以及对当前候选的适用范围。

## 预演和人工审查

A03 隔离复验覆盖衔接、并发、中断及回退。A04 核对后端来源，A05 验证契约与生成类型，A06 在合成数据与本机隔离服务预演。相应正式状态与验收以获准的同一候选及回执为准。 [A03 复验](<E:/Codex存储/KEI-Fabric-audits/20261213-A/01a26ff2/bridge-review-v2/report.md>) · [A04](<E:/Codex存储/KEI-Fabric-audits/20261213-A/01a26ff2/mapping/report.md>) · [A05](<E:/Codex存储/KEI-Fabric-audits/20261213-A/01a26ff2/type-replay/report.md>) · [A06](<E:/Codex存储/KEI-Fabric-audits/20261213-A/01a26ff2/preflight-db/report.md>)

A–H 每阶段完成同候选的相应独验、双轴审查与技术复核后，按模块给出用途、变更和实跑结果。在对应模块呈现同一冻结候选的实跑截图及核对点，纯工具模块给出关键命令结果及原始证据。停在提交前，取得用户对该冻结候选的明确确认后按授权提交。推送和合并分别授权。 [人工审查规则](../coordination-continuation-20261129.md#人工确认)
