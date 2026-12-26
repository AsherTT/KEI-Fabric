import { queryOptions } from '@tanstack/react-query'
import type { components, operations } from './generated'

export async function getHealth(
  signal?: AbortSignal,
): Promise<components['schemas']['Health']> {
  const response = await fetch('/api/v1/health', { signal, credentials: 'same-origin', cache: 'no-store' })
  if (!response.ok) throw new Error('服务无法连接')
  const result = await response.json()
  if (result.service !== 'kei-fabric' || result.status !== 'ok')
    throw new Error('服务响应无效')
  return result
}

export class ProjectRequestError extends Error {
  constructor(public readonly status: number, public readonly detail?: string, public readonly code?: string) {
    super('无法读取登记项目')
  }
}

function sessionFetch(path: string, options: RequestInit = {}) {
  const headers = new Headers(options.headers)
  // Supply the header explicitly so a browser cannot replay cached Basic credentials
  // after logout or session expiry. The legacy navigation issues its own session cookie.
  headers.set('Authorization', '')
  return fetch(path, { ...options, headers, credentials: 'same-origin' })
}

async function projectResponse(path: string, options?: RequestInit) {
  const response = await sessionFetch(path, { cache: 'no-store', ...options })
  if (!response.ok) {
    const error = await response.json().catch(() => null)
    throw new ProjectRequestError(response.status,
      typeof error?.detail === 'string' ? error.detail : undefined,
      typeof error?.code === 'string' ? error.code : undefined)
  }
  return response
}

async function requestProject<T>(path: string, options?: RequestInit): Promise<T> {
  return (await projectResponse(path, options)).json()
}

export type AuthUser = components['schemas']['AuthUser']
export type CurrentUser = components['schemas']['CurrentUser']

export class AuthRequestError extends Error {
  constructor(readonly status: number, message: string, readonly code?: string) { super(message) }
}

async function authRequest(path: string, options: RequestInit) {
  const response = await sessionFetch('/api/v1/auth/' + path, { ...options, cache: 'no-store' })
  if (!response.ok) {
    const error = await response.json().catch(() => null)
    throw new AuthRequestError(response.status,
      typeof error?.detail === 'string' ? error.detail : '账号服务暂不可用，请重试。',
      typeof error?.code === 'string' ? error.code : undefined)
  }
  return response
}

export function browserSessionRevision() {
  try {
    const values = document.cookie.split(';').map(item => item.trim())
      .filter(item => item.startsWith('kei_auth_revision='))
    if (values.length === 0) return null
    return values.length === 1 ? /^kei_auth_revision=([a-f0-9]{32})$/.exec(values[0])?.[1] : undefined
  } catch {
    return undefined
  }
}

export async function getCurrentUser(signal?: AbortSignal, options?: {
  requireReadableRevision: boolean
  beforeAccept?: () => Promise<void>
}): Promise<CurrentUser> {
  for (let attempt = 0; attempt < 3; attempt++) {
    signal?.throwIfAborted()
    const revision = browserSessionRevision()
    const user: CurrentUser = await (await authRequest('me', { signal })).json()
    if (options?.beforeAccept) await options.beforeAccept()
    signal?.throwIfAborted()
    const current = browserSessionRevision()
    if (revision !== current) continue
    // A readable cookie jar without a revision still supports legacy sessions.
    if (current === undefined && options?.requireReadableRevision) break
    return user
  }
  throw new Error('Session could not be confirmed')
}

export const authQuery = queryOptions({
  queryKey: ['auth-me'],
  queryFn: ({ signal }) => getCurrentUser(signal),
})

async function submitAccount(path: string, body: components['schemas']['LoginRequest']): Promise<AuthUser> {
  const response = await authRequest(path, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
  })
  return response.json()
}

export function loginUser(body: components['schemas']['LoginRequest']) {
  return submitAccount('login', body)
}

export function registerUser(body: components['schemas']['RegisterRequest']) {
  return submitAccount('register', body)
}

export async function logoutUser() {
  await authRequest('logout', { method: 'POST', signal: AbortSignal.timeout(8_000) })
}

function projectPath(project: string) {
  return '/api/v1/projects/' + encodeURIComponent(project)
}

function writeProject<T>(path: string, method: 'POST' | 'PUT', body: unknown, signal?: AbortSignal) {
  return requestProject<T>(path, {
    method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), signal,
  })
}

