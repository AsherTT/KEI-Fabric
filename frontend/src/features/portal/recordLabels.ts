import type { FrozenSource } from '@/api/client'
import type { components } from '@/api/generated'

type ProjectDetail = components['schemas']['ProjectDetail']
type Version = components['schemas']['VersionInfo']
type SourceLocation = components['schemas']['SourceLocation']

const dateTime = new Intl.DateTimeFormat('zh-CN', { dateStyle: 'short', timeStyle: 'medium' })
const versionNumber = /^(?:(?:v(?:ersion)?|版本)\s*\d+(?:[._-]\d+)*|\d+(?:\.\d+)+)(?:[-+][a-z\d.-]+)?$/i

export function dateLabel(value: string) {
  return dateTime.format(new Date(value))
}

export function versionName(version: Pick<Version, 'id' | 'name'>, fallback = '') {
  const name = version.name.trim()
  return name && name !== version.id && !versionNumber.test(name) ? version.name : fallback
}

export function normalizeDisplayLabel(value: string) {
  return value.replace(/[\t\n\f\r ]+/g, ' ').trim()
}

export function distinctRecordLabels(labels: readonly string[]) {
  const normalized = labels.map(normalizeDisplayLabel)
  const used = new Set(normalized)
  const counts = new Map<string, number>()
  for (const label of normalized) counts.set(label, (counts.get(label) ?? 0) + 1)
  const next = new Map<string, number>()
  return normalized.map(label => {
    if (counts.get(label) === 1) return label
    let number = next.get(label) ?? 1
    let distinct = `${label}（第 ${number} 条）`
    while (used.has(distinct)) distinct = `${label}（第 ${++number} 条）`
    next.set(label, number + 1)
    used.add(distinct)
    return distinct
  })
}

export function versionKey(agent: string, version: string) {
  return `${agent}/${version}`
}

export function registeredVersionLabels(project: ProjectDetail) {
  const agents = new Map(project.agents.map(agent => [agent.id, agent.name]))
  const environments = new Map(project.environments.map(environment => [environment.id, environment.name]))
  const labels = distinctRecordLabels(project.versions.map(version => {
    const fallback = version.mode === 'historical' ? '历史记录' : version.local_run_available ? '可本地试跑' : '已登记版本'
    return [agents.get(version.agent_id), versionName(version, fallback), environments.get(version.environment_id)]
      .filter(Boolean).join(' · ')
  }))
  return new Map(project.versions.map((version, index) => [versionKey(version.agent_id, version.id), labels[index]]))
}

export function findSource(sources: readonly FrozenSource[], location?: SourceLocation | null) {
  return sources.find(source => location && source.source_id === location.source_id &&
    source.version_id === location.version_id && source.page === location.page)
}

export function sourceLabel(source: FrozenSource) {
  return `${source.title} · 第 ${source.page} 页`
}
