type ProjectRunLocation =
  | { kind: 'board' }
  | { kind: 'record'; id: string }
  | { kind: 'queue'; id: string; attempt?: number }
  | { kind: 'trial'; id: string; assessment: string }
  | { kind: 'attempt'; id: string; assessment: string; round: number; attempt: number }

export type ProjectRunRoute = { project: string } & ProjectRunLocation

const uuid = /^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i
const evidenceId = /^[A-Za-z\d][A-Za-z\d._-]{0,95}$/
const key = /^[A-Za-z\d][A-Za-z\d._-]{0,63}$/
const integer = /^[1-9]\d?$/

export function parseProjectRunRoute(parts: string[]): ProjectRunRoute | undefined {
  const [prefix, project, section, kind, head, tail, rounds, round, attempts, attempt] = parts
  if (prefix !== 'projects' || section !== 'runs' || !key.test(project)) return
  if (parts.length === 3) return { project, kind: 'board' }
  if (kind === 'record' && parts.length === 5 && evidenceId.test(head)) return { project, kind, id: head }
  if (kind === 'queue' && uuid.test(head)) {
    if (parts.length === 5) return { project, kind, id: head }
    if (parts.length === 7 && tail === 'attempts' && integer.test(rounds)) {
      return { project, kind, id: head, attempt: Number(rounds) }
    }
  }
  if (kind !== 'trial' || !uuid.test(head) || !uuid.test(tail)) return
  if (parts.length === 6) return { project, kind, assessment: head, id: tail }
  if (parts.length === 10 && rounds === 'rounds' && attempts === 'attempts' &&
    integer.test(round) && Number(round) <= 50 && /^[1-3]$/.test(attempt)) {
    return { project, kind: 'attempt', assessment: head, id: tail, round: Number(round), attempt: Number(attempt) }
  }
}

export function projectRunsHref(project: string, run: ProjectRunLocation = { kind: 'board' }) {
  const parts = ['portal', 'projects', project, 'runs']
  if (run.kind === 'record' || run.kind === 'queue') {
    parts.push(run.kind, run.id)
    if (run.kind === 'queue' && run.attempt) parts.push('attempts', String(run.attempt))
  } else if (run.kind === 'trial' || run.kind === 'attempt') {
    parts.push('trial', run.assessment, run.id)
    if (run.kind === 'attempt') parts.push('rounds', String(run.round), 'attempts', String(run.attempt))
  }
  return '/' + parts.map(encodeURIComponent).join('/')
}
