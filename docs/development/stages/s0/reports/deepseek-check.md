# S0.1 独立实测报告（DeepSeek 接手）

> 依据 [test-report 模板](../../../../collaboration/templates/test-report.md)与[角色与交接](../../../../collaboration/roles-and-workflow.md)。只报告本次实际执行的结果；未执行写 not run，未确认阻塞不写 blocked。

## 测试对象与计划

- 任务／Spec 与验收条件：[S0.1 Spec](../spec.md)，检查项 api / web / browser / collaboration / packaging-config。
- 测试角色（GLM / Deepseek）／实际模型版本：DeepSeek（deepseek-v4.1-flash），会话 0f697364；执行者登记见文末"门禁与记录边界"。
- 是否参与该阶段开发；接替时原报告／本次实际执行范围（保留原署名）：未参与 S0.1 开发（开发者为 codex-dev / GPT）。本报告为**用户口头指定 DeepSeek 接手实测后的实际执行结果**，不覆盖、不改写 [开发自检](developer-check.md)与旧状态。
- 分支／baseSHA／headSHA／dirty 改动清单：`dev` / `7508bae79caf0d2aa9365c60c3cc1a52a6889f0c` / `7508bae79caf0d2aa9365c60c3cc1a52a6889f0c`；dirty：1 项已修改（`README.md`）+ 21 项未跟踪，合计 22 条，与候选清单 71 个文件一致。
- 候选快照／清单哈希与测试前后实现一致性：`docs/development/stages/s0/evidence/candidate-01.json`，SHA-256 `4cab1853cabde7c4304c5e30bb8b41a48f540feb513147de884f11cf2da378b7`。测试前、测试中、测试后各执行一次 `runtime.py check` 与一次独立重冻结，重冻结清单哈希与 E 盘冻结副本 `E:/Codex存储/KEI-Fabric-audits/s0/candidate-01/manifest.json` 完全相同，**候选无漂移**。
- 测试时间与环境（系统、运行时、依赖锁文件、数据库版本）：2026-11-24 17:14–17:25（Asia/Shanghai）；Windows 10.0.19045.6456；Node v24.21.0 / npm 11.19.0；Python 3.12.10（backend/.venv，uv lock 27 包）；Chrome 158.0.8127.38（dsh-browser-cdp 1.9.51 / CDP 1.3）；无数据库。
- 计划范围（现有完整套件、新增场景、回归、浏览器场景）：api / web / collaboration / packaging-config 四条链路全量、独立负路径复核、以及 DSH 浏览器端首页与 Portal 的交互、错误恢复、窄屏与键盘。
- 按角色规则判断浏览器／视觉验收：**必须执行**——本阶段交付物即首页与 Portal 交互原型，属"变更页面、交互、浏览器环境"。
- 覆盖映射（需求 → 用例或套件 → 证据）：见下表"证据"列，全部位于 `E:\Codex存储\KEI-Fabric-audits\s0\deepseek-check\`。
- 不在本轮范围内的能力及理由：真实 Docker 镜像构建、真实 Kubernetes 部署（本机 Engine 离线、无 kube context，属 S5 最终门禁）；真实模型调用（Spec 明确排除）；S0 大阶段全量矩阵与 Standards/Spec 双轴审查（另立报告）。

## 执行记录

计数单位：后端 pytest 为 1 个套件 / 3 个用例；协作行为测试 1 个套件 / 34 个用例；前端单元 1 个；Playwright 3 个；DSH 浏览器 1 组 12 个场景。套件与用例不混加，下表按"检查项"计 5 项。

| 检查项 | 实际命令或操作 | 工具及版本 | 结果 | 证据绝对路径 |
| --- | --- | --- | --- | --- |
| api | `pwsh -File scripts/backend.ps1 check`：ruff、pytest 3/3、协作测试 34/34 | Ruff / pytest / Python 3.12.10 | pass | `...\deepseek-check\logs\api-final.log` |
| api（复核） | 真实 HTTP：`KEI_HUB_WEB_DIR` 指向空目录时 `/ ` `/portal` `/portal/overview` 均 503 且 body 为 `{"detail":"前端尚未构建。"}`；有产物实例下 `/api/v1/projects` `/assets/nope.js` `/portal/x.js` `/missing` 均 404；`/portal/overview` 200 且 `cache-control: no-cache` | curl / uvicorn | pass | `...\logs\uvicorn-empty2.log` |
| web | `pwsh -File scripts/frontend.ps1 check`：oxlint 0/0、单测 1/1、openapi-typescript 与 `src/api/generated.ts` 逐字节一致、tsc + vite build 通过 | oxlint 1.93.0 / Node 24 / vite 8.3.7 | pass | `...\logs\web-final.log` |
| web（复核） | `npm ci --no-audit --no-fund` 锁定安装成功（159 包）；`uv sync --locked` 通过；重装后复跑 check 仍通过 | npm 11.19.0 / uv | pass | 同上 |
| browser | DSH `dsh-browser-cdp` 真实浏览器实测首页与 Portal（12 个场景，见下节） | Chrome 158 / dsh-browser-cdp 1.9.51 | pass（含 2 项观察，见下） | `...\screens\`、本报告下节 |
| collaboration | `collaboration.ps1 context`、`check`、`render`、`schema`、`hook`；候选漂移、投影漂移、无授权提升负用例；43 技能逐文件核对 | runtime.py / skills.py | pass | `...\logs\collaboration-final.log` |
| packaging-config | `docker compose config`（含变量替换与只读/tmpfs 约束）；`kubectl kustomize deploy/k8s` 渲染 Namespace/Service/Deployment/Job；`package_k8s.py` 以固定 digest 打包两次并比对 | Docker CLI 29.8.0 / kubectl v1.36.1 | pass | `...\logs\packaging-final.log`、`...\logs\k8s-render.yaml` |

- 计数单位与去重规则：按 5 个检查项计数；套件内部用例数单列不并入。
- 计划总数：5；pass：5；fail：0；blocked：0；skipped：0；not run：0。
- 核对：5 = 5 + 0 + 0 + 0 + 0。
- 失败／阻塞／跳过详情：无失败。**真实 Docker 与 K8s 实跑不在 S0.1 门禁内**，本机 Docker Engine 管道不可达、kubectl 无 current-context，与开发自检所述一致；S5 必须重做，不构成本步 blocked。
- 重试记录与最终结果：`npm ci` 首次因 dev server 占用 `lightningcss` 原生模块失败（EPERM），停掉 Vite 后重跑成功；失败与成功两次均保留，未计入用例数。

## 独立负路径复核（补充证据）

| 用例 | 操作 | 预期 | 实际 |
| --- | --- | --- | --- |
| 候选漂移 | 在 `frontend/src/` 新建未跟踪 `__drift_probe.ts` 后调用 `manifest_check` | 拒绝 | 拒绝："候选文件集合漂移，核对新增及移除的实现"（已删除探针） |
| 投影漂移 | 修改 `current-state.md` 后 `runtime.py check` | 拒绝 | 拒绝："current-state 投影漂移；执行 render --write 恢复"（已还原，还原后 check 通过） |
| 无授权提升 | 构造 `state` 把 S0.1 直接置 `accepted` 并附伪造 receipt | 拒绝 | 拒绝："缺少执行者或实际执行记录"；工作区 state.json 未被写入 |
| 打包可复现 | 同一固定 digest 打包两次 | 哈希相同 | 均为 `f2c87ff5…0a745` |
| 浮动标签 | `--image kei-fabric:s0` | 拒绝 | 拒绝："请提供 repository@sha256:<64 位小写十六进制摘要>" |
| 覆盖输出 | 对已存在文件再打包 | 拒绝 | 拒绝 |
| 技能安装 | `scripts/skills.py check` | 43 技能 / 718 文件 | 一致 |

## DSH 浏览器测试

- 本轮必测页面／用户流程／视觉状态：首页固定样例筛选与证据展开、首页零业务 API 请求、Portal 真实后端连接、失败与重试、深链接刷新、窄屏（1440 / 900 / 390 / 320）、键盘导航与焦点可见性、未知路由。
- 实际使用的插件：DSH 内置 `dsh-browser-cdp`，版本 1.9.51，后端 Chrome 158.0.8127.38，协议 CDP 1.3。
- 实际调用的插件工具全名：`bcdp_status`、`bcdp_space`、`bcdp_navigate`、`bcdp_script`、`bcdp_page_info`、`bcdp_screenshot`、`bcdp_cdp`、`bcdp_read_image`（截图由本会话直接查看）。网络断言通过 `bcdp_script` 内 `cdp('Network.enable')` + `page.drainEvents()`，失败注入通过 `cdp('Fetch.enable'/'Fetch.failRequest')`。
- 浏览器版本／入口 URL／账号权限：Chrome 158；入口 `http://127.0.0.1:8287`（真实 FastAPI + 构建产物，独立端口，避开开发自检占用的 8187）；无需登录。
- 视口／窄屏范围：1440×900、900×620、390×844、320×700。

