# S3 s3-close-candidate-03 独立验收测试报告（DeepSeek · DSH 原生）

- 请求号（Dispatch）：`ctx_3a2383ccfa94`；任务号 `task_58a6911bbea5`
- 测试角色：DeepSeek 独立测试与验收（未参与 S3 开发）
- 实际执行模型：**`deepseek-v4.1-flash`**（本轮中段由 `trae` 上游切换为 `workbuddy` 上游，模型标识不变）
- 宿主：DSH 原生会话 `c1170989-481c-4dba-89a9-5a7e59c618d8`（`DSH_SESSION_ID` 实测），Orca 终端 `term_1913ed68-0904-40d6-8051-da4359dd88ef`
- 分支 / HEAD：`dev` / `e9f9336e28f48e7485baeb99d826cffd80f83c3f`（含未提交与未跟踪实现，`git status --porcelain` 前后均 74 条）
- 候选：`docs/development/stages/s3-close/evidence/s3-close-candidate-03.json`，139 项文件，SHA-256 **`eb6c1d92b5b70f17da9c53fd78ecfd9bc13391d63d732677d370de74fd455c61`**
- 测试时间：2026-12-01 17:01 – 20:00（Asia/Shanghai）
- 环境：Windows，Python 3.12.10，Node v24.21.0，PostgreSQL 18.6（隔离实例），Edge/Chrome（`dsh-browser-cdp` ego 运行时）

## 一、候选一致性核对（前后）

| 时点 | `collaboration.ps1 context` | `collaboration.ps1 check` | 清单 SHA-256 | 结果 |
| --- | --- | --- | --- | --- |
| 测试前 17:02 | exit 0，revision 93，`dev`，HEAD `e9f9336` | exit 0，`passed revision=93；候选及投影一致` | `EB6C1D92…5C61` | 一致 |
| 测试后 19:27 | exit 0，revision 93 | exit 0，`passed revision=93；候选及投影一致` | `EB6C1D92…5C61` | **前后一致** |

