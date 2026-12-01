# S3 s3-close-candidate-05 Standards 轴审查报告

- 角色：DeepSeek 独立双轴代码审查（Standards 轴），只读
- 实际模型：`deepseek-v4.1-flash`；DSH 原生会话 `c8c89c87-032f-4c74-9c83-38e35c37dd33`；DSH 会话日志 `E:\deepseek-Harness\dsh-home\sessions\--E-~901A~7528Agent~5DE5~4F5C~533A-projects-~8BC4~6D4B~96C6~4E2D~53F0--\c8c89c87-032f-4c74-9c83-38e35c37dd33\session.v4.jsonl.zstd`
- Orca 终端 `term_b63ac41c-f03e-454b-8e3e-d2781a14e09e`；任务 `task_6fd2c9957a35`；派发 `ctx_bfd2ed169254`
- 候选：`s3-close-candidate-05`，分支 `dev`，HEAD `e9f9336e28f48e7485baeb99d826cffd80f83c3f`
- 清单 SHA-256：`2876d5a4de5a36b882446f73787b6806e7a613846b7d0402ac7d57d32288f34a`（140 成员，审查前后一致）
- 只读：未修改任何产品代码、测试、脚本、`spec.md`、`docs/collaboration/state.json`；未执行任何 Git 写操作

## 一、双轴执行方式与前后一致性

Mode A 单工作区只读审查，**未启子代理**（派单要求）。两轴改为**两次上下文隔离的独立趟次**，各自只装载本轴依据：

| 趟次 | 依据集 | 产物 |
| --- | --- | --- |
| Standards 趟（本报告） | 仓库记录的工程约定 + `.agents/skills/code-review/SKILL.md` 的 smell baseline 全文 + 差异文件 | `reports/s3-close-candidate-05-standards.md` |
| Spec 趟（独立文件） | S3.1–S3.5 + S3-close 固定规格 + 候选 05 交接 + 候选 04 Codex 复核口径 | `reports/s3-close-candidate-05-spec.md` |

两趟之间不共享结论、不互相改写；本报告**不引用** Spec 趟裁定。Skill 要求的「并行 sub-agent」在本任务被显式替换为「顺序、上下文隔离的两趟」，这是与 Skill 的唯一偏离，如实记录。

前后一致性（实跑 `./scripts/collaboration.ps1 check`）：

| 时机 | 输出 | 清单 SHA-256 |
| --- | --- | --- |
| 审查前 | `passed revision=97; 候选及投影一致；不授予 Git 权限` | `2876d5a4…8f34a` |
| 审查后 | `passed revision=97; 候选及投影一致；不授予 Git 权限` | `2876d5a4…8f34a` |

## 二、Standards 来源（本趟实际读取）

- `AGENTS.md`（协作入口 7 条：分支约定、E 盘落证据、角色交接、原型先行、双轴审查归属、技能清单、Git 授权边界）
- `docs/collaboration/roles-and-workflow.md`、`docs/collaboration/README.md`、`docs/collaboration/skills.md`
- `backend/pyproject.toml`：`[tool.ruff] target-version="py312"`、`line-length=100`；`[tool.pytest.ini_options] testpaths=["tests"]`
- `frontend/package.json`：`lint = oxlint src tests`、`build = tsc --noEmit && vite build`、`test = node --experimental-strip-types --test tests/unit/*.test.ts`、`test:browser = playwright test`、`engines.node >=24 <27`
- `frontend/playwright.config.ts`：`workers: 1`、`retries: 0`、`channel: msedge`、`trace: retain-on-failure`
- `.agents/skills/code-review/SKILL.md` 的 smell baseline 全文（Mysterious Name / Duplicated Code / Feature Envy / Data Clumps / Primitive Obsession / Repeated Switches / Shotgun Surgery / Divergent Change / Speculative Generality / Message Chains / Middle Man / Refused Bequest）

固定点说明：本阶段为**未提交候选**，HEAD 即固定点，故不做三点 `git diff`，改按冻结差异 `s2-to-s3-candidate-05.diff`（50 文件块）与增量补修差异 `candidate-04-to-05.diff`（2 文件块 / 4276 字节）审查。与候选 01–04 各轮口径一致。

## 三、静态检查复验（实跑）

| 检查 | 命令 | 结果 |
| --- | --- | --- |
| 前端全量 | `./scripts/frontend.ps1 check` | exit 0；oxlint **0 error / 1 warning**；tsc `--noEmit` 通过；单测 `tests 2 / pass 2 / fail 0`；vite build 成功（2227 modules） |
| 后端全量 | `./scripts/backend.ps1 check` | exit 0；ruff 通过；pytest 37 + 10 全部 OK |
| `startFrame` 残留 | `grep -r startFrame frontend` | **0 处引用**（类字段、`cancelAnimationFrame`、`requestAnimationFrame` 赋值点全部移除） |
| 增量两文件 Git 状态 | `git status --porcelain` | `M PaperTurn.tsx`、`?? case-workflow.spec.ts`（候选未提交，符合冻结候选形态） |

