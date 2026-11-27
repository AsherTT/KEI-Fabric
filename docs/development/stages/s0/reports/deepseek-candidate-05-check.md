# S0.1 candidate-05 独立验收报告（DSH 原会话 · DeepSeek）

请求号 `bace7723-d1ca-5077-8c05-1a39e3166edd`。

## 测试对象与执行身份

- 阶段／Spec：S0.1，[spec.md](../spec.md)（SHA-256 `b2bc233dd813391250311c05996b9a9e3216f6bb32699b27a7d00f2184152418`）
- 候选：`candidate-05`，清单 `docs/development/stages/s0/evidence/candidate-05.json`，SHA-256 `20a766d17f8153a964700aa0b57ff279a6308e8b40b360eed85f67519ec5349e`
- 角色／测试族：`deepseek`（`state.json` revision 14 的 `tester_family`，`replacement_authorization` 指向 `evidence/test-assignment-revision-14.json`）
- 实际 DSH 会话：`session-0f697364-9a7c-4d5a-8ef5-bd79d927ae3f`（本会话，从 `DSH_SESSION_ID` 原生环境变量读取）
- 实际模型：`deepseek-v4.1-flash`；推理强度 `max`（`request.json` 的 testerFamily 分派与 `dsh-admitted.json` 记录一致）
- 分支／HEAD：`dev` / `7508bae79caf0d2aa9365c60c3cc1a52a6889f0c`
- 工作区：22 条未提交条目，与候选清单 74 成员一致

## 候选一致性

| 核对项 | 结果 |
| --- | --- |
| 清单文件 SHA-256 | `20a766d1…349e`，与请求、状态、交接一致 |
| 成员数 | 74 |
| 工作区逐文件 | 无缺失、无哈希不符 |
| E 盘冻结副本 manifest | 同哈希 `20a766d1…349e` |
| E 盘冻结副本 source/ | 74 成员逐文件一致 |
| 候选集合 | 工作区候选集合 == 清单集合（无多无少） |
| 测试前中后 `check` | 均 `passed revision=14` |

**相对 candidate-04 的增量**：74 成员中 **5 个变更、0 新增、0 删除**——`scripts/collaboration/runtime.py`、`scripts/collaboration/test_runtime.py`、`docs/collaboration/state.schema.json`、`docs/collaboration/roles-and-workflow.md`、`docs/collaboration/README.md`。已逐行读 diff：新增 `NativeIdentity` 模型与 `host_verified` 身份类型，`identity_check` 返回 turn_id 并与回执绑定。未见夹带。

## 五项检查结果

| 检查项 | 实际执行 | 结果 |
| --- | --- | --- |
| api | `scripts/backend.ps1 check` | **pass**，exit 0：Ruff + pytest 3/3（`backend/` 目录内）+ 协作 37/37 + 预检 10/10 |
| web | `scripts/frontend.ps1 check` | **pass**，exit 0：oxlint 0 警告 0 错误、单测 1/1、OpenAPI 一致、tsc + vite build |
| browser（DSH 实测） | `dsh-browser-cdp` 1.9.51 / Chrome 158.0.8127.38，入口 `127.0.0.1:8481` | **pass**（见下） |
| browser（开发套件复跑） | `frontend.ps1 browser` | **pass** 3/3 |
| collaboration | context / check / skills / 预检 / 交接运行器 / 可移植性 | **pass**：43 技能 719 文件、预检 `definitions_match` 4/4、运行器 24、可移植性 1 |
| packaging-config | `docker compose config`、`kubectl kustomize` | **pass**，均 exit 0 |
| packaging（真实运行） | `docker info`、`kubectl config current-context` | Docker Engine 不可达、无 current-context；按路线属 S5，未执行未宣告 |

计数：计划 5，pass 5，fail 0，blocked 0，skipped 0，not run 0。

**关于 pytest 计数**：从项目根运行 `pytest` 会连带收集 `scripts/skill-updates/test_handoff_preflight.py` 等 47 个额外用例（共 50）。项目 pyproject 的 `testpaths = ["tests"]` 只在 `backend/` 为工作目录时生效，`scripts/backend.ps1` 正是从 `backend/` 运行，因此官方入口的标准结果仍是 **3 项**。我按官方入口取数，未把 50 计入。这是既有行为，非本候选引入。

## 本候选重点：原生身份登记与错误轮次拒绝

按交接要求"协作重点验证原生证据与回执的宿主、实际模型、会话、轮次校验及旧状态兼容"，我用独立构造的最小状态做了 7 组验证（非直接跑仓库测试）：

| 用例 | 预期 | 实际 |
| --- | --- | --- |
| 正确 dsh 记录（host=dsh、model=deepseek-v4.1-flash、session 匹配、turn=8） | 接受并返回 turn_id | **接受**，`turn_id=8` |
| 错误 host（codex） | 拒绝 | 拒绝："原生身份记录与执行者不符" |
| 错误 model（gpt-6.2-sol） | 拒绝 | 拒绝："原生身份记录与执行者不符" |
| 错误 native session | 拒绝 | 拒绝："原生身份记录与执行者不符" |
| 错误的原生轮次（native turn=99） | 拒绝 | 拒绝："执行记录与原生轮次不符" |
| 错误的回执轮次（receipt turn=99） | 拒绝 | 拒绝："执行记录与原生轮次不符" |
| 仅 `user_confirmation`（非 host_record） | 拒绝 | 拒绝："执行者须提供原生宿主身份记录" |

**7/7 符合预期**。宿主、模型族、会话、轮次四项校验相互独立，且 `host_verified` 路径不能退回纯人工确认。

