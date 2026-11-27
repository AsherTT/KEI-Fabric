# OpenMetadata 参照的评测资产工作区原型

2026 年 11 月 25 日。用户偏向 OpenMetadata，要求先看与已定首页匹配的可操作原型。 [打开工作区](http://127.0.0.1:8209/) · [从首页进入](http://127.0.0.1:8209/home/) · [E 盘离线入口](<E:/Codex存储/KEI-Fabric-design/openmetadata-portal-prototype-20261125/site/index.html>)

单一资产页保持资产名、所属项目、评测对象、输入资料和最近运行可见。下方提供用例质量、样本字段、数据血缘和运行历史四个视图。资产页的组织方式来自 OpenMetadata 官方资产详情。原型沿用首页纸灰和墨黑、荧光绿任务按钮、原有封面图，中文采用本地 Noto Sans SC 裁切字体，拉丁与数字采用 Geist。 [OpenMetadata 资产详情](https://docs.open-metadata.org/v2.1.x/how-to-guides/data-discovery/details) · [开源仓库](https://github.com/open-metadata/OpenMetadata) · [首页定稿记录](home-portal-decision-20261125.md)

从首页的 Portal 按钮进目录，选择财报问答，查看 FIN-01 的两版回答和第 2 页原文；血缘图可以切换到来源、规则或运行。RUN-1046 提供连接失败和按原输入建重试草稿的演示。对照用例按已定首页使用 FIN-02 支出。项目数据和操作均为本地示例，草稿保留在当前页面内存，刷新会清空。

Edge 开发自检执行了 13 个场景，并补测复测草稿回到原运行。含 1440、1024、768、390、320 像素视口、筛选空态、空项目、来源弹窗、失败重试、键盘返回、减少动效与断网打开。 [截图](<E:/Codex存储/KEI-Fabric-design/openmetadata-portal-prototype-20261125/evidence/quality.png>) · [窄屏证据区](<E:/Codex存储/KEI-Fabric-design/openmetadata-portal-prototype-20261125/evidence/mobile-evidence.png>) · [浏览器结果](<E:/Codex存储/KEI-Fabric-design/openmetadata-portal-prototype-20261125/evidence/browser.json>)

此版等待用户体验反馈。工程候选 S0.1 candidate-02 仍处于 awaiting_glm。
