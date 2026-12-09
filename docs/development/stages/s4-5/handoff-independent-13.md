# 工作包 13 · 候选 15 独立验收（问题、修复与采用决定）

本单对已冻结的工作包 13 候选 `s4-5-candidate-15` 执行独立验收。本机 Run `run_1b66df764517`（Gemini 主控 `orca_session_id:97b93482-d3c7-4bb7-bfb6-e82a2278d78b`，第 4 代），`dev @ 74e36499efe26992eeb34789231b740d0a2218c2`。冻结清单 240 项，SHA-256 `25810b94424a89ff06f86ac52f4347d0551c99b7d0b780e13ff3c2601405e358`（相对已放行候选 14 变动 13 个文件）。领取先运行 `./scripts/collaboration.ps1 context` 和 `check`，核实本人全新原生 DSH 会话、实际宿主 `provider / model / effort`（按原生会话日志如实填报，勿套用旧模板）及本轮 Dispatch。审计根 `E:/Codex存储/KEI-Fabric-audits/scenario-library/backend-wave-10`，全部执行在 `independent-13-candidate-15/` 使用本人候选 15 副本、隔离 PostgreSQL、回环服务与 E 盘缓存；产品工作树、冻结副本与既有签署原件严格只读。[阶段规格](spec.md) · [开发工单](handoff-backend-13.md) · [冻结记录](<E:/Codex存储/KEI-Fabric-audits/scenario-library/backend-wave-10/13-candidate-15-freeze.json>) · [主控开发回读](<E:/Codex存储/KEI-Fabric-audits/scenario-library/backend-wave-10/13-candidate-15-developer-readback.json>)

1. **S4 来源建问题与权限边界**：在本人候选 15 副本与隔离 PostgreSQL 上构造独立合成样本与双项目多角色账号实跑：
   - 分别从 **新版报告失败判据**、**单运行诊断失败项**、**同条件多版本比较退化项** 通过 `POST /issues` 建问题并指派项目成员负责人；核原错题自动固化、原证据路径直达可读。
   - 验证对**通过项**建问题被拒绝（409）、**同源幂等重放**回读同一对象、**改负责人或同源冲突**返回 409、指派**非项目成员**被拒绝；验证**未冻结受保护留出**绝不经问题/复测/基准历史泄露给无权角色；验证项目只读角色写入 403、跨项目 404。
2. **成对复测与四类不可采用门禁**：复用同条件比较引擎与真实本机 Worker 实跑成对复测，核对原错题自动带入、对照题须不同于原错题且在原侧各轮通过，且全程复测入口不新增模型调用：
   - 逐一实跑并核实四类不可采用情形及其 `results.blockers` 与 409 拒绝采用（仍允许保存 `hold`）：① 原错题未修好（失败与待判）；② 正常对照题退化（含业务失败及发布工作流 `readonly` 关键退化）；③ 缺失核心回执/部分轨迹；④ 两侧条件不可比（如截点或规则等未允许变化）。
   - 验证两题均通过且条件可比、证据齐全时可正常采纳；验证在活跃 Worker 批次提交交错下，成对复测仍按单一 `REPEATABLE READ` 事务快照冻结提交前状态，无跨时间点撕裂，新复测 ID 随后可读提交后状态。
3. **一次性决定快照与可追溯基准历史**：
   - 验证人工写入 `adoptable` 或 `hold` 加锁只写一次：同操作人同内容串行/并发重放返回字节一致 200，任何改选择、改理由或换人（含并发）返回 409 `RETEST_ALREADY_DECIDED`。
   - 验证 `adoptable` 将问题状态更新为 `verified` 并按采用顺序追加不可变基准历史（`GET /scenarios/{scenario_id}/baseline-history?agent_id=...`），保存前序基准与新采用构建摘要、决定快照及复测链接，单列人工采用归属而不宣称已部署；实测公开条目间夹入受保护留出采用时，登记人可读完整历史，其他成员在受保护条目处截断且无法推知隐藏前序版本。
4. **迁移恢复、旧 S3/历史对象兼容与全量回归**：
   - 按 `docs/development/release.md` 实跑 `0023 → 0024 → 0023 → 0024` 与停写备份（`pg_dump` 前确认无其他客户端）另库恢复：核对旧 S3 问题/复测/决定与 `experiments/{id}/comparison`、`workflow` 在各阶段按原版本字节一致回读；核对 09–12 历史报告、校准、留出与比较对象按原 ID 可重开；核对降级移除 S4 扩展、再升为空、独立库从停写备份完整恢复 S4 问题/复测/决定及受保护基准历史顺序。
   - 在本人候选 15 副本上运行后端定向（含 `test_scenario_issues.py`）与全量 pytest（核 86/86 零跳过）、OpenAPI 导出（65 paths / 262 schemas）、`npm run generate:api` 摘要一致、`tsc --noEmit`、前端 lint / test / build。按 `docs/collaboration/roles-and-workflow.md` 使用原生 DSH `dsh-browser-cdp` 对本人候选服务可达的既有 Portal/问题复测旧页做桌面与窄屏抽查并亲自 `read_image` 阅图，确保最终落盘的每一张截图与入模附件 SHA-256 逐字节一致（阅图后勿覆盖原图），单列工作包 13 新增 S4 能力仅经 API 验证及真实供应方/真人专家/部署回执/生产迁移/Docker-K8s 未覆盖项。
5. **收尾与签署**：始末核对 240 项清单、服务实际加载源码指纹与工作树洁净，停止全部隔离 PostgreSQL 与回环服务，保护 `127.0.0.1:8187`。原始 HTTP（省略注册密码正文）与命令按运行分目录留存，计数与原始文件严格对齐。将 `report.md` 与 `independent-receipt.json` 写入 `independent-13-candidate-15/`，经本 Dispatch 的 `worker_done` 回传；主控核验后再交独立 Sol / max 技术复核裁定。

Placement: this machine (local), the user authorized independent DeepSeek acceptance for this project.
