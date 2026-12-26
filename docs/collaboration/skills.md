# 项目技能

实际安装在本项目 `.agents/skills/`。源为用户指定的数据中台本地快照的同名目录，包含 45 个带 SKILL.md 的技能及根许可证。这些是独立文件副本。项目沿用数据中台的本机安装方式，Git 管理固定清单和校验工具，原始技能保留在 E 盘项目目录。

执行 `python -B scripts/skills.py check` 核验文件内容、文件名和完整集合；新工作区可用 `python -B scripts/skills.py install --source <同一固定技能目录>` 恢复，拒绝覆盖已变更的安装。清单记录各技能的文件数、字节数和覆盖相对路径及文件内容的 SHA-256。许可证和资源均纳入校验。安装不会执行技能携带的脚本。宿主通常在下一轮发现项目级技能，必要时可直接读取本地 SKILL.md。

三个交接技能以用户核准的 E:/Codex存储/通用技能为基线。S3.2 清单登记评测集中台的报告续投修复。恢复当前版本时，--source 指向清单所列的 E 盘完整副本。历史候选的清单和恢复资料随各自归档保存。 [当前清单](skills-lock.json)

普通 context 会附带宿主钩子预检。单独运行 python -B .agents/skills/context-handoff/scripts/check_hooks.py --project . 可看逐条结果。DSH 宿主是否已经装载以实际独立会话的记录为准。

独立预检退出码为 0（容量事件的本地定义匹配）、1（有待处理项）或 2（无法判断）。接手命令 context 保留协作状态自己的退出码，把钩子结果作为附加提示。自定义包装器用 `--command` 标识确切命令；通过 `--session <源会话ID>` 查看账本和接棒回执的关联。项目已受信但具体钩子需审核时，请在宿主 Settings → Hooks 或 CLI 的 `/hooks` 复核对应命令。

## 自动归档

仅本项目 Orca 主控在源会话最后一轮，完成 `complete`、核对唯一后继的模型、强度和 verify 回执、收清在途任务并确认不再复用后，执行 `python -X utf8 -B scripts/collaboration/handoff_archive.py retire-controller`。Worker、仍需接活、等待或暂停的会话不登记。不主动关闭聊天窗口。登记失败不重复创建后继。

项目 SessionStart 在有登记时后台检查。原聊天仍打开、原轮未结束、已有新一轮、存在子线程、置顶或无法核实时均保留。符合条件后调用 Codex 的 `thread/archive`，核对本地归档记录后将 `.tmp/context-handoff/archive/` 下的登记从 `.json` 改为 `.archived`。该操作不删除日志、不压缩、不关闭 Orca 标签。没有登记的旧会话不追溯处理。宿主未触发时可在另一项目内主控会话执行 `python -X utf8 -B scripts/collaboration/handoff_archive.py sweep` 补查。

## 跨代回查

接手时对照最新用户要求、当前状态和交接，核对目标、修正、授权范围、决策理由和证据。遇到缺口或冲突，先按[源会话回查](../../.agents/skills/context-handoff/references/source-history.md)核对原始产物和宿主历史。需查本地 Codex 原文时，从交接包取得源 threadId，替换下面的占位值。

```powershell
py -3.13 -X utf8 -B scripts/collaboration/handoff_history.py --session '<源 threadId>' --query '具体关键词' --previous-project 'E:/Codex存储/KEI-Fabric-dev-new'
```

- 脚本只读项目账本，沿已登记的前驱查找，核对日志头 ID 和工作区。示例额外允许迁移前的目录，未跨迁移时可省略。默认查当前 `CODEX_HOME` 的 `sessions` 和 `archived_sessions`。确认原记录属于其他本机 Codex 目录时用 `--home` 指定。压缩日志需要 `zstandard`，本机 Python 3.13 已提供。
- 默认只查用户消息，按字面匹配，最近一代优先，最多 5 条，每条至多 360 字符。核实回答或工具记录分别用 `--role assistant` 或 `--role tool`。命中只用于定位，核对发言来源和上下文，排除注入规则、转述、已撤销授权及敏感内容。记录源会话、时间、消息 ID 或行号，勿复制整份日志。
- 退出码 0 表示命中，1 表示已扫描范围未命中，2 表示检查不完整或参数错误。核对 `chain` 与已知代数、`scanned`、`issues` 和 `truncated`。结果过多时换更具体的词或从更早的源 ID 开始。无命中时换同义词、核对宿主归档与人工接续记录。未登记的前驱须另用已核实的源 ID 查询。查不到的事实保留为未证实，不能据此推定授权。
