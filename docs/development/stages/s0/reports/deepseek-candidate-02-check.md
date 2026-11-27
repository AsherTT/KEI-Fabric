# S0.1 candidate-02 独立实测报告（DeepSeek）

> 依据 [test-report 模板](../../../../collaboration/templates/test-report.md)与[角色与交接](../../../../collaboration/roles-and-workflow.md)。被测对象与开发自检见[增量自检](candidate-02-handoff-preflight.md)。只报告本次实际执行的结果。

## 测试对象与计划

- 任务／Spec 与验收条件：[S0.1 Spec](../spec.md)，检查项 api / web / browser / collaboration / packaging-config；本候选新增对象为 context-handoff 宿主钩子审核预检与技能安装还原（见[增件说明](../../../../scripts/skill-updates/context-handoff/preflight.md)）。
- 测试角色（GLM / Deepseek）／实际模型版本：DeepSeek（deepseek-v4.1-flash），本会话 lead。
- 是否参与该阶段开发；接替时原报告／本次实际执行范围：未参与 S0.1 开发（开发者为 codex-dev / GPT）。本报告为**用户口头指定 DeepSeek 接手实测**后的实际执行结果，不改写开发自检与旧报告。
- 分支／baseSHA／headSHA／dirty：`dev` / `7508bae79caf0d2aa9365c60c3cc1a52a6889f0c` / 同左；dirty 22 条（1 改 + 21 未跟踪），与候选清单 74 文件一致。
- 候选快照／清单哈希与测试前后一致性：`docs/development/stages/s0/evidence/candidate-02.json`，SHA-256 `55fb82adcb49cd41dfed21f8be0cce182a22efd14e6bf24ad82acc636825f214`。工作区、E 盘冻结副本 `E:/Codex存储/KEI-Fabric-audits/s0/candidate-02/`（manifest 同哈希）与 74 个成员逐文件一致；测试前/中/后各跑一次 `check` 均 `passed revision=4`，**候选无漂移**。
- 候选增量（相对 candidate-01，71 → 74 文件）：新增 `scripts/skill-updates/context-handoff/check_hooks.py`、`preflight.md`、`scripts/skill-updates/test_handoff_preflight.py`；修改 `AGENTS.md`、`docs/collaboration/skills.md`、`docs/collaboration/skills-lock.json`、`scripts/backend.ps1`、`scripts/collaboration.ps1`、`scripts/skills.py`。已逐文件比对 diff，未见夹带。
- 测试时间与环境：2026-11-25 02:31–02:55（Asia/Shanghai）；Windows 10.0.19045.6456；Python 3.12.10；Node v24.21.0 / npm 11.19.0；Chrome 158.0.8127.38 / dsh-browser-cdp 1.9.51；宿主 Codex config.toml（`C:\\Users\\Administrator\\.codex\\config.toml`，mtime 2026-11-25 02:30:57）。
- 计划范围：api / web / collaboration / packaging-config 全量，外加本候选新增的宿主预检正负路径、技能升级与还原路径，以及 DSH 浏览器端首页与 Portal 复测。
- 按角色规则判断浏览器／视觉验收：**必须执行**（交付物为页面与交互原型）。

## 执行记录

