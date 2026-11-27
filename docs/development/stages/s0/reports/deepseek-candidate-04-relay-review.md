# S0.1 candidate-04 独立验收报告（DSH 原会话 · DeepSeek）

请求号 `7c4cb5db-87d6-5fb8-8690-3ae33337b4ca`。第 7 轮因上游 HTTP 502 中断，本报告由同一 DSH 原生会话继续完成。

## 测试对象与执行身份

- 阶段／Spec：S0.1，[spec.md](../spec.md)（SHA-256 `b2bc233dd813391250311c05996b9a9e3216f6bb32699b27a7d00f2184152418`）
- 候选：`candidate-04`，清单 `docs/development/stages/s0/evidence/candidate-04.json`，SHA-256 `2293d8f047f529331c77f12d1fdce6b1d422401aa371105f9954b83b184145e4`
- 角色／测试族：`deepseek`（`state.json` revision 10 的 `tester_family`，`replacement_authorization` 指向 [协作决议](../coordination-decision-20261126.md)）
- 实际 DSH 会话：`session-0f697364-9a7c-4d5a-8ef5-bd79d927ae3f`（本会话，`DSH_SESSION_ID` 原生环境变量读取）
- 实际模型：`deepseek-v4.1-flash`，推理强度 `max`（`dsh-admitted.json` 记录的 selection）
- 分支／HEAD：`dev` / `7508bae79caf0d2aa9365c60c3cc1a52a6889f0c`
- 工作区：22 条未提交条目（1 改动 + 21 未跟踪），与候选清单 74 成员一致

## 候选一致性

| 核对项 | 结果 |
| --- | --- |
| 清单文件 SHA-256 | `2293d8f0…45e4`，与请求、状态、交接一致 |
| 成员数 | 74 |
| 工作区逐文件 | 无缺失、无哈希不符 |
| E 盘冻结副本 manifest | 同哈希 `2293d8f0…45e4` |
| E 盘冻结副本 source/ | 74 成员逐文件一致，无缺失无漂移 |
| 测试前中后 `check` | 均 `passed revision=10`，候选及投影一致 |

## 五项检查结果

| 检查 ID | 实际执行 | 结果 |
| --- | --- | --- |
| api | `scripts/backend.ps1 check`（DSH 正常入口）：Ruff + pytest 3/3 + 协作 34/34 + 预检 10/10 | **pass**，exit 0 |
| api（负路径） | 真实 HTTP 双实例：缺构建物 → `/`、`/portal`、`/portal/overview` 均 **503** 且 body `{"detail":"前端尚未构建。"}`，`/api/v1/health` 200；有构建物 → 三页面 **200**，`/api/v1/projects`、`/assets/nope.js`、`/portal/x.js`、`/missing` 全 **404** | **pass** |
| web | `scripts/frontend.ps1 check`：oxlint 0 警告 0 错误、单测 1/1、openapi-typescript 产物与 `src/api/generated.ts` 一致、tsc + vite build 通过 | **pass**，exit 0 |
| browser | DSH `dsh-browser-cdp` 实测（见下节） | **pass** |
| browser（开发者套件复跑） | `frontend.ps1 browser`（Edge/Playwright）3/3 | **pass** |
| collaboration | context revision=10、check passed、skills 43 技能 719 文件、预检 `definitions_match` 4/4、交接运行器 24/24、跨项目可移植性 1/1 | **pass** |
| packaging-config | `docker compose config` exit 0；`kubectl kustomize deploy/k8s` exit 0，渲染 Namespace / Service / Deployment / Job | **pass** |
| packaging（真实运行） | Docker Engine 管道不可达（客户端 29.8.0）；kubectl 无 current-context | 不在 S0.1 门禁，S5 重做，**不计 blocked** |

计数：计划 5，pass 5，fail 0，blocked 0，skipped 0，not run 0。

## 交接指定重点的复测

| 用例 | 方法 | 结果 |
| --- | --- | --- |
| 旧版布尔回执 | 对真实历史回执逐条查询 | `01a20e5c` 的 `verify` 为布尔 `true`，正确关联 `matched=True`；两份对象型回执同样 `True` |
| 构造回执 11 组 | 临时工程注入：对象正确 / 布尔 true / false / 缺字段 / int 1 / 字符串 `"true"` / 错 request_id / 错 source / 错 target / 对象 session 不符 / `verified=1` | **11/11 符合预期**，非布尔与非对象的"真值"均拒绝，未放宽 |
| 直接运行预检夹具 | `python scripts/skill-updates/test_handoff_preflight.py`（不经 project-env，DSH 原生环境） | **10/10 通过**，exit 0；夹具目录 `E:\…\.tmp\handoff-preflight-tests` |
| 技能全新恢复 | 从 `candidate-04/skill-upstream`（44 成员，`context-handoff` 与 `upstream_members` 一致）+ 本地增量 | 719 文件全部等于 `members` |
| 技能原地升级 | 精确构造 candidate-03 安装态（8 文件 / 62386 字节 == `previous_members`），传 `pinned_previous` 升级 | 升级后 == `members`（8 文件 / 62562 字节） |
| 缺 `pinned_previous` | 同一 candidate-03 现场不传该参数 | 正确拒绝并保留原件，证明不是放宽校验 |
| 本地改动保护 | 手改 SKILL.md 后安装 | 拒绝，文件未变 |

