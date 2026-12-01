# S2 整阶段独立验收交接

## 固定范围

- 工作区 `E:/Codex存储/评测集中台`，分支 `dev`，基线、合并基点和实际 HEAD 均为 `e9f9336e28f48e7485baeb99d826cffd80f83c3f`。已实现范围见 [整阶段 Spec](spec.md)、[S2.1](../s2-a/spec.md) 和 [S2.2](../s2-b/spec.md)。
- 候选 `s2-close-candidate-01` 仍未提交，清单 SHA-256 为 `2cdc271767ae74978a988994756ef80b7e0251ff6d2b12a88cff7e5613ff8768`。运行 `scripts/collaboration.ps1 context` 与 `check`，对照台账、[E 盘冻结副本](<E:/Codex存储/KEI-Fabric-audits/s2-b/s2-close/s2-close-candidate-01/manifest.json>) 及 [对照清单](<E:/Codex存储/KEI-Fabric-audits/s2-b/s2-close/comparison/review-scope.json>)，逐一核对范围和前后摘要。S2.1、S2.2 的产品文件沿用已验收版本。
- [完整差异](<E:/Codex存储/KEI-Fabric-audits/s2-b/s2-close/comparison/s2-comparison.diff>)覆盖已跟踪和未跟踪的实现。以 `AGENTS.md`、项目现有代码约定和 [双轴审查规则](../../../../.agents/skills/code-review/SKILL.md)作为 Standards 来源。Spec 轴对照同一差异与固定的小阶段规范。

## 实跑与证据

1. 在当前 Windows 工作区运行 `scripts/backend.ps1 check`、`scripts/frontend.ps1 check`、`backend/.venv/Scripts/python.exe -X utf8 -B scripts/skills.py check` 和 `node --test scripts/collaboration/test_dispatch_review.mjs`。加载 `scripts/project-env.ps1`，用同一 Python 运行 [隔离测试入口](<E:/Codex存储/KEI-Fabric-audits/s2-b/verify-comparison.py>)。输出使用 `E:/Codex存储/KEI-Fabric-audits/s2-b/s2-close/` 下新的子目录。默认入口覆盖 PostgreSQL 的全部用例和网页回归。核对迁移、旧清单摘要、输出幂等与冲突及前端契约。
2. 按 [S2.2 启动方式](../s2-b/handoff.md) 使用隔离入口 `--serve`，在原生 DSH 的 `dsh-browser-cdp` 实跑 [整阶段 Spec](spec.md) 指定的 Portal 路径。用 Chromium 的网络和控制台事件记录正常、失败及恢复，分别测量 1440×900 和 390×844，执行键盘打开和关闭，查看截图。截图至少覆盖比较、关键退化、样本字段、来源、血缘、超时恢复、无权限及窄屏。临时口令仅供当次回环服务使用，保留停机记录和无敏感值的证据。
3. 按双轴规则并行启动两个独立的原生审查分支。分别保存 Standards 和 Spec 原始报告、真实执行身份、发现与结论。与浏览器实跑一起按 `full-suite`、`standards-review`、`spec-review` 三项登记。遇到实际阻塞时保留原始证据及影响范围。
4. 原始报告写入 `docs/development/stages/s2-close/reports/`，浏览器、双轴、迁移和结束记录保存在 E 盘审计目录。沿固定请求回传，使用原生回执确认实际发送方及接收方。

## 角色和状态

开发者和最终技术复核为 Codex。按用户指定的本项目后续路线，整阶段独立测试由 E 盘 DSH 会话 `session-a1a07f28-e53d-4ad8-af32-07044e643fa3` 的 DeepSeek 执行，身份以原生记录为准。容量接续沿用请求号，验证后回传旧 ID、新 ID 和接棒证据。

开发核对见 [自检记录](evidence/developer-self-check.md)。独立结果、Codex 复核和用户整阶段人工审查依次登记。提交前在对话中逐模块展示同候选实跑截图、行为变化与留项，Git 操作按用户另行授权。
