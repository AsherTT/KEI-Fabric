# S0.1 candidate-04 独立实测报告（DeepSeek 接手独立验收）

> 依据 [test-report 模板](../../../../collaboration/templates/test-report.md)与[角色与交接](../../../../collaboration/roles-and-workflow.md)。被测对象与既有复核见[交接](../handoff.md)、[candidate-03 复核](candidate-03-codex-review.md)与[candidate-04 复核](candidate-04-codex-review.md)。只报告本次实际执行结果。

## 测试对象与计划

- 任务／Spec：[S0.1 Spec](../spec.md)，五项 api / web / browser / collaboration / packaging-config。
- 交接指定的重点：核对 context/check/候选 SHA-256/会话身份；确认直接预检的临时文件在 E 盘；验证旧版布尔与新版对象回执及错误请求号；核对技能全新恢复与原地升级；"独立验收时请保留键盘焦点读数及亲自查看截图的记录"。
- 测试角色／实际模型：DeepSeek（deepseek-v4.1-flash）；未参与本阶段开发。
- 分支／base／head：`dev` / `7508bae79caf0d2aa9365c60c3cc1a52a6889f0c` / 同左；dirty 22 条（1 改动 + 21 未跟踪）。
- 候选与一致性：`docs/development/stages/s0/evidence/candidate-04.json`，SHA-256 `2293d8f047f529331c77f12d1fdce6b1d422401aa371105f9954b83b184145e4`；74 成员。工作区、E 盘冻结副本（manifest 同哈希，含 `skill-upstream/`）与清单三方逐文件一致；测试前/中/后三次 `check` 均 `passed revision=8`，**无漂移**。
- 环境：2026-11-26 10:54–11:25（Asia/Shanghai）；Windows 10.0.19045.6456；Git 2.47.1；Python 3.12.10；Node v24.21.0 / npm 11.19.0；Chrome 158.0.8127.38 / dsh-browser-cdp 1.9.51；DSH 继承 `TMPDIR=C:\Users\ADMINI~1\AppData\Local\Temp\dsh-win-bash-…`（8.3 短路径）。
- 浏览器验收判定：**必须执行**（工程底座页面与交互）。

## 执行记录

| 检查项 | 实际命令 | 结果 | 证据 |
| --- | --- | --- | --- |
| api | `pwsh -File scripts/backend.ps1 check`（DSH 正常入口） | pass：Ruff + 后端 3/3 + 协作 34/34 + 预检 10/10，exit 0 | `logs/api-final.log` |
| api（负路径） | 缺构建物 8291 / 有构建物 8292 逐条 curl | 缺构建物：health 200，`/`、`/portal`、`/portal/overview` 均 **503** 且 body `{"detail":"前端尚未构建。"}`；有构建物：三个页面 200，`/api/v1/projects`、`/assets/nope.js`、`/portal/x.js`、`/missing` 全 **404** | `logs/uvicorn-empty.log`、`uvicorn-full.log` |
| web | `pwsh -File scripts/frontend.ps1 check` | pass：oxlint 0 警告 0 错误、单测 1/1、openapi-typescript 产物与 `src/api/generated.ts` 一致、tsc + vite build | `logs/web-final.log` |
| web（安装） | `npm ci`（159 包）、`uv sync --locked`（27 包） | pass | 会话内 |
| browser（开发套件复跑） | `frontend.ps1 browser`（Edge/Playwright） | 3/3 pass | `logs/browser-final.log` |
| browser（DSH 实测） | `dsh-browser-cdp`，见下节 | pass | `screens/` |
| collaboration | context / check / skills 43 技能 719 文件 / 预检 summary / 交接运行器 24 / 跨项目可移植性 1 | 全部 pass | `logs/collaboration-final.log` |
| packaging-config | `docker compose config`、`kubectl kustomize deploy/k8s` | 均 exit 0；渲染出 Namespace/Service/Deployment/Job | `logs/packaging-final.log`、`k8s-render.yaml` |
| packaging（真实运行） | `docker info`、`kubectl config current-context` | Docker Engine 管道不可达（客户端 29.8.0）；无 current-context。**S5 门禁，本步不计 blocked** | 同上 |

- 计数：计划 5，pass 5，fail 0，blocked 0，skipped 0，not run 0。

## 交接指定重点的逐项验证

### 旧版布尔回执 / 新版对象回执 / 错误请求号

| 用例 | 结果 |
| --- | --- |
| 真实历史回执 3 份（1 布尔 + 2 对象） | 全部 `matched_successor_receipt=true`；`recorded_trigger` 分别为 null / context_ratio / context_ratio |
| 独立构造 11 组输入 | **11/11 符合预期**：对象正确 true、布尔 true true；`verify=False`、缺失、`1`、`"true"` 均 false；错误 request_id / sourceThreadId / targetThreadId 均 false；对象 session 不符、`verified=1` 均 false |
| 结论 | 两型均可关联，且未放宽为"有 verify 即通过" |

### 预检临时目录（直接运行，不经项目包装脚本）

| 条件 | 结果 |
| --- | --- |
| DSH 继承 8.3 短路径 TMPDIR，直接 `python scripts/skill-updates/test_handoff_preflight.py` | **10/10 通过**，夹具落在 `E:\…\.tmp\handoff-preflight-tests`；C 盘继承目录无新增 |
| 清理夹具 + 清除 `PYTHONUTF8`/`PYTHONIOENCODING`/`LANG`/`LC_ALL` 后直接运行 | **10/10 通过**（无解码错误） |
| `TMPDIR/TEMP/TMP` 指向目录联接（继承路径 ≠ 解析路径） | **10/10 通过** |

