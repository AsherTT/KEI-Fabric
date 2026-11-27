# S0.1 开发自检

开发者为本次 Codex 会话。分支 dev，候选 candidate-01 包含 71 个实现和规格文件，清单 SHA-256 为 `4cab1853cabde7c4304c5e30bb8b41a48f540feb513147de884f11cf2da378b7`。已逐项核对工作区、外部冻结副本与清单。独立测试和 GPT 对独立报告的复核均为 not run。

| 检查 | 实际结果 |
|---|---|
| 后端 | 锁定依赖同步、Ruff、3 项 pytest 通过。验证健康接口、实际网页与静态资源、缺少构建物的 503 和未知 API/资产的 404 |
| 前端 | npm ci、Oxlint、OpenAPI 类型一致性、TypeScript、Vite 生产构建均通过。1 项单元测试证明两个 3/4 中确实有一题退化及一题修复 |
| 浏览器 | Edge/Playwright 3 项通过，真实 FastAPI 返回健康状态。覆盖固定示例筛选/证据展开、首页零业务 API 请求、Portal 返回错误后恢复、深链接刷新、390px 窄屏及键盘导航 |
| 视觉 | 人工查看开发自检的 1440px 首页和 Portal、390px 首页截图。修正过窄屏标题末字单独换行，复测后两行完整显示；对照表和操作区在窄屏可读，无横向溢出 |
| 项目技能 | 43 个技能、718 个文件、49,817,370 字节与源目录逐文件核对。另在 E 盘全新目录恢复并校验，故意修改临时副本后被正确拒绝 |
| 角色门禁 | 移植的 30 项和新增的 4 项协作行为测试通过。新增覆盖未验收推进拒绝、完整大阶段与归档、Docker/K8s 最终矩阵、额外未跟踪实现漂移。实际工作区 context/check 通过，两个 SessionStart 入口另以合成输入手动验证 |
| 容器交付基础 | Docker Compose 配置解析通过。kubectl 渲染出 Namespace、Service、Deployment、Job。使用明确的测试用虚拟 digest 两次生成 K8s 部署包，SHA-256 均为 `1ae438081091cee6e37379536e2a8b075c9f94bb0bed2bbb9404d110e9096c7e`；只有浮动标签的输入被拒绝 |

Docker 客户端 29.8.0 已安装，实际探测 Linux Engine 管道不可达；kubectl 客户端 v1.36.1 已安装，当前没有选中集群 context。这里没有产生真实容器镜像、部署或生产合格结论。S5 必须重新用真实发布候选和实际镜像、Docker 与隔离 Kubernetes 环境验收。

[候选清单](../evidence/candidate-01.json) · [原始证据清单与哈希](../evidence/developer-evidence.json) · [交接](../handoff.md)

本机 E 盘冻结目录：`E:/Codex存储/KEI-Fabric-audits/s0/candidate-01/`。其中 source/ 是实现副本，developer-evidence/ 保存日志、截图和示例部署包。基线保存在同级 baseline/；README 来自建仓提交，七份既有设计文档按开发前文件信息重建，整合方案仅反向还原本次新增的路线段落，并核对最初字节数。这里没有将事后重建写成事前快照。
