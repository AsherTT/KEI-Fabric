# KEI Fabric 工作空间 · 第一轮框架

这是静态交互原型。项目使用示例数据，状态仅留在当前标签页内存，刷新即恢复。不会调用真实模型、运行评测、写入业务服务或改变账号。首页与登录仍单独保留。点击左上角品牌回到官网，单文件离线版回到项目总览。

在仓库根目录执行 `python -B -m http.server 63658 --bind 127.0.0.1 --directory frontend/prototypes`，打开 [项目总览](http://127.0.0.1:63658/workspace/) 或 [英文版](http://127.0.0.1:63658/workspace/?lang=en)。也可直接打开 workspace/index.html。单文件版无须安装依赖。

## 推荐体验顺序

1. 打开项目总览，选择「新建评测」，写下目标，选定被测版本与试跑题目，预览条件后开始单题试跑。评测运行显示本次试跑的进度和示例结果，不会重置原有整批报告。
2. 打开结果分析，比较基线、A、B 三个版本。选择「检查退步题」查看两道曾通过的题目。模拟复测展示版本 C 的独立记录，保留原运行的结论。
3. 在总览点击「待人工复核」，选中 FIN-04，对照原文，填写意见，判定通过或未通过。待复核数和 B 版示例指标联动。「已复核」可重新打开，未通过的题进入问题复测。所有题处理完会出现完成提示。
4. 左上切换「新项目」，创建评测集草稿并新增题目。此项目没有接入 Agent，不能直接开跑。切回财报问答继续演示。顶部搜索支持 Ctrl / ⌘ + K，输入题号可定位示例。左下「原型与组件来源」可以进入空项目或模拟断线。
5. 窄屏从左上角菜单切换模块。选择队列中的题目后点「查看原文证据」，返回列表可以继续选题。原型支持系统减少动态偏好。

## 模块边界

Portal 是进入项目并开展工作的空间。Dashboard 体现在总览摘要和结果分析，共用项目、版本和运行上下文。页面围绕用户任务拆分，不要求使用者学习 API 名称。

| 入口 | 要回答的问题 | 第一轮覆盖 | 正式接入还需确认 |
|---|---|---|---|
| [项目总览](./index.html#overview) | 我今天先处理什么 | 新建评测、最近运行、趋势、待办与快捷入口 | 项目范围的跨运行汇总和待办来源 |
| [评测集](./index.html#sets) | 测哪些题 | 题目检索、查看标准与证据、空项目草稿 | 发布、候选题入库与来源版本 |
| [场景与标准](./index.html#criteria) | 如何判断答得对 | 场景卡片、通过条件、关联样例、新场景草稿 | 场景版本、校准和盲评隔离 |
| [评测运行](./index.html#runs) | 测谁、用了什么条件 | 条件预览、单题试跑和历史运行详情 | 任务、批次、工具权限、预算及重试 |
| [结果分析](./index.html#analysis) | 改版是否有效 | 版本对照、失败分析、示例用量与费用 | 逐题可比性、计费来源、缺测与不可比标记 |
| [复核与复测](./index.html#review) | 错在哪、修好了吗 | 对读证据、复核意见、跳过与重开、模拟复测 | 写入对象、权限、问题归属、采用决定 |
| [项目设置](./index.html#settings) | 哪些东西已接好 | 只读接入摘要、配置说明和运行保障入口 | 真实写入与管理员权限 |

[完整接口归属清单](api-map.md) 逐项记录 dev 的 86 个路径、105 个方法与路径组合，并标出 dev-new 中已有的契约。主要依据是 dev 的 frontend/openapi.json，文件最近提交 7618662。开发分支 dev-new 在 6981c20 只有 25 条路径，原型不代表这些接口已在该分支具备。

## 组件来源与改动

| 来源 | 实际取用 | 页面与处理 |
|---|---|---|
| [shadcn Table](https://ui.shadcn.com/docs/components/radix/table) | 官方 new-york-v4 注册表源码，src/table.tsx | 最近运行、同条件版本表。保留语义表格，表头及悬停按本站重新配色 |
| [shadcn Tabs](https://ui.shadcn.com/docs/components/radix/tabs) | 注册表源码，src/tabs.tsx | 结果分析与复核视图，键盘操作、选中态与 URL 片段联动 |
| [shadcn Input](https://ui.shadcn.com/docs/components/radix/input) | 注册表源码，src/input.tsx | 全局搜索、试跑目标、草稿编辑，焦点采用墨靛色 |
| [shadcn Progress](https://ui.shadcn.com/docs/components/radix/progress) | 注册表源码，src/progress.tsx | 运行通过率条。补传 value 以供辅助技术读取 |
| [shadcn Button](https://ui.shadcn.com/docs/components/radix/button) | 沿用项目 frontend/src/components/ui/button.tsx | 主操作、次操作与按压反馈，人工判断使用同等大小描边 |
| [Radix Dropdown Menu](https://www.radix-ui.com/primitives/docs/components/dropdown-menu) | 项目已安装的 radix-ui | 项目切换、时间范围、版本及题目选择，支持方向键和 Esc |
| [Radix Dialog](https://www.radix-ui.com/primitives/docs/components/dialog) | 项目已安装的 radix-ui | 新建评测、证据放大、项目说明、搜索和手机菜单。居中显示、焦点约束、Esc 关闭 |
| [Lucide](https://lucide.dev/) | lucide-react 图标 | 导航、搜索、状态、上下题和复核操作 |
| [HeroUI Table](https://heroui.com/en/docs/react/components/table) 与 [shadcn Sidebar](https://ui.shadcn.com/docs/components/radix/sidebar) | 交互与布局参考 | 表格状态、侧栏收起与窄屏切换。玻璃材质、图表和证据布局自行实现 |

shadcn 注册表来源为 https://ui.shadcn.com/r/styles/new-york-v4/ 下的 table.json、tabs.json、input.json、progress.json。样式合并改由 clsx 完成，按 data-slot 编写本地 CSS。开源组件许可见 [NOTICE.txt](NOTICE.txt)。查看过 HeroUI Pro、beUI Pro、Watermelon UI 与 Libraries.dev，未拷贝付费组件或模板。

新横幅使用 ImageGen 参考已确认的暖石白概念图和登录插画生成。字体复用首页 Manrope、Noto Sans SC 并补充 100 个工作区汉字。字体许可在 ../homepage/assets/。浅色玻璃用于辅助层，正文和财报证据提高不透明度。

## 修改与重建

可编辑源码位于 src/main.jsx 和 workspace.css。本轮使用前端现有的 React 19、radix-ui、lucide-react、clsx、class-variance-authority 和 Rolldown。位于 workspace 目录时执行 `node src/build.mjs`，或追加已有 frontend/node_modules 的绝对路径。运行已生成的 workspace.js 不需要 Node。后续选型可逐页替换模块内容，复用项目、导航、语言和交互组件。