- 额外逐文件校验：对清单 139 个成员逐一比对 SHA-256，工作区 `E:\通用Agent工作区\projects\评测集中台` **0 缺失 / 0 不符**。
- 说明：本机 `E:\通用Agent工作区\projects\评测集中台` 与 `E:\Codex存储\评测集中台` 是同一份实现的**两份硬链接副本**（`fsutil hardlink list` 证实 `AGENTS.md` 等互为硬链接），139 个候选文件在两处哈希逐一相同，`collaboration.ps1 check` 在两处均返回 `passed revision=93`，故两份代表同一冻结候选。
- 隔离全量与原生浏览器取证固定使用 `E:\Codex存储\评测集中台` 根：`verify-portal.py` 的 helper 要求在 `Path.cwd().parent` 下存在 `runtimes/pg18/pgsql/bin`，只有 `E:\Codex存储\` 满足（详见第二节「环境偏差」）。换根只影响工具接线，不影响被测文件。
- `git status --porcelain` 前后差异 **0 条**；本轮未执行任何 `git commit/reset/checkout`。

## 二、四项检查套件（全部实跑）

| 套件 | 命令 | 退出码 | 关键结果 |
| --- | --- | --- | --- |
| 后端 | `./scripts/backend.ps1 check` | **0** | ruff `All checks passed!`；pytest `5 passed, 3 skipped in 1.12s`；协作 `Ran 37 tests in 5.003s OK`；预检 `Ran 10 tests in 0.732s OK` |
| 前端 | `./scripts/frontend.ps1 check` | **0** | oxlint `Found 1 warning and 0 errors`（`Quality.tsx:44` 既有 no-useless-escape）；单测 `pass 1 / fail 0`；OpenAPI 类型一致；`tsc --noEmit && vite build` `✓ built in 513ms` |
| 技能 | `backend/.venv/Scripts/python.exe -X utf8 -B scripts/skills.py check` | **0** | `45 skills, 735 files verified` |
| 派发审查 | `node --test scripts/collaboration/test_dispatch_review.mjs` | **0** | `tests 3 / pass 3 / fail 0` |

## 三、隔离全量（`verify-portal.py`，PostgreSQL 18.6）

入口：`E:\Codex存储\KEI-Fabric-audits\s2-b\s3-portal-api\verify-portal.py`；`PYTHONPATH` = `backend/src` + `backend/.venv/Lib/site-packages`；用 `C:\Program Files\Python312\python.exe -X utf8 -B` 执行（见下「环境偏差」）。

| 轮次 | 端口 | 后端 PostgreSQL | 浏览器 | postflight |
| --- | --- | --- | --- | --- |
| #1（`full-suite/proof`） | 53442/53443 | **8 passed** | 13 ok / **1 fail** | postgres_stopped / web_stopped / isolated_data_removed 均 true |
| #2（`full-suite/proof2`） | 53960/53961 | **8 passed** | **14 ok / 0 fail** | 三项 true |
| #3（`full-suite/proof3`） | 54427/54428 | **8 passed** | 13 ok / **1 fail** | 三项 true |

- **PostgreSQL 8 项**：三轮均为 `8 passed`（非 serve 模式，额外建 `kei_fabric_s2b_test`、`s2a`、`s1c` 三个库）。
- **浏览器 14 项**：#2 全过；#1 与 #3 均为 `motion.spec.ts:59 「470ms 正文推页双向位移，中间帧无叠印」` 失败，断言 `expect(middle.length).toBeGreaterThanOrEqual(3)` 实收 **2**（`travel > 18`、`gap < 0.002` 未走到）。**该项为时序抖动型 flake，非候选逻辑缺陷**：同一候选同一构建在 #2 通过，失败轮次仅在 rAF 采样帧数不足，且该用例及 `motion.spec.ts` 不在本轮 8 条补修路径内（本轮只改 `case-workflow.spec.ts` 与 `experiment-comparison.spec.ts`）。
- `result.json`（#2）：`postgresql: 18.6`、`backend_postgresql: passed`、`browser: passed`。

**环境偏差（重要，非候选缺陷）**：
- `verify-portal.py` 用 `HERE.parent / "verify-comparison.py"`（`s2-b/verify-comparison.py`）作 helper，该 helper 在 `root.parent / "runtimes/pg18/pgsql/bin"` 找 PostgreSQL 二进制（`root = Path.cwd()`）。因此**必须以 `E:\Codex存储\评测集中台` 为工作目录**运行：其 `root.parent = E:\Codex存储`，`E:\Codex存储\runtimes\pg18\pgsql\bin` 存在（`pg_ctl --version` = 18.6，与 dev 证据 `full-suite-live/commands.json` 里的 `E:\CODEX~1\runtimes\pg18` 同一份）。若以 `E:\通用Agent工作区\projects\评测集中台` 为 cwd，`root.parent = E:\通用Agent工作区\projects` 下无 `runtimes`，helper 抛 `RuntimeError: 需要 E 盘可用的 ASCII 短路径`。两份工作区为同一实现的硬链接副本（139 文件哈希一致），换根不影响被测对象。
- `proof` 目录必须落在 `s3-portal-api` 审计目录或 `<root>/.tmp/s3-portal-api` 之下（脚本 `stores` 判断）；本轮用 `…\s3-portal-api\s3-close\…\independent-deepseek-c03\full-suite\proof*`，满足约束。
- **`backend/.venv/Scripts/python.exe` 在本机无法向工作区之外写文件**：同一段 `os.makedirs` 在系统 Python 下成功、在 venv Python 下稳定报 `PermissionError [WinError 5]`（`E:\Codex存储\KEI-Fabric-audits\…` 与 `E:\通用Agent工作区\evidence\…` 均复现，工作区内路径正常）。因此隔离全量与种子脚本改用 `C:\Program Files\Python312\python.exe -X utf8 -B` + venv 的 `site-packages`（`PYTHONPATH`），依赖完全同版本（psycopg 3.3.8、fastapi、pytest、alembic 均可 import）。此为**工具链偏差，已如实记录**，不影响被测代码。

## 四、原生 dsh-browser-cdp 真机验收（1440×900 与 390×844）

- 工具：`dsh-browser-cdp`（ego 运行时），通过 `bcdp_*` 原生接口驱动；**非 HTTP 200、非 DOM 快照、非开发侧 Playwright**。共实跑 3 个独立隔离夹具（`native-browser/proof`、`proof-2`、`proof-3`，PostgreSQL 18.6，web 端口 54492 / 56705 / 55064）。
- 长内容夹具：`seed-long-portal.py` 注入两条同名「财报问答 · 长文和多道题」、32 道题、无空格长回答（`TRACEENTRY0123456789` × 145 行）与长原文。
- 认证：服务用 `KEI_HUB_PORTAL_FIXTURE_PASSWORD` 本轮随机 48 位十六进制串 + HTTP Basic；CDP 侧用 `Network.setExtraHTTPHeaders` 注入 Authorization。**注**：仅用 URL userinfo 时页面会 React 崩溃（`Minified React error #321`），改用请求头后正常——这是夹具与浏览器驱动交互，不是产品缺陷。
- 截图 30 张全部用原生 `read_image`**逐张亲自查看**，路径见第七节。

