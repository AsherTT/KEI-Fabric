# S2.2 开发自检

隔离 PostgreSQL 18.6 与真实 Portal 已实跑。浏览器通过 11 项，包含 1440×900 和 390×844 的 S2.2 场景及首页、项目登记、本地运行和动效回归。此次运行以本地保存的答复作输入。 [实跑结果](<E:/Codex存储/KEI-Fabric-audits/s2-b/developer-run-02/result.json>) · [浏览器记录](<E:/Codex存储/KEI-Fabric-audits/s2-b/developer-run-02/browser.log>)

| 必测 ID | 开发结果 |
|---|---|
| `pair-score` | 基准和候选均通过 3/4，关键收入题退化，支出题修复。三种金额单位、小数、错误来源版本、错误页码及拒答负例已核对。 |
| `missing-retry` | 核对未运行、超时、运行失败、评测失败和无可执行规则。并发同内容提交得到同一记录，同号异内容返回 409。迟到的第 1 次尝试和重复的第 2 次尝试保留历史，第 3 次仍生效。 |
| `evidence-access` | 核对已授权项目、匿名、跨项目同 ID、未知题号、非冻结版本、已撤销权限和损坏摘要。Portal 读回实际冻结摘录与 SHA-256。 |
| `portal-regression` | 经项目目录选实验，验证读取失败后重试、关键退化筛选、单题证据、样本字段、来源血缘、超时追加尝试后的 0/4 → 1/4，以及 390px 键盘操作和焦点恢复。 |
| `upgrade-contract` | 在 `0003_evaluation_experiments` 写入旧实验并升级到 `0004_evaluation_outputs`。旧清单继续等于 S2.1 原版计算出的固定 SHA-256，同号重放保持一致。Alembic 检查、前后端检查和生成的 OpenAPI 类型通过。 |

独立验收于北京时间 2026-11-28 17:02 在指定的原生 DeepSeek 会话第 2 轮开始。已核对唯一请求、模型 `deepseek-v4.1-flash` 的首个响应及回传目标。 [原生启动记录](dsh-native-start.json)

保留 [开发前基线](<E:/Codex存储/KEI-Fabric-audits/s2-b/baseline-revision-51/manifest.json>)、[PostgreSQL 实测记录](<E:/Codex存储/KEI-Fabric-audits/s2-b/developer-run-02/backend-postgresql.log>)、[后端检查](<E:/Codex存储/KEI-Fabric-audits/s2-b/backend-check.log>)、[前端检查](<E:/Codex存储/KEI-Fabric-audits/s2-b/frontend-check.log>)及[停机记录](<E:/Codex存储/KEI-Fabric-audits/s2-b/developer-run-02/postflight.json>)。独立验收由指定的原生 DeepSeek 会话执行，最终技术复核以它的报告及原始证据为准。
