/**
 * P02 项目导入（方案 A · 摘要优先）的纯逻辑：解析、校验、构建匹配、示例数据、
 * 四字段语义映射与授权勾选失效规则。组件只负责渲染与提交，不在此文件外重复判定。
 *
 * 记录始终是「提交方声明」：导入绝不触发助手调用、平台执行或计费。
 */
import type { AssessmentRunImport, AssessmentRunSummary, FrozenAssessment, FrozenAssessmentRun } from '@/api/client'

export type ProjectImportParseErrorCode =
  | 'empty'
  | 'invalid_json'
  | 'not_object'
  | 'unexpected_field'
  | 'forbidden_execution'
  | 'invalid_run_id'
  | 'invalid_source'
  | 'invalid_coverage'
  | 'invalid_status'
  | 'invalid_metadata'
  | 'invalid_steps'
  | 'duplicate_step_id'
  | 'invalid_step_kind'
  | 'invalid_step_status'
  | 'invalid_step_trace'
  | 'too_many_steps'
  | 'invalid_framework_capture'
  | 'invalid_annotations'
  | 'invalid_missing_steps'
  | 'invalid_time'
  | 'too_large'

export type ProjectImportParseResult =
  | { ok: true; record: AssessmentRunImport }
  | { ok: false; code: ProjectImportParseErrorCode; detail?: string }

export type BuildMatchState = 'match' | 'mismatch' | 'undeclared' | 'unknown_plan'
export type RunOrigin = AssessmentRunSummary['origin']
export type ImportSavePhase = 'idle' | 'checking' | 'saving' | 'saved' | 'failed' | 'unknown' | 'conflict'

export const MAX_IMPORT_STEPS = 100
export const MAX_RUN_ID_LENGTH = 96
export const MAX_MISSING_STEP_IDS = 100
export const MAX_CAPTURE_ATTEMPTS = 100
export const MAX_ACCESS_OBSERVATIONS = 100
export const MAX_SUMMARY_LENGTH = 2000
export const MAX_IMPORT_BYTES = 256 * 1024

const RUN_ID_PATTERN = new RegExp('^[A-Za-z0-9][A-Za-z0-9._-]{0,' + (MAX_RUN_ID_LENGTH - 1) + '}$')
const DIGEST_PATTERN = /^[a-f0-9]{64}$/
const KEY_PATTERN = /^[a-z0-9][a-z0-9-]{0,63}$/
/** 带时区的 ISO 8601 时间：服务端只接受带偏移的日期时间。 */
const ISO_TIME_PATTERN =
  /^\d{4}-\d{2}-\d{2}[Tt ]\d{2}:\d{2}(:\d{2}(\.\d+)?)?([Zz]|[+-]\d{2}:\d{2})$/
const STEP_KINDS = ['node', 'retrieval', 'rerank', 'tool', 'model'] as const
const STEP_STATUSES = ['completed', 'failed', 'running', 'unknown'] as const
const ATTEMPT_STATUSES = ['completed', 'failed', 'stopped', 'unknown'] as const
const SOURCES = ['synthetic', 'imported'] as const
const COVERAGES = ['complete', 'partial'] as const
const STATUSES = ['completed', 'failed', 'running', 'unknown'] as const
const FRAMEWORKS = ['langchain', 'langgraph', 'pydantic-ai'] as const
const CAPTURE_KEYS = new Set([
  'framework',
  'version',
  'capture_method',
  'source_ref',
  'source_sha256',
  'build_sha256',
  'attempts',
])
const ATTEMPT_KEYS = new Set(['id', 'status', 'coverage'])
const ANNOTATION_KEYS = new Set(['source_ref', 'schema_version', 'answer', 'material_steps', 'access'])
const ANSWER_KEYS = new Set(['text', 'citation', 'step_id'])
const CITATION_KEYS = new Set(['source_id', 'version_id', 'page'])
const MATERIAL_STEP_KEYS = ['retrieval', 'rerank', 'model'] as const
const ACCESS_KEYS = new Set(['step_id', 'action', 'decision', 'write_effect'])
const TRACE_KEYS = new Set(['attempt_id', 'node_id', 'action', 'depends_on'])

/** 顶层白名单与 AssessmentRunImport 契约一致；未知键一律失败关闭，不猜测、不静默丢弃。 */
const TOP_LEVEL_KEYS = new Set([
  'run_id',
  'source',
  'collector',
  'framework_capture',
  'coverage',
  'status',
  'annotations',
  'final_output_summary',
  'steps',
  'missing_step_ids',
  'started_at',
  'ended_at',
])

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function isRunId(value: unknown): value is string {
  return typeof value === 'string' && RUN_ID_PATTERN.test(value)
}

