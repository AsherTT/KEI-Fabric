import { useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query'
import { ArrowRight, ArrowUpRight, Check, ChevronRight, CircleDashed, FileSearch, GitCompareArrows, Plus, X } from 'lucide-react'
import { Dialog } from 'radix-ui'
import { useContext, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from 'react'
import { Link, useLocation, useNavigate } from 'react-router'
import {
  overviewReviewResultKey, projectListQuery, ProjectRequestError, readOverviewResults, readOverviewReviewCounts, readOverviewRuns,
  type OverviewPoint, type OverviewResultRef, type OverviewRun, type OverviewRunCursor,
} from '@/api/client'
import { Button } from '@/components/ui/button'
import {
  ActivityDetails, OverviewLoad, ResultDetails, SuiteDetails, activityOrigin, activityStatus,
  type CaseFilter, type Copy, type OverviewPanel,
} from './OverviewDetails'
import { OverviewTrend, denominator, overviewDate, percentage, pointKey, rate, type OverviewBasis, type OverviewRange } from './OverviewTrend'
import { BackToReviews, ReviewEvidenceDetails, ReviewListDetails, ReviewQueue, useOverviewReviewQueue } from './OverviewReviews'
import { newEvaluationHref, ProjectDialogAccess } from './shared'
import { testSetHref } from './testSets'
import { workspaceHref, workspaceText, type WorkspaceLanguage } from './workspaceNavigation'
import { analysisComparisonHref, analysisReportHref } from './analysisRoutes'
import type { WorkspaceProjects } from './workspaceProjects'
import './workspace-overview.css'

type OverviewHistory = { scope: string; panel: OverviewPanel; focus: string; scroll: number }
export type OverviewReturn = {
  origin: string; href: string; project: string; points: OverviewResultRef[]
  basis: OverviewBasis; range: OverviewRange; selection: string | undefined; scroll: number; focus?: string
}
export type OverviewReturnVisit = OverviewReturn & { destination: string }
const newEvaluationId = 'p01-new-evaluation'

function subscribeVisibility(notify: () => void) {
  document.addEventListener('visibilitychange', notify)
  return () => document.removeEventListener('visibilitychange', notify)
}

function overviewVisible() {
  return document.visibilityState === 'visible'
}

function matchesReturnScope(view: Awaited<ReturnType<typeof readOverviewResults>>, previous: OverviewReturn) {
  return Boolean(view.latest) && previous.points.length === view.trend.length && view.trend.every((point, index) =>
    overviewReviewResultKey(point) === overviewReviewResultKey(previous.points[index]))
}

function checkingReturnReads(cache: QueryClient, resultKey: readonly unknown[]) {
  return cache.isFetching({ queryKey: projectListQuery.queryKey }) > 0 ||
    cache.isFetching({ queryKey: resultKey, exact: true }) > 0
}

function retryableReviewError(error: Error | null) {
  return error !== null && !(error instanceof ProjectRequestError && [401, 403, 404].includes(error.status))
}

function RunRows({ runs, language, t, open, prefix = 'p01-run' }: {
  runs: OverviewRun[]; language: WorkspaceLanguage; t: Copy; open: (run: OverviewRun, id: string) => void; prefix?: string
}) {
  if (!runs.length) return <p className="p01-notice">{t('项目暂无运行记录。', 'No runs recorded for this project.')}</p>
  return <div className="p01-run-list">
    <span className="p01-run-header" aria-hidden="true">
      <span>{t('运行与版本', 'Run and version')}</span>
      <span>{t('执行状态', 'Execution status')}</span>
      <span>{t('记录时间', 'Recorded time')}</span>
    </span>
    {runs.map(item => {
      const id = prefix + '-' + item.kind + '-' + item.id
      return <button type="button" className="p01-run-row" id={id} key={item.kind + '/' + item.id}
        onClick={() => open(item, id)}>
        <span><b>{item.version ?? item.case_id ?? item.id}</b><small>{activityOrigin(item.origin, t)}
          {item.case_id && ' · ' + item.case_id}</small></span>
        <span>{activityStatus(item.status, t)}</span>
        <span>{item.time ? overviewDate(item.time, language) : t('时间未知', 'Time unavailable')}</span>
        <ChevronRight aria-hidden="true" />
      </button>
    })}
  </div>
}

function ScoredRuns({ runs, basis, language, t, open, reviewCount }: {
  runs: OverviewPoint[]; basis: OverviewBasis; language: WorkspaceLanguage; t: Copy
  open: (point: OverviewPoint, id: string) => void
  reviewCount: (point: OverviewPoint) => number | undefined
}) {
  const rateLabel = basis === 'all' ? t('全部题目通过率', 'Pass rate · All questions')
    : t('已判题目通过率', 'Pass rate · Judged questions')
  return <table className="p01-score-table" aria-label={t('最近评测成绩', 'Recent evaluation results')}>
    <thead><tr>
      <th scope="col">{t('版本', 'Version')}</th>
      <th scope="col">{t('通过', 'Passed')}</th>
      <th scope="col">{t('失败', 'Failed')}</th>
      <th scope="col">{t('待复核', 'In review')}</th>
      <th scope="col" title={rateLabel}>{t('通过率', 'Pass rate')}</th>
    </tr></thead>
    <tbody>{runs.map(point => {
      const label = point.version ?? point.variant ?? t('版本未登记', 'Version unavailable')
      const id = 'p01-score-result-' + point.id
      const value = rate(point, basis)
      const Icon = value === null || point.counts.pending > 0 ? CircleDashed : Check
      return <tr key={point.source + '/' + point.id} onClick={() => open(point, id)}>
        <td><button type="button" id={id} className="p01-score-open"
          aria-label={label + ' · ' + overviewDate(point.recorded_at, language)}>
          <Icon aria-hidden="true" /><span>{label}</span>
        </button></td>
        <td>{point.counts.passed}</td>
        <td>{point.counts.failed}</td>
        <td>{reviewCount(point) ?? '—'}</td>
        <td><div className="p01-score-progress">
          <span>{percentage(value)}</span>
          {value !== null && <progress max={100} value={value} aria-label={rateLabel + ' · ' + label} />}
          <ChevronRight aria-hidden="true" />
        </div></td>
      </tr>
    })}</tbody>
  </table>
}

function RecentActivity({ rows, t, open }: {
  rows: OverviewRun[]; t: Copy; open: (run: OverviewRun, focus: string) => void
}) {
  if (!rows.length) return <p className="p01-notice">{t('项目暂无运行记录。', 'No runs recorded for this project.')}</p>
  return <div className="p01-run-list">{rows.slice(0, 3).map(row => {
    const id = 'p01-recent-' + row.kind + '-' + row.id
    return <button className="p01-activity-row" id={id} key={id} type="button" onClick={() => open(row, id)}>
      <FileSearch aria-hidden="true" />
      <span><b>{row.version ?? row.case_id ?? row.id}</b> · {activityOrigin(row.origin, t)}
        {' · '}{activityStatus(row.status, t)}</span>
      <ChevronRight aria-hidden="true" />
    </button>
  })}</div>
}

function OverviewDialog({ children, close, focus, title, t }: {
  children: ReactNode; close: () => void; focus: string; title: string; t: Copy
}) {
  return <Dialog.Root open onOpenChange={open => { if (!open) close() }}>
    <Dialog.Portal>
      <Dialog.Overlay className="workspace-overlay" data-overview-layer="" />
      <Dialog.Content className="workspace-popup p01-popup" data-overview-layer="" aria-describedby={undefined}
        onCloseAutoFocus={event => {
          event.preventDefault()
          const trigger = document.getElementById(focus)
          const main = document.getElementById('content')
          const restored = trigger && trigger.getClientRects().length && !trigger.closest('[inert], [hidden]')
          const target = restored ? trigger : main
          target?.focus({ preventScroll: true })
        }}>
        <header>
          <Dialog.Title>{title}</Dialog.Title>
          <Dialog.Close className="workspace-icon" aria-label={t('关闭', 'Close')}><X aria-hidden="true" /></Dialog.Close>
        </header>
        <div className="p01-popup-body">{children}</div>
      </Dialog.Content>
    </Dialog.Portal>
  </Dialog.Root>
}

export function WorkspaceOverview({ project, user, language, panelScope, returnVisit, rememberReturn,
  canReadProjectNow, readAuthorizedProject }: {
  project: WorkspaceProjects['items'][number]; user: string; language: WorkspaceLanguage
  panelScope: string; returnVisit: OverviewReturnVisit | undefined; rememberReturn: (view: OverviewReturn) => void
  canReadProjectNow: WorkspaceProjects['canReadProjectNow']
  readAuthorizedProject: WorkspaceProjects['readAuthorizedProject']
}) {
  const t = (zh: string, en: string) => workspaceText(language, zh, en)
  const access = useContext(ProjectDialogAccess) === true
  const visible = useSyncExternalStore(subscribeVisibility, overviewVisible)
  const cache = useQueryClient()
  const { id } = project
  const scope = user + '/' + id
  const location = useLocation()
  const navigate = useNavigate()
  const returnEntry = typeof location.state?.p01Return === 'string' ? location.state.p01Return : location.key
  const history = location.state?.p01 as OverviewHistory | undefined
  const nav = history?.scope === panelScope ? history : undefined
  const panel = access ? nav?.panel : undefined
  const [basis, setBasis] = useState<OverviewBasis>('all')
  const [range, setRange] = useState<OverviewRange>(12)
  const [pointSelection, setPointSelection] = useState<string>()
  const [viewToRestore, setViewToRestore] = useState(returnVisit)
  const [returnKey] = useState(returnVisit?.destination)
  const returnPosition = useRef<OverviewReturn | undefined>(undefined)
  const changedPosition = useRef(false)
  const pendingReturn = viewToRestore ?? returnPosition.current
  const pinned = useRef(returnVisit?.points.map(point => point.source + ':' + point.id) ?? [])
  const resultKey = useMemo(() => ['overview-results', id, user, returnKey] as const, [id, user, returnKey])
  const results = useQuery({
    queryKey: resultKey,
    queryFn: async ({ signal }) => {
      const view = await readAuthorizedProject(id, signal, () => readOverviewResults(id, signal, pinned.current))
      if (!viewToRestore) return { ...view, verifiedReturn: false }
      signal.throwIfAborted()
      if (matchesReturnScope(view, viewToRestore)) return { ...view, verifiedReturn: true }
      pinned.current = []
      return {
        ...await readAuthorizedProject(id, signal, () => readOverviewResults(id, signal)),
        verifiedReturn: false,
      }
    },
    enabled: access,
    refetchOnMount: 'always',
  })
  const runs = useQuery({
    queryKey: ['overview-runs', id, user],
    queryFn: ({ signal }) => readOverviewRuns(id, signal),
    enabled: access,
    refetchOnMount: 'always',
  })
  const resultReady = !viewToRestore && !results.isError && !results.isFetching
  const latest = resultReady ? results.data?.latest : undefined
  const recent = resultReady ? results.data?.recent : undefined
  const reviewQueue = useOverviewReviewQueue(id, user, access)
  const reviewPoints = [...new Map(
    [latest, ...(recent ?? [])].filter((point): point is OverviewPoint => Boolean(point))
      .map(({ source, id, sha256, variant }) => {
        const ref = { source, id, sha256, variant }
        return [overviewReviewResultKey(ref), ref] as const
      }),
  ).values()]
  const reviewCounts = useQuery({
    queryKey: ['overview-review-counts', id, user, reviewPoints],
    queryFn: ({ signal }) => readAuthorizedProject(id, signal, () => readOverviewReviewCounts(id, reviewPoints, signal)),
    enabled: access && reviewPoints.length > 0,
    refetchOnMount: 'always', refetchOnWindowFocus: 'always',
  })
  const reviewPointScope = reviewPoints.map(overviewReviewResultKey).join('|')
  function retryResults() {
    if (canReadProjectNow(id)) void results.refetch({ cancelRefetch: false })
  }
  const reviewRetryScope = useRef<{ running: boolean } | null>(null)
  useLayoutEffect(() => {
    if (!access) return
    reviewRetryScope.current = { running: false }
    return () => { reviewRetryScope.current = null }
  }, [access, scope, reviewPointScope])

  function retryReviewReads() {
    const active = reviewRetryScope.current
    if (!active || active.running || !canReadProjectNow(id)) return
    active.running = true
    const options = { cancelRefetch: false }
    async function recover(query: typeof reviewQueue | typeof reviewCounts) {
      if (retryableReviewError(query.error)) {
        await query.refetch(options)
      } else if (query.isFetching) {
        // Join an in-flight read and recover a late failure once in this scope.
        const { error } = await query.refetch(options)
        if (reviewRetryScope.current === active && canReadProjectNow(id) && retryableReviewError(error)) {
          await query.refetch(options)
        }
      }
    }
    void Promise.all([
      recover(reviewQueue), reviewPoints.length ? recover(reviewCounts) : undefined,
    ]).finally(() => { active.running = false })
  }

  function reviewCount(point: OverviewResultRef) {
    if (reviewCounts.isFetching || reviewCounts.isError) return undefined
    const key = overviewReviewResultKey(point)
    return reviewCounts.data?.items?.find(item => overviewReviewResultKey(item.result) === key)?.questions
  }
  const latestReviews = latest ? reviewCount(latest) : undefined
  const rows = runs.isError || runs.isFetching ? undefined : runs.data?.items
  const [runPages, setRunPages] = useState<OverviewRunCursor[]>([])
  const cursor = runPages.at(-1)
  const nextRuns = useQuery({
    queryKey: ['overview-runs-page', id, user, cursor],
    queryFn: ({ signal }) => readOverviewRuns(id, signal, cursor),
    enabled: panel?.kind === 'runs' && !panel.run && cursor !== undefined,
  })
  const runPage = cursor ? nextRuns : runs
  const returning = useRef<OverviewHistory | undefined>(undefined)
  const refreshingReturn = useRef(false)
  const reviewListFocus = useRef<string | undefined>(undefined)
  useLayoutEffect(() => {
    if (resultReady && results.data?.trend.length && !pinned.current.length) {
      pinned.current = results.data.trend.map(point => point.source + ':' + point.id)
    }
  }, [resultReady, results.data])
  useLayoutEffect(() => {
    if (!access || !viewToRestore || !results.isFetchedAfterMount || results.isFetching) return
    if (!results.isSuccess || !results.data.verifiedReturn || returnEntry !== viewToRestore.origin) {
      setViewToRestore(undefined)
      if (results.isError) pinned.current = []
      return
    }
    if (!visible) return
    const { data } = results
    const frame = requestAnimationFrame(() => {
      // Visibility also starts the existing project access recheck.
      if (!overviewVisible() || checkingReturnReads(cache, resultKey) || cache.getQueryData(resultKey) !== data) return
      setBasis(viewToRestore.basis)
      setRange(viewToRestore.range)
      const selected = data.trend.slice(-viewToRestore.range).some(point => pointKey(point) === viewToRestore.selection)
      if (selected) setPointSelection(viewToRestore.selection)
      if (!changedPosition.current) returnPosition.current = viewToRestore
      setViewToRestore(undefined)
    })
    return () => cancelAnimationFrame(frame)
  }, [access, cache, returnEntry, resultKey, results.data, results.isError, results.isFetchedAfterMount, results.isFetching,
    results.isSuccess, viewToRestore, visible])
  useLayoutEffect(() => {
    if (!pendingReturn || returnEntry !== pendingReturn.origin) return
    function keepNewPosition() {
      changedPosition.current = true
      returnPosition.current = undefined
    }
    function onFocus(event: FocusEvent) {
      const target = event.target
      if (overviewVisible() && target instanceof HTMLElement && target !== document.body &&
          target !== document.documentElement && target.id !== (pendingReturn?.focus ?? newEvaluationId)) keepNewPosition()
    }
    function onScroll() {
      if (overviewVisible() && window.scrollY !== 0) keepNewPosition()
    }
    document.addEventListener('focusin', onFocus)
    window.addEventListener('scroll', onScroll)
    return () => {
      document.removeEventListener('focusin', onFocus)
      window.removeEventListener('scroll', onScroll)
    }
  }, [returnEntry, pendingReturn])
  useLayoutEffect(() => {
    const previous = returnPosition.current
    if (!previous) return
    if (returnEntry !== previous.origin || panel || results.isError) {
      returnPosition.current = undefined
      return
    }
    if (!access || !visible || !resultReady || runs.isFetching || reviewQueue.isFetching || reviewCounts.isFetching) return
    const data = results.data
    if (!data || !matchesReturnScope(data, previous)) {
      returnPosition.current = undefined
      return
    }
    const frame = requestAnimationFrame(() => {
      if (returnPosition.current !== previous || !overviewVisible() || checkingReturnReads(cache, resultKey) ||
          cache.getQueryData(resultKey) !== data) return
      const trigger = document.getElementById(previous.focus ?? newEvaluationId)
      if (!trigger?.getClientRects().length || trigger.closest('[inert], [hidden]')) return
      const active = document.activeElement
      if (active && active !== document.body && active !== document.documentElement && active !== trigger) {
        returnPosition.current = undefined
        return
      }
      trigger.focus({ preventScroll: true })
      if (document.activeElement !== trigger) return
      window.scrollTo(0, previous.scroll)
      returnPosition.current = undefined
    })
    return () => cancelAnimationFrame(frame)
  }, [access, cache, returnEntry, panel, resultKey, resultReady, results.data, results.isError, runs.isFetching,
    reviewQueue.isFetching, reviewCounts.isFetching, visible])
  useLayoutEffect(() => {
    if (nav) {
      returning.current = nav
      refreshingReturn.current = false
      return
    }
    const previous = returning.current
    if (!access || results.isFetching || !previous) return
    if (previous.panel.kind === 'review' || previous.panel.kind === 'reviews') {
      if (!refreshingReturn.current) {
        refreshingReturn.current = true
        void reviewQueue.refetch()
        if (reviewPoints.length) void reviewCounts.refetch()
        return
      }
      if (reviewQueue.isFetching || (reviewPoints.length > 0 && reviewCounts.isFetching)) return
    }
    const frame = requestAnimationFrame(() => {
      returning.current = undefined
      const element = document.getElementById(previous.focus)
      if (element && element.getClientRects().length && !element.closest('[inert], [hidden]')) {
        window.scrollTo(0, previous.scroll)
        element.focus({ preventScroll: true })
      } else {
        document.getElementById('content')?.focus({ preventScroll: true })
      }
    })
    return () => cancelAnimationFrame(frame)
  }, [nav, access, results.isFetching, reviewQueue.refetch, reviewQueue.isFetching,
    reviewCounts.refetch, reviewCounts.isFetching, reviewPoints.length])

  function show(next: OverviewPanel, focus: string, replace = false) {
    if (!access || !canReadProjectNow(id)) return
    void navigate(location.pathname + location.search + location.hash, {
      replace, preventScrollReset: true,
      state: { p01: { scope: panelScope, panel: next, focus, scroll: nav?.scroll ?? window.scrollY } },
    })
  }

  function closePanel() {
    void navigate(-1)
  }

  function openResult(point: OverviewPoint, focus: string, filter: CaseFilter = 'all') {
    const { source, id, sha256, variant } = point
    show({ kind: 'result', result: { source, id, sha256, variant }, filter }, focus)
  }

  function openComparison(point: OverviewPoint, focus: string, filter: 'all' | 'regressions' = 'all') {
    const { source, id, sha256, variant } = point
    show({ kind: 'comparison', result: { source, id, sha256, variant }, filter }, focus)
  }

  function formalResult(point: OverviewPoint, section: 'report' | 'comparison') {
    const origin = location.pathname + location.search
    const focus = 'p01-open-analysis-' + section
    const href = point.source === 'report' ? analysisReportHref(id, { kind: 'import', id: point.id, digest: point.sha256 })
      : point.variant ? analysisComparisonHref(id, point.id, point.variant, point.sha256) + (section === 'report' ? '?report=candidate' : '') : null
    if (!href) return null
    return <Link className="p01-link" id={focus} to={workspaceHref(href, language)}
      state={{ p01Origin: location.key, analysisReturn: { href: origin, anchor: focus, top: window.scrollY } }}
      onClick={event => {
        if (!results.data || event.defaultPrevented || event.button !== 0 || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return
        rememberReturn({ origin: location.key, href: origin, project: id, focus,
          points: results.data.trend.map(({ source, id, sha256, variant }) => ({ source, id, sha256, variant })),
          basis, range, selection: pointSelection, scroll: window.scrollY })
      }}>{section === 'report' ? t('打开冻结报告', 'Open frozen report') : t('打开冻结比较', 'Open frozen comparison')}
      <ArrowUpRight aria-hidden="true" />
    </Link>
  }

  function openRun(run: OverviewRun, focus: string) {
    show({ kind: 'runs', run: { id: run.id, kind: run.kind, assessment_id: run.assessment_id } },
      nav?.focus ?? focus, Boolean(panel))
  }

  function openRunList() {
    setRunPages([])
    show({ kind: 'runs' }, 'p01-all-runs')
  }

  const metrics = latest && [
    { filter: 'all', value: latest.counts.total, label: t('评测题数', 'Questions') },
    { filter: 'passed', value: latest.counts.passed, label: t('已通过', 'Passed') },
    { filter: 'failed', value: latest.counts.failed, label: t('未通过', 'Failed') },
    { filter: 'pending', value: latestReviews ?? latest.counts.pending,
      label: latestReviews === undefined ? t('待判', 'Unjudged') : t('待复核', 'In review') },
  ] as const
  const regressions = latest ? results.data?.regressions : undefined
  const title = panel?.kind === 'basis' ? t('核对口径', 'Check calculation')
    : panel?.kind === 'reviews' ? t('人工复核', 'Human review')
    : panel?.kind === 'review' ? t('复核依据', 'Review evidence')
    : panel?.kind === 'suites' ? t('评测集', 'Test sets')
    : panel?.kind === 'runs' ? t('评测运行', 'Evaluation runs')
    : panel?.kind === 'comparison' ? (panel.filter === 'regressions' ? t('退步题对照', 'Regressed questions')
      : t('版本比较', 'Compare versions'))
    : t('评测报告', 'Evaluation report')
  if (!access) return null
  return <div className="workspace-overview">
    <section className="p01-hero">
      <div>
        <h1>{project.name}</h1>
        <div className="p01-actions">
          <Button asChild><Link id={newEvaluationId} to={newEvaluationHref({ project: id }, language)}
            state={{ p01Origin: location.key }} onClick={event => {
              if (!latest || !results.data || event.defaultPrevented || event.button !== 0 ||
                  event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return
              rememberReturn({
                origin: location.key, href: location.pathname + location.search, project: id,
                points: results.data.trend.map(({ source, id, sha256, variant }) => ({ source, id, sha256, variant })),
                basis, range, selection: pointSelection, scroll: window.scrollY,
              })
            }}>
            <Plus aria-hidden="true" />{t('新建评测', 'New evaluation')}
          </Link></Button>
          <Link id="p01-suites" className="p01-link" to={workspaceHref(testSetHref(id), language)}>
            {t('打开评测集', 'Open test set')} <ArrowUpRight aria-hidden="true" />
          </Link>
        </div>
      </div>
    </section>
    <div className="p01-dashboard">
      <section className="p01-card p01-summary">
        <div className="p01-latest-head">
          <div className="p01-row p01-latest">
            <h2>{t('最新评测', 'Latest evaluation')}</h2>
            {latest && <>
              {latest.version && <span className="p01-pill">{latest.version}</span>}
              <small><Link className="p01-link" to={workspaceHref(testSetHref(id, latest.standard.suite_id, latest.standard.suite_version_id), language)}>
                {latest.standard.suite_title ?? latest.standard.suite_id} · {latest.standard.suite_version_id}
              </Link></small>
              <div className="p01-latest-actions">
                <button id="p01-report" type="button" className="p01-link"
                  onClick={() => openResult(latest, 'p01-report')}>
                  {t('评测报告', 'Report')} <ArrowRight aria-hidden="true" />
                </button>
                {latest.source === 'comparison' && <button id="p01-compare" type="button" className="p01-link"
                  onClick={() => openComparison(latest, 'p01-compare')}>
                  <GitCompareArrows aria-hidden="true" />{t('版本比较', 'Compare versions')}
                </button>}
              </div>
            </>}
          </div>
          {latest && (formalResult(latest, 'report') || latest.source === 'comparison') && (
            <div className="p01-latest-frozen">
              {formalResult(latest, 'report')}
              {latest.source === 'comparison' && formalResult(latest, 'comparison')}
            </div>
          )}
        </div>
        <OverviewLoad pending={Boolean(viewToRestore) || results.isPending || results.isFetching}
          error={results.error} retry={retryResults} t={t}>
          <div className="p01-metrics">
            {metrics ? metrics.map(metric => <button type="button" key={metric.filter}
              id={'p01-metric-' + metric.filter} data-verdict={metric.filter}
              onClick={() => {
                const focus = 'p01-metric-' + metric.filter
                if (metric.filter === 'pending' && latestReviews !== undefined) {
                  const { source, id, sha256, variant } = latest!
                  show({ kind: 'reviews', result: { source, id, sha256, variant } }, focus)
                } else openResult(latest!, focus, metric.filter)
              }}>
              <strong>{metric.value}</strong><span>{metric.label}</span>
            </button>) : [
              t('评测题数', 'Questions'), t('已通过', 'Passed'), t('未通过', 'Failed'), t('待判', 'Unjudged'),
            ].map(label => <div key={label}><strong>—</strong><span>{label}</span></div>)}
          </div>
          {latest && results.data ? <OverviewTrend key={latest.sha256} point={latest} trend={results.data.trend}
            baseline={results.data.baseline} range={range} changeRange={setRange} basis={basis} language={language}
            selection={pointSelection} setSelection={setPointSelection}
            showBasis={() => show({ kind: 'basis' }, 'p01-basis')} openResult={openResult} />
            : results.data?.scope_unavailable ? <div className="p01-notice" role="status">
              <p>{t('原评测范围已无法读取。', 'The previous result scope is unavailable.')}</p>
              <button className="p01-link" type="button" onClick={() => {
                if (!canReadProjectNow(id)) return
                pinned.current = []
                setPointSelection(undefined)
                retryResults()
              }}>{t('读取当前结果', 'Load current results')}</button>
            </div> : <p className="p01-notice" role="status">
              {t('暂无可回查的冻结评测结果。', 'No traceable frozen evaluation results yet.')}
            </p>}
        </OverviewLoad>
      </section>
      <aside className="p01-card p01-tasks">
        <div className="p01-row">
          <h2>{t('需要处理', 'Action items')}</h2>
          {latest?.version && <small>{latest.version}</small>}
        </div>
        {latest && typeof regressions === 'number' && regressions > 0
          ? <button id="p01-regressions" type="button" className="p01-regressions"
            onClick={() => openComparison(latest, 'p01-regressions', 'regressions')}>
            <span className="p01-row">
              <strong>{t(`${regressions} 道题出现退步`, `${regressions} regressed ${regressions === 1 ? 'question' : 'questions'}`)}</strong>
              <span className="p01-pill">{t('优先检查', 'Priority')}</span>
            </span>
            <span>{t('这些题在可比基线中通过，在该版本中未通过。', 'These questions passed on the comparable baseline and failed on this version.')}</span>
            <span className="p01-link">{t('对照评测结果', 'Compare results')} <ArrowRight aria-hidden="true" /></span>
          </button>
          : <p className={'p01-notice' + (results.isPending ? ' kei-delayed-status' : '')} role="status">{results.isPending ? t('正在核对退步题…', 'Checking regressions…')
            : results.isError ? t('暂时无法核对退步题。', 'Unable to check regressions.')
            : regressions === 0 ? t('可比范围内未发现退步题。', 'No regressions in the comparable scope.')
            : t('暂无可核对的题目退步记录。', 'No traceable regression comparison yet.')}</p>}
        <ReviewQueue queue={reviewQueue} retry={retryReviewReads} open={show} t={t} />
      </aside>
      <section className="p01-card p01-recent">
        <div className="p01-row">
          <h2>{t('最近运行', 'Recent runs')}</h2>
          {(Boolean(rows?.length) || Boolean(recent?.length)) && <button id="p01-all-runs" type="button" className="p01-link"
            onClick={openRunList}>
            {t('全部运行', 'View runs')} <ArrowRight aria-hidden="true" />
          </button>}
        </div>
        {recent?.length ? <ScoredRuns runs={recent} basis={basis} language={language} t={t} open={openResult} reviewCount={reviewCount} />
          : <OverviewLoad pending={runs.isPending || runs.isFetching} error={runs.error} retry={runs.refetch} t={t}>
            {rows && <RecentActivity rows={rows} t={t} open={openRun} />}
          </OverviewLoad>}
        {reviewCounts.isError && !reviewCounts.isFetching && !reviewQueue.isError && (
          <div className="p01-notice" role="status">
            <p>{t('暂时无法核对复核题数。', 'Unable to load review counts.')}</p>
            {retryableReviewError(reviewCounts.error) && <button type="button" className="p01-link" onClick={retryReviewReads}>
              {t('重试读取', 'Retry')}
            </button>}
          </div>
        )}
      </section>
    </div>
    {panel && nav && <OverviewDialog close={closePanel} focus={nav.focus} title={title} t={t}>
      <div key={panel.kind + ('id' in panel && panel.id ? ':' + panel.id : '') + ('filter' in panel && panel.filter ? ':' + panel.filter : '')} className="kei-panel-enter">
      {panel.kind === 'basis' && <OverviewLoad pending={results.isPending || results.isFetching}
        error={results.error} retry={retryResults} t={t}>{latest && <>
        <p className="p01-context">{t('两种口径使用当次冻结结果的同一通过题数。', 'Both calculations use the same passed questions from this frozen result.')}</p>
        <div className="p01-basis-options">
          {(['all', 'judged'] as const).map(mode => <button type="button" className="p01-basis-option" key={mode}
            aria-pressed={mode === basis} onClick={() => setBasis(mode)}>
            <b>{mode === 'all' ? t('全部题目', 'All questions') : t('已判题目', 'Judged questions')}</b>
            <strong>{percentage(rate(latest, mode))}</strong>
            <span>{latest.counts.passed} / {denominator(latest, mode)}</span>
          </button>)}
        </div>
        <p className="p01-context">{t('缺测、缺证和未冻结整题结论的题保留在全部题目中。已判题目只计有通过或未通过结论的题。',
          'All questions includes missing runs, missing evidence and questions without a frozen verdict. Judged questions includes only passed and failed verdicts.')}</p>
        {latestReviews !== undefined && <p className="p01-context">{t(
          `当次有 ${latest.counts.pending} 道待判题、${latestReviews} 道有可见开放复核项的题。复核任务状态不改变通过率。`,
          `This result has ${latest.counts.pending} unjudged questions and ${latestReviews} with visible open reviews. Review status does not affect the pass rate.`,
        )}</p>}
        <button type="button" className="p01-link" onClick={() => {
          const { source, id: resultId, variant, sha256 } = latest
          show({ kind: 'result', result: { source, id: resultId, variant, sha256 }, filter: 'all' }, nav.focus, true)
        }}>{t('查看当次明细', 'View result details')} <ArrowRight aria-hidden="true" /></button>
      </>}</OverviewLoad>}
      {panel.kind === 'reviews' && <ReviewListDetails project={id} user={user} panel={panel} t={t}
        returnFocus={reviewListFocus.current} select={next => {
          reviewListFocus.current = undefined
          show(next, nav.focus, true)
        }} />}
      {panel.kind === 'review' && <>
        {panel.list && <BackToReviews t={t} back={() => {
          reviewListFocus.current = 'p01-review-detail-' + panel.id
          show(panel.list!, nav.focus, true)
        }} />}
        <ReviewEvidenceDetails project={id} user={user} panel={panel} language={language} t={t} />
      </>}
      {(panel.kind === 'result' || panel.kind === 'comparison') && <ResultDetails project={id} panel={panel} basis={basis} language={language}
        select={next => {
          const { source, id: resultId, variant, sha256 } = next.result
          show({ ...next, result: { source, id: resultId, variant, sha256 } }, nav.focus, true)
        }} />}
      {panel.kind === 'suites' && <SuiteDetails project={id} suite={panel.suite} version={panel.version} t={t}
        select={(suite, version) => show({ kind: 'suites', suite, version }, nav.focus, true)} />}
      {panel.kind === 'runs' && (panel.run ? <>
        <button type="button" className="p01-link" onClick={() => show({ kind: 'runs' }, nav.focus, true)}>
          {t('全部运行', 'View runs')}</button>
        <ActivityDetails project={id} run={panel.run} t={t} language={language} />
      </> : <OverviewLoad pending={runPage.isPending} error={runPage.error} retry={runPage.refetch} t={t}>
        {runPage.data && <>
          <RunRows runs={runPage.data.items} language={language} t={t} open={openRun} prefix="p01-all-run" />
          <div className="p01-row">
            {runPages.length > 0 && <button type="button" className="p01-link"
              onClick={() => setRunPages(previous => previous.slice(0, -1))}>{t('前一页', 'Previous page')}</button>}
            {runPage.data.next && <button type="button" className="p01-link"
              onClick={() => setRunPages(previous => [...previous, runPage.data!.next!])}>{t('后一页', 'Next page')}</button>}
          </div>
        </>}
      </OverviewLoad>)}
      </div>
    </OverviewDialog>}
  </div>
}
