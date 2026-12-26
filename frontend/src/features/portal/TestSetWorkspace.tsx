import { useQuery } from '@tanstack/react-query'
import {
  ArrowLeft, ArrowUpRight, BookOpen, BookOpenCheck, Boxes, ChartNoAxesColumn, ChevronLeft,
  ChevronRight, ClipboardCheck, Columns2, Copy, FilePenLine, FileText, Layers, Play, Scale, Search, Table2,
} from 'lucide-react'
import { useLayoutEffect, useRef, useState, type CSSProperties, type MouseEvent, type ReactNode } from 'react'
import { Link, useLocation } from 'react-router'
import { browserSessionRevision, listScenarios, listScenarioVersions, listSuiteVersions, readSuiteVersion, type SuiteVersion } from '@/api/client'
import { Button } from '@/components/ui/button'
import { Choice } from '@/components/ui/choice'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { readPublishedScenario } from './publishedScenarios'
import { Modal, newEvaluationHref } from './shared'
import { useLiquidSwitch } from './useLiquidSwitch'
import {
  foldSetText, groupSuiteVersions, matchesSuite, setPageSize, sortSuiteCards, suiteCriteria, suiteReferences,
  testSetHref, type TestSetChoice, type TestSetReturn, type TestSetRoute, type TestSetScope, type TestSetTransfer,
} from './testSets'
import { workspaceHref, workspaceText, type WorkspaceLanguage } from './workspaceNavigation'
import type { WorkspaceProjects } from './workspaceProjects'
import './test-sets.css'

type CopyText = (zh: string, en: string) => string
type Props = {
  route: TestSetRoute; user: string; language: WorkspaceLanguage; access: WorkspaceProjects; visible: boolean
  returned?: TestSetReturn; rememberReturn: (visit: TestSetReturn) => void
}
type ListState = { query: string; version: string; order: string; page: number; versions: Record<string, string> }
type ReturnPoint = { suite: string; y: number; pending: boolean }
const emptyList = { query: '', version: '', order: 'asc', page: 1, versions: {} }
const tones = [
  [BookOpenCheck, '#dce5f8', '#4b6096'],
  [ChartNoAxesColumn, '#d9eee5', '#377561'],
  [ClipboardCheck, '#ebe3f5', '#795992'],
  [Layers, '#f6e7d6', '#976039'],
  [Boxes, '#dae9f2', '#48768b'],
  [FilePenLine, '#efe1de', '#925957'],
] as const

function Failure({ t, retry, children }: { t: CopyText; retry: () => void; children: ReactNode }) {
  return <div className="test-sets-notice" role="alert"><p>{children}</p>
    <Button type="button" variant="outline" onClick={retry}>{t('重试读取', 'Retry')}</Button>
  </div>
}

function rememberClick(event: MouseEvent<HTMLAnchorElement>, remember: () => void) {
  if (!event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey && event.button === 0) remember()
}

export function TestSetWorkspace(props: Props) {
  const { route, language, access, visible } = props
  const t = (zh: string, en: string) => workspaceText(language, zh, en)
  const [filters, setFilters] = useState<ListState>(emptyList)
  const [returnPoint, setReturnPoint] = useState<ReturnPoint>()
  useLayoutEffect(() => {
    if (returnPoint && route.suite === returnPoint.suite && !returnPoint.pending) {
      setReturnPoint({ ...returnPoint, pending: true })
    }
  }, [returnPoint, route.suite])
  const sessionRevision = browserSessionRevision() ?? ''
  const list = useQuery({
    queryKey: ['test-set-list', route.project, access.proof, sessionRevision],
    queryFn: ({ signal }) => access.readAuthorizedProject(route.project, signal, () => listSuiteVersions(route.project, signal)),
    enabled: !route.suite, staleTime: 0, gcTime: 30_000, refetchOnMount: 'always',
  })
  if (route.suite && route.version) return <PublishedTestSet key={JSON.stringify([route.suite, route.version])}
    {...props} suiteId={route.suite} versionId={route.version} t={t} />
  return <TestSetList
    project={route.project} language={language} t={t}
    items={visible && list.isSuccess && (!returnPoint?.pending || !list.isFetching) ? list.data : undefined}
    error={list.isError} retry={() => { void list.refetch() }}
    filters={filters} update={patch => { setReturnPoint(undefined); setFilters(current => ({ ...current, ...patch })) }}
    point={returnPoint}
    remember={suite => setReturnPoint({ suite, y: window.scrollY, pending: false })}
    restored={page => {
      setReturnPoint(point => point && { ...point, pending: false })
      setFilters(current => current.page === page ? current : { ...current, page })
    }}
  />
}