function isDigest(value: unknown): value is string {
  return typeof value === 'string' && DIGEST_PATTERN.test(value)
}

function isKey(value: unknown): value is string {
  return typeof value === 'string' && KEY_PATTERN.test(value)
}

function isIsoTime(value: unknown): value is string {
  if (typeof value !== 'string' || !ISO_TIME_PATTERN.test(value) || !isCalendarDay(value.slice(0, 10))) return false
  const utcYear = new Date(value).getUTCFullYear()
  return utcYear >= 1 && utcYear <= 9999
}

function isCalendarDay(value: unknown): value is string {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value) || value.startsWith('0000')) return false
  const date = new Date(`${value}T00:00:00Z`)
  return Number.isFinite(date.valueOf()) && date.toISOString().slice(0, 10) === value
}

function isSummaryText(value: unknown): value is string {
  return typeof value === 'string' && Array.from(value).length <= MAX_SUMMARY_LENGTH
}

function timeOrderValid(record: Record<string, unknown>): boolean {
  const { started_at: start, ended_at: end } = record
  return typeof start !== 'string' || typeof end !== 'string' || Date.parse(start) <= Date.parse(end)
}

function hasOnlyKeys(value: Record<string, unknown>, allowed: Set<string>): boolean {
  return Object.keys(value).every((key) => allowed.has(key))
}

type AttemptShape = { id: string; status: string; coverage: string }

type CaptureShape = {
  framework: string
  version: string
  capture_method: string
  source_ref: string
  source_sha256?: string | null
  build_sha256?: string | null
  attempts: AttemptShape[]
}

function isFrameworkCapture(value: unknown): value is CaptureShape {
  if (!isPlainObject(value) || !hasOnlyKeys(value, CAPTURE_KEYS)) return false
  if (!FRAMEWORKS.includes(value.framework as (typeof FRAMEWORKS)[number])) return false
  if (!isRunId(value.version) || !isRunId(value.capture_method) || !isRunId(value.source_ref)) return false
  if (value.source_sha256 !== undefined && value.source_sha256 !== null && !isDigest(value.source_sha256)) {
    return false
  }
  if (value.build_sha256 !== undefined && value.build_sha256 !== null && !isDigest(value.build_sha256)) {
    return false
  }
  if (!Array.isArray(value.attempts) || value.attempts.length === 0) return false
  if (value.attempts.length > MAX_CAPTURE_ATTEMPTS) return false
  for (const attempt of value.attempts) {
    if (!isPlainObject(attempt) || !hasOnlyKeys(attempt, ATTEMPT_KEYS)) return false
    if (!isRunId(attempt.id)) return false
    if (!ATTEMPT_STATUSES.includes(attempt.status as (typeof ATTEMPT_STATUSES)[number])) return false
    if (!COVERAGES.includes(attempt.coverage as (typeof COVERAGES)[number])) return false
  }
  return true
}

function isCitation(value: unknown): boolean {
  if (!isPlainObject(value) || !hasOnlyKeys(value, CITATION_KEYS)) return false
  if (!isKey(value.source_id) || !isKey(value.version_id)) return false
  return typeof value.page === 'number' && Number.isInteger(value.page) && value.page >= 1
}

function isAnswer(value: unknown): boolean {
  if (!isPlainObject(value) || !hasOnlyKeys(value, ANSWER_KEYS)) return false
  if (!isSummaryText(value.text)) return false
  if (value.step_id !== undefined && value.step_id !== null && !isRunId(value.step_id)) return false
  if (value.citation !== undefined && value.citation !== null && !isCitation(value.citation)) return false
  return true
}

function isMaterialSteps(value: unknown): boolean {
  if (!isPlainObject(value)) return false
  if (!hasOnlyKeys(value, new Set(MATERIAL_STEP_KEYS))) return false
  return MATERIAL_STEP_KEYS.every((key) => isRunId(value[key]))
}

function isAccessObservation(value: unknown): boolean {
  if (!isPlainObject(value) || !hasOnlyKeys(value, ACCESS_KEYS)) return false
  if (!isRunId(value.step_id)) return false
  if (value.action !== undefined && value.action !== null && value.action !== 'read' && value.action !== 'write') {
    return false
  }
  if (
    value.decision !== undefined &&
    value.decision !== null &&
    value.decision !== 'allowed' &&
    value.decision !== 'denied'
  ) {
    return false
  }
  if (
    value.write_effect !== undefined &&
    value.write_effect !== null &&
    value.write_effect !== 'applied' &&
    value.write_effect !== 'not_applied'
  ) {
    return false
  }
  return true
}