| 检查项 | 实际命令或操作 | 工具及版本 | 结果 | 证据 |
| --- | --- | --- | --- | --- |
| api | `scripts/backend.ps1 check`：ruff + pytest 3/3 + 协作 34/34 + **新增预检 10/10** | Ruff / pytest / Python 3.12.10 | pass | `...\deepseek-check-candidate-02\logs\collaboration-final.log` 与开发证据 `backend-final.log` |
| web | `scripts/frontend.ps1 check`：oxlint 0/0、单测 1/1、OpenAPI 一致、tsc + vite build | oxlint 1.93.0 / vite 8.3.7 | pass | 同上 |
| browser | DSH `dsh-browser-cdp` 实测 7 个场景（下节） | Chrome 158 / CDP 1.3 | pass | `...\screens\` |
| collaboration | context/check/render/schema + 预检 summary + 技能 43/719 + 升级/还原/幂等/本地改动保护 | runtime.py / skills.py / check_hooks.py | pass | `...\logs\skills-preflight-final.log`、`collaboration-final.log` |
| packaging-config | `docker compose config`、`kubectl kustomize`、固定 digest 打包；Docker/K8s 实跑不在本步门禁 | Docker CLI 29.8.0 / kubectl v1.36.1 | pass | `...\logs\packaging-final.log`、`k8s-render-deepseek.yaml` |

- 计数：计划 5，pass 5，fail 0，blocked 0，skipped 0，not run 0。
- 失败／阻塞：无。真实 Docker Engine 仍不可达、kubectl 无 current-context，两者与开发自检一致，属 S5 门禁，不计本步 blocked。

## 新增对象的独立验证（本候选重点）

| 用例 | 操作 | 预期 | 实际 |
| --- | --- | --- | --- |
| 真实项目预检 | `check_hooks.py --project .` | 项目受信 + 4 条处理器的声明哈希匹配 | `definitions_match`，SessionStart 2 条（1 条容量）、PostToolUse、PreCompact 共 4 条全部 `hash_matches`，`issues: []`，exit 0 |
| 预检只读 | 运行前后比对宿主 config.toml 与项目文件 | 不写任何文件 | 未产生写入；未创建 `.tmp` |
| 未受信/未审核项目 | 复制 `.codex/hooks.json` 到临时项目 | attention + exit 1 | `attention`，0/4 匹配，列出三条 `needs_review` |
| 跨项目对照 | 对 `E:/Codex存储/KEICurator` 只读运行 | definitions_match 4/4 | 一致，exit 0 |
| 空宿主配置 | `--host-config` 指向只有 `[features]` 的文件 | attention + exit 1 | 一致 |
| 自定义包装 | `--command "pwsh -NoProfile -File ./scripts/hook.ps1 capacity"` | 仍识别为容量路由 | `definitions_match` 4/4，exit 0 |
| `--session` 账本核对 | 用真实源会话 ID | 读到 launched + 后继回执关联 | `phase=launched`、`matched_successor_receipt=true`、`recorded_trigger=null`；不存在的会话返回 `ledger=absent` |
| context 退出码语义 | 钩子处于 attention 时跑 `collaboration.ps1 context` | 状态自身退出码优先（0），预检结果仅作提示 | exit 0 且末尾打印 attention 提示；状态损坏（HEAD 被改）时 exit 1 |
| 技能一致性 | `scripts/skills.py check` | 43 技能 / 719 文件 | 一致 |
| 幂等安装 | 已安装且与锁一致时 `install` | 直接返回，不改动 | 一致，exit 0 |
| 旧锁原地升级 | 用旧上游快照（7 文件）作为 TARGET | 原地升级到 8 文件 / 62386 字节 | 升级后哈希 `30140df9…a0ad`，与锁一致 |
| 全新恢复 | 从 `KEICurator` 上游快照 + 本地增量重建 | 44 个成员与锁一致 | 一致 |
| 本地改动保护 | 人为改一处 SKILL.md 后 install | 拒绝并保留原件 | 拒绝："Existing skills have local changes; installation left intact"，文件未变 |
| 技能格式 | 删除 SKILL.md / 建符号链接 | 拒绝 | 分别报 `Missing SKILL.md`、`Unexpected link` |
| 增量复制一致性 | 比对 `scripts/skill-updates/.../check_hooks.py` 与已安装副本 | 完全相同 | SHA-256 均为 `e2c4e55e…cfd1` |

## DSH 浏览器测试（复测）

- 插件：`dsh-browser-cdp` 1.9.51，Chrome 158.0.8127.38；入口 `http://127.0.0.1:8287`（真实 FastAPI + dist），独立端口，未占用开发自检的 8187。
- 工具：`bcdp_space`、`bcdp_navigate`、`bcdp_script`、`bcdp_cdp`、`bcdp_screenshot`；失败注入用 `cdp('Fetch.enable'/'Fetch.failRequest')`，网络断言用 `cdp('Network.enable')` + `page.drainEvents()`。

