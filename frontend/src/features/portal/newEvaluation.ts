import type { FrozenAssessment, ScenarioVersion } from '@/api/client'
import type { CitedPage, LocalCheckCase } from './localAnswerCheck.ts'

export type EvaluationMode = 'local' | 'import' | 'trial'
export type BudgetCurrency = 'CNY' | 'USD'

export type ImportedLocalRecord = Readonly<{
  caseId: LocalCheckCase
  answer: string
  page: CitedPage
  excerpt: boolean
  excerptDeclared: boolean | null
  sourceLabel: string | null
  traceId: string | null
}>

export type ImportParseErrorCode =
  | 'empty'
  | 'invalid_json'
  | 'not_object'
  | 'unsupported_case'
  | 'missing_answer'
  | 'answer_too_long'
  | 'invalid_page'
  | 'invalid_excerpt'

export type ImportParseResult =
  | { ok: true; record: ImportedLocalRecord }
  | { ok: false; code: ImportParseErrorCode }

export function parseImportedLocalRecord(raw: string): ImportParseResult {
  const trimmed = raw.trim()
  if (!trimmed) return { ok: false, code: 'empty' }
  let parsed: unknown
  try {
    parsed = JSON.parse(trimmed)
  } catch {
    return { ok: false, code: 'invalid_json' }
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return { ok: false, code: 'not_object' }
  }
  const row = parsed as Record<string, unknown>
  if (row.case_id !== 'income' && row.case_id !== 'expense') {
    return { ok: false, code: 'unsupported_case' }
  }
  if (typeof row.answer !== 'string' || !row.answer.trim()) {
    return { ok: false, code: 'missing_answer' }
  }
  const answer = row.answer.trim()
  if (answer.length > 120) {
    return { ok: false, code: 'answer_too_long' }
  }
  const rawPage = row.page
  if (rawPage !== 2 && rawPage !== 3 && rawPage !== null && rawPage !== undefined) {
    return { ok: false, code: 'invalid_page' }
  }
  if (row.excerpt !== undefined && typeof row.excerpt !== 'boolean') {
    return { ok: false, code: 'invalid_excerpt' }
  }
  const page: CitedPage = rawPage === 2 || rawPage === 3 ? rawPage : 0
  // Omitted excerpt MUST remain unprovided (false), never silently upgraded to true.
  const excerptDeclared: boolean | null = row.excerpt === undefined ? null : row.excerpt
  const excerpt = page === 0 ? false : excerptDeclared === true
  const sourceLabel =
    typeof row.source_label === 'string' && row.source_label.trim()
      ? row.source_label.trim().slice(0, 120)
      : null
  const traceId =
    typeof row.trace_id === 'string' && row.trace_id.trim()
      ? row.trace_id.trim().slice(0, 120)
      : null

  return {
    ok: true,
    record: Object.freeze({
      caseId: row.case_id,
      answer,
      page,
      excerpt,
      excerptDeclared,
      sourceLabel,
      traceId,
    }),
  }
}

const BUDGET_PATTERN = /^(\d{1,12})(?:\.(\d{1,2}))?$/
const CALLS_PATTERN = /^\d{1,6}$/
const MAX_SAFE_CENTS = BigInt(Number.MAX_SAFE_INTEGER)

export function parseBudgetCapCents(raw: string): { ok: true; cents: number } | { ok: false } {
  const text = raw.trim()
  const match = BUDGET_PATTERN.exec(text)
  if (!match) return { ok: false }
  const whole = BigInt(match[1])
  const frac = BigInt((match[2] ?? '').padEnd(2, '0'))
  const cents = whole * 100n + frac
  if (cents > MAX_SAFE_CENTS) return { ok: false }
  return { ok: true, cents: Number(cents) }
}

export function parseCallLimit(raw: string): { ok: true; calls: number } | { ok: false } {
  const text = raw.trim()
  if (!CALLS_PATTERN.test(text)) return { ok: false }
  const calls = Number(text)
  if (!Number.isSafeInteger(calls) || calls < 0 || calls > 100_000) return { ok: false }
  return { ok: true, calls }
}

