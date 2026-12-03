# S4.0a 候选 01 独立验收报告

**裁定：NEED_FIX。** 后端全量 **23/23**、前端单元 **2/2**、Playwright **21/21**、迁移往返与 OpenAPI 一致性全部通过。诊断提交者未持久化，本地操作者禁用状态在 Cookie 与旧 Basic 鉴权之间不一致。两项需在新候选复验。

验收于 2026-12-02 在本机 Orca 独立会话执行。原生派单的 requested/effective 均为 Codex `gpt-6.2-sol` / `ultra`，Dispatch `ctx_ecbfdeda14a0`，证据见 `orca-worker-identity.json`。用户明确指定本轮同族独立验收，开发者为 GPT Astra。按本次派单要求由本人完成 Standards 和 Spec 核对，整号 S4 的跨族独立验收、正式双轴审查和提交前人审另按项目门禁执行。

## 1. 冻结候选与工作空间

- 实际分支 `dev`，HEAD `acf019716ab9ef16172160a7ec6cd8ff19dbb033`，与交接相符。
- 冻结清单 `E:\通用Agent工作区\projects\evidence\s4-0a-candidate-01\manifest.json` 的实际与预期 SHA-256 均为 `d7be329491a75ae220bb21bae0103426d12755fff3cede655903f5dc387060d0`。
- 当前工作树和候选 `source/` 各核对 149 项 SHA-256、字节数和存在状态，均零漂移。实际 Git 候选范围与冻结集合一致。前端测试副本再次核对 62 个构建、测试相关冻结文件，零漂移。规格 SHA-256 为 `630b5a71d2863f0ccbbd1008024f7dc46aadb86f27a5f0b28352eca9fe41d353`，其余输入摘要与构建资源摘要见 `integrity-and-results.json`。
- `collaboration.ps1 context` 和 `collaboration.ps1 check` 各退出 1，均报告 `实现漂移：AGENTS.md`。机器账本 revision 98 的 HEAD 为 `e9f9336e28f48e7485baeb99d826cffd80f83c3f`，仍记录 S3 收尾。候选 01 内 `AGENTS.md` 本次核验相符。本轮依据用户指定的固定清单和已核实派单执行，账本预检维持失败状态。见 `collaboration-context.json`、`collaboration-check.json`。

## 2. 实跑矩阵

证据根目录为 `E:\Codex存储\KEI-Fabric-audits\s4-0a\sol-ultra-c01`。以下路径均相对该目录。Python 命令使用项目虚拟环境并加 `-B`，Node 使用项目已安装的锁定依赖。前端冻结副本独立编译到证据目录内的 `frontend/dist`，Playwright 由独立 Uvicorn 提供该编译产物和同源 API。PostgreSQL 18.6 使用四个一次性本地集群，各监听回环地址。后端全量使用五个独立库，S1-C、S2.1、S2.2 和 S4 测试 DSN 均显式启用。浏览器数据库复用项目内登记和评测 fixture 逻辑，数据与结果为本轮新建。

