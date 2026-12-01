# KEI Fabric 协作入口

1. 先运行 `./scripts/collaboration.ps1 context` 和 `check`，核对实际分支、HEAD、未提交及未跟踪变更，并读取当前 Spec 和交接。工作分支是 `dev`，`main` 用于发布。
2. 先核实目标和已有实现，优先调研成熟、活跃的 GitHub 开源项目。改动以当前步骤最小可验收范围为准。代码、样本、缓存、浏览器和运行证据放 E 盘。
3. 按[角色与交接](docs/collaboration/roles-and-workflow.md)执行。GPT 开发及技术复核，GLM 独立测试。DeepSeek 按用户对该阶段的明确指定接替。自检通过后冻结未提交候选并登记 `awaiting_glm`，由 Codex 派测。小阶段在独立验收与 Codex 复核均通过后，直接执行授权范围内已明确的下一小步；**每个整号大阶段（如 S3、S4、S5）在独立验收、双轴审查与复核通过后，必须在提交代码前停在冻结候选，在对话中按改动模块分段呈现说明与同候选实跑截图交用户人工审查，获用户明确确认前绝不执行 Git 提交/推送或切入下一大阶段**。[提交前审查决议](docs/development/stages/coordination-decision-20261126.md) · [阶段续做规范](docs/development/stages/coordination-continuation-20261129.md#人工确认)
4. 前端新工作区先交可操作原型和正常、失败、窄屏状态。用户明确同意该原型后接产品业务 API。已批准的首页形式为只读示例，任务输入在 Portal。[阶段路线](docs/development/roadmap.md)
5. 角色交接文档按项目技能 `.agents/skills/writing-for-agents/SKILL.md`，组件参考 `.agents/skills/shadcn/SKILL.md`；大阶段正式双轴审查由独立验收者使用 `.agents/skills/code-review/SKILL.md`。安装或核实技能见[清单说明](docs/collaboration/skills.md)。
6. 安装、迁移、容量接续或预期交接未触发时，读取 `.agents/skills/context-handoff/SKILL.md`。普通 `collaboration.ps1 context` 会提示本项目命令钩子的审核预检结果。自动交接的验收还要核对真实宿主事件与对应的后继回执。等待独立报告时保存交接并 park，报告回传后继续本步复核。创建后继会话按实际授权。子代理如获准使用，跟随主会话模型、推理默认 High，同族自检单列。
7. 版本冻结后，须待整号大阶段人工审查确认并分别按授权执行 Git 提交、推送与合并。开发最终完成要求[Docker 与 Kubernetes 发布矩阵](docs/development/roadmap.md)真实通过并留存对应的构建物和验收证据。
