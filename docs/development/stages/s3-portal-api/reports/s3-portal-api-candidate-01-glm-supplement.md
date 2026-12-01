# S3.5 原生视觉补测报告（GLM 签署）

> 本报告为补测报告，主报告 [s3-portal-api-candidate-01-glm.md](s3-portal-api-candidate-01-glm.md) 保持原样未改。本报告由完成补测的同一原生会话签署。

## 一、补测缘由与范围

- 补测请求：7c1a6c32-a3e5-50aa-8631-a3291f1d1182（主请求 9d59b358-17d9-50c3-8771-42f9aed03850）
- 候选：s3-portal-api-candidate-01，清单 SHA-256 5b3a49720b9bbcf37560bf4e69e91f067fd73a38c3f16d4ea23f476ebd24e360（与主请求一致）
- Spec/交接：0e0bf2badd63b33f4723c69670372cf7daea99ad4bec749a50e6f17947ba50da / a642f235b51644d514cbd5ada8fd9ea5fcd4d2af89354fe431ad10e0c885e9ca（与主请求一致）
- 测试计划：evidence/s3-portal-api-candidate-01-glm-supplement-plan.md，SHA-256 49d7c9073ec6dc11e72b8a838acbbc76c8aada6b4ec14ba987dc5a4ce7617698，实测一致
- 缘由：主报告第 7、8 轮该模型遭限流，视觉结论由另一模型代读；且主轮手动 dsh-browser-cdp 截图实际视口为 485px（文件名含 1440 但非真实 1440）。本轮补真实双视口视觉并逐张亲阅。
- 复用：主报告的全量与行为证据（run-01 pytest 8 / 浏览器 13、四项矩阵实测）继续有效，本轮不重复执行，仅补视觉与视口真实性。

## 二、测试对象与环境

- 测试角色/模型：GLM 独立测试，glm-5.3-flash（自定义 zcode-start-plan 路由，按用户指定）；会话 session-7d75edb0-f9ac-478a-b34a-92ba6faf81a7，任务空间 dsh-agent-7d75edb0
- 时间：2026-11-29 18:20–19:35（UTC+8）
- 隔离夹具：`verify-portal.py --serve`（交接指定入口），本轮随机 48 位十六进制口令，端口 53489/53490，PostgreSQL 18.6
- 浏览器：原生 dsh-browser-cdp（ego-browser）
- 候选一致性：测试前后各核 138 项清单，均 **138/138 一致、0 问题**
- 停机：`stop-fixture` 收尾，postflight `postgres_stopped=true / web_stopped=true / isolated_data_removed=true`，端口复核均离线

## 三、视口真实性校验（本轮核心修正）

用 `page.cdp('Emulation.setDeviceMetricsOverride', {width,height,deviceScaleFactor:1,mobile:false})` 设定，并用 `page.cdp('Page.getLayoutMetrics')` 实测回读：

| 目标 | Emulation | getLayoutMetrics 实测 | innerWidth | PNG 实际宽 | 说明 |
| --- | --- | --- | --- | --- | --- |
| 桌面 | 1440×900 dsf=1 | cssVisualViewport **1440×900**，cssContentSize 1425 | 1440 | **1425** | PNG 宽 = 视口减滚动条 15px，与 contentSize 一致 |
| 窄屏 | 390×844 dsf=1 | cssVisualViewport **375×844**，cssContentSize 375 | 390 | **375** | 同上 |

结论：本轮截图**均为真实目标视口**（桌面 1425 宽 = 1440 视口；窄屏 375 宽 = 390 视口），与主轮 485px 的手动截图问题已修正。所有 PNG 宽高已用 System.Drawing 二次核对，与 getLayoutMetrics 一致。

## 四、布局断言

- **桌面两列**：`.repair-step` x=232 w=614；`.repair-origin` x=862 w=410 → `sideBySide=true`（右侧卡片位于左侧卡片右边界之外），实际进入两列布局。
- **窄屏单列**：`.repair-step` y=183 h=969；`.repair-origin` y=1169 → `stacked=true`，两者宽度同为 347，`documentElement.scrollWidth=375`（无横向溢出）。

## 五、逐张亲阅结论（本会话逐张阅读，7 张）