| 实跑命令 | 退出码 | 结果与原始证据 |
| --- | --- | --- |
| `collaboration.ps1 context`、`collaboration.ps1 check` | 各 1 | 账本预检，见第 1 节 |
| `initdb`、`pg_ctl start` | 各 0，四组 | PostgreSQL 数据与日志在 E 盘，见 `{backend-full,browser-full,browser-visual,browser-checks}/commands.json` 和对应启动日志 |
| `python -B -m alembic upgrade head` | 0 | 空库迁移至 0008，`backend-full/upgrade-head.log` |
| `python -B -m alembic downgrade 0007_issue_retests` | 0 | 0008 回滚至 0007，`backend-full/downgrade-0007.log` |
| `python -B -m alembic upgrade head` | 0 | 重新迁移至 0008，`backend-full/upgrade-head-again.log` |
| `python -B -m alembic check` | 0 | 0 个新迁移操作，`backend-full/alembic-check.log` |
| `python -B -m ruff check src tests migrations` | 0 | 全部通过，`backend-full/ruff.log` |
| `python -B -m pytest -o addopts= -v -ra -o cache_dir=… --junitxml …` | 0 | 23 通过、0 失败、0 错误、0 跳过，含 `test_auth.py` 15 项和 `test_contract.py` 1 项，29.75 秒。见 `backend-full/pytest.log`、`backend-full/pytest.xml` |
| `node node_modules/oxlint/bin/oxlint src tests e2e` | 0 | 0 个错误和警告，`static/oxlint.log` |
| `node node_modules/typescript/bin/tsc --noEmit` | 0 | 0 个类型错误，`static/tsc.log` |
| `node node_modules/vite/bin/vite.js build --outDir dist` | 0 | 生产构建成功，`static/vite-build.log` |
| `npm test` | 0 | 2 通过、0 失败、0 跳过，`static/npm-test.log` |
| `node node_modules/openapi-typescript/bin/cli.js openapi.json -o <证据>/static/generated.ts` | 0 | 生成成功，`static/openapi-types.log` |
| `git diff --no-index --exit-code -- src/api/generated.ts <证据>/static/generated.ts` | 0 | 字节一致，`static/openapi-generated-compare.log`、`integrity-and-results.json` |
| `python -B -c …create_app().openapi()…` | 0 | 解析结果与冻结 `openapi.json` 相等，`static/openapi-live.log`、`integrity-and-results.json` |
| 浏览器全量、截图、后端补充各轮 `python -B -m alembic upgrade head` | 各 0，三组 | `{browser-full,browser-visual,browser-checks}/upgrade-head.log` |
| `node node_modules/@playwright/test/cli.js test --workers=1 --retries=0 --reporter=list,json --output …` | 0 | 既有 15 项加认证 6 项全部通过，0 失败、0 跳过、0 flaky、约 118 秒。见 `browser-full/playwright.log`、`browser-full/playwright.json` |
| `node <证据>/frontend/audit-visual.mjs <证据>/browser-visual` | 0 | 实际 Edge 截图、正常路径 console、注册键盘联动、真实 RTT、`next` 和旧 Basic 浏览器导航。见 `browser-visual/commands.json`、`browser-visual/browser-observations.json` |
| `python -B <证据>/run-checks.py browser checks` | 0 | 补测 HTTPS Cookie、项目边界和诊断写后数据库，按脚本记录观察值。见 `checks-exit.txt`、`browser-checks/audit-observations.json` |
| `pg_ctl -m fast -w stop` | 各 0，四组 | 逐轮 `pg-stop.log`、`postflight.json`，核验见第 6 节 |
| `python -B <证据>/verify-integrity.py`、`git diff --check` | 各 0 | 候选、测试副本与统计核验，`integrity-and-results.json` |

命令参数及退出码逐条保存在各轮 `commands.json`，其中连接凭据未序列化。全量 Playwright 的 Uvicorn 正常启动并由测试运行器清理。`browser-visual` 的 Uvicorn 在采证完成后由审计脚本请求结束，Windows 返回 1，属于已记录的清理退出状态。监听及进程复查见第 6 节。

## 3. Spec 与安全审查

