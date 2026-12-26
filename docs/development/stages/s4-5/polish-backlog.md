# Stage B / S4.5 阶段打磨池（P2 非阻断项）

按 D5 精益方案：小步过程中发现的 **P2 非阻断问题**（局部样式间距、旧探针选择器迁移、非核心边缘观察项）统一登记于此，不在单小步内反复返工重冻，待整阶段收口（`B07.11` 整 B 冻结前）一次性合批清理并回归。

| 编号 | 来源步骤 | 问题描述 | 处理时机 | 状态 |
| --- | --- | --- | --- | --- |
| P2-01 | B07.08 三版 | 正式旧探针 `#139` 仍使用旧定位器 `.p2-lang-btn`，需按已验证的等价语言切换控件更新 | B07.11 整 B 回归前合批修复 | 已核查确认不在当前工作树（仅存于外部归档探针 `#139`），现行正式语言切换控件 `button.workspace-locale` 已纳入 `b07-11-full-site.spec.ts` 回归（B07.11） |
| P2-02 | B07.08 三版 | 1627 条版本比较目录首页约 2.68s、空边界约 4.57s 延迟观察项 | B07.11 / 后续性能优化统一评估 | 观察中（留待后续性能优化专项，不阻塞 B 收口） |
| P2-03 | B07.09 三版 | frozenweb 大库全表汇总曾因 E 盘满中断（小库 15 表已验证，业务决定/基线不变） | B07.11 整 B 全量回归统一覆盖 | 已在 E 盘健康余量（>48 GiB）与单一 `shared-test` PG 下通过全量后端回归覆盖（B07.11） |
| P2-04 | B07.09 六版复核 | `frontend/e2e/quality-diagnosis-return.spec.ts:188` 存在未使用变量 `events`（及 L104 `originClock`），触发 1 条 `oxlint` warning | B07.11 收尾合批清理 | 已修复（B07.11） |
| P2-05 | B07.09 六版复核 | `frontend/e2e/quality-diagnosis-return.spec.ts:5,8` 含未使用的 `KEI_REVIEW_WORKSPACE_OUT` 跳过守卫 | B07.11 收尾合批清理 | 已修复（B07.11） |
| P2-06 | B07.10 复核 | `frontend/e2e/b07-10-calibration-settings.spec.ts:90,182` 仅等加载态已存在的 `h1`，致 `p14-calibration-mobile-360.png` 拍到加载占位且溢出校验未测加载后 DOM | B07.11 改等真实内容标题并补拍 | 已修复（B07.11） |
| P2-07 | B07.10 复核 | `frontend/src/features/portal/CalibrationWorkspace.tsx:988-991` 候选预演态阶段卡误显示“已冻结” | B07.11 合批修复文案/状态判定 | 已修复（B07.11） |
| P2-08 | B07.10 复核 | `backend/src/kei_hub/modules/project_settings.py:745-756` 并发管理员改权存在 `memberships(SHARE)` / `projects(UPDATE)` 交叉锁序潜在死锁（fail-closed） | B07.11 统一锁序消除潜在死锁 | 已修复（B07.11，统一改为事务级 advisory lock 串行化后按序锁 `memberships`） |
| P2-09 | B07.10 复核 | `backend/migrations/env.py` 漏注册 `project_settings` metadata，建议补充月度观测费用过滤留出材料与 409 冲突 PG 用例 | B07.11 注册 metadata 并补 PG 测试 | 已修复（B07.11） |
