import { readScenarioVersion } from '@/api/client'

export async function readPublishedScenario(project: string, scenario: string, version: number, signal: AbortSignal) {
  const value = await readScenarioVersion(project, scenario, version, signal)
  const snapshot = value.snapshot
  if (!snapshot || snapshot.project_id !== project || snapshot.id !== scenario || value.version !== version ||
    snapshot.revision !== version || !snapshot.suite_id || !snapshot.suite_version_id ||
    snapshot.case_ids.length !== snapshot.cases.length ||
    snapshot.case_ids.some((key, i) => snapshot.cases[i]?.id !== key)) {
    throw new Error('Scenario version binding mismatch')
  }
  return value
}
