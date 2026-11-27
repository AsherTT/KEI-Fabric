# Portal 第二轮原站筛选
2026 年 11 月 25 日

**优先考虑原样二开时选 Payload；优先看报告型后台的排版时看 Bluejack。** 本轮依据用户对 LUNO／Flowbite 样稿的反馈，重新从 Awwwards 核对作品身份，实际打开工作区或作者导览。选型材料采用网站原画面。此前的 KEI 样稿仍是独立的旧方案。[桌面与手机看图、原站录屏](http://127.0.0.1:8201/) · [离线入口](<E:/Codex存储/KEI-Fabric-design/portal-originals-round-02/review/index.html>)

## 1. Payload CMS

Awwwards 2022-11-25 Honorable Mention 收录 Payload 官网。实拍来自 Build Labs 公开维护的 Payload 实例。 我用维护者公开的演示账号进入后台，打开左侧 Pages，在列表中选择 Home，再查看 Versions。左侧只负责切业务集合，搜索、列和筛选都在表格上方。进入一条记录后，编辑与版本历史共享同一页头。 [Awwwards](https://www.awwwards.com/sites/payload-cms) · [查看工作区或作者导览](https://payload.studiopo.net/admin)

在 KEI 里，把 Pages 换成用例集、运行记录和复测问题即可沿用这套阅读顺序。要做两版答案并排、关联模型费用，仍需补对应的业务视图。 Payload 核心和 @payloadcms/ui 都标为 MIT。可直接采用它的组件、样式和布局，保留版权与许可声明，换成 KEI 的名称和业务数据。这是三款里最有条件接近原样的一款。 [实际画面](http://127.0.0.1:8201/#payload) · [登录说明](https://github.com/buildlabs-io/payload-cms#live-preview) · [上游原生 UI 代码](https://github.com/payloadcms/payload/tree/d90eddd98c2c3d6cb3ffb498a26b2f19257d1871/packages/ui) · [MIT](https://github.com/payloadcms/payload/blob/d90eddd98c2c3d6cb3ffb498a26b2f19257d1871/LICENSE.md)

## 2. The Bluejack Group

Awwwards 2026-10-04 Nominee 的 Visit Site 直接到这个客户后台。仅体验公开 demo。 在登录页点 Try the demo 进入客户后台。六个模块横排在顶部，当前模块用短红线标记。总览先给一句报告判断，再展开指标；Recordings 先给摘要，下面才是筛选和逐条记录。我点了 Got stuck，列表缩到一条会话。 [Awwwards](https://www.awwwards.com/sites/the-bluejack-group-dashboard) · [查看工作区或作者导览](https://me.thebluejackgroup.com/)

适合让评审人读懂「这版能不能发、哪条证据值得打开」。如果八个模块都要常驻，横向导航与长中文模块名的组合需要另做窄屏验证。它的首页本身也有指标卡，最值得看的是报告到记录的衔接。 演示可公开操作。本轮未查到向第三方开放整套界面或源码复用的许可。一比一使用其原版设计需要取得授权；报告排版与信息先后顺序可作设计参考。 [实际画面](http://127.0.0.1:8201/#bluejack)

## 3. Rememo

Awwwards 2023-05-30 Nominee 收录 Rememo 产品。图来自作者当前官方导览。 从作者公开的 Board 导览切到 Task 和 Week，能看到同一项工作如何在任务详情、横向看板和周视图间呈现。黑色窄图标栏留出横向空间，列标题只给状态与数量，卡片显示任务名、日期和关联内容。 [Awwwards](https://www.awwwards.com/sites/rememo-kanban-boards-and-chat) · [查看工作区或作者导览](https://rememo.io/tour/en/board)

适合检验 KEI 的问题复测队列是否值得采用看板。运行费用和逐题证据仍需要表格与详情。 公开导览是按步骤切换的产品画面，实际工作区要求登录。拖动、保存和跨项目权限未验证，也未查到完整后台 UI 的复用授权。 [实际画面](http://127.0.0.1:8201/#rememo)

## 复刻的可行范围

Payload 原生集合列表、字段布局、筛选与后台导航均有源码，采用原组件可最大程度保留间距、排字与状态交互。GitHub 查询时主仓库约 4.6 万 stars，核实了主仓库与 @payloadcms/ui 包的 MIT 标记及具体提交。社区演示展示的是运行中的 Payload，当前 Home 只有一个版本；本轮看到了版本列表，跨版本差异展示仍待有两版数据时验证。要将它用于 KEI，应先确定仅复用原生 UI 的范围：整套 Payload 依赖自己的数据模型、管理端路由与权限，现有评测 API 和双版本对照仍需适配。原品牌标识、字体与演示素材需分别核对。[核查记录](<E:/Codex存储/KEI-Fabric-design/portal-originals-round-02/evidence/reuse.json>) · [原版后台文档](https://payloadcms.com/docs/admin/overview)

## 对比时淘汰的误匹配

- Veryable 的作品条目确实指向客户后台，但本次访问返回 403。仅凭登录或拦截页无法评估实际布局。[作品](https://www.awwwards.com/sites/veryable-business-portal)
- Mercury 的官方银行后台有可操作演示，实测能从 Home 进入 Transactions；此次在 Awwwards 核实的是同品牌 Command 发布页。将它排除出本轮主名单，避免把宣传页提名归给银行后台。[实际归档](https://www.awwwards.com/sites/https-mercury-com-command) · [银行后台演示](https://demo.mercury.com/)
- 名为 Fizzy 的 Awwwards 条目指向瑞士饮料，不能作为 37signals 同名项目管理工具的收录证明。[同名条目](https://www.awwwards.com/sites/fizzy)

本轮验收对象是参考设计。图库内 11 张截图、两段实操录屏、1440px／390px 切换及离线打开均已检查。后续正式前端实现与工程候选独立验收按项目原流程执行。[图库检查](<E:/Codex存储/KEI-Fabric-design/portal-originals-round-02/evidence/gallery-qa.json>) · [收录及 Visit Site](<E:/Codex存储/KEI-Fabric-design/portal-originals-round-02/evidence/award-crosscheck.json>)
