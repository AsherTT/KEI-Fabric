# KEI Fabric 工作空间 · 第一轮框架

这是使用示例数据的交互原型。新建评测中的「检查已有回答」和「导入评测记录」在浏览器内执行单题规则。「调用助手」仅模拟试跑，统计使用示例数据。记录只保留在当前标签页，刷新即清空。不调用模型、不写业务服务、不改变账号或项目成绩。首页与登录仍单独保留。

在仓库根目录执行 `python -B -m http.server 63659 --bind 127.0.0.1 --directory frontend/prototypes`，打开 [项目总览](http://127.0.0.1:63659/workspace/) 或 [英文版](http://127.0.0.1:63659/workspace/?lang=en)。也可直接打开 workspace/index.html。单文件版无须安装依赖。

## 工作区导航

项目总览在顶部，项目设置在底部。评测工作包含[评测运行](./index.html#runs)、[评测报告](./index.html#analysis/report)和[版本比较](./index.html#analysis/compare)。质量改进包含[人工复核](./index.html#review)和[问题复测](./index.html#review/issues)。评测资源依次为助手管理、评测集、场景与标准和评分器校准。收起时保留图标及可访问名称，移动菜单和全局搜索沿用同样的分组。

[助手管理](./index.html#assistants)采用已确认的 P06 双角色方案。[评测运行](./index.html#runs)采用 P07 方案 C 的三栏结构和大列表方案 A 的分页交互。旧的 a、b、c 链接统一进入看板。版本、试跑、回执及费用均为示例。

初始 128 条模拟任务分为运行中 8 条、待处理 12 条和已结束 108 条。每栏独立翻页，每页三张，同栏只展开一张。查看全部或选择单一状态后进入每页八条的全宽列表。返回看板时保留分栏页码与展开项。筛选条件改变时回到第一页。模拟新增先提示，点击刷新查看后才加入任务并清空筛选。本地检查和单题试跑可直接回查原记录。

分段按钮遵循[原型和正式开发共用的水流式切换规范](../../../docs/design/README.md#水流式按钮切换)。P06 使用 src/assistant-preview.jsx 和 assistant-preview.css，P07 使用 src/run-board.jsx 和 run-board.css。P07 复用本地 shadcn Pagination、Table、Progress、Input，按 [Radix Accordion](https://www.radix-ui.com/primitives/docs/components/accordion) 实现单栏展开。布局参考 [beUI 看板](https://pro.beui.dev/components/kanban-board) 和 [HeroUI 分页](https://heroui.com/en/docs/react/components/pagination)；未复制付费源码。

## 单题试跑 · C+A+B（已确认）

从评测运行打开[单题试跑](./index.html#runs/trial)。默认展示资料流向，选择步骤可核对输入、输出和模拟回执。点击助手引用或未保留的页码打开原文对照。切换到耗时与费用时保留选中步骤。题号菜单可体验通过、未通过、缺失回执、未试跑和请求超时。重新试跑只产生本地模拟结果，不写入看板历史。

[试跑组件](src/trial.jsx)与[样式](trial.css)复用工作区按钮、下拉菜单、居中对话框和水流切换。时间线与流向图使用 CSS 和 SVG，异常节点用单层红色选中框和浅红悬停背景。

## 评测报告 · P09 组合版（已确认）

从项目总览的「查看报告」、评测运行的 FIN-024 或评测工作进入[评测报告](./index.html#analysis/report)。默认展示四类题目的立体竖柱。切换到实心饼图可按结果查看占比。点击柱体或扇区进入逐题结果，分布和列表切换保留题号、关键词与筛选。对比版本仍可通过[版本对比](./index.html#analysis/compare)访问。

初始通过率为 104 / 120，10 题未通过（含 2 题退步），6 题待复核。沿用 8 道工作区题目及 112 道补充样例。复核结果仅在当前页面会话生效。可从退步题、未通过题或 FIN-01 正常样例进入 P10。

[报告组件](src/report.jsx)复用已有表格、输入框、分页和水流切换。[图表](src/report-visual.jsx)采用 SVG 扇区和 CSS 立体竖柱，样式见 [report.css](report.css)。补充字形使用公共 Noto Sans SC 子集，沿用原 OFL 许可。

## 问题诊断 · P10 组合版（已确认）

从 P09 进入[执行路径](./index.html#analysis/diagnosis/FIN-08)。默认定位当前题的可观察偏差。点击步骤核对输入输出和原始回执，切换「答案对照」可查看年报与判据。「耗时分布」「用量与费用」保留当前节点。窄屏点节点进入居中弹窗。返回报告时保留逐题视图与筛选。

- FIN-08 的生成输入节选含第 53 页，回答采用了错误的确认时点。可以定位到生成结果的偏差，根因仍待验证。
- [FIN-32](./index.html#analysis/diagnosis/FIN-32) 缺少重排和生成回执。缺失记录不代表未执行，无法确定的依赖和耗时不补造。
- [FIN-01](./index.html#analysis/diagnosis/FIN-01) 用作正常对照。示例仅含 FIN-024 的第一次尝试。计量、回执及诊断建议均为模拟，不调用模型或发起复跑。

[诊断组件](src/diagnosis.jsx)与[样式](diagnosis.css)复用工作区的菜单、对话框和水流切换，用 SVG 表示并行检索和汇聚，用时间条展示调用重叠。端到端耗时不累加并行跨度。费用只按示例模型调用和单价估算。

## P11 版本比较（已确认）

比较配对变化、整批耗时与单题通过成本。基线 FIN-022 支持分别对比 FIN-023、FIN-024。两版都有判定的 114 题参加配对，另 6 道待复核。逐题配对是固定模拟样例。结果流向采用固定状态顺序的 SVG 流带和独立数量标签，强调改善和退步路径，点击流带联动题目。1 题通栏，2 题在桌面并排、窄屏纵排，3 题纵排，4 题起使用列表和详情。

## P12 人工复核（已确认）

[逐题核对](./index.html#review)与列表都可进入精读，从原入口返回。原判、回答、证据和人工裁定分开呈现。未通过时选择归因，原文缺失暂停提交。重开和提交仅更新当前页面内的示例数据。

默认使用 FIN-024 的 6 道待复核题，结果联动报告。另可选择[大批量模拟](./index.html?batch=120#review)，将报告的 120 题全部作为独立待复核样例，按题号及分类筛选。两组记录、草稿、进度分开，刷新重置。复用工作区的分页、Radix 菜单及水流切换组件。

桌面端 1–3 题横排，4–6 题纵排。超过 6 题，队列每页 6 题，列表每页 10 题。复用 P07 的 [Pager](src/pager.jsx) 与 [shadcn Pagination](src/pagination.tsx)。队列点击中间页码跳页，列表可直接点页码或通过省略号跳页。按筛选顺序固定待处理页的题目，提交后直接选中下一题，跳过已清空的页。剩余题目可放进一页时收拢。全局进度以当前批次为分母。窄屏从题目按钮展开带分页的队列。

## P13 问题复测（已确认）

从[评测运行](./index.html#runs)打开[报告](./index.html#analysis/report)后就能看初判、依据和待复核项。判断有争议时进入人工复核；确认助手有问题且已有新构建时进入[问题复测](./index.html#review/issues)。也可从质量改进、复核页、报告的优先核对区或全局搜索直接进入。判据有误走评分器校准，资料缺失先补证。

概览依次展示原错题、正常对照、整批回归与采用决定。点击前两项可进入[逐题对照](./index.html?panel=cases#review/issues)。模拟运行保留 FIN-024 的原始快照。C 修复 2 题但 FIN-01 新增关键退步，整批通过数从 104 变为 105，暂缓采用。D 无新增退步，106 题通过。两次比较均有 6 题待复核。条形图按全部 120 题计，变化仅统计两边都有判定的 114 对。重新复测和记录决定均为本地模拟，不会修改、发布助手或覆盖旧报告。

## P14 评分器校准（已确认）

[验证概览](./index.html#calibration)区分校准集表现和独立留出验证。[判定对照](./index.html?cal=comparison#calibration)按同一批已保存的回答核对两版评分规则。[专家盲评](./index.html?cal=blind#calibration)隐藏机器结论及他人投票，模拟意见分歧时由仲裁人另行判断。图表与 P09 复用同一套实心饼图、立体柱状图和切换组件。两图以双方可判样本为分母，留出验证进度单独计数。角色、样本与门槛均为本地示例。见[校准页面](src/calibration.jsx)和[图表组件](src/report-visual.jsx)。

## P15 项目设置 · C 主布局与 B 详情编辑

打开[项目设置](./index.html#settings)，点击运行检查清单中的任一项，右卡切换至对应的生效摘要和编辑区。窄屏自动定位详情，可按「回到清单」返回原项。示例项目中的成员、连接、工具与资料、预算、采集、辅助诊断均在本地模拟。实际项目权限、凭据、计费和运行环境不受影响。

试一题估算 ¥0.25，批量 120 题估算 ¥30。将单次上限从 ¥20 改到 ¥35，保存后核对左侧状态和变更记录。模拟只读、空态、加载或保存失败时，检查禁用与恢复。修改记录范围后，在辅助诊断里用 FIN-08 查看证据缺失时的提示。原规则复查只演示零次或一次，未执行真实调用。刷新重置。实现见[设置页](src/settings.jsx)和[样式](settings.css)。

## 评测集 · 方案 C（已确认）

2026-12-14 确认列表采用方案 C，每页六张卡片并保留原版六组渐变、图标和主题文字配色。六色为本页特批装饰色，不表示题目类型或发布状态。评测集详情采用下述双视图。

[主题卡片](./index.html#sets)每页最多六个，第二页六条为翻页示例。切换状态、主题、排序或搜索会回到第一页。点击「年度财报问答」进入[评测集详情](./index.html#sets/annual)，「用于评测」进入该集的模拟试跑。其他卡片仅供浏览，导入、新建和编辑未接业务。

## 评测集详情 · 逐题核对与表格管理（已确认）

[年度财报问答 v3](./index.html#sets/annual) 默认显示逐题核对，使用示例题库中的 8 道题。参考答案独立于助手输出。表格管理中，竖线标记当前题目，复选框用于批量复制。搜索和勾选在两种视图间保留。勾选总数包括被搜索条件隐藏的题目。全选只影响当前匹配项。点击「核对」回到对应题的参考答案、判断标准和原文。草稿按题号去重，保留到当前标签页刷新，不写入已发布版本。财报节选仅为示意。

## 场景与标准 · 卡片、详情与编辑（已确认）

在[场景目录](./index.html#criteria)中按分类、发布状态或文字找场景。[详情](./index.html#criteria/detail-FIN-04)并排展示五项判定规则与关联题目的正反例，窄屏上下排列。场景 v2 关联年度财报问答 v3。版本记录和示例答案均为演示内容。

[编辑器](./index.html#criteria/edit-FIN-04)支持对照发布版本和保存本地草稿。新增场景从名称、业务问题和通过条件开始，不自动关联评测集。未保存的输入仅在场景模块内暂存。已保存的草稿保留到刷新，不写入业务接口或变更已发布版本。

## 推荐体验顺序

项目总览采用方案 A。「最新评测」列出版本与评测集，可打开报告、切换近 6 次或 12 次趋势。右侧「需要处理」可查看两道基线通过、版本 B 未通过的示例题，展示当前回答和原文。这里不补造基线回答。「继续复核」优先回到本次浏览的待复核题，已处理则按队列继续，全部完成后可查看记录。窄屏先显示评测摘要和待办，再列最近运行。

1. 从项目总览打开「新建评测」，在「检查已有回答」中保留 120 万元和第 3 页，点击「检查这一题」。对照第 2 页收入和第 3 页支出，查看金额、引用位置、正文支持三项判断。「修改后重查」改为第 2 页可通过，选「未采集引用」或在第 2 页勾选「仅有页码」则缺证待核。回到「评测运行」可分别重开每次本地检查。若要体验原试跑流程，选择「调用助手」，选定版本与题目并预览，再点「开始模拟试跑」。
2. 在「评测工作」点击「版本比较」比较基线、A、B。选择「检查退步题」查看两道曾通过的题目。模拟复测展示版本 C 的独立记录，保留原运行的结论。
3. 在总览点击「待人工复核」，选中 FIN-04，对照原文，填写意见，判定通过或未通过。待复核数和 B 版示例指标联动。「已复核」可重新打开。复测页独立演示已绑定构建的历史问题，未自动接收本次新增的人工判定。所有题处理完会出现完成提示。
4. 左上切换「新项目」，创建评测集草稿并新增题目。此项目没有接入 Agent，不能直接开跑。切回财报问答继续演示。顶部搜索支持 Ctrl / ⌘ + K，输入题号可定位示例。左下「原型与组件来源」可以进入空项目或模拟断线。
5. 窄屏从左上角菜单切换模块。选择队列中的题目后点「精读原文」，返回列表可以继续选题。原型支持系统减少动态偏好。

## 新建评测 · P02 方案 B

从总览、评测集或运行记录打开[新建评测](./index.html#runs/new)。桌面左侧配置，右侧预览。窄屏先配置再预览。切换方式保留本页未提交的输入，离开页面后草稿不存储。现有方案固定，展开可查看说明。模拟财报支持收入、支出两题，切换题目时保留输入，方便核对同一回答在不同题目下的结果。

「导入评测记录」支持粘贴单条 JSON，点击「填入示例记录」可试用。仅解析本地示例格式，例如 `{"case_id":"expense","answer":"30 万元","page":3,"excerpt":true}`。题号为 `income` 或 `expense`，页码为 2、3 或 null，`excerpt: false` 表示只采集了页码。与业务 V2 导入和真实执行分开，未连接服务。

## 单题检查的范围

固定材料为模拟财报 sample/first v1。仅比较带单位的非负金额，支持元、万元和 CNY，最多两位小数。输入完整句子时金额留待人工核对。不从自由文本猜测引用。正文支持只覆盖这份样例的结构化收入和支出条目，不代表通用语义评判。修改后生成新记录，旧记录仍使用原输入。刷新后访问旧记录会提示记录不可用。窄屏可使用「查看原文」定位到对照区。

## 模块边界

Portal 是进入项目并开展工作的空间。Dashboard 体现在总览摘要和结果分析，共用项目、版本和运行上下文。页面围绕用户任务拆分，不要求使用者学习 API 名称。

| 入口 | 要回答的问题 | 第一轮覆盖 | 正式接入还需确认 |
|---|---|---|---|
| [项目总览](./index.html#overview) | 我今天先处理什么 | 新建评测、最近运行、趋势、待办与快捷入口 | 项目范围的跨运行汇总和待办来源 |
| [评测集](./index.html#sets) | 测哪些题 | 题目检索、查看标准与证据、空项目草稿 | 发布、候选题入库与来源版本 |
| [场景与标准](./index.html#criteria) | 如何判断答得对 | 场景分类、判定标准、正反例、版本示意、草稿对照 | 真实发布、校准和盲评隔离 |
| [评测运行](./index.html#runs) | 测谁、用了什么条件 | 条件预览、单题试跑和历史运行详情 | 任务、批次、工具权限、预算及重试 |
| [评测报告与版本比较](./index.html#analysis) | 改版是否有效 | 评测报告、逐题分布与列表、版本对照、失败分析、示例用量与费用 | 逐题可比性、计费来源、缺测与不可比标记 |
| [人工复核](./index.html#review)和[问题复测](./index.html#review/issues) | 错在哪、修好了吗 | 对读证据、复核意见、跳过与重开、模拟复测 | 写入对象、权限、问题归属、采用决定 |
| [项目设置](./index.html#settings) | 哪些设置影响运行 | 检查清单、选中项详情、预算预览、模拟编辑与变更记录 | 真实写入、调用、计费与管理员权限 |

[接口归属历史对照](api-map.md)保留原型设计时的分支差异。核对当前接口请读本检出的 [OpenAPI](../../openapi.json) 和 [生成类型](../../src/api/generated.ts)。正式接入另验服务响应、权限和数据来源。

## 组件来源与改动

| 来源 | 实际取用 | 页面与处理 |
|---|---|---|
| [shadcn Pagination](https://ui.shadcn.com/docs/components/radix/pagination) | [官方注册表](https://ui.shadcn.com/r/styles/new-york-v4/pagination.json)，src/pagination.tsx | 本地分页用按钮替代链接，保留页码语义，首尾禁用，窄屏只显示箭头与页码 |
| [HeroUI Tabs](https://heroui.com/en/docs/react/components/tabs) | 填充式选中指示器参考 | 新建评测保留 Radix RadioGroup，用两条不同的 CSS 缓动曲线实现拉伸和收拢，减少动态效果时直接切换 |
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

新横幅使用 ImageGen 参考已确认的暖石白概念图和登录插画生成。字体与首页和登录页共用 [Manrope 与 Noto Sans SC 字体子集](../homepage/assets/typography.css)，按[界面规范](../../../docs/design/README.md)复核。字体许可在 ../homepage/assets/。浅色玻璃用于辅助层，正文和财报证据提高不透明度。

## 修改与重建

可编辑源码位于 src/main.jsx、src/new-evaluation.jsx、src/answer-check.jsx、src/set-library.jsx、src/set-detail.jsx、src/scenarios.jsx、src/pagination.tsx 和 workspace.css。本轮使用前端现有的 React 19、radix-ui、lucide-react、clsx、class-variance-authority 和 Rolldown。位于 workspace 目录时执行 `node src/build.mjs`，或追加已有 frontend/node_modules 的绝对路径。运行已生成的 workspace.js 不需要 Node。后续选型可逐页替换模块内容，复用项目、导航、语言和交互组件。
