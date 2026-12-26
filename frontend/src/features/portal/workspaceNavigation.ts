import {
  BookOpenCheck, Bot, ChartNoAxesColumn, ClipboardCheck, GitCompareArrows, House,
  Layers, ListChecks, Play, RotateCcw, Settings2,
} from 'lucide-react'
import { assistantHref, calibrationHref, projectOverviewHref, projectSettingsHref, scenarioHref } from './shared'
import { projectRunsHref } from './projectRunRoutes'
import { comparisonsHref, humanReviewHref, problemRetestHref, reportsHref } from './analysisRoutes'
import { testSetHref } from './testSets'

export type WorkspaceLanguage = 'zh' | 'en'

export function workspaceText(language: WorkspaceLanguage, zh: string, en: string) {
  return language === 'en' ? en : zh
}

export function workspaceHref(path: string, language: WorkspaceLanguage) {
  const url = new URL(path, window.location.origin)
  url.searchParams.set('lang', language)
  return url.pathname + url.search + url.hash
}

export const workspaceNavigation = [
  { id: 'overview', zh: '', en: '', items: [
    { id: 'overview', zh: '项目总览', en: 'Overview', icon: House, href: projectOverviewHref },
  ] },
  { id: 'work', zh: '评测工作', en: 'Evaluations', items: [
    { id: 'runs', zh: '评测运行', en: 'Runs', icon: Play, href: projectRunsHref },
    { id: 'report', zh: '评测报告', en: 'Report', icon: ChartNoAxesColumn, href: reportsHref },
    { id: 'comparison', zh: '版本比较', en: 'Compare versions', icon: GitCompareArrows, href: comparisonsHref },
  ] },
  { id: 'quality', zh: '质量改进', en: 'Quality improvement', items: [
    { id: 'review', zh: '人工复核', en: 'Human review', icon: ClipboardCheck, href: humanReviewHref },
    { id: 'retest', zh: '问题复测', en: 'Retest', icon: RotateCcw, href: problemRetestHref },
  ] },
  { id: 'resources', zh: '评测资源', en: 'Resources', items: [
    { id: 'assistants', zh: '助手管理', en: 'Agents', icon: Bot, href: (project: string) => assistantHref(project) },
    { id: 'sets', zh: '评测集', en: 'Test sets', icon: Layers, href: (project: string) => testSetHref(project) },
    { id: 'criteria', zh: '场景与标准', en: 'Scenarios & rules', icon: BookOpenCheck,
      href: (project: string) => scenarioHref({ project, id: '' }) },
    { id: 'calibration', zh: '评分器校准', en: 'Calibration', icon: ListChecks, href: (project: string) => calibrationHref(project) },
  ] },
  { id: 'settings', zh: '', en: '', items: [
    { id: 'settings', zh: '项目设置', en: 'Project settings', icon: Settings2, href: (project: string) => projectSettingsHref(project) },
  ] },
] as const
