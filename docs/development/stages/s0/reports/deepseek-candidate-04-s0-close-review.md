# S0.1 candidate-04 S0 收口独立审查（DSH 原生会话 · DeepSeek）

请求号 `63e7fc71-20da-50a7-8bdf-56e02f5477f3`，用途 `s0-close-review`。

## 执行身份与审查对象

- 实际执行者：DeepSeek，DSH 原生会话 `session-0f697364-9a7c-4d5a-8ef5-bd79d927ae3f`（本会话），模型 `deepseek-v4.1-flash`，推理强度 `max`
- 账本：revision 11，`dev`，HEAD `7508bae79caf0d2aa9365c60c3cc1a52a6889f0c`
- 候选：`candidate-04`，清单 SHA-256 `2293d8f047f529331c77f12d1fdce6b1d422401aa371105f9954b83b184145e4`，74 成员
- 冻结副本核对：`E:\Codex存储\KEI-Fabric-audits\s0\candidate-04\` 的 manifest 与 74 个 source 成员逐文件哈希一致（无缺失、无漂移）
- 审查基线：HEAD `7508bae7…`（该提交只含 README 与七份设计文档，`git diff 7508bae7...HEAD` 为空；已提交 diff 为 0 行）。因此审查对象按交接要求取**清单中的完整冻结实现**，以 HEAD 为基线，用 `git diff --no-index` 对基线快照与候选快照生成 68 个文件的真实 diff。
- 双轴独立性：Standards 与 Spec 分别在**两个并行子代理**中独立执行（`std-axis`、`spec-axis`），各自持有完整 diff、standards 来源与 smell baseline / spec 全文，互不可见对方上下文；本会话只做核对与聚合。两轴确实真正独立运行。

## Full suite

既有同候选独立实测证据（引用，不重复计数）：

| 来源 | 执行时间 | 原生轮次 | 结果 |
| --- | --- | --- | --- |
| [deepseek-candidate-04-relay-review.md](deepseek-candidate-04-relay-review.md) | 2026-11-26 19:25–20:33（Asia/Shanghai） | DSH 原生轮次 7（19:25 起，中途上游 502 中断）+ 8（20:26 续跑至 20:33 回传），同会话 `session-0f697364…` | 五项全 pass；候选三方一致；check `passed revision=10` |
| [candidate-04-codex-review.md](candidate-04-codex-review.md) | GPT 侧技术复核 | Codex 会话 | 已采纳前轮发现 |
| [deepseek-candidate-04-check.md](deepseek-candidate-04-check.md) / [-verify.md](deepseek-candidate-04-verify.md) | 2026-11-26 02:43–02:51 / 10:54–11:01 | DSH 轮次 4 / 5 | 三项修复复测通过 |

本轮（revision 11）实跑复核，全部在 DSH 正常入口执行：

| 检查项 | 命令 | 结果 | 证据 |
| --- | --- | --- | --- |
| api | `scripts/backend.ps1 check` | pass：Ruff + pytest 3/3 + 协作 34/34 + 预检 10/10，exit 0 | `logs/api.log` |
| web | `scripts/frontend.ps1 check` | pass：oxlint 0/0、单测 1/1、OpenAPI 一致、tsc + vite build | `logs/web.log` |
| browser（开发套件） | `frontend.ps1 browser` | 3/3 pass | `logs/browser.log` |
| browser（DSH 实测） | `dsh-browser-cdp` 1.9.51 / Chrome 158.0.8127.38，入口 `127.0.0.1:8471` | 首页零 API 请求、筛选 1/1/4、Portal 单次 health 200、320/390/1440 键盘焦点均 `A.skip` 3px solid 112×40、菜单开合、无横向溢出 | `screens/`（已亲看 3 张：home-1440、portal-1440、portal-320-menu） |
| collaboration | context / check / skills / 预检 / 交接运行器 / 可移植性 | 全 pass：43 技能 719 文件、预检 4/4、运行器 24、可移植性 1 | `logs/suite-remainder.log` |
| packaging-config | `docker compose config`、`kubectl kustomize` | 均 exit 0，渲染 Namespace/Service/Deployment/Job | `logs/suite-remainder.log`、`logs/k8s-render.yaml` |
| packaging（真实部署） | `docker info`、`kubectl config current-context` | Docker Engine 不可达、无 current-context；**按路线属 S5，本轮不做也不宣告** | 同上 |

全量结论：**pass**。计数 5 / 5 / 0 / 0 / 0 / 0。本轮补测了前轮未覆盖的两项并留证：首页键盘可达性（Tab 顺序 7 项、Enter 触发筛选、Space 展开证据）与部分构建产物状态。

补测发现（本轮新增，非阻塞）：

1. **部分构建状态行为不一致**（实测）：`frontend/dist` 只有 `index.html`、缺 `assets/` 时，`/portal/overview` 返回 **200** 而 `/assets/index-lcVkECRf.js` 返回 **404**。原因是 `app.py:29-30` 在 `create_app` 时按 `assets.is_dir()` 一次性决定是否挂载，而 `index.html` 检查在每次请求内（`app.py:38-40`）。spec 的 api 项要求覆盖"缺少或存在网页产物"，现有 `test_api.py` 只测了二者齐备与二者皆缺两种极端，未覆盖半构建态。
2. **未知路径服务端行为**（实测）：`/portal/does-not-exist` 与 `/portal/a/b` 均返回 **200**（回退到 index.html，由前端 `*` 路由渲染 404 页），而 `/unknown-page` 返回 **404**。前端路由可到达 404，但服务端对两类未知路径的处理不一致。

## Standards

来源：`AGENTS.md`、`README.md`、`PRODUCT.md`、`docs/collaboration/roles-and-workflow.md`、`docs/collaboration/README.md`。已确认 `CODING_STANDARDS.md`、`CONTRIBUTING.md` 均不存在。

**硬性违规（candidate 引入）**

1. **文档悬空引用**（违反 roles-and-workflow.md「模板见 handoff、test-report、code-review」的可引用要求）：
   - `templates/handoff.md:46` 指向 `../commit-convention.md`（文件不存在，已 Test-Path 核实为 False）与 `#大阶段与小阶段`（roles-and-workflow.md 实际标题是「大阶段与交付」）；
   - `templates/code-review.md:5` 指向 `#未提交代码验收`，该标题不存在；
   - `templates/test-report.md:14` 与 `handoff.md:39` 指向 `#glm--deepseek-的-dsh-浏览器测试`，实际标题是「原型和指定浏览器」。

