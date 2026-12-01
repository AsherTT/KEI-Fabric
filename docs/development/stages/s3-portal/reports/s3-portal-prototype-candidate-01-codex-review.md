# S3.4 Portal 问题单与修复复测原型技术复核

原型交互、键盘与布局度量证据可采纳。指定 GLM 读图工具真实失败，独立目视项受阻。Codex 已核阅 DSH 原始截图；整步保留待独立验收状态。候选 `s3-portal-prototype-candidate-01`，dev，HEAD `e9f9336e28f48e7485baeb99d826cffd80f83c3f`，清单 SHA-256 `678e76372ba764e290342b5a917ae8daa48099801125d99c9a136579e8c54b22`。工作区与 E 盘冻结副本的 135 个成员逐项一致，原报告 SHA-256 与回传相符。 [原始报告](s3-portal-prototype-candidate-01-glm.md) · [候选复核](<E:/Codex存储/KEI-Fabric-audits/s2-b/s3-portal/codex-review-candidate-01/candidate-and-report.json>)

## 原生执行与回传

请求 `1be36b98-77d6-55c8-8f6b-2ab1f21b8807` 在 `session-7d75edb0-f9ac-478a-b34a-92ba6faf81a7` 原生第 4 轮只进入一次。上海时间 2026-11-29 14:03:13 开始，14:26:11 正常结束，36 条模型响应来源均为 `glm / glm-5.3-flash`，身份以原生记录登记。实际回传由前驱解析到当前 Codex 后继并收到一次。Codex 复核轮次为 `01a225fb-2ca7-7520-967c-3bdf2e248e6e`。 [DSH 原生核对](<E:/Codex存储/KEI-Fabric-audits/s2-b/s3-portal/codex-review-candidate-01/dsh-native-verified.json>) · [Codex 原生收件](<E:/Codex存储/KEI-Fabric-audits/s2-b/s3-portal/codex-review-candidate-01/codex-received.json>)

## 矩阵复核

| 必测 ID | 复核结论 |
| --- | --- |
| prototype-origin | 采纳。原生事件 815 和 822 记录原题及来源、键盘登记、负责人和问题编号回读、空态与恢复。 |
| prototype-retest | 采纳。原生事件 815 和 949 记录选择修复构建及已通过对照题，结果回读同题本、问题单和两题。 |
| prototype-decision | 采纳。原生事件 815 和 935 记录可采纳、暂缓、待判断、不可采纳选项限制、操作者和快照。追加尝试后历史判断仍保留。 |
| prototype-recovery | 键盘、登记失败恢复及布局度量通过。原生事件 829、949 和 977 有焦点、负责人保留和 390px 键盘全流程。事件 970 的 `read_image` 返回该模型未声明图像输入，独立目视受阻。 |

桌面五类场景及 390px 窄屏登记失败恢复到采纳保存有原生执行记录。布局度量为桌面 1440px、窄屏 390px，文档宽度分别为 1425px、375px。桌面场景截图的实际像素宽度为 1249 或 1264，窄屏为 375，采用对应原生度量作为视口证据。核阅的 12 张 DSH 原图覆盖原始证据、跳转焦点、可采纳、空态、登记失败、对照失败与缺测、历史判断及窄屏。关键内容和操作可辨，窄屏通过纵向滚动阅读。截图里的指针和提示属于 DSH 操作标记。临时端口 59562 已关闭。 [行为、布局、截图及网络控制台证据](<E:/Codex存储/KEI-Fabric-audits/s2-b/s3-portal/codex-review-candidate-01/browser-evidence-verified.json>)

## 原报告勘正与未结项

- 报告所引 `hash-verify.log` 文件缺失。原生事件 710、732 和 986 保留三份摘要及前后 135 项核对的实际输出。 [原生命令证据](<E:/Codex存储/KEI-Fabric-audits/s2-b/s3-portal/codex-review-candidate-01/dsh-native-verified.json>)
- 演示场景与视口的覆盖按上述实际执行登记。GLM 如实记录的读图错误决定了独立目视状态。完成独立目视验收，或按用户明确授权登记本阶段的视觉补充方式，才可完成本步验收。用户原型确认后接正式接口。 [项目浏览器验收规则](../../../../collaboration/roles-and-workflow.md#原型和指定浏览器)
- 报告再次列为遗留的未知题号 500 已在 S3.3 实测为 404。相对 S3.3 的差异是原型和三份工作流文档，后端摘要一致。 [S3.3 技术复核](../../s3-retest/reports/s3-retest-candidate-01-codex-review.md)
