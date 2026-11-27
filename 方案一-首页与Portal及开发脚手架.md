# 方案一的首页、Portal 与开发脚手架

> 本文保留前一轮前端设计与脚手架细节。当前首页与 Portal 的边界、视觉决策和开发排期见 [AI 工程中台整合实施方案](./AI工程中台-整合实施方案.md)。

2026 年 11 月 24 日 · 开发前设计

**已确定的入口。** 首页只展示用途和示例。用户点击“进入工作台”，在 Portal 选择项目和 Agent 版本，再输入任务。首页和 Portal 共用一个前端工程、一个地址；八个业务模块属于 Portal。Portal 总览是导航入口，产品里的评测 Agent 位于第 7 模块。

**调整后的顺序。** 先建工程骨架与两种页面布局，再贯通一次真实业务运行。拿到可靠的输出后，优先交付你最关心的“新版本有没有把原来做对的事改坏”。模型工具管理的完整界面、深入诊断和修复跟踪依次接入。[八个模块的职责和接口](./方案一-已有Agent统一接入与诊断.md)

## 从两个现有项目借什么

| 核对的项目 | 源码里有什么 | 在本项目如何采用 |
|---|---|---|
| KEICurator 前端 | React Router 将 `/` 与 `/portal` 分开并按路由加载。Portal 共用侧栏、页头和内容区，支持窄屏收起导航。Curator 当前在该前端走规划页 | 作为工程母版，借路由、布局、shadcn/ui 控件和真实的页面状态。第 7 模块在接通诊断服务后才开放“开始诊断”。[路由](<E:/Codex存储/KEICurator/frontend/src/App.tsx:45>) · [Portal 布局](<E:/Codex存储/KEICurator/frontend/src/features/portal/PortalLayout.tsx:39>) · [规划页](<E:/Codex存储/KEICurator/frontend/src/features/portal/PlannedModulePage.tsx:20>) |
| TradeAgent 的用户工作区与研究 Agent | 其 Next.js 首页可以保存提问并进入工作区；研究图有条件分支，现有测试覆盖按任务读取模型与工具步骤 | 借“提交任务 → 看到执行进度 → 打开记录和证据”的交互，把整段放在我们的 Portal。用 TradeAgent 作为首个真实接入候选，按该版本实际提供的记录验收。首页依你选的方式做静态展示。[首页提交行为](<E:/Codex存储/TradeAgent/apps/web/components/engine-home/engine-homepage.tsx:171>) · [研究图](<E:/Codex存储/TradeAgent/backend/app/graph/workflow.py:375>) · [运行记录测试](<E:/Codex存储/TradeAgent/backend/tests/test_execution_trace_read.py:50>) |
| KEICurator 的工程协作 | npm 锁文件、OpenAPI 类型生成、PowerShell 检查入口，以及从状态文件生成接手说明的流程 | 在新项目重建这些约定。依赖、数据库、端口、缓存、候选和验收记录均归新项目。开发者和独立验收者登记实际执行身份。[前端依赖与命令](<E:/Codex存储/KEICurator/frontend/package.json:6>) · [协作状态工作流](<E:/Codex存储/KEICurator/docs/collaboration/state-workflow.md:3>) |

数据中台设计里的 Curator 会理解需求、查找已有资料并以来源和版本说明结果。这种“每项判断都能打开依据”的交互可以用于 Verifier。数据服务通过已发布的接口接入，新中台自己的评测 Agent 由 LangGraph 工作进程实现，两个项目的上线进度各自独立。[Curator 设计与当前边界](<E:/Codex存储/KEICurator/docs/architecture/platform-design.md:19>)

## 首页和 Portal 的页面设计

| 页面 | 页面上看见什么 | 从这里能做什么 |
|---|---|---|
| 首页 `/` | 一句用途说明、一组明确标为“演示”的固定案例。主视觉用逐题对照，例如两版都是 3/4，新版却改错了一道关键题 | 展开示例的“错题、证据、复测”，或点击主按钮“进入工作台”。首页仅加载静态资源 |
| 工作台入口 `/portal` | 当前身份可访问的项目列表、最近项目和无项目时的建档入口 | 选项目，进入该项目总览。直接访问深链接时，服务端仍核对项目归属 |
| 项目总览 `/portal/p/:projectId` | 当前项目、环境、任务入口、最近运行。后续阶段陆续出现真实的退化和待复测问题 | 点击“新建任务”选择 Agent 版本并输入任务，或打开历史运行。没有历史数据时显示第一步可以做什么 |
| 运行、实验和诊断详情 | 运行页显示进度与证据。实验页并排对照旧版和新版。诊断页把原因、开发建议与原始证据放在一起 | 从错题打开当次调用，再从建议打开修复版本的复测。窄屏用可返回的详情页或面板保留题目上下文 |

