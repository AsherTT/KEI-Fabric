# S3 候选 04 补证报告（DeepSeek 独立取证）

## 1. 执行身份与环境

| 项 | 值 |
| --- | --- |
| 实际模型 | deepseek-v4.1-flash |
| DSH 会话 | `3eb8549f-5fd5-4f62-8cde-06de4b3aa729`（Orca 终端 `term_3ca60733-704a-4d09-8fa2-5b6d79240393`，派发 `ctx_066381206514`） |
| 角色 | DeepSeek 独立测试工程师，Mode A 单工作区只读补证 |
| 工作区 | `E:\通用Agent工作区\projects\评测集中台`，`dev` @ `e9f9336e28f48e7485baeb99d826cffd80f83c3f` |
| 候选 | `s3-close-candidate-04`，140 项，revision=95 |
| 证据根 | `E:\Codex存储\KEI-Fabric-audits\s2-b\s3-portal-api\s3-close\readability-layout\candidate-04\independent-deepseek-c04-supplement` |
| 写入范围 | 仅本报告；产品代码、测试、脚本、spec.md、state.json 未改，未做任何 Git 写操作 |

本次只做 Codex 复核列出的最后 2 项取证缺口（独立 full-suite 出口、原生 1440×900 桌面画面），未重跑双轴审查与 4 项基础检查。

## 2. 补证项 1：独立 full-suite 出口

命令与派单一致（工作区加载 `scripts/project-env.ps1`，系统 `python -X utf8 -B` 运行 `verify-portal-s3-candidate-04.py`）。第一次调用因 `PYTHONPATH` 用了相对路径、`backend` 子进程工作目录切换后 `No module named pytest` 立即退出，该轮按 `full-suite-pass-attempt0-env-error` 原样保留，不计入实测。改用绝对路径 `PYTHONPATH` 后正式跑了两轮。

| 轮次 | 目录 | PostgreSQL | Playwright | 退出码 | postflight |
| --- | --- | --- | --- | --- | --- |
| 1 | `full-suite-pass` | 8 passed（17.68s） | 14 passed / 1 failed | 1 | 三项 true |
| 2 | `full-suite-pass-2` | 8 passed（17.86s） | 13 passed / 2 failed | 1 | 三项 true |

两轮都没有产出 `result.json`——入口脚本在 `browser.log` 的 Playwright 非零退出处抛出 `CalledProcessError`，`result.json` 的写入在成功路径之后，因此**独立 full-suite 退出码 0 仍未取得**。PG 侧两轮均 8/8 通过，`alembic check` 无新增操作。

### 失败项与定位

- **D-01 仍在（两轮均命中）**：`motion.spec.ts:59` 首个前向切换（`.tabbar a[href$="/schema"]`）只采到 2 个中段帧。本轮 `paper-turn-frames.json` 的中段进度分别为 `0.7401 / 0.8246`（第 1 轮）与 `0.7229 / 0.8122`（第 2 轮），断言在 `middle.length >= 3` 处中止。取样是 `requestAnimationFrame` 循环，帧序列在 0→0.0019 后直接跳到 0.74 左右，说明**首个前向切换确实掉掉了约 0.7 个动画进度区间（约 330ms）的帧**，不是取样阈值问题；同一轮的第二个前向切换采到 75 帧、反向 79 帧，中段帧充足，与开发成功轮（3 / 42 / 43 个中段帧）同形。定位结论：首个推页在页面刚完成字体就绪后的首帧布局/合成上掉帧，属真实掉帧，非采样缺陷。
- **D-02 复现（第 2 轮）**：`case-workflow.spec.ts:23` 在 `case-workflow.spec.ts:167` 的 `getByLabel('实际回答').fill(...)` 处 55s 超时，日志显示目标 `textarea` 处于 `disabled` 随后被卸载，与 Codex 复核记录的「先刷新再关闭前一个编辑器」竞争时序一致。第 1 轮该用例 8.3s 通过。

因此本项结论是：**两轮独立全量均以非零退出，D-01 与 D-02 各有命中**；候选 04 的交审条件「独立 full-suite 退出码 0」在本次补证中未达成，按派单要求最多重试 1 次后如实汇报，未再重试。

## 3. 补证项 2：原生 1440×900 桌面画面

夹具：`verify-portal-s3-candidate-04.py --serve`（目录 `native-1440`，随机 48 位十六进制口令，PG 18.6，web 57735，操作者 `s2-comparison-operator`，项目 `s2-comparison`）。