export async function listProjects(signal?: AbortSignal) {
  const root = '/api/v1/projects'
  const first = await projectResponse(root, { signal })
  const items: components['schemas']['ProjectInfo'][] = await first.json()
  const reported = first.headers.get('X-Total-Count')
  // Older servers return the entire list without a count header.
  if (reported === null) return items
  const total = Number(reported)
  if (!/^\d+$/.test(reported) || !Number.isSafeInteger(total) || items.length > total) {
    throw new Error('Invalid project count')
  }
  const ids = new Set(items.map(item => item.id))
  for (let page = 0; items.length < total && page < 20; ++page) {
    const next = await projectResponse(root + '?limit=100&offset=' + items.length, { signal })
    const rows: typeof items = await next.json()
    if (next.headers.get('X-Total-Count') !== reported || !rows.length || items.length + rows.length > total) {
      throw new Error('Project list changed while checking access')
    }
    for (const item of rows) {
      if (ids.has(item.id)) throw new Error('Overlapping project pages')
      ids.add(item.id)
      items.push(item)
    }
  }
  if (items.length !== total || ids.size !== total) throw new Error('Incomplete project list')
  return items
}

export function getProject(id: string, signal?: AbortSignal) {
  return requestProject<components['schemas']['ProjectDetail']>(projectPath(id), { signal, cache: 'no-store' })
}

export const workspaceCacheTimes = { staleTime: 10_000, gcTime: 60_000 }

export const projectListQuery = queryOptions({
  queryKey: ['registered-projects'],
  queryFn: ({ signal }) => listProjects(signal),
  ...workspaceCacheTimes,
})

export function projectQuery(project: string) {
  return queryOptions({
    queryKey: ['registered-project', project],
    queryFn: ({ signal }) => getProject(project, signal),
    ...workspaceCacheTimes,
  })
}

export type ScenarioDraft = components['schemas']['ScenarioDraft']
export type ScenarioUpdate = components['schemas']['ScenarioUpdate']
export type ScenarioVersion = components['schemas']['ScenarioVersion']
export type ScenarioVersionSummary = components['schemas']['ScenarioVersionSummary']
export type SuiteVersion = components['schemas']['SuiteVersion']
export type SuiteVersionSummary = components['schemas']['SuiteVersionSummary']

function scenariosPath(project: string, scenario?: string) {
  const root = projectPath(project) + '/scenarios'
  return scenario ? root + '/' + encodeURIComponent(scenario) : root
}

export function listScenarios(project: string, signal?: AbortSignal) {
  return requestProject<ScenarioDraft[]>(scenariosPath(project), { signal })
}

export function readScenarioDraft(project: string, scenario: string, signal?: AbortSignal) {
  return requestProject<ScenarioDraft>(scenariosPath(project, scenario), { signal })
}

export function listScenarioVersions(project: string, scenario: string, signal?: AbortSignal) {
  return requestProject<ScenarioVersionSummary[]>(scenariosPath(project, scenario) + '/versions', { signal })
}

export function readScenarioVersion(project: string, scenario: string, version: number, signal?: AbortSignal) {
  return requestProject<ScenarioVersion>(scenariosPath(project, scenario) + '/versions/' + version, { signal })
}

export function listSuiteVersions(project: string, signal?: AbortSignal) {
  return requestProject<SuiteVersionSummary[]>(projectPath(project) + '/suite-versions', { signal })
}

export function readSuiteVersion(project: string, suite: string, version: string, signal?: AbortSignal) {
  return requestProject<SuiteVersion>(
    projectPath(project) + '/suites/' + encodeURIComponent(suite) + '/versions/' + encodeURIComponent(version), { signal },
  )
}

export type OverviewPoint = components['schemas']['OverviewPoint']
export type OverviewResultRef = Pick<OverviewPoint, 'source' | 'id' | 'sha256' | 'variant'>
export type OverviewRun = components['schemas']['OverviewRun']
export type OverviewRunCursor = components['schemas']['OverviewRunCursor']
export type AnalysisCursor = components['schemas']['AnalysisCursor']
export type AnalysisReport = components['schemas']['ReportDetail']
export type AnalysisComparison = components['schemas']['ComparisonDetail']
export type AnalysisAttempt = { assessment: string; batch: string; round: number; attempt: number }
export type AnalysisReportRef = { kind: AnalysisReport['kind']; id: string; digest: string }
export type AnalysisComparisonRef = {
  id: string; digest: string; candidate: string; case: string; side: 'baseline' | 'candidate'; round: number
}
export type AnalysisDiagnosis = components['schemas']['DiagnosisDetail']

function analysisPath(project: string, ...segments: string[]) {
  return projectPath(project) + '/overview/analysis/' + segments.map(encodeURIComponent).join('/')
}

type AnalysisPageQuery = { after?: AnalysisCursor; before?: boolean; search?: string }
export type AnalysisComparisonSource = { report?: string; run?: string; sourceDigest?: string }

function analysisPageQuery(options: AnalysisPageQuery) {
  const params = new URLSearchParams()
  if (options.after) {
    params.set('after_time', options.after.recorded_at)
    params.set('after_id', options.after.id)
    if (options.before) params.set('before', 'true')
  }
  if (options.search) params.set('search', options.search)
  return params
}

function setComparisonSource(params: URLSearchParams, source: AnalysisComparisonSource) {
  if (source.report) params.set('report_id', source.report)
  if (source.run) params.set('run_id', source.run)
  if (source.sourceDigest) params.set('source_digest', source.sourceDigest)
}

