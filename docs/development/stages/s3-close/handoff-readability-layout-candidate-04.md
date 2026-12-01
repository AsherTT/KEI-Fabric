# S3 候选 04 独立验收

候选 `s3-close-candidate-04`，`dev`，HEAD `e9f9336e28f48e7485baeb99d826cffd80f83c3f`，140 项冻结文件，清单 SHA-256 `ca28caeca61c9101e390e7ea19a764a43f3c029e3df1a34c194053135ab9e237`。以同一份 S3 固定规格与已人审 S2 为基线，相对候选 03 仅补修 6 个文件（闭合 Codex 复核确认的 4 项阻塞）。先跑 `scripts/collaboration.ps1 context` 与 `check`，核对前后摘要一致。 [冻结清单](evidence/s3-close-candidate-04.json) · [候选 03 处置](evidence/s3-close-candidate-03-disposition.json) · [全阶段差异](<E:/Codex存储/KEI-Fabric-audits/s2-b/s3-portal-api/s3-close/readability-layout/candidate-04/comparison/s2-to-s3-candidate-04.diff>) · [03→04 补修差异](<E:/Codex存储/KEI-Fabric-audits/s2-b/s3-portal-api/s3-close/readability-layout/candidate-04/comparison/candidate-03-to-04.diff>)

本轮补修内容：
1. 后端迁移测试（`backend/tests/test_experiment_comparison.py`）：在 `0005` 阶段通过 `POST /runs` 与 `execute_once` 完成存量普通运行，升级至 `0006` 及 `head` 后回读 `GET /runs`、`GET /runs/{id}`、`GET /runs/{id}/record` 并断言一致。
2. 前端消歧（`recordLabels.ts`、`recordLabels.test.ts`、`case-workflow.spec.ts`）：按 HTML ASCII 空白折叠规则规范化显示文本后再消歧，覆盖同名及空白差异对照题选择。
3. 前端标题复位（`ProjectExperiments.tsx`、`experiment-comparison.spec.ts`）：对比详情仅在 `comparison.isSuccess` 时显示实际评测集标题，刷新遇 403/404/503 错误回退通用标题，恢复后还原。

独立验收分两步轻上下文执行：
1. 全量与原生浏览器补证：使用 [候选 04 隔离入口](<E:/Codex存储/KEI-Fabric-audits/s2-b/s3-portal-api/verify-portal-s3-candidate-04.py>) 从当前工作区 `E:\通用Agent工作区\projects\评测集中台` 实跑 `full-suite`（开发自检已通过 PostgreSQL 18.6 的 8 项与 Playwright Edge 的 15 项，证据见 [full-suite-dev](<E:/Codex存储/KEI-Fabric-audits/s2-b/s3-portal-api/s3-close/readability-layout/candidate-04/full-suite-dev>)）；再用 `--serve` 启动同候选构建，用原生 `dsh-browser-cdp` 在 1440×900 与 390×844 实测完整补修与闭环，**重点补齐**：(a) 发布判断后追加新尝试 → 核对「作出判断时的两题结果」快照 +「最新尝试」表 + 刷新后快照不变；(b) 通过新实验或追加尝试 2 构造真实「仍未通过」行并实拍验证 `status fail` 红色样式；(c) 刷新被拒（403/404）后标题回退与恢复还原；(d) 同名/空白差异对照题下拉消歧。实看截图、核对停机回执并落盘 `reports/s3-close-candidate-04-test-report.md`。
2. 独立双轴审查：基于 `s2-to-s3-candidate-04.diff`、`candidate-03-to-04.diff` 与 `review-scope.json`（已核对 S3 固定规格与 `s3-close-candidate-03-codex-review.md` 的口径澄清），并行产出 `reports/s3-close-candidate-04-standards.md` 与 `reports/s3-close-candidate-04-spec.md`。