export function currencySymbol(currency: BudgetCurrency): string {
  return currency === 'USD' ? '$' : '¥'
}

export function formatCentsAmount(cents: number, currency: BudgetCurrency): string {
  const safe = Math.max(0, Math.trunc(cents))
  const whole = Math.floor(safe / 100)
  const frac = String(safe % 100).padStart(2, '0')
  return `${currencySymbol(currency)}${whole}.${frac} ${currency}`
}

export function formatMicrosAmount(micros: number | bigint, currency: BudgetCurrency): string {
  const raw = typeof micros === 'bigint' ? micros : BigInt(Math.trunc(micros))
  const safe = raw < 0n ? 0n : raw
  const whole = safe / 1_000_000n
  const rem = safe % 1_000_000n
  const padded = rem.toString().padStart(6, '0')
  const trimmedFrac = padded.replace(/0+$/, '')
  const frac = trimmedFrac.length <= 2 ? padded.slice(0, 2) : trimmedFrac
  return `${currencySymbol(currency)}${whole.toString()}.${frac} ${currency}`
}

export type CallQuoteLike = {
  charge: {
    kind: 'actual' | 'estimated' | 'unknown'
    currency: BudgetCurrency
    amount_micros: number | null
  }
  reserve_micros: number
}

export type ExecutionPricingLike = {
  lookup: CallQuoteLike
  participant: CallQuoteLike
  marker: CallQuoteLike | null
  foreign_marker: CallQuoteLike | null
  evaluator: CallQuoteLike
}

export type BudgetPreviewEvaluation =
  | {
      ok: false
      reason: 'quote_currency_mismatch'
      planCurrency: BudgetCurrency
      chargeCurrencies: readonly BudgetCurrency[]
    }
  | {
      ok: true
      quoteCurrency: BudgetCurrency
      reserveTotalMicros: bigint
      estimatedTotalMicros: bigint
      hasEstimated: boolean
      hasUnknown: boolean
    }
  | {
      ok: false
      reason: 'currency_mismatch' | 'below_reserve' | 'incoherent_reserve'
      quoteCurrency: BudgetCurrency
      userCurrency: BudgetCurrency
      reserveTotalMicros: bigint
      estimatedTotalMicros: bigint
      hasEstimated: boolean
      hasUnknown: boolean
    }

export function evaluateBudgetAgainstPreview(
  userCapCents: number,
  userCurrency: BudgetCurrency,
  pricing: ExecutionPricingLike,
  budgetCurrency: BudgetCurrency,
): BudgetPreviewEvaluation {
  const quotes = [
    pricing.lookup,
    pricing.participant,
    pricing.marker,
    pricing.foreign_marker,
    pricing.evaluator,
  ].filter((q): q is CallQuoteLike => q !== null)
  const chargeCurrencies = [...new Set(quotes.map(quote => quote.charge.currency))].sort()
  if (chargeCurrencies.some(currency => currency !== budgetCurrency)) {
    return { ok: false, reason: 'quote_currency_mismatch', planCurrency: budgetCurrency, chargeCurrencies }
  }

  let reserveTotalMicros = 0n
  let estimatedTotalMicros = 0n
  let hasEstimated = false
  let hasUnknown = false
  let hasIncoherentReserve = false

  for (const q of quotes) {
    const reserve = BigInt(Math.max(0, Math.trunc(q.reserve_micros)))
    reserveTotalMicros += reserve
    if ((q.charge.kind === 'estimated' || q.charge.kind === 'actual') && q.charge.amount_micros !== null) {
      hasEstimated = true
      const knownAmount = BigInt(Math.max(0, Math.trunc(q.charge.amount_micros)))
      estimatedTotalMicros += knownAmount
      if (reserve < knownAmount) hasIncoherentReserve = true
    } else if (q.charge.kind === 'unknown') {
      hasUnknown = true
    }
  }

  if (hasIncoherentReserve) {
    return {
      ok: false,
      reason: 'incoherent_reserve',
      quoteCurrency: budgetCurrency,
      userCurrency,
      reserveTotalMicros,
      estimatedTotalMicros,
      hasEstimated,
      hasUnknown,
    }
  }

  if (userCurrency !== budgetCurrency) {
    return {
      ok: false,
      reason: 'currency_mismatch',
      quoteCurrency: budgetCurrency,
      userCurrency,
      reserveTotalMicros,
      estimatedTotalMicros,
      hasEstimated,
      hasUnknown,
    }
  }

  const userCapMicros = BigInt(Math.max(0, Math.trunc(userCapCents))) * 10_000n
  if (userCapMicros < reserveTotalMicros) {
    return {
      ok: false,
      reason: 'below_reserve',
      quoteCurrency: budgetCurrency,
      userCurrency,
      reserveTotalMicros,
      estimatedTotalMicros,
      hasEstimated,
      hasUnknown,
    }
  }

  return {
    ok: true,
    quoteCurrency: budgetCurrency,
    reserveTotalMicros,
    estimatedTotalMicros,
    hasEstimated,
    hasUnknown,
  }
}

