# 按已定首页和数据中台筛选 Portal
2026 年 11 月 25 日。用户要求先对照数据中台的 Portal 判断风格。此次交付原站对照，候选方向等待选择。[看左右对照](http://127.0.0.1:8203/) · [离线打开](<E:/Codex存储/KEI-Fabric-design/portal-fit-curator-20261125/site/index.html>)

**结论。** 以 KEICurator 已定的 8898 银墨灰应用外框为主参考，列表结构优先看 Twenty。若范围严格限定 Awwwards 已收录的产品品牌，优先看 Attio。费用详情的完整可点实例另列 Mercury。不同出处在对照页逐项标注。

## 两个基准
- 当前首页有纸灰底、近黑字、亮绿色 Portal 入口，首页内嵌的深色工作台已有固定左导航。进入评测后台时，项目与模块仍在左边，正文换成能长期阅读的浅色表格，即可保留这一空间关系。将荧光绿限于当前主操作是本次设计建议。[首页](http://127.0.0.1:8197/) · [内嵌预览](http://127.0.0.1:8197/#vault)
- 8898 定稿在 1440px 下使用完整银灰窗口、242px 侧栏，首屏同时可见趋势、待办和资产目录。实点资产库的第一份 PDF，8898 原型打开居中弹窗。当前工程资产库的桌面检查区定义为 390px 右栏。两者的详情呈现要按具体版本区分。[定稿及原型](<E:/Codex存储/KEICurator/docs/design/direction-approved.md>) · [当前工程布局](<E:/Codex存储/KEICurator/frontend/src/features/portal/PortalLayout.tsx>) · [资产库样式](<E:/Codex存储/KEICurator/frontend/src/features/catalog/asset-workspace.css>)
- 你的数据中台已有选型记录，明确采用 Twenty 与 Label Studio 的列表组织，参考 Supabase Studio 的详情字段分组。这是推荐 Twenty 的实际来源。Bluejack 的横向导航和衬线报告标题改变了这两个基准的布局和阅读重心。[数据中台原始研究](<E:/Codex存储/KEICurator/docs/research/right-workspace-open-source-20261114.md>)

## Twenty
KEICurator 的设计记录明确把 Twenty 用作资产、来源和任务列表的参考。实际点击 Companies、People、Opportunities，左栏都留在原位，右侧在连续表格和状态看板之间切换。 它的网格比 8898 紧，彩色字段和列数也更多。适合沿用工具栏与数据表的关系，中文行高、首屏字段和银墨灰外框以数据中台为准。正式工作区入口需要登录；本次体验的是官网演示。

未查到 Twenty CRM 对应的 Awwwards 条目。twenty-ui 包采用 MIT；主仓多数应用代码采用 AGPLv3，企业标记文件另有商业许可。 [操作官网内嵌演示](https://twenty.com/) · [官方发布记录](https://twenty.com/releases) · [主仓与组件许可](https://github.com/twentyhq/twenty/blob/7ec05e901f0d3011af06d4479f5c47bccb02fa58/LICENSE)

## Attio
浅灰侧栏按对象分组，名称与字段沿同一条表格轴排列。官方说明支持从表内向右预览记录，保留原行高亮，还能在预览内上下切换记录。这和现行 KEICurator 的资产检查方式相近。 多种浅色标签在 CRM 中用来区分岗位、来源和阶段。评测中台只需给退化、失败、未判等状态留颜色。截图取自官方文档；本次未登录客户工作区进行实操。

Awwwards 2021 年收录 Attio 官网。此次未核实到整套商业后台界面或源码的复用授权。 [Awwwards 收录](https://www.awwwards.com/sites/attio) · [官方平台演示](https://attio.com/help/academy/introduction/platform-demo) · [右侧预览说明](https://attio.com/help/reference/managing-your-data/records/create-and-view-records#preview-a-record-from-a-table-or-kanban-view) · [侧栏出处](https://attio.com/help/reference/productivity-collaborating/navigating-your-workspace) · [表格出处](https://attio.com/help/reference/managing-your-data/views/create-and-manage-table-views)

## Mercury
实际从 Home 进入 Transactions，再打开一条演示交易。侧栏保留，金额、账户、日期和附件在右侧面板展开，原表格仍可见。可直接体验将运行号、费用、工具回执和证据放在何处。 银行首页账户卡和金融指标占用较多版面，适合参考交易列表与详情的局部动作。390px 实测下侧栏收起，金额等后排字段需在表内横向查看。

Awwwards 核到的是 Mercury Command 发布页，银行后台仅作为同品牌的补充实操参考。本次未核实到原版后台的复用授权。 [进入官方演示](https://demo.mercury.com/transactions) · [作者介绍公开演示](https://mercury.com/blog/designing-in-the-open) · [Awwwards 实际条目](https://www.awwwards.com/sites/https-mercury-com-command)

## 看图时的判断标准
将左侧从「资产库」切换到「首页内嵌工作台」。观察入口后的项目标识、侧栏位置与字形能否延续，再看主要动作和记录列表是否在第一屏出现。外框、轻玻璃和中文间距可直接以自家定稿为依据，记录字段、证据来源与状态颜色按评测业务定义。Attio 的多色字段、Twenty 的高密度列和 Mercury 的金融首页卡片若整套搬入，都会增加阅读负担。

## 核验
Twenty 官网内嵌演示实际切过三个模块，独立账户入口转登录，390px 下未能实测同一互动窗口。Attio 为官方文档原图和预览操作说明。Mercury 官方演示实测从交易列表打开记录，右侧显示单笔金额、账户与附加信息。对照页在桌面和 390px 下逐张检查，录屏可播放，离线版可打开。[官网操作](<E:/Codex存储/KEI-Fabric-design/portal-fit-curator-20261125/evidence/twenty-actions.json>) · [Mercury 打开记录](<E:/Codex存储/KEI-Fabric-design/portal-fit-curator-20261125/evidence/mercury-open.json>) · [GitHub 许可核对](<E:/Codex存储/KEI-Fabric-design/portal-fit-curator-20261125/evidence/twenty-license.json>) · [Awwwards 出处](<E:/Codex存储/KEI-Fabric-design/portal-fit-curator-20261125/evidence/award.json>) · [展示页自检](<E:/Codex存储/KEI-Fabric-design/portal-fit-curator-20261125/evidence/viewer-check.json>)
