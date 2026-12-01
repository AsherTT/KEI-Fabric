# S3 s3-close-candidate-01 Spec 轴审查报告

- 分支：独立审查子代理 `s3-spec-review`
- 模型：`deepseek-v4.1-flash`（provider `trae`，原生会话 `session-a1a07f28-e53d-4ad8-af32-07044e643fa3`）
- 固定差异 SHA-256 `2c9f5f56b68c60325a14b37da323b9f4fa9e959ef3e15796539fc7aed10a61ab`
- 请求号 `60591ee6-bdf2-5491-8e8e-661c55cd0ab6`

## Spec

审查对象：`s3-close-candidate-01`。我已逐文件核对哈希：138 个成员与工作区完全一致（0 处不符、0 个缺失），六份 spec 的 SHA-256 与 `review-scope.json` 全部吻合；实际差异按 32 文件冻结版逐条比对，整个过程只读。

**(a) 要求缺失或不完整**

1. S3.2「bounded-verification」："多个 Worker 和重复提交保持同一份报告""相同 ID 和请求幂等，不同内容冲突"。接口在 `id` 缺省时按内容派生 ID：`uuid5(experiment_id, f"diagnosis:{version}:{case}:{attempt}:{max_rechecks}")`，而 Portal 的 `submitDiagnosis` 从不传 id。因此同一尝试只改 `max_rechecks` 就会派生新 ID，被接受为第二份诊断而非 409。`open_retest` 同理（`uuid5(issue_id, f"retest:{repair}:{control}")`），换对照题即新建实验。幂等实际只覆盖逐字节相同的请求。

2. S3.2「evidence-grounding」："追加新尝试或新证据可生成新的报告"。后端可以生成，但 `get_case_workflow` 取最新一条诊断后，Portal 的步骤机在 `diagnosis` 存在时只渲染报告或"刷新诊断"，不再提供"发起诊断"。测试 `_check_portal_workflow` 更把"追加 v2/income 尝试 2 后 diagnosis 不变"固化为断言，页面会长期显示过期报告。

**(b) 未被要求的行为**

1. 五个协作规范文件（`AGENTS.md`、`roles-and-workflow.md`、`templates/handoff.md`、`skills.md`、`skills-lock.json`）不在 S3.1–S3.5 任何必测项内；`skills-lock.json` 还写入机器相关绝对路径 `"s3.2_project_snapshot": "E:/…/s3-diagnosis/skills-source"`。

2. `pyproject.toml` 除 Spec 点名的 LangGraph 外显式钉住 `langsmith==0.16.2`，`verifier.py` 引入 `tracing_context(enabled=False)`。

3. S3.1 只要求"采集方、追踪编号和带时区的步骤时间、耗时、状态与错误编号"，但 `ExecutionStep.kind: Literal["node","model","tool"]` 为必填，`steps` 另加 `max_length=100`，收紧了采集方契约。

**(c) 已实现但方式有问题**

1. S3.4「prototype-decision」"追加尝试不覆盖已存判断"在原型中以"最新结果 + 评估徽标"并置呈现；S3.5「portal-decision」要求"沿用原型信息布局"。`RetestResults` 只保留"最新尝试"表格，顶部 `Status` 仍显示历史判断"可采纳"；`case-workflow.spec.ts:6569-6571` 甚至把"追加失败输出后仍显示可采纳"写成期望，视觉与读屏都看不出最新两题已失败。

2. `AGENTS.md` 与 `roles-and-workflow.md` 新增指向 `docs/development/stages/coordination-continuation-20261129.md` 的链接，但该文件与 S3.1–S3.5 五份 spec 均不在 138 成员清单（`docs/development/stages/` 下只有 `s3-close/spec.md`，而它又链接 `../s3-a/spec.md` 等五处）。候选树内为断链。

3. `run_worker.execute_once` 先 `claim_run`，命中但 `finish_run` 返回 False 时直接返回 None，不再尝试诊断；诊断永久排在本地运行之后。持续提交运行即令"排队诊断"无进展保证，对 S3.2「upgrade-and-worker」"正常 Worker 能处理新诊断"只是弱满足。

4. 证据缺失或损坏时 `_inspect_evidence` 已置 `budget_exhausted`，`_replay_rule` 随后覆盖为 `confirmed`（`calls_used=1`）。报告同时带"证据完整性校验失败"与"规则核对：与原判一致"，`DiagnosisEvidence` 并列渲染，易被读成证据已被核对。

共 9 项发现：(a) 2 项、(b) 3 项、(c) 4 项。最严重者为 (c)1：Portal 丢失"最新结果"评估标记，使发布判断与真实复测结果脱节。未修改任何文件。

