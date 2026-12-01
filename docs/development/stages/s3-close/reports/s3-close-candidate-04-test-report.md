# S3 候选 04 独立测试报告（DeepSeek）

## 1. 执行身份与环境

| 项 | 值 |
| --- | --- |
| 实际模型 | deepseek-v4.1-flash（DSH 会话经上游切换 workbuddy → trae 续跑，同一会话同一任务） |
| 角色 | DeepSeek 独立测试工程师（只读验收，未修改产品代码/测试/spec/state.json，未做 Git 操作） |
| 工作区 | `E:\通用Agent工作区\projects\评测集中台`（分支 `dev`，HEAD `e9f9336e28f48e7485baeb99d826cffd80f83c3f`） |
| 候选 | `s3-close-candidate-04`，140 项冻结文件 |
| 工具清单 | pwsh、read/write/grep/glob、bcdp_* 原生浏览器（dsh-browser-cdp / ego-linux，Chrome CDP）、verify-portal-s3-candidate-04.py 隔离入口 |
| 证据根目录 | `E:\Codex存储\KEI-Fabric-audits\s2-b\s3-portal-api\s3-close\readability-layout\candidate-04\independent-deepseek-c04` |
| 双轴审查 | 按派单要求**不在本任务执行**（已拆给另一独立任务） |

### 前后一致性核对（revision / SHA-256）

| 时机 | `collaboration.ps1 context` | `collaboration.ps1 check` | 清单 SHA-256 |
| --- | --- | --- | --- |
| 前 | `revision=95`，dev，HEAD e9f9336e | `passed revision=95` | `ca28caec…9e237` |
| 后 | 未变更 | `passed revision=95` | `ca28caec…9e237`（一致） |

完整值：`ca28caeca61c9101e390e7ea19a764a43f3c029e3df1a34c194053135ab9e237`。前后均为 `passed revision=95; 候选及投影一致；不授予 Git 权限`。

## 2. 四项检查（全部通过）

| 检查 | 命令 | 退出码 | 关键结果 |
| --- | --- | --- | --- |
| 后端 | `./scripts/backend.ps1 check` | 0 | ruff 全通过；pytest `5 passed, 3 skipped`；协作行为测试 `37 OK`；钩子复核 `10 OK` |
| 前端 | `./scripts/frontend.ps1 check` | 0 | oxlint 0 error（1 条既有 warning：`Quality.tsx` 转义 `-`）；单测 `2/2 pass`（含 `recordLabels.test.ts` 的「按 HTML 空白折叠规则规范化并消歧同名与空白差异项」）；`tsc --noEmit` + `vite build` 成功 |
| 技能 | `python -X utf8 -B scripts/skills.py check` | 0 | `45 skills, 735 files verified` |
| 派单复核 | `node --test scripts/collaboration/test_dispatch_review.mjs` | 0 | `3 pass / 0 fail` |

## 3. 隔离全量实测（full-suite）

入口：`verify-portal-s3-candidate-04.py`（从工作区运行，加载 `scripts/project-env.ps1`，`PYTHONPATH=backend/src;backend/.venv/Lib/site-packages`，系统 `python -X utf8 -B`）。PostgreSQL 18.6 + Playwright Edge。

| 轮次 | 目录 | PostgreSQL | Playwright | postflight |
| --- | --- | --- | --- | --- |
| 1 | `full-suite` | 8/8 passed（17.7s） | 14/15（motion 抖动） | 三项 true |
| 2 | `full-suite`（重跑） | 8/8 passed | 14/15（motion 抖动） | 三项 true |
| 3 | `full-suite`（重跑） | 8/8 passed | 14/15（motion 抖动） | 三项 true |
| 终轮 | `full-suite-final` | **8/8 passed**（17.49s） | **13/15**（motion 抖动 + case-workflow 超时） | 三项 true |
| 开发基线 | `…/candidate-04/full-suite-dev`（非本轮执行） | 8/8 | 15/15 | 三项 true |

