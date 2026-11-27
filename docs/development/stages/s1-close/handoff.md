# S1 整阶段独立验收交接

1. 执行 `scripts/collaboration.ps1 context` 与 `check`，核对 [Spec](spec.md)、冻结候选和原生会话。固定基线为已人审的 S0 candidate-05，清单 SHA-256 `20a766d17f8153a964700aa0b57ff279a6308e8b40b360eed85f67519ec5349e`。E 盘审计目录中的 [比较清单](<E:/Codex存储/KEI-Fabric-audits/s1-close/comparison/review-scope.json>) 固定完整变更列表、对照前后摘要、Git 共同 HEAD 与完整 diff。
2. 加载 `scripts/project-env.ps1`，运行 `scripts/backend.ps1 check`、`scripts/frontend.ps1 check`、常规网页回归。按 [S1-D 交接](../s1-d/handoff.md) 用三个独立数据库入口分别实跑队列、登记与 `local-runs.spec.ts`。普通入口的预期跳过在报告中列出，并附同候选的隔离日志。
3. 原生 `dsh-browser-cdp` 用新回环数据库运行一条真实端到端流程。分别留证首页只读、目录与授权、草稿、真实 worker、历史与回执，实测 390px、键盘、错误与恢复。用同一次 CDP 调用设置并量测视口，先订阅实际的 Runtime/Log/Network，再导航或注入故障。用无敏感的自测标记校验监听器。保存实际事件，观察并打开截图。使用动态端口和临时口令，保留测试服务结束记录。
4. 按仓库 [.agents/skills/code-review/SKILL.md](../../../../.agents/skills/code-review/SKILL.md) 启动两个独立、并行的原生审查分支。按未提交候选方式使用 [完整对照差异](<E:/Codex存储/KEI-Fabric-audits/s1-close/comparison/s1-comparison.diff>)、对照清单及其中的命令、提交列表。Standards 查阅项目 AGENTS、现有代码标准和规则指定的 smell baseline，Spec 核对 [本阶段 Spec](spec.md) 指向的五项规范。两轴分别留原始报告、宿主可核对的实际身份与结论。按工具实际能力记录阻塞。
5. 在 `docs/development/stages/s1-close/reports/` 保存报告，E 盘独立审计目录保留测试、截图、双轴原件及摘要。确认候选前后无漂移后用固定请求原生回传。整号 S1 独立检查和 Codex 复核完成后停在用户提交前审查。
