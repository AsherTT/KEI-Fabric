# KEI Fabric 前端原型定稿记录

**2026 年 11 月 25 日，用户确认 8211 正文推页版为本次视觉与交互基线。** 用户指示“先这样吧，定稿这一版的原型”，并要求先核查前后端任务、开发顺序与技术栈。本记录固定已展示的页面和行为。业务开发计划见[核查稿](./Portal前后端开发顺序与模块任务-20261125.md)。

| 项 | 定稿对象 |
|---|---|
| 基线编号 | `portal-paper-turn-20261125` |
| 试用入口 | [Portal](http://127.0.0.1:8211/?v=push#/finance/quality) · [首页至目录](http://127.0.0.1:8211/home/) · [最终推页录屏](http://127.0.0.1:8211/preview/paper-turn.webm) |
| 固定副本 | [E 盘定稿 ZIP](<E:/Codex存储/KEI-Fabric-audits/design/portal-paper-turn-20261125/portal-paper-turn-20261125.zip>)。解压后打开 `site/home/index.html` 或 `site/index.html`。 |
| 包 SHA-256 | `4f155fe17ca4fa831d2aa724aaa741c2d4d002d68070fb4717c2ca0166d01751` |
| 内容核查 | 包内 `manifest.json` 列出 60 个原型文件及逐文件 SHA-256，含 9 个源文件。32 个网站文件与 8211 实际返回的字节一致。归档已逐项读回并与原文件复核；从解压副本断网实测首页 → 目录 → 财报评测集及四个资产视图。 |
| 实现与证据 | [原型目录](<E:/Codex存储/KEI-Fabric-design/openmetadata-portal-motion-refined-20261125>) · [正文推页复核](<E:/Codex存储/KEI-Fabric-design/openmetadata-portal-motion-refined-20261125/evidence/page-turn/verification.json>) · [封面换层复核](<E:/Codex存储/KEI-Fabric-design/openmetadata-portal-motion-refined-20261125/evidence/deck-stress.json>) |

**固定内容。** 只读首页与同款字体、封面和配色；项目内目录、评测集与草稿入口；同一资产下的用例质量、样本字段、数据血缘、运行历史；单题双版本回答、来源快照、失败重试和复测草稿；窄屏证据抽屉、键盘返回和减少动效。四张封面可翻阅。正文使用 470 毫秒双向推页，两页沿互补边界交接，旧画面不可交互。正式移植需同时通过“正文有明显位移”“同一位置无文字叠印”“封面换层无穿模”三项检查。

**工程边界。** 原型使用固定样例，草稿随页面刷新清空。归档提供可离线打开的构建物；重构建脚本引用本机 E 盘已有的依赖和字体工具。样例中的分数、运行号、连线和费用用于验收设计。产品功能、未出现的管理界面、独立测试、Git 与发布各按项目路线和授权执行。定稿当天工程状态为 `S0.1 / candidate-02 / awaiting_glm`。[工程状态](../../../../collaboration/current-state.md)

