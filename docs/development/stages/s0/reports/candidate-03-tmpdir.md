# S0.1 candidate-03 临时目录修复

复核 candidate-02 的 DeepSeek 原始会话时，发现 DSH 默认传入的 `TMPDIR` 优先于项目设置的 `TEMP` 和 `TMP`。当时 Python 在 C 盘短路径下创建测试夹具，短路径和解析后的长路径比对不一致，宿主预检 10 项中 6 项失败。清除继承的 `TMPDIR` 后复跑通过。原始用户指令是继续测试该候选，本阶段的正式独立验收角色仍为 GLM。[原报告](./deepseek-candidate-02-check.md)

本次只在 `scripts/project-env.ps1` 增加一行，将 `TMPDIR` 与 `TEMP`、`TMP` 一起指向项目的 `.tmp/tmp`。在 E 盘用目录联接模拟继承路径和解析路径不一致，对修复前后运行同一条后端检查。保留原始日志及 DSH 会话事件索引。[开发证据索引](../evidence/candidate-03-tmpdir.json)

| 开发自检 | 结果 |
| --- | --- |
| 故障复现 | candidate-02 后端检查退出 1，预检 6 项失败。只在控制组覆盖 `TMPDIR` 后，10 项预检通过。 |
| 修复后 | 继承相同的外部临时目录变量，`./scripts/backend.ps1 check` 退出 0。后端 3 项、协作 34 项、预检 10 项通过。Python 实际临时目录为 E 盘项目的 `.tmp/tmp`。 |
| 锁文件和前端 | E 盘隔离目录中按锁离线安装后端和前端成功。前端静态检查、1 项单元测试、OpenAPI 类型核对和生产构建通过。 |
| 浏览器 | 本机 Edge 3 项通过，覆盖首页筛选和证据、Portal 健康 API、错误恢复、深链接、键盘和 390px 窄屏。已查看桌面 Portal 与窄屏首页截图。 |
| 协作与容器配置 | 43 个技能、719 个文件核对通过。宿主钩子定义 4/4 匹配，既有真实容量触发关联到后继回执。Compose 配置和 Kustomize 渲染通过。 |

新旧清单均为 74 个成员。与 candidate-02 比对，唯一不同的成员是 `scripts/project-env.ps1`。工作区与 E 盘新快照逐文件一致。候选 SHA-256 为 `cc036414f0385af027bd5264307739105f6be40ad69dd75b157ea0dd59662e72`。[冻结清单](../evidence/candidate-03.json)

GLM 接手按 S0.1 Spec 跑全部五项，尤其复测实际 DSH 环境下的临时目录及指定浏览器。独立验收和 GPT 对正式报告的复核仍待执行。Docker 与 Kubernetes 实际部署按 S5 门禁验证。[领取任务](../handoff.md)

