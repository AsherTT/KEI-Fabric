import { useEffect, useId, useLayoutEffect, useRef, useSyncExternalStore } from 'react'
import type { ReactNode } from 'react'
import { useParams } from 'react-router'
import { ArrowLeft, Check, CircleAlert, Minus, X } from 'lucide-react'
import { cases, exampleRuns } from './exampleData'
import { wantsLessMotion } from './Motion'

export { cases, exampleRuns }
export type Row = (typeof cases)[number]
export type Run = (typeof exampleRuns)[number]
export type Asset = 'finance' | 'service'
export type View = 'catalog' | 'quality' | 'schema' | 'lineage' | 'runs' | 'drafts'
export const comparisonViews = ['quality', 'schema', 'lineage'] as const
export type ComparisonView = typeof comparisonViews[number]
export type ExperimentRoute = { project: string; id: string; view: ComparisonView; detail: string }
export type PortalRoute = { asset: Asset; view: View; detail: string; experiment?: ExperimentRoute }
export type LocalDraftTarget = {
  projectId: string
  projectName: string
  agentId: string
  versionId: string
  versionName: string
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
}

export function href(asset: Asset, view: View, detail = '') {
  if (view === 'catalog') return '/portal/catalog'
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

export function experimentHref(project: string, id = '', view: ComparisonView = 'quality', detail = '') {
  const directory = '/portal/projects/' + encodeURIComponent(project) + '/experiments'
  return id ? directory + '/' + encodeURIComponent(id) + '/' + view + (detail ? '/' + encodeURIComponent(detail) : '') : directory
}

export function usePortalRoute(): PortalRoute | null {
  const { '*': path = '' } = useParams()
  const parts = path.replace(/\/$/, '').split('/')
  if (parts[0] === 'projects' && parts[1] && parts[2] === 'experiments') {
    const [, project, , id = '', view = 'quality', detail = ''] = parts
    if (parts.length > 6 || !comparisonViews.some(value => value === view) || (view === 'schema' && detail)) return null
    return { asset: 'finance', view: 'catalog', detail: '', experiment: { project, id, view: view as ComparisonView, detail } }
  }
  if (parts.length === 1 && ['', 'overview', 'catalog'].includes(parts[0])) {
    return { asset: 'finance', view: 'catalog', detail: '' }
  }
  const [section, view, detail = ''] = parts
  // The public release example uses the finance regression and retest records.
  const asset = section === 'support' ? 'service' : section === 'release' ? 'finance' : section
  if (
    (asset !== 'finance' && asset !== 'service') ||
    !Object.hasOwn(views, view) ||
    view === 'catalog' ||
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

export function Modal({ title, children, close, panel = false, controls }: {
  title: string
  children: ReactNode
  close: () => void
  panel?: boolean
  controls?: ReactNode
}) {
  const ref = useRef<HTMLDialogElement>(null)
  const titleId = useId()
  const departure = useRef<Animation | null>(null)
  const closeRef = useRef(close)

  useLayoutEffect(() => {
    closeRef.current = close
  }, [close])

  useLayoutEffect(() => {
    const previous = document.activeElement
    const dialog = ref.current!
    dialog.showModal()
    dialog.querySelector<HTMLElement>('[data-focus]')?.focus()
    return () => {
      departure.current?.cancel()
      departure.current = null
      dialog.close()
      if (previous instanceof HTMLElement && previous.isConnected) {
        previous.focus({ preventScroll: true })
      }
    }
  }, [])

  function dismiss() {
    const dialog = ref.current
    if (!dialog || departure.current) return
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
