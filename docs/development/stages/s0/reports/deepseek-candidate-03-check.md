# S0.1 candidate-03 独立实测报告（DeepSeek）

> 依据 [test-report 模板](../../../../collaboration/templates/test-report.md)与[角色与交接](../../../../collaboration/roles-and-workflow.md)。被测对象与开发自检见[candidate-03 自检](candidate-03-tmpdir.md)与[交接](../handoff.md)。只报告本次实际执行的结果。

## 测试对象与计划

- 任务／Spec 与验收条件：[S0.1 Spec](../spec.md)，五项 api / web / browser / collaboration / packaging-config。本候选增量对象是 **DSH 继承 `TMPDIR` 导致的临时文件越界**，交接明确要求"后端检查在 DSH 中按正常入口运行，确认 Python 临时文件写在 E 盘"。
- 测试角色／实际模型：DeepSeek（deepseek-v4.1-flash），本会话 lead。
- 是否参与开发：未参与。这是用户口头指定接手的实测，不改写开发自检与既有报告。
- 分支／base／head：`dev` / `7508bae79caf0d2aa9365c60c3cc1a52a6889f0c` / 同左；dirty 22 条（1 改 + 21 未跟踪）。
- 候选与一致性：`docs/development/stages/s0/evidence/candidate-03.json`，SHA-256 `cc036414f0385af027bd5264307739105f6be40ad69dd75b157ea0dd59662e72`。工作区、E 盘冻结副本 `E:/Codex存储/KEI-Fabric-audits/s0/candidate-03/`、74 个成员三方一致，测试前中后三次 `check` 均 `passed revision=6`，**无漂移**。
- 候选增量：与 candidate-02 比对 **唯一** 变更成员是 `scripts/project-env.ps1`，新增一行 `$env:TMPDIR=$env:TEMP`。已读 diff 确认无夹带。
- 环境：2026-11-26 01:18–01:40（Asia/Shanghai）；Windows 10.0.19045.6456；Python 3.12.10；Node v24.21.0 / npm 11.19.0；Chrome 158.0.8127.38 / dsh-browser-cdp 1.9.51。DSH 真实继承 `TMPDIR=C:\Users\ADMINI~1\AppData\Local\Temp\dsh-win-bash-…`（8.3 短路径，与解析后的长路径不一致）。
- 浏览器验收判定：**必须执行**。

## 执行记录（全部在真实 DSH 环境，未清除继承的 TMPDIR）

| 检查项 | 实际命令 | 结果 | 证据 |
| --- | --- | --- | --- |
| api | `pwsh -File scripts/backend.ps1 check`（DSH 默认入口，含继承 TMPDIR） | pass：Ruff 通过，后端 3/3，协作 34/34，**预检 10/10**，exit 0 | `...\deepseek-check-candidate-03\logs\api-final.log` |
| web | `pwsh -File scripts/frontend.ps1 check` | pass：oxlint 0/0、单测 1/1、OpenAPI 一致、tsc + vite build | `...\logs\web-final.log` |
| web（安装） | `npm ci --no-audit --no-fund`、`uv sync --locked` | pass：159 包 / 27 包 | 会话内 |
| browser | DSH `dsh-browser-cdp` 实测首页、Portal、窄屏、键盘、错误恢复 | pass（12 项断言） | `...\screens\` |
| browser（开发套件复跑） | `frontend.ps1 browser` | 3/3 pass | 会话内 |
| collaboration | context / check / skills（43 技能 719 文件）/ 预检 summary | pass，`definitions_match` 4/4 | `...\logs\collaboration-final.log` |
| packaging-config | `docker compose config`、`kubectl kustomize` | pass；Docker Engine 仍不可达、无 kube context（S5 门禁） | `...\logs\packaging-final.log` |

- 计数：计划 5，pass 5，fail 0，blocked 0，skipped 0，not run 0。

## 本候选核心：TMPDIR 修复的独立验证

| 验证点 | 方法 | 实际结果 |
| --- | --- | --- |
| 修复确实生效 | 在 DSH 中经 `project-env.ps1` 后查 `os.environ['TMPDIR']` 与 `tempfile.gettempdir()` | 两者均为 `E:\Codex存储\评测集中台\.tmp\tmp`；在临时目录内建文件成功且落在 E 盘 |
| 修复前会越界 | 绕过 `project-env` 直接继承 DSH 的 8.3 短路径 | `tempdir` 落到继承的 C 盘路径，确认缺陷真实存在 |
| 故障类可复现 | 用目录联接（junction）模拟"继承路径 ≠ 解析路径"，跑新预检测试 | 未覆盖时 **6 项失败**；经 `project-env` 覆盖后 **10 项全过**，与开发自检描述一致 |
| 前端不再写 C 盘 | 观察 `frontend.ps1` 的 openapi 临时文件路径 | `E:\…\.tmp\tmp\openapi-….ts` |
| 修复不破坏其他入口 | 分别在全新进程测试 `collaboration.ps1` / `hook.ps1` / `backend.ps1` | 前两者仍继承外部 TMPDIR（它们本就不加载 `project-env.ps1`），`backend.ps1` 正确覆盖 |

### 发现：修复覆盖不完整（非阻塞，但交接表述过宽）

交接与报告称"Python 临时文件写在 E 盘"，实测**只在 `backend.ps1` / `frontend.ps1`（加载 `project-env.ps1` 的入口）成立**。`scripts/collaboration.ps1` 与 `scripts/hook.ps1` 手工设置 `TEMP`/`TMP` 但**没有** `TMPDIR`：

- `collaboration.ps1` 调用的 Python 仍看到 DSH 的 8.3 `TMPDIR`。当前不引发失败，因为其临时目录都通过 `dir=` 显式锚定（`scripts/collaboration/test_runtime.py` 用 `REPO/.tmp/collaboration-tests`，`candidate.py` 用输出目录父级）。
- `hook.ps1` 完全不涉及临时目录，现状无影响。
- `scripts/skill-updates/test_handoff_preflight.py` 仍是唯一用裸 `tempfile.TemporaryDirectory()` 的测试；它只经 `backend.ps1` 运行，因此当前安全。**若将来有人直接 `python scripts/skill-updates/test_handoff_preflight.py`，缺陷会复现**——我已实测：继承 DSH TMPDIR 直接运行时 **6 项失败**，经 `project-env` 后 10 项通过。
- 建议（不阻塞本步）：把该测试的夹具改为 `dir=` 锚定，或在 `collaboration.ps1`/`hook.ps1` 也补 `$env:TMPDIR`，使"所有入口临时目录锚定 E 盘"这一表述成立。

## 发现：预检在布尔型 receipt 上抛异常（独立于本候选的缺陷）

用 `--session` 核对真实会话时，历史回执 `01a20e5c-….json` 的 `verify` 字段是**布尔** `true`（早期格式），而 `check_hooks.session_observations()` 假定它是对象：

```
AttributeError: 'bool' object has no attribute 'get'
→ CLI 吞掉异常返回 {"result":"unknown","issues":["AttributeError"]}
```

同一目录下另外两份回执的 `verify` 是对象，能正常返回 `matched_successor_receipt: true`。影响：对早期格式回执，预检无法给出结论（退化为 unknown，尚未误报通过，方向安全）；但用户按文档执行 `--session` 时会看到无法解释的 unknown。**不是本候选引入**（candidate-02 起就有），建议后续把 `verify` 归一化为对象或在读取时兼容布尔。

## DSH 浏览器测试

- 插件 `dsh-browser-cdp` 1.9.51 / Chrome 158.0.8127.38；入口 `http://127.0.0.1:8487`（独立端口，未占用开发自检的 8187）。
- 工具：`bcdp_space`、`bcdp_navigate`、`bcdp_script`、`bcdp_cdp`、`bcdp_screenshot`；失败注入用 `cdp('Fetch.enable'/'Fetch.failRequest')`。

