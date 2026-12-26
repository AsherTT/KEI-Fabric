import { createContext, useContext, useEffect, useId, useLayoutEffect, useRef, useSyncExternalStore } from 'react'
import type { ReactNode } from 'react'
import { useParams } from 'react-router'
import { ArrowLeft, Check, CircleAlert, Minus, X } from 'lucide-react'
import { cases, exampleRuns } from './exampleData'
import { isLocalCheckRouteKey } from './localAnswerCheck'
import { wantsLessMotion } from './Motion'
import { parseProjectRunRoute, type ProjectRunRoute } from './projectRunRoutes'
import { parseAnalysisRoute, type AnalysisRoute } from './analysisRoutes'
import type { TestSetRoute } from './testSets'

export { cases, exampleRuns }
export type Row = (typeof cases)[number]
export type Run = (typeof exampleRuns)[number]
export type Asset = 'finance' | 'service'
export type View = 'catalog' | 'quality' | 'schema' | 'lineage' | 'runs' | 'drafts' | 'check'
export const comparisonViews = ['quality', 'schema', 'lineage'] as const
export type ComparisonView = typeof comparisonViews[number]
export type ExperimentRoute = { project: string; id: string; view: ComparisonView; detail: string }
export type AssistantRoute = { project: string; agent: string; version: string }
export type ScenarioRoute = { project: string; id: string; version?: number; cases?: boolean; caseId?: string | null }
export type NewEvaluationRoute = { project?: string }
export type CalibrationRoute = { project: string; id?: string }
export type ProjectSettingsRoute = { project: string }
export type PortalRoute = {
  asset: Asset
  view: View
  detail: string
  workspace?: { project?: string }
  experiment?: ExperimentRoute
  assistant?: AssistantRoute
  scenario?: ScenarioRoute
  newEvaluation?: NewEvaluationRoute
  testSet?: TestSetRoute
  runWorkspace?: ProjectRunRoute
  analysis?: AnalysisRoute
  calibration?: CalibrationRoute
  settings?: ProjectSettingsRoute
}
export type LocalDraftTarget = {
  projectId: string
  projectName: string
  agentId: string
  versionId: string
  versionName: string
  buildSha256?: string
  environmentId?: string
}
export type Draft = {
  id: string
  project: Asset
  title: string
  version: string
  input: string
  from: string
  target?: LocalDraftTarget
}

export const titles = { finance: '财报问答评测集', service: '客服质检评测集' }
export const codes = { finance: 'FIN-SET-01', service: 'CS-SET-01' }
export const projectTitles = { finance: '财报问答', service: '客服质检' }
export const views: Record<View, string> = {
  catalog: '资产目录',
  quality: '答题结果',
  schema: '题目与字段',
  lineage: '资料与记录',
  runs: '运行历史',
  drafts: '任务草稿',
  check: '检查已有回答',
}

export function localCheckHref(recordKey = '', lang?: string | null) {
  const base = recordKey ? '/portal/check/' + encodeURIComponent(recordKey) : '/portal/check'
  return lang === 'en' || lang === 'zh' ? base + '?lang=' + lang : base
}

export function href(asset: Asset, view: View, detail = '') {
  if (view === 'catalog') return '/portal/catalog'
  if (view === 'check') return localCheckHref(detail)
  return '/portal/' + asset + '/' + view + (detail ? '/' + encodeURIComponent(detail) : '')
}

export function catalogLink(project?: string, agent?: string, version?: string) {
  const params = new URLSearchParams()
  if (project) params.set('project', project)
  if (agent && version) {
    params.set('agent', agent)
    params.set('version', version)
  }
  const search = params.toString()
  return search ? '/portal/catalog?' + search : '/portal/catalog'
}

export function runHistoryHref(project: string, run = '') {
  return href('finance', 'runs', run) + '?' + new URLSearchParams({ runProject: project }).toString()
}

export function projectOverviewHref(project: string) {
  return '/portal/projects/' + encodeURIComponent(project) + '/overview'
}

export function calibrationHref(project: string, id?: string) {
  const base = '/portal/projects/' + encodeURIComponent(project) + '/calibration'
  return id ? base + '/' + encodeURIComponent(id) : base
}