export type ResolutionResult<T> =
  | { status: 'none' }
  | { status: 'unique'; item: T }
  | { status: 'ambiguous'; count: number; items: readonly T[] }

export type AssessmentBindingKey = {
  agentId: string
  versionId: string
  suiteId: string
  suiteVersionId: string
}

export type MinimalAssessmentSummary = {
  id: string
  agent_id: string
  version_id: string
  suite_id: string
  suite_version_id: string
  manifest_sha256: string
}

export function filterAssessmentSummaries<T extends MinimalAssessmentSummary>(
  assessments: readonly T[],
  key: AssessmentBindingKey,
): T[] {
  if (!key.agentId || !key.versionId || !key.suiteId || !key.suiteVersionId) return []
  return assessments.filter(
    (item) =>
      item.agent_id === key.agentId &&
      item.version_id === key.versionId &&
      item.suite_id === key.suiteId &&
      item.suite_version_id === key.suiteVersionId,
  )
}

export type FrozenAssessmentLike = {
  manifest_sha256: string
  manifest: {
    id: string
    project_id: string
    suite_id: string
    suite_version_id: string
    version: {
      id: string
      agent_id: string
      environment_id: string
      build_sha256: string
      source_commit: string
    }
    rule: { id: string; version_id: string }
    scenarios: readonly { case: { id: string } }[]
    sources: readonly { source_id: string; version_id: string; page: number; sha256?: string }[]
  }
}

export type AssessmentMatchTarget = {
  project: string
  agentId: string
  versionId: string
  buildSha256: string
  environmentId: string
  suiteId: string
  suiteVersionId: string
  ruleId: string
  ruleVersionId: string
  caseId: string
  caseSource?: { source_id: string; version_id: string; page: number } | null
  caseSourceSha256?: string | null
}

export function resolveBoundAssessments<T extends FrozenAssessmentLike>(
  assessments: readonly T[],
  target: AssessmentMatchTarget,
): ResolutionResult<T> {
  if (!target.project || !target.agentId || !target.versionId || !target.caseId) {
    return { status: 'none' }
  }
  const matched = assessments.filter((entry) => {
    const m = entry.manifest
    if (
      m.project_id !== target.project ||
      m.version.agent_id !== target.agentId ||
      m.version.id !== target.versionId ||
      m.version.build_sha256 !== target.buildSha256 ||
      m.version.environment_id !== target.environmentId ||
      m.suite_id !== target.suiteId ||
      m.suite_version_id !== target.suiteVersionId ||
      m.rule.id !== target.ruleId ||
      m.rule.version_id !== target.ruleVersionId
    ) {
      return false
    }
    if (!m.scenarios.some((s) => s.case.id === target.caseId)) return false
    if (target.caseSource) {
      const src = target.caseSource
      const hasSource = m.sources.some(
        (s) =>
          s.source_id === src.source_id &&
          s.version_id === src.version_id &&
          s.page === src.page &&
          (!target.caseSourceSha256 || s.sha256 === target.caseSourceSha256),
      )
      if (!hasSource) return false
    }
    return true
  })
  if (matched.length === 0) return { status: 'none' }
  if (matched.length === 1) return { status: 'unique', item: matched[0] }
  return { status: 'ambiguous', count: matched.length, items: matched }
}