export function listAnalysisReports(project: string, options: AnalysisPageQuery & { run?: string }, signal: AbortSignal) {
  const params = analysisPageQuery(options)
  if (options.run) params.set('run_id', options.run)
  return requestProject<components['schemas']['ReportDirectory']>(analysisPath(project, 'reports') + '?' + params, { signal })
}

export function listAnalysisComparisons(
  project: string, options: AnalysisPageQuery & AnalysisComparisonSource, signal: AbortSignal,
) {
  const params = analysisPageQuery(options)
  setComparisonSource(params, options)
  return requestProject<components['schemas']['ComparisonDirectory']>(analysisPath(project, 'comparisons') + '?' + params, { signal })
}

export async function listAnalysisExperiments(project: string, offset: number, signal: AbortSignal) {
  const response = await projectResponse(
    projectPath(project) + '/experiments?limit=8&offset=' + offset, { signal },
  )
  const items: components['schemas']['ExperimentSummary'][] = await response.json()
  const total = Number(response.headers.get('X-Total-Count'))
  if (!Number.isSafeInteger(total) || total < items.length) throw new Error('Invalid experiment count')
  return { items, total }
}

export function getAnalysisReport(project: string, reference: AnalysisReportRef, signal: AbortSignal) {
  return requestProject<AnalysisReport>(analysisPath(project, 'reports', reference.kind, reference.id) + '?' +
    new URLSearchParams({ digest: reference.digest }), { signal })
}

function analysisAttemptQuery(digest: string, located: AnalysisAttempt | undefined) {
  const query = new URLSearchParams({ digest })
  if (located) {
    const { assessment, batch, round, attempt } = located
    query.set('assessment', assessment)
    query.set('batch', batch)
    query.set('round', String(round))
    query.set('attempt', String(attempt))
  }
  return query
}

export function resolveAnalysisReport(project: string, run: string, digest: string, located: AnalysisAttempt | undefined,
  signal: AbortSignal, readTime = false) {
  const query = analysisAttemptQuery(digest, located)
  if (readTime) query.set('read_time', 'true')
  return requestProject<AnalysisReport | components['schemas']['UnavailableRunReport']>(
    analysisPath(project, 'run-report', run) + '?' + query, { signal },
  )
}

export function getDiagnosisRun(project: string, run: string, digest: string, located: AnalysisAttempt | undefined,
  report: AnalysisReportRef | undefined, comparison: AnalysisComparisonRef | undefined, signal: AbortSignal,
  criterion?: string) {
  const query = analysisAttemptQuery(digest, located)
  if (criterion) query.set('criterion', criterion)
  if (report) {
    query.set('report_kind', report.kind)
    query.set('report_id', report.id)
    query.set('report_digest', report.digest)
  }
  if (comparison) {
    query.set('comparison_id', comparison.id)
    query.set('comparison_digest', comparison.digest)
    query.set('candidate', comparison.candidate)
    query.set('case', comparison.case)
    query.set('side', comparison.side)
    query.set('comparison_round', String(comparison.round))
  }
  return requestProject<AnalysisDiagnosis>(analysisPath(project, 'run-evidence', run) + '?' + query, { signal })
}

export function getAnalysisComparison(project: string, id: string, digest: string, candidate: string, signal: AbortSignal,
  source: AnalysisComparisonSource = {}) {
  const params = new URLSearchParams({ digest })
  setComparisonSource(params, source)
  return requestProject<AnalysisComparison>(analysisPath(project, 'comparisons', id, candidate) + '?' + params, { signal })
}
export type OverviewReview = components['schemas']['ReviewItem']
export type OverviewReviewCursor = components['schemas']['ReviewCursor']

export function overviewReviewResultKey(result: OverviewResultRef) {
  return [result.source, result.id, result.sha256, result.variant ?? ''].join(':')
}

export function readOverviewReviews(project: string, signal?: AbortSignal, options?: {
  closed?: boolean; result?: OverviewResultRef; after?: OverviewReviewCursor
}) {
  const query = new URLSearchParams()
  if (options?.closed) query.set('closed', 'true')
  if (options?.result) query.set('result', overviewReviewResultKey(options.result))
  if (options?.after) {
    query.set('scope', options.after.scope)
    query.set('after_time', options.after.time)
    query.set('after_id', options.after.id)
  }
  return requestProject<components['schemas']['ReviewPage']>(
    projectPath(project) + '/overview/reviews' + (query.size ? '?' + query : ''), { signal },
  )
}

export function readOverviewReviewCounts(project: string, results: OverviewResultRef[], signal?: AbortSignal) {
  const query = new URLSearchParams()
  results.forEach(item => query.append('result', overviewReviewResultKey(item)))
  return requestProject<components['schemas']['ReviewCounts']>(
    projectPath(project) + '/overview/review-counts?' + query, { signal },
  )
}