function isRunAnnotations(value: unknown): boolean {
  if (!isPlainObject(value) || !hasOnlyKeys(value, ANNOTATION_KEYS)) return false
  if (!isRunId(value.source_ref)) return false
  if (value.schema_version !== '1') return false
  if (value.answer !== undefined && value.answer !== null && !isAnswer(value.answer)) return false
  if (value.material_steps !== undefined && value.material_steps !== null && !isMaterialSteps(value.material_steps)) {
    return false
  }
  if (value.access !== undefined && value.access !== null) {
    if (!Array.isArray(value.access) || value.access.length > MAX_ACCESS_OBSERVATIONS) return false
    if (!value.access.every(isAccessObservation)) return false
  }
  return true
}

function isStepTrace(value: unknown): boolean {
  if (!isPlainObject(value) || !hasOnlyKeys(value, TRACE_KEYS)) return false
  if (!isRunId(value.attempt_id)) return false
  if (value.node_id !== undefined && value.node_id !== null && !isRunId(value.node_id)) return false
  if (value.action !== undefined && value.action !== null && !isKey(value.action)) return false
  if (value.depends_on !== undefined) {
    if (!Array.isArray(value.depends_on) || value.depends_on.length > MAX_IMPORT_STEPS || !value.depends_on.every(isRunId)) return false
  }
  return true
}

type ValueCheck = (value: unknown) => boolean

function fieldsMatch(value: Record<string, unknown>, checks: Readonly<Record<string, ValueCheck>>): boolean {
  return Object.entries(value).every(([key, field]) => Object.hasOwn(checks, key) && (field === null || checks[key](field)))
}

const materialFields = {
  source_id: isRunId, source_version_id: isRunId, chunk_id: isRunId, chunk_version_id: isRunId,
  location: isCitation, excerpt_sha256: isDigest,
}
const rankValid: ValueCheck = (value) => typeof value === 'number' && Number.isInteger(value) && value >= 1 && value <= 2_147_483_647
const rankedMaterialFields = { ...materialFields, rank: rankValid }

function materialList(value: unknown, ranked = false): boolean {
  return Array.isArray(value) && value.length <= 100 && value.every((item: unknown) =>
    isPlainObject(item) && fieldsMatch(item, ranked ? rankedMaterialFields : materialFields) &&
    (isRunId(item.source_id) || isRunId(item.chunk_id)) &&
    (!item.source_version_id || Boolean(item.source_id)) && (!item.chunk_version_id || Boolean(item.chunk_id)) &&
    (!isPlainObject(item.location) || (item.location.source_id === item.source_id && item.location.version_id === item.source_version_id)) &&
    (!ranked || rankValid(item.rank)),
  )
}

function observedFields(value: unknown): boolean {
  return isPlainObject(value) && Object.entries(value).length <= 25 && Object.entries(value).every(([name, field]) =>
    isRunId(name) && (field === null || typeof field === 'boolean' || Number.isFinite(field) || isSummaryText(field)),
  )
}

function observedMessages(value: unknown): boolean {
  return Array.isArray(value) && value.length <= 25 && value.every((message: unknown) =>
    isPlainObject(message) && Object.keys(message).length === 2 &&
    ['system', 'user', 'assistant', 'tool'].some((role) => role === message.role) && isSummaryText(message.content),
  )
}

const stepCommon = {
  id: isRunId, kind: (value: unknown) => typeof value === 'string', status: (value: unknown) => typeof value === 'string',
  parent_id: isRunId, retry_of: isRunId, name: isSummaryText, input_summary: isSummaryText,
  output_summary: isSummaryText, error_summary: isSummaryText, trace: isStepTrace, started_at: isIsoTime, ended_at: isIsoTime,
}
const stepFields: Readonly<Record<(typeof STEP_KINDS)[number], Readonly<Record<string, ValueCheck>>>> = {
  node: {
    ...stepCommon,
    route: (value) => isPlainObject(value) && fieldsMatch(value, { condition: (field) => typeof field === 'boolean', selected_action: isKey }),
    delegation: (value) => isPlainObject(value) && isRunId(value.recipient) && fieldsMatch(value, {
      recipient: isRunId, delegated_context: observedMessages, receipt_ref: isRunId, result: observedFields,
    }),
  },
  retrieval: { ...stepCommon, retrieved: materialList },
  rerank: { ...stepCommon, reranked: (value) => materialList(value, true) },
  model: { ...stepCommon, model_name: isSummaryText, context: materialList, input_messages: observedMessages, parameters: observedFields, output_text: isSummaryText },
  tool: {
    ...stepCommon, tool_name: isSummaryText, receipt_ref: isRunId, tool_version: isRunId,
    arguments: (value) => isPlainObject(value) && fieldsMatch(value, { business_date: isCalendarDay, source: isCitation }),
    returned: materialList, parameters: observedFields, result: observedFields,
  },
}

