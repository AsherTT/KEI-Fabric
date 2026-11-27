# S0 收口独立验收报告（DSH 原生会话 · DeepSeek）

请求号 `560c44c1-7b7b-5d71-8b20-023f289eb3cc`。阶段 S0，候选 `candidate-05`。

## 执行身份与对象

- 实际执行者：DeepSeek，DSH 原生会话 `session-0f697364-9a7c-4d5a-8ef5-bd79d927ae3f`（本会话，`DSH_SESSION_ID` 原生读取）
- 实际模型：`deepseek-v4.1-flash`，推理强度 `max`（`dsh-admitted.json` selection）
- 账本：revision 17，`dev`，HEAD `7508bae79caf0d2aa9365c60c3cc1a52a6889f0c`
- 候选：`docs/development/stages/s0/evidence/candidate-05.json`，SHA-256 `20a766d17f8153a964700aa0b57ff279a6308e8b40b360eed85f67519ec5349e`，74 成员
- 交接：`docs/development/stages/s0/handoff-s0-close-candidate-05.md`
- 状态：`context` revision=17 通过，`check` `passed revision=17`

**候选三方一致（执行前与执行后各核一次）**

| 核对项 | 执行前 | 执行后 |
| --- | --- | --- |
| 清单 SHA-256 | `20a766d1…349e` | `20a766d1…349e` |
| 工作区 74 成员 | 无缺失、无哈希不符 | 同 |
| E 盘冻结副本 manifest | 同哈希 | 同哈希 |
| E 盘冻结副本 source | 74 成员逐文件一致 | 同 |
| 工作区条目 | 22 | 22 |

**审查范围核对**：提供方 `change-scope.json` 声明的 `diff_sha256` `d04fc33f809f33e731174ff3e48702af3d90f278df53ec9254d49cf9942fe11a` 与实际 `baseline-to-candidate.diff` **完全一致**；`baseline_sha256` `832d2bb8…`、`candidate_sha256` `20a766d1…` 均与文件实测哈希一致；`committed_diff_empty: true` 与 `committed_range_empty: true` 已由 `git diff 7508bae7...HEAD`（0 行）确认。变更构成：新增 66 / 修改 2（`README.md`、`AI工程中台-整合实施方案.md`）/ 未变 6 / 删除 0。

---

## Full suite

全部在 DSH 正常入口实跑，日志见 `logs/`。

| 检查 | 命令 | 结果 |
| --- | --- | --- |
| 锁文件安装 | `npm ci`（frontend）+ `uv sync --locked`（backend） | **pass**：159 包 / 27 包，均 exit 0 |
| api | `scripts/backend.ps1 check` | **pass** exit 0：Ruff + pytest 3/3 + 协作 37/37 + 预检 10/10 |
| api（pytest 官方入口） | `backend/` 下 `pytest -q` | **pass**：3 passed（`testpaths=["tests"]` 生效） |
| web | `scripts/frontend.ps1 check` | **pass** exit 0：oxlint 0 警告 0 错误、单测 1/1、OpenAPI 一致、tsc + vite build |
| browser（开发套件） | `frontend.ps1 browser`（Edge/Playwright） | **pass** 3/3 |
| browser（DSH 实测） | `dsh-browser-cdp` 1.9.51 / Chrome 158.0.8127.38，入口 `127.0.0.1:8491` | **pass**（详见下节） |
| collaboration | context / check / skills / 预检 / 交接运行器 / 可移植性 | **pass**：43 技能 719 文件、预检 4/4、运行器 24/24、可移植性 1/1 |
| packaging-config | `docker compose config --quiet`、`kubectl kustomize deploy/k8s` | **pass**：均 exit 0，渲染 Namespace/Service/Deployment/Job |
| packaging（真实运行） | `docker info`、`kubectl config current-context` | Docker Engine 不可达、无 current-context；**按路线属 S5，本轮未执行、未宣告** |

计数：计划 8（full-suite、api、web、browser、collaboration、packaging-config、standards-review、spec-review），其中 6 项实测 pass，2 项双轴见下节。

**关于 pytest 计数**：从项目根运行会连带收集 `scripts/` 下 47 个用例（共 50）。`pyproject.toml` 的 `testpaths=["tests"]` 只在 `backend/` 为工作目录时生效，`scripts/backend.ps1` 正是从 `backend/` 运行。我按官方入口取数（3 项），并把根目录运行的 50 项作为**独立补充证据**记录——两者都通过，但计数口径不同，不应混用。

## DSH 浏览器实测