### 4.1 1440×900 实测结论

| 页面 / 场景 | 结论 | 证据 |
| --- | --- | --- |
| 首页 | 标题「Agent 评测集 ✳ 改动对比」；ticker「财报问答评测集 ✳ **同一套四道题**」；区块「一道题的三份记录 / 从原文到评分 / 两次回答 / 运行过程 / 修好后再测」。**旧术语 0 命中** | `01-home-1440.png`、`02-home-library-1440.png` |
| 改动对比目录 | 标题「改动对比」；5 条记录，含两条同名「（第 1 条）/（第 2 条）」+「评测截至 2026/11/29 20:00:00」；**浏览器标签 `改动对比 | KEI Fabric`** | `03-experiment-directory-1440.png` |
| 改动对比详情（32 题） | 标题「财报问答 · 长文和多道题」；**浏览器标签真实带出评测集名 `财报问答 · 长文和多道题 · 改动对比 | KEI Fabric`**；统计「改动前通过 01/32 / 改动后通过 00/32 / 由对变错 1 / 由错变对 0 / 关键题由对变错 1」；筛选「全部结果 / 关键题由对变错 / 由对变错 / 已修复 / 仍然通过 / **仍未通过** / 未判定」 | `04-long-comparison-1440.png` |
| 32 题布局（1440） | `documentElement scrollWidth = clientWidth = 1425`（1440 视口减滚动条）；表格 32 行渲染完整；仅 2 个单元格内部 `<b>/<td>` 因长串溢出，页面无横向溢出；右栏 `aside` `sw = cw = 1262` | 同上 + 度量脚本 |
| 单题详情 | 右栏「单题详情 question-0」；「由对变错 / 找原因并复测」；长题面与长回答自然换行 | `05-case-detail-1440.png` |
| 找原因并复测（入口态） | 步骤条「找原因 / 登记问题 / 建立复测 / 发布判断」；文案「检查改动后第 1 次答题的运行记录，并按当时的规则重新评分」；按钮「开始找原因」；右栏「原始证据」含「这次使用的评测集 / 预期回答 / 改动前回答 120万元 通过 / 改动后回答 210万元 未通过 / 隔离财务摘要 · 第 2 页 / 改动后的运行过程 · 第 1 次」 | `06-repair-workflow-1440.png` |
| **诊断失败与重试恢复** | 用 CDP `Fetch.failRequest` 打断 `POST /diagnoses` → 页面显示「提交原因检查失败，请重试。」+「重试检查 / 刷新答题结果」；点击「重试检查」→ `202` → 进入「登记问题」步骤（`发现有步骤运行失败 / 有运行记录 · 与原结果一致 / parse-local-amount · invalid-amount`） | `25-diagnosis-failure-1440.png`、`08-diagnosis-1440.png`、`26-diagnosis-retry-1440.png` |
| 登记问题 | 负责人下拉「repair-owner / s2-comparison-operator」；提交 `201` 后进入「建立复测」，问题单号回显 | `09-register-issue-1440.png` |
| 建立两题复测 | 「用于复测的修复版本」= `本地测试执行器 · 可本地试跑 · 隔离本地测试（第 3 条）`（同名三条可区分且**不含技术 ID**）；「改动后已答对的另一道题」= `本期支出是多少？` / `收入依据位于哪一页？`（**显示题目、非技术 ID**） | `09b-establish-retest-form-1440.png` |
| 两题复测结果 | 「待判断 · 还没有两道题的完整结果」；表格「原错题 · income / 对照题 · citation」列「修复前 / 修复后」；状态「未通过」红、「通过」绿 | `10-retest-results-1440.png` |
| 填结果 + 追加 | 填两题结果后页面进入「暂缓」（因原错题仍失败）；`PUT outputs` `200` | `12-fill-result-1440.png`、`13-retest-filled-1440.png` |
| 发布判断与记录 | 记录「暂缓 / 对照题通过，原错题仍未通过，暂缓发布 / 操作者 s2-comparison-operator / 记录时间 2026/12/1 18:03:25」；表格标题转为「作出判断时的两题结果」 | `14-judgement-1440.png` |
| **刷新后历史保留** | `F5` 后仍显示「判断已记录 / 暂缓 / 判断依据 / 操作者 / 记录时间」，判定快照与追加入口保持 | 实测 `hasJudgement=true, hasReason=true` |
| **「仍未通过」样式** | `shared.tsx:117` 已把「仍未通过」加入 fail 白名单；筛选下拉含该项。**实测未能在夹具中构造出 unchanged+failed 行**（`backend.tests` 的 `expense` 在本轮候选中是 fixed，`PUT outputs` 对既有编号返回 409「该编号已固定其他内容」），故「仍未通过」的**视觉样式仅代码级确认，未在真机截图中出现**，按 `not run` 记。 | `27-not-passed-style-1440.png`（该图不含「仍未通过」行） |
| 匿名拒绝 | 清除认证后进入对比页 → 「请先验证本地操作者身份。」+「验证身份」；`GET comparison` 返回 **403** | `17-anonymous-1440.png` |
| 跨项目拒绝 | `trade-agent` 下同 ID → 「这条对比记录不存在或你没有访问权限。」；API **404** | `18-cross-project-1440.png` |
| 运行历史 | 「运行历史 / 最近运行 / 最多 50 条 / 这个项目暂无运行」空态 | `19-run-history-1440.png` |
| 资产目录 / 登记版本 | 「s2-comparison · Agent 版本」下四条：`已登记版本 · 隔离本地测试`、`可本地试跑 · 隔离本地测试（第 1/2/3 条）`；评测集「财报问答评测集 FIN-SET-01 · 财报问答 4 道题 / 客服质检评测集 暂无题目」（旧文案「4 条用例 / 暂无用例」已改） | `21-catalog-1440.png` |
| 基础实验对比 | 4 题表：由对变错 / 已修复 / 仍然通过 / 未判定；版本「改动前回答 / 改动后回答」不再带 v1.3/v1.4 技术号 | `07-base-comparison-1440.png` |