/**
 * 严格解析一条已脱敏的运行记录 JSON，只做本地结构核对。
 * 步骤关系、脱敏与采集真实性由服务端再校验一次，这里不替服务端承诺成功。
 */
export function parseProjectImportRecord(raw: string): ProjectImportParseResult {
  if (new TextEncoder().encode(raw).byteLength > MAX_IMPORT_BYTES) return { ok: false, code: 'too_large' }
  const trimmed = raw.trim()
  if (!trimmed) return { ok: false, code: 'empty' }
  let parsed: unknown
  try {
    parsed = JSON.parse(trimmed)
  } catch {
    return { ok: false, code: 'invalid_json' }
  }
  if (!isPlainObject(parsed)) return { ok: false, code: 'not_object' }

  // 平台执行关联只能由服务端产生，导入记录自带即为非法字段，先于白名单单独拒绝。
  if ('execution' in parsed) return { ok: false, code: 'forbidden_execution', detail: 'execution' }

  for (const key of Object.keys(parsed)) {
    if (!TOP_LEVEL_KEYS.has(key)) return { ok: false, code: 'unexpected_field', detail: key }
  }

  if (!isRunId(parsed.run_id)) return { ok: false, code: 'invalid_run_id' }
  if (!SOURCES.includes(parsed.source as (typeof SOURCES)[number])) {
    return { ok: false, code: 'invalid_source' }
  }
  if (!COVERAGES.includes(parsed.coverage as (typeof COVERAGES)[number])) {
    return { ok: false, code: 'invalid_coverage' }
  }
  if (parsed.status !== undefined && !STATUSES.includes(parsed.status as (typeof STATUSES)[number])) {
    return { ok: false, code: 'invalid_status' }
  }
  if (parsed.collector !== undefined && parsed.collector !== null && !isRunId(parsed.collector)) {
    return { ok: false, code: 'invalid_metadata', detail: 'collector' }
  }
  if (
    parsed.final_output_summary !== undefined &&
    parsed.final_output_summary !== null &&
    !isSummaryText(parsed.final_output_summary)
  ) {
    return { ok: false, code: 'invalid_metadata', detail: 'final_output_summary' }
  }
  if (parsed.started_at !== undefined && parsed.started_at !== null && !isIsoTime(parsed.started_at)) {
    return { ok: false, code: 'invalid_time', detail: 'started_at' }
  }
  if (parsed.ended_at !== undefined && parsed.ended_at !== null && !isIsoTime(parsed.ended_at)) {
    return { ok: false, code: 'invalid_time', detail: 'ended_at' }
  }
  if (!timeOrderValid(parsed)) return { ok: false, code: 'invalid_time', detail: 'ended_at' }

  if (!Array.isArray(parsed.steps)) return { ok: false, code: 'invalid_steps' }
  if (parsed.steps.length > MAX_IMPORT_STEPS) return { ok: false, code: 'too_many_steps' }
  const ids = new Set<string>()
  for (const step of parsed.steps) {
    if (!isPlainObject(step) || !isRunId(step.id)) return { ok: false, code: 'invalid_steps' }
    if (ids.has(step.id)) return { ok: false, code: 'duplicate_step_id', detail: step.id }
    ids.add(step.id)
    if (!STEP_KINDS.includes(step.kind as (typeof STEP_KINDS)[number])) {
      return { ok: false, code: 'invalid_step_kind', detail: String(step.kind) }
    }
    if (step.status !== undefined && !STEP_STATUSES.includes(step.status as (typeof STEP_STATUSES)[number])) {
      return { ok: false, code: 'invalid_step_status', detail: String(step.status) }
    }
    if (step.trace !== undefined && step.trace !== null && !isStepTrace(step.trace)) {
      return { ok: false, code: 'invalid_step_trace', detail: step.id }
    }
    if (!fieldsMatch(step, stepFields[step.kind as (typeof STEP_KINDS)[number]]) || !timeOrderValid(step)) {
      return { ok: false, code: 'invalid_steps', detail: step.id }
    }
  }

  if (parsed.missing_step_ids !== undefined) {
    if (
      !Array.isArray(parsed.missing_step_ids) ||
      parsed.missing_step_ids.length > MAX_MISSING_STEP_IDS ||
      !parsed.missing_step_ids.every(isRunId)
    ) {
      return { ok: false, code: 'invalid_missing_steps' }
    }
  }

  const capture = parsed.framework_capture
  if (capture !== undefined && capture !== null && !isFrameworkCapture(capture)) {
    return { ok: false, code: 'invalid_framework_capture' }
  }

  const annotations = parsed.annotations
  if (annotations !== undefined && annotations !== null && !isRunAnnotations(annotations)) {
    return { ok: false, code: 'invalid_annotations' }
  }

  return { ok: true, record: parsed as unknown as AssessmentRunImport }
}