function TestSetList({ project, language, t, items, error, retry, filters, update, point, remember, restored }: {
  project: string; language: WorkspaceLanguage; t: CopyText; items?: Awaited<ReturnType<typeof listSuiteVersions>>
  error: boolean; retry: () => void; filters: ListState; update: (patch: Partial<ListState>) => void
  point?: ReturnPoint; remember: (suite: string) => void; restored: (page: number) => void
}) {
  const grid = useRef<HTMLDivElement>(null)
  const anchor = useRef<HTMLAnchorElement>(null)
  const paginated = useRef(false)
  const query = foldSetText(filters.query)
  const groups = groupSuiteVersions(items ?? [])
  const versionIds = [...new Set((items ?? []).map(item => item.version_id))].sort()
  const matching = sortSuiteCards(groups.flatMap((group, index) => {
    const versions = group.versions.filter(item => (!filters.version || item.version_id === filters.version) &&
      [group.id, item.title, item.version_id].some(value => foldSetText(value).includes(query)))
    if (!versions.length) return []
    const selected = versions.find(item => item.version_id === filters.versions[group.id]) ?? versions[0]
    return [{ ...group, versions, selected, versionCount: group.versions.length, tone: index % tones.length }]
  }), filters.order)
  const pages = Math.max(1, Math.ceil(matching.length / setPageSize))
  const anchorIndex = point ? matching.findIndex(group => group.id === point.suite) : -1
  const page = point?.pending && anchorIndex >= 0 ? Math.floor(anchorIndex / setPageSize) + 1 : Math.min(filters.page, pages)
  const first = (page - 1) * setPageSize

  useLayoutEffect(() => {
    if (!items || !point?.pending || !grid.current) return
    const frame = requestAnimationFrame(() => {
      const target = anchor.current ?? grid.current
      if (!target) return
      window.scrollTo(0, anchor.current ? point.y : 0)
      target.focus({ preventScroll: true })
      const bounds = target.getBoundingClientRect()
      if (bounds.top < 0 || bounds.bottom > window.innerHeight) target.scrollIntoView({ block: 'nearest' })
      if (document.activeElement === target) restored(page)
    })
    return () => cancelAnimationFrame(frame)
  }, [items, page, point, restored])

  useLayoutEffect(() => {
    if (!paginated.current) return
    paginated.current = false
    grid.current?.focus({ preventScroll: true })
    if (grid.current && grid.current.getBoundingClientRect().top < 0) grid.current.scrollIntoView({ block: 'start' })
  }, [page])

  const [statusFilter, setStatusFilter] = useState<'all' | 'published'>('all')
  const statusTabs = useLiquidSwitch<HTMLDivElement>(statusFilter, `${language}:${groups.length}`)
  const versionItems = [
    ['', t('所有版本', 'All versions')] as const,
    ...(filters.version && !versionIds.includes(filters.version) ? [[filters.version, filters.version] as const] : []),
    ...versionIds.map(id => [id, id] as const),
  ]
  const orderItems = [
    ['asc', t('名称升序', 'Name ascending')] as const,
    ['desc', t('名称降序', 'Name descending')] as const,
    ['id', t('按编号', 'By ID')] as const,
  ]

  function turn(next: number) {
    paginated.current = true
    update({ page: next })
  }

  return <section className="test-sets" aria-labelledby="test-sets-title">
    <header className="test-sets-head">
      <div><h1 id="test-sets-title">{t('评测集', 'Test sets')}</h1>
        <p>{t('管理项目里的题目和版本，选择一套题开始评测。', 'Manage questions and versions. Choose a set to evaluate.')}</p></div>
    </header>
    <div className="test-sets-tools">
      <div ref={statusTabs} className="test-sets-switch test-sets-states" role="group" aria-label={t('发布状态', 'Publish status')}>
        <button type="button" aria-pressed={statusFilter === 'all'} onClick={() => { setStatusFilter('all'); update({ page: 1 }) }}>
          {t('全部', 'All')} {matching.length}
        </button>
        <button type="button" aria-pressed={statusFilter === 'published'} onClick={() => { setStatusFilter('published'); update({ page: 1 }) }}>
          {t('已发布', 'Published')} {matching.length}
        </button>
      </div>
      <div className="test-sets-tools-right">
        <label className="test-sets-search"><Search aria-hidden="true" /><input type="search" value={filters.query}
          aria-label={t('搜索评测集', 'Search test sets')} placeholder={t('搜索名称、编号或版本', 'Search name, ID or version')}
          onChange={event => update({ query: event.target.value, page: 1 })} /></label>
        <Choice
          label={t('版本筛选', 'Filter versions')}
          value={filters.version}
          items={versionItems}
          onChange={version => update({ version, page: 1 })}
        />
        <Choice
          label={t('排序', 'Sort')}
          value={filters.order}
          align="end"
          items={orderItems}
          onChange={order => update({ order, page: 1 })}
        />
      </div>
    </div>
    {error ? <Failure t={t} retry={retry}>{t('暂时无法读取评测集。', 'Unable to load test sets.')}</Failure>
      : !items ? <p className="test-sets-notice kei-delayed-status" role="status">{t('正在读取评测集…', 'Loading test sets…')}</p>
      : <>
        <div key={page + ':' + filters.order + ':' + filters.version + ':' + statusFilter} className="test-sets-grid kei-panel-enter" role="group" ref={grid} tabIndex={-1} aria-label={t('评测集列表', 'Test set list')}>
          {matching.slice(first, first + setPageSize).map(group => {
            const { id, selected, versions } = group
            const [Icon, tint, hue] = tones[group.tone]
            const last = point?.suite === id
            const target = workspaceHref(testSetHref(project, id, selected.version_id), language)
            return <article key={id} style={{ '--set-tint': tint, '--set-color': hue } as CSSProperties}>
              <div className="test-sets-card-top">
                <span className="test-sets-icon"><Icon aria-hidden="true" /></span>
                <code className="test-sets-card-id">{id}</code>
                <span className="test-sets-badge">{t('已发布', 'Published')}</span>
              </div>
              <div className="test-sets-card-body">
                <h2><Link ref={last ? anchor : undefined} to={target}
                  onClick={event => rememberClick(event, () => remember(id))}>{selected.title}</Link></h2>
                <p>{t('核对已发布版本的题目、参考答案与原文依据。', 'Inspect published cases, reference answers and source evidence.')}</p>
              </div>
              <div className="test-sets-counts-bar">
                {versions.length > 1 ? (
                  <Choice
                    className="test-sets-version-choice"
                    label={t('版本 ', 'Version ') + id}
                    value={selected.version_id}
                    items={versions.map(item => [item.version_id, item.version_id] as const)}
                    onChange={versionId => update({ versions: { ...filters.versions, [id]: versionId } })}
                  />
                ) : (
                  <span className="test-sets-ver-static"><strong>{selected.version_id}</strong></span>
                )}
                <span className="test-sets-ver-count">{t(`共 ${group.versionCount} 个发布版本`, `${group.versionCount} published ${group.versionCount === 1 ? 'version' : 'versions'}`)}</span>
              </div>
              <div className="test-sets-row test-sets-card-foot">
                <small className="test-sets-viewed">{last ? t('刚刚查看', 'Just viewed') : `${t('当前版本', 'Current')} ${selected.version_id}`}</small>
                <Link to={target + '&select=evaluation'} className="test-sets-link"
                  onClick={event => rememberClick(event, () => remember(id))}>
                  {t('用于评测', 'Evaluate')}<ChevronRight aria-hidden="true" /></Link>
              </div>
            </article>
          })}
        </div>
        {!groups.length ? <p className="test-sets-notice" role="status">{t('这个项目暂无已发布评测集。', 'This project has no published test sets.')}</p>
          : !matching.length ? <div className="test-sets-notice"><p role="status">{t('未找到匹配的评测集。', 'No matching test sets.')}</p>
            <Button type="button" variant="outline" onClick={() => update({ query: '', version: '', page: 1 })}>
              {t('清除筛选', 'Clear filters')}</Button></div> : <div className="test-sets-row test-sets-pages">
            <small role="status">{first + 1}–{Math.min(first + setPageSize, matching.length)} / {matching.length}</small>
            {pages > 1 && <nav aria-label={t('评测集分页', 'Test set pages')}>
              <Button type="button" variant="outline" aria-label={t('上一页', 'Previous page')}
                disabled={page === 1} onClick={() => turn(page - 1)}><ChevronLeft aria-hidden="true" /></Button>
              <label>{t('页码', 'Page')}{' '}<select aria-label={t('页码', 'Page')} value={page}
                onChange={event => turn(Number(event.target.value))}>
                {Array.from({ length: pages }, (_, index) => index + 1).map(index => <option value={index} key={index}>{index}</option>)}
              </select></label>
              <Button type="button" variant="outline" aria-label={t('下一页', 'Next page')}
                disabled={page === pages} onClick={() => turn(page + 1)}><ChevronRight aria-hidden="true" /></Button>
            </nav>}
          </div>}
      </>}
  </section>
}

