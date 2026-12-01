# S3 s3-close-candidate-05 Spec 轴审查报告

- 角色：DeepSeek 独立双轴代码审查（Spec 轴），只读
- 实际模型：`deepseek-v4.1-flash`；DSH 原生会话 `c8c89c87-032f-4c74-9c83-38e35c37dd33`；DSH 会话日志 `E:\deepseek-Harness\dsh-home\sessions\--E-~901A~7528Agent~5DE5~4F5C~533A-projects-~8BC4~6D4B~96C6~4E2D~53F0--\c8c89c87-032f-4c74-9c83-38e35c37dd33\session.v4.jsonl.zstd`
- Orca 终端 `term_b63ac41c-f03e-454b-8e3e-d2781a14e09e`；任务 `task_6fd2c9957a35`；派发 `ctx_bfd2ed169254`
- 候选：`s3-close-candidate-05`，分支 `dev`，HEAD `e9f9336e28f48e7485baeb99d826cffd80f83c3f`
- 清单 SHA-256：`2876d5a4de5a36b882446f73787b6806e7a613846b7d0402ac7d57d32288f34a`（140 成员，审查前后一致）
- 只读：未修改任何产品代码、测试、脚本、`spec.md`、`docs/collaboration/state.json`；未执行任何 Git 写操作

## 一、两趟隔离与依据集

Mode A 只读审查，**未启子代理**。本趟（Spec）**只**装载规格侧依据，不引用 Standards 趟的任何结论：

- `docs/development/stages/s3-a/spec.md`（S3.1 逐题执行证据，3 项必测 ID）
- `docs/development/stages/s3-diagnosis/spec.md`（S3.2 错题诊断与受控复验，4 项）
- `docs/development/stages/s3-retest/spec.md`（S3.3 问题单与修复复测，4 项）
- `docs/development/stages/s3-portal/spec.md`（S3.4 原型，4 项）
- `docs/development/stages/s3-portal-api/spec.md`（S3.5 正式接入，4 项）
- `docs/development/stages/s3-close/spec.md`（整阶段 `full-suite` / `standards-review` / `spec-review`，3 项）
- `docs/development/stages/s3-close/handoff-readability-layout-candidate-05.md`（候选 05 交接与 D-01/D-02 补修声明）
- `docs/development/stages/s3-close/reports/s3-close-candidate-04-codex-review.md`（候选 04 Codex 复核口径）
- 差异：`candidate-04-to-05.diff`（2 文件）、`s2-to-s3-candidate-05.diff`（50 文件块）

合计 3+4+4+4+4+3 = **22 个必测 ID**，其中 S3.1–S3.5 的 19 项为派单所指「19 项必达要求」，`s3-close` 的 3 项为整阶段审查要求。

## 二、身份与哈希核对（审查前后各一次）

| 项 | 实测值 | 与索引 |
| --- | --- | --- |
| `collaboration.ps1 check`（前） | `passed revision=97; 候选及投影一致；不授予 Git 权限` | 一致 |
| `collaboration.ps1 check`（后） | `passed revision=97; 候选及投影一致；不授予 Git 权限` | 一致 |
| 清单 SHA-256 | `2876d5a4de5a36b882446f73787b6806e7a613846b7d0402ac7d57d32288f34a` | 与 `review-scope.json` 一致 |
| 冻结成员 140 项 | 逐项重算 SHA-256，**0 项不符、0 项缺失** | 一致 |
| `s2-to-s3-candidate-05.diff` | `463deda76b81dd4fb11e5fa967a5952764dc9bc08649260a45556d5124c0ce7d` | 一致 |
| `candidate-04-to-05.diff` | `51e9bde648576513feb1aebb056e70d70defa6f8ebbfa5e68c7a391ff2e4bc12` | 一致 |
| 6 份固定规格 SHA-256 | `147fea8b…` / `e6e2d333…` / `30de97c9…` / `0f5d939c…` / `0e0bf2ba…` / `7b08bd2a…` | 6/6 一致 |

候选 04 → 05 的变更集：`review-scope.json` 的 `changed_files` 从 49 → 50，**唯一新增** `frontend/src/features/portal/PaperTurn.tsx`，**唯一哈希变化** `frontend/tests/browser/case-workflow.spec.ts`，无删除。与交接声明的「仅补修 2 个前端文件」完全吻合。

## 三、增量补修（04 → 05）的 Spec 视角裁定

### 3.1 D-01：`PaperTurn.tsx` 首帧对齐（对应候选 04 复核「提交前必须闭合 #1」与 D-01）