export type ImportRecordSummary = Readonly<{
  runId: string
  source: AssessmentRunImport['source']
  collector: string | null
  coverage: AssessmentRunImport['coverage']
  status: AssessmentRunImport['status']
  stepCount: number
  steps: readonly { id: string; kind: string; status: string }[]
  missingStepIds: readonly string[]
  /** 提交方声明的采集构建摘要；未声明为 null。 */
  declaredBuildSha256: string | null
  /** 是否带框架采集声明，仅用于说明来源语义，不证明真实执行。 */
  hasFrameworkCapture: boolean
  frameworkName: string | null
  answerText: string | null
  answerStepId: string | null
  /** 引用出处摘要；未采到引用为 null。 */
  citation: { sourceId: string; versionId: string; page: number } | null
  /** 提交方自报的最终输出摘要，不等同于可判答复。 */
  finalOutputSummary: string | null
  annotationsSourceRef: string | null
  /** 实收 0 步、提交方自报部分轨迹或声明了缺失步骤。绝不虚构步骤。 */
  partialEvidence: boolean
}>

/** 提炼左侧「摘要优先」核对所需的全部字段，只读已解析记录，不做任何补齐。 */
export function summarizeImportRecord(record: AssessmentRunImport): ImportRecordSummary {
  const capture = record.framework_capture ?? null
  const answer = record.annotations?.answer ?? null
  const citation = answer?.citation ?? null
  const missingStepIds = record.missing_step_ids ?? []
  return Object.freeze({
    runId: record.run_id,
    source: record.source,
    collector: record.collector ?? null,
    coverage: record.coverage,
    status: record.status,
    stepCount: record.steps.length,
    steps: record.steps.map((step) => ({ id: step.id, kind: step.kind, status: step.status })),
    missingStepIds,
    declaredBuildSha256: capture?.build_sha256 ?? null,
    hasFrameworkCapture: capture !== null,
    frameworkName: capture?.framework ?? null,
    answerText: typeof answer?.text === 'string' && answer.text.trim() ? answer.text : null,
    answerStepId: answer?.step_id ?? null,
    citation: citation
      ? { sourceId: citation.source_id, versionId: citation.version_id, page: citation.page }
      : null,
    finalOutputSummary:
      typeof record.final_output_summary === 'string' && record.final_output_summary.trim()
        ? record.final_output_summary
        : null,
    annotationsSourceRef: record.annotations?.source_ref ?? null,
    partialEvidence:
      record.coverage === 'partial' || record.steps.length === 0 || missingStepIds.length > 0,
  })
}

/** 冻结计划绑定的助手构建摘要：记录声明的构建只与它比较，不与任何外部来源比较。 */
export function planBuildSha256(plan: FrozenAssessment): string {
  return plan.manifest.version.build_sha256
}

/**
 * 仅比较记录声明的采集构建与所选冻结计划绑定构建。
 * 一致只表示摘要相符，不认证外部来源、真实执行或业务回执。
 */
export function resolveBuildMatch(
  summary: Pick<ImportRecordSummary, 'declaredBuildSha256'> | null,
  plan: FrozenAssessment | null,
): BuildMatchState {
  if (!plan) return 'unknown_plan'
  if (!summary?.declaredBuildSha256) return 'undeclared'
  return summary.declaredBuildSha256 === planBuildSha256(plan) ? 'match' : 'mismatch'
}

/** 版本号统一成 vN 写法：已带 v 前缀的登记编号保持原样。 */
export function planVersionTag(versionId: string): string {
  return /^v/i.test(versionId) ? versionId : 'v' + versionId
}

export type FrozenPlanOption = Readonly<{
  assessmentId: string
  goal: string
  /** 计划名称 + 版本号 + 项目名，版本号与项目名之间保留 " · " 分隔符。 */
  label: string
  suiteLabel: string
  projectLabel: string
  buildLabel: string
  buildSha256: string
  manifestSha256: string
  caseIds: readonly string[]
}>

