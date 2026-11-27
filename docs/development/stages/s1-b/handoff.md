# S1-B 交接

1. 运行 scripts/collaboration.ps1 context 和 check，按 [Spec](spec.md) 核对开发、独立角色与六项检查。前一阶段以 [S1-A 验收](../s1/reports/s1-a-candidate-01-codex-review.md) 为基线。
2. 项目、权限和版本实测使用 E 盘的隔离 PostgreSQL。真实试点按固定源码记录核对，工具和模型按引用登记。浏览器在真实 DSH 宿主实跑并查看截图。
3. 报告流转使用 [.agents/skills/codex-dsh-report-relay](../../../.agents/skills/codex-dsh-report-relay/SKILL.md)。Codex 容量接续按 [容量决议](../context-handoff-decision-20261127.md)。DSH 接续使用 [.agents/skills/dsh-context-handoff](../../../.agents/skills/dsh-context-handoff/SKILL.md)，以实际宿主装载和原生事件判断是否自动生效。

## 本阶段复验

领取请求后先核对请求、Spec、冻结清单和实际文件摘要，测试结束时再核对一次。冻结副本在 E:/Codex存储/KEI-Fabric-audits/s1-b/s1-b-candidate-01。按六项 Spec 分别留命令、结果和原始证据，报告记录 DSH 浏览器的实际工具、视口及查看截图后的结论。

在项目根加载 scripts/project-env.ps1 的本机环境。运行 scripts/backend.ps1 check、scripts/frontend.ps1 check、scripts/frontend.ps1 browser 和 python -X utf8 -B scripts/skills.py check。隔离实跑使用 backend/.venv/Scripts/python.exe -X utf8 -B 执行 E:/Codex存储/KEI-Fabric-audits/s1-b/verify-candidate.py，参数为同一 E 盘审计目录下的新证据目录。脚本用 PostgreSQL 18.6 完成迁移、CLI 登记、权限拒绝和 390px Playwright，结束时停止测试实例。

独立浏览器在原生 DSH 中使用 dsh-browser-cdp 访问带隔离 PostgreSQL 数据的本机 Portal。检查实际身份验证、目录、版本刷新、无可访问项目时的空态、跨项目拒绝、错误恢复、键盘和 390px。记录现场的网络和控制台结果，归档仅写测试证据和安全引用。回传使用请求中的原生 DSH 命令，沿用原请求号。

身份校验使用本机配置的 KEI_HUB_OPERATOR 和 KEI_HUB_OPERATOR_PASSWORD，数据库由 KEI_HUB_DATABASE_URL 指定。启动后从目录的「验证身份」入口登录，重新查看登记项目及版本。真实登记来源见 [TradeAgent 证据](tradeagent-source-evidence.json)。
