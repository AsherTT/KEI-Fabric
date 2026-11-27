# 开发接手

在项目根目录运行 `./scripts/collaboration.ps1 context`，然后运行 `check` 验证状态与候选。优先查看当前 Spec 和交接。角色职责见[角色规范](roles-and-workflow.md)，阶段顺序见[路线](../development/roadmap.md)。

迁移时核对的 KEICurator 工作区 HEAD 为 `1fb98dba2812771faf459e42c50c5f1fb55cf6c4`。实际读取的角色原文 SHA-256 为 `3f5d617d8b424c2ca9b2a58fb3d921daa576051577fd876a6c2de61afe37679b`，协作校验器原文为 `720cdcf4b7a30590c2a3f91d741bdeef0b1230aa47aa8d752e9fdf5064748d72`。移入角色规范、三份交接/测试/审查模板、状态校验及行为用例、项目级 High 子代理默认和交接钩子，按本项目调整路径、阶段、Git 身份及最终发布门禁。

复用的校验器支持 schema、render 和修订号受控的 update。提交新状态前使用 `./scripts/collaboration.ps1 update --proposal <文件> --expected-revision <当前值>`。它校验候选、Spec、开发者历史、模型族、独立验收与最终复核的回执。若 JSON 已保存而投影写入中断，使用 `render --write` 重建投影。会话启动钩子从同一状态读取接手上下文；宿主是否批准及触发以实际会话记录为准，手工 context 始终可用。

独立测试回执包含 actor、session_id、candidate_sha256、指向原始材料的 evidence 和每个必测项的 checks。Codex 从原生宿主日志核对执行身份。用 `host_verified` 登记时，身份凭据的 `source` 为 `host_record`，所引用的核对记录包含 `host`、`session_id`、`model`、`turn_id`、`log_sha256`。实测或复核回执的 `turn_id` 须与原生轮次一致。详细格式见 `scripts/collaboration/test_runtime.py`。测试 fixture 不能用于实际验收。产品运行角色和开发流程中的 GPT、GLM、DeepSeek 分别管理。

原阶段已 accepted 后，在 `.tmp/` 准备下一阶段的状态提案，使用 `collaboration.ps1 advance --proposal <文件> --expected-revision <修订号>`。工具核对原独立验收证据、Git 基线继承和阶段顺序，把原状态归档至 history/。小阶段之后可进入本阶段的下一小步或本阶段收口，全量收口通过后才能进入下一大阶段。大阶段必测 ID 为 full-suite、standards-review、spec-review；最终 S5 还必须包含 docker-build-test、docker-image-smoke、k8s-package、k8s-deploy-test、image-digest-match、release-artifacts。