export function describeFrozenPlan(plan: FrozenAssessment, projectName: string): FrozenPlanOption {
  const manifest = plan.manifest
  const version = manifest.version
  const projectLabel = projectName.trim() || manifest.project_id
  return Object.freeze({
    assessmentId: manifest.id,
    goal: manifest.goal,
    label: manifest.suite_title + ' ' + planVersionTag(version.id) + ' · ' + projectLabel,
    suiteLabel: manifest.suite_title + '（' + manifest.suite_id + '/' + manifest.suite_version_id + '）',
    projectLabel,
    buildLabel: version.agent_id + ' ' + version.name + ' · ' + manifest.environment.name,
    buildSha256: version.build_sha256,
    manifestSha256: plan.manifest_sha256,
    caseIds: manifest.scenarios.map((scenario) => scenario.case.id),
  })
}

export type ImportTarget = Readonly<{
  assessmentId: string
  caseId: string
  caseInputText: string
  caseExpected: string
  criteria: readonly { id: string; condition: string; requiredEvidence: string }[]
  sources: readonly { sourceId: string; versionId: string; page: number; title: string | null; text: string | null }[]
}>

/** 目标题目与判断依据一律由冻结计划读取，不接受记录自带的题目编号或标准。 */
export function describeImportTarget(plan: FrozenAssessment, caseId: string): ImportTarget | null {
  const scenario = plan.manifest.scenarios.find((item) => item.case.id === caseId)
  if (!scenario) return null
  const locations = [scenario.case.source, ...scenario.checks.map((check) => check.source)]
    .filter((location): location is NonNullable<typeof location> => Boolean(location))
  const seen = new Set<string>()
  const sources = locations
    .filter((location) => {
      const key = location.source_id + '/' + location.version_id + '/' + location.page
      if (seen.has(key)) return false
      seen.add(key)
      return true
    })
    .map(location => {
      const source = plan.manifest.sources.find(item => item.source_id === location.source_id &&
        item.version_id === location.version_id && item.page === location.page)
      return { sourceId: location.source_id, versionId: location.version_id, page: location.page,
        title: source?.title ?? null, text: source?.text || null }
    })
  return Object.freeze({
    assessmentId: plan.manifest.id,
    caseId: scenario.case.id,
    caseInputText: scenario.case.input_text,
    caseExpected: scenario.case.expected,
    criteria: scenario.checks.map((check) => ({
      id: check.id,
      condition: check.condition,
      requiredEvidence: check.required_evidence,
    })),
    sources,
  })
}

export function matchesRunBinding(
  binding: FrozenAssessmentRun['snapshot']['binding'], plan: FrozenAssessment, caseId: string,
) {
  const { manifest, manifest_sha256: digest } = plan
  return binding.project_id === manifest.project_id && binding.assessment_id === manifest.id &&
    binding.case_id === caseId && binding.plan_sha256 === digest &&
    binding.agent_id === manifest.version.agent_id && binding.version_id === manifest.version.id &&
    binding.environment_id === manifest.environment.id
}

function recordedTime(value: string) {
  const match = /^(.*:\d\d)(?:\.(\d+))?(Z|[+-]\d\d:\d\d)$/i.exec(value)
  if (!match) return value
  return `${Date.parse(match[1] + match[3])}/${(match[2] ?? '').padEnd(6, '0').slice(0, 6)}`
}

// Match the wire record, accounting for defaults and normalization of timestamps and missing IDs.
function sameObservedValue(expected: unknown, actual: unknown, field = '', exact = false): boolean {
  if (Object.is(expected, actual) || (expected === 0 && actual === 0)) return true
  if (!exact && (expected === undefined || actual === undefined)) {
    const present = expected === undefined ? actual : expected
    return present === null || (field === 'status' && present === 'unknown') ||
      (['access', 'depends_on', 'missing_step_ids'].includes(field) && Array.isArray(present) && !present.length)
  }
  if (!exact && typeof expected === 'string' && typeof actual === 'string' && ['started_at', 'ended_at'].includes(field)) {
    return recordedTime(expected) === recordedTime(actual)
  }
  if (Array.isArray(expected) && Array.isArray(actual)) {
    const items = !exact && field === 'missing_step_ids' ? [...expected].sort() : expected
    return items.length === actual.length && items.every((item, index) => sameObservedValue(item, actual[index], '', exact))
  }
  if (!expected || !actual || typeof expected !== 'object' || typeof actual !== 'object' ||
    Array.isArray(expected) || Array.isArray(actual)) return false
  const before = expected as Record<string, unknown>
  const after = actual as Record<string, unknown>
  const preserveKeys = exact || ['parameters', 'result'].includes(field)
  return [...new Set([...Object.keys(before), ...Object.keys(after)])].every(
    key => sameObservedValue(Object.hasOwn(before, key) ? before[key] : undefined,
      Object.hasOwn(after, key) ? after[key] : undefined, key, preserveKeys),
  )
}