Portal 左侧沿用方案一的三组导航。下列段都在 `/portal/p/:projectId/` 下面，路由、导航标题和可用状态来自同一份定义。

| 导航分组 | 页面与对应业务模块 |
|---|---|
| 接入与配置 | `agents` 项目与 Agent（1）、`models` 模型与提示词（2）、`connections` 工具与数据（3） |
| 执行与观察 | `runs` 任务运行（4）、`observability` 调用记录与费用（5） |
| 质量与改进 | `experiments` 用例与回归（6）、`diagnoses` 评测 Agent（7）、`issues` 问题与复测（8） |

一次实际操作的地址顺序为 `/` → `/portal` → `/portal/p/:projectId/runs/new`。成功提交后跳到 `/portal/p/:projectId/runs/:runId`。对同一条运行发起诊断时带入运行编号，由模块 7 返回报告编号。刷新运行或报告详情会重新查询原记录。项目与原文的访问权限由后端验证；若会话失效，恢复身份后返回获准的原站内地址。

**建议的视觉方向。** 沿用数据中台的银墨灰家族，给本项目自己的“逐题变化和证据”留最大区域。背景雾灰 `#F5F6F7`，面板白 `#FFFFFF`，正文墨色 `#20252C`，主操作蓝灰 `#46566B`，退化红 `#A53342`，修复绿 `#20654B`。状态同时显示文字和图标。正文使用本机中文字体，运行号与数值用等宽字体。首页和工作台的原型分别检验桌面、窄屏、键盘焦点和减少动效。[数据中台已采用的设计方向](<E:/Codex存储/KEICurator/docs/design/direction-approved.md:25>)

```text
首页                               项目 Portal
用途说明         [进入工作台]       项目选择 / 当前环境      [新建任务]
同一任务的旧版和新版                三组导航  │ 最近运行和状态
  发生了什么变化                             │ 新增关键退化（有实测数据后）
  打开这道示例的依据                         │ 待复测问题（有问题记录后）
```

## 前端架构选型