**判断题（baseline smell，均引用 hunk）**

- Divergent Change：`scripts/collaboration/runtime.py`（+662 行）同时承担 schema 校验、门禁、Markdown 渲染、文件锁、Git 身份与 CLI 六种职责。
- Mysterious Name：`runtime.py` 的 `local()`（实为受控相对路径解析）、`line()`（表格单元格转义）；`candidate.py` 的 `candidate_paths()`（实为候选文件集合）。
- Duplicated Code + Data Clumps：越界路径校验在 `candidate.py:freeze`、`runtime.py:local()`、`referenced()` 三处重复；manifest 成员 `{path,sha256,bytes}` 在 `candidate.py` 与 `manifest_check` 各手写一遍，缺共享类型。
- Primitive Obsession / Repeated Switches：用例状态 `'退化'/'修复'/'持平'` 为裸字符串，`cases.ts:change()` 产出后 `Home.tsx` 过滤器与 className 三元级联再各自硬编码。
- 魔数链：`app.py:21` 的 `parents[4] / "frontend" / "dist"`；`parents[2]` 在 4 个脚本重复。
- `frontend/src/styles.css`（+515 行）：30 处色值仅抽出 5 个 CSS 变量。

**专项核查（本轮亲自执行）**

- 凭据：**无**。扫描命中项经逐条核对均为误报——`deploy/k8s/*.yaml` 的 `automountServiceAccountToken: false`、`test_handoff_preflight.py` 的 `secret_SENTINEL`（用于断言 CLI 不回显凭据，属正确做法）。
- 本机绝对路径：仅 `scripts/project-env.ps1:3` 校验 `E:\` 盘根，符合 AGENTS.md 第 2 条"产物在 E 盘"；其余为 `127.0.0.1` 或相对路径。
- 调试残留：**无** TODO/FIXME/console.log/debugger/pdb。
- 超范围：见下节 Spec (b)，两轴独立得出同一结论。

## Spec

来源：`docs/development/stages/s0/spec.md`（SHA-256 `b2bc233d…2418`）、`docs/development/roadmap.md` 的 S0 出口与 S5 门禁、`handoff.md`。

**结论**：api、web、collaboration、packaging-config 符合；browser 代码支持全部交互，但仓库内测试对首页键盘方向的覆盖不完整。

**(a) 部分实现**

1. **候选漂移覆盖不全**（spec.md:10「候选漂移」）：`candidate.py:19-23` 将整个 `docs/development/stages/` 前缀排除，只附加 `spec.md`；`runtime.py:285` 对 handoff 只校验 `is_file()`，不校验摘要。**本轮已亲自复现**：向 `handoff.md` 追加内容后 `runtime.validate()` 未报错（探针已还原，字节一致）。影响：交接文本被替换不会被判为候选漂移。
2. **首页键盘断言缺失**（spec.md:9「窄屏与键盘」）：`tests/browser/portal.spec.ts` 只覆盖 Portal 菜单开合；首页筛选与证据展开无键盘断言。**本轮已实测可用**（Tab 顺序正确、Enter 触发筛选、Space 展开证据），故为**测试证据缺口而非功能缺陷**。

**(b) 范围蔓延**

1. `scripts/package_k8s.py`（100 行）实现 digest 固定、tar 包封装与 image.json 摘要——这是 `release.md` 第 4 步的 S5 交付物格式；spec.md:11 的 packaging-config 只要求"Compose 配置解析与 Kubernetes 清单渲染"。
2. `runtime.py:261-275` 硬编码 S5 的六项必测（`docker-build-test` 等）；`runtime.py:511-568` 实现跨阶段推进与归档（S1 尚未开始）。二者均未触发实跑，但已超出 S0.1 检查面。

两项两轴独立命中，判为**同一结论**。是否可撤销取决于用户是否已批准预置；本轮**不据此判定失败**，仅登记。

**(c) 疑点**

1. `hooks.json:11` 的 `additionalContextLimit: 2000` 与 `runtime.py:638` 的 `context(state, 4500)` 不一致。实测当前 hook 输出仅 714 字符、context 691 字符，**未触顶**，故为潜在风险而非现存缺陷；状态增长后会静默截断。
2. `collaboration.ps1:9-10` 只设 `TEMP`/`TMP`，未设 `TMPDIR`（`project-env.ps1:8` 有设）。此前候选已论证该入口不产生临时文件，本轮复核 `runtime.py` 确实未调用 `tempfile`，与既有结论一致。
3. `App.tsx:20-28` 的 `*` 路由与服务端回退范围不一致，见 Full suite 补测发现 2。

## 阻塞缺陷

**无。** 两轴均未发现导致 S0.1 验收失败的缺陷；上述发现均为非阻塞。

## 非阻塞观察汇总

| # | 观察 | 来源 | 建议 |
| --- | --- | --- | --- |
| 1 | 三处文档悬空锚点 + `commit-convention.md` 不存在 | Standards | 修模板链接或补文件 |
| 2 | handoff 摘要未被校验，可绕过漂移检测 | Spec（已复现） | 把 `handoff` 改为 `Ref` |
| 3 | 首页键盘测试断言缺失（功能已实测可用） | Spec + Full suite | 补 keyboard 断言 |
| 4 | 半构建态 `/` 200 而 `/assets` 404 | Full suite（实测） | 补该态测试或统一判定 |
| 5 | `/portal/not-exist` 返回 200、`/unknown` 返回 404 | Full suite（实测） | 明确回退策略 |
| 6 | hook 预算 2000 vs context 4500 | Spec | 对齐预算 |
| 7 | `package_k8s.py` 与跨阶段推进属 S5 能力 | 两轴独立 | 用户确认是否保留预置 |
| 8 | `/favicon.ico` 404（前轮已记录） | 前轮 | 补 favicon |
| 9 | 窄屏菜单命中区 20×20（前轮已记录） | 前轮 | 后续放大触控目标 |
| 10 | `runtime.py` Divergent Change 等 smell | Standards | 后续按模块拆分 |

## 执行边界

- 本轮写入范围仅限本报告与 `E:\Codex存储\KEI-Fabric-audits\s0\s0-close-review\` 下的证据；`docs/collaboration/state.json`、`current-state.md`、候选文件均未修改，`check` 复跑仍 `passed revision=11`，工作区仍是 22 条。
- S0.1 机器状态保持 `awaiting_glm`，本报告不推进状态机；提交与开发由 Codex 侧依门禁处理。
- 真实 Docker 与 Kubernetes 部署按 roadmap 属 S5，本轮明确未执行、也未宣告。
- 双轴子代理未运行测试与浏览器，只做静态审查；实跑证据由本会话单独执行，两轴与本轮实跑互不替代。

## 证据

目录 `E:\Codex存储\KEI-Fabric-audits\s0\s0-close-review\`：

- `baseline-to-candidate.diff`（416 KB，68 文件）、`change-scope.txt`（新增 66 / 变更 2 / 与基线相同 6）
- `review-package-full.txt`（74 文件全量内容包，471 KB）
- `logs/standards-axis.md`、`logs/spec-axis.md`（两轴原始输出）
- `logs/api.log`、`logs/web.log`、`logs/browser.log`、`logs/suite-remainder.log`、`logs/k8s-render.yaml`
- `screens/home-1440.png`、`portal-1440.png`、`portal-320-menu.png`（已亲自查看）
