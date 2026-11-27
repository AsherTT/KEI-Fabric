import type { components } from './generated'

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
  constructor(public readonly status: number) {
    super('无法读取登记项目')
  }
}

async function requestProject<T>(path: string, options?: RequestInit): Promise<T> {
  const response = await fetch(path, options)
  if (!response.ok) throw new ProjectRequestError(response.status)
  return response.json()
}

export function listProjects(signal?: AbortSignal) {
  return requestProject<components['schemas']['ProjectInfo'][]>(
    '/api/v1/projects', { signal },
  )
}

export function getProject(id: string, signal?: AbortSignal) {
  return requestProject<components['schemas']['ProjectDetail']>(
    '/api/v1/projects/' + encodeURIComponent(id), { signal },
  )
}

export type EvaluationRun = components['schemas']['RunView']
export type RunRecord = components['schemas']['RunRecord']
type RunSubmission = components['schemas']['Submission']

function runsPath(project: string) {
  return '/api/v1/projects/' + encodeURIComponent(project) + '/runs'
}

export function listRuns(project: string, signal?: AbortSignal) {
  return requestProject<components['schemas']['RunSummary'][]>(runsPath(project), { signal })
}

export function submitRun(project: string, body: RunSubmission) {
  return requestProject<EvaluationRun>(runsPath(project), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  })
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
