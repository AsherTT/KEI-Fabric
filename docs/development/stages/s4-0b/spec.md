# S4.0b 阶段规格：克制动效体系、项目优先导航壳层与缓存防闪烁收口

## 1. 目标与克制原则

本小阶段把 KEI Fabric 现有工作区升级为**克制、实用、零闪烁、项目优先**的前端体验：
- **动效审美红线（严格遵守用户指示）**：
  - 完整保留现有 `PaperTurn` 正文推页与 `CoverDeck` 封面叠卡动效（确保 470ms 中段帧测试与交互零回归）。
  - **严禁强行塞入**无真实业务场景支撑的 `Elastic Slider`、`Hold to Confirm` 或装饰性呼吸光球。
  - 只在真实工程高频痛点处加入克制动效：`CopyButton`（真实提交哈希与 SHA-256 摘要旁）、`StaggerRows`（列表切换/筛选时仅前 8 行渐显）、Auth 页已有的 `Code Shake` 与 `Strength Meter`。
  - 所有动效严格遵守 `prefers-reduced-motion: reduce`。

## 2. 具体交付范围（`frontend/`）

### 2.1 可复用克制动效工具组件
1. **`CopyButton`（`frontend/src/components/CopyButton.tsx`）**：
   - 紧贴真实工程值提供一键复制微交互：点击后图标平滑切换为对勾（KEI 森林绿 `#295e3a`）并展示短时状态提示（如 `已复制`），1600ms 后复位；键盘 `Enter`/`Space` 可操作，带明确 `aria-label` 与 `aria-live="polite"`；在 `navigator.clipboard` 不可用时有稳健降级，失败时给出明确提示而不抛出未捕获异常。
   - 接入位置（仅真实业务 ID / 提交哈希 / SHA-256，不给假示例添乱）：
     - `ProjectRegistry.tsx`：Agent 版本的 `source_commit`、`build_sha256`
     - `ProjectExperiments.tsx`：实验快照 `manifest_sha256`、版本 `source_commit` / `build_sha256`、题本摘录 `source.sha256`
     - `AttemptEvidence.tsx`：证据记录校验值 `data.sha256`
     - `LocalRuns.tsx` 与 `RunHistory.tsx`：`input_sha256`、`source_commit`、`build_sha256`
2. **`StaggerRows`（可在 `frontend/src/features/portal/Motion.tsx` 导出轻量样式/辅助能力）**：
   - 仅对列表前 **8 行**应用克制错峰入场（每行间隔 24–28ms，位移 ≤8px，总时长 ≤280ms），第 9 行及之后立即渲染无延迟；在 `prefers-reduced-motion: reduce` 下完全关闭动画。
   - 接入位置：
     - `ProjectRegistry.tsx` 已登记项目与版本列表切换
     - `ProjectExperiments.tsx` 改动对比题目行筛选/切换
     - `RunHistory.tsx` 项目运行记录列表
   - 严禁影响 `PaperTurn` 推页测量与中间帧无叠印断言。

### 2.2 项目优先导航壳层（`Portal.tsx` & `ProjectRegistry.tsx` & `portal.css`）
- **顶栏/面包屑项目快速切换器**：
  - 当用户已登录且拥有 ≥1 个已登记项目时，在工作区面包屑区域提供紧凑克制的**项目快切器（Project Switcher）**，清晰展示当前所在项目名称（如 `s2-comparison` / `TradeAgent` / `queue-check`），支持一键弹出并切换到任意已授权项目目录，无需退回首页再找。
  - 未登录或尚无授权项目时不展示空壳下拉，保持界面干净。
- **目录页主次分明**：
  - 在 `/portal/catalog` 中清晰区分**主区（已授权项目工作区）**与**次区（公开只读示例评测集）**的视觉层级（标题、分割与柔和说明标签），让已登录用户第一眼进入真实项目，同时 100% 保持公开示例免登录可读及全部既有链接/文案/ARIA 语义兼容。

### 2.3 清理 `gcTime: 0` 闪烁与静态检查清零
- 将 `AttemptEvidence.tsx`、`CaseWorkflow.tsx`、`ProjectExperiments.tsx`、`ProjectRegistry.tsx`、`RunHistory.tsx` 中所有 `gcTime: 0` 替换为合理的短缓存策略（如 `staleTime: 10_000, gcTime: 60_000`），配合 TanStack Query 既有 `invalidateQueries` 与退出/跨标签会话切换时的全量缓存清空（`workspaceCache.clear()`），实现：
  1. 同会话内在标签页、项目与证据间切回时**无白屏/骨架闪烁**；
  2. 退出登录、切换账号或跨标签登出时，**上一账号的私有项目与运行数据立即清空，零残留、零越权泄漏**。
- 确保 `oxlint src tests e2e` **0 error 且 0 warning**，`tsc --noEmit` 0 error，`vite build` 0 error。

## 3. 测试与自检要求
- 新增前端单测与 Playwright E2E 测试（如 `frontend/e2e/motion-shell.spec.ts`）：
  1. `CopyButton` 点击复制真实 SHA-256 / commit 后状态变为「已复制」并可键盘触发、自动复位；
  2. 项目优先快切器在已登录态可一键在多个真实项目间切换，未登录态不渲染私有项目；
  3. 列表 `StaggerRows` 仅前 8 行带 stagger 索引、减少动效下禁用动画；
  4. `gcTime` 优化后往返切换不闪烁，且退出登录后私有项目缓存被彻底清除（不闪回旧账号数据）；
  5. `1440×900` 与 `390×844` 无横向溢出、0 控制台异常。
- 跑完**全部既有测试**（后端 24/24、前端单测、全量 Playwright 套件含 `motion.spec.ts` 推页 470ms 中段帧校验与 `auth.spec.ts`）零跳过、零回归。
