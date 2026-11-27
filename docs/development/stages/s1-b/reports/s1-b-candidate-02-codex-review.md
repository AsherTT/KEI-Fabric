# S1-B candidate-02 技术复核

S1.2 六项独立验收与技术复核通过。工作区、E 盘候选副本和请求中的清单摘要一致，112 项逐文件核对通过。报告 SHA-256 为 ea22b5ca8c3d2213a467dc776f47bfb854427d8faeb7a628e0bfd9d604608c6a，归档索引中的 45 份产物逐项匹配。[DeepSeek 原报告](s1-b-candidate-02-deepseek.md) · [冻结清单](../evidence/s1-b-candidate-02.json) · [复核证据](../evidence/s1-b-candidate-02-acceptance/execution-evidence.json)

原生 DSH 第 14 轮收到一次请求，38 条模型响应均标记为 WorkBuddy 的 deepseek-v4.1-flash。派发记录和原生配置均为 max。该轮通过原生工具回传报告，Codex 队列对应消息已消费，进入本会话一次。[DSH 原生记录](../evidence/s1-b-candidate-02-acceptance/dsh-native-events.json)

| 检查 | 复核结论 |
|---|---|
| migration | 采纳。独立 PostgreSQL 18.6 迁移到 0001_project_registry，Alembic 结构检查通过。Codex 在新隔离库核对了 6 张表和 agent_versions 的 14 列。 |
| registry | 采纳。重复登记稳定，冲突摘要被拒。TradeAgent 固定提交的 320 条文件树记录和 5 个源码引用匹配。Codex 读回了数据库中的入口、构建摘要与配置引用。 |
| access | 采纳。未验证的目录后台请求返回 403，直接接口和顶层登录发出 401 Basic 质询。已验证成员可读取，跨项目与未知项目都返回 404。公开响应字段及 no-store 已核对。 |
| web | 采纳。前后端、OpenAPI 和生产构建通过。登录后目录可读，版本选择刷新后保留。浏览器注入 503 后显示可重试状态，撤销注入后点击重试恢复。 |
| browser | 采纳。原生 DSH 浏览器实测首次访问、顶层登录、已登记版本、刷新、跨项目拒绝、失败恢复，以及 390px 无成员空态和键盘操作。真实登记项目的 390px 数据页由同轮隔离 Playwright 用例验证。四个资产视图随 8 项网页回归通过。 |
| skills | 采纳。45 个技能和 734 个文件校验通过。项目内流转入口实际完成派发和原生回传。 |

两项关键证据为首访 403 后显示「验证身份」，以及已验证但无成员资格时返回空列表，页面仍能打开固定评测集。DSH 服务端日志记录了顶层登录 401、303 跳转和目录 200。6 张截图均有原生查看记录。名为 registry-selected-1440.png 的最终归档图像实际为 485×1340 像素，390px 数据页另有独立 Playwright 截图。[首访](<E:/Codex存储/KEI-Fabric-audits/s1-b/independent-candidate-02/screens/first-visit-signin.png>) · [390px 空态](<E:/Codex存储/KEI-Fabric-audits/s1-b/independent-candidate-02/screens/empty-operator-390.png>) · [实库结构复查](<E:/Codex存储/KEI-Fabric-audits/s1-b/technical-review-candidate-02/schema-readback.json>)

原报告关于凭据的表述需更正。E 盘原始归档保留随机生成的隔离测试连接配置，实例数据目录已清理，相关端口无监听。本复核记录其存在和摘要。重新登录的结论限于测试中切换操作者后的现场。

首访修复的实测范围是本机回环。浏览器发送 Sec-Fetch-Dest 受来源信任规则约束，普通非回环 HTTP 下缺少该头时会走 401 分支。容器交付验收仍需覆盖实际浏览器入口。[Fetch Metadata](https://www.w3.org/TR/fetch-metadata/) · [Secure Contexts](https://www.w3.org/TR/secure-contexts/)

本次验收到 S1-B 项目与版本登记。TradeAgent 对外试跑的授权栏为空，调用入口按 S1-C 单独核对。