| 规格 | 判定 | 独立核验 |
| --- | --- | --- |
| §2.1 迁移与存储 | 部分通过 | 0008 接续 0007，往返与元数据一致性通过。两表的主键、唯一键、默认角色与检查约束、带时区会话字段、外键与用户索引均符合，诊断主体见 P1-01。 |
| §2.2 密码 KDF 与规则 | 通过 | `modules/auth.py:47–50,89–96,113–141` 使用 scrypt `N=32768,r=8,p=3`、16 字节随机盐和 32 字节派生值，格式含算法与版本、参数、盐及派生值，使用 `hmac.compare_digest`。双盐、好坏密码与弱密码规则实测通过。前端按 Unicode 码点数对齐后端长度规则。该参数组合可在 OWASP 的 scrypt 表中核对。 [OWASP Password Storage Cheat Sheet](https://cheatsheetseries.owasp.org/cheatsheets/Password_Storage_Cheat_Sheet.html) |
| §2.2 会话 token 与 Cookie | 通过 | `modules/auth.py:210–245` 使用 32 字节随机源，只存 SHA-256，固定七天。后端测试逐行比对摘要并检查原 token 未存入行。HTTP 默认、环境变量强制 Secure、HTTPS 自动 Secure 均实测。Cookie 具备 `HttpOnly`、`SameSite=Lax`、`Path=/`。浏览器 `document.cookie` 读不到会话令牌。 |
| §2.2 Register/Login/Me/Logout | 通过 | 邮箱归一化、重复 409、竞争提交 201/409、弱密码 422、有效登录、错误邮箱或密码同为 401、匿名 me 200、退出 204 幂等、Cookie 清除及撤销记录均实测。成功、已测验证错误、鉴权错误及跨源拒绝均核对 `Cache-Control: no-store`。 |
| §2.2 过期、撤销与禁用 | 部分通过 | 普通账号的过期/禁用 Cookie 和撤销实测被拒。Cookie 到期使用数据库时间，`last_seen_at` 更新不延长有效期。已建档的本地操作者状态在 Cookie 与 Basic 分叉，见 P1-02。 |
| §2.3 项目边界与 Cookie 优先 | 通过 | 无成员资格的注册账号确认为 readonly，列表为空。用项目已登记的 fixture 验证项目详情、runs、experiments 以及 diagnoses、issues、retests 资源请求返回 404。Cookie 与另一身份 Basic 同时存在时使用 Cookie 成员资格，既有 workflows 测试同时覆盖已授权资源。 |
| §2.3 旧 Basic 及邮箱别名 | 正常路径通过 | 裸操作者名及 `@kei-fabric.local` 别名均签发同一数据库用户主体并读回既有项目。已测 Basic 后端读取、匿名后台 403、`/registry-access` 303，另由实际 Edge 验证旧入口进入 Portal、建立会话、退出后回到登录入口。禁用组合见 P1-02。 |
| §2.3 留痕主体 | 部分通过 | 冻结浏览器回归对问题单 `opened_by` 和复测判定 `decision.operator` 均断言为登录操作者。诊断路由把主体传入权限检查，诊断写入未保留提交者。见 P1-01。 |
| §3.1 视觉、动画与健康状态 | 通过 | 实看 1440×900 登录/注册截图，厚卡呈斜向排列，主操作舱完整，无重叠。真实 `/health` 七次 RTT 为 4、2、2、2、3、2、2 ms，六根同色深灰，最新亮酸柠，悬停历史柱提亮。受控 503 左卡与右主按钮联动，左右侧重探恢复。跑马灯悬停暂停、减少动效、输入焦点线及密码错误抖动均有源码和浏览器覆盖。健康卡采满七次后按需重测。 |
| §3.1 注册、窄屏与残留 | 通过 | 双向聚焦含 Tab 转移、四段强度、短密码拦截、显示/隐藏、注册成功与再次登录通过。390×844 两页滚动宽度均 390，内容分别高 1361、1576，可纵向滚动到表单。指定原型调试按钮、演示密码及「口令」未出现在生产登录与注册页面。 |
| §3.1 `next` 与直达刷新 | 通过 | 守卫使用 URL 解析、同源检查及根路径/Portal 限定。真实浏览器验证同源 Portal、首页及带查询和锚点回跳，协议相对、外站绝对地址、反斜杠类外站地址均回到目录。直接加载路由、已登录自动回跳和刷新持有会话实测通过。 |
| §3.2 API 和 Portal 状态 | 通过 | 请求同源携带凭据，接口契约与生成类型相符。匿名首页及财报、客服、发布示例可读。Portal 顶栏显示身份、退出后清除项目数据并恢复登录入口，多标签页联动通过。受控 503 产生 1 条浏览器网络诊断，正常路径 0 条 console error/warning、0 条应用异常、0 个非注入 HTTP 4xx/5xx。快速导航另记录 15 个被取消的静态资源请求，新的目标页均成功加载。 |

## 4. Findings

### P0

未发现可确认的 P0。

### P1-01　诊断记录缺少提交者

- **规格** §2.1 `users.subject` 要与诊断留痕衔接，§2.3 要使用真实登录主体，派单要求操作留痕主体一致性。
- **位置** [诊断 API](../../../../../backend/src/kei_hub/api/experiments.py#L228)、[诊断存储定义](../../../../../backend/src/kei_hub/modules/verifier.py#L56)、[诊断写入](../../../../../backend/src/kei_hub/modules/verifier.py#L233)、[写入字段](../../../../../backend/src/kei_hub/modules/verifier.py#L263)、[迁移表定义](../../../../../backend/migrations/versions/0006_evaluation_diagnoses.py#L13)。
- **复现** 在有已冻结退化对照题的隔离项目中，用本地操作者的邮箱别名登录。从 Portal 对该题执行「开始找原因」，读取 API 202 对应的诊断记录及 PostgreSQL `evaluation_diagnoses` 行。用 `browser-checks/audit-observations.json` 对照本轮观察，当前主体为 `s2-comparison-operator`，诊断响应、数据库行与快照都没有提交主体字段。问题单和复测裁定分别保存了主体。
- **影响与验收** 一个项目中存在多个成员时，无法从诊断记录确定谁提交了操作。应持久化服务端认证主体，覆盖新写入及历史记录兼容，避免用当前查看者填充历史记录。

### P1-02　本地操作者的禁用状态各入口不一致

- **规格** 派单要求禁用账号拦截，同时保持既有 Basic 正常路径兼容。
- **位置** [Cookie 会话与本地账号激活判断](../../../../../backend/src/kei_hub/modules/auth.py#L169)、[Basic 鉴权和优先级](../../../../../backend/src/kei_hub/api/projects.py#L107)、[旧入口](../../../../../backend/src/kei_hub/api/projects.py#L139)、[`/auth/me` 的 Basic 分支](../../../../../backend/src/kei_hub/api/auth.py#L141)。
- **证据** 静态路径确定 `local_user()` 和 `session_user()` 检查 `users.is_active`。当映射用户已禁用，`/auth/me` 经过 `local_user()` 后返回未认证。项目路由的 `basic_registry()` 只比对环境变量中的凭据，随后 `require_operator` 直接返回 Registry。旧入口亦继承该 Basic 决策，禁用状态只影响其 Cookie 签发。
- **复验条件** 在隔离环境预先建档同一个本地操作者，核对其启用状态和既有 Basic 成功路径。通过维护端禁用该账号，要求 me、项目 API 与旧入口对该主体给出一致的拒绝语义。普通账号禁用 Cookie 已实跑，当前本地操作者组合结论来自源码审查。
- **影响与验收** 运维禁用已建档本地操作者时，两条认证路径会对同一主体给出不同权限。修复应明确已建档禁用和旧库尚无账号两种状态，前者统一禁用，后者保留规格要求的迁移兼容。

### P2

未发现需单列的 P2。

## 5. 已查阅关键截图

均在 `browser-visual/` 内。

| 状态 | 截图 |
| --- | --- |
| 桌面登录和注册 | `01-login-1440x900.png`、`02-register-1440x900.png` |
| 注册联动 | `03-register-keyboard-focus.png` |
| 注册与登录断连联动 | `04-register-offline-1440x900.png`、`05-login-offline-1440x900.png` |
| 移动端 390×844 首屏与全页 | `06-login-390x844.png`、`06-login-390x844-full.png`、`07-register-390x844.png`、`07-register-390x844-full.png` |
| Portal 已登录与退出 | `08-portal-signed-in-1440x900.png`、`09-portal-signed-out-1440x900.png` |

工具调研已核实 FastAPI 和 Playwright 主仓库近期均活跃，分别有 105,179 和 101,587 Stars（GitHub API 本轮观测）。使用仓库现有认证与 Playwright 依赖开展核验。 [FastAPI 主仓库](https://github.com/fastapi/fastapi) · [Playwright 主仓库](https://github.com/microsoft/playwright)

## 6. 清理与交接

四组一次性 PostgreSQL 已停止，四个数据目录已清理。端口 `61958/61959`、`62088/62089`、`62755/62756`、`63522/63523` 均无监听。核对本轮观察到的 Uvicorn PID 已退出，无匹配本轮指令或临时目录的浏览器或服务进程，保留系统中其他 Edge 实例。证据见 `process-release.json` 及各轮 `postflight.json`。

本工作树的交付写入仅有本报告。冻结的产品源码与测试源码、协作账本、Git HEAD 保持原值。未提交或推送。