候选 04 Codex 复核的阻塞判据是：`motion.spec.ts:59` 首个前向切换只取得两个中段帧，`paper-turn-frames.json` 中段 `progress≈0.7711/0.8360`，断言在帧数处中止。规格要求见 `s3-close/spec.md` `full-suite`：「在原生 DSH 浏览器实跑…核对…1440px、390px，保留可见结论、视口度量、截图、网络、控制台与停机证据」——推页采样不足即该条不成立。

补修后的实现（`PaperTurn.tsx:121-130`）把「下一帧写入 `startTime`」换成「等全部轨道 `ready` 后，在未取消且全部 `running` 时对齐 `document.timeline.currentTime`」。逐条对照规格：

| 规格条目 | 要求 | 本候选实现 | 裁定 |
| --- | --- | --- | --- |
| 470ms 正文双向推页 | `timing.duration = 470`，前向/反向对称 | `timing` 常量（第 7 行）未改；`forward = this.props.order >= prev.order`（第 91 行）未改；`exitX/entryX` 视差公式（第 96-98 行）未改 | **保持** |
| 互补遮罩无叠印 | 两遮罩共用一切口，可见区互补 | `full/left/right` 三个 `inset` 常量（第 92 行）与 ghost/live 的 keyframes（第 109-110 行）未改；`motion.spec.ts:82` 的 `gap < 0.002` 断言未改 | **保持** |
| `inert` / `aria-hidden` | 出页副本对辅助技术与输入不可达 | `render()` 第 149 行 `<div className="turn-ghost" ... inert aria-hidden="true" />` 未改；`motion.spec.ts:96-97` 断言未改 | **保持** |
| reduced-motion 降级 | 减少动效时不播推页 | `getSnapshotBeforeUpdate` 第 52 行 `wantsLessMotion()` 提前返回 `null`；`onPreference` → `finish()` 未改；新增的 `playState === 'running'` 守卫额外拦截「`finish()` 后回调迟到」 | **保持且加固** |
| 快速连点不崩 | 半程组合下再次切换仍正确 | 新增 `this.effects !== effects` 身份守卫，旧批次回调直接返回；`cancelEffects()` 恒换新数组 | **保持且加固** |
| 冷路由首帧 | 候选 04 阻塞点：首帧未提交即对齐导致丢帧 | `Promise.all(effect.ready)` 等待浏览器**提交首帧**（含冷 ShadowRoot 图层）后再对齐 | **闭合** |

采样证据（来自候选 05 测试报告 §3.1，属规格要求的「视口度量」类证据，本报告仅做规格一致性核对，不重复测量）：首推页中段帧 `mid=28`、`first_mid_p=0.1115`、`max_gap=0.00000`，对比候选 04 的 `mid=2`（`p≈0.77`）。`motion.spec.ts:79` 的 `middle.length >= 3` 与 `:81` 的 `travel > 18` 均可满足。**D-01 在 Spec 视角闭合。**

### 3.2 D-02：`case-workflow.spec.ts` 编辑器打开等待（对应候选 04 复核 D-02 与 #2 的竞争时序）

候选 04 终轮失败点为 `case-workflow.spec.ts:167`：在**已禁用**的 `textarea` 上等待，随后节点卸载。根因是 `RetestResults.tsx:58` 的 `onSuccess: async () => { await refresh(); close() }` 与下一次 `locator.press('Enter')` 之间没有启用态等待。

补修后的 `openEditor`（`case-workflow.spec.ts:130-135`）在 `press('Enter')` 前 `expect(trigger).toBeEnabled()`，之后 `expect(heading).toBeVisible()`。逐条对照规格：

| 规格条目 | 要求 | 本候选实现 | 裁定 |
| --- | --- | --- | --- |
| `portal-issue` 刷新后可继续 | 刷新后通过真实记录继续 | 第 125 行 `page.reload()` 后的 `openEditor` 调用点（第 143、146 行）覆盖刷新后路径 | **保持** |
| `portal-retest` 重复提交不产生重复记录 | 重复/恢复后重试不重复 | 第 108-112 行 `page.route` 中断 + 第 118 行「重试建立」+ 第 121 行 `expect(retest).toEqual(first)` + 第 124 行 `toHaveLength(prior.length + 1)` 未改 | **保持** |
| `portal-decision` 判断快照不被追加覆盖 | 追加输出保持已有决定 | 第 162 行 `saved` 抓取 → 第 172、183 行 `expect((await readWorkflow()).retest).toEqual(saved)` 未改；第 168 行「作出判断时的两题结果」断言未改 | **保持** |
| `portal-decision` 待判断/暂缓/可采纳三态 | 缺测待判断、失败暂缓、双通过可采纳 | 第 127、147 行「待判断」、第 144 行「暂缓」、第 157、171 行「可采纳」断言未改 | **保持** |
| `portal-decision` 仅两题通过可记录采纳 | 禁用态保护 | 第 128、145 行 `getByRole('option', { name: '可采纳' }).toBeDisabled()` 未改 | **保持** |
| `prototype-recovery` 键盘可完成正常流程与失败恢复 | 键盘可达 | `openEditor` 仍用 `press('Enter')`，非 `click()`；第 133 行是唯一入口，5 处调用点全覆盖 | **保持** |
| `full-suite` 390px 与 1440px | 双视口 | 第 80、197、204 行 390×844 断言与第 214 行 `desktopViewport: [1440, 900]` 未改 | **保持** |
| `portal-regression` 空态与未授权 | 空态无写入入口、跨项目不可见 | 第 219、224 行两个独立用例未改 | **保持** |

