# Workspace · 后端契约索引

按 dev 的 frontend/openapi.json 逐项读取（文件最近提交 7618662），对照 dev-new @ 6981c20 的同名文件。共 86 个路径、105 个方法与路径组合，覆盖 dev-new 的 25 个路径。表内归属是设计建议，每项只记一次。契约存在不代表已部署，静态原型不发送这些请求。

## 01 项目总览

总览是项目、评测计划、运行和比较结果的组合视图。operations/overview 用于运行保障，不能直接充当项目业务总览。没有找到直接返回全项目复核队列、历史通过率趋势或通用人工改分的统一接口。需确认跨运行聚合、权限、筛选和分页后才可联调。

评测集版本与业务场景版本分开管理。单次任务 runs、评测计划 assessments、实验 experiments 在界面按任务串联，详情保留各自标识。单题专家投票以校准样本为对象，不能将所有“通过/失败”按钮直接绑定该写入。复测决定依赖问题、诊断与复测记录。真实预算、工具权限、资料版本和评分配置需在执行前核对。

## 02 评测集（10）

| 方法 | 路径 | 接口说明 | dev-new |
|---|---|---|---|
| PUT | `/api/v1/projects/{project_id}/suites/{suite_id}/versions/{version_id}` | Publish Suite Version | 已有 |
| GET | `/api/v1/projects/{project_id}/suites/{suite_id}/versions/{version_id}` | Read Suite Version | 已有 |
| GET | `/api/v1/projects/{project_id}/suite-versions` | Read Suite Versions | 仅 dev |
| POST | `/api/v1/projects/{project_id}/case-candidates` | Submit Feedback | 仅 dev |
| GET | `/api/v1/projects/{project_id}/case-candidates` | List Feedback | 仅 dev |
| GET | `/api/v1/projects/{project_id}/case-candidates/{candidate_id}` | Read Feedback | 仅 dev |
| PUT | `/api/v1/projects/{project_id}/case-candidates/{candidate_id}/triage` | Triage Feedback | 仅 dev |
| POST | `/api/v1/projects/{project_id}/case-candidates/{candidate_id}/approvals` | Approve Feedback | 仅 dev |
| POST | `/api/v1/projects/{project_id}/case-candidates/{candidate_id}/dispositions` | Record Feedback Disposition | 仅 dev |
| GET | `/api/v1/projects/{project_id}/suites/{suite_id}/versions/{version_id}/case-candidates` | Read Suite Provenance | 仅 dev |

## 03 场景与标准（14）

| 方法 | 路径 | 接口说明 | dev-new |
|---|---|---|---|
| GET | `/api/v1/projects/{project_id}/scenarios/{scenario_id}/baseline-history` | Baseline History | 仅 dev |
| POST | `/api/v1/projects/{project_id}/scenarios` | Create Scenario | 仅 dev |
| GET | `/api/v1/projects/{project_id}/scenarios` | Read Scenarios | 仅 dev |
| GET | `/api/v1/projects/{project_id}/scenarios/{scenario_id}` | Read Scenario | 仅 dev |
| PUT | `/api/v1/projects/{project_id}/scenarios/{scenario_id}` | Edit Scenario | 仅 dev |
| POST | `/api/v1/projects/{project_id}/scenarios/{scenario_id}/versions` | Publish Scenario | 仅 dev |
| GET | `/api/v1/projects/{project_id}/scenarios/{scenario_id}/versions` | Read Scenario Versions | 仅 dev |
| GET | `/api/v1/projects/{project_id}/scenarios/{scenario_id}/versions/{version}` | Read Scenario Version | 仅 dev |
| PUT | `/api/v1/projects/{project_id}/calibrations/{calibration_id}` | Write Calibration | 仅 dev |
| GET | `/api/v1/projects/{project_id}/calibrations/{calibration_id}` | Read Calibration | 仅 dev |
| PUT | `/api/v1/projects/{project_id}/calibrations/{calibration_id}/samples/{sample_id}` | Write Sample | 仅 dev |
| GET | `/api/v1/projects/{project_id}/calibrations/{calibration_id}/samples/{sample_id}` | Read Calibration Sample | 仅 dev |
| PUT | `/api/v1/projects/{project_id}/calibrations/{calibration_id}/freeze` | Write Freeze | 仅 dev |
| PUT | `/api/v1/projects/{project_id}/calibrations/{calibration_id}/holdout-validation` | Write Holdout Validation | 仅 dev |