export function readOverviewReview(project: string, item: string, continuation: number | undefined, signal?: AbortSignal) {
  const query = continuation === undefined ? '' : '?continuation=true&revision=' + continuation
  return requestProject<components['schemas']['ReviewDetail']>(
    projectPath(project) + '/overview/reviews/' + encodeURIComponent(item) + query, { signal },
  )
}

export type WorkspaceReview = components['schemas']['WorkspaceReviewDetail']
export type WorkspaceReviewItem = components['schemas']['WorkspaceReviewItem']
export type WorkspaceReviewPage = components['schemas']['WorkspaceReviewPage']
export type ReviewActionEntry = components['schemas']['ReviewActionEntry']
export type ReviewMutation = operations['recordWorkspaceReviewAction']['requestBody']['content']['application/json']
export type ReviewDestination = components['schemas']['RouteReview']['destination']
export type LocalRetestSubmission = components['schemas']['LocalRetestSubmission']
export type WorkspaceIssue = components['schemas']['IssueDetail']
export type WorkspaceRetest = components['schemas']['WorkspaceRetestDetail']
export type WorkspaceIssueFilter = Pick<NonNullable<operations['listWorkspaceIssues']['parameters']['query']>,
  'source' | 'source_id' | 'source_sha' | 'check' | 'variant' | 'case_id' | 'round'>

function qualityPath(project: string, ...path: string[]) {
  return projectPath(project) + '/quality/' + path.map(encodeURIComponent).join('/')
}

function withQuery(base: URLSearchParams, values: Record<string, string | number | boolean | null | undefined>) {
  for (const [name, value] of Object.entries(values)) if (value != null) base.set(name, String(value))
  return base.size ? '?' + base : ''
}

export function listWorkspaceReviews(project: string, filters: NonNullable<operations['listWorkspaceReviews']['parameters']['query']>,
  signal: AbortSignal) {
  return requestProject<WorkspaceReviewPage>(qualityPath(project, 'reviews') + withQuery(new URLSearchParams(), filters), { signal })
}

export function readWorkspaceReview(project: string, item: string, signal: AbortSignal, beforeAction?: number, beforeFact?: number) {
  return requestProject<WorkspaceReview>(qualityPath(project, 'reviews', item) + withQuery(new URLSearchParams(), {
    before_action: beforeAction, before_fact: beforeFact,
  }), { signal })
}

export function recordWorkspaceReview(project: string, item: string, body: ReviewMutation, signal: AbortSignal) {
  return requestProject<components['schemas']['ReviewActionReceipt']>(qualityPath(project, 'reviews', item, 'actions'), {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body), signal,
  })
}

export function listWorkspaceIssues(project: string, filters: WorkspaceIssueFilter, page: AnalysisPageQuery, signal: AbortSignal) {
  return requestProject<components['schemas']['IssueDirectory']>(
    qualityPath(project, 'issues') + withQuery(analysisPageQuery(page), filters), { signal },
  )
}

export function readWorkspaceIssue(project: string, issue: string, sha256: string | undefined, signal: AbortSignal) {
  return requestProject<WorkspaceIssue>(qualityPath(project, 'issues', issue) + withQuery(new URLSearchParams(), { sha256 }), { signal })
}

export function listWorkspaceRetests(project: string, issue: string, issueSha: string | undefined, page: AnalysisPageQuery, signal: AbortSignal) {
  return requestProject<components['schemas']['RetestDirectory']>(
    qualityPath(project, 'issues', issue, 'retests') + withQuery(analysisPageQuery(page), { issue_sha: issueSha }), { signal },
  )
}

export function readWorkspaceRetest(project: string, issue: string, id: string, refs: { issue_sha?: string; sha256?: string }, signal: AbortSignal) {
  return requestProject<WorkspaceRetest>(
    qualityPath(project, 'issues', issue, 'retests', id) + withQuery(new URLSearchParams(), refs), { signal },
  )
}

export function listWorkspaceRetestSources(project: string, issue: string,
  filters: { issue_sha: string; control: boolean; case_id?: string; version?: string }, page: AnalysisPageQuery, signal: AbortSignal) {
  return requestProject<components['schemas']['ReportDirectory']>(
    qualityPath(project, 'issues', issue, 'sources') + withQuery(analysisPageQuery(page), filters), { signal },
  )
}

export function saveWorkspaceRetest(project: string, issue: string, body: LocalRetestSubmission, signal: AbortSignal) {
  return requestProject<WorkspaceRetest>(qualityPath(project, 'issues', issue, 'retests'), {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body), signal,
  })
}

export function readRetestSourceReport(project: string, report: string, signal: AbortSignal) {
  return requestProject<components['schemas']['FrozenScenarioReport']>(
    projectPath(project) + '/reports/v2/' + encodeURIComponent(report), { signal },
  )
}

