# S4.0a 阶段交接说明

- **阶段**：`S4.0a`（登录与注册全栈闭环 — 用户重排优先级 #1）
- **基线 HEAD**：`acf019716ab9ef16172160a7ec6cd8ff19dbb033`（分支 `dev`，S2/S3 已人审提交推送）
- **已批准前端原型**：`frontend/prototypes/s4-auth-guide-c.html`（方案 C：降噪聚光操作舱 + 悬停苏醒 + 双向跳焦）
- **规格文件**：`docs/development/stages/s4-0a/spec.md`
- **用户指定模型分配**（见 `docs/development/stages/s4-0a/user-model-assignment.json`）：
  - **开发实现**：GPT Astra（`codex`, `--model gpt-6.2-astra --effort max`）
  - **独立测试与复核**：GPT 6.2 Sol Ultra（`codex`, `--model gpt-6.2-sol --effort ultra`，全新独立会话验证冻结候选；按 `AGENTS.md` #6 单列记录，S4 整号大阶段收尾前仍执行跨族独立验收与人工审查）
  - **主控协调与后续前端选型**：Gemini（Antigravity），完成 `S4.0a → S4.0b → S4.0c` 后停在 S4 主业务模块选型前，由 Gemini 主导 S4 前端选型设计。

## 本阶段执行顺序

1. GPT Astra 在当前工作区按 `docs/development/stages/s4-0a/spec.md` 完成后端迁移/接口/测试、OpenAPI 生成、前端 `/login` & `/register` 生产页与 Portal 登录态接线、Playwright E2E 测试，并跑通全部自检。
2. 主控冻结未提交候选 `s4-0a-candidate-01`（`./scripts/collaboration.ps1 freeze-candidate`）。
3. 派发全新 GPT 6.2 Sol Ultra 会话对冻结候选执行全量隔离测试、1440×900 / 390×844 真实页面截图验收与逐项规格/代码审查，输出结构化报告至 `docs/development/stages/s4-0a/reports/`。
4. 主控（Gemini）审图与核查报告，若有缺陷退回 GPT Astra 修复并复验；全部通过后进入 `S4.0b`。