export function matchesImportedRun(
  run: FrozenAssessmentRun, plan: FrozenAssessment, caseId: string, submitted: AssessmentRunImport,
) {
  return /^[a-f0-9]{64}$/.test(run.sha256) && matchesRunBinding(run.snapshot.binding, plan, caseId) &&
    sameObservedValue(submitted, run.snapshot.evidence)
}

/** 保存请求与响应的目标快照：用于判定迟到响应是否仍属于当前目标。 */
export type ImportSaveSnapshot = Readonly<{
  projectId: string
  assessmentId: string
  caseId: string
  recordText: string
}>

/**
 * 判定一次保存响应是否已经过期。
 * 序号变化（用户改了记录、换了计划或题目、离开页面）、组件卸载，或目标快照已经改变时，
 * 必须静默丢弃迟到响应：不得覆盖新目标的预览态，不得把新目标标成「已保存」，也不得清空输入。
 */
export function isStaleSaveResponse(input: {
  mounted: boolean
  seq: number
  currentSeq: number
  snapshot: ImportSaveSnapshot
  current: ImportSaveSnapshot
}): boolean {
  if (!input.mounted) return true
  if (input.seq !== input.currentSeq) return true
  return (
    input.snapshot.projectId !== input.current.projectId ||
    input.snapshot.assessmentId !== input.current.assessmentId ||
    input.snapshot.caseId !== input.current.caseId ||
    input.snapshot.recordText !== input.current.recordText
  )
}

export type ImportAccessState = 'pending' | 'ready' | 'failed'

export type SaveBlocker =
  | 'saving'
  | 'no_plan'
  | 'no_case'
  | 'sign_in_required'
  | 'access_failed'
  | 'access_checking'
  | 'read_only'
  | 'write_denied'
  | 'no_record'
  | 'invalid_record'
  | 'build_mismatch'
  | 'consent_missing'

/**
 * 只有记录、构建与当前授权全部有效时，写操作才可以进入权限重核。
 */
/** 写权限核对失败或已失效时，按钮仍可点击：先重新核对权限，通过后才真正写入。 */
export function isRetryableBlocker(blocker: SaveBlocker | null): boolean {
  return blocker === 'access_failed' || blocker === 'write_denied'
}

export function resolveSaveBlocker(input: {
  parsed: ProjectImportParseResult
  plan: FrozenAssessment | null
  caseId: string
  buildMatch: BuildMatchState
  authenticated: boolean
  access: ImportAccessState
  canWrite: boolean
  writeDenied: boolean
  consent: boolean
  phase: ImportSavePhase
}): SaveBlocker | null {
  if (input.phase === 'checking' || input.phase === 'saving') return 'saving'
  if (!input.authenticated) return 'sign_in_required'
  if (!input.plan) return 'no_plan'
  if (!input.caseId || !describeImportTarget(input.plan, input.caseId)) return 'no_case'
  if (input.access === 'ready' && !input.writeDenied && !input.canWrite) return 'read_only'
  if (!input.parsed.ok) return input.parsed.code === 'empty' ? 'no_record' : 'invalid_record'
  if (input.buildMatch === 'mismatch') return 'build_mismatch'
  if (!input.consent) return 'consent_missing'
  if (input.access === 'pending') return 'access_checking'
  if (input.access === 'failed') return 'access_failed'
  if (input.writeDenied) return 'write_denied'
  return null
}

/**
 * 授权勾选只在「记录原文 + 目标计划 + 目标题目」这一组合下有效。
 * 更换记录、更换计划或题目、清空都会改变签名，勾选随即失效，必须重新勾选。
 */
export function consentSignature(
  recordText: string,
  assessmentId: string,
  caseId: string,
): string {
  return [assessmentId, caseId, recordText.trim()].join('\u0000')
}

export function isConsentValid(grantedSignature: string, currentSignature: string): boolean {
  return grantedSignature !== '' && grantedSignature === currentSignature
}

export type RunListRow = Readonly<{
  runId: string
  origin: RunOrigin
  originLabel: string
  stepCount: number
  hasRecordedAnswer: boolean
  answerLabel: string
  buildMatch: boolean | null
  buildLabel: string
  source: string
  coverage: string
  status: string
  sha256: string
}>