| 层面 | 选定做法 | 解决的问题 |
|---|---|---|
| 应用与路由 | React + TypeScript + Vite，React Router 的 BrowserRouter 与嵌套路由。Home 和 Portal 各自按需加载，八个业务页面按实际开通进度接入 | 单次构建产出静态文件。使用者可以收藏某次运行的地址，首页无需下载跟踪详情和报告组件。[嵌套路由](https://reactrouter.com/start/declarative/routing) |
| 组件和样式 | Tailwind CSS + shadcn/ui（Radix）+ Lucide。组件源码放项目内。首页和 Portal 各自管布局，共享按钮、表格、对话框、侧栏和颜色变量 | 延续已有工作台的操作习惯。报告和证据详情使用适合本业务的组件。[shadcn 的 Vite 接入](https://ui.shadcn.com/docs/installation/vite) |
| 数据与状态 | TanStack Query 管后台记录。当前项目和选中的详情以 URL 为准，输入框和展开状态留在组件。查询键包含身份、项目、环境和筛选条件 | 切项目或切账号时不会展示上一项目的数据。独立查询并行，运行中按任务轮询，终态停止，附件和调用明细按需加载。[查询键](https://tanstack.com/query/latest/docs/framework/react/guides/query-keys) |
| API 契约 | FastAPI/Pydantic 输出 OpenAPI，openapi-typescript 生成 TS 类型，单一 fetch 封装处理会话、错误和取消。任务提交带服务端可核对的幂等键 | 前后端共用数据结构，刷新详情只读原任务。双击或回执丢失可以查回原任务。[类型生成](https://openapi-ts.dev/introduction) |
| 测试和发布 | npm 与 package-lock.json 固定依赖，Oxlint、TypeScript、Node 单元测试和 Playwright。开发用 Vite 代理本项目 API，部署由现有 FastAPI 同源提供页面 | 保留方案一的 API、Worker 两个自研常驻进程。应用路由刷新回到前端；不存在的 API 或静态文件保留各自 404。[Playwright 配置](https://playwright.dev/docs/test-configuration) |

KEICurator 当前清单已采用 React 19、Vite 8、React Router 8、TanStack Query 5 和 Tailwind 4，可以作为初始化的兼容基线。在本项目核对 Node 运行要求、锁定补丁版本并独立验证安装和构建。TradeAgent 的 Next.js 适配其现有产品；我们面向本机或内网的展示首页与项目工作台，一份 Vite 构建物就能满足已确定的需求。[KEICurator 依赖](<E:/Codex存储/KEICurator/frontend/package.json:15>) · [TradeAgent 依赖](<E:/Codex存储/TradeAgent/apps/web/package.json:30>)

GitHub 在 2026 年 11 月 24 日的仓库记录显示，Vite 约 8.4 万星、shadcn/ui 约 12.9 万星、React Router 约 5.7 万星、TanStack Query 约 5.1 万星，均在近两天有推送。选它们的直接原因是与当前两种界面和数据中台的工程做法吻合。[Vite](https://github.com/vitejs/vite) · [shadcn/ui](https://github.com/shadcn-ui/ui) · [React Router](https://github.com/remix-run/react-router) · [TanStack Query](https://github.com/TanStack/query)

## 项目管理与工程脚手架

计划采用单仓库，根目录为 `E:/Codex存储/评测集中台/`。下面是建设时的目标结构，当前交付为设计文档。功能目录随对应阶段建立。

```text
README.md                         启动、检查、设计和当前阶段入口
PRODUCT.md                        八个模块的产品边界与使用者
AGENTS.md                         开发 Agent 的接手顺序、工作范围和 E 盘约定
frontend/
  package.json  package-lock.json  vite.config.ts  components.json
  src/app/                        路由、数据客户端上下文、导航定义
  src/features/home/              首页和固定演示样例
  src/features/portal/            项目选择、侧栏、页头、项目总览
  src/features/                   八个业务模块随开发加入
  src/components/ui/  src/api/    基础组件、请求封装和生成的类型
  tests/unit/  tests/browser/
backend/
  pyproject.toml  uv.lock  alembic/
  src/kei_hub/                    api、worker、业务模块、连接适配、公共能力
  tests/
scripts/
  frontend.ps1  backend.ps1        依赖同步、开发启动、检查和接口类型更新
  collaboration.ps1               接手上下文与状态一致性检查
docs/
  design/                         双入口原型、交互和视觉依据
  development/stages/             每阶段的范围、完成条件、固定候选交接
  collaboration/                  state.json、生成的 current-state.md、交接模板
.tmp/                             本项目测试与浏览器证据，按候选分目录
```

**工程怎么起。** S0 用本项目的前缀、端口和数据库名创建配置样例。前端采用 `npm ci` 复现，后端使用 uv 锁文件和 Alembic 迁移。前端、API 和 Worker 有独立启动命令及可辨认的日志。数据、密钥、虚拟环境、依赖缓存、临时文件、Playwright 产物和容器卷按用途放 E 盘，真实数据和凭据排除在版本库之外。启动时检查端口与目标数据库身份，给本项目单独分配资源。[参考启动脚本](<E:/Codex存储/KEICurator/scripts/frontend.ps1:16>) · [uv 锁定与同步](https://docs.astral.sh/uv/concepts/projects/sync/)

| 搭建步骤 | 开发时的具体操作 | 完成依据 |
|---|---|---|
| 建前端基线 | 采用 Vite 的 React/TypeScript 模板。对照数据中台配置路径别名、开发代理、shadcn 组件选项和设计变量，先取 Button、Sidebar、Dialog、Table 等实际用到的组件 | 本项目生成自己的 lockfile，第二次安装能用 `npm ci` 复现。首页和 Portal 分别生成按需加载的代码块 |
| 建后端和接口契约 | 建立本项目 `kei_hub` 包、开发和测试数据库配置。S0 先导出健康检查契约，S1 加 `GET /api/v1/projects` 和项目内 Agent 登记，S2 接 `POST /api/v1/projects/{project_id}/runs` 和运行详情 | 后端导出 OpenAPI 后，前端可用 `npm run generate:api` 更新类型。类型与已提交契约不一致时，检查命令能指出差异 |
| 封装本机操作 | 计划提供 `frontend.ps1 sync/dev/check/browser`、`backend.ps1 sync/api/worker/check/export-openapi`，以及 `collaboration.ps1 context/check`。斜线列出各脚本可选动作 | 从新工作目录能分别启动和检查本项目；脚本只管理本项目的端口、数据库、进程和 E 盘缓存 |

**每次交给下一个开发 Agent 什么。** 根目录 AGENTS.md 指向项目自己的 `scripts/collaboration.ps1 context`。该入口读 `state.json`，给出当前阶段、实际负责人、候选标识、未通过项、证据和下一步；`current-state.md` 是同一状态生成的阅读版。开发侧自检、独立验收和缺陷修复分开记录。候选要标明提交与工作区差异的摘要，截图、运行日志和检查结果绑定同一候选。协作结构参考数据中台，新项目从空白状态开始，使用实际参与人员与结果登记。[数据中台协作入口](<E:/Codex存储/KEICurator/docs/collaboration/state-workflow.md:10>)

阶段规格列出要交付的页面、接口和可重复检查。开发者自检后冻结候选并交独立验收；出现缺陷，则记录复现步骤，修复后冻结新候选并绑定新证据。这样接手人可以知道“开发已完成”和“独立验收已通过”分别发生在哪个版本。

**最小检查入口。** 计划由 `frontend.ps1 check` 验证 lint、单元测试、OpenAPI 类型是否过期和生产构建，`frontend.ps1 browser` 运行真实浏览器路径。后端检查覆盖迁移、项目隔离、契约和任务去重。独立验收记录要说明哪些过程真实调用过业务系统、哪些使用固定样本。协作工具维护工程进度，产品的评测 Agent 在后端 verifier 模块运行。

## 调整后的开发顺序

| 阶段 | 先交付什么 | 通过的具体标志 |
|---|---|---|
| S0 · 工程底座与页面原型 | 单仓、锁文件、E 盘脚本、OpenAPI 首份契约、状态交接；画出首页、Portal 总览和任务详情的桌面与窄屏原型 | 从干净环境能构建；接手命令能指出本阶段和验收项；已明确首页只读、Portal 才接任务 |
| S1 · 双入口与项目登记 | 实现首页、Portal 外壳和项目选择，接通模块 1 的项目、Agent、版本登记 | 从首页进入 Portal 能登记和重开同一项目；直接刷新详情、前进后退和窄屏导航正常；打开首页发起的业务 API 与模型调用均为零 |
| S2 · 第一条真实运行 | 模块 4 的提交与状态、模块 5 的最低限度记录；模块 2、3 先保存这次运行所需的模型、工具或资料版本引用 | 在 Portal 输入一次任务，交给真实测试 Agent，看到运行号、最终输出和可取得的工具记录；刷新或重复提交可找回原任务。已有 Agent 可沿用其模型和工具入口 |
| S3 · 优先交付版本回归 | 模块 6 固定题目、资料与评分规则，复用 4、5，让基准版和候选版跑同一套题 | 即使两版都是 3/4，也能明确指出新错的关键题和修好的另一题；缺测单列。固定演示与真实实验在页面上可分辨 |
| S4 · 补齐模型、工具与证据 | 完成模块 2、3 的配置试跑、工具试调及 KEICurator 发布引用，补齐模块 5 的调用树、日志、成本和证据完整性；用同题比较第三个候选 | 可由一条错误结果打开相应工具请求与授权证据，能区分实际、估算和未知费用。换项目后看不到上一项目的记录 |
| S5 · 接入评测 Agent | 模块 7 复用模块 6 的分数和模块 5 的证据，在 Portal 提供诊断与开发建议 | 在 LangChain 工具、LangGraph 路由、Deep Agents 委派三种已知错例上验证；拿走关键日志后仍可判结果，原因标记待核实 |
| S6 · 修复复测与发布判断 | 模块 8 将问题、负责人、修复版本、复测与基准版本关联，并完成整条路径的浏览器验收 | 从一条真实退化追到开发修改，再用原题和正常对照题复测；重开链接仍能看到相同的版本、证据及判断 |

这将上一版笼统的“先做 1–5”拆成了可展示、可运行、可判分的独立成果。S2 需要的是足够跑一次的接入和证据；S3 就能交付你最在意的版本退化检查。首个业务建议优先验证 TradeAgent 的测试入口与可授权的工具记录，实际连通性、完整度、机器占用和模型费用在对应阶段实测。