## 04 评测运行（20）

| 方法 | 路径 | 接口说明 | dev-new |
|---|---|---|---|
| POST | `/api/v1/projects/{project_id}/runs` | Submit Run | 已有 |
| GET | `/api/v1/projects/{project_id}/runs` | Run History | 已有 |
| GET | `/api/v1/projects/{project_id}/runs/{run_id}` | Read Run | 已有 |
| GET | `/api/v1/projects/{project_id}/runs/{run_id}/record` | Run Record | 已有 |
| POST | `/api/v1/projects/{project_id}/runs/{run_id}/cancel` | Cancel Run | 已有 |
| POST | `/api/v1/projects/{project_id}/assessments` | Create Assessment | 仅 dev |
| GET | `/api/v1/projects/{project_id}/assessments` | Read Assessments | 仅 dev |
| GET | `/api/v1/projects/{project_id}/assessments/{assessment_id}` | Read Assessment | 仅 dev |
| POST | `/api/v1/projects/{project_id}/assessments/{assessment_id}/scenarios/{case_id}/run-records` | Import Run | 仅 dev |
| GET | `/api/v1/projects/{project_id}/run-records` | Read Runs | 仅 dev |
| GET | `/api/v1/projects/{project_id}/run-records/{run_id}` | Read Run | 仅 dev |
| GET | `/api/v1/projects/{project_id}/assessments/{assessment_id}/scenarios/{case_id}/tools` | Read Tools | 仅 dev |
| POST | `/api/v1/projects/{project_id}/assessments/{assessment_id}/scenarios/{case_id}/tools/{tool_name}/versions/{tool_version}/queries` | Query Tool | 仅 dev |
| GET | `/api/v1/projects/{project_id}/tool-queries/{query_id}` | Read Query | 仅 dev |
| POST | `/api/v1/projects/{project_id}/assessments/{assessment_id}/trial-batches` | Start Batch | 仅 dev |
| GET | `/api/v1/projects/{project_id}/assessments/{assessment_id}/trial-batches` | Get Batches | 仅 dev |
| POST | `/api/v1/projects/{project_id}/assessments/{assessment_id}/trial-batches/preview` | Preview Batch | 仅 dev |
| GET | `/api/v1/projects/{project_id}/assessments/{assessment_id}/trial-batches/{batch_id}` | Get Report | 仅 dev |
| POST | `/api/v1/projects/{project_id}/assessments/{assessment_id}/trial-batches/{batch_id}/cancel` | Stop Batch | 仅 dev |
| GET | `/api/v1/projects/{project_id}/assessments/{assessment_id}/trial-batches/{batch_id}/trials/{number}` | Get Trial | 仅 dev |

## 05 结果分析（14）

