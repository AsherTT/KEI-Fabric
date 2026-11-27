# KEI Fabric Portal 原站筛选

2026 年 11 月 25 日 · S0 设计研究

**首选 Stripe Connect 的记录列表与详情，用于 Portal 的日常工作界面。** 用户从首页看到“两版都对了三题”，进入项目后，要能筛出唯一新增的收入错题，查看当次调用与原文，再回到同一批结果。Stripe 的公开演示走通了“筛选 → 单条记录 → 费用与时间线 → 返回原筛选”。需要并排解释两个版本时，补用 Data USA 的同指标对照。Osmo 负责与已定首页相接的导航、字形和点色。[Stripe 可操作演示](https://docs.stripe.com/connect/supported-embedded-components/payments?platform=web) · [Data USA 双对象原站](https://datausa.io/profile/geo/california?compare=texas) · [Osmo 公开目录](https://www.osmo.supply/collection)

## 三个原站，分别看哪里

### 1. Stripe Connect · 列表、费用、单条记录

- **出处与入口。** Awwwards 在 2016 年 4 月 8 日提名了 Stripe 官网。现行 Payments 是该品牌官方文档里嵌入的可操作演示。打开后向下找到带有 All、Disputes 两个标签的白色面板；外侧两栏属于文档导航。[Awwwards 提名](https://www.awwwards.com/sites/stripe) · [Payments 演示](https://docs.stripe.com/connect/supported-embedded-components/payments?platform=web)
- **桌面实操。** 在 1440px 视口，筛选条件排在表头上方，每行依次给出日期、状态、来源、右对齐金额。点击 Status，选择 Succeeded 并应用，总数从 88 变为 49。打开首条 113.72 美元记录，居中浮层列出手续费 3.91 美元、净额 109.81 美元及事件时间线。关闭后筛选条件、首行和总数均保留。切换 Disputes 再点一条记录，可以看到争议结果、原因和单据入口。[筛选结果](<E:/Codex存储/KEI-Fabric-design/portal-research-20261125/evidence/stripe-succeeded.jpg>) · [成功记录详情](<E:/Codex存储/KEI-Fabric-design/portal-research-20261125/evidence/stripe-succeeded-detail.jpg>) · [关闭后列表](<E:/Codex存储/KEI-Fabric-design/portal-research-20261125/evidence/stripe-return-filtered.jpg>) · [争议详情](<E:/Codex存储/KEI-Fabric-design/portal-research-20261125/evidence/stripe-dispute-detail.jpg>)
- **390px 实操。** 每行第一行显示金额与状态，第二行显示来源和时间。点第一笔 50 美元争议记录，打开几乎占满屏幕的面板，仍能读到状态、原因和时间线。KEI 可以把这两行换成“用例名＋退化状态”和“运行号＋版本＋时间”。[手机列表](<E:/Codex存储/KEI-Fabric-design/portal-research-20261125/evidence/stripeM-list.jpg>) · [手机详情](<E:/Codex存储/KEI-Fabric-design/portal-research-20261125/evidence/stripeM-detail.jpg>)
- **适用边界。** 这是官方样例数据。未进入商户账户，退款、付款、导出及真实账户权限均未验证。它能说明记录如何查阅，八模块导航、长原文对照及运行提交仍需按 KEI 业务设计。[Stripe 官方详情说明](https://docs.stripe.com/connect/supported-embedded-components/payment-details)

### 2. Data USA · 双版本对照、数据来源

- **出处与入口。** Data USA 在 2016 年 4 月 23 日获 Awwwards Honorable Mention。现行 California 档案可匿名操作，适合观察同一份档案怎样从一列切到两个对照对象。[Awwwards 收录](https://www.awwwards.com/sites/data-usa) · [California 档案](https://datausa.io/profile/geo/california)
- **桌面实操。** 点击 Add Comparison，搜索并选择 Texas，地址出现 `compare=texas`。左右两边以相同顺序列对象名、指标、年份与变化。进入 Economy，两栏继续保留各自的图、解释与数据来源。在 Workforce 图上打开底层数据按钮，实际出现含年份、性别、人口与年龄区间的行表。KEI 可把两个对象换成基准与候选，把底层行表换成逐题判定与依据页码。[双对象页面](https://datausa.io/profile/geo/california?compare=texas) · [对照首屏](<E:/Codex存储/KEI-Fabric-design/portal-research-20261125/evidence/data-texas-compare.jpg>) · [带来源的两栏](<E:/Codex存储/KEI-Fabric-design/portal-research-20261125/evidence/data-compare-source.jpg>) · [底层数据表](<E:/Codex存储/KEI-Fabric-design/portal-research-20261125/evidence/data-source-rows.jpg>)
- **390px 与边界。** 单档案首屏把指标压成多列小字，章节入口收成纵向列表。点 Economy 可直达该节。此次手机单档案页没有显示添加对照按钮。KEI 手机详情宜按“同一道题 → 基准回答 → 候选回答 → 判定依据”排列，保证两个版本都可读。数据导出、账户功能未验证；原站的城市摄影和长滚动章节会占用工作区首屏。[手机首屏](<E:/Codex存储/KEI-Fabric-design/portal-research-20261125/evidence/dataM-initial.jpg>) · [手机章节定位](<E:/Codex存储/KEI-Fabric-design/portal-research-20261125/evidence/dataM-economy.jpg>)

### 3. Osmo · 与首页连续的导航和资源目录

- **出处与入口。** Osmo 在 2025 年 2 月 8 日获 Awwwards Site of the Day。公开 Collection 是可点开的资源目录。桌面由居中紧凑导航进入深色三列卡片，每张卡把预览、名称、分类和更新时间放在一起；390px 改为单列。两个尺寸都从 Folder Tabs 卡片打开了独立预览，显示 Locked、预览视频和登录入口。[Awwwards 收录](https://www.awwwards.com/sites/osmo) · [Collection](https://www.osmo.supply/collection) · [Folder Tabs 预览](https://www.osmo.supply/preview?resource=folder-tabs) · [桌面目录实拍](<E:/Codex存储/KEI-Fabric-design/portal-research-20261125/evidence/osmo-cards.jpg>) · [手机目录实拍](<E:/Codex存储/KEI-Fabric-design/portal-research-20261125/evidence/om-initial.jpg>)
- **Demo Vault 核查。** 官方产品介绍可选视频章节。跳到 00:54 的 Resource details，讲解中可看到侧栏、中央说明和右侧来源入口。免费 Demo 的入口要求名字、邮箱及营销邮件同意；本次停在表单。会员侧的全局搜索、收藏、资源复制和权限仅有官方说明，未作为亲自操作的依据。[产品讲解](https://www.osmo.supply/product/vault) · [Demo 表单](https://www.osmo.supply/try) · [讲解画面](<E:/Codex存储/KEI-Fabric-design/portal-research-20261125/evidence/vault-chapter54.jpg>) · [表单实拍](<E:/Codex存储/KEI-Fabric-design/portal-research-20261125/evidence/gate-signup.jpg>)
- **适用边界。** 项目选择、工具目录和评测集入口可借卡片的标题与元数据层级。逐条查运行、对账或核对长文本时，每条记录留一张预览图会显著降低一屏可比较的行数。[目录实拍](<E:/Codex存储/KEI-Fabric-design/portal-research-20261125/evidence/osmo-cards.jpg>) · [同视口的记录表](<E:/Codex存储/KEI-Fabric-design/portal-research-20261125/evidence/stripe-list.jpg>)

## 八模块怎样落位

下表是 KEI 的设计取舍。沿用项目既定三组导航，项目选择在八模块之前，项目总览提供“新建任务”和最近运行。星号标出各模块最值得采纳的原站做法。[产品范围](../../../../../PRODUCT.md) · [Portal 入口与路由](../../../../../方案一-首页与Portal及开发脚手架.md)

| 分组与模块 | Stripe 的列表和详情 | Data USA 的对照和来源 | Osmo 的目录和层级 |
|---|---|---|---|
| 接入与配置 · 项目与 Agent | 选中项目后列 Agent、环境与活动版本 | 档案标题写明当前项目和环境 | ★ 最近项目卡片以名称、版本和更新时间区分 |
| 接入与配置 · 模型与提示词 | ★ 按模型、版本与启用状态筛选；点行查看配置 | 同字段对齐两个版本的提示词及参数 | 用名称和用途标出模板，长提示词进入详情 |
| 接入与配置 · 工具与数据 | 连接列表显示状态和最近验证时间 | 数据快照旁保留来源、版本和采集时间 | ★ 按工具或数据集分类，卡片进入连接详情 |
| 执行与观察 · 任务运行 | ★ 当前任务与历史分开，行内显示状态，详情按时间列步骤 | 任务引用的样本和配置能回到对应档案 | 项目内留一个醒目的“新建任务”，从此选择 Agent 版本并输入 |
| 执行与观察 · 运行记录与费用 | ★ 按运行、模型、时间筛选；每行费用可追至调用明细 | 对照两次同口径运行的费用与耗时 | 在详情标题区标出运行号、版本和时间；列表保持紧凑 |
| 质量与改进 · 用例回归 | 先筛“新增退化”，点行进入本题 | ★ 同题并列基准、候选、判定；保留题本、规则、资料版本 | 评测集入口显示题本名和版本，题目进入行列表 |
| 质量与改进 · 评测诊断 | 从异常行查看请求、工具回执和步骤时间线 | ★ 结论旁直达原文与调用，分别标明已证实和待核实 | 详情标题用短标签区分原文、请求与工具回执 |
| 质量与改进 · 问题复测 | ★ 问题队列按待复测、已修复、仍失败筛选，展开历次结果 | 原错题与正常对照题分列，注明修复版本与原始运行 | 在问题详情突出“发起复测”，回到原问题查结果 |

## 从已定首页进入工作台

本机 8197 的首页用纸灰 `#F4F3F3`、墨色 `#211E1C`、荧光绿 `#A6FF62`、紫色 `#6545FA` 和无衬线中西文字体。建议在 Portal 项目入口沿用字标、字重和底色，将绿留给当前主操作，紫用于选中或键盘焦点；“通过／新增退化／未判”始终写出文字。进入项目后，导航让位给既定三组侧栏，主区首先出现项目、Agent 版本和任务或记录。[已定首页与文案](home-portal-decision-20261125.md) · [8197 实际画面](<E:/Codex存储/KEI-Fabric-design/portal-research-20261125/evidence/home-approved.jpg>)

用首页的财报例子检验取舍：在项目里选两版和同一评测集，筛“新增退化”，点收入题；左边读到 120 万元，右边读到 210 万元，下方能打开第 2 页原文和该次请求。看完回到原筛选。输出修复版本后，同时复跑收入题和原本正常的对照题。短记录用 Stripe 式浮层，容纳双版本长回答和证据时用可直接打开的项目详情页。窄屏保持相同阅读顺序。[首页已定样例](home-portal-decision-20261125.md) · [现有项目方案](../../../../../方案一-首页与Portal及开发脚手架.md)

## 核查范围

- 开始时先查 GitHub。TanStack Table 有筛选、排序与分页能力，官方仓库当次返回 28,610 stars、最近推送为 2026-11-24 UTC、未归档。它是后续实现列表时可复用的基础，此次无依赖变更。[仓库](https://github.com/TanStack/table) · [仓库元信息](https://api.github.com/repos/TanStack/table)
- 另打开了 Linear 官方免注册演示，在手机问题列表点进 ENG-126 后看到活动历史。未核实 Linear 品牌官网对应的 Awwwards 作品条目，故只作业务旁证。Toggl 现行 Product Demo 打开后是六段视频，也未列入。[Linear 官方入口](https://linear.app/docs/start-guide) · [Linear 工作区](https://linear.app/demo) · [Toggl 产品讲解](https://toggl.com/product-demo)
- 以上为 Edge 浏览器在 1440×900 和模拟触摸视口 390×844 的设计考察。截图和页面记录均位于 E 盘。此次交接核实了人工发起的新会话及模型继承；源记录中项目四条 hook 的已审核条数为零，宿主自动触发仍待验证。S0.1 `candidate-01` 状态为 `awaiting_glm`，独立测试与最终报告复核均待执行。[阶段状态](../../../../collaboration/state.json) · [接棒回执](<E:/Codex存储/评测集中台/.tmp/context-handoff/packets/01a20c04-15b9-7482-b566-4cf6111748fb/successor-receipt.json>)