| 场景 | 预期 | 实际 | 证据 |
| --- | --- | --- | --- |
| 首页 1440 | 固定示例、3/4 对 3/4、默认展开、零 API 请求 | 一致；0 条 `/api/` 请求；二次确认无 console 错误与失败请求 | `screens/home-1440.png` |
| 首页筛选 | 退化 1 / 修复 1 / 全部 4 | 一致，`aria-pressed` 正确 | 会话内断言 |
| Portal 连接 | 200 + "已连接 · kei-fabric" | 一致，仅 1 次 health 请求 | `screens/portal-1440-connected.png` |
| Portal 失败恢复 | 失败文案 + "重试连接" → 恢复"已连接" | 一致 | `screens/portal-1440-error.png`、`portal-1440-recovered.png` |
| 深链接刷新 | reload 后仍已连接 | 一致 | 会话内断言 |
| 390 / 320 | 无横向溢出、H1 两行、菜单 aria 翻转 | scrollWidth=innerWidth；H1 2 行；false→true→false | `screens/home-390.png`、`portal-390-open.png`、`portal-320.png` |
| 键盘 | 首个 Tab 命中 skip 链接，焦点环 3px | 一致 | 会话内断言 |

- 已亲自查看：`home-1440`、`portal-1440-connected`、`portal-1440-error`、`portal-390-open`、`home-390`、`portal-320`。视觉与 candidate-02 一致（本候选未改 UI）。
- 沿用非阻塞观察：390px 下"切换导航"命中区仍为 20×20px。

## 宿主自动触发（记录，不构成缺陷）

真实账本中已出现两条 `trigger: context_ratio` 的自动接棒（`01a20e5c`→`01a2118c`→`01a2132a`），`--session` 能读到 launched 与后继回执关联。预检自身仍声明 `automatic_execution: not_established_by_preflight`——预检只证明定义匹配，端到端触发需另行核对宿主事件；本次未见反证。

## 结论与交接

- 五项必测：**全部通过**。本候选目标（DSH 继承 TMPDIR 导致临时文件越界与预检失败）**已修复并独立复现验证**。
- 不阻塞但需登记的两点：① TMPDIR 修复只覆盖加载 `project-env.ps1` 的入口，`collaboration.ps1`/`hook.ps1` 仍继承外部值（当前无实际越界）；② `check_hooks.py` 对布尔型 `verify` 回执抛 `AttributeError`，退化为 `unknown`。
- 候选无漂移，证据目录 `E:\Codex存储\KEI-Fabric-audits\s0\deepseek-check-candidate-03\`（含 `EVIDENCE-SHA256.txt`）。
- 下一角色：GPT 复核后按门禁推进 S0 收口。

## 门禁与记录边界

`state.json` 仍为 `tester_family: glm`、`replacement_authorization: null`，`receipt_check`/`identity_check` 需可引用的替代授权文件与 `human_reviewed` 身份证据。本报告未修改状态文件，`test.status` 仍 `not run`，`check` 仍 `passed revision=6`。S0 大阶段全量矩阵与 Standards/Spec 双轴审查未在本轮执行。
