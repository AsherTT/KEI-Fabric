# S4 主业务架构与前端定稿

2026-12-04，用户确认“五步模块目录 B 版，导航与主卡比例校正”作为正式接入的页面基准。原型依次提供准备评测、运行评测、看结果、查原因、验证改进。已有项目目录和登录注册方案 C 继续作为产品入口。选型回执为 Codex 会话 `01a23a30-0fc5-7b50-bccd-30dcb553d8fb` 的用户消息 `msg_01a23cbd-9a63-7fb1-82ab-566b28dedbb5`。

从[定稿压缩包](approved-prototype.zip)解压后可离线打开 HTML。原件含混合换行，用 ZIP 保留用户所确认的字节。HTML 的 SHA-256 为 `9fd525806c16cb502dcfdb55c2602901c2af5a545f0e6216dcc8689fc5860c58`，CSS 为 `444e81e1aa347f52ae2cc92f1f2d7f05d8a56db138135494e4e699d6b3239dfd`。页面中的场景、模型答复和复验结果是本地演示数据。

产品采用按真实运行链路诊断的架构。S4.1 先支持单版本、多项检查的评测计划，再接通真实事件、分项判定、证据与受控复验。沿用 React/TypeScript Portal、FastAPI、PostgreSQL 和独立 Worker；历史 S2/S3 题本、实验摘要与回执继续按原版本读取。详细设计和排期见[定稿档案](<E:/Codex存储/KEI-Fabric-design/20261204-S4前端定稿/定稿与整体开发顺序.md>)。

2026-12-04 01:15，用户在同会话消息 `msg_01a23ce7-4744-7e43-8a22-d83bb1c885e2` 授权先本地提交一版代码，再开始开发准备和派单。本次基线包括 S4.0a–c 的实现、阶段记录与定稿原型。S4.0c 冻结清单摘要为 `41a3c31e9415cd74e1b47b72ca8992ccda19d1a80134230920d8f9dd504aa9a0`，156 项原文件已复算匹配。a/b/c 的历史通过结论见[账号](../s4-0a/reports/s4-0a-candidate-02-sol-ultra-report.md)、[Portal](../s4-0b/reports/s4-0b-candidate-03-sol-ultra-report.md)、[后端加固](../s4-0c/reports/s4-0c-candidate-02-sol-ultra-report.md)。整号 S4 的正式验收与提交前人工审查按项目规则另行执行。
