import type { AnalysisAttempt, AnalysisComparisonRef, AnalysisComparisonSource, AnalysisReportRef } from '@/api/client'

type WithProject<T> = T & { project: string }
export type AnalysisRoute = WithProject<
  { kind: 'reports' | 'comparisons' } |
  { kind: 'review' | 'retest' } |
  { kind: 'report'; reference: AnalysisReportRef } |
  { kind: 'run-report' | 'diagnosis'; run: string; digest: string } |
  { kind: 'comparison'; id: string; candidate: string; digest: string }
>

const digestPattern = /^[a-f0-9]{64}$/
const uuid = /^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/i
const key = /^[\w][\w.-]{0,63}$/
const evidenceKey = /^[\w][\w.-]{0,95}$/

export function parseAnalysisRoute(parts: string[]): AnalysisRoute | undefined {
  const [prefix, project, kind, first, second, third] = parts
  if (prefix !== 'projects' || !key.test(project)) return
  if (parts.length === 3 && (kind === 'reports' || kind === 'comparisons')) return { project, kind }
  if (parts.length === 3 && (kind === 'review' || kind === 'retest')) return { project, kind }
  if (parts.length === 5 && (kind === 'run-report' || kind === 'diagnosis') && evidenceKey.test(first) && digestPattern.test(second)) {
    return { project, kind, run: first, digest: second }
  }
  if (parts.length !== 6 || !digestPattern.test(third)) return
  if (kind === 'comparisons' && uuid.test(first) && key.test(second)) {
    return { project, kind: 'comparison', id: first, candidate: second, digest: third }
  }
  if (kind === 'reports' && ((first === 'read_time' && evidenceKey.test(second)) ||
    ((first === 'import' || first === 'rejudge') && uuid.test(second)))) {
    return { project, kind: 'report', reference: { kind: first, id: second, digest: third } }
  }
}

export function analysisHref(project: string, ...path: string[]) {
  return '/portal/projects/' + [project, ...path].map(encodeURIComponent).join('/')
}

export function reportsHref(project: string) { return analysisHref(project, 'reports') }
export function comparisonsHref(project: string) { return analysisHref(project, 'comparisons') }

export function humanReviewHref(project: string, filter?: { result?: string; case_id?: string; round?: number;
  criterion?: string; run_id?: string; item?: string; revision?: number; report_id?: string; report_sha256?: string }) {
  return qualityHref(project, 'review', filter)
}

export function problemRetestHref(project: string, filter?: { source?: string; source_id?: string; source_sha?: string;
  case_id?: string; variant?: string; round?: number; check?: string }) {
  return qualityHref(project, 'retest', filter)
}

function qualityHref(project: string, page: 'review' | 'retest', filter?: Record<string, string | number | undefined>) {
  const query = new URLSearchParams()
  for (const [name, value] of Object.entries(filter ?? {})) if (value !== undefined) query.set(name, String(value))
  return analysisHref(project, page) + (query.size ? '?' + query : '')
}

export function analysisReportHref(project: string, reference: AnalysisReportRef) {
  return analysisHref(project, 'reports', reference.kind, reference.id, reference.digest)
}

export function analysisComparisonHref(project: string, id: string, candidate: string, digest: string,
  source: AnalysisComparisonSource = {}, reportSide?: AnalysisComparisonRef['side']) {
  const params = new URLSearchParams()
  if (source.report) params.set('from_report', source.report)
  if (source.run) params.set('from_run', source.run)
  if (source.sourceDigest) params.set('source_digest', source.sourceDigest)
  if (reportSide) params.set('report', reportSide)
  return analysisHref(project, 'comparisons', id, candidate, digest) + (params.size ? '?' + params : '')
}

export function attemptQuery(parameters: URLSearchParams, located?: AnalysisAttempt) {
  if (!located) return parameters
  parameters.set('assessment', located.assessment)
  parameters.set('batch', located.batch)
  parameters.set('round', String(located.round))
  parameters.set('attempt', String(located.attempt))
  return parameters
}

export function analysisRunHref(project: string, kind: 'run-report' | 'diagnosis', run: string, digest: string,
  located?: AnalysisAttempt, readTime?: boolean) {
  const parameters = attemptQuery(new URLSearchParams(), located)
  if (readTime) parameters.set('read_time', 'true')
  return analysisHref(project, kind, run, digest) + (parameters.size ? '?' + parameters : '')
}

export function readAttempt(parameters: URLSearchParams): AnalysisAttempt | undefined {
  const assessment = parameters.get('assessment')
  const batch = parameters.get('batch')
  const round = parameters.get('round')
  const attempt = parameters.get('attempt')
  if (!assessment && !batch && !round && !attempt) return
  if (!assessment || !batch || !round || !attempt || !uuid.test(assessment) || !uuid.test(batch) ||
    !/^[1-9]\d?$/.test(round) || Number(round) > 50 || !/^[1-3]$/.test(attempt)) throw new Error('Invalid attempt address')
  return { assessment, batch, round: Number(round), attempt: Number(attempt) }
}

export function comparisonDiagnosisHref(project: string, run: string, digest: string,
  comparison: AnalysisComparisonRef, attempt?: AnalysisAttempt) {
  const params = attemptQuery(new URLSearchParams({ comparison_id: comparison.id, comparison_digest: comparison.digest,
    candidate: comparison.candidate, case: comparison.case, side: comparison.side, comparison_round: String(comparison.round) }), attempt)
  return analysisHref(project, 'diagnosis', run, digest) + '?' + params
}

export function readDiagnosisSources(params: URLSearchParams) {
  const reportId = params.get('report_id')
  const reportKind = params.get('report_kind')
  const reportDigest = params.get('report_digest')
  let report: AnalysisReportRef | undefined
  if (reportId || reportKind || reportDigest) {
    if (reportKind !== 'read_time' && reportKind !== 'import' && reportKind !== 'rejudge') throw new Error('Invalid report source')
    if (!reportId || !reportDigest || !digestPattern.test(reportDigest) ||
        !(reportKind === 'read_time' ? evidenceKey : uuid).test(reportId)) throw new Error('Invalid report source')
    report = { kind: reportKind, id: reportId, digest: reportDigest }
  }
  const id = params.get('comparison_id')
  const digest = params.get('comparison_digest')
  const candidate = params.get('candidate')
  const caseId = params.get('case')
  const side = params.get('side')
  const round = params.get('comparison_round')
  let comparison: AnalysisComparisonRef | undefined
  if (id || digest || candidate || caseId || side || round) {
    if (!id || !uuid.test(id) || !digest || !digestPattern.test(digest) || !candidate || !key.test(candidate) ||
        !caseId || !key.test(caseId) || (side !== 'baseline' && side !== 'candidate') ||
        !round || !/^[1-9]\d?$/.test(round) || Number(round) > 50) throw new Error('Invalid comparison source')
    comparison = { id, digest, candidate, case: caseId, side, round: Number(round) }
  }
  return { report, comparison }
}