function samePublishedValue(a: unknown, b: unknown): boolean {
  if (a === b || a == null && b == null) return true
  if (Array.isArray(a) && Array.isArray(b)) {
    return a.length === b.length && a.every((item, index) => samePublishedValue(item, b[index]))
  }
  if (!isRecord(a) || !isRecord(b)) return false
  return [...new Set([...Object.keys(a), ...Object.keys(b)])].every(key => samePublishedValue(a[key], b[key]))
}

export function matchesPublishedAssessment(
  assessment: FrozenAssessment, selection: ScenarioVersion['snapshot'], caseId: string,
) {
  const published = selection.cases.find(item => item.id === caseId)
  const frozen = assessment.manifest.scenarios.find(item => item.case.id === caseId)
  if (!published || !frozen || !samePublishedValue(published, frozen.case) ||
    !samePublishedValue(selection.rule, assessment.manifest.rule)) return false
  const criteria = buildCasePreviewCriteria(published, selection.rule.criteria, selection.sources)
  if (!criteria.length || frozen.checks.length !== criteria.length) return false
  const sourceMatches = (location: SourceLocationLike | null | undefined) => {
    if (!location) return true
    const from = resolveSourceExcerpt(location, selection.sources)
    const to = resolveSourceExcerpt(location, assessment.manifest.sources)
    return from.status === 'matched' && to.status === 'matched' && Boolean(from.excerpt.sha256) &&
      from.excerpt.sha256 === to.excerpt.sha256 && from.excerpt.text === to.excerpt.text
  }
  return sourceMatches(published.source) && criteria.every(criterion => {
    const stored = frozen.checks.find(item => item.id === criterion.criterionId)
    const location = criterion.source.status === 'missing_source' ? null : criterion.source.location
    return stored && stored.condition === criterion.condition && samePublishedValue(stored.source, location) &&
      !stored.basis && sourceMatches(location)
  })
}

export type MinimalFrozenModelConnection = {
  sha256: string
  snapshot: {
    name: string
    version: string
    registration: {
      project_id: string
      agent_id: string
      version_id: string
      environment_id: string
      build_sha256: string
      source_commit: string
      local_run_available: boolean
    }
  }
}

export type ModelConnectionMatchTarget = {
  project: string
  agentId: string
  versionId: string
  buildSha256: string
  environmentId: string
  sourceCommit?: string
}

export function resolveBoundModelConnections<T extends MinimalFrozenModelConnection>(
  connections: readonly T[],
  target: ModelConnectionMatchTarget,
): ResolutionResult<T> {
  if (!target.project || !target.agentId || !target.versionId) return { status: 'none' }
  const matched = connections.filter((entry) => {
    const reg = entry.snapshot.registration
    return (
      reg.project_id === target.project &&
      reg.agent_id === target.agentId &&
      reg.version_id === target.versionId &&
      reg.build_sha256 === target.buildSha256 &&
      reg.environment_id === target.environmentId &&
      reg.local_run_available &&
      (!target.sourceCommit || reg.source_commit === target.sourceCommit)
    )
  })
  if (matched.length === 0) return { status: 'none' }
  if (matched.length === 1) return { status: 'unique', item: matched[0] }
  return { status: 'ambiguous', count: matched.length, items: matched }
}

export type LookupMaterialLike = {
  source_id: string
  version_id: string
  page: number
  title: string
  sha256: string
}

export type ToolAvailabilityLike<M extends LookupMaterialLike = LookupMaterialLike> = {
  expected_business_date: string
  materials: readonly M[]
}

export type LookupMaterialMatchTarget = {
  source_id: string
  version_id: string
  page: number
  sha256?: string | null
}

export type BoundToolMaterial<
  T extends ToolAvailabilityLike<M>,
  M extends LookupMaterialLike,
> = {
  tool: T
  material: M
}

export function resolveBoundLookupMaterial<
  T extends ToolAvailabilityLike<M>,
  M extends LookupMaterialLike,
