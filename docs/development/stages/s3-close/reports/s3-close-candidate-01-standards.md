# S3 s3-close-candidate-01 Standards 轴审查报告

- 分支：独立审查子代理 `s3-standards-review`
- 模型：`deepseek-v4.1-flash`（provider `trae`，原生会话 `session-a1a07f28-e53d-4ad8-af32-07044e643fa3`）
- 固定差异 SHA-256 `2c9f5f56b68c60325a14b37da323b9f4fa9e959ef3e15796539fc7aed10a61ab`
- 请求号 `60591ee6-bdf2-5491-8e8e-661c55cd0ab6`

## Standards

状态：完成（只读）。审查对象：冻结 diff `s3-comparison.diff`（6693 行 / 32 文件），HEAD `e9f9336`，基线 S2 `s2-close-candidate-01`。Standards 来源已逐条读取：`AGENTS.md`、`docs/collaboration/roles-and-workflow.md`、`templates/code-review.md`、`coordination-continuation-20261129.md`、`code-review/SKILL.md`，风格基准取 `run_queue.py`/`projects.py`/`AssetViews.tsx`/`Quality.tsx`、`backend/pyproject.toml`(ruff line-length=100)、`frontend/package.json`。

### (a) 已记录标准

| 级别 | 类型 | 位置 | 出处与发现 |
| --- | --- | --- | --- |
| 硬性（待核） | 治理文件越权改动 | diff L4-14（AGENTS.md #3/#6）、L2603-2611（roles-and-workflow 小阶段 2/4）、L2674-2679（handoff 模板） | `roles-and-workflow.md`「提交、推送、合并和上线分别按用户授权」+`coordination-continuation`「人工确认」。三处把「冻结后停止」改为「Codex 复核通过后直接执行下一小步」，属流程授权变更；diff 内无用户授权引用。请 Codex 核对授权记录，否则应拆出单独候选。 |
| 判断项 | 候选清单完整性 | `review-scope.json` changed_files | `roles-and-workflow.md` 大阶段要求清单「包含未跟踪实现与预期删除」；32 项全为 added/modified，无删除项，请确认 S3 确无删除。 |
| 通过 | 格式/工具项 | — | 新增 Python 行未见 >100 字符；`openapi.json`/`generated.ts` 由 `generate:api` 产出，不重复报告。 |

### (b) baseline smell（全部为判断项）

- **possible Duplicated Code** — 行→视图重建手法三份：`verifier.py` L1270-1278 `_view`、`issues.py` L861-871 `_retest_view`、L766-770 `_issue_view` 都用 `**{k: row[k] for k in X.model_fields}`；`run_queue._run_view` 用的是 `model_validate`。同一仓库两套映射风格，建议统一。
- **possible Duplicated Code** — 前端状态文案映射六份：`CaseWorkflow.tsx` L5750-5751、`Quality.tsx` L6035-6038、`RetestResults.tsx` L6100-6102、`shared.tsx` L6404-6408（`Status` 用字符串数组判定色调，新增「暂缓」「可采纳」靠加字符串）。
- **possible Primitive Obsession / Data Clumps** — `AttemptReference` dataclass（L437-443）已在 `attempt_evidence` 使用，但 `issues._retest_row`/`_issue_row`/`get_case_workflow`/`find_case_diagnosis` 仍传裸 `project_id, experiment_id, version_id, case_id` 四元组（L969-975、L1356-1358）。
- **possible Divergent Change** — `issues.py` 单文件 427 行承担 issue 注册、retest 冻结、两题评分、决策快照、case workflow 聚合五个变化理由；`get_case_workflow`(L969) 是查询编排，宜独立。
- **possible Speculative Generality** — `UnavailableEvidence` 的 `damaged` 分支（L483-487）与 `evidence_status` 三态（L1175）只有测试构造得出（测试 L1615 手工改 `sha256`），前端 `AttemptEvidence.tsx` L5689 为此保留一条 UI 分支。
- **possible Middle Man** — `run_worker.execute_once` L1060 在无 run 时直接 `return execute_diagnosis_once(engine)`，把两条队列串进一个入口；`api/experiments.py` 的 `_transaction` 只做异常转发。
- **possible Mysterious Name** — `verifier.py` 实为诊断队列+LangGraph 执行器；`judge_case` 由 `_judge` 公开化（L564）未加 docstring 说明跨模块用途，而同批 `find_case_diagnosis` 有 docstring。
- **possible Message Chains** — `CaseWorkflow.tsx` L5766-5772 `diagnosis?.report?.comparison?.candidate`、`RetestResults.tsx` L6229-6232 `liveRows.map(...find(...).candidate)`。

### 结论
硬性违规 1 项（治理文件授权，待 Codex 核实）、判断项 8 项（含 1 项清单完整性待核）。本轴最严重问题为 AGENTS.md/roles-and-workflow/handoff 三处规范改写缺少授权证据；代码层面无已记录标准被硬性违反。限制：未执行任何测试或 lint，仅静态阅读冻结 diff；`git diff` 对 HEAD 为空，未做三点 diff。