- 插件 `dsh-browser-cdp` 1.9.51（ego 运行时），Chrome/158.0.8127.38，CDP 1.3
- 入口 `http://127.0.0.1:8491`（真实 FastAPI + `frontend/dist`，独立端口，未占用开发自检 18187）
- 工具：`bcdp_space`、`bcdp_navigate`、`bcdp_script`、`bcdp_cdp`、`bcdp_screenshot`；网络断言用 `cdp('Network.enable')` + `page.drainEvents()`，失败注入用 `cdp('Fetch.enable'/'Fetch.failRequest')`

| 场景 | 预期 | 实际 |
| --- | --- | --- |
| 首页 1440 | 固定示例、3/4 对 3/4、默认展开、零业务 API | 一致；`/api/` 请求 **0**；视口 1440×900、`scrollWidth=1440`；**清空缓冲区后重取 console 错误 0 条** |
| 首页筛选 | 退化 1 / 修复"本期支出" / 全部 4 | 行数 1 / 1 / 4 |
| 首页键盘 | Tab 顺序合理，Enter 可筛选、Space 可展开 | Tab 7 项：品牌 → 回归示例 → 进入工作台×2 → 全部/退化/修复；Enter 后行数 1、`aria-pressed=true`；Space 展开 `aria-expanded=true` |
| Portal 连接 | 真实 health 200 | 仅 1 次 `GET /api/v1/health` → **200**，"已连接 · kei-fabric" |
| Portal 失败恢复 | 失败文案 + 重试 → 恢复 | "连接失败，请检查 API 服务后重试。" / 按钮"重试连接" / 恢复后已连接 |
| 深链接刷新 | reload 后仍已连接 | `/portal/overview` reload 后仍已连接 |
| 键盘焦点 | 首 Tab 命中跳转链接 | 320 / 390 / 1440 三宽度一致：`A.skip`，`outline 3px solid rgb(41,143,133)`，**112×40** |
| 窄屏菜单 | 键盘可开可关 | 320 与 390：`aria-expanded` false→true→false，侧栏 `sidebar opened`；命中区 20×20 |
| 窄屏溢出 | 无横向滚动 | 320：`scrollWidth=320=innerWidth`，H1 两行，页高 1122；390：`scrollWidth=390`，H1 两行，页高 1066 |

**已亲自查看截图（5 张）**：`home-1440`、`portal-1440`、`portal-1440-error`、`home-390`、`portal-320-menu`（另生成 `home-320`、`portal-1440-recovered`、`portal-390-menu` 共 8 张）。

**视觉结论**：桌面首页左右分栏比例、留白与对照表可读性正常，状态色区分清楚；Portal 侧栏与内容区层次清晰，已连接/失败两态文案与按钮标签一一对应；390 与 320 标题两行完整、无横向滚动；菜单展开后覆盖顶部、导航项可读。

**一处需说明的观测过程**：首次采集首页 console 报出 2 条错误，其中一条指向 `127.0.0.1:8481`（上一候选端口）——属缓冲区残留事件。我先 `goto('about:blank')` 并清空事件后重测，console 错误与 4xx 资源均为 **0**。本报告以重测结果为准，并保留该过程说明。

---

## Standards

由独立子代理 `s0-std` 在隔离上下文中完成（持有完整 diff、七份 standards 来源与 smell baseline 全文），本会话核对后原样收录。原始报告：`axis/standards.md`。

**依据**：已逐字读 AGENTS.md、README.md、PRODUCT.md、roles-and-workflow.md、docs/collaboration/README.md、roadmap.md、release.md。复查确认仓库无 CODING_STANDARDS/CONTRIBUTING/CLAUDE.md（唯一命中的 `frontend/node_modules/openapi-typescript/CONTRIBUTING.md` 属第三方依赖）。ruff/pytest 实跑通过，其强制项不重复报。

### 硬性违规（2）

1. **状态机无法表达 `skipped`**。`roles-and-workflow.md` 要求"记录 passed/failed/blocked/skipped/not run"，而 `scripts/collaboration/runtime.py:30` 为 `Result = Literal["not run","blocked","failed","passed"]`；`state.schema.json` 的 `TestRun.status` 枚举同样只有四项。test-report 模板要求填 skipped，状态却无此值。**已独立核实**：`runtime.py` 与 `state.schema.json` 中均无 `skipped` 字样，而 `roles-and-workflow.md:31` 与 `templates/test-report.md:22,29,31` 都要求它。

