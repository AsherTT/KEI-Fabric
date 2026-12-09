# S4.5 后端首批 01、03、04 独立验收

在本机 Run `run_1b66df764517` 中独立验证首批。由未参与开发的原生 DSH DeepSeek 执行。工作区 `E:/通用Agent工作区/projects/评测集中台`，dev，HEAD `74e36499efe26992eeb34789231b740d0a2218c2`。先执行 `./scripts/collaboration.ps1 context`、`check`。核实本次 DSH 实际 provider、模型、session、turn 与派单，记录原生证据。产品、账本和冻结副本只读。

从 [本批规格](spec.md) 读取前四项。审计根 `E:/Codex存储/KEI-Fabric-audits/scenario-library/backend-wave-01`。冻结副本在 `frozen-candidate-01/source`，清单 `frozen-candidate-01/manifest.json` 的 SHA-256 为 `ba51e7564ee86ef89eef367ed401f548ffecb04330df730037476df5d7b75ebe`。入场和结束均对工作树实现、独立副本逐文件核对。以下四项分别记录本人实跑的输入、期望、实际、命令、原件及结论。

1. `legacy-baseline`。使用 `run-3ff875f0e5/wave-before.dump` 和对应基线，在自有隔离库从产品正常入口读旧项目、题本、运行、比较、问题与决定。核对旧响应中的身份和摘要，记录历史来源及后来补种的决定。
2. `connection-identity`。用项目的正常 API 和已注册测试角色，验证仅登记、导入、缺证、本机执行状态，以及检查来源、时间和最近一次结果。覆盖首次、同请求重放、冲突、构建／环境不匹配、旧对象和项目角色。测试本机合成 fixture，用真实本机 Worker 回执判断已执行。
3. `scenario-versions`。用已发布题本，走空列表、创建、查询、修改、发布、历史版本回读。覆盖竞争编辑、幂等重放、发布后的草稿继续修改、固定题本和规则依据、只读及其他项目的常规角色边界。记录实际业务内容和状态码。
4. `backend-compat`。在新建的隔离 PostgreSQL 对归档执行 0012 → 0014 → 0012 → 0014，每站对照 36 条旧响应。核对旧 37 个路径与 110 个 schema、生成契约、17 个项目写操作的合法请求和应有状态；在干净实例运行后端回归，保留 JUnit 及跳过明细。检查前端契约。按项目角色规范判断浏览器适用性，对涉及现有 Portal 的权限／旧数据展示用本人 DSH 的 dsh-browser-cdp 亲自走查已有界面，保存并查看实际截图，注明状态、窄屏与交互覆盖。新场景工作区的布局和联调属于后续排期。

使用 E 盘随机端口、专属数据库和数据目录。参考审计根的 `verify-wave-roundtrip.py`、`baseline01.py` 和 `integration/verify-backend.py`。独立运行输出放在自己的证据目录，先核实脚本实际输出路径；已有开发原件只读。记录正常停机和测试库清理。数据使用本地合成样本，不保存口令、授权头或完整连接串。

报告、本人签署的 JSON 回执和原件放在 `E:/Codex存储/KEI-Fabric-audits/scenario-library/backend-wave-01/independent-candidate-01/`。回执含四项检查、候选摘要、本人 session/turn/model、dispatch、报告及原件摘要，区分通过、失败、未实跑与确有证据的阻塞。用本派单的 worker_done 回传报告路径和结论给主控。S4.5 后四项另有排期。

Placement: this machine (local), the user named the project and local independent acceptance.