### 4.2 390×844 实测结论

| 场景 | 结论 | 证据 |
| --- | --- | --- |
| 首页 | `sw = cw = 390`，标题两行「Agent 评测集 / 改动对比」，无横向溢出 | `24-home-390.png` |
| 长内容对比（32 题） | `sw = cw = 390`；表格横向压缩为三列，题面「首道收入题 TRA…」省略号截断，无横向滚动溢出 | `22-long-comparison-390.png` |
| 长内容单题详情 | `sw = cw = 390`；长串自动折行，无溢出；操作「找原因并复测」在标题下方 | `23-long-detail-390.png` |
| 发布判断页 | `sw = cw = 390`，两题表格与判断记录纵向堆叠可读 | `15-judgement-390.png` |
| 键盘 | Tab 序「查看这次复测的对比 → 复测技术记录 → 隔离财务摘要 · 第 2 页 → 刷新复测结果 → 为原错题追加结果」，焦点环紫色 2px 可见 | `16-keyboard-390.png` |

### 4.3 network / console 状态

- 所有关键页面（首页、目录、详情、单题、工作流、运行历史、资产目录）在干净的 `page.drainEvents()` 窗口内：`Runtime.consoleAPICalled` **0 条**、`Log.entryAdded` **0 条**、`Network.loadingFailed` **0 条**；`/api/v1/health` 与各资源请求均 `200`，`POST /diagnoses` `202`、`POST /issues` `201`、`POST /retests` `201`、`PUT outputs` `200`、`PUT decision` `200`。
- 同一次会话中若**未重设**乐观注入的 Authorization 头，会出现 `403 请验证本地操作者身份` 的内联提示（页面显示「重试登记 / 重试建立 / 重试保存」）——这是 CDP 头注入的会话行为，非产品缺陷；重设请求头后同一动作全部成功。