export function readOverviewResults(project: string, signal?: AbortSignal, pinned?: string[]) {
  const query = new URLSearchParams()
  pinned?.forEach(key => query.append('pinned', key))
  return requestProject<components['schemas']['OverviewResults']>(
    projectPath(project) + '/overview/results' + (query.size ? '?' + query : ''), { signal },
  )
}

export function readOverviewRuns(project: string, signal?: AbortSignal, after?: OverviewRunCursor) {
  const query = new URLSearchParams()
  if (after) {
    query.set('after_id', after.id)
    query.set('after_kind', after.kind)
    if (after.time) query.set('after_time', after.time)
  }
  return requestProject<components['schemas']['OverviewRunPage']>(
    projectPath(project) + '/overview/runs' + (after ? '?' + query : ''), { signal },
  )
}

export type ProjectRunBoard = components['schemas']['RunBoard']
export type ProjectBoardRun = components['schemas']['BoardRun']
export type ProjectRunBatch = components['schemas']['RunBatch']
export type ProjectRunEvidence = components['schemas']['RunEvidence']
export type ProjectRunBoardQuery = NonNullable<operations['getProjectRunBoard']['parameters']['query']>

function runBoardPath(project: string) {
  return projectPath(project) + '/overview/run-board'
}

export function readProjectRunBoard(project: string, query: ProjectRunBoardQuery, signal?: AbortSignal) {
  const params = new URLSearchParams()
  Object.entries(query).forEach(([name, value]) => {
    if (value !== undefined && value !== '') params.set(name, String(value))
  })
  return requestProject<ProjectRunBoard>(runBoardPath(project) + '?' + params, { signal })
}

export function readProjectRunEvidence(project: string, run: string, signal?: AbortSignal) {
  return requestProject<ProjectRunEvidence>(
    runBoardPath(project) + '/records/' + encodeURIComponent(run), { signal },
  )
}

export function readProjectRunBatch(project: string, assessment: string, batch: string, signal?: AbortSignal) {
  return requestProject<ProjectRunBatch>(
    runBoardPath(project) + '/trials/' + [assessment, batch].map(encodeURIComponent).join('/'), { signal },
  )
}

export function readProjectRunAttempt(
  project: string, assessment: string, batch: string, round: number, attempt: number, signal?: AbortSignal,
) {
  const path = [assessment, batch, 'rounds', String(round), 'attempts', String(attempt)].map(encodeURIComponent)
  return requestProject<ProjectRunEvidence>(runBoardPath(project) + '/trials/' + path.join('/'), { signal })
}

export function readOverviewResult(project: string, result: OverviewResultRef, signal?: AbortSignal) {
  const query = new URLSearchParams({ sha256: result.sha256 })
  if (result.variant) query.set('variant', result.variant)
  return requestProject<components['schemas']['OverviewDetail']>(
    projectPath(project) + '/overview/results/' + result.source + '/' + encodeURIComponent(result.id) + '?' + query,
    { signal },
  )
}

export function readOverviewRunRecord(project: string, id: string, signal?: AbortSignal, sha256?: string | null) {
  const query = sha256 ? '?sha256=' + encodeURIComponent(sha256) : ''
  return requestProject<components['schemas']['FrozenAssessmentRun']>(
    projectPath(project) + '/overview/records/' + encodeURIComponent(id) + query, { signal },
  )
}

export function readOverviewTrial(project: string, assessment: string, batch: string, signal?: AbortSignal) {
  return requestProject<components['schemas']['TrialReport'] | components['schemas']['ExecutionBatchReport']>(
    projectPath(project) + '/assessments/' + encodeURIComponent(assessment) +
    '/trial-batches/' + encodeURIComponent(batch), { signal },
  )
}

export function updateScenarioDraft(project: string, scenario: string, body: ScenarioUpdate) {
  return writeProject<ScenarioDraft>(scenariosPath(project, scenario), 'PUT', body)
}

export type ExperimentComparison = components['schemas']['ExperimentComparison']
export type CaseJudgment = components['schemas']['CaseJudgment']
export type FrozenSource = components['schemas']['SourceExcerpt']
export type AttemptOutput = components['schemas']['OutputAttempt']['output']
export type Retest = components['schemas']['Retest']
export type RetestDecision = components['schemas']['RetestDecision']
export type DiagnosisReport = components['schemas']['DiagnosisReport']

function experimentsPath(project: string) {
  return projectPath(project) + '/experiments'
}

export function listExperiments(project: string, signal?: AbortSignal) {
  return requestProject<components['schemas']['ExperimentSummary'][]>(experimentsPath(project), { signal })
}

export function readFrozenExperiment(project: string, experiment: string, signal: AbortSignal) {
  return requestProject<components['schemas']['FrozenExperiment']>(
    experimentsPath(project) + '/' + encodeURIComponent(experiment), { signal },
  )
}