## DSH 浏览器实测

- 插件：`dsh-browser-cdp` 1.9.51（`ego-browser` 运行时），浏览器 Chrome/158.0.8127.38，CDP 协议 1.3
- 入口：`http://127.0.0.1:8463`（真实 FastAPI + `frontend/dist`，独立端口，未占用开发自检的 18187）
- 工具：`bcdp_space`、`bcdp_navigate`、`bcdp_script`、`bcdp_cdp`、`bcdp_screenshot`；网络断言用 `cdp('Network.enable')` + `page.drainEvents()`，失败注入用 `cdp('Fetch.enable'/'Fetch.failRequest')`

| 场景 | 预期 | 实际 | 截图 |
| --- | --- | --- | --- |
| 首页 1440 | 固定示例、3/4 对 3/4、默认展开、零业务 API | 一致；`/api/` 请求 **0** 条；证据文案"报告第 2 页「本期收入」为 120 万元。新版返回 210 万元，已偏离原文。" | `screens/home-1440.png` |
| 首页筛选 | 退化 1 / 修复"本期支出" / 全部 4 | 行数 1 / 1 / 4；`aria-pressed` 正确翻转 | 同上 |
| Portal 连接 | 真实 health 200 | 仅 1 次 `GET /api/v1/health` → **200**，显示"已连接 · kei-fabric" | `screens/portal-1440-connected.png` |
| Portal 失败恢复 | 失败文案 + 重试按钮 → 恢复 | "连接失败，请检查 API 服务后重试。" / 按钮变"重试连接" / 恢复后回到"已连接 · kei-fabric" | `screens/portal-1440-error.png`、`portal-1440-recovered.png` |
| 深链接刷新 | reload 后仍已连接 | 一致 | 会话内断言 |
| **键盘焦点**（交接要求） | 首个 Tab 命中跳转链接 | **320 / 390 / 1440 三宽度一致**：`A.skip`「跳到主要内容」，`outline: 3px solid rgb(41, 143, 133)`，尺寸 **112×40**，可见 | 会话内断言 |
| **窄屏菜单**（交接要求） | 键盘可开可关 | 320 与 390：`aria-expanded` false→true→false，侧栏 `sidebar opened` | `screens/portal-320-menuopen.png`、`portal-390-menuopen.png` |
| 窄屏溢出 | 无横向滚动 | 320 / 390 下首页与 Portal 均 `scrollWidth == innerWidth`；H1 两行 | `screens/home-390.png`、`home-320.png` |

**已亲自查看截图（6 张）**：`home-1440`、`portal-1440-connected`、`portal-1440-error`、`home-390`、`portal-390-menuopen`、`portal-320-menuopen`。

**视觉结论**：桌面首页左右分栏比例合理、对照表可读、状态色区分清楚；Portal 侧栏与内容区层次清晰，连接状态卡片在已连接/失败两态下文案与按钮标签正确对应；390 窄屏标题两行完整、无横向滚动，菜单展开后覆盖顶部且导航项可读；320 极窄下内容仍单列排布、`查看固定示例` 与 API 状态卡片未溢出。

## 观察（非阻塞）

1. `/favicon.ico` 返回 **404**：`index.html` 未声明 `rel="icon"`，也无 `frontend/public` 目录，浏览器自动请求该路径产生一条 `network` 级 console 记录。逐事件重取明细为空（命中缓存后不再请求），页面资源、交互与脚本执行均正常。建议后续补 favicon 或显式声明 icon。
2. 窄屏"切换导航"按钮命中区实测 **20×20px**（三宽度一致），键盘与点击均可操作，仅触控目标偏小，沿用既往观察。

## 结论

- S0.1 五项必测链路在 candidate-04 上 **全部通过**；交接指定重点（旧布尔/新对象回执、直接运行预检夹具、技能全新恢复与原地升级、键盘焦点与亲看截图）均已独立复测并留证。
- 候选三方一致，测试前后无漂移，`check` 恒为 `passed revision=10`。
- 未覆盖：S0 大阶段全量矩阵与 Standards/Spec 双轴审查（另立报告）；真实 Docker/Kubernetes 实跑（S5 门禁）。

## 证据

- 目录：`E:\Codex存储\KEI-Fabric-audits\s0\dsh-review-candidate-04\`（21 份产物 + `EVIDENCE-SHA256.txt`）
- 原始日志：`logs/api.log`、`logs/web.log`、`logs/api-paths.log`、`logs/collaboration.log`、`logs/packaging.log`、`logs/browser-and-integrity.log`、`logs/uvicorn-*.log`
- 截图：`screens/*.png`（6 张已亲自查看）
- 检查点：`checkpoints/cp-01.md`、`cp-02.md`（均经 `agent.mjs checkpoint` 登记）

## 本轮执行说明

第 7 轮在完成候选核对、api/web/collaboration/packaging 与回执、预检夹具、技能安装复测后，因上游 HTTP 502 中断；本轮在同一 DSH 原生会话继续，补齐 API 负路径 HTTP 实测与 DSH 浏览器全流程，并重新确认候选完整性与各项结论，未重复已完成的检查项。