>(
  tools: readonly T[],
  target: LookupMaterialMatchTarget | null | undefined,
): ResolutionResult<BoundToolMaterial<T, M>> {
  if (!target || tools.length === 0) return { status: 'none' }
  const matched: BoundToolMaterial<T, M>[] = []
  for (const tool of tools) {
    for (const material of tool.materials) {
      if (
        material.source_id === target.source_id &&
        material.version_id === target.version_id &&
        material.page === target.page &&
        (!target.sha256 || material.sha256 === target.sha256)
      ) {
        matched.push({ tool, material })
      }
    }
  }
  if (matched.length === 0) return { status: 'none' }
  if (matched.length === 1) return { status: 'unique', item: matched[0] }
  return { status: 'ambiguous', count: matched.length, items: matched }
}

export type SourceLocationLike = {
  source_id: string
  version_id: string
  page: number
}

export type SourceExcerptLike = SourceLocationLike & {
  title: string
  text: string
  sha256?: string
}

export type RuleCriterionLike = {
  id: string
  condition: string
  method?: 'amount' | 'citation_page' | 'refusal' | null
}

export type CaseResultCheckLike = {
  criterion_id: string
  required: boolean
  expected?: string | null
  source?: SourceLocationLike | null
}

export type EvaluationCaseLike = {
  id: string
  expected: string
  critical: boolean
  criterion_id: string
  source?: SourceLocationLike | null
  result_checks?: readonly CaseResultCheckLike[] | null
}

export type ResolvedCheckSource =
  | { status: 'matched'; location: SourceLocationLike; excerpt: SourceExcerptLike }
  | { status: 'missing_excerpt'; location: SourceLocationLike }
  | { status: 'missing_source' }

export type ResolvedCaseCriterion = {
  criterionId: string
  condition: string
  method: 'amount' | 'citation_page' | 'refusal' | null
  bindingMode: 'explicit' | 'legacy'
  required: boolean | null
  expected: string | null
  source: ResolvedCheckSource
}

function isCitationCriterion(id: string, method: RuleCriterionLike['method']): boolean {
  if (method === 'citation_page') return true
  const lower = id.trim().toLowerCase()
  return lower === 'page' || lower === 'citation' || lower === 'citation_page'
}

export function resolveSourceExcerpt(
  location: SourceLocationLike | null | undefined,
  sources: readonly SourceExcerptLike[],
): ResolvedCheckSource {
  if (!location) return { status: 'missing_source' }
  const matched = sources.find(
    (s) =>
      s.source_id === location.source_id &&
      s.version_id === location.version_id &&
      s.page === location.page,
  )
  if (matched && matched.text.trim().length > 0) {
    return { status: 'matched', location, excerpt: matched }
  }
  return { status: 'missing_excerpt', location }
}

export function buildCasePreviewCriteria(
  evalCase: EvaluationCaseLike,
  ruleCriteria: readonly RuleCriterionLike[],
  sources: readonly SourceExcerptLike[],
): ResolvedCaseCriterion[] {
  const criteriaById = new Map(ruleCriteria.map((c) => [c.id, c]))

  if (evalCase.result_checks && evalCase.result_checks.length > 0) {
    return evalCase.result_checks.map((chk) => {
      const def = criteriaById.get(chk.criterion_id)
      const method = def?.method ?? null
      const explicitExpected =
        typeof chk.expected === 'string' && chk.expected.trim().length > 0 ? chk.expected.trim() : null
      return {
        criterionId: chk.criterion_id,
        condition: def?.condition ?? chk.criterion_id,
        method,
        bindingMode: 'explicit',
        required: chk.required,
        expected: explicitExpected,
        source: resolveSourceExcerpt(chk.source ?? null, sources),
      }
    })
  }

  // Legacy single-criterion case: bind ONLY evalCase.criterion_id, never infer required from critical,
  // and never copy case.expected onto a citation_page criterion.
  if (!evalCase.criterion_id) return []
  const def = criteriaById.get(evalCase.criterion_id)
  const method = def?.method ?? null
  const legacyExpected = isCitationCriterion(evalCase.criterion_id, method)
    ? null
    : evalCase.expected.trim() || null
  return [
    {
      criterionId: evalCase.criterion_id,
      condition: def?.condition ?? evalCase.criterion_id,
      method,
      bindingMode: 'legacy',
      required: null,
      expected: legacyExpected,
      source: resolveSourceExcerpt(evalCase.source ?? null, sources),
    },
  ]
}

