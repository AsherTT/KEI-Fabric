# S0 candidate-05 技术复核

S0 全量回归和两轴审查通过，允许提交前人审。复核基于 dev HEAD `7508bae79caf0d2aa9365c60c3cc1a52a6889f0c` 下同一份未提交候选。源会话与当前会话实际生效的模型均为 `gpt-6.2-sol / max`。DeepSeek 在原生第 11 轮执行本次 S0 请求，S0.1 第 10 轮验收归档为 revision 15。[冻结清单](../evidence/candidate-05.json) · [独立报告](deepseek-candidate-05-s0-close-review.md)

## 执行核对

- 清单 SHA-256 为 `20a766d17f8153a964700aa0b57ff279a6308e8b40b360eed85f67519ec5349e`。实测前后，工作区和冻结副本的 74 项均与清单一致。已提交三点差异为空，双轴以预开发基线和冻结副本的 68 个未提交差异文件为对象。[审查范围](<E:/Codex存储/KEI-Fabric-audits/s0/review-candidate-05/change-scope.json>)
- 核对锁文件安装、后端、前端、协作、浏览器及容器配置实测。后端官方入口收集 3 项，根目录的 50 项覆盖其它测试路径，避免重复累计。Compose 配置解析与 Kustomize 渲染通过，真实发布环境见 S5 路线。[执行证据](../evidence/candidate-05-s0-close/execution-evidence.json) · [发布路线](../../../roadmap.md)
- DSH 原生输入事件 4059 唯一，原生轮次 11 已正常结束。两轴子任务 `s0-std` 和 `s0-spec` 从同一工具调用分别启动，事件 4257 同时为运行中。分别归档两条审查原文。[原生事件](../evidence/candidate-05-s0-close/dsh-native-events.json)
- 浏览器原生事件覆盖首页筛选、键盘、Portal 真实健康接口、断连重试、深链接刷新和两个窄屏宽度。DeepSeek 读取了 5 张图，Codex 抽查了 320 宽菜单与桌面失败态。首次日志中的 8481 请求属于上次窗口记录，当前 8491 的 `favicon.ico` 请求确有 404。随后新页面的业务请求和交互均与预期一致。[原生网络及截图读取事件](../evidence/candidate-05-s0-close/dsh-native-events.json)
- DSH 原生事件 4458 成功回传，报告 SHA-256 与回执相符。复核时从 Codex 原生队列核对了唯一请求、消息 ID 和当前接续目标。独立测试与最终复核分别记录对应的真实执行轮次。[队列核对](../evidence/candidate-05-s0-close/codex-native-queue.json)

## 问题和处置

| 问题 | 复核判断 |
|---|---|
| 交接、测试及审查模板存在失效链接 | 采纳。涉及规则锚点及已不存在的中文提交规范路径。当前交接和验收仍可按实际规则完成。 |
| `skipped` 只出现在测试报告规范中 | 采纳口径需澄清。报告模板区分跳过和未运行，账本的状态表示整个测试或复核的结果。S0 八项均有实际证据。 |
| 通用大阶段校验未判断浏览器适用性，双轴勾选缺少结构化执行者校验 | 采纳。当前 S0 显式要求 browser，两个审查报告、并行执行事件、原生身份和报告摘要均随回执登记。后续阶段仍需配置适用的检查，并复核原始执行者。 |
| 既有验收只有五项 | 已落实。S0 签发新的八项独立回执，S0.1 回执保留原用途。 |
| 43 项技能文件未直接列为候选成员 | 修正影响。冻结候选含 `skills-lock.json`，它将路径及逐文件 SHA-256 汇总到每项技能。独立报告和 Codex 复跑均核对 43 项、719 个文件。 |
| 路径大小写比较 | 不采纳为缺陷。候选成员与 Git 预计成员均统一 `casefold`，与独立报告复测一致。 |
| Kubernetes 打包接受全零镜像摘要 | 采纳。Codex 复现了 989 字节验证包，SHA-256 与 DeepSeek 探针相同。包内缺少占位标记，真实发布仍须以集群实际 `imageID` 与目标平台摘要匹配验证。[仅供复验的产物](<E:/Codex存储/KEI-Fabric-audits/s0/review-candidate-05/codex/placeholder-digest-probe.tgz>) |
| 触控命中区和文件组织 | 保留观察。窄屏菜单实测 20×20 像素，按键可操作。标准轴所列的职责集中与重复逻辑属于维护建议。 |

人审以同一候选的改动与已确认问题为准。[人审摘要](candidate-05-s0-human-review.md) · [独立回执](../evidence/candidate-05-s0-close/independent-test.json) · [技术复核回执](../evidence/candidate-05-s0-close/codex-review.json)
