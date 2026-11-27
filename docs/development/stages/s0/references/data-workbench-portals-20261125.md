# 数据中台 Portal 原站核查

2026 年 11 月 25 日。用户要求继续找真正类似数据中台的 Portal。本次以 KEICurator 已定的资产库、来源接入、加工质量和版本核对为基准。推荐先看 DataWorks 质量运行表、DataHub 可操作的资产工作区。Awwwards 历史线索中，Oracle 的作业工作台、Cloudera 的资产治理与 KEI 业务相近。 [工作区原图](http://127.0.0.1:8208/) · [离线打开](<E:/Codex存储/KEI-Fabric-design/data-workbench-fit-20261125/site/index.html>) · [已定的自家数据中台](<E:/Codex存储/KEICurator/docs/design/direction-approved.md>)

## 阿里云 DataWorks

和 KEI 最接近的一屏是「数据质量 → 质量运维 → 运行记录」。左边按数据源定位，顶部选时间、质量结果和处置状态，每条规则看到校验结果、结束时间、关联表和详情。目录里还可以沿数据表或字段查看血缘。 对评测台，可将同一位置的字段换成用例、Agent 版本、判定和证据入口。中文长名称留给首列，状态和时间固定成列。

官方手册和原图。账户内操作需登录；血缘功能还涉及版本权限。此次检索未核实 DataWorks 在 Awwwards 的同产品收录。 [质量运行记录](https://help.aliyun.com/zh/dataworks/user-guide/view-monitoring-results) · [数据目录及右侧详情](https://help.aliyun.com/zh/dataworks/user-guide/data-catalog/) · [上游与下游](https://help.aliyun.com/zh/dataworks/user-guide/view-lineages/)

## DataHub

用 Demo Guest 搜索 orders，本次返回 40 条。打开 BigQuery 下 jaffle_shop.orders，看到 9 个字段。切换 Lineage 后，上游 stg_orders 和 stg_payments 指向 orders；右侧 Columns 面板同时保留字段说明。 这是 KEI 核对证据时最值得亲手走一遍的路径。列表区回答「我要查哪个对象」，右栏回答「这个对象依据什么、依赖什么」。

演示入口在独立浏览器会话中实测。可从首页搜索 orders；首次直接访问深链接可能被带到登录页。此次检索未核到 Awwwards 同产品条目。 [进入访客演示](https://demo.datahubproject.io/) · [官方搜索说明](https://docs.datahub.com/docs/how/search) · [GitHub 源码](https://github.com/datahub-project/datahub)

## Oracle Data Studio

Data Load 在一个界面里列出连接、加载目标表、数据来源与已加载行数。Jobs 对接选定数据库，能追到运行状态、接受或拒绝的行数、报告和执行历史。 对 KEI 的价值在于让运行结果直接连到其输入和报告。首页入口卡片只用于辨认服务，日常参考重点是 Data Load 与 Jobs。

2018 年 Honorable Mention 属于 Oracle 的 Autonomous Database 活动站。Data Studio 的证据来自现行 Oracle 产品文档，未在云租户执行数据加载。 [Awwwards 条目](https://www.awwwards.com/sites/autonomous-database) · [Data Load 原图](https://docs.oracle.com/en-us/iaas/autonomous-database-serverless/doc/data-load.html) · [Jobs 执行历史](https://docs.oracle.com/en/cloud/paas/autonomous-database/data-studio-guide/monitor-and-manage-jobs.html) · [资产目录](https://docs.oracle.com/en/cloud/paas/autonomous-database/data-studio-guide/explore-data-catalog.html)

## Cloudera Data Platform

DataFlow 可选择流程版本部署。Data Catalog 支持检索数据资产，打开一个对象后查看字段、上下游血缘、元数据变更、访问策略和审计记录。 适合参考资产详情里的分栏和标签组织。把评测集版本、负责人、依赖、变更和操作历史绑定到一个对象，便于回溯。

2018 年 Nominee 属于 Hortonworks 品牌官网。两家公司于 2019 年完成合并。图为 Cloudera 官方文档资料，未在云租户部署流程。 [Awwwards 条目](https://www.awwwards.com/sites/hortonworks) · [目录原图](https://docs.cloudera.com/data-catalog/cloud/core-concepts/topics/dc-overview-page-new.html) · [资产详情及审计](https://docs.cloudera.com/data-catalog/1.5.4/operations/topics/dc-viewing-data-assets-with-assets-360page.html) · [按版本部署数据流](https://docs.cloudera.com/dataflow/cloud/deploy-flows/topics/cdf-deploy-flow-catalog.html)

## OpenMetadata

选定同一数据表后，Schema、Sample Data、Data Observability、Lineage 和版本历史围绕它展开。质量页把测试结果放在同一张表的上下文中，血缘图能打开相邻对象的预览。 适合对照 KEI 的评测集、测试结果与依赖证据。它和 DataHub 都是目录治理型产品，这张质量页尤其适合看「选中对象后，如何读失败用例」。

界面已对照官方手册。公开沙箱在本次访问中显示 Google 登录；未提交凭据。此次未核实 Awwwards 同产品收录。 [官方资产详情图集](https://docs.open-metadata.org/v2.1.x/how-to-guides/data-discovery/details) · [沙箱入口](https://sandbox.open-metadata.org/) · [GitHub 源码](https://github.com/open-metadata/OpenMetadata)

## 选取边界

Awwwards 站内按产品名和数据管道、资产管理等线索搜索，并检查作品页 Visit Site 的落点。Oracle 与 Hortonworks 的可证实收录均为历史对外网站。本次检索未核实到上述现行企业控制台本身获收录。Snowflake 的同名作品是雪晶交互，MongoDB World 属于活动页；已从候选中剔除。DataBahn 的获收录网站确实属于数据管道产品，但本轮公开页面以架构说明及预约演示为主，未给它工作台视觉推荐。 [交叉核查](<E:/Codex存储/KEI-Fabric-design/data-workbench-fit-20261125/evidence/awwwards-crosscheck.md>) · [DataBahn 作品页](https://www.awwwards.com/sites/databahn-ai) · [实际产品](https://www.databahn.ai/platform/data-pipeline)

开源源码参照中，DataHub 与 OpenMetadata 均使用 Apache-2.0，GitHub 查询时分别约 1.30 万、1.59 万 stars，均处于维护状态。 [DataHub 查询记录](<E:/Codex存储/KEI-Fabric-design/data-workbench-fit-20261125/evidence/repo-datahub.json>) · [OpenMetadata 查询记录](<E:/Codex存储/KEI-Fabric-design/data-workbench-fit-20261125/evidence/repo-OpenMetadata.json>)

浏览器桌面实操 DataHub 访客搜索、详情、字段与血缘。其他图片是各厂商的工作台官方资料。DataWorks 图中的打码和 Oracle Data Load 图中的红框来自原图。[工作区取证](<E:/Codex存储/KEI-Fabric-design/data-workbench-fit-20261125/evidence/workspace.json>) · [DataHub 字段与上游节点](<E:/Codex存储/KEI-Fabric-design/data-workbench-fit-20261125/evidence/datahub-checked.json>) · [DataWorks 运行表图源](<E:/Codex存储/KEI-Fabric-design/data-workbench-fit-20261125/evidence/quality-shots.json>)
