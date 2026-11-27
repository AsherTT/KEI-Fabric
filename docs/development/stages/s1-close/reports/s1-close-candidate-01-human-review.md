# S1 提交前人工审查

整号 S1 的独立全量、双轴审查和 Codex 技术复核均已完成。当前等待你审查这份固定候选。

| 项目 | 内容 |
|---|---|
| 候选 | `s1-close-candidate-01`，125 个清单成员 |
| 分支与 HEAD | `dev` · `7508bae79caf0d2aa9365c60c3cc1a52a6889f0c` |
| 候选 SHA-256 | `f605d24a5cc9a4908cfba220daa0fa54aa90c5bcb0d862b29f52450c04fd9fb5` |
| 对照基线 | 你已审过的 S0 candidate-05，新增 44 个、修改 17 个文件 |
| 核对材料 | [冻结清单](../evidence/s1-close-candidate-01.json) · [完整差异](<E:/Codex存储/KEI-Fabric-audits/s1-close/comparison/s1-comparison.diff>) · [独立回执](../evidence/s1-close-candidate-01-acceptance/independent-test.json) · [技术复核回执](../evidence/s1-close-candidate-01-acceptance/codex-review.json) |

## 改动

- 首页保持只读示例，Portal 支持按成员权限查项目与不可变 Agent 版本。TradeAgent 的本阶段覆盖为登记与版本读取。
- Portal 草稿可提交到 PostgreSQL 队列。支持同键重试、状态刷新、取消、过期重领及旧结果保护。
- 运行历史可查看真实输入、版本、尝试、耗时与回执。日志、用量和费用按实际采集情况显示。
- DeepSeek 原生实跑了全流程，并在独立库分别跑通两个常规入口跳过的网页用例。Standards 与 Spec 两条审查原件均可查。[技术复核](s1-close-candidate-01-codex-review.md)

## 保留项

- 文档模板仍有 S0 留下的失效链接，冻结包里的部分交接引用需要原工作区。派发工具需要按锁恢复本机技能，隔离恢复实测通过。
- 现阶段轮询 Worker 会接手过期任务并拒绝迟到结果。后续接入长耗时执行器时需要单独处理续租。
- Docker 与 Kubernetes 的真实发布验收按 S5 交付矩阵执行。

提交、推送与合并按各自授权执行。