export function collectAdditionalCheckSources(
  mainSource: SourceLocationLike | null | undefined,
  criteria: readonly ResolvedCaseCriterion[],
): ResolvedCheckSource[] {
  const seen = new Set<string>()
  if (mainSource) {
    seen.add(`${mainSource.source_id}|${mainSource.version_id}|${mainSource.page}`)
  }
  const extra: ResolvedCheckSource[] = []
  for (const item of criteria) {
    if (item.source.status === 'missing_source') continue
    const loc = item.source.location
    const key = `${loc.source_id}|${loc.version_id}|${loc.page}`
    if (seen.has(key)) continue
    seen.add(key)
    extra.push(item.source)
  }
  return extra
}

export type ExpectedPreviewBinding = {
  requestId: string
  requestMode?: 'independent' | 'session'
  planned?: number
  maxRetries?: number
  applyMarker?: boolean
  project: string
  assessmentId: string
  manifestSha256: string
  agentId: string
  versionId: string
  buildSha256: string
  environmentId: string
  caseId: string
  connectionName: string
  connectionVersion: string
  connectionSha256: string
  lookupBusinessDate: string
  sourceId: string
  sourceVersionId: string
  sourcePage: number
  sourceSha256: string
}

export type ServerPreviewValidationResult =
  | { ok: true }
  | { ok: false; kind: 'malformed' | 'mismatch'; mismatches: readonly string[] }

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function isNonEmptyString(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0
}

function isNonNegSafeInt(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0
}

function isCurrency(value: unknown): value is BudgetCurrency {
  return value === 'CNY' || value === 'USD'
}

function validateCallQuote(raw: unknown, field: string, errors: string[]): void {
  if (!isRecord(raw)) {
    errors.push(field)
    return
  }
  if (!isNonNegSafeInt(raw.reserve_micros)) {
    errors.push(`${field}.reserve_micros`)
  }
  if (!isRecord(raw.charge)) {
    errors.push(`${field}.charge`)
    return
  }
  const { kind, currency, amount_micros } = raw.charge
  if (kind !== 'actual' && kind !== 'estimated' && kind !== 'unknown') {
    errors.push(`${field}.charge.kind`)
    return
  }
  if (!isCurrency(currency)) {
    errors.push(`${field}.charge.currency`)
  }
  if (kind === 'unknown') {
    if (amount_micros !== null) {
      errors.push(`${field}.charge.amount_micros`)
    }
  } else if (!isNonNegSafeInt(amount_micros)) {
    errors.push(`${field}.charge.amount_micros`)
  } else if (isNonNegSafeInt(raw.reserve_micros) && raw.reserve_micros < amount_micros) {
    // Every known fee item (estimated or actual) MUST reserve at least its own amount;
    // surplus on another item cannot mask an under-reserved item.
    errors.push(`${field}.reserve_below_amount`)
  }
}