function PublishedTestSet({ route, suiteId, versionId, language, visible, access, user, t, returned, rememberReturn }: Props & {
  suiteId: string; versionId: string; t: CopyText
}) {
  const sessionRevision = browserSessionRevision() ?? ''
  const suite = useQuery({
    queryKey: ['test-set-version', route.project, suiteId, versionId, access.proof, sessionRevision],
    queryFn: ({ signal }) => access.readAuthorizedProject(route.project, signal, async () => {
      const item = await readSuiteVersion(route.project, suiteId, versionId, signal)
      if (item.suite_id !== suiteId || item.version_id !== versionId) throw new Error('Published set binding mismatch')
      return item
    }),
    staleTime: 0, gcTime: 30_000, refetchOnMount: 'always',
  })
  return <section className="test-sets test-set-detail kei-panel-enter">
    <Link className="test-sets-link test-set-back" to={workspaceHref(testSetHref(route.project), language)}>
      <ArrowLeft aria-hidden="true" />{t('返回评测集', 'Back to test sets')}</Link>
    {suite.isError ? <>
      <header className="test-sets-head">
        <div><h1>{t('评测集详情', 'Test set details')}</h1>
          <p><code>{suiteId} / {versionId}</code></p></div>
      </header>
      <Failure t={t} retry={() => { void suite.refetch() }}>
        {t('暂时无法读取此发布版本。', 'Unable to load this published version.')}</Failure>
    </> : !suite.data ? <>
      <header className="test-sets-head">
        <div><h1>{t('评测集详情', 'Test set details')}</h1>
          <p><code>{suiteId} / {versionId}</code></p></div>
      </header>
      <p className="test-sets-notice kei-delayed-status" role="status">{t('正在读取发布版本…', 'Loading published version…')}</p>
    </> : <SetCases project={route.project} user={user} suite={suite.data} t={t}
      visible={visible && suite.isSuccess} language={language} access={access} returned={returned}
      rememberReturn={rememberReturn} />}
  </section>
}

