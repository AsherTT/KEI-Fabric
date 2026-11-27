# S1-A candidate-01 技术复核

**通过。** 工作区、E 盘冻结候选和清单的 99 个成员逐文件一致。报告及回执属于同一 S1.1 请求。DeepSeek 在 DSH 原生第 12 轮实际执行，Codex 原生接收记录唯一。[冻结清单](../evidence/s1-a-candidate-01.json) · [独立报告](s1-a-candidate-01-deepseek.md) · [执行证据](../evidence/s1-a-candidate-01-acceptance/execution-evidence.json)

| 验收项 | 复核依据 |
|---|---|
| web | 核对 DSH 的静态检查、单测、OpenAPI 生成及生产构建，独立浏览器套件 8 项通过。 |
| routing | 原生事件 4764 核对刷新、后退到用例质量和前进到样本字段。四个资产视图及首页进入目录有浏览器套件证据。 |
| sample-workflows | 原生事件核对同分筛选、来源快照、失败运行输入、草稿失败保留输入、无数据资产及真实健康接口重试。 |
| browser | DSH 原生浏览器实测桌面和 390px，查看了实现和定稿截图，键盘与减少动效均有原始记录。Codex 抽看嵌套抽屉与推页中间帧。 |
| motion | 原生事件 4897 测得双向 470ms，前进 1054px、后退 169px，最大裁切差 0.0001%。库内浏览器套件验证封面换层和快速切换。 |

## 观察与证据更正

- **协作投影。** 首次完整后端检查实际出现一次恢复后 check 退出 1，原始日志已保留。独立复跑有两份完整成功日志和两组稳定性计数。Codex 在隔离目录按同一序列复跑 12 次，全部通过。首跑原因尚未确定，保留偶发记录。[复验输出](<E:/Codex存储/KEI-Fabric-audits/s1-a/codex-review-candidate-01/projection-loop.json>)
- **窄屏 Escape。** 原生截图显示来源快照叠在单题证据上。点击来源后一次 Escape 关闭来源并返回抽屉属于按层关闭，原生事件 4994 另验证单层可关闭。Codex 每类复验五次，覆盖单层、叠层和从列表用键盘打开，15 次均通过。[定向复验](<E:/Codex存储/KEI-Fabric-audits/s1-a/codex-review-candidate-01/drawer-escape.log>)
- **归档。** 报告摘要相符，归档清单的 29 项均通过长度与 SHA-256 校验。报告列出的候选前后两个日志名及健康失败、恢复截图未见于归档。采用原生事件 4524、5204 与 5194 核对对应结果。[原生事件](../evidence/s1-a-candidate-01-acceptance/dsh-native-events.json)

正式回执绑定同一候选与两端真实轮次。[独立回执](../evidence/s1-a-candidate-01-acceptance/independent-test.json) · [技术复核回执](../evidence/s1-a-candidate-01-acceptance/codex-review.json)