export function readAssessmentFindingEvidence(project: string, run: string, finding: string, signal: AbortSignal) {
  return requestProject<components['schemas']['FindingEvidence']>(
    projectPath(project) + '/run-records/' + encodeURIComponent(run) + '/reports/v1/findings/' +
      encodeURIComponent(finding) + '/evidence', { signal },
  )
}

export function readComparison(project: string, experiment: string, signal?: AbortSignal, candidateVersionId?: string) {
  const selection = candidateVersionId ? '?candidate_version_id=' + encodeURIComponent(candidateVersionId) : ''
  return requestProject<ExperimentComparison>(
    experimentsPath(project) + '/' + encodeURIComponent(experiment) + '/comparison' + selection, { signal },
  )
}

export function readAttemptEvidence(
  project: string, experiment: string, version: string, caseId: string, attempt: number, signal?: AbortSignal,
) {
  const target = [experiment, 'outputs', version, caseId, String(attempt), 'evidence'].map(encodeURIComponent)
  return requestProject<operations['getAttemptEvidence']['responses'][200]['content']['application/json']>(
    experimentsPath(project) + '/' + target.join('/'), { signal },
  )
}

export function readCaseWorkflow(project: string, experiment: string, caseId: string, signal?: AbortSignal) {
  return requestProject<components['schemas']['CaseWorkflow']>(
    `${experimentsPath(project)}/${encodeURIComponent(experiment)}/cases/${encodeURIComponent(caseId)}/workflow`,
    { signal },
  )
}

export function submitDiagnosis(project: string, body: components['schemas']['DiagnosisSubmission']) {
  return writeProject<components['schemas']['Diagnosis']>(projectPath(project) + '/diagnoses', 'POST', body)
}

export function openIssue(project: string, body: components['schemas']['IssueRequest']) {
  return writeProject<components['schemas']['Issue']>(projectPath(project) + '/issues', 'POST', body)
}

function retestsPath(project: string, issueId: string) {
  return `${projectPath(project)}/issues/${encodeURIComponent(issueId)}/retests`
}

export function openRetest(project: string, issueId: string, body: components['schemas']['RetestSubmission']) {
  return writeProject<Retest>(retestsPath(project, issueId), 'POST', body)
}

export function recordRetestDecision(project: string, issueId: string, retestId: string, body: RetestDecision) {
  return writeProject<Retest>(`${retestsPath(project, issueId)}/${encodeURIComponent(retestId)}/decision`, 'PUT', body)
}

export function saveAttempt(project: string, experiment: string, version: string, caseId: string, attempt: number,
  body: AttemptOutput,
) {
  const target = [experiment, 'outputs', version, caseId, String(attempt)].map(encodeURIComponent)
  return writeProject<components['schemas']['OutputAttempt']>(experimentsPath(project) + '/' + target.join('/'), 'PUT', body)
}

export type EvaluationRun = components['schemas']['RunView']
export type RunRecord = components['schemas']['RunRecord']
type RunSubmission = components['schemas']['Submission']

function runsPath(project: string) {
  return projectPath(project) + '/runs'
}

export function listRuns(project: string, signal?: AbortSignal) {
  return requestProject<components['schemas']['RunSummary'][]>(runsPath(project), { signal })
}

export function submitRun(project: string, body: RunSubmission) {
  return writeProject<EvaluationRun>(runsPath(project), 'POST', body)
}

export function readRun(project: string, id: string, signal?: AbortSignal) {
  return requestProject<EvaluationRun>(runsPath(project) + '/' + encodeURIComponent(id), { signal })
}

export function readRunRecord(project: string, id: string, signal?: AbortSignal) {
  return requestProject<RunRecord>(runsPath(project) + '/' + encodeURIComponent(id) + '/record', { signal })
}

export function runRecordQuery(project: string, id: string) {
  return queryOptions({
    queryKey: ['run-record', project, id],
    queryFn: ({ signal }) => readRunRecord(project, id, signal),
    ...workspaceCacheTimes,
  })
}

export function cancelRun(project: string, id: string) {
  return requestProject<EvaluationRun>(runsPath(project) + '/' + encodeURIComponent(id) + '/cancel', {
    method: 'POST',
  })
}

export type ProjectDetail = components['schemas']['ProjectDetail']
export type VersionConnection = components['schemas']['VersionConnection']
export type ConnectionCheck = components['schemas']['ConnectionCheck']
export type ConnectionCheckRequest = components['schemas']['ConnectionCheckRequest']
export type MemberAccess = components['schemas']['MemberAccess']
export type VersionCapabilities = components['schemas']['VersionCapabilities']
export type CapabilityItem = components['schemas']['CapabilityItem']

function versionConnectionPath(project: string, agent: string, version: string) {
  return `${projectPath(project)}/agents/${encodeURIComponent(agent)}/versions/${encodeURIComponent(version)}`
}