export function projectSettingsHref(project: string, cat?: string) {
  const base = '/portal/projects/' + encodeURIComponent(project) + '/settings'
  return cat ? base + '?cat=' + encodeURIComponent(cat) : base
}

export function experimentHref(project: string, id = '', view: ComparisonView = 'quality', detail = '') {
  const directory = '/portal/projects/' + encodeURIComponent(project) + '/experiments'
  return id ? directory + '/' + encodeURIComponent(id) + '/' + view + (detail ? '/' + encodeURIComponent(detail) : '') : directory
}

export function assistantHref(project: string, agent = '', version = '', lang?: string | null) {
  const directory = '/portal/projects/' + encodeURIComponent(project) + '/assistants'
  const base = agent && version
    ? directory + '/' + encodeURIComponent(agent) + '/' + encodeURIComponent(version)
    : directory
  return lang === 'en' || lang === 'zh' ? base + '?lang=' + lang : base
}

export function scenarioHref(route: ScenarioRoute, lang?: string | null) {
  let base = '/portal/projects/' + encodeURIComponent(route.project) + '/scenarios'
  if (route.id) base += '/' + encodeURIComponent(route.id)
  if (route.version !== undefined) base += '/versions/' + route.version + (route.cases ? '/cases' : '')
  const params = new URLSearchParams()
  if (route.caseId) params.set('case', route.caseId)
  if (lang === 'en' || lang === 'zh') params.set('lang', lang)
  return params.size ? base + '?' + params.toString() : base
}

export type NewEvaluationLinkOptions = {
  project?: string
  mode?: 'local' | 'import' | 'trial'
  scenario?: string
  version?: number
  caseId?: string
  agent?: string
  agentVersion?: string
}

export function newEvaluationHref(options: NewEvaluationLinkOptions = {}, lang?: string | null) {
  const base = options.project
    ? '/portal/projects/' + encodeURIComponent(options.project) + '/evaluations/new'
    : '/portal/new'
  const params = new URLSearchParams()
  if (options.mode) params.set('mode', options.mode)
  if (options.scenario) params.set('scenario', options.scenario)
  if (options.version !== undefined) params.set('version', String(options.version))
  if (options.caseId) params.set('case', options.caseId)
  if (options.agent) params.set('agent', options.agent)
  if (options.agentVersion) params.set('agentVersion', options.agentVersion)
  if (lang === 'en' || lang === 'zh') params.set('lang', lang)
  const qs = params.toString()
  return qs ? base + '?' + qs : base
}

