# S3 候选 05 独立测试报告（DeepSeek）

## 1. 执行身份与环境

| 项 | 值 |
| --- | --- |
| 实际模型 | deepseek-v4.1-flash |
| DSH `session_id` | `b74a5867-14b4-48d2-bf6a-0c20712221d7` |
| DSH 原生会话日志 | `E:\deepseek-Harness\dsh-home\storages\session_projcache\sessions\b74a5867-14b4-48d2-bf6a-0c20712221d7.json` |
| Orca 终端号 | `term_2257043a-6ed8-45a3-a18c-77c7cbb201da` |
| Orca 派发号 | `ctx_c8ab0f1cca3e`（task `task_fba2e071c4ac`） |
| 角色 | DeepSeek 独立测试工程师（Mode A 只读：未修改产品代码/测试/脚本/spec/state.json，未做任何 Git 写操作） |
| 工作区 | `E:\通用Agent工作区\projects\评测集中台`（分支 `dev`，HEAD `e9f9336e28f48e7485baeb99d826cffd80f83c3f`） |
| 候选 | `s3-close-candidate-05`，140 项冻结文件 |
| 工具 | pwsh、read/write/grep/glob、bcdp_* 原生浏览器（dsh-browser-cdp 1.9.51 / ego-linux，Chrome 158.0.8127.89 CDP）、`verify-portal-s3-candidate-04.py` 隔离入口 |
| 证据根 | `E:\Codex存储\KEI-Fabric-audits\s2-b\s3-portal-api\s3-close\readability-layout\candidate-05\independent-deepseek-c05\` |
| 双轴审查 | 按派单要求**不在本任务执行**（由后续干净上下文任务承担） |

### 前后一致性核对（revision / SHA-256）

| 时机 | `collaboration.ps1 check` | 清单 SHA-256 |
| --- | --- | --- |
| 前 | `passed revision=97` | `2876d5a4de5a36b882446f73787b6806e7a613846b7d0402ac7d57d32288f34a` |
| 后 | `passed revision=97` | `2876d5a4de5a36b882446f73787b6806e7a613846b7d0402ac7d57d32288f34a`（一致） |

`context` 与 `check` 前后均为 `dev`、HEAD `e9f9336e`、`passed revision=97; 候选及投影一致；不授予 Git 权限`。本轮只读，工作树中原有的未提交变更未被触碰。

## 2. 四项基础检查（全部退出码 0）

| # | 检查 | 命令 | 退出码 | 关键输出 |
| --- | --- | --- | --- | --- |
| 1 | 后端 | `./scripts/backend.ps1 check` | 0 | `All checks passed!`；pytest `5 passed, 3 skipped`；协作行为测试 `Ran 37 tests ... OK`；钩子复核 `Ran 10 tests ... OK` |
| 2 | 前端 | `./scripts/frontend.ps1 check` | 0 | oxlint `Found 1 warning and 0 errors`（1 条既有 warning，非 error）；单测 `tests 2 / pass 2 / fail 0`；`tsc --noEmit && vite build` → `2227 modules transformed`、`built in 186ms` |
| 3 | 技能 | `python -X utf8 -B scripts/skills.py check` | 0 | `45 skills, 735 files verified` |
| 4 | 派单回传 | `node --test .agents/skills/codex-dsh-report-relay/scripts/test_return.mjs` | 0 | `tests 5 / pass 5 / fail 0`（3452ms） |

原始日志：`independent-deepseek-c05/checks/{backend,frontend,skills,relay}.log` 与 `summary.json`。

## 3. 隔离全量实测（full-suite）

入口：`E:\Codex存储\KEI-Fabric-audits\s2-b\s3-portal-api\verify-portal-s3-candidate-04.py`，由 `E:\通用Agent工作区\projects\评测集中台` 运行，`PYTHONPATH=<root>\backend\src;<root>\backend\.venv\Lib\site-packages`，系统 `python -X utf8 -B`。PostgreSQL 18.6 + Playwright Edge。

| 项 | 实测值 |
| --- | --- |
| 真实退出码 | **0** |
| `backend-postgresql.log` | `8 passed in 17.39s`（PostgreSQL 18.6） |
| `browser.log` | `15 passed (1.3m)`（Playwright / Edge） |
| `result.json` | `backend_postgresql: "passed"`、`browser: "passed"`，SHA-256 `0a2729c476cf9f2aa31b7e41b52659231000b7023675f64bd05d09e492561fdf` |
| `postflight.json` | `postgres_stopped: true`、`web_stopped: true`、`isolated_data_removed: true`，SHA-256 `9e8408ec433303be8a4cc0b69bbf2c1a4228e0ff65d752ee61945fba00b686af` |
| `paper-turn-frames.json` | SHA-256 `34d4e5d8c629d6a6bb1e00efa27ba50309ca7400182f9debf457e248431a3b65` |

### 3.1 三次推页帧数据（D-01 复验）

| # | 触发选择器 | 方向 | `total` | `mid` | `first_mid_p` | `max_gap` | `travel_px` |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 1 | `.tabbar a[href$="/schema"]`（首个冷推页） | forward | 66 | **28** | **0.1115** | **0.00000** | 986.13 |
| 2 | `.segment button:nth-child(2)` | forward | 87 | 44 | 0.0808 | 0.00005 | 1053.19 |
| 3 | `.tabbar a[href$="/quality"]` | back | 85 | 42 | 0.0808 | 0.00005 | 168.71 |
| 4 | 390px 视口 `.tabbar a[href$="/runs"]` | forward | 88 | — | — | 0.00010 | 302 |

`paper-turn-result.json` 的 `measurements` 与上表一致（frames 66/87/85/88，maxMaskGapPercent 0 / 0.00005 / 0.00005 / 0.0001），`errors: []`（零 `pageerror`）。

**D-01 判定：已根治。** 首个冷推页中段帧由候选 04 的 2 帧（`p≈0`–0.74）提升到 28 帧，首帧中段进度 0.1115，`max_gap` 为 0，说明全部动效轨道在首帧合成提交后统一对齐 `document.timeline.currentTime`，不再出现起始跳帧或遮罩缝隙。

## 4. 原生 `dsh-browser-cdp` 1440×900 与 390px 核验

### 4.1 视口方法说明（如实记录）

- **未使用** `Emulation.setDeviceMetricsOverride`。
- 桌面：`Browser.setWindowBounds` 设真实窗口 `1456×995`，实测 `window.innerWidth === 1440`、`innerHeight === 900`、`outerWidth === 1456`、`outerHeight === 995`、`devicePixelRatio === 1`；每张桌面截图 PNG 像素宽度实测 `=== 1440`。
- 窄屏：Windows/Chromium 把真实窗口最小宽度钳制在 516（请求 390 后 `getWindowBounds` 返回 `width: 516`），因此**无法用真实窗口取得 390px**。改为在同一真实浏览器会话内，用 390×844 的 `<iframe>` 承载同源页面实测：`iframe.contentWindow.innerWidth === 390`、`innerHeight === 844`、`documentElement.scrollWidth === 375`（`375 <= 390`，无横向溢出），截图为该 iframe 的 390×844 实际渲染。这一降级路径如实披露，未用设备模拟伪装。

### 4.2 逐张截图与亲眼核对结论

| 文件 | PNG 像素 | `innerWidth`×`innerHeight` | 亲眼核对结论 |
| --- | --- | --- | --- |
| `c05-turn-quality-1440.png` | 1440×900 | 1440×900 | `/portal/finance/quality` 答题结果页完整：顶栏 KEI Fabric、左侧导航、封面卡组（Index 03/04）、四格指标（03/04、03/04、由对变错 1/由错变对 1）、逐题对比表 4 行与右侧「单题详情 FIN-01」双栏并存，无错位、无重叠、无截断。 |
| `c05-turn-schema-1440.png` | 1440×900 | 1440×900 | 点击「题目与字段」后正文整体切换为 `/portal/finance/schema`：tab 高亮移到「题目与字段」，封面卡翻到橙色 Schema 05，表格（case_id/input/expected/source_ref/rule）完整，页脚「API 连接 已连接 · kei-fabric」正常；无残影、无错位。 |
| `c05-a5-decision-1440.png` | 1440×900 | 1440×900 | 「判断已记录 / 可采纳」；左栏问题单 `19cc30ff-f15d-583c-8976-9c59f8d36531`、负责人 repair-owner、「作出判断时的两题结果」双表（income 未通过→通过、expense 通过→通过）、判断依据与操作者 `s2-comparison-operator`、时间 `2026/12/2 01:54:52`；右栏「原始证据」含预期 120 万元、改动前 1,200,000 元、查找原因时 210 万元、摘录与运行过程。双栏不塌陷。 |
| `c05-a6-append-1440.png` | 1440×900 | 1440×900 | 追加第 2 次尝试后，左栏同时存在「作出判断时的两题结果」与「最新尝试」两张表：income 修复后为「120 万元 / 通过 / **尝试 2**」，对照题 expense 仍「尝试 1」；右栏「原始证据」完整保留。快照表未被最新尝试覆盖。 |
| `c05-a7-reload-1440.png` | 1440×900 | 1440×900 | F5 刷新后快照表、判断依据、操作者、记录时间 `2026/12/2 01:54:52`、最新尝试（income 尝试 2）全部保留；布局仍为双栏（实测 `grid-template-columns: 578.781px 445.219px`），未塌陷为单栏。 |
| `c05-b-still-failing-1440.png` | 1440×900 | 1440×900 | `profit` 行两版均为「错误金额」，答题变化显示「仍未通过」红褐色徽标（圆形感叹号 + 浅红底）；实测 `className="status fail"`、`color: rgb(142, 61, 40)`、`background: rgb(248, 229, 220)`、`border-color: rgb(142, 61, 40)`、图标 `lucide-circle-alert`。同表其余徽标为「由对变错」（fail）、「已修复」（repaired）、「仍然通过」（stable）。 |
| `c05-c-cross-project-404-1440.png` | 1440×900 | 1440×900 | 同一已认证会话访问 `/portal/projects/trade-agent/experiments/00000000-0000-4000-8000-000000000004/quality/income`，页面显示「这条对比记录不存在或你没有访问权限。」与「重试读取」；同源 API `GET .../trade-agent/.../comparison` 实测返回 **404**（`{"detail":"题本、实验或登记版本不存在或无权访问"}`）。无数据泄漏、无 500。 |
| `c05-d-narrow-390.png` | 390×844 | 390×844（iframe 内） | 390px 宽下工作流页单栏堆叠：顶部导航收为图标，面包屑「资产目录 › 改动对比」换行，「找原因并复测」标题、步骤页签、判断卡片、两题结果表全部在 390 内，无横向滚动条、无溢出裁切；实测 `scrollWidth 375 <= innerWidth 390`。 |

另有过程截图 `debug-income.png`（1440×900，调试鉴权时留存，不参与结论）。

### 4.3 交互与网络观察

- 全部原生交互期间**零 `pageerror`**；推页复验中显式注册 `error`/`unhandledrejection` 监听，返回空数组。
- 业务 API 全部 200：`/comparison`、`/cases/income/workflow`、`/issues`、`/retests`、`/outputs/{v1,v2}/profit/2`（PUT 两次均 200）、跨项目 `/comparison` 为 404。
- 鉴权方式：隔离服务使用 HTTP Basic（`KEI_HUB_PORTAL_FIXTURE_PASSWORD` 随机口令），通过 CDP `Network.setExtraHTTPHeaders` 注入 `Authorization`。页面内的部分写操作会因浏览器原生凭据挑战导致首个请求 401/403（页面显示「请先验证本地操作者身份。」+「重试…」），点击重试后成功——这是**夹具鉴权机制**的表现，不是产品缺陷，已按候选 04 同样方式处理并全部完成。

### 4.4 停机回执

`$serve\postflight.json`：

```json
{
  "database_port": 51098,
  "web_port": 51099,
  "postgres_stopped": true,
  "web_stopped": true,
  "isolated_data_removed": true
}
```

写入 `stop-fixture` 后 serve 进程退出码 0，三项全 `true`。

## 5. 结论

| 项 | 结论 |
| --- | --- |
| 冻结基线一致性 | 通过（前/后 `passed revision=97`，清单 SHA-256 一致） |
| 四项基础检查 | 通过（4/4 退出码 0） |
| 隔离全量 full-suite | **通过**（真实退出码 0；PG 8/8、Playwright 15/15；`result.json`/`postflight.json` 落盘且三项 true） |
| D-01 首帧跳帧 | **已根治**（冷推页 mid 28 帧、`first_mid_p` 0.1115、`max_gap` 0） |
| D-02 编辑器竞争时序 | 通过（全量 `case-workflow` 用例 15/15 全绿，无 flake 重跑） |
| 原生 1440×900 双栏快照/追加/F5 | 通过（双栏不塌陷、快照与最新尝试并存、刷新全保留） |
| 「仍未通过」红徽标 | 通过（`status fail`，实测 rgb(142,61,40) 红褐） |
| 跨项目 404 边界 | 通过（API 404 + 页面提示正确，无泄漏） |
| 390px 窄屏 | 通过（`scrollWidth 375 <= 390`） |
| 停机与清理 | 通过（三项 true） |

**总体结论：候选 05 通过本轮独立全量实测与原生浏览器核验，未发现阻塞性问题；D-01、D-02 两项补修在独立环境中均得到证实。**

## 6. 问题清单（如实列出，均非阻塞）

1. **窄屏核验降级**：本机 Chromium 把真实窗口最小宽度钳制在 516px，无法用 `Browser.setWindowBounds` 取得 390px 真实窗口，改用 390×844 同源 iframe 实测（`innerWidth` 390、`scrollWidth` 375）。若必须用真实窗口，需要更小的显示器或非 Windows 宿主。
2. **夹具鉴权挑战**：页面内写操作首个请求可能 401/403，需点「重试…」；属隔离夹具的 Basic 挑战行为，非产品缺陷，但会让自动化脚本多一次交互。
3. **oxlint 1 条既有 warning**：`frontend.ps1 check` 输出 `Found 1 warning and 0 errors`，error 为 0，符合门禁；warning 为既有项，未在本候选引入。
4. **`c05-a7-reload-1440.png` 为滚动后截图**：刷新后页面内容高度 1383px 超过 900px 视口，为同时呈现「快照 + 最新尝试」两表，该图截取在滚动到 `scrollY=483` 处；首屏截图（`scrollY=0`）已另存过程证据并确认刷新后内容完整。

## 7. 证据路径

- 证据根：`E:\Codex存储\KEI-Fabric-audits\s2-b\s3-portal-api\s3-close\readability-layout\candidate-05\independent-deepseek-c05\`
- 基础检查：`checks/`
- 隔离全量：`full-suite/`（含 `browser/motion-470ms-…/paper-turn-frames.json`、`paper-turn-result.json`、`paper-turn-mid.png`）
- 原生核验：`native-1440/`（8 张截图 + `postflight.json` + `fixture.json` + 服务日志）