export function readVersionConnection(
  project: string,
  agent: string,
  version: string,
  signal?: AbortSignal,
) {
  return requestProject<VersionConnection>(versionConnectionPath(project, agent, version) + '/connection', {
    signal,
    cache: 'no-store',
  })
}

export function versionConnectionQuery(project: string, agent: string, version: string) {
  return queryOptions({
    queryKey: ['version-connection', project, agent, version] as const,
    queryFn: ({ signal }) => readVersionConnection(project, agent, version, signal),
    staleTime: 0,
    gcTime: 60_000,
  })
}

export function runVersionConnectionCheck(
  project: string,
  agent: string,
  version: string,
  body: ConnectionCheckRequest,
  signal?: AbortSignal,
) {
  return writeProject<ConnectionCheck>(
    versionConnectionPath(project, agent, version) + '/connection-checks',
    'POST',
    body,
    signal,
  )
}

export type AssessmentSummary = components['schemas']['AssessmentSummary']
export type FrozenAssessment = components['schemas']['FrozenAssessment']
export type ToolAvailability = components['schemas']['ToolAvailability']
export type ExecutionRequest = components['schemas']['ExecutionRequest']
export type ExecutionPreview = components['schemas']['ExecutionPreview']
export type FrozenModelConnection = components['schemas']['FrozenModelConnection']
export type ModelConnectionList =
  operations['listModelConnections']['responses'][200]['content']['application/json']

function assessmentsPath(project: string, assessmentId?: string) {
  const root = projectPath(project) + '/assessments'
  return assessmentId ? root + '/' + encodeURIComponent(assessmentId) : root
}

export function listAssessments(project: string, signal?: AbortSignal) {
  return requestProject<AssessmentSummary[]>(assessmentsPath(project), { signal, cache: 'no-store' })
}

export function readAssessment(project: string, assessmentId: string, signal?: AbortSignal) {
  return requestProject<FrozenAssessment>(assessmentsPath(project, assessmentId), { signal, cache: 'no-store' })
}

export function listAssessmentTools(
  project: string,
  assessmentId: string,
  caseId: string,
  signal?: AbortSignal,
) {
  return requestProject<ToolAvailability[]>(
    `${assessmentsPath(project, assessmentId)}/scenarios/${encodeURIComponent(caseId)}/tools`,
    { signal, cache: 'no-store' },
  )
}

export function listModelConnections(project: string, signal?: AbortSignal) {
  return requestProject<ModelConnectionList>(projectPath(project) + '/model-connections', {
    signal,
    cache: 'no-store',
  })
}

export function readModelConnection(
  project: string,
  name: string,
  version: string,
  signal?: AbortSignal,
) {
  return requestProject<FrozenModelConnection>(
    `${projectPath(project)}/model-connections/${encodeURIComponent(name)}/versions/${encodeURIComponent(version)}`,
    { signal, cache: 'no-store' },
  )
}

export type AssessmentRunImport = components['schemas']['AssessmentRunImport']
export type FrozenAssessmentRun = components['schemas']['FrozenAssessmentRun']
export type AssessmentRunSummary = components['schemas']['AssessmentRunSummary']

function runRecordsPath(project: string) {
  return projectPath(project) + '/run-records'
}

/** Imports one already sanitized run record into a frozen plan case. Never dispatches an assistant call. */
export function importAssessmentRun(
  project: string,
  assessmentId: string,
  caseId: string,
  body: AssessmentRunImport,
  confirmation: { userId: string; revision: string | null },
  signal?: AbortSignal,
) {
  return requestProject<FrozenAssessmentRun>(
    assessmentsPath(project, assessmentId) + '/scenarios/' + encodeURIComponent(caseId) + '/run-records',
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-KEI-Expected-User': confirmation.userId,
        'X-KEI-Expected-Auth-Revision': confirmation.revision ?? 'unset',
      },
      body: JSON.stringify(body),
      signal,
    },
  )
}

export function getAssessmentRun(project: string, runId: string, signal?: AbortSignal) {
  return requestProject<FrozenAssessmentRun>(runRecordsPath(project) + '/' + encodeURIComponent(runId), { signal })
}

export function listAssessmentRuns(
  project: string,
  params?: { assessment_id?: string; case_id?: string },
  signal?: AbortSignal,
) {
  const query = new URLSearchParams()
  if (params?.assessment_id) query.set('assessment_id', params.assessment_id)
  if (params?.case_id) query.set('case_id', params.case_id)
  const search = query.toString()
  return requestProject<AssessmentRunSummary[]>(runRecordsPath(project) + (search ? '?' + search : ''), {
    signal,
    cache: 'no-store',
  })
}

export function previewTrialBatch(
  project: string,
  assessmentId: string,
  body: ExecutionRequest,
  signal?: AbortSignal,
) {
  return requestProject<ExecutionPreview>(assessmentsPath(project, assessmentId) + '/trial-batches/preview', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
    signal,
    cache: 'no-store',
  })
}