| 页面与场景 | 前置条件 | 实际步骤 | 预期 | 实际结果 | 截图／日志证据 |
| --- | --- | --- | --- | --- | --- |
| 首页初始态 | uvicorn 8287 + dist | 打开 `/` | 固定示例、双 3/4、本期收入默认展开 | 一致；证据文案"报告第 2 页「本期收入」为 120 万元。新版返回 210 万元，已偏离原文。" | `screens/home-1440-initial.png` |
| 首页筛选 | 同上 | 点"退化 1" | 只剩本期收入；`aria-pressed` 正确切换 | 行数 1，名称"本期收入"，退化=true / 全部=false | `screens/home-1440-degrade.png` |
| 首页筛选 | 同上 | 点"修复 1" → "全部 4" | 修复仅"本期支出"；全部 4 行 | 一致 | 同上 |
| 首页证据展开 | 同上 | 点击折叠/展开，再以键盘 Enter 展开 | `aria-expanded` 翻转，证据出现/消失 | 折叠 false 且证据节点 0；键盘展开 true 且文案一致 | `screens/home-1440-clean.png` |
| 首页零业务请求 | 同上 | 打开首页并监听 `/api/` | 0 请求 | 0 请求 | 会话内 Network 事件记录 |
| Portal 真实连接 | 同上 | 打开 `/portal/overview` | "已连接 · kei-fabric"，GET /api/v1/health 200 JSON | 一致，仅 1 次 health 请求，200 application/json | `screens/portal-1440-connected.png` |
| Portal 失败与恢复 | 同上 | `Fetch.failRequest` 注入 health 失败 → 点重试 | 显示"连接失败，请检查 API 服务后重试。"且按钮变"重试连接"；恢复后回到"已连接" | 一致，恢复截图已查看 | `screens/portal-1440-error.png`、`screens/portal-1440-recovered.png` |
| 深链接刷新 | 同上 | 直接打开 `/portal/overview` 后 reload | 200 且状态仍为已连接 | 一致（`cache-control: no-cache`） | 会话内断言 |
| 窄屏 390 首页 | 同上 | 视口 390×844 | 无横向溢出，标题两行完整 | scrollWidth=390=innerWidth；H1 2 行、宽 359 | `screens/home-390.png` |
| 窄屏 390 Portal | 同上 | 视口 390×844，键盘 Enter 打开导航 | 无横向溢出；`aria-expanded` 翻转；侧栏展开 | 一致（closed 0×0 → opened 390×195，workspace 下移到 y=195） | `screens/portal-390-closed.png`、`screens/portal-390-open.png` |
| 窄屏 320 | 同上 | 视口 320×700 | 无横向溢出 | 首页/Portal scrollWidth 均 320 | `screens/portal-320.png` |
| 键盘 | 同上 | Tab 依次前进 | 焦点环可见、顺序合理 | 6 次 Tab：品牌 → 回归示例 → 进入工作台×2 → 筛选按钮，焦点环 3px solid rgb(41,143,133) | 会话内断言 |