export function usePortalRoute(): PortalRoute | null {
  const { '*': path = '' } = useParams()
  const parts = path.replace(/\/$/, '').split('/')
  const workspace = { asset: 'finance', view: 'catalog', detail: '' } as const
  if (parts[0] === 'projects' && parts[2] === 'runs') {
    const runWorkspace = parseProjectRunRoute(parts)
    return runWorkspace ? { ...workspace, runWorkspace } : null
  }
  if (parts[0] === 'projects' && ['reports', 'run-report', 'diagnosis', 'comparisons', 'review', 'retest'].includes(parts[2])) {
    const analysis = parseAnalysisRoute(parts)
    return analysis ? { ...workspace, analysis } : null
  }
  if (parts.length === 1 && ['', 'overview'].includes(parts[0])) return { ...workspace, workspace: {} }
  if (parts.length === 3 && parts[0] === 'projects' && parts[1] && parts[2] === 'overview') {
    return { ...workspace, workspace: { project: parts[1] } }
  }
  if (parts[0] === 'projects' && parts[1] && parts[2] === 'calibration') {
    if (parts.length === 3) return { ...workspace, calibration: { project: parts[1] } }
    if (parts.length === 4 && /^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/i.test(parts[3])) {
      return { ...workspace, calibration: { project: parts[1], id: parts[3].toLowerCase() } }
    }
    return null
  }
  if (parts.length === 3 && parts[0] === 'projects' && parts[1] && parts[2] === 'settings') {
    return { ...workspace, settings: { project: parts[1] } }
  }
  if (parts.length === 1 && parts[0] === 'new') {
    return { asset: 'finance', view: 'catalog', detail: '', newEvaluation: {} }
  }
  if (parts[0] === 'projects' && parts[1] && parts[2] === 'evaluations' && parts[3] === 'new') {
    if (parts.length !== 4) return null
    return { asset: 'finance', view: 'catalog', detail: '', newEvaluation: { project: parts[1] } }
  }
  if (parts[0] === 'projects' && parts[1] && parts[2] === 'sets') {
    const [, project, , suite, segment, version] = parts
    if (parts.length === 3) return { ...workspace, testSet: { project } }
    if (parts.length === 6 && suite && segment === 'versions' && version) {
      return { ...workspace, testSet: { project, suite, version } }
    }
    return null
  }
  if (parts[0] === 'projects' && parts[1] && parts[2] === 'scenarios') {
    const [, project, , id = '', versions, rawVersion, tab] = parts
    const base = { asset: 'finance', view: 'catalog', detail: '' } as const
    if (parts.length === 3) return { ...base, scenario: { project, id } }
    if (!/^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/i.test(id)) return null
    if (parts.length === 4) return { ...base, scenario: { project, id: id.toLowerCase() } }
    const version = Number(rawVersion)
    if (versions !== 'versions' || !/^[1-9][0-9]{0,9}$/.test(rawVersion ?? '') ||
      version > 2_147_483_647 || parts.length > 7 || (tab !== undefined && tab !== 'cases')) return null
    return { ...base, scenario: { project, id: id.toLowerCase(), version, cases: tab === 'cases' } }
  }
  if (parts[0] === 'projects' && parts[1] && parts[2] === 'experiments') {
    const [, project, , id = '', view = 'quality', detail = ''] = parts
    if (parts.length > 6 || !comparisonViews.some(value => value === view) || (view === 'schema' && detail)) return null
    return { asset: 'finance', view: 'catalog', detail: '', experiment: { project, id, view: view as ComparisonView, detail } }
  }
  if (parts[0] === 'projects' && parts[1] && parts[2] === 'assistants') {
    if (parts.length === 3) {
      return { asset: 'finance', view: 'catalog', detail: '', assistant: { project: parts[1], agent: '', version: '' } }
    }
    if (parts.length === 5 && parts[3] && parts[4]) {
      return { asset: 'finance', view: 'catalog', detail: '', assistant: { project: parts[1], agent: parts[3], version: parts[4] } }
    }
    return null
  }
  if (parts.length === 1 && parts[0] === 'catalog') return workspace
  if (parts[0] === 'check') {
    if (parts.length === 1) return { asset: 'finance', view: 'check', detail: '' }
    if (parts.length === 2 && isLocalCheckRouteKey(parts[1])) {
      return { asset: 'finance', view: 'check', detail: parts[1] }
    }
    return null
  }
  const [section, view, detail = ''] = parts
  // The public release example uses the finance regression and retest records.
  const asset = section === 'support' ? 'service' : section === 'release' ? 'finance' : section
  if (
    (asset !== 'finance' && asset !== 'service') ||
    !Object.hasOwn(views, view) ||
    view === 'catalog' ||
    view === 'check' ||
    parts.length > 3 ||
    (detail && view !== 'quality' && view !== 'lineage' && view !== 'runs')
  ) {
    return null
  }
  return { asset, view: view as View, detail }
}

const narrow = matchMedia('(max-width: 950px)')
function subscribeNarrow(callback: () => void) {
  narrow.addEventListener('change', callback)
  return () => narrow.removeEventListener('change', callback)
}
export function useNarrow() {
  return useSyncExternalStore(subscribeNarrow, () => narrow.matches)
}

export function Mark() {
  return (
    <svg className="brand-mark" width="22" height="22" viewBox="0 0 24 24" aria-hidden="true">
      <path
        d="M12 1v22M1 12h22M4.22 4.22l15.56 15.56M4.22 19.78L19.78 4.22"
        stroke="currentColor"
        strokeWidth="1.45"
      />
    </svg>
  )
}