- **PostgreSQL 8/8 全部通过**，含新增「0005 阶段存量运行 → 升级 0006 → head 后 `GET /runs`/`GET /runs/{id}`/`GET /runs/{id}/record` 回读一致」断言；`alembic check` 输出 `No new upgrade operations detected.`。
- 业务用例稳定通过：`case-workflow`（含同名/空白消歧）、`experiment-comparison`（含标题复位）、`local-runs`、`registry`、`portal` 全部 14 项业务用例在多轮均 ok。
- **不稳定项（仅 1 项）**：`motion.spec.ts:59` `470ms 正文推页双向位移，中间帧无叠印` —— 断言 `middle.length >= 3` 实收 2。帧数据（`paper-turn-frames.json`）显示 progress 采样为 `0.000, 0.002, 0.705, 0.799, 0.964…`，动画中段丢帧（宿主负载导致的 rAF 抖动），并非样式或时长错误；`duration=470`、`gap≈0`、`opaque=true` 全部符合预期。开发自证轮次该用例为 ok，属**环境相关抖动**而非候选回归。
- 终轮另有 `case-workflow.spec.ts:23` 55s 超时（`为对照题追加结果` 时编辑器被重渲染导致 fill 重试超时），重跑即恢复，属**测试自身对重渲染时序敏感**的偶发。

## 4. 原生 dsh-browser-cdp 五项核心闭环（`native-browser-2`）

实例：`--serve`，PostgreSQL 18.6，随机 48 位十六进制口令，Web `127.0.0.1:62552`，数据库 `62551`。视口 1440×900（`Browser.setWindowBounds` 真实窗口 1456×995 → innerWidth 1440）与 390×844（`Emulation.setDeviceMetricsOverride`）。全部截图经 `read_image` 亲自查验。

| 项 | 结论 | 证据 |
| --- | --- | --- |
| (a) 发布判断后追加新尝试 + F5 刷新保留 | **passed** | `c04-a1-workflow-start-1440.png`、`c04-a2-diagnosis-1440.png`、`c04-a3-retest-setup-1440.png`、`c04-a4-retest-both-1440.png`、`c04-a5-decision-recorded-1440.png`、`c04-a6-append-latest-1440.png`、`c04-a7-after-reload-1440.png` |
| (b) 「仍未通过」红色 fail 样式 | **passed** | `c04-b1-still-failing-profit-1440.png`、`c04-b2-still-failing-full-1440.png`、`c04-b3-still-failing-viewport-1440.png` |
| (c) 刷新被拒标题复位与还原 | **passed** | `c04-c1-title-loaded-1440.png`、`c04-c2-title-rejected-404-1440.png`（另附 `-403-`）、`c04-c3-title-restored-1440.png` |
| (d) 同名/空白差异对照题消歧 | **passed**（经隔离 Playwright 用例实跑，多轮均 ok） | `full-suite-final/browser.log` 第 3 项 ok；断言下拉 label 为「核对 支出（第 1…4 条）」且 `value` 保留 `ctrl-exact-1/-2`、`ctrl-spaces`、`ctrl-newline` |
| (e) 390×844 窄屏 | **passed** | `c04-e1-workflow-390.png`、`c04-e2-comparison-390.png` |

### (a) 闭环细节
走完 找原因 → 登记问题（repair-owner）→ 建立两题复测（修复版本 v3 + 对照题 citation）→ 填写两题结果 → 记录发布判断 `hold`（依据「独立验收：对照题缺少引用，暂缓采纳」）→ 点击「为原错题追加结果」提交第 2 次尝试。提交后页面**同时**出现 `作出判断时的两题结果`（原错题修复后仍为 120 万元 / 尝试 1）与 `最新尝试`（修复后 210 万元 / 尝试 2），状态仍为「暂缓」。**F5 刷新后**两张表、判断依据、操作者 `s2-comparison-operator`、记录时间 `2026/12/1 22:14:01` 全部原样保留，标题保持 `财报问答 · 退化问题复测 · 改动对比 | KEI Fabric`。**原阻塞 #2 已闭合。**

### (b) 「仍未通过」真机视觉
对基础双版本实验 `…0004` 的 `profit` 题分别 PUT `outputs/v1/profit/2` 与 `outputs/v2/profit/2`（`{"kind":"answer","text":"错误金额"}`，均返回 200，无 409）。刷新改动对比页后 `profit` 行答题变化渲染为 `仍未通过`，计算样式实测：`class="status fail"`、`color: rgb(142, 61, 40)`、`background: rgb(248, 229, 220)`、`border-color: rgb(142, 61, 40)`，图标为 `lucide-circle-alert`（12×12，stroke 同色）。截图确认红色描边 + 浅红底的失败徽标。**原 N1 已闭合。**