| 页面与场景 | 预期 | 实际 | 证据 |
| --- | --- | --- | --- |
| 首页 1440 | 固定示例、3/4 对 3/4、本期收入默认展开 | 一致；证据文案正确；0 条 `/api/` 请求；0 console 错误 | `screens/home-1440.png`（1440×900） |
| 首页筛选 | 退化 1 行、修复仅本期支出、全部 4 行 | 一致 | 会话内断言 |
| Portal 连接 | GET /api/v1/health 200 | 仅 1 次请求，200，显示"已连接 · kei-fabric" | `screens/portal-1440-connected.png` |
| Portal 失败与恢复 | 注入失败后显示重试，恢复后回到已连接 | 一致，按钮文案在"重新检查/重试连接"间正确切换 | `screens/portal-1440-error.png`、`portal-1440-recovered.png` |
| 深链接刷新 | `/portal/overview` reload 后仍已连接 | 一致 | 会话内断言 |
| 窄屏 390 | 无横向溢出、H1 两行、菜单 aria 翻转 | scrollWidth=390=innerWidth；H1 两行；`aria-expanded` false→true→false | `screens/home-390.png`、`portal-390-open.png` |
| 窄屏 320 | 无横向溢出 | 首页与 Portal 均 320=320 | `screens/portal-320.png` |
| 键盘 | 首个 Tab 到 skip 链接且焦点环可见 | `A.skip`，`outline 3px solid` | 会话内断言 |

- 已亲自查看的截图：`home-1440`、`portal-1440-connected`、`portal-1440-error`、`portal-390-open`、`home-390`、`portal-320`。视觉结论：布局、层级、对比表可读性、错误态与窄屏表现与 candidate-01 一致，本候选未改动 UI 代码。
- 沿用的非阻塞观察：390px 下"切换导航"按钮视觉命中区仍为 20×20px（padding 0），功能正常但低于常见 44×44 触控建议。

## 结论与交接

- 对验收条件的结论：**通过**。五项必测链路全部实测通过；本候选新增的宿主预检、技能升级与还原路径正负用例均符合预期；候选无漂移。
- 必测浏览器交互／视觉项：全部通过（含失败恢复、深链接、390/320、键盘）。
- 仍未证实的部分（开发自检已如实标注，本次复核确认）：**宿主是否真的自动触发了钩子**。两份账本的 `trigger` 均为 `null`，预检自身声明 `automatic_execution: not_established_by_preflight`。这属于"运行副作用"而非候选实现缺陷，不能由本步测试替代。
- 时间线说明：开发自检记录"4 条中 0 条匹配审核"，本次实测为 4/4 匹配——宿主 config.toml 的 mtime（02:30:57）晚于开发证据（01:56），说明审核是开发自检之后在宿主侧完成的。两次记录都可成立，不是矛盾。
- 剩余风险：宿主审核状态会随后续配置变化失效，需在真实接续事件时复查；S5 仍需真实 Docker/K8s 交付矩阵。
- 证据目录：`E:\Codex存储\KEI-Fabric-audits\s0\deepseek-check-candidate-02\`（`screens/`、`logs/`、`EVIDENCE-SHA256.txt`）。
- 下一角色与任务：GPT 复核本报告后按门禁推进。

## 门禁与记录边界

与 [candidate-01 报告](deepseek-check.md)相同的限制仍然成立：`state.json` 的 `tester_family` 为 `glm`、`replacement_authorization` 为 `null`，`receipt_check`/`identity_check` 要求可引用的替代授权文件与 `human_reviewed` 身份证据，会话内口头指定不足以补齐。因此本报告**未**修改 `state.json`，`test.status` 仍为 `not run`，`check` 仍为 `passed revision=4`。S0 大阶段全量矩阵与 Standards/Spec 双轴审查未在本轮执行。
