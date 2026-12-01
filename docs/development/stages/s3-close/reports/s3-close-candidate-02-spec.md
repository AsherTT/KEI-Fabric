# S3 s3-close-candidate-02 Spec 轴审查报告

- 分支：独立审查子代理 `c02-spec`
- 模型：`deepseek-v4.1-flash`（provider `trae`，原生会话 `session-a1a07f28-e53d-4ad8-af32-07044e643fa3`）
- 全量差异 `2b904de3…`（48 路径）；本轮增量 `3f5e07b8…`（22 前端/测试路径）
- 请求号 `f96e730a-a9de-5c19-8c25-8caebf91d70c`

## Spec

审查对象为 `s3-close-candidate-02`（`dev` @ `e9f9336`），以 `s2-to-s3-candidate-02.diff`（48 路径）与本轮 `candidate-01-to-02.diff`（22 前端/测试路径）为准，逐条比对 handoff 第 9–11、15 行与 S3.1–S3.5 固定规格。

### (a) 要求但缺失或不完整

1. **旧术语未换净（用户可见）**。要求："把「退化」「基准版」…「关联运行」「全量回归」和同类术语换成描述实际动作或发生了什么的短句。"仍残留"用例"这一同类术语：`Home.tsx:79` ticker「财报问答评测集　✳　四道固定用例」、`Home.tsx:263`「一条用例的三份记录」「从用例到判定」、`AssetViews.tsx:25`「4 条用例 / 暂无用例」、`AssetViews.tsx:33` 字段名「用例编号」、`CaseWorkflow.tsx:221`「用例不存在或无权访问。」。其中 catalog 计数与 schema 字段在 1440px 正常页面即露出，属本轮明列的"标题、表格列名、错误和空状态"范围。

2. **版本显示在真实 API 数据下退化为空**。要求："版本显示用人能辨认的用途、名字和必要的时间。"`recordLabels.ts` 的 `versionName()` 在 `name` 为纯版本号（`v1`/`v2`，正是 `backend/tests/test_experiment_comparison.py` 夹具与真实登记的常见形态）时返回 `''`，于是 `Quality.tsx` 的 `Score` 与 `JudgedOutput` 只剩「改动前回答/改动后回答」两句话，不再有版本身份；血缘节点退为通用「改动前使用的版本」。用途与名字都在，但两条记录的可辨识信息实际为零。

3. **版本列表缺"必要的时间"**。`registeredVersionLabels()` 只拼「Agent 名 · 用途 · 环境」，无提交时间；`ProjectRegistry` 版本清单因此无法按时间区分同一 Agent 的多条同名记录。

### (b) 未被要求的行为

1. `RunHistory.tsx` 新增 `getProject` 查询，仅为把 `agent_id · version_id` 换成名称；每打开一次运行详情/列表都多一次注册表读取，成本未在要求中出现。
2. `CaseWorkflow.tsx` 挂载时新增 `window.scrollTo(0, 0)`，改变原有返回定位行为。
3. `Quality.tsx` 在 `marks.length > 16` 时隐藏 tick 条（为 32 题夹具服务），属自选降级，未被要求。

### (c) 看起来实现了但方式有问题

1. **同名记录靠位置编号区分**。要求："同一名字有多条记录时仍能选对。"`distinctRecordLabels()` 生成「（第 N 条）」，N 随列表顺序变化，刷新或后端排序变化后同一记录编号会漂移；`case-workflow.spec.ts` 直接把 `'…（第 3 条）'` 写死进断言。**提交键本身是正确的**：`<option value={version.id}>`，断言 `toHaveValue('v3')`，路由/绑定未用展示名，这一点符合"已有技术 ID 继续服务…选择、记录绑定"。

2. **同一步骤三种叫法**：步骤条「查找原因」、入口链接「找原因并复测」、按钮「开始找原因」，与"一致使用…短句"的要求相抵。

3. **页面标题丢信息**：`Portal.tsx` 把 `回归实验 · ${experiment.project}` 改为固定「改动对比 | KEI Fabric」，浏览器标签不再显示项目名，属以删代改。

**已核对保住的部分**：旧比较与刷新（`刷新比较`/`刷新答题结果` 保留）、来源读回（`findSource` + 「引用了其他资料 · 第 N 页」兜底）、权限（跨项目 404 文案）、错误恢复（409 冲突映射 + 重试）、判断快照与最新尝试分离（`作出判断时的两题结果` / `最新尝试`）均有实现与用例，未发现回退。

