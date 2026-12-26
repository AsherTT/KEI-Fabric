export type QuestionStatus = 'passed' | 'failed' | 'pending' | 'missing' | 'unverified'
export type Question = { id: string; category?: string; status: QuestionStatus; controlled?: boolean }
export type PairStatus = 'effective' | 'pending' | 'unpaired' | 'different' | 'missing' | 'unverified'
export type PairResult = 'passed' | 'failed' | 'pending'
export type Pair = {
  case_id: string
  state: PairStatus
  baseline_result: PairResult | null
  candidate_result: PairResult | null
  critical: boolean
}

export const questionStates: QuestionStatus[] = ['passed', 'failed', 'pending', 'missing', 'unverified']
export const flowStates: PairResult[] = ['passed', 'failed', 'pending']
export const pairStates: PairStatus[] = ['effective', 'pending', 'unpaired', 'different', 'missing', 'unverified']

function unique<T>(items: T[], identity: (item: T) => string) {
  const keys = new Set<string>()
  return items.filter(item => {
    const key = identity(item)
    if (keys.has(key)) return false
    keys.add(key)
    return true
  })
}

function groupBy<T, K>(items: T[], identify: (item: T) => K) {
  const groups = new Map<K, T[]>()
  for (const item of items) {
    const key = identify(item)
    const group = groups.get(key)
    if (group) group.push(item)
    else groups.set(key, [item])
  }
  return groups
}

export function reportStats(items: Question[], onlyDecided: boolean) {
  const distinct = unique(items, item => `${item.controlled ? 'control' : 'ordinary'}:${item.id}`)
  const controlled = distinct.filter(item => item.controlled)
  const all = distinct.filter(item => !item.controlled)
  const decided = all.filter(item => item.status === 'passed' || item.status === 'failed')
  const scoped = onlyDecided ? decided : all
  const byState = groupBy(scoped, item => item.status)
  const counts = Object.fromEntries(questionStates.map(state => [state, byState.get(state)?.length ?? 0])) as Record<QuestionStatus, number>
  return { all, decided, controlled, scoped, counts, categories: groupBy(scoped, item => item.category),
    distribution: questionStates.map(state => ({ state, size: counts[state] })) }
}

export function rate(passed: number, total: number) { return total ? passed * 100 / total : null }

export function clockSpan(windows: { from: number; to: number }[]) {
  if (!windows.length) return undefined
  return Math.max(...windows.map(window => window.to)) - Math.min(...windows.map(window => window.from))
}

export function pieAngles(distribution: { state: QuestionStatus; size: number }[]) {
  const total = distribution.reduce((sum, item) => sum + item.size, 0)
  return distribution.filter(item => item.size > 0).map(item => ({ ...item, degrees: item.size * 360 / total }))
}

export function pairStats<T extends Pair>(questions: T[]) {
  const pairs = unique(questions, item => item.case_id)
  const groups = groupBy(pairs, item => item.state)
  const effective = groups.get('effective') ?? []
  const improvement = effective.filter(item => item.baseline_result === 'failed' && item.candidate_result === 'passed')
  const regressions = effective.filter(item => item.baseline_result === 'passed' && item.candidate_result === 'failed')
  const baseline = effective.filter(item => item.baseline_result === 'passed').length
  const candidate = effective.filter(item => item.candidate_result === 'passed').length
  const flowed = pairs.filter(item => (item.state === 'effective' || item.state === 'pending') &&
    item.baseline_result !== null && item.candidate_result !== null)
  const left = flowStates.map(status => flowed.filter(item => item.baseline_result === status).length)
  const right = flowStates.map(status => flowed.filter(item => item.candidate_result === status).length)
  const flows = flowStates.flatMap((from, i) => flowStates.map((to, j) => ({ from, to, i, j,
    cases: flowed.filter(item => item.baseline_result === from && item.candidate_result === to),
  }))).filter(flow => flow.cases.length > 0)
  return { pairs, groups, effective, improvement, regressions, baseline, candidate, left, right, flows,
    net: effective.length ? improvement.length - regressions.length : null,
    difference: rate(candidate - baseline, effective.length) }
}