export function validateServerPreviewResponse(
  raw: unknown,
  expected: ExpectedPreviewBinding,
): ServerPreviewValidationResult {
  const structuralErrors: string[] = []
  if (!isRecord(raw)) {
    return { ok: false, kind: 'malformed', mismatches: ['response'] }
  }
  if (!isNonEmptyString(raw.plan_sha256)) structuralErrors.push('plan_sha256')
  if (!isRecord(raw.plan)) {
    structuralErrors.push('plan')
    return { ok: false, kind: 'malformed', mismatches: structuralErrors }
  }
  const plan = raw.plan
  const request = isRecord(plan.request) ? plan.request : null
  const binding = isRecord(plan.binding) ? plan.binding : null
  const selection = isRecord(plan.selection) ? plan.selection : null
  const selConn = selection && isRecord(selection.connection) ? selection.connection : null
  const selLookup = selection && isRecord(selection.lookup) ? selection.lookup : null
  const selLookupSource = selLookup && isRecord(selLookup.source) ? selLookup.source : null
  const connection = isRecord(plan.connection) ? plan.connection : null
  const connSnapshot = connection && isRecord(connection.snapshot) ? connection.snapshot : null
  const connReg = connSnapshot && isRecord(connSnapshot.registration) ? connSnapshot.registration : null
  const environment = isRecord(plan.environment) ? plan.environment : null
  const source = isRecord(plan.source) ? plan.source : null
  const access = isRecord(plan.access) ? plan.access : null
  const budget = isRecord(plan.budget) ? plan.budget : null
  const pricing = isRecord(plan.pricing) ? plan.pricing : null

  if (!request) structuralErrors.push('plan.request')
  if (!binding) structuralErrors.push('plan.binding')
  if (!selection) structuralErrors.push('plan.selection')
  if (!selConn) structuralErrors.push('plan.selection.connection')
  if (!selLookup) structuralErrors.push('plan.selection.lookup')
  if (!selLookupSource) structuralErrors.push('plan.selection.lookup.source')
  if (!connection || !connSnapshot || !connReg) structuralErrors.push('plan.connection')
  if (!environment) structuralErrors.push('plan.environment')
  if (!source || !isNonEmptyString(source.title)) structuralErrors.push('plan.source')
  if (
    !access ||
    !isNonEmptyString(access.identity) ||
    !isNonEmptyString(access.allowed_data) ||
    !isNonEmptyString(access.allowed_actions)
  ) {
    structuralErrors.push('plan.access')
  }
  if (
    !budget ||
    !isCurrency(budget.currency) ||
    !isNonNegSafeInt(budget.max_cost_cents) ||
    !isNonNegSafeInt(budget.max_external_calls)
  ) {
    structuralErrors.push('plan.budget')
  }
  if (!isNonEmptyString(plan.runner)) structuralErrors.push('plan.runner')
  if (!isNonEmptyString(plan.price_version)) structuralErrors.push('plan.price_version')
  if (!pricing) {
    structuralErrors.push('plan.pricing')
  } else {
    validateCallQuote(pricing.lookup, 'pricing.lookup', structuralErrors)
    validateCallQuote(pricing.participant, 'pricing.participant', structuralErrors)
    validateCallQuote(pricing.evaluator, 'pricing.evaluator', structuralErrors)
    if (pricing.marker !== null && pricing.marker !== undefined) {
      validateCallQuote(pricing.marker, 'pricing.marker', structuralErrors)
    }
    if (pricing.foreign_marker !== null && pricing.foreign_marker !== undefined) {
      validateCallQuote(pricing.foreign_marker, 'pricing.foreign_marker', structuralErrors)
    }
  }

  if (structuralErrors.length > 0) {
    return { ok: false, kind: 'malformed', mismatches: structuralErrors }
  }

  const mismatches: string[] = []
  const expectedMode = expected.requestMode ?? 'independent'
  const expectedPlanned = expected.planned ?? 1
  const expectedMaxRetries = expected.maxRetries ?? 0
  const expectedApplyMarker = expected.applyMarker ?? false

  if (request!.id !== expected.requestId) mismatches.push('request_id')
  if (request!.case_id !== expected.caseId) mismatches.push('request_case_id')
  if (request!.mode !== expectedMode) mismatches.push('request_mode')
  if (request!.planned !== expectedPlanned) mismatches.push('request_planned')
  if (request!.max_retries !== expectedMaxRetries) mismatches.push('request_max_retries')
  if (request!.controls !== undefined && (!Array.isArray(request!.controls) || request!.controls.length !== 0)) {
    mismatches.push('request_controls')
  }

  if (binding!.project_id !== expected.project) mismatches.push('project_id')
  if (binding!.assessment_id !== expected.assessmentId) mismatches.push('assessment_id')
  if (binding!.plan_sha256 !== expected.manifestSha256) mismatches.push('manifest_sha256')
  if (binding!.agent_id !== expected.agentId) mismatches.push('agent_id')
  if (binding!.version_id !== expected.versionId) mismatches.push('version_id')
  if (binding!.environment_id !== expected.environmentId) mismatches.push('environment_id')
  if (binding!.case_id !== expected.caseId) mismatches.push('binding_case_id')

  if (
    selConn!.name !== expected.connectionName ||
    selConn!.version !== expected.connectionVersion
  ) {
    mismatches.push('connection_selection')
  }
  if (selLookup!.business_date !== expected.lookupBusinessDate) {
    mismatches.push('lookup_business_date')
  }
  if (
    selLookupSource!.source_id !== expected.sourceId ||
    selLookupSource!.version_id !== expected.sourceVersionId ||
    selLookupSource!.page !== expected.sourcePage
  ) {
    mismatches.push('lookup_source')
  }
  if (selection!.apply_marker !== expectedApplyMarker) {
    mismatches.push('apply_marker')
  }

  if (connection!.sha256 !== expected.connectionSha256) mismatches.push('connection_sha256')
  if (connReg!.build_sha256 !== expected.buildSha256) mismatches.push('build_sha256')
  if (connReg!.environment_id !== expected.environmentId) mismatches.push('connection_environment_id')
  if (environment!.id !== expected.environmentId) mismatches.push('plan_environment_id')
  if (
    source!.source_id !== expected.sourceId ||
    source!.version_id !== expected.sourceVersionId ||
    source!.page !== expected.sourcePage ||
    source!.sha256 !== expected.sourceSha256
  ) {
    mismatches.push('source_material')
  }

  return mismatches.length === 0 ? { ok: true } : { ok: false, kind: 'mismatch', mismatches }
}