| 方法 | 路径 | 接口说明 | dev-new |
|---|---|---|---|
| POST | `/api/v1/projects/{project_id}/experiments` | Create Experiment | 已有 |
| GET | `/api/v1/projects/{project_id}/experiments` | Read Experiments | 已有 |
| GET | `/api/v1/projects/{project_id}/experiments/{experiment_id}` | Read Experiment | 已有 |
| PUT | `/api/v1/projects/{project_id}/experiments/{experiment_id}/outputs/{version_id}/{case_id}/{attempt}` | Save Experiment Output | 已有 |
| GET | `/api/v1/projects/{project_id}/experiments/{experiment_id}/comparison` | Read Experiment Comparison | 已有 |
| GET | `/api/v1/projects/{project_id}/run-records/{run_id}/reports/v1` | Read Report | 仅 dev |
| GET | `/api/v1/projects/{project_id}/run-records/{run_id}/reports/v1/findings/{finding_id}` | Read Finding | 仅 dev |
| GET | `/api/v1/projects/{project_id}/run-records/{run_id}/reports/v1/findings/{finding_id}/evidence` | Read Finding Evidence | 仅 dev |
| GET | `/api/v1/projects/{project_id}/scenarios/{scenario_id}/versions/{version}/run-records/{run_id}/score` | Read Scenario Run Score | 仅 dev |
| POST | `/api/v1/projects/{project_id}/scenarios/{scenario_id}/versions/{version}/reports/v2` | Write Report | 仅 dev |
| GET | `/api/v1/projects/{project_id}/reports/v2/{report_id}` | Read Report | 仅 dev |
| GET | `/api/v1/projects/{project_id}/reports/v2/{report_id}/checks/{criterion_id}/evidence` | Read Check Evidence | 仅 dev |
| PUT | `/api/v1/projects/{project_id}/scenario-comparisons/{comparison_id}` | Write Comparison | 仅 dev |
| GET | `/api/v1/projects/{project_id}/scenario-comparisons/{comparison_id}` | Read Comparison | 仅 dev |

## 06 复核与复测（13）

| 方法 | 路径 | 接口说明 | dev-new |
|---|---|---|---|
| PUT | `/api/v1/projects/{project_id}/experiments/{experiment_id}/outputs/{version_id}/{case_id}/{attempt}/evidence` | Publish Attempt Evidence | 已有 |
| GET | `/api/v1/projects/{project_id}/experiments/{experiment_id}/outputs/{version_id}/{case_id}/{attempt}/evidence` | Read Attempt Evidence | 已有 |
| GET | `/api/v1/projects/{project_id}/experiments/{experiment_id}/cases/{case_id}/workflow` | Read Case Workflow | 已有 |
| POST | `/api/v1/projects/{project_id}/diagnoses` | Create Diagnosis | 已有 |
| GET | `/api/v1/projects/{project_id}/diagnoses/{diagnosis_id}` | Read Diagnosis | 已有 |
| POST | `/api/v1/projects/{project_id}/issues` | Open Issue | 已有 |
| GET | `/api/v1/projects/{project_id}/issues/{issue_id}` | Read Issue | 已有 |
| POST | `/api/v1/projects/{project_id}/issues/{issue_id}/retests` | Open Retest | 已有 |
| GET | `/api/v1/projects/{project_id}/issues/{issue_id}/retests/{retest_id}` | Read Retest | 已有 |
| PUT | `/api/v1/projects/{project_id}/issues/{issue_id}/retests/{retest_id}/decision` | Record Decision | 已有 |
| GET | `/api/v1/projects/{project_id}/calibrations/{calibration_id}/review-samples` | Read Blind Samples | 仅 dev |
| PUT | `/api/v1/projects/{project_id}/calibrations/{calibration_id}/review-samples/{sample_id}/vote` | Write Vote | 仅 dev |
| PUT | `/api/v1/projects/{project_id}/calibrations/{calibration_id}/samples/{sample_id}/adjudication` | Write Adjudication | 仅 dev |

## 07 项目设置（9）

| 方法 | 路径 | 接口说明 | dev-new |
|---|---|---|---|
| GET | `/api/v1/projects/{project_id}/agents/{agent_id}/versions/{version_id}/connection` | Version Connection | 仅 dev |
| POST | `/api/v1/projects/{project_id}/agents/{agent_id}/versions/{version_id}/connection-checks` | Version Connection Check | 仅 dev |
| GET | `/api/v1/projects/{project_id}/model-connections` | List Connections | 仅 dev |
| GET | `/api/v1/projects/{project_id}/model-connections/{connection_name}/versions/{version}` | Read Connection | 仅 dev |
| PUT | `/api/v1/projects/{project_id}/model-connections/{connection_name}/versions/{version}` | Write Connection | 仅 dev |
| POST | `/api/v1/projects/{project_id}/assessments/{assessment_id}/configuration-trials` | Start Trial | 仅 dev |
| GET | `/api/v1/projects/{project_id}/assessments/{assessment_id}/configuration-trials/{trial_id}` | Read Trial | 仅 dev |
| PUT | `/api/v1/projects/{project_id}/cutover/closeout/assessments/{assessment_id}/configuration-trials/{trial_id}/settlement` | Write Settlement | 仅 dev |
| GET | `/api/v1/projects/{project_id}/cutover/closeout/assessments/{assessment_id}/configuration-trials/{trial_id}/settlement` | Read Settlement | 仅 dev |

