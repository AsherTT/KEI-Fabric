# S3.1 逐题执行证据

从 S2 已固定的每题每版输出尝试读回当次执行的结构化证据。证据由本地采集方提供，记录采集方、追踪编号和带时区的步骤时间、耗时、状态与错误编号。Portal 沿用单题证据栏。带请求号及调用步骤的记录方式参考 [OpenTelemetry Trace API](https://github.com/open-telemetry/opentelemetry-specification/blob/main/specification/trace/api.md)。诊断编排、预算和问题复测按 [阶段路线](../../roadmap.md) 进入后续小阶段。

| 必测 ID | 验收 |
|---|---|
| `attempt-scope` | 可在授权项目中为实际存在的实验、版本、题号和输出尝试登记执行证据。同内容幂等，异内容冲突。匿名、跨项目、未知版本、未知题号或不存在的尝试被拒。拒绝原始日志、任意参数和凭据字段。 |
| `evidence-readback` | 从 `0004_evaluation_outputs` 升级后旧清单和逐题判定仍按原值读回。可回读步骤和 SHA-256。历史尝试和迟到的证据保持原绑定。旧记录无证据、证据被移除、摘要不符时能确认缺失或损坏，当前判定保持原值。 |
| `portal-evidence` | 在原有单题证据栏展开候选执行证据，查看具体尝试、步骤、状态、耗时和错误编号。覆盖无证据、读取失败重试和 390px 键盘。原有比较、来源和运行历史继续实跑。 |

`PUT/GET /api/v1/projects/{project_id}/experiments/{experiment_id}/outputs/{version_id}/{case_id}/{attempt}/evidence`。每次尝试的证据追加后固定。隔离验收使用本地确定性步骤和故障样本，原有本地运行回执可继续独立查看。
