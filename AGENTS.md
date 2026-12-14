# KEI Fabric 协作入口

涉及前端时先读[原型分工](docs/collaboration/roles-and-workflow.md#原型分工)。当前主控亲自生成概念图、设计和实现前端原型并完成审美复核。该职责优先于共享编排的默认分工。

1. 先运行 `./scripts/collaboration.ps1 context` 和 `check`，核对实际分支、HEAD、未提交及未跟踪变更，并读取当前 Spec 和交接。当前主工作区是 `dev-new`，旧 `dev` 仅供历史核对，`main` 用于发布。发现分支不符时保留现场，不自动切换。
2. 首次派单和续单前读取[共享 Worker 复用规则](<E:/通用Agent工作区/shared/orca/Orca-Worker复用规则.md>)。先核实目标和已有实现，选型和非简单开发优先调研成熟活跃的 GitHub 开源项目，其余按需检索。只改当前步骤的必要范围。代码、样本、缓存、浏览器和运行证据放 E 盘。
3. 按[角色与交接](docs/collaboration/roles-and-workflow.md)执行。GPT 开发及技术复核，GLM 独立测试。DeepSeek 按用户对该阶段的明确指定接替。自检通过后冻结未提交候选并登记 `awaiting_glm`，由 Codex 派测。小阶段在独立验收与 Codex 复核均通过后，直接执行授权范围内已明确的下一小步；**每个整号大阶段（如 S3、S4、S5）在独立验收、双轴审查与复核通过后，必须在提交代码前停在冻结候选，在对话中按改动模块分段呈现说明与同候选实跑截图交用户人工审查，获用户明确确认前绝不执行 Git 提交/推送或切入下一大阶段**。[提交前审查决议](docs/development/stages/coordination-decision-20261126.md) · [阶段续做规范](docs/development/stages/coordination-continuation-20261129.md#人工确认)
4. 前端新工作区先交可操作原型和正常、失败、窄屏状态。用户明确同意该原型后接产品业务 API。已批准的首页形式为只读示例，任务输入在 Portal。[阶段路线](docs/development/roadmap.md)
5. 角色交接文档按项目技能 `.agents/skills/writing-for-agents/SKILL.md`，组件参考 `.agents/skills/shadcn/SKILL.md`；大阶段正式双轴审查由独立验收者使用 `.agents/skills/code-review/SKILL.md`。安装或核实技能见[清单说明](docs/collaboration/skills.md)。
6. 安装、迁移、容量接续或预期交接未触发时，读取 `.agents/skills/context-handoff/SKILL.md`。主控每轮接到新任务、续做授权或 Worker 回执，先核对本线程交接状态，即使协作基线检查失败也要单独核对。使用 `python -X utf8 -B .agents/skills/context-handoff/scripts/runtime.py --project "$pwd" status --session $env:CODEX_THREAD_ID`。若为 `parked` 且已有获授权的工作，先按技能执行 `resume --reason`，再查状态；不得假定新消息会解除暂停。触发容量信号且有已授权的接续工作时，在安全停点保存交接、预约并创建唯一后继，核对真实宿主事件、实际模型与强度、后继 verify 回执和目标线程。仅保存文件或收到提醒不算交接完成。等待独立报告或任务已结束时保存并 park。创建结果不明时先按原请求号核对，不重复创建。子代理如获准使用，跟随主会话模型、推理默认 High，同族自检单列。
7. 版本冻结后，须待整号大阶段人工审查确认并分别按授权执行 Git 提交、推送与合并。开发最终完成要求[Docker 与 Kubernetes 发布矩阵](docs/development/roadmap.md)真实通过并留存对应的构建物和验收证据。