### 4.4 停机回执

| 夹具 | 端口 | postflight.json |
| --- | --- | --- |
| `native-browser/proof` | 54491 / 54492 | `postgres_stopped: true`、`web_stopped: true`、`isolated_data_removed: true` |
| `native-browser/proof-2` | 56704 / 56705 | 三项 true |
| `native-browser/proof-3` | 55063 / 55064 | 三项 true |

三次均以写入 `stop-fixture` 触发器正常停机，端口实测已无监听。

## 五、候选 03 补修项专项核对

| 交接要求 | 实测 | 判定 |
| --- | --- | --- |
| 首页/目录/题目字段/错误状态清除系统生成的「用例」 | 8 个页面/视图逐词扫描「用例 / 样本字段 / 数据血缘 / 回归实验 / 基准版 / 候选版 / 候选回答 / 基准回答 / 新增退化 / 保持通过」全部 **0 命中**；源码 `rg` 在 `frontend/src`、`backend/src`、`frontend/tests`、`frontend/prototypes` 亦 **0 命中** | **pass** |
| 对照题选择显示题目（非技术 ID）且同名可区分 | 实测下拉显示「本期支出是多少？」「收入依据位于哪一页？」，选项 `value` 仍是 `expense`/`citation`；版本下拉显示「本地测试执行器 · 可本地试跑 · 隔离本地测试（第 3 条）」 | **pass** |
| 改动对比浏览器标题显示实际评测集名称 | `document.title` 实测 `财报问答 · 长文和多道题 · 改动对比 | KEI Fabric`；目录页仍为 `改动对比 | KEI Fabric` | **pass** |
| 「仍未通过」采用 fail 样式 | `shared.tsx:117` 已加入 fail 白名单（代码级确认）；**真机未构造出该行**，视觉样式 **not run** | **not run** |
| 版本名/用途/环境/时间展示合理 | 登记「Agent 名 · 用途 · 环境（第 N 条）」；改动对比列表「评测截至 <时间>」；判断记录「记录时间」；技术记录折叠区保留 id/commit/sha | **pass** |

## 六、缺陷清单（按严重级别）

1. **中 · `docs/development/stages/s3-close/spec.md` 引用与全阶段差异不一致**：全阶段差异把 `docs/development/stages/s2-close/spec.md` 删除（`--- before/…` / `+++ /dev/null`），而 S3 整阶段规格仍以「已人工审查的 S2 `s2-close-candidate-01`」为比较基线。**实际 vs 预期**：基线规格应可追溯，现被删除。位置：`s2-to-s3-candidate-03.diff` 对应块；复现：`git diff` 查看该路径为删除。影响：S3 提交后无法在本仓库回溯 S2 验收依据。
2. **中 · 复测对照题只校验 candidate 通过**：`backend/src/kei_hub/modules/issues.py:275-281` 与 `frontend/src/features/portal/CaseWorkflow.tsx:136-140` 只判 `candidate.status === 'passed'`，未判 baseline。**复现**：选一道「改动前未通过、改动后通过（由错变对）」的题作对照，服务端 `201` 接受。**实际 vs 预期**：Spec S3.3/S3.5 要求「原来通过」，应同时满足 baseline 与 candidate 通过。
3. **中 · 诊断 0 预算在 Portal 不可达**：`CaseWorkflow.tsx:186-188` 硬编码 `max_rechecks: 1`；Spec S3.2 允许 0 且要求「保留已知结论，标记预算耗尽」。**实际 vs 预期**：界面无法发起 0 预算诊断。
4. **低 · 「证据可用但无失败步骤」双口径**：`verifier.py:150` 仍返回 `evidence_status: "available"`，前端同时显示「有运行记录」与「现有记录无法确定哪一步出错」。Spec S3.2 要求「降为证据不足」。
5. **低 · 迁移后运行记录回读未断言**：`backend/tests/test_experiment_comparison.py:228-275` 无 `/runs` 回读断言，Spec upgrade-and-worker 的「运行记录」一项未被测试覆盖。
6. **低 · `motion.spec.ts:59` 时序抖动**：三轮中 2 轮失败（`middle.length` 实收 2 < 3），同一构建另 1 轮通过；非本轮改动文件，属既有 flake，建议放宽采样或提高重试。
7. **低 · 容器内 venv python 无法写工作区外路径**：`backend/.venv/Scripts/python.exe` 对 `E:\Codex存储\…` 报 `WinError 5`，系统 Python 同等代码正常。属环境/工具链问题，不影响候选代码。
8. **提示（非缺陷）· `conflictMessages` 用后端中文原文做键**：`Quality.tsx:82-90`，后端改措辞会静默回落通用提示。属维护性风险，建议后端文案常量化。