唯一 lint 告警：`frontend/src/features/portal/Quality.tsx:44` 正则 `[+\-]` 的不必要转义。该行属既有代码（候选 03 的 D-03 同源），**不在本轮增量差异内**，不计入候选 05 违规。

## 四、增量补修（04 → 05）的 Standards 逐项核查

### 4.1 `PaperTurn.tsx`：`requestAnimationFrame` → `Promise.all(effect.ready)`

| 风险面 | 核查结论 |
| --- | --- |
| 取消竞态 | 以 `const effects = this.effects` 捕获**当前批次的数组引用**，回调首行 `if (this.effects !== effects) return` 做身份比较。`cancelEffects()` 恒以 `this.effects = []` 换新数组（从不 `splice`/`push` 到旧数组），因此**任何取消都会使身份守卫失效**，旧批次永不回写 `startTime`。`componentDidUpdate` 第 85 行先 `cancelEffects()` 再重建批次，快速二次点击必然换新数组，守卫可靠。**安全。** |
| 快速二次点击 | 第二次 `componentDidUpdate` 在新快照上重新 `animate()` 并重新挂 `ready` 回调；旧回调被身份守卫拦截，新回调只对 `this.effects`（新批次）生效。**无跨批次串写。** |
| 组件卸载 | `componentWillUnmount` → `finish()` → `cancelEffects()` 换新数组，守卫拦截；且 `document.timeline.currentTime` 是全局文档时间线，不触碰已卸载 DOM。`this.oldInk` 在 `componentDidMount` 必定创建，`finish()` 的 `this.oldInk?.replaceChildren()` 已用可选链兜底。**无泄漏。** |
| reduced-motion 中断 | `onPreference` 在 `matches` 时调 `finish()` → `cancelEffects()` 换新数组 → 守卫拦截；被 `cancel()` 的 effect `playState` 变 `idle`，即便守卫失效也会被 `playState === 'running'` 二次拦截。**双重保险。** |
| unhandled rejection | `effect.ready` 在被 `cancel()` 时会以 `AbortError` **reject**；`Promise.all` 已挂第二参数 `() => { }`，拒绝被吞。`reveal.finished.then(…, () => { })` 同样带拒绝回调（第 131 行，既有写法）。**无未处理拒绝。** |
| 暂停态保护 | `effects.every((effect) => effect.playState === 'running')` 是**全批次**条件：只要有一轨被暂停（`motion.spec.ts:88-95` 手动 `pause()` + `currentTime = 185`），条件整体为假，**不覆写任何 startTime**，暂停帧与截图保持稳定。**准确。** 该断言也顺带挡住「`ready` 已决但动画已 `finished`/`idle`」的窗口，避免把已结束的轨道拉回起点。 |
| 类型收窄 | `const clock = document.timeline.currentTime`（类型 `CSSNumberish \| null`）→ `typeof clock === 'number'` 收窄为 `number` 后才赋值给 `effect.startTime`（`CSSNumberish \| null`）。**无 `as` 断言、无 `!` 断言**，`tsc --noEmit` exit 0。 |
| 启动语义正确性 | 旧实现用 `rAF` 的 `clock` 参数（下一帧时间戳）统一对齐；新实现等**全部轨道 `ready`**（浏览器提交首帧、冷 ShadowRoot 图层就绪）后取 `document.timeline.currentTime` 对齐。两者都保证「同一时钟起点」，新实现额外覆盖了冷路由下首帧尚未提交就对齐的偏差。`timing.duration = 470` 未改，`animate()` 的 keyframes 与 `timing` 常量未改。**语义等价且更稳。** |
| 删除 `startFrame` | 字段声明（原第 33 行）、`rAF` 赋值（原第 122-125 行）、`cancelEffects` 内的 `cancelAnimationFrame` + 置零（原第 129-130 行）三处全部移除，全仓 `grep startFrame` **0 命中**。**无残留、无泄漏。** |
| smell | 无新增。`effects` 局部常量是对「本批次」的诚实命名，不是 Middle Man；`Promise.all(...).then(onFulfilled, onRejected)` 的双参写法与文件内既有 `reveal.finished.then(…, …)` 一致，未引入新风格。 |

### 4.2 `case-workflow.spec.ts`：抽取 `openEditor`

