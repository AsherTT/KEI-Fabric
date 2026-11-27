# S1.1 s1-a-candidate-01 独立验收报告（DSH 原生会话 · DeepSeek）

请求号 `a5319ae2-dc98-5d52-8f8f-ef76789f7811`。阶段 S1.1，候选 `s1-a-candidate-01`。

## 执行身份与对象

- 实际执行者：DeepSeek，DSH 原生会话 `session-0f697364-9a7c-4d5a-8ef5-bd79d927ae3f`（本会话，`DSH_SESSION_ID` 原生读取）
- 实际模型：`deepseek-v4.1-flash`
- 账本：revision 21，`dev`，HEAD `7508bae79caf0d2aa9365c60c3cc1a52a6889f0c`
- 候选：`docs/development/stages/s1/evidence/s1-a-candidate-01.json`，SHA-256 `ce35b4faf6f8c0071e917bc61034b495d69066a4876763b4e5890a616016c028`，**99 成员**
- 交接：`docs/development/stages/s1/handoff.md`
- 状态：`context` revision=21 通过；`check` `passed revision=21`

**候选三方一致（执行前后各核一次）**

| 核对项 | 执行前 | 执行后 |
| --- | --- | --- |
| 清单 SHA-256 | `ce35b4fa…c028` | `ce35b4fa…c028` |
| 工作区 99 成员 | 无缺失、无哈希不符 | 同 |
| E 盘冻结副本 manifest | 同哈希 | 同哈希 |
| E 盘冻结副本 source | 99 成员逐文件一致 | 同 |
| 候选集合（`candidate_paths`） | 99 == 清单 99 | — |

---

## 五项验收结果

### web — pass

`scripts/frontend.ps1 check` exit 0：oxlint 无警告无错误、示例单测 1/1、openapi-typescript 产物与 `src/api/generated.ts` 一致、`tsc --noEmit` + `vite build` 通过。构建产物含 Geist / KEI-Text-SC 字体与 Home / Portal 分包 CSS。锁文件未变化（`package-lock.json` 与 `uv.lock` 均在 99 成员内且哈希未变）。

### routing — pass

| 路径 | 实际结果 |
| --- | --- |
| `/` | `KEI Fabric · Agent 评测集`，h1「Agent 评测集✳版本回归」 |
| `/portal` | `资产目录`，含左侧 rail |
| `/portal/overview` | `资产目录`（同一视图，保留旧入口） |
| `/portal/finance/quality` | `财报问答评测集 · 用例质量` |
| `/portal/finance/schema` | `财报问答评测集 · 样本字段` |
| `/portal/finance/lineage` | `财报问答评测集 · 数据血缘` |
| `/portal/finance/runs` | `财报问答评测集 · 运行历史` |

- **刷新**：`/portal/finance/quality` reload 后路径、标题、h1 全部保持。
- **前进/后退**：quality → schema（点击 tab）→ `history.back()` 回到 quality → `history.forward()` 回到 schema，路径与标题均正确恢复。
- Portal 入口通向资产目录：首页点击入口后落在 `/portal` 资产目录。

### sample-workflows — pass

| 场景 | 实际结果 |
| --- | --- |
| 首页只读固定示例 | 零 `/api/` 请求、零 console 错误；首页为纯静态样例 |
| 同分回归筛选 | 下拉选择「新增退化」后仅剩 1 行「本期收入 FIN-01」 |
| 单题对照 | 单题证据面板显示基准 120 万元 / 候选 210 万元、判定「新增退化」 |
| 来源快照 | 点击「财务摘要 · 第 2 页」打开对话框，含财务摘要 v1、第 2 页、用例 FIN-01、规则 RULE-01、跳转血缘链接 |
| 运行详情 | `RUN-1046` 显示连接失败、版本 v1.4、执行时间、费用、失败说明 |
| 失败重试 | 「沿用输入重试」打开草稿对话框，输入预填原文 |
| 草稿保存失败 | 勾选「模拟一次保存失败」后保存 → 对话框保持打开、显示"模拟保存失败，输入已保留。"、textarea 仍为输入内容 |
| 草稿成功保存 | 再次保存 → 跳转 `/portal/finance/drafts`，列表出现「候选版连接检查 v1.4」 |
| 无数据资产 | `/portal/service/quality` 显示"这个评测集暂无数据"，含「查看财报问答评测集」动作 |
| 真实健康接口失败与重试 | Fetch 注入失败 → "连接失败，请检查 API 服务后重试。" + 按钮变「重试连接」；恢复后回到"已连接 · kei-fabric" |

截图：`portal-quality-filter`、`portal-source-snapshot`、`portal-run-retry-dialog`、`portal-draft-save-failed`、`portal-drafts-saved`、`portal-empty-service`、`portal-api-failed`、`portal-api-recovered`（已亲看其中 4 张）。

### browser — pass

