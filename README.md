# KEI Fabric

**用业务题评测 AI 智能体，沿着证据找出错误，再用同一套题验证改版。**

[快速体验](#快速体验) · [读报告](#读懂评测结果) · [改版验证](#验证一次改版) · [开发指南](#开发者指南) · [文档](#项目文档)

一个财报助手答对了收入金额，却引用了支出所在的页面。另一个版本修好了两道错题，却把集团收入说成了母公司收入。只看总分，很容易漏掉这两类问题。

KEI Fabric 把题目、判定标准、实际回答、原文和执行记录放在一起。业务人员可以核对事实，开发者可以检查检索增强生成（RAG）流程中的检索、重排和回答，评测负责人可以据此决定是否采用新版本。

![财报问答评测报告。左侧显示各类题目的通过率，右侧列出两道退步题及人工复核、问题复测入口。](docs/images/readme/report.jpg)

*示例报告 FIN-024 共 120 题，104 题通过、10 题未通过、6 题待复核。运行结束后即可查看报告。*

> **当前状态**　图中是仓库自带的交互原型。单题的金额、引用位置和正文支持由浏览器实际检查。批量运行、调用助手、执行轨迹、费用、复测与校准使用示例数据。开发版 Portal 和后端 API 有独立的启动方式，页面接入进度见[开发路线](docs/development/roadmap.md#当前开发顺序)。

## 快速体验

下载或克隆仓库后，用浏览器打开本地文件 [frontend/prototypes/workspace/index.html](frontend/prototypes/workspace/index.html)。保留整个 `frontend/prototypes` 目录，页面需要相邻目录里的字体和样式。体验样例无需登录、数据库或模型密钥。

也可以在仓库根目录启动静态服务器，然后打开[本机工作区](http://127.0.0.1:8000/workspace/)。

```sh
python -B -m http.server 8000 --bind 127.0.0.1 --directory frontend/prototypes
```

### 第一题，金额正确就够了吗？

1. 在「项目总览」点「新建评测」，保持「检查已有回答」。
2. 题目问的是本期收入。保留默认回答 **120 万元** 和引用位置 **第 3 页**，点「检查这一题」。
3. 对照右侧原文。收入在第 2 页，第 3 页写的是支出，所以金额通过，引用位置和正文支持均未通过。
4. 点「修改后重查」，把引用位置改成 **第 2 页** 再检查。也可以试试「未采集引用」，观察系统如何区分答错和缺少依据。

![单题检查结果。左侧逐项判断金额、位置及正文支持，右侧并排给出第 2 页收入与第 3 页支出的原文。](docs/images/readme/citation.jpg)

<details>
<summary>查看新建评测界面和可粘贴的 JSON 样例</summary>

![新建评测界面。左侧填写已有回答和引用位置，右侧预览检查项与模型调用次数。](docs/images/readme/new-evaluation.jpg)

选择「导入评测记录」，粘贴下面这条记录，点「导入并检查」。预期结果为「金额和出处均正确」。

```json
{"case_id":"income","answer":"120 万元","page":2}
```

这个练习只接受内置的 `income`（收入）或 `expense`（支出）。`answer` 填金额和单位，`page` 填 2、3 或 `null`。增加 `"excerpt": false` 可以模拟只有页码、没有正文。详见[导入格式](frontend/prototypes/workspace/src/new-evaluation.jsx)与[检查规则](frontend/prototypes/workspace/src/answer-check.jsx)。

</details>

单题练习与项目报告分开计数。原型中的输入、草稿和决定只保留在当前页面会话，刷新后重置。

## 读懂评测结果

**常用路径是新建评测 → 评测运行 → 评测报告。** 人工复核和问题复测按需使用，查看报告无需等待它们完成。

要看一批已经跑完的示例，在「评测运行」搜索 `FIN-024`，展开任务并点「查看报告」。也可以直接打开左侧的「评测报告」。

| 你想回答的问题 | 在哪里操作 | 该看什么 |
| --- | --- | --- |
| 这次表现如何？ | 评测工作 → 评测报告 | 看通过、未通过和待复核的题数，点分类或题目回到证据 |
| 哪些题变好了，哪些变差了？ | 评测工作 → 版本比较 | 核对比较条件和有效题数，优先看旧版通过、新版失败的题 |
| 回答为什么错了？ | 从报告或版本比较进入问题诊断 | 对照输入、检索、重排、生成、工具回执与最终回答，查看耗时和用量 |
| 机器判得对吗？ | 质量改进 → 人工复核 | 对照原文和规则，记录裁定与归因。缺少关键证据时先补证 |
| 助手改好了吗？ | 质量改进 → 问题复测 | 用修复版重跑原错题和正常对照题，再看整批回归 |
| 评分规则可靠吗？ | 评测资源 → 评分器校准 | 对照专家结论和两版判定，检查误报、漏判及独立样本的验证结果 |

准备自己的评测时，从「评测资源」里的**助手管理**确认被测版本和可采集的证据，在**评测集**维护题目与参考资料，在**场景与标准**定义哪些条件必须满足。复用同一题本、资料和判据，才能解释改版带来的变化。

### 沿着证据排查一道错题

在报告的「优先核对」中打开 `FIN-08`。原文要求按签收日确认收入，助手却回答发货日。点「生成回答」查看输入节选，可以确认第 53 页已传给模型，排查范围就缩小到了生成环节。至于是否受其他材料干扰，还需要更多证据。

![FIN-08 执行路径。两路检索经重排后进入生成环节，节点详情展示签收日和发货日的差异。](docs/images/readme/diagnosis.jpg)

切换到 `FIN-32`，重排和生成回执缺失。此时可以确认回答与原文矛盾，但无法据此认定某一步没有执行。如果只导入了最终回答，系统只能核对回答和随附的依据。

## 验证一次改版

开发者在自己的 Agent 项目里完成修改后，回到「问题复测」选择修复构建。先看旧错误是否消失，再看原本正确的题有没有退步，最后决定是否采用。**记录采用决定不会部署或修改线上助手。**

![问题复测。版本 C 修复两题，但营业收入口径出现关键退步，页面建议暂缓采用。](docs/images/readme/retest.jpg)

示例中，版本 C 修复了两题，又引入一道关键退步 `FIN-01`。通过数从 104 增至 105，耗时和估算费用也下降了，但集团收入口径已经答错。点击「逐题对照」可查看两版原话。再点「重新复测」，选择 D 模拟另一种修复结果。

这里的整批通过率以 120 题为分母。两版相同的 6 道待复核题不参与变化统计，所以可比较的只有 114 对。复测使用固定历史样例，当前页面新增的人工裁定不会自动生成复测任务。

<details>
<summary>如果错的是评分器，如何验证规则修改？</summary>

在「评测资源 → 评分器校准」中打开「判定对照」，用同一批已保存的回答比较 v2 和 v3。以 K-02 为例，2.4 亿元和 24,000 万元表示同一金额。更正规则可以减少误报，助手本身的回答没有改变。

![评分器校准。左侧对比校准集表现，右侧显示独立留出样本的专家评审进度。](docs/images/readme/calibration.jpg)

**什么时候用？** 当合格回答频繁被判错、错误回答被放过，或者准备更换判据时，先检查评分器。人工复核处理某次回答的争议，校准检查同一套规则能否可靠地用于一批回答。

1. **看校准集。** 柱状图对比 v2 与 v3 的专家一致率。12 份中有 2 份待判，分母为双方都能判定的 10 份。一致数从 6 增至 9，一致率从 60% 提升至 90%。
2. **查误判。** 切换到饼图查看所选版本的分布。误报指专家判通过、评分器判错，漏判则相反。点「判定对照」查看具体分歧。
3. **验证新规则。** 候选标准冻结后，用没有参与调规则的独立样本验证。进入「专家盲评」，根据证据独立投票，有分歧先仲裁。右侧的 18/20 表示已有 18 份专家结论，不能据此判断评分器是否合格。

示例门槛为至少 18 份有效样本、一致率不低于 90%、高风险漏判为 0。实际门槛由团队按用途预先确定。校准集表现再好，也不能替代独立验证。

</details>

## 开发者指南

### 选择运行方式

| 目的 | 入口 | 依赖 |
| --- | --- | --- |
| 体验上面的完整界面 | [静态工作区](frontend/prototypes/workspace/) | 浏览器，或使用前面的 Python 静态服务 |
| 开发应用与 API | [React 应用](frontend/src/) · [FastAPI 服务](backend/src/kei_hub/api/app.py) | Windows、PowerShell 7、Node.js 24、Python 3.12、uv |
| 开发持久化的账号、项目和运行记录 | [数据库迁移](backend/migrations/) · [业务模块](backend/src/kei_hub/modules/) | 独立的 PostgreSQL 开发库及相应项目权限 |

### 本机启动

仓库的 PowerShell 脚本会检查项目所在盘符。请将开发副本放在 **E 盘**，在项目根目录执行。静态样例可以单独打开。

```powershell
./scripts/backend.ps1 sync
./scripts/frontend.ps1 sync
./scripts/frontend.ps1 build
./scripts/backend.ps1 api
```

打开[首页](http://127.0.0.1:8187/)或[开发版 Portal](http://127.0.0.1:8187/portal)。若要修改 React 页面，保持 API 运行，在另一终端执行 `./scripts/frontend.ps1 dev`。打开 [Vite 开发页](http://127.0.0.1:5187/portal)，本地 `/api` 默认代理到 8187。

```powershell
Invoke-RestMethod http://127.0.0.1:8187/api/v1/health
```

健康检查应返回 `service = kei-fabric` 和 `status = ok`。这只表示 API 进程可访问。未配置数据库时，账号和项目服务不可用。接口定义见运行中的 [OpenAPI JSON](http://127.0.0.1:8187/openapi.json) 和[仓库契约](frontend/openapi.json)。

<details>
<summary>配置本地开发数据库</summary>

先创建独立的空开发库，在启动 API 的终端中设置环境变量 `KEI_HUB_DATABASE_URL`。连接串使用 `postgresql+psycopg://用户:密码@主机:端口/数据库名` 格式。确认指向开发库后，从仓库根目录执行迁移，再启动或重启 API。

```powershell
./backend/.venv/Scripts/python.exe -m alembic -c backend/alembic.ini upgrade head
./scripts/backend.ps1 api
```

迁移只建立数据结构。访问项目还需要对应的账号和项目成员权限。已有数据库的升级与恢复请先阅读[迁移回退核对表](docs/development/migration-rollback.md)。

</details>

### 自检与交接

```powershell
./scripts/backend.ps1 check
./scripts/frontend.ps1 check
./scripts/frontend.ps1 browser
```

浏览器检查使用已安装的 Edge，默认启动独立的测试 API，在 `.tmp/browser-results/` 保存结果。修改交互原型时另见[工作区重建说明](frontend/prototypes/workspace/README.md#修改与重建)。

<details>
<summary>协作检查与部署配置核对</summary>

```powershell
python -B scripts/skills.py check
./scripts/collaboration.ps1 context
./scripts/collaboration.ps1 check
docker compose config -q
kubectl kustomize deploy/k8s
```

`dev-new` 是当前开发工作区，`main` 用于发布。部署配置检查不代表 Docker 和 Kubernetes 已实际运行通过。发布证据与回退流程见[发布手册](docs/development/release.md)。

</details>

## 项目文档

- **产品**　[首次使用与产品边界](PRODUCT.md) · [总体设计](AI工程中台总体设计与选型.md) · [整合实施方案](AI工程中台-整合实施方案.md)
- **开发**　[文档总览](docs/README.md) · [开发路线](docs/development/roadmap.md) · [界面规范与页面决策](docs/design/README.md#页面决策)
- **协作**　[接手入口](AGENTS.md) · [实际阶段与候选](docs/collaboration/current-state.md) · [角色与门禁](docs/collaboration/roles-and-workflow.md) · [本地技能](docs/collaboration/skills.md)