| 检查项 | 核查结论 |
| --- | --- |
| 覆盖面 | 全文编辑器打开点共 5 处：`answer()` 内 1 处（服务 2 次调用：第 143、146 行的 `填写原错题结果`）+ 直接调用 4 处（第 148、152 行 `填写对照题结果`，第 169 行经 `answer('为原错题追加结果')`，第 174 行 `为对照题追加结果`）。`grep press('Enter')` 显示**除 `openEditor` 第 133 行外，无任何裸的编辑器触发按钮 `press('Enter')` 残留**。**5 处全覆盖。** |
| 键盘真实性 | 仍用 `trigger.press('Enter')`，而非 `click()`——**键盘可达性验证未放松**，与文件内其余 13 处 `press('Enter')` 保持一致。 |
| 断言强度 | 新增两条**正向**等待：`expect(trigger).toBeEnabled()`（禁用态保护，正是 D-02 要修的竞态）、`expect(step.getByRole('heading', { name: /填写.*结果/ })).toBeVisible()`（编辑器真正可见）。`answer()` 内另加 `expect(field).toBeEnabled()`。**全部是新增断言，无一条既有断言被删除或弱化。** |
| 业务断言是否放松 | 逐行比对 04→05 差异：删掉的只有两行裸 `press('Enter')`（被 `openEditor` 吸收），其余 `保存结果` / `结果类型` / `实际回答` / `回答引用了原文` / `引用的资料和页码` / `资料编号` / `版本编号` / `页码` / `发布判断` / `判断依据` / `记录判断` 与全部 `toContainText` / `toEqual(saved)` / `toHaveAttribute` 断言**原样保留**。快照不可变断言（第 172、183 行 `expect((await readWorkflow()).retest).toEqual(saved)`）、失败重试（第 108-121 行 route 中断 + `重试建立`）、禁用态（第 128、145 行 `可采纳` disabled）**均在位**。 |
| 语义副作用 | `/填写.*结果/` 用正则匹配标题，覆盖 `填写原错题结果` / `填写对照题结果` / `为…追加结果` 三类标题文案；标题若未来改名，正则与既有 `answer` 调用点会同时失配，**不构成隐性脆弱**。 |
| smell | 无新增；相反，这消除了候选 04 报告 J4 提到的「逐处重复 40 行样板」中的一部分（打开编辑器样板从 5 份收敛为 1 份），属**减少 Duplicated Code** 的正向改动。 |

## 五、判断项（baseline smell，均为 judgement call）

按 Skill 规则：仓库记录的约定优先于 baseline；baseline 项一律标注为「可能 smell」，不升级为硬违规；tooling 已强制的跳过。候选 04 的 J1–J12 中，本轮增量**未触及任何一条的代码位置**（J1/J2/J6/J8/J9/J10/J11/J12 在后端，J3/J5/J7 在未改动的前端文件），故沿用其裁定，不重复展开。仅记录本轮增量相关项：

| # | 类型 | 位置 | 判断 | 依据与处置 |
| --- | --- | --- | --- | --- |
| J13 | Duplicated Code（possible） | `frontend/tests/browser/case-workflow.spec.ts:130-135` `openEditor` 与第 1 个用例的编辑器打开样板 | **驳回为 smell** | 本轮正是把 5 份样板收敛为 1 份 helper；第 1 个用例的样板属另一个测试上下文（无 `step` 作用域复用），强行共享需注入 fixture，收益不抵成本。 |
| J14 | Speculative Generality（possible） | `PaperTurn.tsx:123` `const effects = this.effects` | **驳回** | 该局部常量是身份守卫的**必要**依据（`this.effects !== effects` 必须比较捕获值），不是无需求抽象。 |
| J15 | Mysterious Name（possible） | `PaperTurn.tsx:126` `clock` | **驳回** | `clock` 沿用旧 `rAF` 回调形参同名，且注释「lock every track onto one shared timeline start」已说明它是共享时间线起点；改为 `timelineStart` 亦可，但无实际收益，改名会稀释与 `document.timeline.currentTime` 的对应关系。 |

## 六、结论

**Standards 轴：passed。**

- 明确违规 **0 条**：`frontend.ps1 check` exit 0（oxlint 0 error / 1 既有告警、tsc 0 错误、单测 2/2、build 成功）、`backend.ps1 check` exit 0（ruff 通过、pytest 47 项全 OK）。
- 增量两文件的 12 项风险面全部逐条核查通过：`PaperTurn.tsx` 的取消竞态 / 快速二次点击 / 卸载 / reduced-motion / unhandled rejection / 暂停态保护 / 类型收窄 / 启动语义 / `startFrame` 残留，`case-workflow.spec.ts` 的 5 处覆盖 / 键盘真实性 / 断言强度 / 业务断言未放松。
- 判断项 **3 条（J13–J15）全部驳回**；候选 04 的 J1–J12 因代码位置未被本轮增量触及，沿用原裁定。
- 本轮增量为**净改善**：删除一处 `rAF` 字段与两处生命周期耦合，收敛 5 份编辑器打开样板为 1 份 helper，且两处改动均为「用更强等待替换时序假设」，未新增重复、过度抽象或命名问题。