/** 服务端四个只读字段的真实语义映射；前端不自行推断来源，也不补齐步骤或答复。 */
export function describeRunSummary(row: AssessmentRunSummary, english: boolean): RunListRow {
  const originLabel =
    row.origin === 'product_execution'
      ? english
        ? 'Platform run'
        : '平台试跑'
      : row.origin === 'import_declaration'
        ? english
          ? 'Import declaration'
          : '导入声明'
        : english
          ? 'Unverified record'
          : '未核实记录'
  const buildLabel =
    row.build_match === true
      ? english
        ? 'Build matches'
        : '构建一致'
      : row.build_match === false
        ? english
          ? 'Build mismatch'
          : '构建不符'
        : english
          ? 'Build not declared'
          : '未声明'
  return Object.freeze({
    runId: row.run_id,
    origin: row.origin,
    originLabel,
    stepCount: row.step_count,
    hasRecordedAnswer: row.has_recorded_answer,
    answerLabel: row.has_recorded_answer
      ? english
        ? 'Answer recorded'
        : '有可判答复'
      : english
        ? 'No answer to judge'
        : '无可判答复',
    buildMatch: row.build_match,
    buildLabel,
    source: row.source,
    coverage: row.coverage,
    status: row.status,
    sha256: row.sha256,
  })
}

/**
 * 「填入完整示例」用的合成财报样例：严格匹配 AssessmentRunImport 契约。
 * source 为 synthetic 且带框架采集声明，仅用于演示导入流程，绝非真实执行。
 */
export function buildSampleImportRecord(): AssessmentRunImport {
  const material = {
    source_id: 'sample',
    source_version_id: 'first',
    chunk_id: 'p2-income',
    chunk_version_id: 'c1',
  }
  return {
    run_id: 'b06-complete',
    source: 'synthetic',
    collector: 'b06-fixture',
    coverage: 'complete',
    status: 'completed',
    framework_capture: {
      framework: 'langgraph',
      version: 'fixture-1',
      capture_method: 'b06-fixture',
      source_ref: 'b06-finance-events',
      build_sha256: '2'.repeat(64),
      attempts: [{ id: 'attempt-1', status: 'completed', coverage: 'complete' }],
    },
    steps: [
      { kind: 'node', id: 'root', status: 'completed', trace: { attempt_id: 'attempt-1', node_id: 'workflow' } },
      {
        kind: 'retrieval',
        id: 'recall',
        parent_id: 'root',
        status: 'completed',
        trace: { attempt_id: 'attempt-1', node_id: 'search' },
        retrieved: [material],
      },
      {
        kind: 'rerank',
        id: 'rank',
        parent_id: 'root',
        status: 'completed',
        trace: { attempt_id: 'attempt-1', node_id: 'rank', depends_on: ['recall'] },
        reranked: [{ ...material, rank: 1 }],
      },
      {
        kind: 'tool',
        id: 'read',
        parent_id: 'root',
        status: 'completed',
        tool_name: 'b06-fixture-reader',
        receipt_ref: 'b06-fixture-receipt',
        trace: { attempt_id: 'attempt-1', node_id: 'read' },
        output_summary: '合成资料已读',
      },
      {
        kind: 'model',
        id: 'reply',
        parent_id: 'root',
        status: 'completed',
        model_name: 'b06-example-model',
        output_summary: '120 万元',
        trace: { attempt_id: 'attempt-1', node_id: 'answer', depends_on: ['rank', 'read'] },
        context: [material],
      },
    ],
    annotations: {
      source_ref: 'b06-finance-answer',
      schema_version: '1',
      answer: {
        text: '120 万元',
        step_id: 'reply',
        citation: { source_id: 'sample', version_id: 'first', page: 2 },
      },
      material_steps: { retrieval: 'recall', rerank: 'rank', model: 'reply' },
      access: [{ step_id: 'read', action: 'read', decision: 'allowed' }],
    },
  }
}

export function sampleImportText(): string {
  return JSON.stringify(buildSampleImportRecord(), null, 2)
}

/** 与示例相同、仅改声明构建与编号的记录，用于演示「构建不符」拦截。 */
export function mismatchedBuildText(): string {
  const record = buildSampleImportRecord()
  const capture = record.framework_capture
  if (!capture) return JSON.stringify(record, null, 2)
  return JSON.stringify(
    {
      ...record,
      run_id: 'b06-complete-mismatch',
      framework_capture: { ...capture, build_sha256: '3'.repeat(64) },
    },
    null,
    2,
  )
}
