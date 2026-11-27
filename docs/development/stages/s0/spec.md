# S0.1 工程底座与双入口原型

开发范围为 React/Vite 首页及 Portal 原型、FastAPI 真实健康接口和静态深链接、锁文件、项目技能和协作状态、Docker/Kubernetes 配置。首页只展示固定案例，Portal 可检查后端真实健康状态。本步的项目列表、评分与模型运行均不作为真实业务交付。

| 检查 ID | 固定对象与完成条件 |
|---|---|
| api | 后端用例验证健康 JSON、缺少或存在网页产物、Portal 深链接、未知 API 和资源状态 |
| web | 锁文件安装、类型、静态检查、示例回归逻辑、生产构建及 OpenAPI 类型一致 |
| browser | 首页固定样例筛选与证据、进入 Portal 后端连接/错误/重试、深链接刷新、窄屏与键盘；独立验收须由 DSH 的 dsh-browser-cdp 执行并查看截图 |
| collaboration | context/check、一致的状态投影、候选漂移、独立性与无凭据提升的拒绝用例、43 项技能逐文件核对 |
| packaging-config | Docker Compose 配置解析与 Kubernetes 清单渲染；最终 Docker/K8s 实跑门禁在 S5，提前实测结果单独留证 |

开发自检结束保留未提交候选并交 GLM。S0 大阶段同一候选还需全量测试与双轴审查。S1 的正式项目登记与业务入口另列 Spec。