export type CapabilityKey =
  | 'answer'
  | 'citation'
  | 'execution_steps'
  | 'timing'
  | 'usage'
  | 'cost'
  | 'business_receipt'

export type CapabilityStatus = 'available' | 'partial' | 'unavailable' | 'unknown'

export type CapabilitySnapshotItem = {
  key: CapabilityKey
  status: CapabilityStatus
  source: string
  basis: string
}

export type EvidenceSplit = {
  availableItems: readonly CapabilitySnapshotItem[]
  unknownItems: readonly CapabilitySnapshotItem[]
}

const CAPABILITY_ORDER: readonly CapabilityKey[] = [
  'answer',
  'citation',
  'execution_steps',
  'timing',
  'usage',
  'cost',
  'business_receipt',
]

export function summarizeAssistantEvidence(
  items: readonly CapabilitySnapshotItem[] | null | undefined,
): EvidenceSplit {
  const byKey = new Map<CapabilityKey, CapabilitySnapshotItem>()
  for (const item of items ?? []) byKey.set(item.key, item)
  const availableItems: CapabilitySnapshotItem[] = []
  const unknownItems: CapabilitySnapshotItem[] = []
  for (const key of CAPABILITY_ORDER) {
    const item = byKey.get(key) ?? { key, status: 'unknown' as const, source: 'none', basis: '' }
    if (item.status === 'available' || item.status === 'partial') availableItems.push(item)
    else unknownItems.push(item)
  }
  return { availableItems, unknownItems }
}

export type PreviewConditionInput = {
  userId: string
  project: string
  mode: EvaluationMode
  goal: string
  scenarioId: string
  scenarioVersion: number | null
  snapshotSha256: string
  caseId: string
  agentId: string
  agentVersionId: string
  buildSha256: string
  memberRole: string
  canRunLocalSmoke: boolean
  registrationKind: string
  maxCalls: number | null
  maxCostCents: number | null
  currency: BudgetCurrency
  serverPlanSha256: string
}

export function computePreviewFingerprint(input: PreviewConditionInput): string {
  return JSON.stringify([
    input.userId,
    input.project,
    input.mode,
    input.goal.trim(),
    input.scenarioId,
    input.scenarioVersion,
    input.snapshotSha256,
    input.caseId,
    input.agentId,
    input.agentVersionId,
    input.buildSha256,
    input.memberRole,
    input.canRunLocalSmoke,
    input.registrationKind,
    input.maxCalls,
    input.maxCostCents,
    input.currency,
    input.serverPlanSha256,
  ])
}