视口做法：不用 `Emulation.setDeviceMetricsOverride`（会伪造尺寸），改为对真实窗口执行 `Browser.setWindowBounds` 设 `width: 1456, height: 995`，随后每次导航后用页面内实测值校验。

| 截图 | PNG 像素 | `innerWidth` | `innerHeight` | `outerWidth`/`outerHeight` | 布局 |
| --- | --- | --- | --- | --- | --- |
| `desktop-a5-decision-1440.png` | 1440×900 | 1440 | 900 | 1456 / 995 | 左栏判断+快照双题表、右栏原始证据，双栏 |
| `desktop-a6-append-1440.png` | 1440×900 | 1440 | 900 | 1456 / 995 | 左栏「作出判断时的两题结果」+「最新尝试」双表，右栏原始证据 |
| `desktop-a7-reload-1440.png` | 1440×900 | 1440 | 900 | 1456 / 995 | F5 后快照、依据、操作者、最新尝试均不变，双栏 |

三张图逐张 `read_image` 亲自查看：均为 1440 宽桌面双栏布局，**不再出现 485px 单列**；「原始证据」稳定在右栏，而非窄屏时被挤到双表下方。流程按序走完：找原因（202）→ 登记问题（201，问题单 `19cc30ff-f15d-583c-8976-9c59f8d36531`）→ 建立两题复测（201，复测实验 `9cadc840-1d0d-4e27-8f99-b15cad0723e0`）→ 填写两题结果（200）→ 记录判断「暂缓」（200）→ 为原错题追加第 2 次尝试（200，210 万元/尝试 1 → 150 万元/尝试 2）→ F5 重载。快照保持 `210 万元 / 尝试 1 / 未通过`，最新尝试为 `150 万元 / 尝试 2 / 未通过`，判断仍为暂缓，依据与操作者 `s2-comparison-operator`、记录时间 `2026/12/2 01:07:20` 均一致。

### 跨项目权限（补 Codex 复核第 37 行）

同一夹具、同一操作者访问 `/portal/projects/trade-agent/experiments/00000000-0000-4000-8000-000000000004/quality/income`：页面显示「这条对比记录不存在或你没有访问权限。」并给出「重试读取」；对应 `GET /api/v1/projects/trade-agent/experiments/00000000-0000-4000-8000-000000000004/comparison` 返回 **404**，`detail` 为「题本、实验或登记版本不存在或无权访问」。截图 `desktop-cross-project-404-1440.png`（1440×900）。该操作者可在自身项目 `s2-comparison` 下正常写入，跨项目只读也被拒，权限边界与 Playwright 用例的断言一致。

### 停机回执

写入 `native-1440\stop-fixture` 后 `postflight.json`：`postgres_stopped: true`、`web_stopped: true`、`isolated_data_removed: true`，三项均为 true，端口 57734 / 57735 均已释放。

## 4. 后置核对

`./scripts/collaboration.ps1 check` → `passed revision=95; 候选及投影一致；不授予 Git 权限`。清单文件 `docs/development/stages/s3-close/evidence/s3-close-candidate-04.json` 的 SHA-256 实测为 `ca28caeca61c9101e390e7ea19a764a43f3c029e3df1a34c194053135ab9e237`，与冻结值一致，工作区未被本次补证改动。

## 5. 结论与遗留

- 桌面 1440×900 原生取证 **已补齐**：三张关键画面均为真 1440 宽双栏，`innerWidth=1440`、`innerHeight=900`、PNG 1440×900，判断快照 / 追加 / 刷新三项行为与 Codex 复核 #2 的描述一致；跨项目 404 文本与响应码已原生记录。
- 独立 full-suite **仍未取得退出码 0**：PG 两轮 8/8，Playwright 分别 14/15、13/15。D-01（首个前向推页真实掉帧，中段仅 2 帧）与 D-02（追加编辑器竞争时序）均在本次独立复现，未取得同候选一次独立 15/15。按派单上限已重试 1 次，未静默覆盖任何失败日志（`full-suite-pass`、`full-suite-pass-2`、`full-suite-pass-attempt0-env-error` 三份原件均保留）。
- 遗留判断交主控：若要以独立成功轮闭合 D-01，需要先定位首帧掉帧（本轮证据指向真实掉帧而非采样阈值），涉及测试或实现改动即须重新冻结后再派独立验收。

本报告文件 SHA-256 在定稿后按文件实测记录于 worker_done 回执（自引用哈希无法写入正文）。
