# KEI Fabric 完整后台选型与二开样稿

2026 年 11 月 25 日，用户明确要求以数据中台同类 Portal 为基准，重新在 Awwwards 找完整后台。上轮 Stripe、Data USA、Osmo 留作单项交互资料。此次选用 LUNO Admin 作为完整后台的结构参考，采用 MIT 授权的 Flowbite React Admin Dashboard 源码二开。[可操作样稿](http://127.0.0.1:8200/) · [原站实拍、操作录像与验收清单](http://127.0.0.1:8200/comparison.html)

## 数据中台的参照对象

实际打开 KEICurator 已批准的 8898 原始 HTML（SHA-256 `d78cc483c7abe8669aad094980c750758969c447057ea68c7f32db479ed6b36d`），切换到银墨灰，从工作台进入资产库。模块导航、标题和页头工具持续可用，内容区从统计、待处理事项和最近记录切换到可筛选列表。当前工程的 PortalLayout 同样承载共用模块侧栏、页头和嵌套路由。KEI Fabric 首页继续承担展示，用户从首页进入项目选择后再创建任务。[数据中台定稿记录](<E:/Codex存储/KEICurator/docs/design/direction-approved.md>) · [数据中台布局源码](<E:/Codex存储/KEICurator/frontend/src/features/portal/PortalLayout.tsx>) · [工作台实拍](<E:/Codex存储/KEI-Fabric-design/portal-workspace-20261125/site/references/curator-desk.jpg>) · [资产库实拍](<E:/Codex存储/KEI-Fabric-design/portal-workspace-20261125/site/references/curator-assets.jpg>)

## Awwwards 与后台实物的对应关系

| 产品 | Awwwards 收录的实际对象 | 在后台实际打开的路径 | 本轮取舍 |
|---|---|---|---|
| LUNO Admin | 2022-03-30 Nominee，收录对象就是 Bootstrap 后台模板。Visit Site 进入作者的演示索引。 | Project List → Tasks → New Task。任务表单显示标题、内容、日期、时间和标签。390px 下项目卡收成单列。 | 首选项目组织方式。项目上下文、跨模块导航、当前页面的业务操作都在一个应用窗口里。KEI 将长应用目录改为三组八模块，低层筛选收在内容区。作者源码为商业模板。[Awwwards](https://www.awwwards.com/sites/luno-admin-dashboard-template) · [作者索引](https://wrraptheme.com/templates/luno/marketing/index.html) · [后台项目页](https://wrraptheme.com/templates/luno/app-project.html) · [任务页](https://wrraptheme.com/templates/luno/app-tasks.html) · [商品与许可](https://themeforest.net/item/luno-bootstrap-5-responsive-admin-dashboard-template/36214125) |
| DAdmin | 2018-08-13 Nominee，收录完整响应式后台。Visit Site 指向 ThemeLooks 的 .com 旧演示地址。 | 在同品牌可访问的 .net 演示内，从 Orders 导航至 Order View，左边全局菜单贯穿两页。 | 队列和详情关系清晰。深色侧栏、用户头像和电商指标在 KEI 会抢占首屏空间，留作备选。源码为商业模板。[Awwwards](https://www.awwwards.com/sites/responsive-admin-template) · [订单后台](https://themelooks.net/demo/dadmin/html/orders.html) · [订单详情](https://themelooks.net/demo/dadmin/html/order-view.html) · [作者商品](https://themeforest.net/item/dadmin-responsive-bootstrap-admin-dashboard/22256724) |
| Flowbite React Admin Dashboard | 2021-12-27 的 Nominee 是 Flowbite 组件库。该团队另提供官方完整后台和 MIT 源码。 | Dashboard → Products → Edit item，在公共演示实际打开编辑表单。 | 实现来源。固定上游模板提交，改工作区外壳、导航与业务表，并更新 Flowbite React 组件版本。未取用付费 Pro 资源。[品牌收录](https://www.awwwards.com/sites/flowbite-tailwind-components) · [React 后台](https://flowbite-react-admin-dashboard.vercel.app/) · [模板固定版本](https://github.com/themesberg/flowbite-react-admin-dashboard/tree/ce3afeb2149ad5a91e59c8e98c85e9220224c744) · [根目录 MIT 许可](https://github.com/themesberg/flowbite-react-admin-dashboard/blob/ce3afeb2149ad5a91e59c8e98c85e9220224c744/LICENSE) |

上游 React 后台模板是旧样例，GitHub 本次返回 84 stars，最后推送于 2024-05-06。采用的是它的结构和授权源码，实际 UI 组件更新到 Flowbite React 0.12.17。组件仓库本次返回 2,150 stars，最近推送于 2026-10-30。该模板根目录附有 Themesberg 的 MIT LICENSE，私有演示包的 package.json 标作 UNLICENSED；本样稿保留源码许可及第三方署名。LUNO、DAdmin 的公开演示验证了界面路径，未验证商户账户、真实服务端写入或付费版功能。[组件仓库](https://github.com/themesberg/flowbite-react) · [组件版本](https://github.com/themesberg/flowbite-react/releases/tag/flowbite-react%400.12.17) · [归档入口记录](<E:/Codex存储/KEI-Fabric-design/portal-workspace-20261125/evidence/awwwards.json>) · [实际表单观测](<E:/Codex存储/KEI-Fabric-design/portal-workspace-20261125/evidence/source-actions.json>)

## 二开产物和验收

- **项目入口。** 8200 的首页使用已选 8197 首页四个前端文件的等字节副本。点击 Portal，选择财报问答或客服质检，进入项目工作台。新稿独立保存在 E 盘。[从首页进入](http://127.0.0.1:8200/home/) · [项目选择](http://127.0.0.1:8200/#/projects)
- **固定导航。** 接入与配置包含项目与 Agent、模型与提示词、工具与数据。执行与观察包含任务运行、运行记录与费用。质量与改进包含用例回归、评测诊断、问题复测。八项都加载对应的示例记录，切换时保留同一项目外壳。[工作台](http://127.0.0.1:8200/#/finance/overview)
- **核对与复测。** 筛出新增退化，打开收入题，可看到基准 120 万元、候选 210 万元、第 2 页原文，以及指向 RUN-1048 的费用和事件记录。桌面旁栏可保持打开并切换记录，窄屏单独显示详情。复测草稿带入原错题与一条正常对照题。[打开收入题](http://127.0.0.1:8200/#/finance/cases?filter=新增退化&detail=FIN-01) · [桌面实拍](<E:/Codex存储/KEI-Fabric-design/portal-workspace-20261125/site/references/kei-case.jpg>) · [手机实拍](<E:/Codex存储/KEI-Fabric-design/portal-workspace-20261125/site/references/kei-mobile-case.jpg>)
- **状态与边界。** 新建任务可在本标签页保存草稿，刷新仍可查看。空项目、模拟保存失败、保留输入并重试均已实跑。模型、费用和工具记录是固定样例；本次不产生真实模型调用或业务账单。[空项目](http://127.0.0.1:8200/#/service/overview) · [失败重试实拍](<E:/Codex存储/KEI-Fabric-design/portal-workspace-20261125/site/references/kei-failure.jpg>)
- **验证。** 在 Edge 桌面 1440px、模拟触摸 390px 和 320px 上运行交互检查，覆盖项目跳转、所有模块、原文、调用记录、旁栏换题、筛选保留、刷新、本地草稿和键盘。32 项检查通过。独立工程候选与本设计样稿分别留证。[检查记录](<E:/Codex存储/KEI-Fabric-design/portal-workspace-20261125/evidence/accept.json>) · [可修改源码与构建入口](<E:/Codex存储/KEI-Fabric-design/portal-workspace-20261125/workspace/README.md>)

