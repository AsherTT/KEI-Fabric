import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { Link, useLocation } from 'react-router'
import { Accordion, Progress } from 'radix-ui'
import { Activity, ArrowRight, CheckCircle2, ChevronDown, ChevronLeft, ChevronRight, CircleAlert, RefreshCw, Search } from 'lucide-react'
import { ProjectRequestError, readProjectRunBoard, type ProjectBoardRun, type ProjectRunBoard, type ProjectRunBoardQuery } from '@/api/client'
import { Button } from '@/components/ui/button'
import { Choice } from '@/components/ui/choice'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { activityOrigin } from './OverviewDetails'
import { projectRunsHref } from './projectRunRoutes'
import { newEvaluationHref } from './shared'
import { useLiquidSwitch } from './useLiquidSwitch'
import { workspaceHref, type WorkspaceLanguage } from './workspaceNavigation'

export type Copy = (zh: string, en: string) => string
export type RunRead = <T>(signal: AbortSignal, request: () => Promise<T>) => Promise<T>
type BoardView = NonNullable<ProjectRunBoardQuery['view']>
type Page = ProjectRunBoard['pages'][number]
type Lane = Exclude<BoardView, 'board' | 'all'>
const lanes: Lane[] = ['running', 'attention', 'finished']
const panels = { running: Activity, attention: CircleAlert, finished: CheckCircle2 }
const pageKey = { running: 'running_page', attention: 'attention_page', finished: 'finished_page' } as const

export type RunBoardMemory = {
  query?: ProjectRunBoardQuery
  retry?: ProjectRunBoardQuery
  expanded?: Partial<Record<Lane, string>>
  anchor?: { key: string; scroll: number }
}

export class RunItemUnavailable extends Error {}

export function runStatus(status: string, t: Copy) {
  const labels: Record<string, [string, string]> = {
    queued: ['排队中', 'Queued'], running: ['运行中', 'Running'], cancelling: ['正在取消', 'Cancelling'],
    recoverable: ['待恢复', 'Recovery available'], stopped: ['已停止', 'Stopped'],
    completed: ['执行已结束', 'Execution finished'], succeeded: ['任务成功', 'Job succeeded'],
    failed: ['执行失败', 'Execution failed'], cancelled: ['已取消', 'Cancelled'], archived: ['已归档', 'Archived'],
    unknown: ['状态待核', 'Status unverified'], unobserved: ['未观察到结果', 'Outcome unobserved'],
    timeout: ['请求超时', 'Timed out'], budget_stop: ['预算中止', 'Stopped by budget'],
    not_started: ['尚无可回读尝试', 'No saved attempt yet'],
    interrupted: ['执行中断', 'Interrupted'], inconsistent: ['证据不一致', 'Inconsistent evidence'],
    ok: ['已记录', 'Recorded'], rejected: ['请求被拒绝', 'Request rejected'],
  }
  return labels[status] ? t(...labels[status]) : status
}

export function stopReason(reason: string, t: Copy) {
  const labels: Record<string, [string, string]> = {
    call_budget: ['调用次数达到预算', 'Call budget reached'],
    cost_budget: ['费用达到预算', 'Cost budget reached'],
    execution_unknown: ['执行状态未确认', 'Execution state unconfirmed'],
    access_revoked: ['访问权限已变更', 'Access was withdrawn'],
    cancelled: ['已取消', 'Cancelled'],
  }
  return labels[reason] ? t(...labels[reason]) : reason
}

export function RunReadState({ error, retry, t }: { error: unknown; retry: () => void; t: Copy }) {
  const unavailable = error instanceof RunItemUnavailable ||
    error instanceof ProjectRequestError && [401, 403, 404].includes(error.status)
  return <div className={'project-run-notice' + (error ? '' : ' kei-delayed-status')} role="status">
    <p>{error ? unavailable
      ? t('记录不存在或当前账号无权读取。', 'The record is unavailable or access is denied.')
      : t('暂时无法读取。可重试当前请求。', 'Unable to read right now. Retry the current request.')
      : t('正在读取运行记录…', 'Reading run records…')}</p>
    {Boolean(error) && <Button type="button" variant="outline" onClick={retry}>{t('重试读取', 'Retry read')}</Button>}
  </div>
}

