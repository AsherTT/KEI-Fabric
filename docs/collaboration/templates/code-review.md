# 双轴代码审查报告

> 依据 [.agents/skills/code-review/SKILL.md](../../../.agents/skills/code-review/SKILL.md)。审查结论不替代运行测试；两个轴线分别报告，不混排问题。

审查未提交候选时，按[项目验收规则](../roles-and-workflow.md#大阶段与交付)核对基线、冻结快照和清单。覆盖已暂存、未暂存、未跟踪和预期删除项，记录实际比较命令。三点 diff 只覆盖已提交部分，不能单独代表候选。无 HEAD 时注明“不存在”，记录快照间的 `git diff --no-index` 结果。

## 范围与前置核验

- 审查角色（按本阶段授权）／实际模型版本／时间：
- 是否参与该阶段开发；接替时原审查／本次实际审查范围（保留原署名）：
- 任务／分支／工作目录：
- 固定点及来源（缺失则先询问，不擅自选取）：
- baseSHA（固定点解析值）／merge-base SHA／headSHA：
- 基线／候选快照路径、SHA-256 清单及实际 diff 命令（未提交阶段）：
- 固定点解析命令与结果：`git rev-parse <fixed-point>`
- 捕获的完整 diff 命令：`git diff <fixed-point>...HEAD`
- 提交列表命令及记录：`git log <fixed-point>..HEAD --oneline`
- diff 证据路径／是否非空：
- dirty 文件与未提交改动（默认不属于上述已提交 diff）：
- 已提交模式 ref 无效，或选定模式 diff 为空：停止审查并记录原因，不给出“代码通过”结论。
- 审查期间 HEAD 是否变化（变化则重新固定范围）：

## 依据与执行

- Spec 来源（依序查提交 issue 引用、指定路径、匹配的 docs/specs；均无则询问）：
- 用户明确无 Spec 时：Spec 标记 `no spec available`，不编造需求。
- Standards 来源（包括 AGENTS.md、存在的 CODING_STANDARDS.md、CONTRIBUTING.md 及相关约定；前端核对[界面规范](../../design/README.md)与对应页面决策）：
- Standards 子代理：任务标识／完整 diff 与提交列表已提供：
- 固定 smell baseline 全文已从技能提供给 Standards 子代理（仓库标准优先；smell 是判断项）：
- Spec 子代理：任务标识／diff、提交列表、Spec 已提供；或明确跳过理由：
- 两个轴线是否按技能并行、独立执行；不能满足时记录限制，不冒充已完成：

## Standards

状态：待审查 / 完成 / blocked。

| 严重性 | 类型（明确违规／判断项） | 文件与行号 | 标准出处或 smell | 发现、影响与证据 |
| --- | --- | --- | --- | --- |
| 待填写 | 待填写 | 待填写 | 待填写 | 待填写 |

工具已强制检查的格式等问题不重复报告；判断项须标明 possible smell 并引用相关 diff。

## Spec

状态：待审查 / 完成 / blocked / no spec available。

| 严重性 | 类型（缺失／部分实现／范围蔓延／实现错误） | Spec 原句与位置 | 文件与行号 | 发现、影响与证据 |
| --- | --- | --- | --- | --- |
| 待填写 | 待填写 | 待填写 | 待填写 | 待填写 |

## 分轴结论与交接

- Standards：发现总数／本轴最严重问题／限制：
- Spec：发现总数／本轴最严重问题／限制：
- 测试证据引用（没有则明示未验证）：
- 需修复项／下一角色／复审固定范围：