### 技能安装

| 用例 | 结果 |
| --- | --- |
| 固定源可信 | E 盘 `candidate-04/skill-upstream` 44 成员；`context-handoff` 与 `upstream_members`（7 文件/49748 字节）一致 |
| 全新恢复 | 从固定源 + 本地增量 → 719 文件全部等于 `members` |
| 原地升级 | 构造精确 candidate-03 安装态（旧 `check_hooks.py`）→ 哈希等于 `previous_members`（8 文件/62386 字节）→ 传 `pinned_previous` 升级后等于 `members`（8 文件/62562 字节） |
| 缺少 `pinned_previous` | 对同一 candidate-03 现场**正确拒绝并保留原件**，证明不是放宽校验 |
| 本地改动保护 | 手改 SKILL.md 后安装被拒绝，文件未变 |

## DSH 浏览器测试

- 插件 `dsh-browser-cdp` 1.9.51，Chrome 158.0.8127.38；入口 `http://127.0.0.1:8391`（独立端口，未占用开发自检的 18187）。
- 工具：`bcdp_space`、`bcdp_navigate`、`bcdp_script`、`bcdp_cdp`、`bcdp_screenshot`；失败注入 `cdp('Fetch.enable'/'Fetch.failRequest')`；网络断言 `cdp('Network.enable')` + `page.drainEvents()`。

| 场景 | 预期 | 实际 | 证据 |
| --- | --- | --- | --- |
| 首页 1440 | 固定示例、3/4 对 3/4、默认展开、零业务 API 请求 | 全部一致；`/api/` 请求 **0** 条；筛选：退化仅"本期收入"、修复仅"本期支出"、全部 4 行，`aria-pressed` 正确翻转 | `screens/home-1440.png` |
| Portal 连接 | 真实 health 200 | 仅 1 次 `GET /api/v1/health` → 200，显示"已连接 · kei-fabric" | `screens/portal-1440-connected.png` |
| Portal 失败恢复 | 失败文案 + "重试连接" → 恢复 | 一致（文案"连接失败，请检查 API 服务后重试。"，按钮变"重试连接"，恢复后回到"重新检查"） | `screens/portal-1440-error.png`、`portal-1440-recovered.png` |
| 深链接刷新 | reload 后仍已连接 | `/portal/overview` reload 后仍"已连接 · kei-fabric" | 会话内断言 |
| **键盘焦点读数**（交接指定） | 首个 Tab 命中跳转链接，焦点环可见 | 320 / 390 / 1440 三宽度一致：`A.skip`「跳到主要内容」，`outline 3px solid rgb(41,143,133)`，rect 112×40，可见 | 会话内断言 |
| 跳转链接 Enter | 定位到主要内容 | `location.hash=#content`，`#content` 顶部为 0 | 会话内断言 |
| **窄屏菜单开闭**（交接指定） | 键盘可开可关 | 320 与 390：`aria-expanded` false→true→false，侧栏 class `sidebar opened` | `screens/portal-320-menuopen.png`、`portal-390-menuopen.png` |
| 窄屏溢出 | 无横向滚动 | 320 / 390 / 1440 下首页与 Portal 均 `scrollWidth == innerWidth` | `screens/home-320.png`、`home-390.png` |

- **已亲自查看截图**（6 张）：`home-1440`、`portal-1440-connected`、`home-390`、`portal-390-menuopen`、`portal-1440-error`、`portal-1440-recovered`。视觉结论：布局层级、留白、对照表可读性正常；390 窄屏标题两行完整、无横向溢出；Portal 错误态文案与按钮标签正确、恢复后状态一致；菜单展开覆盖顶部，符合原型预期。
- 未测：Safari/Firefox（Spec 未要求）；S1 的 8211 Portal 定稿属下一阶段。

## 观察（非阻塞）

1. **`/favicon.ico` 404**：`index.html` 未声明 icon、也无 `public/` 目录，浏览器自动请求 `/favicon.ico` 得到 404，产生一条 `network` 级别 console 错误。这解释了此前"首次加载 1 条 console 错误、重跑为 0"的现象（缓存后不再请求）。页面资源、交互与脚本执行均正常，不阻塞 S0.1；建议后续补 favicon 或显式声明 `rel="icon"`。
2. **窄屏菜单按钮命中区 20×20px**：三宽度实测一致，键盘可操作、断言通过；仅触控目标偏小，沿用既往观察。

## 结论与交接

- 五项必测：**全部通过**；交接指定的四项重点（回执两型、预检临时目录、技能恢复升级、键盘焦点读数与亲看截图）均已独立复现并留证。
- 候选无漂移；证据目录 `E:\Codex存储\KEI-Fabric-audits\s0\glm-candidate-04\`（16 份产物 + `EVIDENCE-SHA256.txt`）。
- 剩余风险：favicon 404 与菜单命中区尺寸两个非阻塞观察；Docker/K8s 实跑留待 S5；S0 大阶段全量矩阵与 Standards/Spec 双轴审查未在本轮执行。
- 下一角色：GPT 对同一候选做正式最终复核，再进入 S0 收口。

## 门禁与记录边界

`state.json` 的 `tester_family` 仍为 `glm`、`replacement_authorization` 为 `null`。本次为**用户直接指定 DeepSeek 继续测试**后执行，但可引用的替代授权文件与 `human_reviewed` 身份证据仍需用户提供；因此本报告未修改状态文件，`test.status` 仍 `not run`，`check` 仍 `passed revision=8`。