- 插件 `dsh-browser-cdp` 1.9.51，Chrome 158.0.8127.38，CDP 1.3；入口 `http://127.0.0.1:8511`（独立端口）
- **桌面 1440**：与 [8211 定稿](<E:/Codex存储/KEI-Fabric-audits/design/portal-paper-turn-20261125/preview-recheck-20261126/portal-approved-desktop.png>) 逐项对照——页头（KEI ✳ Fabric / 评测工作区 / 查找评测集 Ctrl K / 首页）、左侧 rail（目录 / 评测集 / 草稿 / 首页）、面包屑、标题「财报问答评测集」、副标题、评测集 v1.0 本地示例、四格元数据、四个 tab、绿色「新建任务」、双 03/04 计分卡、回归用例表、右侧单题证据面板，**版式、配色、字体、封面卡组一致**
- **390 窄屏**：`scrollWidth == innerWidth == 390`，无横向溢出；页面改单列、元数据折为两列、用例表保留四列、单题证据以整屏抽屉呈现，与 [8211 移动定稿](<E:/Codex存储/KEI-Fabric-audits/design/portal-paper-turn-20261125/preview-recheck-20261126/portal-approved-mobile.png>) 一致
- **封面**：10 张 `frontend/public/assets/home/example-01..10.jpg` 与 8211 归档 `site/home/assets/osmo-01..10.jpg` **逐字节 SHA-256 全部一致（10/10）**
- **键盘**：首个 Tab 命中 `a.skip`「跳到工作区」（2px solid 焦点环），Enter 后焦点落到 `#content`；Ctrl+K 打开「查找评测集」对话框（列出财报问答 4 条用例、客服质检暂无用例），Escape 关闭；对话框内 Tab 在焦点元素间循环（关闭按钮 → 在血缘中查看）
- **减少动效**：`prefers-reduced-motion: reduce` 下推页动画帧数为 **0**，路由切换仍正确（`/portal/finance/schema`）
- **console / network**：首页 0 条 API 请求、0 console 错误；Portal 仅 1 次 `/api/v1/health` 200

### motion — pass

| 方向 | 时长 | 中间帧 | 位移 | 最大裁切差 |
| --- | --- | --- | --- | --- |
| 前进（quality → schema） | **470ms**（所有采样帧） | 44 | **1054px** | **0.0001%** |
| 后退（schema → quality） | **470ms** | 40 | **169px** | **0.0001%** |

- 中间帧裁切边界互补：两页可见区域之和与整页宽度的偏差最大 0.0001%，无叠印。
- 中间帧截图：`motion/paper-turn-mid.png`（235ms 处）。
- 减少动效时无动画帧，符合预期。
- 快速切换与封面换层：由开发套件 `motion.spec.ts` 覆盖并通过（12 对切换 + 7 次快速切换，换层帧最大投影面积比 0.000000），本轮独立复跑该套件 8/8 通过。

---

## 观察（非阻塞）

1. **协作套件首跑一次失败**。`backend.ps1 check` 第一次运行在 `test_projection_drift_and_recovery` 失败（`check` 返回 1 而非 0）。随后 8 次复跑全部通过：2 次隔离单测、5 次完整协作套件、3 次完整 backend check。首跑日志保留为 `logs/api-first-failure.log`。判定为**偶发不稳定**，未能稳定复现，但按实记录。若后续再出现，建议排查 `render --write` 与 `check` 之间的状态投影写入时序。

2. **390px 深链接页一次 Escape 未关闭抽屉**。在 `/portal/finance/quality/FIN-01` 上点击证据按钮后按 Escape，一次未关闭；随后 8 次复跑（4 次 390 + 2 次 1440 + 2 次列表页）全部正常关闭，其中 1440 同页也正常。判定为一次性现象，未列为缺陷，但保留记录。

---

## 结论

- S1-A 五项（web / routing / sample-workflows / browser / motion）在 `s1-a-candidate-01` 上 **全部通过**。
- 候选 99 成员执行前后各核一次，无漂移；`check` 恒为 `passed revision=21`。
- 8211 定稿对照：桌面版式、窄屏布局、封面图版均一致；封面 10 张逐字节相同。
- 两处非阻塞观察已如实记录。

## 证据

归档目录 `E:\Codex存储\KEI-Fabric-audits\s1-a\independent-candidate-01\`：

- `logs/`：`web.log`、`api.log`、`api-first-failure.log`、`api-rerun1.log`、`api-rerun2.log`、`api-stability.log`、`browser-suite.log`、`collaboration-stability.log`、`candidate-pre.log`、`candidate-post.log`、`uvicorn.log`
- `screens/`：`home-1440-final.png`、`portal-1440-final.png`、`portal-390-final.png`、`portal-quality-filter.png`、`portal-source-snapshot.png`、`portal-run-retry-dialog.png`、`portal-draft-save-failed.png`、`portal-drafts-saved.png`、`portal-empty-service.png`、`portal-api-failed.png`、`portal-api-recovered.png`、`portal-390-drawer.png`、`portal-finance-quality.png` 等
- `motion/`：`paper-turn-mid.png`
- `EVIDENCE-SHA256.txt`（29 份产物哈希）

检查点：`.tmp/review-checkpoints/cp-s11-01.md`、`cp-s11-02.md`（均经 `agent.mjs checkpoint` 返回 `DSH_CHECKPOINT`）。

## 写入边界

本轮写入仅限本报告与上述 E 盘证据目录。`state.json`、候选文件、交接文档均未修改；`check` 复跑仍 `passed revision=21`，工作区仍 22 条，S1.1 任务保持 `awaiting_glm`。阶段提升由 Codex 核对报告后处理。
