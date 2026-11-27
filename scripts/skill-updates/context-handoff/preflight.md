## 自动触发的宿主预检

首次安装、迁移、钩子改动或预期接续未发生时，在项目根目录从普通终端独立运行 `python -X utf8 -B .agents/skills/context-handoff/scripts/check_hooks.py --project .`。先确认当前项目、三个容量事件及各自启用和审核状态。项目受信与具体命令审核分开核对；出现 needs_review 或 definition_changed，请用户在 Codex 设置 → Hooks（CLI 中为 /hooks）复核对应定义。自定义包装命令可传 `--command`，异常或覆盖配置不明时用宿主 `hooks/list` 查看该项目的有效清单。预检仅供自动路径排障，人工接续按既有流程进行。

退出码 0 表示容量钩子的本地声明与已记录哈希匹配，1 表示有待处理项，2 表示无法判断。报告端到端结果前，还需核对同一真实源会话的宿主事件、容量或压缩信号、唯一 request_id、真实后继 threadId 和后继 verify 回执。记录触发来源；脚本自测、模拟事件、只出现 launched 或人工创建并验证的后继，都不能证明宿主自动触发。预检只读配置，审核由用户在宿主完成。

加 `--session <源会话 ID>` 可只读核对账本、记录的触发原因、目标和回执关联。这项关联只说明对应接棒已记账。用户配置以当前 CODEX_HOME 下的 config.toml 为默认，也可传 `--host-config <路径>`。本地预检按 Codex 0.171 普通项目 command hook 的规范化定义比对，系统管理、插件或版本差异以当前宿主清单为准。[宿主审核说明](https://developers.openai.com/codex/hooks/) · [官方命令规范化实现](https://github.com/openai/codex/blob/rust-v0.171.0-alpha.13/codex-rs/hooks/src/engine/discovery.rs)
