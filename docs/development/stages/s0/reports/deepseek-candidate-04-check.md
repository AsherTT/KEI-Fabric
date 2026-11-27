# S0.1 candidate-04 独立实测报告（DeepSeek）

> 依据 [test-report 模板](../../../../collaboration/templates/test-report.md)与[角色与交接](../../../../collaboration/roles-and-workflow.md)。被测对象见[candidate-03 技术复核与 candidate-04 自检](candidate-03-codex-review.md)与[交接](../handoff.md)。只报告本次实际执行的结果。

## 测试对象与计划

- 任务／Spec：[S0.1 Spec](../spec.md)，五项 api / web / browser / collaboration / packaging-config。
- 本候选增量目标（交接原文）："复测新旧回执、预检夹具和安装"——即修复旧版布尔回执查询崩溃、预检夹具临时目录越界、技能安装原地升级。
- 测试角色／实际模型：DeepSeek（deepseek-v4.1-flash），本会话 lead；未参与开发。
- 分支／base／head：`dev` / `7508bae79caf0d2aa9365c60c3cc1a52a6889f0c` / 同左；dirty 22 条。
- 候选与一致性：`docs/development/stages/s0/evidence/candidate-04.json`，SHA-256 `2293d8f047f529331c77f12d1fdce6b1d422401aa371105f9954b83b184145e4`。工作区、E 盘冻结副本（含 `skill-upstream/`）、74 个成员三方一致，测试前中后 `check` 均 `passed revision=8`，**无漂移**。
- 候选增量：与 candidate-03 比对，74 成员中 **4 个变更、0 新增、0 删除**：
  - `scripts/skill-updates/context-handoff/check_hooks.py` — `verify` 兼容布尔与对象两型
  - `scripts/skill-updates/test_handoff_preflight.py` — 夹具改 `dir=` 锚定、`resolve()`、`PYTHONIOENCODING`、10 组回执用例
  - `scripts/skills.py` — 新增 `pinned_previous` 参数，支持从 candidate-03 现场原地升级
  - `docs/collaboration/skills-lock.json` — 新增 `previous_members`，更新 `context-handoff` 哈希
  已逐行读 diff，未见夹带。
- 环境：2026-11-26 02:43–03:05（Asia/Shanghai）；Windows 10.0.19045.6456；Python 3.12.10；Node v24.21.0 / npm 11.19.0；Chrome 158.0.8127.38 / dsh-browser-cdp 1.9.51；DSH 真实继承 `TMPDIR=C:\Users\ADMINI~1\AppData\Local\Temp\dsh-win-bash-…`（8.3 短路径）。

## 执行记录

| 检查项 | 实际命令 | 结果 | 证据 |
| --- | --- | --- | --- |
| api | `pwsh -File scripts/backend.ps1 check`（DSH 正常入口） | pass：Ruff + 后端 3/3 + 协作 34/34 + 预检 10/10 | `...\deepseek-check-candidate-04\logs\api-final.log` |
| api（负路径） | 缺产物实例 8887 / 有产物实例 8687 逐条 curl | 缺产物：`/`、`/portal`、`/portal/overview` 均 503 且 body `{"detail":"前端尚未构建。"}`；有产物：health/root/portal 200，`/api/v1/projects`、`/assets/nope.js`、`/portal/x.js`、`/missing` 全 404 | `...\logs\uvicorn-empty.log` |
| web | `pwsh -File scripts/frontend.ps1 check` | pass：oxlint 0/0、单测 1/1、OpenAPI 一致、tsc + vite build | `...\logs\web-final.log` |
| web（安装） | `npm ci`（159 包）、`uv sync --locked`（27 包） | pass | 会话内 |
| browser | DSH `dsh-browser-cdp` 全流程 | pass | `...\screens\` |
| browser（开发套件） | `frontend.ps1 browser` | 3/3 pass | 会话内 |
| collaboration | context / check / skills（43 技能 719 文件）/ 预检 summary / 交接运行器 24 / 可移植性 1 | 全部 pass | `...\logs\collaboration-final.log` |
| packaging-config | `docker compose config`、`kubectl kustomize` | pass；Docker Engine 不可达、无 kube context（S5 门禁） | `...\logs\packaging-final.log` |

计数：计划 5，pass 5，fail 0，blocked 0，skipped 0，not run 0。

## 本候选核心：三项修复的独立验证

### 1. 旧版布尔回执（我上一轮报告的缺陷）

| 用例 | 方法 | 结果 |
| --- | --- | --- |
| 修复前确实崩溃 | 用 candidate-03 冻结副本的 `check_hooks.py` 直接跑真实回执 | 对象型回执 `matched=True`；**布尔型回执 `AttributeError: 'bool' object has no attribute 'get'`** |
| 修复后两型均可用 | 新版对 4 个真实历史会话逐条查询 | 全部 exit 0、`result=definitions_match`；三份有后继的回执 `matched_successor_receipt=true`，parked 会话正确为 `false` |
| 负路径不被放宽 | 临时工程构造 10 组回执（对象正确/布尔 true/false/1/"true"/缺字段/错 request/错 source/错 target/对象 session 不符） | **10/10 符合预期**，非 bool 的 1 与 "true" 均判 false，未出现"一律通过"的放宽 |

### 2. 预检夹具临时目录

| 用例 | 方法 | 结果 |
| --- | --- | --- |
| DSH 继承 8.3 TMPDIR 下直接运行 | `python scripts/skill-updates/test_handoff_preflight.py`（不经 project-env） | **10/10 通过**（candidate-03 同条件为 6 失败 + 2 错误） |
| 夹具确实落在 E 盘 | 检查 `.tmp/handoff-preflight-tests` 与 C 盘 DSH 临时目录 | 夹具目录在 E 盘项目内；C 盘目录无新增 pytest 条目 |
| 目录联接（路径别名）下 | `TMPDIR/TEMP/TMP` 指向 junction | 10/10 通过 |
| 无 UTF-8 环境变量 | `env -u PYTHONUTF8 -u PYTHONIOENCODING -u LANG -u LC_ALL` 直接运行 | 10/10 通过（candidate-03 同条件 6 失败 + 2 错误） |

### 3. 技能安装

| 用例 | 方法 | 结果 |
| --- | --- | --- |
| 固定源可信 | 校验 E 盘 `candidate-04/skill-upstream` | 44 成员，`context-handoff` 与 `upstream_members` 完全一致（7 文件 / 49748 字节） |
| 全新恢复 | 从固定源 + 本地增量重建 | 719 文件全部与 `members` 一致 |
| 原地升级 | 精确构造 candidate-03 安装态（旧 `check_hooks.py` + 新 SKILL 段），再 install | 旧态哈希 == `previous_members`；升级后 == `members` |
| `pinned_previous` 必要性 | 同一 candidate-03 现场但不传 `pinned_previous` | 正确拒绝并保留原件，说明不是放宽校验 |
| 幂等 | 已一致时重复 install | 文件未改动，mtime 不变 |
| 本地改动保护 | 手改 SKILL.md 后 install | 拒绝，文件未变 |
| 已安装副本与源一致 | 比对 `check_hooks.py` | SHA-256 均 `d1bb540a…c0e6` |

### 4. GPT 复核声称的 KEICurator 漂移（核对结论）

复核称"KEICurator 当前的本地副本与原固定来源存在差异"。我独立核对：**成立**。KEICurator 的 `context-handoff` 为 7 文件 / 49662 字节 / `dc9a8e4e…`，与锁中 upstream 的 7 文件 / 49748 字节 / `57972940…` 不同。E 盘保存的固定源则与 upstream 完全一致，可用于全新恢复。

## DSH 浏览器测试

- 插件 `dsh-browser-cdp` 1.9.51 / Chrome 158.0.8127.38；入口 `http://127.0.0.1:8687`（独立端口）。

