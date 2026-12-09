# 工作包 14 · 候选 17 独立验收（反馈回流与题本维护）

本单对已冻结的工作包 14 候选 **`s4-5-candidate-17`** 执行独立验收。本机 Run `run_1b66df764517`（Gemini 主控 `orca_session_id:97b93482-d3c7-4bb7-bfb6-e82a2278d78b`，第 4 代），`dev @ 74e36499efe26992eeb34789231b740d0a2218c2`。冻结清单 **246 项**，SHA-256 `5deac6a467c6fa5a50841cc8dec90e9c72b187d29b60768fcdd8e4065c8a175f`（相对已放行候选 16 变动 14 个文件）。领取先运行 `./scripts/collaboration.ps1 context` 和 `check`，核实本人全新原生 DSH 会话、实际宿主 `provider / model / effort`（按原生会话日志如实填报）及本轮 Dispatch。审计根 `E:/Codex存储/KEI-Fabric-audits/scenario-library/backend-wave-11`，全部执行在 **`independent-14-candidate-17/`** 使用本人候选 17 副本、隔离 PostgreSQL、回环服务与 E 盘缓存；产品工作树、冻结副本与既有签署原件严格只读。[阶段规格](spec.md) · [开发工单](handoff-backend-14.md) · [冻结记录](<E:/Codex存储/KEI-Fabric-audits/scenario-library/backend-wave-11/14-candidate-17-freeze.json>) · [主控开发回读](<E:/Codex存储/KEI-Fabric-audits/scenario-library/backend-wave-11/14-candidate-17-developer-readback.json>)

1. **反馈入池、跨来源去重与并发保护**：在本人候选 17 副本与隔离 PostgreSQL 上构造独立双项目多角色合成样本实跑：
   - 对同一运行事件分别经 **新版报告**、**单运行诊断**、**多版本比较** 及 **绑定该运行的人工反馈** 上报（含并发上报），核实仅入池 **1 条**候选案例，且 `sources` 完整保留全部不同出处、授权范围、证据摘要与提交人；同来源同内容重放幂等返回原对象，同来源不同内容返回 409。
   - 核实无运行的比较来源与规范化人工反馈编号独立去重；两个项目各自去重互不干扰。
2. **四类根因分诊与终态约束**：
   - 分别实测负责人对候选记录四类归因：`assistant_error`（助手错）、`case_error`（题目错）、`capture_error`（采集错）、`environment_change`（环境变化）及拟晋级去向；验证乐观修订号并发冲突返回 409。
   - 验证记录暂缓与拒绝（`rejected`）保留原出处与原因；验证已晋级或已拒绝的案例禁止无控修改原分诊（409）。
3. **人工批准三路受控晋级、双向追溯与权限范围**：
   - **下一版题本**：人工批准后在 `evaluation_suite_versions` 创建不可变新版本（及所需 `source_excerpts`），可选同步更新关联 `scenario_drafts`；核对**旧题本与已发布旧场景版本字节未变**，场景草稿修订号冲突时整次批准事务回滚无脏写；验证**双向追溯**：从原反馈可读新题本版本与用例链接，从 `GET /suites/{suite_id}/versions/{version_id}/case-candidates` 可反查原反馈与全部合法出处。
   - **专家校准集**：人工批准登记到指定未冻结校准集，核对工作包 11 分组/同源校验与留出规则生效，经 `GET /calibrations/{id}/samples/{sample_id}` 可直达回读。
   - **问题单**：人工批准建立新 S4 问题单及关联既有问题单，核对通过项等非法来源被拒绝（409），从原反馈可直达问题单。
   - **并发、重放与权限**：验证同操作人同内容重复/并发批准幂等，改内容或换目标冲突返回 409；项目只读写入 403、跨项目读写 404；验证涉及未冻结受保护留出记录时，列表、详情、题本反向溯源均按调用方权限过滤（无权者 404 或不呈现），直接将独立留出晋级为公开题本被拒绝，冻结后获准维护人可读而只读/无权角色仍受限，同编号/同事件冲突统一 409 不返回不可见字段。
4. **迁移恢复、历史兼容、全量回归与既有页面**：
   - 按 `docs/development/release.md` 实跑真实 **`0024 → 0025 → 0024 → 0025`**（搭配候选 16 / 0024 构建）与停写备份（`other_clients=0`）另库恢复：核对旧 S3 与 09–13 历史对象（含工作包 13 问题/复测/决定/基准历史）在各阶段一致可读；降级后已晋级题本/校准/问题仍由原模块可读、反馈表移除、再升为空；独立空库从 0025 停写备份完整恢复全部反馈候选、多来源出处、分诊与正反向追溯链（确保 `independent-receipt.json` 中所有汇总布尔键与原始计数表 100% 一致）。
   - 在本人候选 17 副本上运行后端定向（含 `test_case_candidates.py` 与既有 S4 套件）与全量 pytest（核 **87/87 零跳过**）、OpenAPI 导出（71 paths / 281 schemas，摘要与冻结副本一致）、`npm run generate:api` 摘要一致、`tsc --noEmit`、前端 lint / test / build。
   - 按 `docs/collaboration/roles-and-workflow.md` 使用原生 DSH `dsh-browser-cdp` 对本人候选 17 服务可达的既有 Portal 页做桌面与窄屏抽查并亲自 `read_image` 阅图，确保每一张最终落盘的截图与原生入模附件 SHA-256 逐字节一致（阅图后勿覆盖原图），单列工作包 14 新增反馈回流能力仅经 API 验证及真实供应方/真人专家/部署回执/生产迁移/Docker-K8s 未覆盖项。
5. **收尾与签署**：始末核对 246 项清单、服务实际加载源码指纹与工作树洁净，停止全部隔离库与服务，保护 `127.0.0.1:8187`。原始 HTTP（省略注册密码正文）与命令按运行分目录留存，计数与原始文件严格对齐。将 `report.md` 与 `independent-receipt.json` 写入 `independent-14-candidate-17/`，经本 Dispatch 的 `worker_done` 回传；主控核验后再交保留的独立 Sol / max 技术复核会话（39%）裁定。

Placement: this machine (local), the user authorized independent DeepSeek acceptance for this project.
