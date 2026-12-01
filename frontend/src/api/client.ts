import type { components, operations } from './generated'

export async function getHealth(
  signal?: AbortSignal,
): Promise<components['schemas']['Health']> {
  const response = await fetch('/api/v1/health', { signal })
  if (!response.ok) throw new Error('服务无法连接')
  const result = await response.json()
  if (result.service !== 'kei-fabric' || result.status !== 'ok')
    throw new Error('服务响应无效')
  return result
}

export class ProjectRequestError extends Error {
  constructor(public readonly status: number, public readonly detail?: string) {
    super('无法读取登记项目')
  }
}

async function requestProject<T>(path: string, options?: RequestInit): Promise<T> {
  const response = await fetch(path, options)
  if (!response.ok) {
    const error = response.status === 409 ? await response.json().catch(() => null) : null
    throw new ProjectRequestError(response.status, typeof error?.detail === 'string' ? error.detail : undefined)
  }
  return response.json()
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

export function readComparison(project: string, experiment: string, signal?: AbortSignal) {
  return requestProject<ExperimentComparison>(
    experimentsPath(project) + '/' + encodeURIComponent(experiment) + '/comparison', { signal },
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

export function cancelRun(project: string, id: string) {
  return requestProject<EvaluationRun>(runsPath(project) + '/' + encodeURIComponent(id) + '/cancel', {
    method: 'POST',
  })
}