## 公共 · 服务状态（1）

| 方法 | 路径 | 接口说明 | dev-new |
|---|---|---|---|
| GET | `/api/v1/health` | Health | 已有 |

## 公共 · 身份与登录（4）

| 方法 | 路径 | 接口说明 | dev-new |
|---|---|---|---|
| POST | `/api/v1/auth/register` | Register | 已有 |
| POST | `/api/v1/auth/login` | Login | 已有 |
| POST | `/api/v1/auth/logout` | Logout | 已有 |
| GET | `/api/v1/auth/me` | Me | 已有 |

## 公共 · 项目选择与总览（2）

| 方法 | 路径 | 接口说明 | dev-new |
|---|---|---|---|
| GET | `/api/v1/projects` | Project List | 已有 |
| GET | `/api/v1/projects/{project_id}` | Project Detail | 已有 |

## 管理 · 切换与结算（11）

| 方法 | 路径 | 接口说明 | dev-new |
|---|---|---|---|
| GET | `/api/v1/projects/{project_id}/cutover` | Read Project Cutover | 仅 dev |
| PUT | `/api/v1/projects/{project_id}/cutover` | Configure Project Cutover | 仅 dev |
| POST | `/api/v1/projects/{project_id}/cutover/rollback` | Rollback Project Cutover | 仅 dev |
| GET | `/api/v1/projects/{project_id}/cutover/transitions` | Read Transition History | 仅 dev |
| GET | `/api/v1/projects/{project_id}/cutover/view-preference` | Read View Preference | 仅 dev |
| PUT | `/api/v1/projects/{project_id}/cutover/view-preference` | Write View Preference | 仅 dev |
| GET | `/api/v1/projects/{project_id}/cutover/closeout` | Read Closeout | 仅 dev |
| POST | `/api/v1/projects/{project_id}/cutover/dual-read-comparisons` | Create Dual Read | 仅 dev |
| GET | `/api/v1/projects/{project_id}/cutover/dual-read-comparisons` | Read Dual Reads | 仅 dev |
| GET | `/api/v1/projects/{project_id}/cutover/dual-read-comparisons/{comparison_id}` | Read Dual Read | 仅 dev |
| GET | `/api/v1/projects/{project_id}/cutover/resolve-link` | Read Legacy Link | 仅 dev |

## 管理 · 巡检与保障（7）

| 方法 | 路径 | 接口说明 | dev-new |
|---|---|---|---|
| GET | `/api/v1/projects/{project_id}/operations/overview` | Read Overview | 仅 dev |
| PUT | `/api/v1/projects/{project_id}/operations/patrols/{patrol_id}` | Write Patrol | 仅 dev |
| GET | `/api/v1/projects/{project_id}/operations/patrols/{patrol_id}` | Get Patrol | 仅 dev |
| POST | `/api/v1/projects/{project_id}/operations/patrol-runs` | Create Patrol Run | 仅 dev |
| GET | `/api/v1/projects/{project_id}/operations/patrol-runs/{patrol_run_id}` | Get Patrol Run | 仅 dev |
| POST | `/api/v1/projects/{project_id}/operations/comparisons` | Create Operations Comparison | 仅 dev |
| GET | `/api/v1/projects/{project_id}/operations/comparisons/{comparison_id}` | Get Operations Comparison | 仅 dev |