export function Status({ value }: { value: string }) {
  const tone = ['由对变错', '连接失败', '错误', '已失败', '已过期', '未通过', '仍未通过', '暂缓'].includes(value)
    ? 'fail'
    : ['已修复', '已完成', '通过', '可采纳'].includes(value)
      ? 'repaired'
      : 'stable'
  const Icon = tone === 'fail' ? CircleAlert : tone === 'repaired' ? Check : Minus
  return <span className={'status ' + tone}><Icon size={12} />{value}</span>
}

export const ProjectDialogAccess = createContext<boolean | null>(null)

export function Modal({ title, children, close, startDismiss, panel = false, controls, resumeOnAccess = false }: {
  title: string
  children: ReactNode
  close: () => void
  startDismiss?: () => void
  panel?: boolean
  controls?: ReactNode
  resumeOnAccess?: boolean
}) {
  const ref = useRef<HTMLDialogElement>(null)
  const titleId = useId()
  const departure = useRef<Animation | null>(null)
  const closeRef = useRef(close)
  const access = useContext(ProjectDialogAccess)
  const open = access !== false
  const projectDialog = access !== null

  useLayoutEffect(() => {
    closeRef.current = close
  }, [close])

  useLayoutEffect(() => {
    if (!open) {
      document.getElementById('content')?.focus({ preventScroll: true })
      if (!resumeOnAccess) closeRef.current()
      return
    }
    const previous = document.activeElement
    const dialog = ref.current!
    dialog.showModal()
    dialog.querySelector<HTMLElement>('[data-focus]')?.focus()
    return () => {
      departure.current?.cancel()
      departure.current = null
      dialog.close()
      if (previous instanceof HTMLElement && previous.isConnected && !previous.closest('[inert]')) {
        previous.focus({ preventScroll: true })
      } else if (projectDialog) {
        document.getElementById('content')?.focus({ preventScroll: true })
      }
    }
  }, [open, projectDialog, resumeOnAccess])

  function dismiss() {
    const dialog = ref.current
    if (!dialog || departure.current) return
    startDismiss?.()
    if (wantsLessMotion() || typeof dialog.animate !== 'function') {
      closeRef.current()
      return
    }
    dialog.dataset.leaving = 'true'
    const transform = panel ? 'translateX(42px) rotateY(-2deg)' : 'translateY(8px) scale(.98)'
    const animation = dialog.animate([
      { opacity: getComputedStyle(dialog).opacity, transform: getComputedStyle(dialog).transform },
      { opacity: 0, transform },
    ], { duration: panel ? 150 : 125, easing: 'cubic-bezier(.42,0,.74,.6)', fill: 'forwards' })
    departure.current = animation
    void animation.finished.then(() => {
      if (dialog.isConnected) closeRef.current()
    }, () => { })
  }

  // A native modal occupies the top layer, where ancestor inertness cannot close it.
  if (!open) return null
  return (
    <dialog
      ref={ref}
      className={panel ? 'popup drawer' : 'popup'}
      aria-labelledby={titleId}
      onCancel={(event) => {
        event.preventDefault()
        closeRef.current()
      }}
      onClick={(event) => {
        const dialog = event.currentTarget
        if (event.target !== dialog) return
        const bounds = dialog.getBoundingClientRect()
        if (event.clientX < bounds.left || event.clientX > bounds.right ||
          event.clientY < bounds.top || event.clientY > bounds.bottom) dismiss()
      }}
      onSubmitCapture={(event) => {
        if (departure.current) {
          event.preventDefault()
          event.stopPropagation()
        }
      }}
    >
      <header className="dialog-head">
        <h2 id={titleId}>{title}</h2>
        {controls}
        <button type="button" className="icon" aria-label="关闭弹窗" onClick={dismiss}>
          <X size={18} />
        </button>
      </header>
      {children}
    </dialog>
  )
}

export function Empty({ title, text, action, onAction }: {
  title: string
  text?: string
  action?: string
  onAction?: () => void
}) {
  return (
    <div className="empty">
      <h2>{title}</h2>
      {text && <p>{text}</p>}
      {action && (
        <button type="button" className="btn" onClick={onAction}>
          <ArrowLeft size={15} />{action}
        </button>
      )}
    </div>
  )
}

export function useEscape(handler: () => void) {
  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      if (event.key === 'Escape' && !document.querySelector('dialog[open]')) handler()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [handler])
}