2. **模板链接悬空（4 处）**。`templates/handoff.md:46` 指向不存在的 `../commit-convention.md`（已 Test-Path 核实为 False）与 `#大阶段与小阶段`（实际标题"大阶段与交付"）；`handoff.md:39`、`templates/test-report.md:14` 指向 `#glm--deepseek-的-dsh-浏览器测试`（实际"原型和指定浏览器"）；`templates/code-review.md:5` 指向 `#未提交代码验收`（无此标题）。且 `reports/deepseek-candidate-04-s0-close-review.md:50-52` 已列同一问题，candidate-05 未修。

### 判断项（possible smell，Fowler 第 3 章）

- **Divergent Change** `runtime.py`（623 行）：模型定义、门禁、Markdown 投影、git 身份、文件锁、CLI/hook 六种无关原因同文件变化。
- **Duplicated Code**：sha256 三份实现（`candidate.py:29`、`skills.py:36`、`package_k8s.py:68`）；越界守卫 `runtime.local/referenced` 与 `candidate.freeze` 同形重述；`collaboration.ps1:7-9` 与 `project-env.ps1:6-16` 重复 TEMP/TMP/UTF8 块。
- **Primitive Obsession / Repeated Switches**：`'退化'/'修复'/'持平'` 在 `cases.ts` 与 `Home.tsx:101,145-151` 各映射一次；阶段用裸字符串，`runtime.py:556` 靠 `removeprefix("S").split(".")` 解析。
- **Message Chains** `package_k8s.py:59`：`resource.get("spec",{}).get("template",{}).get("spec",{})`。
- **Mysterious Name** `cases.ts:33 change()` 实为状态分类；`runtime.py:344 line()` 实为表格转义。

### 四项单答

