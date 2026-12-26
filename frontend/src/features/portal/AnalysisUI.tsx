import { createContext, useCallback, useContext, useLayoutEffect, useRef, type ReactNode } from 'react'
import { useQuery } from '@tanstack/react-query'
import { ArrowLeft, ChevronLeft, ChevronRight, RefreshCw, Search } from 'lucide-react'
import { Link, useLocation, useNavigate } from 'react-router'
import { browserSessionRevision, ProjectRequestError } from '@/api/client'
import { Button } from '@/components/ui/button'
import { workspaceHref, workspaceText, type WorkspaceLanguage } from './workspaceNavigation'
import type { WorkspaceProjects } from './workspaceProjects'
import type { QuestionStatus } from './analysisStats'

export type AnalysisReading = Map<string, { anchor: string; top: number }>
type ReturnLocation = { href: string; anchor: string; top: number; previous?: ReturnLocation; p01Origin?: string; p01?: unknown }
type AnalysisScope = { project: string; language: WorkspaceLanguage; access: WorkspaceProjects; reading: AnalysisReading }
export const AnalysisAccess = createContext<AnalysisScope | null>(null)
const AnalysisReturnFocus = createContext<(() => boolean) | null>(null)

export function useAnalysis() {
  const scope = useContext(AnalysisAccess)
  if (!scope) throw new Error('Missing analysis workspace')
  return { ...scope, t: (zh: string, en: string) => workspaceText(scope.language, zh, en) }
}

export class AnalysisMismatch extends Error {}
export class AnalysisDenied extends Error {}

export function useAnalysisRead<T>(address: readonly unknown[], load: (signal: AbortSignal) => Promise<T>) {
  const { project, access } = useAnalysis()
  const revision = browserSessionRevision() ?? ''
  const currentAccess = useRef(access)
  useLayoutEffect(() => { currentAccess.current = access }, [access])
  return useQuery({
    queryKey: ['analysis', project, access.proof, revision, ...address],
    queryFn: async ({ signal }) => {
      const startRevision = browserSessionRevision()
      const proof = currentAccess.current.proof
      const value = await currentAccess.current.readAuthorizedProject(project, signal, () => load(signal)).catch(error => {
        if (error instanceof ProjectRequestError && [401, 403, 404].includes(error.status)) throw new AnalysisDenied()
        throw error
      })
      signal.throwIfAborted()
      if (startRevision !== browserSessionRevision() || proof !== currentAccess.current.proof ||
          !currentAccess.current.canReadProjectNow(project)) throw new AnalysisDenied()
      return value
    },
    placeholderData: (previousData, previousQuery) => {
      if (!previousQuery || previousQuery.state.status !== 'success') return undefined
      const [kind, prevProject, prevProof, prevRevision, prevAddressHead] = previousQuery.queryKey
      if (
        kind !== 'analysis' ||
        prevProject !== project ||
        prevProof !== currentAccess.current.proof ||
        prevRevision !== (browserSessionRevision() ?? '') ||
        prevAddressHead !== address[0] ||
        address[0] === 'report' ||
        address[0] === 'run-report' ||
        !currentAccess.current.canReadProjectNow(project)
      ) {
        return undefined
      }
      return previousData
    },
    staleTime: 0,
    gcTime: 30_000,
    retry: false,
    refetchOnMount: 'always',
    refetchOnReconnect: false,
    refetchOnWindowFocus: false,
  })
}

export function AnalysisResult<T>({ result, children }: {
  result: ReturnType<typeof useAnalysisRead<T>>; children: (data: T) => ReactNode
}) {
  const { access, t } = useAnalysis()
  const restore = useAnalysisReturnFocus()
  const error = result.error
  const ready = !result.isFetching && !result.isPending && !result.isError
  useLayoutEffect(() => { if (ready) restore() }, [ready, restore])
  const blocked = error instanceof AnalysisDenied || error instanceof ProjectRequestError && [401, 403, 404].includes(error.status)
  const mismatch = error instanceof AnalysisMismatch || error instanceof ProjectRequestError && error.status === 409
  if (result.isError && !result.isFetching) return <div role="status" className="analysis-notice">
    <p>{blocked ? t('记录不存在或当前账号无权读取。', 'The record is unavailable or access is denied.')
      : mismatch ? t('冻结引用与证据不一致，请回到来源重新核对。', 'The frozen reference does not match the evidence. Check the source again.')
        : t('暂时无法读取。', 'Unable to read right now.')}</p>
    <Button type="button" variant="outline" onClick={() => void result.refetch()}><RefreshCw aria-hidden="true" />
      {t('重试读取', 'Retry read')}</Button>
  </div>
  if (result.isError || result.data === undefined || !access.ready) return <p role="status" className="analysis-notice kei-delayed-status">
    {t('正在读取评测记录…', 'Reading evaluation records…')}
  </p>
  return <AnalysisReturnFocus.Provider value={restore}>
    <div className={'analysis-result-body' + (result.isFetching ? ' kei-panel-updating' : '')} aria-busy={result.isFetching || undefined}>
      {children(result.data)}
    </div>
  </AnalysisReturnFocus.Provider>
}

function returnLocation(value: unknown, project: string, depth = 0): ReturnLocation | undefined {
  if (!value || typeof value !== 'object') return
  const { href, anchor, top, previous, p01Origin, p01 } = value as Partial<ReturnLocation>
  const prefix = '/portal/projects/' + encodeURIComponent(project) + '/'
  if (typeof href !== 'string' || !href.startsWith(prefix) || !/^(overview|runs|reports|run-report|comparisons|diagnosis|review|retest)(?:\/|\?|$)/.test(href.slice(prefix.length)) ||
    typeof anchor !== 'string' || typeof top !== 'number' || !Number.isFinite(top)) return
  return { href, anchor, top, previous: depth < 4 ? returnLocation(previous, project, depth + 1) : undefined,
    p01Origin: typeof p01Origin === 'string' ? p01Origin : undefined, p01 }
}