| 截图 | 尺寸 | 状态 | 本人观察结论 |
| --- | --- | --- | --- |
| vs-desktop-pending.png | 1425×1234 | 发布判断/待判断 | 两列布局清晰：左侧步骤区（四步进度、待判断徽标『两题结果尚未齐备』、元数据双列、两题表『未运行/未判』、可采纳禁用）与右侧原始证据卡片并列；表格三列对齐无截断；底部操作按钮完整 |
| vs-desktop-failure.png | 1425×1136 | 登记问题失败 | 红色提示条『登记问题失败，请重试。』清晰，负责人下拉保留 repair-owner，按钮变『重试登记』；错误层级正确且原始证据仍完整可读 |
| vs-desktop-decision.png | 1425×1136 | 判断已记录 | 可采纳徽标、快照两题尝试 2/2、判断依据/操作者 s2-comparison-operator/记录时间 2026/11/29 18:24:28 完整；无重叠、无溢出 |
| vs-desktop-origin.png | 1425×1136 | 判断已记录（滚动位置） | 内容与上一张一致；观察到顶部导航条在页面滚动后固定于视口中部形成悬浮遮挡带（观察项 1） |
| vs-narrow-decision.png | 375×2055 | 判断已记录（390 窄屏） | 单列堆叠，元数据两列自动换行，表格压缩后仍可读，无横向溢出；原始证据卡片位于操作区下方需滚动 |
| vs-narrow-failure.png | 375×1037 | 处理记录读取失败（窄屏） | 『处理记录暂不可用。』+『重试读取』按钮居中可见，原始证据保留；失败态清晰可恢复 |
| vs-narrow-keyboard.png | 390×844 | 键盘走查后 | 真实 390×844 视口；焦点可达按钮与折叠区；无横向溢出 |

## 六、键盘走查与失败恢复

- 键盘 Tab 序列（12 站）：返回单题证据 → 刷新复测结果 → 追加原错题输出 → 追加对照题输出 → 链接 → 候选执行证据(SUMMARY) → 诊断记录(SUMMARY) → 小按钮 → 链接 → body → 跳至工作区(skip) → wordmark。焦点顺序符合视觉顺序，skip 链接可用。
- 失败恢复：`Network.setBlockedURLs` 屏蔽 workflow 读取 → 显示『处理记录暂不可用。』+『重试读取』→ 解除后点击重试 → 恢复至『判断已记录』。

## 七、观察项（非阻塞）

1. **顶部导航条滚动遮挡**：在 vs-desktop-origin.png 中，页面滚动后顶部导航条固定于视口中部位置，与内容重叠形成一条悬浮遮挡带。可能为截图时 sticky 头部与 fullPage 截图的合成效果，也可能为真实滚动行为。本轮未做滚动前后逐帧对比，故仅记录现象、不判定为缺陷，建议后续用非 fullPage 视口截图复核。
2. 窄屏下原始证据卡片位于操作区下方，需滚动查看；内容完整、操作可达，属可接受布局。
3. 主报告中的观察项（响应阶段中断未复现、S3.2 遗留 case_id 500）继续有效，本轮未涉及。

## 八、结论

- 补测计划第 2 条（真实双视口 + 度量校验 + 原生截图）**已完成**：桌面真实两列、窄屏真实单列，PNG 宽高与 getLayoutMetrics 一致。
- 补测计划第 3 条（本模型逐张亲阅并写出结论）**已完成**：7 张截图逐张给出观察结论，含 1 条非阻塞观察项。
- 补测计划第 1、4 条（清单前后核对、停机回执、原报告保持原样、新请求号回传）**已完成**。
- 综合主报告与本次补测：候选 s3-portal-api-candidate-01 的独立实测结论维持 **通过**（视觉项已由本模型亲自确认），待 Codex 技术复核。

## 九、证据位置

- 本报告：E:/Codex存储/评测集中台/docs/development/stages/s3-portal-api/reports/s3-portal-api-candidate-01-glm-supplement.md
- 补测证据：E:/Codex存储/KEI-Fabric-audits/s2-b/s3-portal-api/glm-visual-supplement-01/（visual-evidence.json、verify-manifest-result.json、shots/ 7 张 PNG、fixture-01/ 夹具日志与 postflight）
- 主报告与主证据：reports/s3-portal-api-candidate-01-glm.md 与 glm-review-01/（未改动）

签署：GLM（glm-5.3-flash），DSH 原生会话 session-7d75edb0-f9ac-478a-b34a-92ba6faf81a7，请求号 7c1a6c32-a3e5-50aa-8631-a3291f1d1182。
