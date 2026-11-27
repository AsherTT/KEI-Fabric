# Bluejack 评测简报样稿

2026 年 11 月 25 日，用户明确选择 Bluejack，要求观察具体实现、视觉与动画，并尝试调整为 KEI 的模块和业务描述。已交付独立可操作样稿，等待此次样稿的用户体验确认。[打开样稿](http://127.0.0.1:8202/) · [原站与 KEI 对照](http://127.0.0.1:8202/reference.html) · [离线入口](<E:/Codex存储/KEI-Fabric-design/bluejack-workspace-20261125/site/portal-preview.html>)

## 参考范围

作者明确说明其客户后台不对外许可。此次通过原站公开 demo 观察行为，沿用报告叙述、栏目导航、异常筛选与记录查看的交互思路，使用 KEI 的视觉资产和独立实现。两站录像可分别播放；原站的专有源码、内部动画算法和业务 API 均未核实。[作者说明](https://www.thebluejackgroup.com/dashboard) · [Awwwards 提名](https://www.awwwards.com/sites/the-bluejack-group-dashboard)

1. 在一次桌面实测中，摘要第一次观测到的 7 个字符增长到 129 个字符用时约 2.27 秒。此为浏览器每约 200 毫秒采样到的变化。KEI 以每字约 22ms 呈现中文摘要，先显示结论，并尊重系统减少动效偏好。[实测记录](<E:/Codex存储/KEI-Fabric-design/bluejack-workspace-20261125/evidence/observed.json>)
2. 原站总览指标 hover 观测到 transform 和阴影 160ms 过渡、向上 2px。KEI 用入口箭头和表行反馈标识可点区域；另设 200ms 换栏、210ms 详情进入及 620ms 对照条呈现。以上 KEI 参数是本次实现选值。[样式实测](<E:/Codex存储/KEI-Fabric-design/bluejack-workspace-20261125/evidence/behavior.json>) · [KEI 实现说明](<E:/Codex存储/KEI-Fabric-design/bluejack-workspace-20261125/workspace/README.md>)
3. 点击 Recordings 的 Got stuck 后列表缩小，点击一项会话，页面在当前栏目打开加载层。KEI 对应的动作是从退化用例打开原始运行，再查看输入、工具回执、版本回答与判定。回放为固定样例，间隔是演示阅读速度。

## 八个模块的业务文案

| 模块 | 上级栏目 | 在这里回答什么 | 可验收的动作 |
|---|---|---|---|
| [项目与 Agent](http://127.0.0.1:8202/#/finance/agents) | 接入配置 | 这次检查哪个项目、哪个 Agent 版本？ | 切换项目，打开当前版与基准版的记录。 |
| [模型与提示词](http://127.0.0.1:8202/#/finance/models) | 接入配置 | 这个版本当时用了什么模型和提示词？ | 点开版本快照，核对采样参数与原提示词。 |
| [工具与数据](http://127.0.0.1:8202/#/finance/data) | 接入配置 | 两版是否用了同一份资料、工具和规则？ | 打开财务摘要第 2 页、文档页检索工具及金额等价规则。 |
| [任务运行](http://127.0.0.1:8202/#/finance/tasks) | 任务执行 | 要跑什么输入，交给哪个版本？ | 建立草稿、保留输入、失败后重试保存。 |
| [运行记录与费用](http://127.0.0.1:8202/#/finance/runs) | 任务执行 | 一次执行花了多少钱，回答从哪里偏离？ | 按版本筛选，打开单次费用与四步证据回放。 |
| [用例回归](http://127.0.0.1:8202/#/finance/cases) | 用例回归 | 两版各过三题，究竟哪一道变差？ | 只看新增退化，逐题对照两个回答和原文。 |
| [评测诊断](http://127.0.0.1:8202/#/finance/diagnosis) | 质量诊断 | 哪些偏差有证据，哪些成因仍待查？ | 确认 90 万元偏差，从题目追到原始运行。 |
| [问题复测](http://127.0.0.1:8202/#/finance/issues) | 质量诊断 | 修好原错题以后，原先正确的题是否仍通过？ | 将 FIN-01 原错题和 FIN-03 正常对照题放进同一复测草稿。 |

## 样稿验收

从已有首页进入项目选择；用例变化筛选；桌面就地核对原文；从 FIN-01 进入 RUN-1048 费用与四步证据；复测保留原错题与正常对照；客服质检空态、失败时保留输入、重试与项目间隔离。开发侧在 1440px 桌面以及 1024、768、390、320px 视口运行交互自检。当前候选 S0.1 candidate-02 的 GLM 独立验收另按既定 Spec 进行。[交互检查](<E:/Codex存储/KEI-Fabric-design/bluejack-workspace-20261125/evidence/checks.json>) · [当前工程状态](../../../../collaboration/state.json)