type SetSource = SuiteVersion['sources'][number]

function SourceExcerpt({ source, t }: { source: SetSource; t: CopyText }) {
  return <figure className="test-set-doc">
    <figcaption>
      <span className="test-set-doc-title"><FileText aria-hidden="true" /><strong>{source.title}</strong></span>
      <small><code>{source.source_id} / {source.version_id}</code> · {t('第 ' + source.page + ' 页', 'Page ' + source.page)}</small>
    </figcaption>
    <div className="test-set-paper">
      <div className="test-set-paper-head">
        <small>{source.title}</small>
        <small>{source.version_id}</small>
      </div>
      <blockquote>{source.text}</blockquote>
      <div className="test-set-paper-foot">
        <span>{source.source_id}</span>
        <span>{source.page}</span>
      </div>
    </div>
  </figure>
}

function SetCases({ project, user, suite, t, language, access, visible, returned, rememberReturn }: {
  project: string; user: string; suite: SuiteVersion; t: CopyText; language: WorkspaceLanguage
  access: WorkspaceProjects; visible: boolean; returned?: TestSetReturn; rememberReturn: (visit: TestSetReturn) => void
}) {
  const location = useLocation()
  const params = new URLSearchParams(location.search)
  const initialCase = params.get('case')
  const [current, select] = useState(returned?.current ?? initialCase ?? suite.cases[0]?.id)
  const [table, setTable] = useState(returned?.table ?? false)
  const [query, setQuery] = useState(returned?.query ?? '')
  const [filter, setFilter] = useState(returned?.filter ?? 'all')
  const [source, setSource] = useState(returned?.source ?? '')
  const [checked, setChecked] = useState(returned?.checked ?? [])
  const [draft, setDraft] = useState<string[]>([])
  const [choice, setChoice] = useState<TestSetChoice | undefined>(returned?.choice)
  const [dialog, setDialog] = useState<'draft' | 'transfer' | undefined>(
    !returned && params.get('select') === 'evaluation' ? 'transfer' : undefined,
  )
  const [message, setMessage] = useState('')
  const tabs = useLiquidSwitch<HTMLDivElement>(table ? 'table' : 'reader', language)
  const rows = useRef<HTMLDivElement>(null)
  const tableRegion = useRef<HTMLDivElement>(null)
  const openCase = useRef(false)
  const returnFromReader = useRef<{ id: string; y: number; x: number } | undefined>(undefined)
  const returnY = useRef(returned?.y)
  const match = foldSetText(query)
  const available = suite.cases.map(item => ({ item, refs: suiteReferences(suite, item) }))
  const visibleCases = available.filter(({ item, refs }) =>
    (filter === 'all' || filter === 'critical' && item.critical || filter === 'missing' && refs.length === 0) &&
    (!source || refs.some(ref => ref.source_id === source)) &&
    [item.id, item.input_text, item.expected, ...refs.map(ref => ref.title)].some(text => foldSetText(text).includes(match)))
  const active = visibleCases.find(({ item }) => item.id === current) ?? visibleCases[0]
  const activeIndex = visibleCases.indexOf(active)
  const all = visibleCases.length > 0 && visibleCases.every(({ item }) => checked.includes(item.id))
  const hidden = checked.filter(id => !visibleCases.some(({ item }) => item.id === id)).length
  const sources = Array.from(new Map(suite.sources.map(item => [item.source_id, item.title])))
  const hasDraft = active && draft.includes(active.item.id)
  const criteria = active ? suiteCriteria(suite, active.item) : []
  const caseRefs = active?.refs.filter(ref => !criteria.some(check => check.excerpt === ref)) ?? []
  const selection: TestSetChoice = choice ?? {
    scope: checked.length ? 'selected' : 'whole', scenario: '', revision: null, confirmed: null,
  }

  useLayoutEffect(() => {
    if (!visible) return
    if (returnY.current !== undefined) {
      window.scrollTo(0, returnY.current)
      returnY.current = undefined
    }
    if (table && returnFromReader.current) {
      const { id, x, y } = returnFromReader.current
      returnFromReader.current = undefined
      const region = tableRegion.current
      if (!region) return
      region.scrollLeft = x
      window.scrollTo(0, y)
      const target = Array.from(region.querySelectorAll<HTMLButtonElement>('[data-case-inspect]'))
        .find(button => button.dataset.caseInspect === id) ?? region
      target.focus({ preventScroll: true })
    } else if (!table && openCase.current) {
      openCase.current = false
      rows.current?.querySelector<HTMLButtonElement>('button[aria-pressed="true"]')?.focus({ preventScroll: true })
    }
  }, [table, active?.item.id, visible])

  function selectMany(ids: string[], on: boolean) {
    setChecked(current => on ? [...new Set([...current, ...ids])] : current.filter(id => !ids.includes(id)))
  }
  function copyToDraft(ids: string[]) {
    if (!visible || !access.canReadProjectNow(project)) return
    const next = [...new Set([...draft, ...ids])]
    setDraft(next)
    setMessage(t('本地草稿共 ' + next.length + ' 题，刷新后清空。', next.length + ' cases in this local draft. Cleared on reload.'))
  }

  const caseFilterItems = [
    ['all', t('全部题目', 'All cases')] as const,
    ['critical', t('关键题', 'Critical cases')] as const,
    ['missing', t('未绑定原文', 'No source linked')] as const,
  ]
  const sourceFilterItems = [
    ['', t('全部来源', 'All sources')] as const,
    ...sources.map(([id, title]) => [id, `${title} · ${id}`] as const),
  ]

  return <>
    <header className="test-set-detail-head">
      <div className="test-set-detail-title">
        <div className="test-set-title-line">
          <h1>{visible ? suite.title : t('评测集详情', 'Test set details')}</h1>
          <span className="test-set-ver-tag">{suite.version_id}</span>
          {visible && <span className="test-sets-badge">{t('已发布', 'Published')}</span>}
        </div>
        <div className="test-set-meta-line">
          <span>{t('整版题目', 'Full version')} {suite.cases.length}</span>
          <i aria-hidden="true" />
          <span>{t('判据版本', 'Rule version')} <code>{suite.rule.id} / {suite.rule.version_id}</code></span>
          <i aria-hidden="true" />
          <code>{suite.suite_id}</code>
        </div>
      </div>
      <div className="test-set-head-actions">
        <Button type="button" variant="outline" className="test-set-draft-btn" onClick={() => setDialog('draft')}>
          <Copy aria-hidden="true" />{t('本地草稿', 'Local draft')} · {draft.length}
        </Button>
        <Button type="button" className="test-set-eval-btn" onClick={() => setDialog('transfer')}>
          <Play aria-hidden="true" />{t('新建评测', 'New evaluation')}
        </Button>
      </div>
    </header>
    <div className="test-sets-tools test-sets-case-tools">
      <div ref={tabs} className="test-sets-switch" role="group" aria-label={t('切换视图', 'Case view')}
        onKeyDown={event => {
          if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return
          event.preventDefault()
          setTable(!table)
          event.currentTarget.querySelectorAll<HTMLButtonElement>('button')[table ? 0 : 1]?.focus()
        }}>
        <button type="button" aria-pressed={!table} onClick={() => setTable(false)}><Columns2 aria-hidden="true" />{t('逐题核对', 'Inspect cases')}</button>
        <button type="button" aria-pressed={table} onClick={() => setTable(true)}><Table2 aria-hidden="true" />{t('表格管理', 'Manage cases')}</button>
      </div>
      <div className="test-sets-tools-right">
        <label className="test-sets-search"><Search aria-hidden="true" /><input type="search" value={query} placeholder={t('搜索题目、编号或参考答案', 'Search cases, IDs or answers')}
          aria-label={t('搜索题目', 'Search cases')} onChange={event => setQuery(event.target.value)} /></label>
        <Choice
          label={t('题目筛选', 'Case filter')}
          value={filter}
          items={caseFilterItems}
          onChange={setFilter}
        />
        <Choice
          label={t('原文来源', 'Source')}
          value={source}
          align="end"
          items={sourceFilterItems}
          onChange={setSource}
        />
      </div>
    </div>
    <div className="test-sets-row test-sets-counts">
      <p role="status">{t('筛选结果', 'Matches')} {visibleCases.length} / {suite.cases.length} · {t('已选', 'Selected')} {checked.length}
        {hidden > 0 && <small> · {t('未显示', 'Hidden')} {hidden}</small>}</p>
      {table && <Button type="button" variant="outline" disabled={!checked.length} onClick={() => copyToDraft(checked)}>
        <Copy aria-hidden="true" />{t('复制到草稿', 'Copy to draft')}</Button>}
    </div>
    {!active ? <div className="test-sets-notice"><p role="status">{t('没有找到匹配的题目。', 'No matching cases.')}</p>
      <Button type="button" variant="outline" onClick={() => { setQuery(''); setFilter('all'); setSource('') }}>{t('清空搜索与筛选', 'Reset search and filters')}</Button>
    </div> : table ? <div key="table" ref={tableRegion} className="test-sets-table kei-panel-enter" role="region" tabIndex={0} aria-label={t('题目表格', 'Case table')}>
      <Table aria-label={suite.title}>
        <TableHeader><TableRow>
          <TableHead scope="col"><input type="checkbox" checked={all} aria-label={t('全选搜索结果', 'Select all matches')}
            ref={node => { if (node) node.indeterminate = !all && visibleCases.some(({ item }) => checked.includes(item.id)) }}
            onChange={event => selectMany(visibleCases.map(({ item }) => item.id), event.target.checked)} /></TableHead>
          {[t('题号', 'Case ID'), t('题目', 'Question'), t('参考答案', 'Reference answer'),
            t('原文证据', 'Source'), t('操作', 'Action')].map(text => <TableHead key={text} scope="col">{text}</TableHead>)}
        </TableRow></TableHeader>
        <TableBody>{visibleCases.map(({ item, refs }) => <TableRow key={item.id} data-current={item.id === active.item.id}>
          <TableCell><input type="checkbox" checked={checked.includes(item.id)} aria-label={t('选择 ', 'Select ') + item.id}
            onChange={event => selectMany([item.id], event.target.checked)} /></TableCell>
          <TableHead scope="row"><code>{item.id}</code>{item.critical && <small>{t('关键题', 'Critical')}</small>}</TableHead>
          <TableCell>{item.input_text}</TableCell>
          <TableCell>{item.expected}</TableCell>
          <TableCell>{refs.length ? refs.map(ref => <small key={JSON.stringify([ref.source_id, ref.version_id, ref.page])}>
            {ref.title} · {ref.version_id} · {t('第 ' + ref.page + ' 页', 'Page ' + ref.page)}</small>) : t('未绑定原文', 'No source linked')}</TableCell>
          <TableCell><button type="button" className="test-sets-link" data-case-inspect={item.id} aria-label={t('核对 ', 'Inspect ') + item.id}
            onClick={() => {
              returnFromReader.current = { id: item.id, x: tableRegion.current?.scrollLeft ?? 0, y: window.scrollY }
              select(item.id)
              openCase.current = true
              setTable(false)
            }}>{t('核对', 'Inspect')}<ChevronRight aria-hidden="true" /></button></TableCell>
        </TableRow>)}</TableBody>
      </Table>
    </div> : <div key="reader" className="test-sets-reader kei-panel-enter">
      <div className="test-sets-pane test-sets-case-list" ref={rows} role="group" aria-label={t('题目目录', 'Cases')}>
        <div className="test-sets-row test-sets-list-head">
          <h2>{t('题目目录', 'Cases')}</h2>
          <small>{visibleCases.length}{t(' 题', ' cases')}</small>
        </div>
        {visibleCases.map(({ item, refs }) => <button type="button" key={item.id} aria-pressed={item.id === active.item.id}
          onClick={() => select(item.id)}>
          <span className="test-sets-row"><code>{item.id}</code>
            <small>{refs[0] && t('第 ' + refs[0].page + ' 页', 'Page ' + refs[0].page)}</small></span>
          <strong>{item.input_text}</strong>
        </button>)}
      </div>
      <article key={active.item.id} className="test-sets-pane test-sets-question kei-panel-enter" aria-labelledby="set-question">
        <div className="test-sets-row test-set-case-head">
          <div className="test-set-case-tags">
            <code className="test-set-case-id">{active.item.id}</code>
            {active.item.critical && <span className="test-set-ver-tag">{t('关键题', 'Critical')}</span>}
          </div>
          <Button type="button" variant="outline" className="test-set-copy-btn" disabled={hasDraft} onClick={() => copyToDraft([active.item.id])}>
            <Copy aria-hidden="true" />{hasDraft ? t('已复制到草稿', 'Copied to draft') : t('复制到草稿', 'Copy to draft')}</Button>
        </div>
        <h2 id="set-question">{active.item.input_text}</h2>
        <div className={'test-set-answer-grid' + (!criteria.length ? ' is-two-col' : '')}>
          <div className="test-set-answer-col">
            <div className="test-set-caption"><BookOpen aria-hidden="true" />{t('参考答案', 'Reference answer')}</div>
            <strong className="test-set-expected">{active.item.expected}</strong>
          </div>
          {!criteria.length && <div className="test-set-answer-col">
            <div className="test-set-caption"><Scale aria-hidden="true" />{t('通过判据', 'Acceptance criteria')}</div>
            <p><code>{active.item.criterion_id}</code> · {suite.rule.criteria.find(rule => rule.id === active.item.criterion_id)?.condition}</p>
          </div>}
        </div>
        {criteria.length > 0 && <>
          <h3>{t('结果判据', 'Result criteria')}</h3>
          <ul className="test-sets-criteria">{criteria.map(check => <li key={check.criterion_id}>
            <div className="test-sets-row"><code>{check.criterion_id}</code>
              <small>{check.required ? t('必过', 'Required') : t('仅诊断', 'Diagnostic')}</small></div>
            <p>{check.condition}</p>
            {check.expected != null && <p><strong>{t('预期答复', 'Expected answer')}</strong> · {check.expected}</p>}
            {check.excerpt && <SourceExcerpt source={check.excerpt} t={t} />}
          </li>)}</ul>
        </>}
        {(!active.refs.length || caseRefs.length > 0) && <div className="test-set-sources">
          {!active.refs.length && <>
            <h3>{t('原文依据', 'Source evidence')}</h3>
            <p>{t('此题本版本未绑定原文。', 'This version has no source linked for this case.')}</p>
          </>}
          {caseRefs.map(ref => <SourceExcerpt key={JSON.stringify([ref.source_id, ref.version_id, ref.page])} source={ref} t={t} />)}
        </div>}
        <div className="test-sets-row test-set-case-pager">
          <button type="button" className="test-sets-link" disabled={activeIndex <= 0}
            onClick={() => select(visibleCases[activeIndex - 1].item.id)}><ChevronLeft aria-hidden="true" />{t('上一题', 'Previous case')}</button>
          <small>{activeIndex + 1} / {visibleCases.length}</small>
          <button type="button" className="test-sets-link" disabled={activeIndex >= visibleCases.length - 1}
            onClick={() => select(visibleCases[activeIndex + 1].item.id)}>{t('下一题', 'Next case')}<ChevronRight aria-hidden="true" /></button>
        </div>
      </article>
    </div>}
    {message && <p className="sr-only" role="status">{message}</p>}
    {visible && dialog === 'draft' && <Modal title={t('本地草稿', 'Local draft')} close={() => setDialog(undefined)}>
      <div className="test-sets-draft">
        <p>{t('仅在本次访问保存，刷新后清空。', 'Kept for this visit and cleared on reload.')}</p>
        {draft.length ? <ul>{suite.cases.filter(item => draft.includes(item.id)).map(item => <li key={item.id}>
          <code>{item.id}</code> · {item.input_text}</li>)}</ul> : <p>{t('暂无草稿题目。', 'The draft is empty.')}</p>}
      </div>
    </Modal>}
    {dialog === 'transfer' && <SetTransferPicker {...{ project, user, suite, checked, t, language, access, visible }}
      choice={selection} choose={setChoice} close={() => setDialog(undefined)} returnKey={location.key}
      remember={transfer => rememberReturn({
        origin: location.key, project, user, suite: suite.suite_id, version: suite.version_id, choice: selection, checked,
        transfer, current, table, query, filter, source, y: window.scrollY,
      })} />}
  </>
}

