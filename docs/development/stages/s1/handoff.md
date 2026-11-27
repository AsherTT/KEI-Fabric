# S1-A 交接

1. 先运行 scripts/collaboration.ps1 context 和 check。核对当前开发参与、阶段、候选与真实执行者，按 [Spec](spec.md) 的五项验收。
2. 按 [8211 定稿](../s0/references/portal-paper-turn-approved-20261125.md) 复核桌面、窄屏、失败恢复与键盘。独立浏览器使用 DSH 原生 dsh-browser-cdp，保存原始命令、截图、模型和轮次。动画留原速与中间帧证据。
3. 原始证据及冻结副本留在仓库外 E 盘。S0 基线为 [candidate-05](../s0/evidence/candidate-05.json)，用户 [人审确认](../s0/evidence/candidate-05-s0-close/human-approval.json)。Git 操作按各自授权执行。独立角色依 [协作决议](../coordination-decision-20261126.md)，等待时依 [容量接续决议](../context-handoff-decision-20261127.md) 保存并暂停监测。

## S1-A candidate-01 待验对象

冻结清单 SHA-256 为 ce35b4faf6f8c0071e917bc61034b495d69066a4876763b4e5890a616016c028，含 99 个成员。按清单逐文件核对工作区和 E 盘候选副本，执行前后各核一次。[冻结清单](evidence/s1-a-candidate-01.json) · [冻结副本](<E:/Codex存储/KEI-Fabric-audits/s1-a/candidate-01/manifest.json>) · [开发自检](reports/s1-a-candidate-01-developer.md)

1. 从仓库根运行 frontend.ps1 check 和 browser，保留原始输出。八项浏览器套件包含深链接、断连、恢复、草稿、减少动效和推页测量。
2. 使用 DSH 的 dsh-browser-cdp 在独立本机端口实跑。桌面和 390px 核对首页、/portal/overview、/portal/finance/quality、schema、lineage、runs，检查前进后退、真实健康重试、服务资产空态、保留输入的草稿失败、键盘和抽屉。浏览器截图亲自查看，保留网络、控制台、截图路径、原速动效与中间帧。
3. 执行者记录实际模型、原生会话和执行轮次。原始证据归档到 E:/Codex存储/KEI-Fabric-audits/s1-a/independent-candidate-01，原生回传报告路径为 docs/development/stages/s1/reports/s1-a-candidate-01-deepseek.md。阶段提升由 Codex 核对报告后处理。

## 会话及测试报告入口

从本项目 `.agents/skills` 使用 [Codex 接续](../../../../.agents/skills/context-handoff/SKILL.md) · [报告流转](../../../../.agents/skills/codex-dsh-report-relay/SKILL.md) · [DSH 接续](../../../../.agents/skills/dsh-context-handoff/SKILL.md)。请求和回执沿用各自项目的 `.tmp/collaboration-relay` 路由。安装核验见 `.tmp/portable-skills-installation.json`。S1-A 冻结候选的 `skills-lock.json` 保留当时的技能清单。正式清单随下一份候选更新。
