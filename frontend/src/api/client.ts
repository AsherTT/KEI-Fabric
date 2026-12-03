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

async function requestProject<T>(path: string, options?: RequestInit): Promise<T> {
  const response = await sessionFetch(path, options)
  if (!response.ok) {
    const error = await response.json().catch(() => null)
    throw new ProjectRequestError(response.status,
      typeof error?.detail === 'string' ? error.detail : undefined,
      typeof error?.code === 'string' ? error.code : undefined)
  }
  return response.json()
}

export type AuthUser = components['schemas']['AuthUser']
export type CurrentUser = components['schemas']['CurrentUser']

async function authRequest(path: string, options: RequestInit) {
  const response = await sessionFetch('/api/v1/auth/' + path, { ...options, cache: 'no-store' })
  if (!response.ok) {
    const error = await response.json().catch(() => null)
    throw new Error(typeof error?.detail === 'string' ? error.detail : '账号服务暂不可用，请重试。')
  }
  return response
}

export async function getCurrentUser(signal?: AbortSignal): Promise<CurrentUser> {
  return (await authRequest('me', { signal })).json()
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
  await authRequest('logout', { method: 'POST' })
}

function projectPath(project: string) {
  return '/api/v1/projects/' + encodeURIComponent(project)
}

function writeProject<T>(path: string, method: 'POST' | 'PUT', body: unknown) {
  return requestProject<T>(path, {
    method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
  })
}

export function listProjects(signal?: AbortSignal) {
  return requestProject<components['schemas']['ProjectInfo'][]>(
    '/api/v1/projects', { signal },
  )
}

export function getProject(id: string, signal?: AbortSignal) {
  return requestProject<components['schemas']['ProjectDetail']>(projectPath(id), { signal })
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