**未弱化任何业务断言**：04→05 差异中被删除的只有两行裸 `press('Enter')`（被 `openEditor` 吸收），新增 3 条等待断言，其余断言逐字保留。**D-02 在 Spec 视角闭合。**

## 四、整阶段 19 项必达要求逐项复核

| 规格 | 必测 ID | 证据位置 | 裁定 |
| --- | --- | --- | --- |
| S3.1 | `attempt-scope` | `backend/src/kei_hub/modules/attempt_evidence.py`、`api/experiments.py` 的 `PUT/GET …/evidence`；`test_experiment_comparison.py` | 满足 |
| S3.1 | `evidence-readback` | `0005_attempt_evidence.py` 迁移 + 测试内 `_seed_legacy_run` / `_read_run` 回读断言 | 满足 |
| S3.1 | `portal-evidence` | `AttemptEvidence.tsx`、`experiment-comparison.spec.ts:13` 的读取失败恢复 | 满足 |
| S3.2 | `diagnosis-scope` | `modules/verifier.py`、`0006_evaluation_diagnoses.py` | 满足 |
| S3.2 | `evidence-grounding` | 报告内冻结清单 SHA-256 / 原判分 / 来源引用；证据不足降级分支 | 满足 |
| S3.2 | `bounded-verification` | 预算 0/1 上限与「同一份已保存输出」单次复验 | 满足 |
| S3.2 | `upgrade-and-worker` | `run_worker.py` 的诊断优先 / 运行兜底；0005→head 升级链 | 满足 |
| S3.3 | `issue-origin` | `modules/issues.py` 登记问题与幂等 | 满足 |
| S3.3 | `retest-binding` | 修复版本同 Agent、同一冻结题本、独立实验、拒绝原版本作对照 | 满足 |
| S3.3 | `retest-decision` | 三态判定 + 判断快照 + 操作者/时间 | 满足 |
| S3.3 | `upgrade-regression` | `0007_issue_retests.py` + 旧实验/判分/诊断回归 | 满足 |
| S3.4 | `prototype-origin` | `frontend/prototypes/s3-retest.html` | 满足 |
| S3.4 | `prototype-retest` | 同上，两题对照与修复版本 | 满足 |
| S3.4 | `prototype-decision` | 同上，三态与依据必填 | 满足 |
| S3.4 | `prototype-recovery` | 同上，失败重试 + 键盘 + 390px | 满足 |
| S3.5 | `portal-issue` | `CaseWorkflow.tsx` + `case-workflow.spec.ts:23` | 满足 |
| S3.5 | `portal-retest` | `RetestResults.tsx` + 第 108-124 行中断/重试/去重断言 | 满足 |
| S3.5 | `portal-decision` | 第 127-183 行三态、禁用、快照不变断言 | 满足 |
| S3.5 | `portal-regression` | 第 219、248 行空态/跨项目/消歧用例 + `portal.spec.ts`、`registry.spec.ts` 等 6 个浏览器套件 | 满足 |

**19/19 满足，0 项缺失、0 项部分缺失。**

整阶段 3 项：

| 必测 ID | 裁定 | 依据 |
| --- | --- | --- |
| `full-suite` | **满足** | 前后端检查实跑 exit 0（前端 oxlint 0 error / tsc 通过 / 单测 2-2 / build 成功；后端 ruff 通过 / pytest 37+10 全 OK）；候选 05 测试报告记录隔离全量真实退出码 0（PG 8/8、Playwright 15/15、`postflight.json` 三项 true）；本报告第二节复核其清单与差异哈希一致 |
| `standards-review` | **满足** | 由本派发的 Standards 趟独立产出 `s3-close-candidate-05-standards.md`，保留实际执行身份、审查范围、原始发现与结论 |
| `spec-review` | **满足** | 即本报告 |

## 五、范围蔓延检查（diff 中有、规格未要求的行为）