- **凭据泄漏**：未发现（AKIA/ghp_/sk-/BEGIN 0 命中；`.gitignore` 排除 `.env*`；两处 `automountServiceAccountToken: false`）。
- **绝对路径**：3 处——`project-env.ps1:3` 断言 `E:\` 符合 AGENTS.md 2；`templates/handoff.md:3`、`test-report.md:58` 写死 `E:\Codex存储`，属判断项。
- **调试残留**：无。
- **超 S0 范围**：`package_k8s.py`（93 行）对应 release.md S5 第 4 步，属判断项越界。

**合计 7 项（硬性 2 / 判断 5）**；最严重为 `skipped` 不可表达。

---

## Spec

由独立子代理 `s0-spec` 在隔离上下文中完成。原始报告：`axis/spec.md`。

**结论**：五项检查的代码与测试基本齐备且实跑通过；S0 出口门禁存在 3 处缺口。

**逐项**：api 通过（`app.py:25–41`、`test_api.py:6–25` 覆盖健康 JSON、无/有产物 503/200、深链接、未知 API 与资源 404）；web 通过；packaging-config 通过且未误报真实部署；browser 与 collaboration 部分见下。

**缺口**

1. **大阶段门禁未强制浏览器视觉**（spec.md:9 与 roadmap.md:15）。`runtime.py:287–301` 只强制 `full-suite/standards-review/spec-review`，browser 仅靠 state 手填 `required_checks`——后续大阶段可漏浏览器视觉仍过 check。**已核实**：当前 S0 的 `required_checks` 确实含 browser（8 项），但这是人工登记而非校验器强制。
2. **双轴无独立回执字段**。`runtime.py:272–277` 只校验 `checks` 为整数 0，无法验证两轴是否真正独立执行、执行者是谁。
3. **收口回执项数不匹配**：state 的 S0 有 8 项 `required_checks`，而既有 `candidate-05-acceptance/independent-test.json` 只含 5 项（api/web/browser/collaboration/packaging-config）。**已核实**：该文件确为 5 项。直接复用会触发"必测链路缺失"。

**其他可疑**

4. `package_k8s.py:20–29` 接受全零 digest 且无占位标记。**已实测**：用 `sha256:`+64 个 0 成功产出 989 字节 tgz（SHA-256 `3af27e1d…1faa`），离线包与交付包不可区分。该探针产物已删除，只保留此记录。
5. **技能不在候选清单内**：`.gitignore` 第 1 行排除 `.agents/skills/`，`candidate.py:22` 同样排除，74 项清单中技能文件数为 **0**。因此 spec.md:10 的"43 项技能逐文件核对"只能对活目录执行，冻结清单无法自证同源。**已核实**。
6. `runtime.py:157/174` casefold 用法：**经实测为对称比较**（`seen` 与 `expected` 两侧都 casefold），大小写不同路径会正确判为重复。**此条我判定为子代理误报**，在此更正。

---

## 两轴独立性与限制

- 两轴分别在独立子代理 `s0-std`、`s0-spec` 中运行，各自持有完整 diff、standards 来源与 smell baseline / spec 全文，互不可见对方上下文。**确实独立执行**。
- **限制（如实记录）**：两个子代理与本会话同为 DeepSeek 模型族；按项目规则"同模型子代理不替代跨模型验收"。本轮它们是**证据生产工具**，不构成独立验收者身份。正式验收身份仍为账本登记的 DeepSeek 原生会话，最终交叉核对由 Codex 侧完成。
- 子代理只做静态审查，未跑测试与浏览器；实跑证据由本会话单独执行，两者互不替代。

## 阻塞缺陷

**无。** 两轴共 13 项发现（Standards 7、Spec 6），其中我核实后**保留 12 项、更正 1 项**（casefold 对称性），均为非阻塞性质：2 条硬性违规属**文档/状态机与自身规范不一致**，不影响本轮候选的功能正确性；其余为门禁完备性、证据归属与工程整洁度问题。

## 非阻塞观察汇总

| # | 观察 | 轴 | 严重性 |
| --- | --- | --- | --- |
| 1 | `Result` 枚举缺 `skipped`，与 roles-and-workflow 要求冲突 | Standards | 硬性 |
| 2 | 4 处模板悬空链接（含 `commit-convention.md` 不存在） | Standards | 硬性 |
| 3 | `runtime.py` Divergent Change 等 5 类 smell | Standards | 判断 |
| 4 | 大阶段未强制浏览器视觉门禁 | Spec | 缺口 |
| 5 | 双轴无独立回执字段 | Spec | 缺口 |
| 6 | S0 需 8 项 vs 既有回执 5 项 | Spec | 风险 |
| 7 | 全零 digest 可产出部署包 | Spec | 风险 |
| 8 | 技能不在候选清单，无法自证同源 | Spec | 风险 |
| 9 | `/favicon.ico` 404（历史遗留） | 实跑 | 观察 |
| 10 | 窄屏菜单命中区 20×20px（历史遗留） | 实跑 | 观察 |
| 11 | 从项目根 pytest 会多收 47 个 scripts 用例 | 实跑 | 观察 |
| 12 | 模板写死 `E:\Codex存储` 具体目录 | Standards | 判断 |

## 结论

- S0 full-suite 在 candidate-05 上**全部通过**：锁安装、api、web、browser（DSH 实跑 + Edge 复跑）、collaboration、packaging-config 六项均实测通过；Docker/K8s 真实验证按路线属 S5，本轮未做也未宣告。
- 双轴已按流程**真正并行独立执行**，原始报告分别保存。
- 候选三方一致，执行前后各核一次均无漂移，`check` 恒为 `passed revision=17`。
- 与既往证据的关系：S0.1 的[独立验收](deepseek-candidate-05-check.md)与[技术复核](candidate-05-codex-review.md)提供回归参照；本轮为同一候选的 **S0 整号阶段**全量与双轴，执行轮次与证据独立登记，不重复计入 S0.1。

## 证据

- 归档目录：`E:\Codex存储\KEI-Fabric-audits\s0\review-candidate-05\deepseek\`
  - `logs/`：`lock-install.log`、`api.log`、`pytest-official.log`、`web.log`、`browser.log`、`suite-remainder.log`、`candidate-pre.log`、`candidate-post.log`、`k8s-render.yaml`、`uvicorn-browser.log`
  - `screens/`：8 张 PNG（5 张已亲自查看）
  - `axis/`：`standards.md`、`spec.md`（两轴原始报告）
  - `run-summary.json`（请求号、候选、HEAD、会话、模型、截图哈希）
- 检查点：`.tmp/review-checkpoints/cp-s0-01.md`（经 `agent.mjs checkpoint` 返回 `DSH_CHECKPOINT`）
- 审查输入：`E:\Codex存储\KEI-Fabric-audits\s0\review-candidate-05\change-scope.json`、`baseline-to-candidate.diff`（哈希已核）

## 写入边界

本轮写入仅限本报告与上述 E 盘证据目录。`state.json`、`current-state.md`、候选文件、交接文档均未修改；执行前后 `check` 均为 `passed revision=17`，工作区仍 22 条，S0 任务状态保持 `awaiting_glm`。阶段修订、候选修复与最终技术复核由 Codex 依门禁处理。
