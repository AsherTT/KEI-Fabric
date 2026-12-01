# S3 整阶段独立验收交接

1. 在 `E:/Codex存储/评测集中台` 执行 `scripts/collaboration.ps1 context` 和 `check`，对照[整阶段 Spec](spec.md)、实际 `dev` 与 HEAD。比较基线取已人审的 S2 冻结副本，S3 冻结范围包含既有未提交和未跟踪实现。按差异清单及固定小阶段规格检查前后哈希。
2. 执行 `scripts/backend.ps1 check`、`scripts/frontend.ps1 check`、`backend/.venv/Scripts/python.exe -X utf8 -B scripts/skills.py check` 与 `node --test scripts/collaboration/test_dispatch_review.mjs`。先加载 `scripts/project-env.ps1`，设置 `PYTHONPATH` 为项目的 `backend/src` 和 `backend/.venv/Lib/site-packages`，以 `python -X utf8 -B` 运行 [隔离集成入口](<E:/Codex存储/KEI-Fabric-audits/s2-b/s3-portal-api/verify-portal.py>)。为本轮创建独立的 E 盘证据目录，核对 PostgreSQL、浏览器、迁移记录和停机回执。
3. 使用同一入口的 `--serve` 和本轮随机 `KEI_HUB_PORTAL_FIXTURE_PASSWORD` 启动浏览器夹具，按 `fixture.json` 进入真实证据与诊断复测路径。用原生 `dsh-browser-cdp` 实跑 1440×900 与 390×844，核对实际布局宽度、键盘、空态、失败恢复和发布判断。逐张查看承担验收依据的截图并记录判断。证据写入本轮 E 盘目录；结束时创建 `stop-fixture` 并核对 `postflight.json`。如遇限流、读图或其他能力受阻，保留原生证据并如实登记经过。
4. 依据[双轴审查](../../../../.agents/skills/code-review/SKILL.md)对照固定的完整差异并行执行 Standards 与 Spec 两条只读审查。分别记录真实宿主、模型、轮次、发现和结果。以 `AGENTS.md`、项目代码约定和已冻结 Spec 为依据。原生宿主能力限制随报告披露。
5. 本阶段独立验收由指定 DSH 会话的自定义 `glm / glm-5.3-flash` 执行，保存原始报告及两个审查分支的证据。汇总报告放在 `reports/` 下，用本次请求号回传 Codex。技术复核后，按[项目人工审查格式](../coordination-continuation-20261129.md#人工审查输出要求)在对话内逐模块交审，并停在提交前。


## 固定候选与证据位置

候选 `s3-close-candidate-01`，`dev`，HEAD `e9f9336e28f48e7485baeb99d826cffd80f83c3f`，清单 138 项，SHA-256 `381c450b977ba39fe72e7ddf78682cd549d7fbe6aec2de66a97320b0b3361466`。实现与 S3.5 已验收文件逐项一致，比较对象为已人审的 S2 冻结副本。候选保留在工作区未提交。 [冻结清单](<E:/Codex存储/KEI-Fabric-audits/s2-b/s3-portal-api/s3-close/s3-close-candidate-01/manifest.json>) · [完整差异](<E:/Codex存储/KEI-Fabric-audits/s2-b/s3-portal-api/s3-close/comparison/s3-comparison.diff>) · [比较范围及五个已验收规格](<E:/Codex存储/KEI-Fabric-audits/s2-b/s3-portal-api/s3-close/comparison/review-scope.json>)

隔离入口的输出根为 `E:/Codex存储/KEI-Fabric-audits/s2-b/s3-portal-api/s3-close`，独立测试使用该根下新的证据子目录。将报告与原生执行记录绑定到本次请求。 [开发自检](evidence/developer-self-check.md)