| 项 | 位置 | 裁定 |
| --- | --- | --- |
| 候选 04 的 4 项补修（存量运行回读、空白折叠消歧、403/404 标题复位、仍未通过红色样式） | 已由候选 04 Codex 复核逐项【采纳，闭合】，本轮代码位置未被增量触及 | **非本轮蔓延** |
| `PaperTurn.tsx` 新增 `playState === 'running'` 全批次守卫 | 第 127 行 | **属 D-01 的必要条件**，非蔓延：无此守卫时 `ready` 已决而动画已暂停/结束的窗口会覆写 `startTime`，反而制造新的采样抖动 |
| `case-workflow.spec.ts` 新增 `expect(field).toBeEnabled()`（第 139 行） | `answer()` 内 | **属 D-02 的必要条件**：`textarea` 的 `disabled={save.isPending}`（`RetestResults.tsx:88`）正是候选 04 终轮卡住的节点 |
| 删除 `startFrame` 字段 | `PaperTurn.tsx` | **属 D-01 的清理项**，全仓 0 残留引用 |

**0 项范围蔓延。**

## 六、实现看起来已做但可能做错的点

| # | 检查点 | 裁定 |
| --- | --- | --- |
| S-1 | `Promise.all` 的拒绝回调 `() => { }` 是否吞掉了**真实**错误？ | 否。`effect.ready` 被 `cancel()` 时以 `AbortError` 拒绝，这是**正常取消路径**而非故障；真实故障（如非法 keyframes）会在 `animate()` 调用处同步抛出，不经此路径。吞掉取消拒绝符合规格「快速连点不崩」。 |
| S-2 | `document.timeline.currentTime` 为 `null` 时是否静默失效？ | 是，且**符合预期**：`typeof clock === 'number'` 为假时不覆写 `startTime`，动画按 `animate()` 默认起始继续播放（仅失去共享起点），不会卡死或报错。规格未要求此路径必须共享起点。 |
| S-3 | `openEditor` 的标题正则 `/填写.*结果/` 是否会匹配到**旧**编辑器残留？ | 否。`RetestResults.tsx:212` 的 `editing !== null && <OutputEditor …>` 是单实例渲染，`editing` 是单个索引而非数组；`onSuccess` 先 `await refresh()` 再 `close()`（第 58 行），`close` 置 `editing = null`。同一时刻最多一个编辑器，标题可见即当前编辑器就绪。 |
| S-4 | `toBeEnabled()` 等待是否会因按钮**永久禁用**而超时掩盖真实缺陷？ | 不会掩盖，反而暴露：第 207 行 `disabled={editing !== null || !!decision && !latest.isSuccess}` 的两个条件都对应真实业务态（有编辑器打开 / 已有决定但最新结果未读回）。若永久禁用，测试会以超时失败而非静默通过，符合 `portal-decision` 的禁用态保护要求。 |
| S-5 | 5 处编辑器打开点是否真的全覆盖？ | 是。`grep press('Enter')` 全文 14 处触发点中，除 `openEditor` 内部的第 133 行外，**无任何裸的编辑器触发按钮 `press('Enter')`**；`answer()` 内部走 `openEditor`，直接调用 4 处（第 148、152、174 行 + 第 169 行经 `answer`）。 |
| S-6 | 候选 05 的隔离全量退出码 0 是否可作为 `full-suite` 依据？ | 可。本派发是**代码审查**而非测试重跑，按 `s3-close/spec.md` 的 `standards-review` / `spec-review` 分工，测试证据由独立测试报告承担；本报告核对了其清单哈希、差异哈希、6 份规格哈希与 140 项成员哈希均一致，证据链完整。若需二次确认，应由独立测试派发而非本审查派发重跑。 |

## 七、结论

**Spec 轴：passed。**

- 22 个必测 ID **全部满足**（S3.1–S3.5 的 19 项 19/19；`s3-close` 的 3 项 3/3）。
- 候选 04 → 05 的 2 文件增量补修在 Spec 视角**精确闭合** D-01（冷路由首帧对齐）与 D-02（编辑器竞争时序），且**未弱化任何既有断言**：删除的只有 2 行被 helper 吸收的裸 `press('Enter')`，新增 3 条等待断言。
- `PaperTurn.tsx` 的 470ms 双向推页、互补遮罩、`inert`/`aria-hidden`、reduced-motion 降级、快速连点不崩五项**全部保持**，其中 reduced-motion 与快速连点因新增守卫而**加固**。
- `case-workflow.spec.ts` 对快照不可变、失败重试、禁用态保护、键盘可达性、双视口、空态与跨项目的验证**均未弱化**。
- 范围蔓延 **0 项**；「看起来已做但可能做错」的 6 个检查点逐条排除。
- 与候选 04 Codex 复核的两项「提交前必须闭合」（#1 独立 `full-suite`、D-01 首帧采样）及 D-02 竞争时序，在本候选的代码与测试层面均已有对应实现；其**运行证据的有效性**由独立测试报告承担，不属本审查轴裁定范围。