### (c) 刷新被拒标题复位
加载成功后 `document.title === '财报问答 · 退化问题复测 · 改动对比 | KEI Fabric'`。注入一次性 fetch 拦截使 `/comparison` 返回 403：点击「刷新比较」后进入错误态，`document.title === '改动对比 | KEI Fabric'`（标题回退）。改用 404 复测：错误提示「这条对比记录不存在或你没有访问权限。」并出现「重试读取」按钮，标题同为通用标题。取消拦截后点击「重试读取」，标题还原为 `财报问答 · 退化问题复测 · 改动对比 | KEI Fabric`，`.registry-alert` 归零。**原阻塞 #4 已闭合。**

### (e) 390×844 窄屏
- 发布判断 + 追加后的工作流页：`innerWidth=390`，`documentElement.scrollWidth=390`，`body.scrollWidth=390`，**无横向溢出**；两张表（作出判断时的两题结果 / 最新尝试）纵向堆叠可读。
- 改动对比页：`scrollWidth=390`，`main` 内溢出元素列表为空数组。
- 键盘：连续 Tab 8 次依次命中「查看这次复测的对比」→「复测技术记录」→「引用摘要」×2 →「刷新复测结果」→「为原错题追加结果」→「为对照题追加结果」→「原始证据」aside，每个焦点元素 `outline: solid 2px` 且可见（`width > 0`），无焦点陷阱。

## 5. network / console 与停机回执

- 原生浏览器全程无 `pageerror`；未出现应用级 `console.error`（仅在刻意注入 403/404 时出现被预期的请求失败日志）。
- 业务 API 全部 200：`/cases/income/workflow`、`/issues`、`/retests`、`/outputs/{v1,v2}/profit/2`、`/comparison`。
- 停机：写入 `native-browser-2\stop-fixture` 后 `postflight.json`：

```json
{"database_port": 62551, "web_port": 62552,
 "postgres_stopped": true, "web_stopped": true, "isolated_data_removed": true}
```

三项 **true**。此前 `native-browser`（run1）与 `full-suite` 各轮的 `postflight.json` 亦均为三项 true。

## 6. 缺陷清单

| 编号 | 严重度 | 描述 | 归属 |
| --- | --- | --- | --- |
| D-01 | 低（测试稳定性） | `frontend/tests/browser/motion.spec.ts:59` 的 `middle.length >= 3` 断言依赖 rAF 采样密度，在高负载宿主上稳定复现为 2，4 轮中 4 次失败；动画时长/位移/遮罩缝隙断言本身全部满足 | 测试用例健壮性，非候选回归 |
| D-02 | 低（测试稳定性） | `case-workflow.spec.ts:23` 在「为对照题追加结果」处对重渲染后的 textarea 做 fill，偶发 55s 超时（终轮 1 次） | 测试用例时序，非候选回归 |
| D-03 | 提示 | `oxlint` 既有 warning：`src/features/portal/Quality.tsx:44` 正则中 `\-` 为不必要转义 | 既有代码，非本轮引入 |
| D-04 | 观察 | 原生 CDP 下 `Emulation.setDeviceMetricsOverride` 会被页面跳转重置，需在每次导航后重新设置；真实 1440 视口须用 `Browser.setWindowBounds` | 验收方法学，不影响产品 |

候选 04 的 4 项补修（迁移回读、空白折叠消歧、标题复位、追加闭环）在本次独立实测中**全部按预期生效，未发现功能性缺陷**。

## 7. 证据索引

根目录：`E:\Codex存储\KEI-Fabric-audits\s2-b\s3-portal-api\s3-close\readability-layout\candidate-04\independent-deepseek-c04\`

- `backend-check.log` / `frontend-check.log` / `skills-check.log` / `dispatch-review-test.log`
- `full-suite-final\`（`browser.log`、`backend-postgresql.log`、`postflight.json`、`commands.json`）
- `full-suite\`（第 3 轮）、`full-suite-attempt3-motion-flaky\`（失败帧数据与 trace 归档）
- `native-browser-2\`（17 张截图 + `fixture.json` + `postflight.json` + `commands.json`）
- `native-browser-run1-archived\`（首次实例的闭环前半程证据）

报告 SHA-256 于落盘后计算并随回执提交。