export type CalibrationSummary = components['schemas']['CalibrationSummary']
export type CalibrationDetail = components['schemas']['CalibrationDetail']
export type CalibrationCounts = components['schemas']['CalibrationCounts']
export type CalibrationComparison = components['schemas']['CalibrationComparison']
export type SampleReview = components['schemas']['SampleReview']
export type BlindReviewSample = components['schemas']['BlindReviewSample']
export type ExpertVote = components['schemas']['ExpertVote']
export type ExpertVoteRequest = operations['castCalibrationVote']['requestBody']['content']['application/json']
export type ExpertAdjudication = components['schemas']['ExpertAdjudication']
export type AdjudicationRequest = operations['adjudicateCalibrationSample']['requestBody']['content']['application/json']
export type FreezeCalibrationRequest = operations['freezeCalibration']['requestBody']['content']['application/json']
export type FrozenCalibration = components['schemas']['FrozenCalibration']
export type HoldoutValidation = components['schemas']['HoldoutValidation']

function calibrationsPath(project: string, calibrationId?: string) {
  const root = projectPath(project) + '/calibrations'
  return calibrationId ? root + '/' + encodeURIComponent(calibrationId) : root
}

export function listCalibrations(project: string, signal?: AbortSignal) {
  return requestProject<CalibrationSummary[]>(calibrationsPath(project), { signal, cache: 'no-store' })
}

export function readCalibration(
  project: string,
  calibrationId: string,
  previewVersion?: number,
  signal?: AbortSignal,
) {
  const query = previewVersion !== undefined ? '?preview_version=' + encodeURIComponent(String(previewVersion)) : ''
  return requestProject<CalibrationDetail>(calibrationsPath(project, calibrationId) + query, {
    signal,
    cache: 'no-store',
  })
}

export function listBlindCalibrationSamples(project: string, calibrationId: string, signal?: AbortSignal) {
  return requestProject<BlindReviewSample[]>(calibrationsPath(project, calibrationId) + '/review-samples', {
    signal,
    cache: 'no-store',
  })
}

export function castCalibrationVote(
  project: string,
  calibrationId: string,
  sampleId: string,
  body: ExpertVoteRequest,
  signal?: AbortSignal,
) {
  return writeProject<ExpertVote>(
    `${calibrationsPath(project, calibrationId)}/review-samples/${encodeURIComponent(sampleId)}/vote`,
    'PUT',
    body,
    signal,
  )
}

export function adjudicateCalibrationSample(
  project: string,
  calibrationId: string,
  sampleId: string,
  body: AdjudicationRequest,
  signal?: AbortSignal,
) {
  return writeProject<ExpertAdjudication>(
    `${calibrationsPath(project, calibrationId)}/samples/${encodeURIComponent(sampleId)}/adjudication`,
    'PUT',
    body,
    signal,
  )
}

export function freezeCalibration(
  project: string,
  calibrationId: string,
  body: FreezeCalibrationRequest,
  signal?: AbortSignal,
) {
  return writeProject<FrozenCalibration>(
    calibrationsPath(project, calibrationId) + '/freeze',
    'PUT',
    body,
    signal,
  )
}

export function validateCalibrationHoldout(
  project: string,
  calibrationId: string,
  signal?: AbortSignal,
) {
  return requestProject<HoldoutValidation>(calibrationsPath(project, calibrationId) + '/holdout-validation', {
    method: 'PUT',
    signal,
  })
}

export type ProjectSettingsView = components['schemas']['ProjectSettingsView']
export type ProjectSettingsConfig = components['schemas']['ProjectSettingsConfig']
export type UpdateProjectSettingsRequest = components['schemas']['UpdateProjectSettingsRequest']
export type ProjectMemberDirectory = components['schemas']['ProjectMemberDirectory']
export type ProjectMemberItem = components['schemas']['ProjectMemberItem']
export type UpdateProjectMemberRoleRequest = components['schemas']['UpdateProjectMemberRoleRequest']

export function readProjectSettings(project: string, signal?: AbortSignal) {
  return requestProject<ProjectSettingsView>(projectPath(project) + '/settings', { signal, cache: 'no-store' })
}

export function updateProjectSettings(
  project: string,
  body: UpdateProjectSettingsRequest,
  signal?: AbortSignal,
) {
  return writeProject<ProjectSettingsView>(projectPath(project) + '/settings', 'PUT', body, signal)
}

export function listProjectMembers(project: string, signal?: AbortSignal) {
  return requestProject<ProjectMemberDirectory>(projectPath(project) + '/members', { signal, cache: 'no-store' })
}

export function updateProjectMemberRole(
  project: string,
  memberSubject: string,
  body: UpdateProjectMemberRoleRequest,
  signal?: AbortSignal,
) {
  return writeProject<ProjectMemberItem>(
    `${projectPath(project)}/members/${encodeURIComponent(memberSubject)}`,
    'PUT',
    body,
    signal,
  )
}
