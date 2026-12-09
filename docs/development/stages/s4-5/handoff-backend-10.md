# 工作包 10 · 逐步证据与多框架诊断

本机 Run `run_1b66df764517`，dev @ `74e36499efe26992eeb34789231b740d0a2218c2`。先运行 context、check，核对本人真实 Sol / max 执行轮、Task、Dispatch。06、08、09 已各自验收，本单是 `s4-5-candidate-09` 的唯一产品写入者。保留已有工作树与 8187 人工预览。[固定排期第 10 项](../scenario-library-implementation-20261205.md) · [09 放行记录](<E:/Codex存储/KEI-Fabric-audits/scenario-library/backend-wave-06/09-candidate-08-accepted.json>)

**使用者能从一个结论找到当次证据。** 在项目正式 API 上，从一项财务评测结果追到对应运行、尝试和具体步骤，能看清实际观察到的模型输入或工具参数、调用结果、资料版本和出处、已发生的动作或缺失的回执。将有证据支持的违规、合法路径及证据不足分别呈现。优先复用已有 FindingEvidence、MaterialSteps、ToolObservation、试次与报告链接及冻结的场景规则。依据框架观察和当前项目获准的构建映射提供节点或源码定位；缺映射、构建不同、没有采到原值时，保留已知事实与缺口。

**三种可复核样例。** 按已批排期核实 LangChain 的模型／工具参数、LangGraph 的节点与条件分支、子 Agent 委派的上下文与回执。用获准的本机合成财务场景，区分运行采集与导入声明，保留样本的生成方法、实际框架和版本及来源。实现前对照仓库已有图执行与证据逻辑，以及活跃项目 [OpenInference](https://github.com/Arize-ai/openinference) 的调用和检索记录。选择能满足范围的最小适配。确保重复尝试、并行分支、不同版构建及项目的证据各自对应。

**业务对照。** 预算和花费均为汇总前置条件，可以先取任意一项或并行获取；已观测到提前汇总或在完整采集中缺少必需步骤时给出相应证据。采集片段不全时保留待判。验证条件分支、停止、只读终态与业务回执，以及 RAG 初召回、重排和实际交给模型的资料分别可追溯。以已发布规则与实际观察作为判断依据。

**返单。** 在本人 E 盘独立数据库、回环服务及合成样本上，实跑正常、失败、合法并行、缺证、历史版本与权限边界。保存从报告到证据的实际请求、响应、步骤／尝试／来源标识、预期及实测。回读 09 已修复的最终答复和历史报告；按实际变动检查迁移与备份、全后端测试及前端 API 契约。工作限 10 后端；新页面选型、真实供应方与部署按既定门禁。在 E:/Codex存储/KEI-Fabric-audits/scenario-library/backend-wave-07/10/ 留开发交接、变更摘要、运行命令及退出码、失败记录及未覆盖项，经本工单 worker_done 交回。主控核实后冻结候选、派 DeepSeek 独验，再派另一位 Sol / max 技术复核。

Placement: this machine (local), the user named this project and local backend development.