export function AnalysisLink({ href, anchor, children, className, returnAnchor = anchor }: {
  href: string; anchor: string; children: ReactNode; className?: string; returnAnchor?: string
}) {
  const { project, language, reading } = useAnalysis()
  const location = useLocation()
  const navigate = useNavigate()
  const target = workspaceHref(href, language)
  return <Link to={target} id={anchor} className={className ?? 'analysis-link'} onClick={event => {
    if (event.defaultPrevented || event.button !== 0 || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return
    event.preventDefault()
    const p01Origin = location.state?.p01Origin
    const record: ReturnLocation = { anchor: returnAnchor, top: window.scrollY, href: location.pathname + location.search,
      previous: returnLocation(location.state?.analysisReturn, project), p01Origin }
    if (reading.size > 24) reading.clear()
    reading.set(location.key, record)
    void navigate(target, { state: { analysisReturn: record, p01Origin } })
  }}>{children}</Link>
}

export function AnalysisBack({ fallback, label, className }: { fallback: string; label: string; className?: string }) {
  const { project, language } = useAnalysis()
  const { state } = useLocation()
  const origin = returnLocation(state?.analysisReturn, project)
  return <Link className={className ?? 'analysis-link analysis-back'} to={workspaceHref(origin?.href ?? fallback, language)}
    state={origin ? { analysisFocus: origin, analysisReturn: origin.previous, p01Origin: origin.p01Origin, p01: origin.p01,
      p01Return: state?.p01Origin } : undefined}>
    <ArrowLeft aria-hidden="true" />{label}
  </Link>
}

function useAnalysisReturnFocus() {
  const { key, state } = useLocation()
  const { project, reading } = useAnalysis()
  const parentRestore = useContext(AnalysisReturnFocus)
  const restored = useRef<{ key: string; reading: AnalysisReading } | null>(null)
  useLayoutEffect(() => () => {
    // Leaving the visit retires its focus claim even if the next read never becomes ready.
    restored.current = null
  }, [key, reading])
  return useCallback(() => {
    if (parentRestore) return parentRestore()
    if (restored.current?.key === key && restored.current.reading === reading) return true
    restored.current = null
    const restore = returnLocation(state?.analysisFocus, project) ?? reading.get(key)
    if (!restore) return false
    const target = document.getElementById(restore.anchor)
    if (!target) return false
    for (let details = target.closest('details'); details; details = details.parentElement?.closest('details') ?? null) {
      details.open = true
    }
    target.focus({ preventScroll: true })
    if (document.activeElement !== target) return false
    reading.delete(key)
    restored.current = { key, reading }
    window.scrollTo(0, restore.top)
    const bounds = target.getBoundingClientRect()
    if (bounds.top < 64 || bounds.bottom > window.innerHeight) target.scrollIntoView({ block: 'center' })
    return true
  }, [key, parentRestore, project, reading, state])
}

export function EvidenceFocus({ id }: { id: string }) {
  const restore = useContext(AnalysisReturnFocus)
  const locatedId = useRef<string | null>(null)
  useLayoutEffect(() => {
    if (locatedId.current === id) return
    locatedId.current = id
    // A valid return and an initial evidence link share the same focus decision.
    if (restore?.()) return
    const target = document.getElementById(id)
    if (target && !target.contains(document.activeElement)) target.focus()
  }, [id, restore])
  return null
}

export function AnalysisSearch({ search, submit, label }: { search: string; submit: (text: string) => void; label: string }) {
  const { t } = useAnalysis()
  return <form className="analysis-search" onSubmit={event => {
    event.preventDefault()
    const value = new FormData(event.currentTarget).get('search')
    submit(typeof value === 'string' ? value.trim() : '')
  }}>
    <input type="search" name="search" maxLength={96} aria-label={label} placeholder={label} defaultValue={search} />
    <Button type="submit" variant="outline" aria-label={t('搜索', 'Search')}><Search aria-hidden="true" />
      <span>{t('搜索', 'Search')}</span></Button>
  </form>
}

export function AnalysisPager({ start, end, total, previous, next }: {
  start: number; end: number; total: number; previous?: () => void; next?: () => void
}) {
  const { t } = useAnalysis()
  return <nav className="analysis-pager" aria-label={t('分页', 'Pagination')}>
    <span>{total ? `${start}–${end} / ${total}` : '0'}</span>
    <Button type="button" variant="outline" disabled={!previous} onClick={previous}><ChevronLeft aria-hidden="true" />
      {t('上一页', 'Previous')}</Button>
    <Button type="button" variant="outline" disabled={!next} onClick={next}>{t('下一页', 'Next')}<ChevronRight aria-hidden="true" /></Button>
  </nav>
}

export function statusText(state: QuestionStatus | 'not_applicable', t: AnalysisCopy) {
  const labels = {
    passed: ['通过', 'Passed'], failed: ['未通过', 'Failed'], pending: ['待复核', 'Pending review'],
    missing: ['缺测', 'Not measured'], unverified: ['无法归并', 'No single result'], not_applicable: ['不适用', 'Not applicable'],
  } as const
  return t(labels[state][0], labels[state][1])
}

export type AnalysisCopy = (zh: string, en: string) => string