export function RunSegments<T extends string>({ items, selected, onChange, label, className, signature: customSignature }: {
  items: [T, ReactNode][]
  selected: T
  onChange: (value: T) => void
  label: string
  className?: string
  signature?: string
}) {
  const signature = customSignature ?? items.map(([id, name]) => id + ':' + (typeof name === 'string' ? name : '')).join('|')
  const groupRef = useLiquidSwitch<HTMLDivElement>(selected, signature)
  return <div ref={groupRef} className={'project-run-segments' + (className ? ' ' + className : '')} role="group" aria-label={label}>
    {items.map(([id, name], position) => <button type="button" key={id} aria-pressed={selected === id}
      onClick={() => onChange(id)} onKeyDown={event => {
        const next = event.key === 'ArrowRight' ? (position + 1) % items.length
          : event.key === 'ArrowLeft' ? (position + items.length - 1) % items.length
            : event.key === 'Home' ? 0 : event.key === 'End' ? items.length - 1 : undefined
        if (next === undefined) return
        event.preventDefault()
        event.currentTarget.parentElement?.querySelectorAll('button')[next]?.focus()
        onChange(items[next][0])
      }}>{name}</button>)}
  </div>
}

function Pager({ page, title, change, t }: { page: Page; title: string; change: (page: number) => void; t: Copy }) {
  const last = Math.max(1, Math.ceil(page.total / page.size))
  return <div className="project-run-pager">
    <span>{page.total ? `${(page.number - 1) * page.size + 1}–${Math.min(page.number * page.size, page.total)} / ${page.total}` : '0'}</span>
    <nav aria-label={title}>
      <button type="button" disabled={page.number === 1}
        aria-label={t('上一页', 'Previous page')} onClick={() => change(page.number - 1)}><ChevronLeft /></button>
      <span aria-current="page">{page.number} / {last}</span>
      <button type="button" disabled={page.number === last}
        aria-label={t('下一页', 'Next page')} onClick={() => change(page.number + 1)}><ChevronRight /></button>
    </nav>
  </div>
}

type ProgressData = NonNullable<ProjectBoardRun['progress']>
type Distribution = ProgressData['normal']

export function RunProgressView({ progress, bar = true, t }: {
  progress: ProgressData; bar?: boolean; t: Copy
}) {
  const { completed, planned } = progress
  return <span className="project-run-progress-line">
    <span>{t('已执行轮次', 'Executed rounds')} {completed} / {planned}</span>
    {bar && <Progress.Root asChild max={Math.max(1, planned)} value={completed}
      aria-label={t('已执行轮次', 'Executed rounds')} className="project-run-progress-bar">
      <span><Progress.Indicator asChild style={{ inlineSize: `${planned ? Math.min(100, completed * 100 / planned) : 0}%` }}>
        <span />
      </Progress.Indicator></span>
    </Progress.Root>}
  </span>
}

function distributionSize(group: Distribution) {
  return group.passed + group.failed + group.pending + group.missing + group.not_applicable
}

function DistributionView({ group, label, t }: { group: Distribution; label: string; t: Copy }) {
  const counts = [
    ['passed', t('通过', 'Passed'), group.passed],
    ['failed', t('未通过', 'Failed'), group.failed],
    ['pending', t('待复核', 'Pending'), group.pending],
    ['missing', t('缺明细', 'Missing verdict'), group.missing],
    ['not-applicable', t('不适用', 'Not applicable'), group.not_applicable],
  ] as const
  const total = distributionSize(group)
  return <span className="project-run-distribution" role="group" aria-label={label}>
    <span className="project-run-distribution-title">{label} · {total} {t('轮', total === 1 ? 'round' : 'rounds')}</span>
    {group.missing === total ? <span>{t('缺少判定明细', 'No verdict details')}</span> : <>
      <span className="project-run-distribution-bar" aria-hidden="true">
        {counts.filter(([, , amount]) => amount > 0).map(([kind, , amount]) =>
          <span key={kind} data-result={kind} style={{ flexGrow: amount }} />)}
      </span>
      <span className="project-run-verdicts">
        {counts.filter(([, , amount], index) => amount > 0 || index < 3).map(([kind, name, amount]) =>
          <span key={kind} data-result={kind}>{name} {amount}</span>)}
      </span>
    </>}
  </span>
}

