# 项目技能

实际安装在本项目 `.agents/skills/`。源为用户指定的数据中台本地快照的同名目录，包含 45 个带 SKILL.md 的技能及根许可证。这些是独立文件副本。项目沿用数据中台的本机安装方式，Git 管理固定清单和校验工具，原始技能保留在 E 盘项目目录。

执行 `python -B scripts/skills.py check` 核验文件内容、文件名和完整集合；新工作区可用 `python -B scripts/skills.py install --source <同一固定技能目录>` 恢复，拒绝覆盖已变更的安装。清单记录各技能的文件数、字节数和覆盖相对路径及文件内容的 SHA-256。许可证和资源均纳入校验。安装不会执行技能携带的脚本。宿主通常在下一轮发现项目级技能，必要时可直接读取本地 SKILL.md。

清单保留原始固定技能。context-handoff、dsh-context-handoff 和 codex-dsh-report-relay 取自用户核准的 E:/Codex存储/通用技能，与项目当前安装副本逐文件一致。恢复当前版本时，--source 指向与本清单一致的完整技能副本。历史候选的清单和对应恢复资料随各自归档保存。

普通 context 会附带宿主钩子预检。单独运行 python -B .agents/skills/context-handoff/scripts/check_hooks.py --project . 可看逐条结果。DSH 宿主是否已经装载以实际独立会话的记录为准。

独立预检退出码为 0（容量事件的本地定义匹配）、1（有待处理项）或 2（无法判断）。接手命令 context 保留协作状态自己的退出码，把钩子结果作为附加提示。自定义包装器用 `--command` 标识确切命令；通过 `--session <源会话ID>` 查看账本和接棒回执的关联。项目已受信但具体钩子需审核时，请在宿主 Settings → Hooks 或 CLI 的 `/hooks` 复核对应命令。