- 未测页面／路径／浏览器与理由：仅 Chromium 内核（DSH 自带 Chrome 158）；未测 Safari/Firefox，Spec 未要求。
- 已实际查看的截图／页面状态、视觉检查结论及缺陷：已查看 `home-1440-initial`、`home-1440-degrade`、`home-1440-clean`、`portal-1440-connected`、`portal-1440-error`、`portal-1440-recovered`、`home-390`、`portal-390-closed`、`portal-390-open`、`portal-320`、`menu-button`。层次、留白、对照表可读性正常；390/320 无横向滚动、标题不裂行；Portal 错误态与恢复态文案、按钮标签正确。**两项观察（非阻塞，建议列入 S1 前的小修）**：① 390px 下 Portal 顶栏的"切换导航"按钮视觉命中区仅 20×20px（padding 0），低于常见的 44×44 触控建议；功能可用（键盘与点击均可切换），但触控目标偏小。② 首页在 1440 宽屏下无问题，但 900×620 需滚动才能看到 #comparison，属预期，不算缺陷。
- Console／Network、响应内容、数据落地：首页 0 条 `/api/` 请求、0 console 错误；Portal 仅 1 条 `GET /api/v1/health` 200；三页均 0 个未处理异常、0 个 `Network.loadingFailed`。
- 插件不可用时：不适用，插件可用。