| 场景 | 预期 | 实际 | 证据 |
| --- | --- | --- | --- |
| 首页 1440 | 固定示例、3/4 对 3/4、默认展开、零 API 请求 | 一致；0 条 `/api/` 请求 | `screens/home-1440.png` |
| 首页筛选 | 退化 1 / 修复"本期支出" / 全部 4 | 一致 | 会话内断言 |
| 首页 console | 无错误 | 独立重跑 3 次均为 0；此前一次统计到 1 条，重跑无法复现（属残留事件，与 GPT 复核记录一致） | 会话内 |
| Portal 连接 | 200 + "已连接 · kei-fabric" | 一致，仅 1 次 health 请求 | `screens/portal-1440-connected.png` |
| Portal 失败恢复 | 失败文案 + "重试连接" → 恢复 | 一致 | `screens/portal-1440-error.png`、`portal-1440-recovered.png` |
| 深链接刷新 | reload 后仍已连接 | 一致 | 会话内 |
| 390 / 320 | 无横向溢出、菜单 aria 翻转 | scrollWidth=innerWidth；false→true→false | `screens/home-390.png`、`portal-390-open.png`、`portal-320.png` |
| 键盘 | 焦点环可见 | 3px solid | 会话内 |

- 已亲自查看：`home-1440`、`portal-1440-connected`、`portal-1440-error`、`portal-390-open`、`home-390`、`portal-320`。视觉与 candidate-03 一致（本候选未改 UI）。
- 沿用非阻塞观察：390px 下"切换导航"命中区 20×20px。

## 结论与交接

- 五项必测：**全部通过**。
- 本候选三项修复目标：**均独立复现并验证通过**。旧布尔回执从 `AttributeError/unknown` 变为正常关联；预检夹具在 DSH 继承短路径、目录联接、无 UTF-8 变量三种条件下均稳定；技能安装四类路径（全新/升级/幂等/本地改动）全部正确。
- 修复未放宽校验：负路径 10 组全部按预期判定，`pinned_previous` 只在严格等于上一候选哈希时才被接受。
- 未在本轮范围：S0 大阶段全量矩阵、Standards/Spec 双轴审查、Docker/K8s 实跑（S5）。
- 证据：`E:\Codex存储\KEI-Fabric-audits\s0\deepseek-check-candidate-04\`（含 `EVIDENCE-SHA256.txt`）。
- 下一角色：GPT 按门禁推进 S0 收口。

## 门禁与记录边界

`state.json` 仍为 `tester_family: glm`、`replacement_authorization: null`，`receipt_check`/`identity_check` 需可引用的替代授权文件与 `human_reviewed` 身份证据。本报告未修改状态文件，`test.status` 仍 `not run`，`check` 仍 `passed revision=8`。