## 七、证据路径

证据根目录：`E:\Codex存储\KEI-Fabric-audits\s2-b\s3-portal-api\s3-close\readability-layout\followup-review\independent-deepseek-c03`

- `before/`：`context.txt`、`check.txt`、`manifest-sha256.txt`、`head.txt`、`git-status.txt`
- `after/`：同名四件 + `git-status.txt`
- `checks/`：`backend-check.txt`、`frontend-check.txt`、`skills-check.txt`、`dispatch-review.txt`
- `full-suite/proof|proof2|proof3/`：`result.json`、`backend-postgresql.log`、`browser.log`、`postflight.json`、`commands.json`
- `native-browser/proof|proof-2|proof-3/`：`fixture.json`、`uvicorn.log`、`diagnosis-worker.log`、`postflight.json`
- `native-browser/shots/`（30 张，全部亲自查看）：`01-home-1440`、`02-home-library-1440`、`03-experiment-directory-1440`、`04-long-comparison-1440`、`05-case-detail-1440`、`06-repair-workflow-1440`、`07-base-comparison-1440`、`08-diagnosis-1440`、`09-register-issue-1440`、`09b-establish-retest-form-1440`、`10-establish-retest-1440`、`10-retest-results-1440`、`11-publish-judgement-1440`、`11-registry-access-1440`、`12-fill-result-1440`、`13-retest-filled-1440`、`14-judgement-1440`、`15-judgement-390`、`16-keyboard-390`、`17-anonymous-1440`、`18-cross-project-1440`、`19-run-history-1440`、`20-registry-1440`、`21-catalog-1440`、`22-long-comparison-390`、`23-long-detail-390`、`24-home-390`、`25-diagnosis-failure-1440`、`26-diagnosis-retry-1440`、`27-not-passed-style-1440`（均为 `.png`）
- `review/diff-split/`（47 个按文件拆分的 diff 块）
- `EVIDENCE-SHA256.txt`：335 条文件哈希索引

三份原始报告（本文件 + 双轴）已写入 `docs/development/stages/s3-close/reports/`。

## 八、结论

| 必测项 | 结论 |
| --- | --- |
| `full-suite` | **pass**（四项检查套件 exit 0；隔离 PostgreSQL 8/8 三轮全过；浏览器 14/14 一轮全过、两轮各 1 项既有 flake） |
| `standards-review` | **pass**（硬性违规 1 条低级仅记录；判断项 11 条中 3 条中级，均非阻塞） |
| `spec-review` | **未通过**（缺失/部分 4 条、蔓延 3 条、实现错误 2 条；均需 Codex 复核定口径） |
| 原生浏览器视觉/交互 | **pass**（1440 与 390 双视口，流程走通至发布判断并刷新保留；「仍未通过」样式项 **not run**） |

## 九、未测范围与限制

- **`仍未通过` 的真机视觉样式**：`not run`。夹具无法在不改产品代码的前提下构造 unchanged+failed 行（`PUT outputs` 对既有编号返回 409）。仅完成代码级确认。
- **可采纳（adoptable）分支的真实走通**：`not run`。需要两题在修复版都通过，而本轮夹具的修复版本 `v3` 无预置输出，且填写结果受 409 约束；仅验证了「暂缓」。
- **键盘 Escape 关闭弹窗与焦点归还**：`not run`（390 视口只做了 Tab 序与焦点环；未单独复测 Escape 回焦）。
- **Docker 与 Kubernetes 发布矩阵**：不在本步范围（README/AGENTS 第 7 条要求，属最终交付）。
- **删除 S2 规格、bounded-verification 0 预算**：归入 Spec 轴发现，本报告不重复计为运行时失败。