## 结论与交接

- 对验收条件的结论：**通过**。api / web / browser / collaboration / packaging-config 五项全部实测通过，负路径均按预期拒绝，候选无漂移。
- 必测浏览器交互／视觉项是否全部通过：是（含窄屏、键盘、错误恢复）；仅记录 1 项触控目标尺寸建议，不构成失败。
- "全量"对应的套件清单：后端 pytest 3、协作行为 34、前端单测 1、Playwright 3（开发方套件复跑通过）、DSH 浏览器 12 场景；无遗漏。
- 剩余风险／修复后需重测范围：触控按钮尺寸若修改需复测 390/320；S5 需在真实 Docker 与隔离 K8s 重做交付矩阵。
- 报告、日志和截图位置：`E:\Codex存储\KEI-Fabric-audits\s0\deepseek-check\`（`screens/`、`logs/`、`packaging/`、`refreeze/`、`EVIDENCE-SHA256.txt`）。
- 下一角色与任务：GPT 复核本报告后决定是否推进 S1。

## 门禁与记录边界（必须阅读）

本次是**用户口头指定** DeepSeek 接手实测并执行的结果，但项目门禁不接受这种口头指定作为"替代 GLM"的凭据：

1. `state.json` 的 `tester_family` 仍为 `glm`，`replacement_authorization` 为 `null`；`receipt_check` 要求 `decision=replace_glm`、`stage`、`model_family` 三项匹配的**可引用证据文件**，并由 `identity_check` 要求 `identity=human_reviewed` + 宿主或用户确认记录。这两项都不能由会话内声明补齐。
2. 因此本报告**不能**把状态推进到 `awaiting_review`/`accepted`：把 `test.status` 置 `passed` 会被 `validate` 直接拒绝（"缺少 GPT 最终技术复核通过记录"及替代授权校验）。
3. 本次未做 S0 大阶段全量矩阵与 Standards/Spec 双轴审查，即使 S0.1 通过也不构成 S0 大阶段通过。
4. 结论性事实：`awaiting_glm` 未被机器状态改变，`check` 仍为 `passed revision=2`；如需正式改状态，请由用户提供可引用的替代授权记录并完成人工身份核实，或按原流程交 GLM。
