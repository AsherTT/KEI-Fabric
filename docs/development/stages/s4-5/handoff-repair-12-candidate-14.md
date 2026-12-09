# 工作包 12 · 候选 14 同条件多版本比较返修

本机 Run `run_1b66df764517`（Gemini 主控 `orca_session_id:97b93482-d3c7-4bb7-bfb6-e82a2278d78b`，第 4 代），`dev @ 74e36499efe26992eeb34789231b740d0a2218c2`。本单承接工作包 12 返修，目标候选 `s4-5-candidate-14`，你是本轮唯一产品写入者。领取先核本人新原生 `gpt-6.2-sol / max` 会话、工作区与 Dispatch，执行 `./scripts/collaboration.ps1 context` 和 `check`。候选 13 原件与裁定已归档，逐条问题见 [NEED_FIX 裁定](<E:/Codex存储/KEI-Fabric-audits/scenario-library/backend-wave-09/12-candidate-13-need-fix.json>) 与 [技术复核报告](<E:/Codex存储/KEI-Fabric-audits/scenario-library/backend-wave-09/technical-review-12-candidate-13/report.md>)，沿用 [工作包 12 原规格](handoff-backend-12.md)。

**必须全部修复的四项问题（3 项 P1 + 1 项 P2）**

1. **P1 · 独立批次 `pass@k` / `pass^k` 须基于冻结规则下的逐轮业务判定**（`scenario_comparison_results.py`）：当前仅用 `execution_outcome` 计算，导致两轮执行恢复但业务全失败（`judged=2, passed=0, failed=2`）时误报 `independent.rounds.passed=2`、`pass_at_k=passed`、`pass_all_k=passed`。修复后，`pass_at_k`、`pass_all_k` 与业务轮次汇总须严格依据冻结规则下的逐轮业务结论计算（业务全失败时两项均非 `passed`，业务全待判/证据不足时不误报 `passed`）；如需保留运行/重试层面的执行统计，请使用独立清晰字段名与业务通过指标分离，绝不混淆。
2. **P1 · 比较持久化须基于单一一致快照，消除跨时间点撕裂**（`api/scenario_comparisons.py`、`scenario_comparison_evidence.py`）：同一 `PUT` 请求内多个槽位指向同一活跃批次时，禁止在 `READ COMMITTED` 下跨越 Worker 提交读取不同时间点（防止基线 `judged=0/pending=1` 与候选 `judged=1/failed=1` 混入同一冻结快照）。使单次比较的所有来源读取共享同一事务快照（如 `REPEATABLE READ`）并在事务内去重/复用同一来源状态；同步妥善处理并发同 ID 竞争（当某请求拿锁前已建立旧快照或遇并发提交时经新事务重试，确保同正文重放返回 200 且正文一致、不同正文返回 409）。
3. **P1 · 纳入发布工作流的 `readonly=true` 权限判据及关键退化计数**（`scenario_comparison_evidence.py`）：发布工作流 `readonly=true` 在正式诊断中生成的权限判据（含 `critical_permission=true`）须进入比较的逐轮检查、证据链接与 `critical_regressions` / `regressions` / `fixes` 计数，并对计划中显式配置的同类只读判据做去重，杜绝模拟写入违例被漏计为零退化。
4. **P2 · 规则变更重评时的证据链接与重评依据对齐**（`scenario_comparison_evidence.py`）：当比较沿用原报告相同规则时，继续复用既有诊断证据链接；当允许 `rules` / `scenario` 变化并在新规则下对同一旧轨迹重评时，绝不把 `evidence_path` 直接指向返回旧规则 `finding.status=passed` 的旧结论地址——应指向对应新规则的重评依据/证据，或将原始轨迹链接与新规则重评依据/结论清晰分列标注，确保打开链接不会与比较判定自相矛盾。

**自检与回归门槛**

- 在本机隔离 PostgreSQL 与正式 HTTP 服务上，逐条复现并验证上述 3 项 P1 + 1 项 P2 已彻底关闭，覆盖：
  - 真实本机 Worker 执行成功/重试恢复但业务全失败（`judged=2, passed=0, failed=2`）及执行完成但业务证据不足（`pending`）的 `pass_at_k` / `pass_all_k` 边界；
  - 真实 Worker 并发提交与比较 `PUT` 写入交错（验证同一批次在多槽位一致落盘、绝无撕裂快照），以及同 ID 并发重放（200）与改正文冲突（409）；
  - 发布工作流 `readonly=true` 模拟写入触发关键退化（`critical_regressions >= 1`）及显式只读判据去重；
  - 规则变化重评旧轨迹（如并行→串行依赖）下的新规则失败、关键退化与对齐的证据/轨迹链接；
  - 同步回归既有已核实范围（三版本等分关键退化、条件不可比矩阵与对齐批次 `comparable`、未冻结留出隔离与角色权限、多币种与缺价 `null` 费用、既有 `experiments/{id}/comparison`、0022/0023 迁移往返与停写恢复、后端定向与全量 pytest 零跳过、OpenAPI 与 `frontend/src/api/generated.ts` 同步生成、`tsc --noEmit`、前端 lint/test/build；若响应 schema 或恢复行为变化，同步更新契约与 `docs/development/release.md`）。
- 仅修改本次返修必需的后端、测试、契约及说明文件；勿改动 `docs/collaboration/state.json` 与 `current-state.md`；保持 `8187` 预览及旧签署原件完好。产物、日志、隔离库与缓存全部存放 `E:/Codex存储/KEI-Fabric-audits/scenario-library/backend-wave-09/repair-12-candidate-14/`，并在该目录提交 `developer-handoff.md`、`verification-summary.json`（标明 `work_package=12`、`candidate=s4-5-candidate-14`、开发者身份）、变更清单、命令与退出码、原始 HTTP 证据及未覆盖项，通过本 Dispatch 的 `worker_done` 返还唯一写权。主控核验自检后冻结 `s4-5-candidate-14`，再派 DeepSeek 独立复测与独立 Sol / max 技术复核。

Placement: this machine (local), the user authorized work package 12 fixes in this workspace.