export function RunVerdicts({ progress, compact = false, t }: { progress: ProgressData; compact?: boolean; t: Copy }) {
  const { normal, controlled } = progress
  const ordinary = distributionSize(normal)
  const controls = distributionSize(controlled)
  if (!ordinary && !controls) return null
  return <span className="project-run-distributions">
    {ordinary > 0 && <DistributionView group={normal} label={t('普通判定', 'Normal verdicts')} t={t} />}
    {controls > 0 && (!compact || !ordinary
      ? <DistributionView group={controlled} label={t('受控判定', 'Controlled verdicts')} t={t} />
      : <span>{t(`受控 ${controls} 轮，展开查看判定`,
        `${controls} controlled ${controls === 1 ? 'round' : 'rounds'} · Expand to view verdicts`)}</span>)}
  </span>
}

function runKey(run: ProjectBoardRun) {
  return run.kind + ':' + run.id
}

function runHref(project: string, run: ProjectBoardRun, language: WorkspaceLanguage) {
  if (run.kind === 'trial') {
    return run.assessment_id ? workspaceHref(projectRunsHref(project, {
      kind: 'trial', id: run.id, assessment: run.assessment_id,
    }), language) : null
  }
  return workspaceHref(projectRunsHref(project, { kind: run.kind, id: run.id }), language)
}

function formattedTime(value: string | null, language: WorkspaceLanguage) {
  return value ? new Intl.DateTimeFormat(language, { dateStyle: 'short', timeStyle: 'short' }).format(new Date(value)) : '—'
}

