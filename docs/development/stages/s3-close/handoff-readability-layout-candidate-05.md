# S3 候选 05 独立验收

候选 `s3-close-candidate-05`，`dev`，HEAD `e9f9336e28f48e7485baeb99d826cffd80f83c3f`，140 项冻结文件，清单 SHA-256 `2876d5a4de5a36b882446f73787b6806e7a613846b7d0402ac7d57d32288f34a`。以同一份 S3 固定规格与已人审 S2 为基线，相对候选 04 仅补修 2 个前端文件（闭合候选 04 补证证实的 D-01 首帧跳帧与 D-02 编辑器竞争时序）。先跑 `scripts/collaboration.ps1 context` 与 `check`，核对前后摘要一致。 [冻结清单](evidence/s3-close-candidate-05.json) · [候选 04 处置](evidence/s3-close-candidate-04-disposition.json) · [全阶段差异](<E:/Codex存储/KEI-Fabric-audits/s2-b/s3-portal-api/s3-close/readability-layout/candidate-05/comparison/s2-to-s3-candidate-05.diff>) · [04→05 补修差异](<E:/Codex存储/KEI-Fabric-audits/s2-b/s3-portal-api/s3-close/readability-layout/candidate-05/comparison/candidate-04-to-05.diff>)

本轮补修内容（仅 2 文件，由前端主责 Gemini 实施，待 DeepSeek 独立验收与 Codex 只读技术复核）：
1. `frontend/src/features/portal/PaperTurn.tsx`（闭合 D-01）：移除 `requestAnimationFrame` 过早写入 `startTime` 的做法，改为等待全部动效轨道 `Promise.all(effects.map(e => e.ready))` 完成首次冷帧合成提交后，在未取消且仍处于 `running` 状态时统一对齐 `document.timeline.currentTime`；同时删除未再使用的 `startFrame` 字段。连续 3 轮开发隔离全量自检 3/3 退出 0（PG 8/8 + Playwright 15/15），首推页中段帧从候选 04 的 2 帧（`p0~0.74`）提升为：run1: mid=30 (p0=0.1115, gap=0.00000) / run2: mid=28 (p0=0.1297, gap=0.00003) / run3: mid=31 (p0=0.1119, gap=0.00000)。
2. `frontend/tests/browser/case-workflow.spec.ts`（闭合 D-02）：抽取 `openEditor(label)` 助手，在全部 5 处编辑器打开入口（原错题/对照题填写及判断后追加）按 `Enter` 前显式等待按钮 `toBeEnabled()`，并在按 `Enter` 后等待编辑器标题可见，消除 `RetestResults` `onSuccess` 异步刷新与关闭编辑器之间的竞争窗口。

独立验收按串行两步轻上下文执行（不同时启两个 DSH 进程，保持账号池稳定）：
1. 独立全量与原生 1440×900 复验：
   - 4 项基础检查：`./scripts/backend.ps1 check`、`./scripts/frontend.ps1 check`、`python -X utf8 -B scripts/skills.py check`、`node --test .agents/skills/codex-dsh-report-relay/scripts/test_return.mjs`。
   - 隔离全量：使用绝对路径 `PYTHONPATH` 与系统 `python -X utf8 -B` 执行 [隔离入口](<E:/Codex存储/KEI-Fabric-audits/s2-b/s3-portal-api/verify-portal-s3-candidate-04.py>)，目标取得**同候选 05 真实退出码 0（PG 8/8、Playwright 15/15、`result.json` 落盘、`postflight.json` 三项 true）**，并核查 `paper-turn-frames.json` 首推页中段帧与 `max_gap`。
   - 原生 `dsh-browser-cdp` 真 1440×900 核验（`Browser.setWindowBounds` 设为 `1456×995`，严禁 `Emulation.setDeviceMetricsOverride`，实测 `innerWidth===1440` 且 PNG 宽度 `===1440`）：核验 (a) `/portal/finance/quality → /schema → /quality` 正文推页视觉平滑无错位；(b) 判断后追加第 2 次尝试的 1440×900 桌面双栏快照表 + 最新尝试表 + F5 刷新保留 + `仍未通过` 红徽标；(c) 跨项目 404 提示与响应码；(d) 390×844 窄屏无横向溢出；写 `stop-fixture` 核对 `postflight.json` 三项 true。
   - 落盘 `docs/development/stages/s3-close/reports/s3-close-candidate-05-test-report.md`。
2. 独立双轴审查（待步骤 1 完成后由干净上下文串行执行）：
   - 基于 `candidate-04-to-05.diff`（2 文件）、`s2-to-s3-candidate-05.diff` 与 `review-scope.json`，按两趟互相隔离的 Standards / Spec 审查核验本轮补修及整阶段基线，落盘 `docs/development/stages/s3-close/reports/s3-close-candidate-05-standards.md` 与 `docs/development/stages/s3-close/reports/s3-close-candidate-05-spec.md`。