**旧状态兼容性**（`state.schema.json`）：`identity` 枚举由 `["unverified","human_reviewed"]` 扩为三项，新增 `host_verified` 为可选值，`unverified` 与 `human_reviewed` 语义未变。candidate-04 的历史记录可继续使用；实测 `human_reviewed` 路径仍按原逻辑返回（不要求 turn 绑定）。

**一处观察（非阻塞）**：仓库内 3 项原生身份测试（`test_native_host_identity_*`）只覆盖了 tester 与 reviewer 的双角色登记，以及 host/model/session/turn 四类错误；**未覆盖**"回执 turn 与原生 turn 不一致"这一分支——该分支在源码中确实存在（`runtime.py` 的 `receipt.get("turn_id") != native_turn`），我用独立构造验证其生效（见上表最后两行）。建议后续把该分支补进仓库测试。

## DSH 浏览器实测

- 插件：`dsh-browser-cdp` 1.9.51（`ego-browser` 运行时），Chrome/158.0.8127.38，CDP 协议 1.3
- 入口：`http://127.0.0.1:8481`（真实 FastAPI + `frontend/dist`，独立端口，未占用开发自检的 18187）
- 工具：`bcdp_space`、`bcdp_navigate`、`bcdp_script`、`bcdp_cdp`、`bcdp_screenshot`；网络断言用 `cdp('Network.enable')` + `page.drainEvents()`，失败注入用 `cdp('Fetch.enable'/'Fetch.failRequest')`

| 场景 | 预期 | 实际 | 截图 |
| --- | --- | --- | --- |
| 首页 1440 | 固定示例、3/4 对 3/4、默认展开、零业务 API | 一致；`/api/` 请求 **0** 条；证据文案"报告第 2 页「本期收入」为 120 万元。新版返回 210 万元，已偏离原文。" | `screens/home-1440.png` |
| 首页筛选 | 退化 1 / 修复"本期支出" / 全部 4 | 行数 1 / 1 / 4，`aria-pressed` 正确翻转 | 同上 |
| Portal 连接 | 真实 health 200 | 仅 1 次 `GET /api/v1/health` → **200**，显示"已连接 · kei-fabric" | `screens/portal-1440.png` |
| Portal 失败恢复 | 失败文案 + 重试 → 恢复 | "连接失败，请检查 API 服务后重试。" / 按钮变"重试连接" / 恢复后回到已连接 | `screens/portal-1440-error.png`、`portal-1440-recovered.png` |
| 深链接刷新 | reload 后仍已连接 | 一致 | 会话内断言 |
| 键盘焦点 | 首个 Tab 命中跳转链接 | 320 / 390 / 1440 三宽度一致：`A.skip`「跳到主要内容」，`outline: 3px solid rgb(41, 143, 133)`，**112×40** | 会话内断言 |
| 窄屏菜单 | 键盘可开可关 | 320 与 390：`aria-expanded` false→true→false；命中区 20×20 | `screens/portal-320-menu.png`、`portal-390-menu.png` |
| 窄屏溢出 | 无横向滚动 | 320 / 390 / 1440 下首页与 Portal 均 `scrollWidth <= innerWidth` | `screens/home-320.png`、`home-390.png` |

**已亲自查看的截图（6 张）**：`home-1440`、`portal-1440`、`portal-1440-error`、`portal-1440-recovered`、`home-390`、`portal-320-menu`（另查 `home-320`）。

**视觉结论**：桌面首页左右分栏比例合理、对照表与状态色可读；Portal 侧栏层次清晰，已连接/失败两态的文案与按钮标签一一对应；390 与 320 标题两行完整、无横向滚动，菜单展开后导航项可读。

## 观察（非阻塞）

1. 仓库测试未覆盖"回执 turn 与原生 turn 不一致"分支（源码已实现，我用独立构造验证生效）。
2. `/favicon.ico` 仍为 404（前轮已记录），`index.html` 未声明 icon、无 `public` 目录。
3. 窄屏"切换导航"命中区 20×20px（前轮已记录）。
4. 从项目根运行 pytest 会多收集 47 个 scripts 下用例；官方入口不受影响，但直接 `pytest` 会得到 50 而非 3。

## 结论

- S0.1 五项必测在 candidate-05 上 **全部通过**。
- 本候选目标（原生身份登记、宿主/模型/会话/轮次校验、旧状态兼容）**已独立复验通过**：7/7 构造用例符合预期，宿主不符、模型族不符、会话不符、轮次不符均被正确拒绝，纯 `user_confirmation` 不能替代原生记录。
- 候选三方一致，测试前后无漂移，`check` 恒为 `passed revision=14`。
- 未覆盖：S0 大阶段全量矩阵与双轴审查（另立报告）；真实 Docker/Kubernetes 实跑（S5 门禁）。

## 证据

- 目录：`E:\Codex存储\KEI-Fabric-audits\s0\dsh-review-candidate-05\`
- 原始日志：`logs/api.log`、`logs/web.log`、`logs/browser.log`、`logs/suite-remainder.log`、`logs/k8s-render.yaml`、`logs/uvicorn-browser.log`
- 截图：`screens/*.png`（7 张，其中 6 张已亲自查看）
- 检查点：`checkpoints/cp-c05-01.md`、`cp-c05-02.md`（均经 `agent.mjs checkpoint` 登记，返回 `DSH_CHECKPOINT`）
- 哈希清单：`EVIDENCE-SHA256.txt`

## 写入边界

本轮只写本报告与上述证据目录；`state.json`、候选文件、交接文档均未修改，`check` 复跑仍 `passed revision=14`，工作区仍 22 条，任务状态保持 `awaiting_glm`。提交与开发由 Codex 侧依门禁处理。