export function ProjectRunBoard({ project, language, read, memory, accessProof, t }: {
  project: string; language: WorkspaceLanguage; read: RunRead; memory: RunBoardMemory; accessProof: number; t: Copy
}) {
  const location = useLocation()
  const [query, setQuery] = useState<ProjectRunBoardQuery>(() => memory.retry ?? memory.query ?? { view: 'board' })
  const [attempt, setAttempt] = useState(0)
  const [expanded, setExpanded] = useState(() => memory.expanded ?? {})
  const [findingTrial, setFindingTrial] = useState(false)
  const [result, setResult] = useState<{ data: ProjectRunBoard; query: ProjectRunBoardQuery; accessProof: number }>()
  const [error, setError] = useState<unknown>(() => memory.retry ? new Error('Run page read failed') : undefined)
  const currentRead = useRef(read)
  const board = useRef<HTMLElement>(null)
  const requestedView = query.view ?? 'board'
  const resultView = result?.query.view ?? 'board'
  const current = result?.query === query
  const validProof = accessProof === result?.accessProof
  const sameScope = validProof && resultView === requestedView && result?.query.search === query.search &&
    result?.query.agent === query.agent && result?.query.version === query.version
  // Preserve counts and previous board/list under the same accessProof during view/filter updates
  // so segmented buttons never drop counts and the table never flashes a loading placeholder.
  const retained = !error && validProof ? result.data : undefined
  const visible = sameScope ? result?.data : undefined
  const displayed = visible ?? retained
  const displayedView = visible ? requestedView : resultView
  const pending = !current && !error
  useLayoutEffect(() => { currentRead.current = read }, [read])
  useEffect(() => {
    const recheck = memory.retry === query
    const reading = recheck ? memory.query : query
    if (!reading) return
    const controller = new AbortController()
    const { signal } = controller
    void currentRead.current(signal, () => readProjectRunBoard(project, reading, signal)).then(data => {
      if (signal.aborted) return
      const applied: ProjectRunBoardQuery = { ...reading }
      for (const page of data.pages) {
        const key = (reading.view ?? 'board') === 'board' && page.view !== 'all' ? pageKey[page.view] : 'list_page'
        applied[key] = page.number
      }
      memory.query = applied
      setResult({ data, query: reading, accessProof })
      if (!recheck) setError(undefined)
    }).catch(failure => {
      if (signal.aborted) return
      if (failure instanceof ProjectRequestError && [401, 403, 404].includes(failure.status)) {
        setResult(undefined)
        setExpanded({})
        delete memory.anchor
        delete memory.expanded
        delete memory.query
        delete memory.retry
      } else if (!recheck) {
        memory.retry = query
      }
      setError(failure)
    })
    return () => controller.abort()
  }, [accessProof, attempt, memory, project, query])
  const [returnMissed, setReturnMissed] = useState(false)
  useLayoutEffect(() => {
    const anchor = memory.anchor
    if (!anchor || !current || !visible || !board.current) return
    delete memory.anchor
    const target = Array.from(board.current.querySelectorAll<HTMLElement>('[data-run-anchor]'))
      .find(node => node.dataset.runAnchor === anchor.key)
    if (target) {
      window.scrollTo(0, anchor.scroll)
      target.focus({ preventScroll: true })
    } else {
      setReturnMissed(true)
      board.current.querySelector<HTMLElement>('h1')?.focus()
    }
  }, [current, memory, visible])
  const label: Record<BoardView, string> = {
    board: t('看板', 'Board'), all: t('全部', 'All'), running: t('运行中', 'Running'),
    attention: t('待处理', 'Attention'), finished: t('已结束', 'Finished'),
  }

  function update(next: ProjectRunBoardQuery) {
    delete memory.retry
    setError(undefined)
    setReturnMissed(false)
    setQuery(next)
  }
  function retry() {
    delete memory.retry
    setError(undefined)
    setAttempt(value => value + 1)
  }
  function filter(change: ProjectRunBoardQuery) {
    setExpanded({})
    memory.expanded = {}
    update({ view: requestedView, search: query.search, agent: query.agent, version: query.version, ...change })
  }
  function changeView(view: BoardView) {
    setFindingTrial(false)
    if (view !== requestedView) update({ ...query, view, list_page: 1 })
  }
  function pageTo(page: Page, number: number) {
    const key = requestedView === 'board' && page.view !== 'all' ? pageKey[page.view] : 'list_page'
    update({ ...(memory.query ?? query), [key]: number })
  }
  function detailsLink(run: ProjectBoardRun, table = false) {
    const to = runHref(project, run, language)
    const link = to ? <Link className="project-run-link" to={to} data-run-anchor={table ? runKey(run) : undefined}
      aria-label={t('查看运行详情', 'View run details') + ' · ' + run.id}
      onClick={() => { memory.anchor = { key: runKey(run), scroll: window.scrollY } }}>
      {t('查看详情', 'View details')} <ArrowRight aria-hidden="true" />
    </Link> : <span>{t('缺少回读编号', 'Missing detail identifier')}</span>
    if (!to || run.kind !== 'record') return link
    const source = new URL(to, window.location.origin)
    source.searchParams.set('report', '1')
    return <div className="project-run-analysis-links">{link}
      <Link className="project-run-link" to={source.pathname + source.search} aria-label={t('查看报告', 'View report') + ' · ' + run.id}
        state={{ analysisReturn: { href: location.pathname + location.search, anchor: runKey(run), top: window.scrollY } }}
        onClick={() => { memory.anchor = { key: runKey(run), scroll: window.scrollY } }}>{t('查看报告', 'View report')}</Link>
    </div>
  }
  function lane(page: Page, bucket: Lane) {
    const Icon = panels[bucket]
    const color = 'project-run-lane project-run-' + bucket
    return <section className={color} key={bucket} aria-label={label[bucket]}>
      <header><h2><Icon aria-hidden="true" /> {label[bucket]} <span>{page.total}</span></h2>
        <button type="button" className="project-run-link" onClick={() => changeView(bucket)}>
          {t('查看全部', 'View all')} <ArrowRight aria-hidden="true" />
        </button></header>
      <Accordion.Root type="single" collapsible value={expanded[bucket] ?? ''} onValueChange={value => {
        const next = { ...expanded, [bucket]: value }
        memory.expanded = next
        setExpanded(next)
      }}>
        {page.items.map(run => <Accordion.Item key={runKey(run)} value={runKey(run)} className="project-run-card">
          <Accordion.Header asChild><h3>
            <Accordion.Trigger data-run-anchor={runKey(run)} className="project-run-trigger">
              <span className="project-run-card-title"><strong>{run.title}</strong><ChevronDown aria-hidden="true" /></span>
              <span className="project-run-meta">{run.id} · {run.version ?? t('版本待核', 'Version unverified')}</span>
              {run.progress && <RunProgressView progress={run.progress} bar={bucket !== 'finished'} t={t} />}
              {run.progress && bucket === 'finished' && expanded[bucket] !== runKey(run) &&
                <RunVerdicts progress={run.progress} compact t={t} />}
              <span className="project-run-card-foot">
                <span>{run.origin === 'import_declaration' && t('声明 · ', 'Declared · ')}{runStatus(run.status, t)}</span>
                {formattedTime(run.time, language)}
              </span>
            </Accordion.Trigger>
          </h3></Accordion.Header>
          <Accordion.Content className="project-run-card-detail">
            <p>{activityOrigin(run.origin, t)}{run.stop_reason ? ' · ' + stopReason(run.stop_reason, t) : ''}</p>
            {run.relation === 'inconsistent' && <p>{t('运行关联证据不一致。', 'The run association is inconsistent.')}</p>}
            {!run.progress && <p>{t('暂无可核对的题目分布。', 'No verified question distribution.')}</p>}
            {run.progress && bucket === 'finished' && <RunVerdicts progress={run.progress} t={t} />}
            {detailsLink(run)}
          </Accordion.Content>
        </Accordion.Item>)}
      </Accordion.Root>
      {page.items.length === 0 && <p className="project-run-notice">{t('此栏暂无记录。', 'No runs in this column.')}</p>}
      <Pager page={page} title={label[bucket]} change={number => pageTo(page, number)} t={t} />
    </section>
  }
  const versionChoice = query.agent && query.version ? JSON.stringify([query.agent, query.version]) : ''
  const returned = visible?.pages.some(page => {
    const key = requestedView === 'board' && page.view !== 'all' ? pageKey[page.view] : 'list_page'
    return page.number < (query[key] ?? 1)
  })
  return <section className="project-runs" ref={board} lang={language === 'en' ? 'en' : 'zh-CN'} aria-busy={pending}>
    <header className="project-run-heading">
      <div><h1 tabIndex={-1}>{t('评测运行', 'Evaluation runs')}</h1>
        <p>{t('运行状态、已执行轮次和题判分别显示。', 'Run status, executed rounds and verdicts are shown separately.')}</p></div>
      <div className="project-run-actions">
        {displayed && <span>{displayed.counts.all} {t('条运行', 'run entries')}</span>}
        <button type="button" className="project-run-link" onClick={retry}><RefreshCw aria-hidden="true" />{t('刷新', 'Refresh')}</button>
        <Button variant="outline" type="button" onClick={() => {
          changeView('all')
          setFindingTrial(true)
        }}>{t('查找单题试跑', 'Find a single trial')}</Button>
        <Button asChild><Link to={workspaceHref(newEvaluationHref({ project }), language)}>{t('新建评测', 'New evaluation')}</Link></Button>
      </div>
    </header>
    <div className="project-run-tools">
      <RunSegments<BoardView> label={t('运行状态', 'Run status')} selected={requestedView === 'board' ? 'all' : requestedView}
        items={(['all', ...lanes] as const).map(name => [
          name, label[name] + (displayed ? ' ' + displayed.counts[name] : ''),
        ])} onChange={changeView} />
      {requestedView !== 'board' && <button type="button" className="project-run-link" onClick={() => changeView('board')}>
        {t('返回看板', 'Back to board')}
      </button>}
      <label className="project-run-search"><Search aria-hidden="true" />
        <input type="search" aria-label={t('搜索运行名称或编号', 'Search run names or IDs')}
          placeholder={t('搜索运行名称或编号', 'Search run names or IDs')} maxLength={200}
          value={query.search ?? ''} onChange={event => filter({ search: event.target.value })} />
      </label>
      <Choice
        label={t('助手版本', 'Agent version')}
        value={versionChoice}
        items={[
          ['', t('全部版本', 'All versions')] as const,
          ...(result?.accessProof === accessProof
            ? result.data.versions.map(version => [
              JSON.stringify([version.agent_id, version.version_id]),
              `${version.agent_id} · ${version.version_id}`,
            ] as const)
            : []),
        ]}
        onChange={value => {
          const selected = result?.data.versions.find(version => JSON.stringify([version.agent_id, version.version_id]) === value)
          filter({ agent: selected?.agent_id, version: selected?.version_id })
        }}
      />
    </div>
    {Boolean(error) && <RunReadState error={error} retry={retry} t={t} />}
    {!displayed && !error && <RunReadState error={undefined} retry={() => undefined} t={t} />}
    {(returned || returnMissed) && <p role="status">
      {t('运行位置已变化，已显示当前可用位置。', 'The run position changed. Showing the available position.')}
    </p>}
    {findingTrial && <p role="status" className="project-run-notice">
      {t('从列表打开试跑批次或导入记录的详情，查看已保存的尝试或证据。', 'Open a trial batch or imported record to see its saved attempts or evidence.')}
    </p>}
    {displayed && displayedView === 'board' && <div key={'board:' + displayed.pages.map(p => `${p.view}:${p.number}`).join(',')} className="project-run-lanes kei-panel-enter" data-updating={pending ? 'true' : undefined}>{displayed.pages.map(page =>
      page.view === 'all' ? null : lane(page, page.view))}</div>}
    {displayed && displayedView !== 'board' && displayed.pages.map(page => <section key={page.view + ':' + page.number} className="project-run-list kei-panel-enter" data-updating={pending ? 'true' : undefined}>
      {page.items.length ? <Table>
        <TableHeader><TableRow>{[t('运行', 'Run'), t('已执行轮次', 'Executed rounds'), t('状态与判定', 'Status and verdict'),
          t('耗时', 'Elapsed'), t('费用估算', 'Estimated cost'),
          t('记录时间', 'Recorded time'), t('详情', 'Details')].map(value => <TableHead scope="col" key={value}>{value}</TableHead>)}</TableRow></TableHeader>
        <TableBody>{page.items.map(run => <TableRow key={runKey(run)}>
          <TableHead scope="row" className="project-run-row-title">{run.title}<small>{run.id} · {run.version ?? '—'}</small></TableHead>
          <TableCell data-label={t('已执行轮次', 'Executed rounds')}>{run.progress
            ? `${run.progress.completed} / ${run.progress.planned}` : '—'}</TableCell>
          <TableCell data-label={t('状态与判定', 'Status and verdict')}>{runStatus(run.status, t)} · {activityOrigin(run.origin, t)}
            {run.stop_reason && <small>{stopReason(run.stop_reason, t)}</small>}
            {run.relation === 'inconsistent' && <small>{t('运行关联证据不一致。', 'The run association is inconsistent.')}</small>}
            {run.progress && run.lane === 'finished' && <RunVerdicts progress={run.progress} t={t} />}
          </TableCell>
          <TableCell data-label={t('耗时', 'Elapsed')}>{run.duration_ms == null ? '—' : formatRunMillis(run.duration_ms, language)}</TableCell>
          <TableCell data-label={t('费用估算', 'Estimated cost')}>{run.estimates?.length ? run.estimates.map(item => <small key={item.currency}>
            {new Intl.NumberFormat(language, { style: 'currency', currency: item.currency,
              currencyDisplay: 'code', maximumFractionDigits: 6 }).format(item.amount_micros / 1_000_000)}
          </small>) : '—'}</TableCell>
          <TableCell data-label={t('记录时间', 'Recorded time')}>{formattedTime(run.time, language)}</TableCell>
          <TableCell>{detailsLink(run, true)}</TableCell>
        </TableRow>)}</TableBody>
      </Table> : <p className="project-run-notice">{t('暂无匹配的运行记录。', 'No matching runs.')}</p>}
      <Pager page={page} title={label[page.view]} change={number => pageTo(page, number)} t={t} />
    </section>)}
  </section>
}

export function formatRunMillis(value: number, language: WorkspaceLanguage) {
  if (value === 0) return '0 ms'
  if (value < 1) return '<1 ms'
  const formatter = new Intl.NumberFormat(language, { maximumFractionDigits: 2 })
  return value < 1000 ? `${formatter.format(value)} ms` : `${formatter.format(value / 1000)} s`
}
