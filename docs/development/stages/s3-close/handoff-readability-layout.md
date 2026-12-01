# S3 人工审查后的界面修正

用户要求先修界面文案、版本展示和回归实验的卡片布局，再继续后续开发。按现有页面将「回归实现」理解为回归实验。 [用户原话](evidence/user-readability-layout-request.json)

S3 的业务验收仍按[整阶段规格](spec.md)执行。原人审候选 `s3-close-candidate-01` 与独立、技术回执保存在 [revision 89](../../../collaboration/history/revision-89.json)。本次以该候选为实现比较基线，开发候选 `s3-close-candidate-02`。分支 `dev`，HEAD `e9f9336e28f48e7485baeb99d826cffd80f83c3f`，所有产物走 E 盘。

## 本次范围

- 生效的首页与 Portal 面向用户的文字。检查标题、导航、图表和表格列名、状态、错误和空状态、按钮、字段及可访问名称。把「退化」「基准版」「增量版」「候选回答」「基准回答」「关联运行」「全量回归」和同类术语换成描述实际动作或发生了什么的短句。一致使用改动前、改动后和修复后等比较角色。
- 版本显示用人能辨认的用途、名字和必要的时间。同一名字有多条记录时仍能选对。已有技术 ID 继续服务路由、选择、记录绑定和 API；检查页面是否有把技术值当名称露出的地方。保护用户自己填的名称和历史证据。
- 回归实验列表与详情、逐题证据及诊断复测相关卡片。正常和长内容下应明确主次、自然换行，右栏信息多时版面可用。窄屏能按操作顺序阅读，关键操作和文本仍可访问。沿用已确认的 Portal 视觉体系。这是现有工作区的修正。

## 复验

检查旧数据的比较、刷新、原来源读回、权限、错误恢复、发布判断快照和最新尝试。用长答案、无空格长串、长来源、多条记录以及 1440px 和 390px 实跑，保留截图、容器与页面宽度及控制台。检查旧术语和版本号在正常页面里的显示。按 S3 整阶段矩阵完成开发自检。冻结后按该阶段授权派独立实测与审查，核对回传，再交提交前人审。

## 同候选独立验收

候选 `s3-close-candidate-02`，`dev`，HEAD `e9f9336e28f48e7485baeb99d826cffd80f83c3f`，139 项冻结文件，清单 SHA-256 `619f01d60be56c9ff79a94596d124426d32907c60d0a0c67c7dd478ba8a4deb1`。先跑 `scripts/collaboration.ps1 context` 与 `check`。全阶段以已人审的 S2 为基线审查 48 条路径，本轮只改动 23 条前端和浏览器测试路径。复测前后核对清单和范围，按本次请求号产出新证据。 [冻结清单](evidence/s3-close-candidate-02.json) · [S2 到本候选差异](<E:/Codex存储/KEI-Fabric-audits/s2-b/s3-portal-api/s3-close/readability-layout/comparison/s2-to-s3-candidate-02.diff>) · [人审修正差异](<E:/Codex存储/KEI-Fabric-audits/s2-b/s3-portal-api/s3-close/readability-layout/comparison/candidate-01-to-02.diff>) · [规格与范围](<E:/Codex存储/KEI-Fabric-audits/s2-b/s3-portal-api/s3-close/readability-layout/comparison/review-scope.json>)

1. 执行现有 [S3 全量检查与隔离启动命令](handoff.md#s3-整阶段独立验收交接) 的第 2、3 步。使用同一 E 盘 `verify-portal.py`，选本次独有的证据目录并记录命令、原始日志与 `postflight.json`。开发自检实跑 PostgreSQL 18.6 的 8 项和 Edge 的 14 项。前一轮推页检查一度只采到 2 个中段帧，最后一轮保持原断言通过。 [本轮自检证据](<E:/Codex存储/KEI-Fabric-audits/s2-b/s3-portal-api/s3-close/readability-layout/full-suite-03>)
2. 通过 `--serve` 启动同一构建，用 DSH 原生 `dsh-browser-cdp` 在 1440×900 和 390×844 实走首页、登记与运行历史、改动对比、单题详情、找原因并复测。检查改动前后、修复前后等标签，通常界面用名称、用途和时间。同名记录的显示标签能区分，提交仍命中对应键。技术记录仍可展开。检查正常、空态、读写失败与恢复、匿名与跨项目、键盘、刷新、发布判断及追加后保留当时结果。按规格留网络、控制台、截图、截图读回和服务结束证据。
3. 长内容用 [隔离数据脚本](<E:/Codex存储/KEI-Fabric-audits/s2-b/s3-portal-api/s3-close/readability-layout/seed-long-portal.py>)。以现有 `--serve` 生成的 `fixture.json` 为脚本参数，继承本轮夹具口令环境变量，脚本会返回目录、单题详情和复测路径。核对两条同名对比、32 道题、无空格长回答和原文。比较页面和证据区的 `scrollWidth` 与 `clientWidth`。宽屏从证据区用键盘滚动，窄屏检查操作区在前、原始证据在后，抽屉和原文均可完整访问。 [对应浏览器用例](../../../../frontend/tests/browser/experiment-comparison.spec.ts)
4. 依 [项目双轴审查技能](../../../../.agents/skills/code-review/SKILL.md) 运行 Standards 与 Spec。对照本候选的 S2 差异和固定 S3.1 到 S3.5 规格，分别报告真实身份、覆盖和未完成项。全量、原生浏览器及双轴验收各自留证。将报告绑定本次候选 SHA、真实 DSH 轮次和请求号回传 Codex。

文案和布局沿用已确认的 Portal 界面。复用现有原生选择器、弹窗与表格组件，参考了成熟的可访问组件组织方式。 [Radix Primitives](https://github.com/radix-ui/primitives) · [shadcn/ui](https://github.com/shadcn-ui/ui)
