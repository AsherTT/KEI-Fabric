import type { ScenarioVersion, SuiteVersion, SuiteVersionSummary } from '@/api/client'

export type TestSetRoute = { project: string; suite?: string; version?: string }
export type TestSetScope = 'whole' | 'selected' | 'scenario'
export type TestSetTransfer = {
  user: string; project: string; suite: string; version: string; scope: TestSetScope
  ids: string[]; scenario: string; revision: number; snapshot: string; returnKey: string
}
export type TestSetChoice = {
  scope: TestSetScope; scenario: string; revision: number | null; confirmed: string | null
}
export type TestSetReturn = {
  origin: string; user: string; project: string; suite: string; version: string
  transfer: { key: string; selection: TestSetTransfer }
  choice: TestSetChoice; checked: string[]; current?: string; table: boolean
  query: string; filter: string; source: string; y: number
}

export const setPageSize = 6
const order = new Intl.Collator('en', { numeric: true, sensitivity: 'base' })
const compare = (a: string, b: string) => order.compare(a, b) || (a < b ? -1 : a > b ? 1 : 0)
export const foldSetText = (text: string) => text.normalize('NFKC').trim().toLowerCase()

export function groupSuiteVersions(items: SuiteVersionSummary[]) {
  const suites = new Map<string, SuiteVersionSummary[]>()
  for (const item of items) {
    const versions = suites.get(item.suite_id) ?? []
    versions.push(item)
    suites.set(item.suite_id, versions)
  }
  return Array.from(suites, ([id, versions]) => ({ id, versions: versions.sort((a, b) => compare(b.version_id, a.version_id)) }))
    .sort((a, b) => compare(a.id, b.id))
}

export function sortSuiteCards<T extends { id: string; selected: SuiteVersionSummary }>(suites: T[], sort: string) {
  return [...suites].sort((a, b) => {
    if (sort === 'id') return compare(a.id, b.id)
    const byName = compare(a.selected.title, b.selected.title)
    return (sort === 'desc' ? -byName : byName) || compare(a.id, b.id)
  })
}

export function testSetHref(project: string, suite?: string, version?: string) {
  const base = '/portal/projects/' + encodeURIComponent(project) + '/sets'
  return suite && version ? base + '/' + encodeURIComponent(suite) + '/versions/' + encodeURIComponent(version) : base
}

export function suiteReferences(suite: SuiteVersion, item: SuiteVersion['cases'][number]) {
  const locations = [item.source, ...(item.result_checks ?? []).map(check => check.source)]
  return suite.sources.filter(source => locations.some(location => location?.source_id === source.source_id &&
    location.version_id === source.version_id && location.page === source.page))
}

export function suiteCriteria(suite: SuiteVersion, item: SuiteVersion['cases'][number]) {
  return (item.result_checks ?? []).map(check => ({
    ...check,
    condition: suite.rule.criteria.find(rule => rule.id === check.criterion_id)?.condition,
    excerpt: suite.sources.find(source => check.source?.source_id === source.source_id &&
      check.source.version_id === source.version_id && check.source.page === source.page),
  }))
}

export function matchesSuite(suite: SuiteVersion, scenario: ScenarioVersion) {
  return scenario.snapshot.suite_id === suite.suite_id && scenario.snapshot.suite_version_id === suite.version_id &&
    scenario.snapshot.case_ids.every(id => suite.cases.some(item => item.id === id))
}

export function sameMembers(a: string[], b: string[]) {
  return new Set(a).size === a.length && a.length === b.length && a.every(id => b.includes(id))
}

export function transferIssue(selection: TestSetTransfer, suite: SuiteVersion, scenario?: ScenarioVersion) {
  const { ids, scope } = selection
  if (suite.suite_id !== selection.suite || suite.version_id !== selection.version ||
    !ids.length || new Set(ids).size !== ids.length || ids.some(id => !suite.cases.some(item => item.id === id)) ||
    (scope === 'whole' && !sameMembers(ids, suite.cases.map(item => item.id)))) return 'invalid'
  if (!scenario || !matchesSuite(suite, scenario) || ids.some(id => !scenario.snapshot.case_ids.includes(id)) ||
    (scope === 'scenario' && !sameMembers(ids, scenario.snapshot.case_ids))) return 'no-match'
  if (scenario.snapshot_sha256 !== selection.snapshot) return 'invalid'
  if (scope !== 'selected' || ids.length !== 1) return 'unsupported'
  return null
}