function SetTransferPicker({ project, user, suite, checked, t, language, access, visible,
  choice, choose, close, returnKey, remember }: {
  project: string; user: string; suite: SuiteVersion; checked: string[]; t: CopyText; language: WorkspaceLanguage
  access: WorkspaceProjects; visible: boolean; choice: TestSetChoice; choose: (choice: TestSetChoice) => void
  close: () => void; returnKey: string; remember: (transfer: TestSetReturn['transfer']) => void
}) {
  const [transferKey] = useState(() => Array.from(crypto.getRandomValues(new Uint32Array(4))).join('-'))
  const { scope, scenario, revision, confirmed } = choice
  const plans = useQuery({
    queryKey: ['test-set-transfer-plans', project],
    queryFn: ({ signal }) => access.readAuthorizedProject(project, signal, () => listScenarios(project, signal)),
    staleTime: 0, gcTime: 0,
  })
  const versions = useQuery({
    queryKey: ['test-set-transfer-revisions', project, scenario],
    queryFn: ({ signal }) => access.readAuthorizedProject(project, signal, () => listScenarioVersions(project, scenario, signal)),
    enabled: Boolean(scenario), staleTime: 0, gcTime: 0,
  })
  const snapshot = useQuery({
    queryKey: ['test-set-transfer-snapshot', project, scenario, revision],
    queryFn: ({ signal }) => access.readAuthorizedProject(project, signal, () => readPublishedScenario(project, scenario, revision!, signal)),
    enabled: Boolean(scenario && revision), staleTime: 0, gcTime: 0,
  })
  const published = snapshot.isSuccess && !snapshot.isFetching ? snapshot.data : undefined
  const matching = published && matchesSuite(suite, published)
  const subset = matching ? published.snapshot.case_ids : []
  const confirmation = matching ? [scenario, revision, published.snapshot_sha256].join('/') : null
  const needsConfirmation = scope === 'scenario' && confirmation !== confirmed
  const ids = scope === 'selected' ? checked : scope === 'scenario' ? (needsConfirmation ? [] : subset)
    : suite.cases.map(item => item.id)
  const binding = matching && ids.length > 0 && ids.every(id => subset.includes(id))
  const transfer: TestSetTransfer | undefined = binding && revision !== null && published ? {
    user, project, suite: suite.suite_id, version: suite.version_id, scope, ids, scenario, revision,
    snapshot: published.snapshot_sha256, returnKey,
  } : undefined
  const single = transfer && scope === 'selected' && ids.length === 1
  const path = newEvaluationHref({ project, mode: 'trial', ...(single ? { scenario, version: revision! } : {}) }, language)
  const params = new URLSearchParams({ fromSet: '1' })
  if (single) params.set('case', ids[0])
  if (!visible) return null
  return <Modal title={t('带入新建评测', 'Use in new evaluation')} close={close}>
  <div className="test-sets-picker">
    <p><strong>{suite.title}</strong> · <code>{suite.suite_id} / {suite.version_id}</code></p>
    <label>{t('带入范围', 'Selection scope')}{' '}<select value={scope} onChange={event => {
      const next = event.target.value as TestSetScope
      choose({ ...choice, scope: next, confirmed: next === 'scenario' ? confirmation : null })
    }}>
      <option value="whole">{t('整组', 'Whole set')} · {suite.cases.length}</option>
      <option value="selected" disabled={!checked.length}>{t('勾选题目', 'Selected cases')} · {checked.length}</option>
      <option value="scenario" disabled={scope !== 'scenario' && !subset.length}>
        {t('已发布场景子集', 'Published scenario subset')} · {subset.length}</option>
    </select></label>
    <label>{t('评测场景', 'Scenario')}{' '}<select value={scenario} onChange={event => {
      choose({ ...choice, scenario: event.target.value, revision: null, confirmed: null })
    }}><option value="">{t('请选择场景', 'Choose a scenario')}</option>
      {plans.isSuccess && plans.data.map(item => <option value={item.id} key={item.id}>{item.name} · {item.id}</option>)}
    </select></label>
    {scenario && <label>{t('已发布场景版本', 'Published scenario version')}{' '}
      <select value={revision ?? ''} onChange={event => {
        choose({ ...choice, revision: event.target.value ? Number(event.target.value) : null, confirmed: null })
      }}>
        <option value="">{t('请选择发布版本', 'Choose a published version')}</option>
        {versions.isSuccess && versions.data.map(item => <option key={item.version} value={item.version}>{item.version}</option>)}
      </select></label>}
    {(plans.isFetching || versions.isFetching || snapshot.isFetching) && <p role="status">{t('正在核对发布场景…', 'Checking published scenarios…')}</p>}
    {plans.isError && <Failure t={t} retry={() => { void plans.refetch() }}>{t('无法读取场景。', 'Unable to load scenarios.')}</Failure>}
    {versions.isError && <Failure t={t} retry={() => { void versions.refetch() }}>{t('无法读取场景版本。', 'Unable to load scenario versions.')}</Failure>}
    {snapshot.isError && <Failure t={t} retry={() => { void snapshot.refetch() }}>{t('无法读取场景快照。', 'Unable to load this scenario snapshot.')}</Failure>}
    {((plans.isSuccess && !plans.data.length) || (scenario && versions.isSuccess && !versions.data.length) || published && !matching) &&
      <p role="status">{t('当前范围没有适用的发布场景版本。', 'No applicable published scenario version in the current scope.')}</p>}
    {matching && <p>{t('发布场景子集', 'Published scenario subset')} {subset.length} / {suite.cases.length} · {published.snapshot.name}</p>}
    {needsConfirmation && confirmation && <Button type="button" variant="outline" onClick={() => {
      if (access.canReadProjectNow(project)) choose({ ...choice, confirmed: confirmation })
    }}>{t('确认此场景子集', 'Confirm this scenario subset')}</Button>}
    {matching && ids.length > 0 && !binding && <p role="status">{t('所选范围超出该发布场景的题目。', 'The selection extends beyond this published scenario.')}</p>}
    <p>{t('带入题目', 'Cases to carry')} {ids.length}{scope !== 'whole' && ids.length > 0 && ' · ' + ids.join('、')}</p>
    {binding && !single && <p role="status">{t('现有入口仅支持明确的单题。可带入此范围查看限制，或返回表格只勾选一道题。',
      'The current entry accepts one explicit case. Carry this scope to review the limitation or select one case in the table.')}</p>}
    {transfer && <Link className="btn" to={path + '&' + params} state={{ testSetTransfer: transfer, testSetTransferKey: transferKey }}
      onClick={event => {
        if (!access.canReadProjectNow(project)) event.preventDefault()
        else rememberClick(event, () => remember({ key: transferKey, selection: transfer }))
      }}>
      {t('带入新建评测', 'Use in new evaluation')}<ArrowUpRight aria-hidden="true" /></Link>}
  </div></Modal>
}

