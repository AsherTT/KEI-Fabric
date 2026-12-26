import { useQueries, useQuery, useQueryClient } from '@tanstack/react-query'
import { useEffect, useLayoutEffect, useRef, useState, type RefObject } from 'react'
import { ArrowLeft, ArrowUpRight, BookOpenCheck, ChevronRight, FileText, History, Pencil, Plus, ScanLine, Search } from 'lucide-react'
import { Link, useLocation, useNavigate, useSearchParams } from 'react-router'
import {
  listScenarios, listScenarioVersions, ProjectRequestError, projectQuery, readScenarioDraft,
  type ScenarioDraft, type ScenarioVersion, type ScenarioVersionSummary,
} from '@/api/client'
import { findSource } from './recordLabels'
import { readPublishedScenario } from './publishedScenarios'
import { ScenarioDraftEditor } from './ScenarioDraftEditor'
import { ruleDraftKey, ScenarioRuleDraft, type ScenarioReading, type ScenarioText } from './ScenarioRuleDraft'
import { catalogLink, Modal, newEvaluationHref, scenarioHref, type ScenarioRoute } from './shared'
import { useLiquidSwitch } from './useLiquidSwitch'
import type { WorkspaceProjects } from './workspaceProjects'
import './scenario-library.css'

type Translate = ScenarioText
type RememberEvaluation = (focus: string, source?: string) => void
type Pane = {
  route: ScenarioRoute
  visible: boolean
  lang?: string | null
  t: Translate
  recheckAccess: () => void
  memory: ScenarioReading
  rememberEvaluation: RememberEvaluation
  returnReading?: { focus: string; top: number }
}

// Child errors already trigger a project access recheck. Retry explicitly so
// re-enabling the pane after that check cannot create a retry loop.
const fetchOptions = { staleTime: 0, retry: false, retryOnMount: false } as const
const unavailable = (error: Error) => error instanceof ProjectRequestError &&
  [401, 403, 404].includes(error.status)

function ReadFailure({ error, t, retry }: { error: Error; t: Translate; retry: () => void }) {
  return <div className="registry-alert">
    <p role="alert">{unavailable(error)
      ? t('记录不存在或无权访问。', 'This record is unavailable or you do not have access.')
      : t('暂时无法读取记录，请重试。', 'Unable to read this record. Try again.')}</p>
    <button className="btn" type="button" onClick={retry}>{t('重试读取', 'Retry')}</button>
  </div>
}

function localDraftHref(route: ScenarioRoute, lang: string | null | undefined, edit: string) {
  const base = scenarioHref(route, lang)
  return base + (base.includes('?') ? '&' : '?') + 'ruleDraft=' + encodeURIComponent(edit)
}

const directoryPageSize = 6

function useScenarioDirectory(project: string, visible: boolean) {
  return useQuery({
    queryKey: ['scenario-directory', project],
    queryFn: async ({ signal }) => {
      const records = await listScenarios(project, signal)
      if (records.some(item => item.project_id !== project)) throw new Error('Scenario directory binding mismatch')
      return [...new Map(records.map(item => [item.id, item])).values()]
    },
    enabled: query => visible && query.state.status !== 'error', ...fetchOptions,
  })
}

function newestSummary(versions: ScenarioVersionSummary[]) {
  return versions.reduce<ScenarioVersionSummary | undefined>((prior, next) =>
    !prior || next.version > prior.version ? next : prior, undefined)
}

type DirectoryEntry = {
  item: ScenarioDraft
  latest?: ScenarioVersionSummary
  serverDraft: boolean
  localVersions: number[]
  status: 'pending' | 'error' | 'verified'
  retry: () => void
}

function PublicationStatus({ children, tone = 'neutral' }: {
  children: string; tone?: 'published' | 'draft' | 'neutral'
}) {
  return <span className="scenario-status" data-tone={tone}>{children}</span>
}

function ScenarioCard({ entry, pane, filter, track, scanning }: {
  entry: DirectoryEntry; pane: Pane; filter: number; scanning: boolean
  track: (identity: string) => { 'data-directory-item': string; onClick: () => void }
}) {
  const { route, lang, t } = pane
  const { item, latest, localVersions, serverDraft, status, retry } = entry
  const target = { ...route, id: item.id }
  const publication = latest && { ...target, version: latest.version }
  const publicationHref = publication && scenarioHref(publication, lang)
  const publishedTitleUnknown = filter === 1 && latest?.version !== item.revision
  const heading = publishedTitleUnknown ? t('已发布场景', 'Published scenario') : item.name
  return <article className="scenario-pane scenario-card">
    <header className="scenario-card-head">
      <span className="scenario-stamp"><BookOpenCheck aria-hidden="true" /></span>
      <div>
        <small>{serverDraft && latest && filter !== 1
          ? t('服务端草稿名称', 'Server draft name') : t('未分类', 'Unclassified')}</small>
        <h2><Link className="scenario-card-name" to={filter === 1 && publicationHref ? publicationHref : scenarioHref(target, lang)}
          {...track(item.id + '/title')}>{heading}</Link></h2>
      </div>
      {status === 'verified' && <div className="scenario-card-status">
        {latest && <PublicationStatus tone="published">{t('已发布', 'Published') + ' · v' + latest.version}</PublicationStatus>}
        {filter !== 1 && (serverDraft || localVersions.length > 0) &&
          <PublicationStatus tone="draft">{t('草稿', 'Draft')}</PublicationStatus>}
      </div>}
    </header>
    {status === 'error' ? <p className="scenario-actions">
      {t('发布状态未核实', 'Publication status unverified')}
      <button className="scenario-action" type="button" disabled={scanning} onClick={retry}>{t('重试版本列表', 'Retry version list')}</button>
    </p> : status === 'pending' ? <p className="scenario-caption">{t('正在核对发布状态…', 'Checking publication…')}</p>
      : <>
        {(serverDraft && filter !== 1 || latest?.version === item.revision) && <div className="scenario-card-goal">
          <small><ScanLine aria-hidden="true" />{serverDraft ? t('服务端方案草稿', 'Server scenario draft') + ' · r' + item.revision
            : t('适用目标', 'Scope and goal')}</small>
          <p>{item.goal}</p>
        </div>}
        {latest && <div className="scenario-card-basis">
          <FileText aria-hidden="true" />
          <div><strong>{t('发布快照', 'Published snapshot')} · v{latest.version}</strong>
            <small>{latest.version === item.revision && <>{item.suite_id} / {item.suite_version_id} · </>}
              <time dateTime={latest.published_at}>{formatPublication(latest.published_at, lang)}</time></small></div>
        </div>}
        {!latest && <div className="scenario-card-basis"><FileText aria-hidden="true" />
          <div><strong>{t('草稿绑定的评测集', 'Draft test set')}</strong>
            <small>{item.suite_id} / {item.suite_version_id}</small></div>
        </div>}
      </>}
    <footer className="scenario-card-actions">
      {publication && publicationHref && <>
        <Link className="scenario-text-action" to={publicationHref + '#scenario-examples'} {...track(item.id + '/sample')}>
          {t('查看样例', 'Examples')}<ArrowUpRight aria-hidden="true" />
        </Link>
        <Link className="scenario-text-action" to={localDraftHref(publication, lang, 'edit')} {...track(item.id + '/edit')}>
          <Pencil aria-hidden="true" />{t('基于此版编辑', 'Edit as draft')}
        </Link>
      </>}
      {publicationHref && latest
        ? <Link className="scenario-action" to={publicationHref} {...track(item.id + '/publication')}>
          {t('查看发布版', 'View publication')} v{latest.version} <ChevronRight aria-hidden="true" />
        </Link>
        : <Link className="scenario-action" to={scenarioHref(target, lang)} {...track(item.id + '/versions')}>
          {t('查看详情', 'Details')} <ChevronRight aria-hidden="true" />
        </Link>}
      {serverDraft && latest && filter !== 1 && <Link className="scenario-text-action" to={scenarioHref(target, lang)}
        {...track(item.id + '/versions')}>{t('查看草稿', 'View draft')}</Link>}
      {filter !== 1 && localVersions.map(version => <Link key={version} className="scenario-text-action"
        to={localDraftHref({ ...target, version }, lang, 'edit')} {...track(item.id + '/draft/' + version)}>
        {t('本地规则稿', 'Local rule draft')} · v{version}
      </Link>)}
    </footer>
    <details className="scenario-disambiguation">
      <summary>{t('场景标识', 'Scenario ID')}{publishedTitleUnknown && ' · ' + item.id.slice(0, 8)}</summary>
      <code>{item.id}</code>
    </details>
  </article>
}

function Directory({ route, visible, lang, t, memory, ...rest }: Pane) {
  const saved = memory.directory
  const [search, setSearch] = useState(saved.search)
  const [filter, setFilter] = useState(saved.filter)
  const [page, setPage] = useState(saved.page)
  const frame = useRef<HTMLElement>(null)
  const restored = useRef(false)
  const catalog = useScenarioDirectory(route.project, visible)
  const records = catalog.data ?? []
  const [scan, setScan] = useState({ update: 0, offset: 0 })
  const offset = scan.update === catalog.dataUpdatedAt ? scan.offset : 0
  // Only the current group observes live requests. Other groups reuse the per-scenario
  // summary cache, so switching tabs or pages never fans out to all publications.
  const summaries = useQueries({ queries: records.map((item, index) => ({
    ...versionOptions(route.project, item.id,
      visible && catalog.isSuccess && !catalog.isFetching && index >= offset && index < offset + directoryPageSize),
    refetchOnWindowFocus: false, refetchOnReconnect: false,
  })) })
  const groupSettled = summaries.slice(offset, offset + directoryPageSize)
    .every(summary => !summary.isPending && !summary.isFetching)
  useEffect(() => {
    if (visible && catalog.isSuccess && !catalog.isFetching && offset < records.length && groupSettled) {
      setScan({ update: catalog.dataUpdatedAt, offset: offset + directoryPageSize })
    }
  }, [catalog.dataUpdatedAt, catalog.isSuccess, catalog.isFetching, groupSettled, offset, records.length, visible])

  const term = search.trim().toLowerCase()
  const localOnly = [...new Map([...memory.drafts, ...memory.edits])].filter(([id, draft]) =>
    (id === 'new' || id.startsWith('local-')) && draft.name.toLowerCase().includes(term))
  const entries = records.flatMap<DirectoryEntry>((item, index) => {
    if (![item.name, item.id].some(value => value.toLowerCase().includes(term))) return []
    const summary = summaries[index]
    const versions = summary.isSuccess ? summary.data : []
    return [{
      item, latest: newestSummary(versions),
      serverDraft: summary.isSuccess && !versions.some(value => value.version === item.revision),
      localVersions: versions.filter(value => {
        const key = ruleDraftKey(item.id, value.version)
        return memory.drafts.has(key) || memory.edits.has(key)
      }).map(value => value.version),
      status: summary.isError ? 'error' : summary.isSuccess ? 'verified' : 'pending',
      retry: () => void summary.refetch(),
    }]
  })
  const publications = entries.filter(entry => entry.latest)
  const drafts = entries.filter(entry => entry.serverDraft || entry.localVersions.length)
  const unresolved = entries.filter(entry => entry.status === 'error')
  const loading = offset < records.length || entries.some(entry => entry.status === 'pending')
  const counted = !loading && !unresolved.length && !catalog.isFetching
  const rows = [
    ...(filter === 1 ? [] : localOnly.map(([id, draft]) => ({ id, draft }))),
    ...[entries, publications, drafts][filter].map(entry => ({ id: entry.item.id, entry })),
  ]
  const counts = [entries.length + localOnly.length, publications.length, drafts.length + localOnly.length]
  const start = Math.min(page, Math.max(0, Math.ceil(rows.length / directoryPageSize) - 1)) * directoryPageSize
  const pageRows = rows.slice(start, start + directoryPageSize)
  const pane = { route, visible, lang, t, memory, ...rest }
  useLayoutEffect(() => {
    if (!visible || !catalog.isSuccess || restored.current || !saved.focus) return
    const focus = [...(frame.current?.querySelectorAll<HTMLElement>('[data-directory-item]') ?? [])]
      .find(item => item.dataset.directoryItem === saved.focus)
    if (!focus && loading) return
    restored.current = true
    window.scrollTo(0, saved.top)
    ;(focus ?? frame.current)?.focus({ preventScroll: true })
  }, [visible, catalog.isSuccess, loading, saved])
  if (catalog.isError) return <ReadFailure error={catalog.error} retry={() => void catalog.refetch()} t={t} />
  if (catalog.isPending) return <p role="status" className="kei-delayed-status">{t('正在读取场景…', 'Loading scenarios…')}</p>
  function track(focus: string) {
    return { 'data-directory-item': focus, onClick: () => Object.assign(saved, { focus, top: window.scrollY, page: start / directoryPageSize }) }
  }
  function changePage(next: number) {
    saved.page = next
    setPage(next)
  }
  function changeFilter(next: number) {
    saved.filter = next
    setFilter(next)
    changePage(0)
  }
  return <section ref={frame} tabIndex={-1} aria-label={t('项目场景', 'Project scenarios')}>
    <div className="scenario-directory-tools">
      <ScenarioSwitch items={[t('全部场景', 'All'), t('已发布', 'Published'), t('草稿', 'Drafts')]
        .map((name, index) => ({ name, count: index === 0 || counted ? counts[index] : undefined, select: () => changeFilter(index) }))}
        selected={filter} label={t('场景状态', 'Scenario status')} />
      <label className="scenario-search"><Search size={15} aria-hidden="true" />
        <input type="search" placeholder={t('搜索场景名称或标识', 'Search scenario name or ID')}
          aria-label={t('搜索场景名称或标识', 'Search scenario name or ID')} value={search} onChange={event => {
            saved.search = event.currentTarget.value
            setSearch(saved.search)
            changePage(0)
          }} />
      </label>
    </div>
    <div key={filter + ':' + page} className="scenario-directory-grid kei-panel-enter">
      {pageRows.map(row => 'entry' in row
        ? <ScenarioCard key={row.id} entry={row.entry} pane={pane} filter={filter} track={track} scanning={loading} />
        : <article className="scenario-pane scenario-card" key={row.id}>
          <header className="scenario-card-head">
            <span className="scenario-stamp"><Pencil aria-hidden="true" /></span>
            <div><small>{t('未分类', 'Unclassified')}</small>
              <h2>{row.draft.name || t('未命名场景', 'Untitled scenario')}</h2></div>
            <PublicationStatus tone="draft">{t('本地规则稿', 'Local rule draft')}</PublicationStatus>
          </header>
          {row.draft.fields[0] && <p>{row.draft.fields[0]}</p>}
          <footer className="scenario-card-actions">
            <Link className="scenario-action" to={localDraftHref(route, lang, row.id)} {...track(row.id)}>
              {t('继续编辑', 'Resume draft')} <ChevronRight aria-hidden="true" />
            </Link>
          </footer>
        </article>)}
      {!rows.length && (filter === 0 || counted) && <p className="scenario-pane scenario-directory-status" role="status">
        {!catalog.data.length && !term && !localOnly.length ? t('这个项目暂无场景。', 'This project has no scenarios yet.')
          : t('暂无匹配场景。', 'No matching scenarios.')}
      </p>}
    </div>
    {filter !== 0 && loading && <p className="scenario-directory-status" role="status">{t('正在核对场景状态…', 'Checking scenario status…')}</p>}
    {filter !== 0 && unresolved.length > 0 && <section className="scenario-pane scenario-directory-status">
      <h2>{t('发布状态未核实', 'Publication status unverified')}</h2>
      <ul className="scenario-list">{unresolved.map(entry => <li key={entry.item.id} className="scenario-actions">
        <Link className="scenario-text-action" to={scenarioHref({ ...route, id: entry.item.id }, lang)}
          {...track(entry.item.id + '/unverified')}>{entry.item.name}</Link>
        <button className="scenario-action" type="button" onClick={entry.retry} disabled={loading}>
          {t('重试版本列表', 'Retry version list')}
        </button>
      </li>)}</ul>
    </section>}
    {rows.length > directoryPageSize && <div className="scenario-actions scenario-pagination">
      <button className="scenario-action" type="button" disabled={start === 0} onClick={() => changePage(start / directoryPageSize - 1)}>{t('上一页', 'Previous page')}</button>
      <span>{start + 1}–{start + pageRows.length}{(filter === 0 || counted) && ' / ' + rows.length}</span>
      <button className="scenario-action" type="button" disabled={start + pageRows.length >= rows.length}
        onClick={() => changePage(start / directoryPageSize + 1)}>{t('下一页', 'Next page')}</button>
    </div>}
  </section>
}

function versionOptions(project: string, id: string, visible: boolean) {
  return {
    queryKey: ['scenario-versions', project, id],
    queryFn: ({ signal }: { signal: AbortSignal }) => listScenarioVersions(project, id, signal),
    enabled: (query: { state: { status: string } }) => visible && query.state.status !== 'error',
    ...fetchOptions,
  }
}

function useVersions(route: ScenarioRoute, visible: boolean) {
  return useQuery(versionOptions(route.project, route.id, visible))
}

function formatPublication(value: string, lang?: string | null) {
  return new Intl.DateTimeFormat(lang === 'en' ? 'en' : 'zh-CN', { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(value))
}

function VersionBasis({ value, t, lang }: { value: ScenarioVersionSummary; t: Translate; lang?: string | null }) {
  return <dl className="scenario-basis">
    <div><dt>{t('发布时间', 'Published')}</dt><dd><time dateTime={value.published_at}>
      {formatPublication(value.published_at, lang)}
    </time></dd></div>
    <div><dt>{t('发布者', 'Published by')}</dt><dd>{value.published_by}</dd></div>
    <div><dt>{t('快照校验值', 'Snapshot digest')}</dt><dd><code>{value.snapshot_sha256}</code></dd></div>
  </dl>
}

function Versions({ route, visible, lang, t, recheckAccess, access }: Pane & { access: WorkspaceProjects }) {
  const cache = useQueryClient()
  const authorityKey = ['registered-project', route.project, 'scenario-authority', String(access.proof)]
  const detail = useQuery({
    ...projectQuery(route.project),
    queryKey: authorityKey,
    staleTime: 0, gcTime: 60_000,
    enabled: visible,
  })
  const role = visible && detail.isSuccess && !detail.isFetching && detail.data.id === route.project
    ? detail.data.member_role : undefined
  const canWrite = role === 'admin' || role === 'member'
  function canWriteNow() {
    const current = cache.getQueryState<typeof detail.data>(authorityKey)
    return canWrite && access.canReadProjectNow(route.project) && current?.fetchStatus === 'idle' &&
      current.status === 'success' && current.data?.member_role === role
  }
  const draft = useQuery({
    queryKey: ['scenario-draft', route.project, route.id],
    queryFn: async ({ signal }) => {
      const value = await readScenarioDraft(route.project, route.id, signal)
      if (value.project_id !== route.project || value.id !== route.id) throw new Error('Scenario binding mismatch')
      return value
    },
    enabled: query => visible && query.state.status !== 'error', ...fetchOptions,
  })
  const versions = useVersions(route, visible)
  if (versions.isError && unavailable(versions.error)) {
    return <ReadFailure error={versions.error} retry={() => void versions.refetch()} t={t} />
  }
  return <div className="scenario-columns">
    <section className="scenario-pane">
      <h2>{t('已发布版本', 'Published versions')}</h2>
      {versions.isPending && <p role="status" className="kei-delayed-status">{t('正在读取发布版本…', 'Loading published versions…')}</p>}
      {versions.isError && <ReadFailure error={versions.error} retry={() => void versions.refetch()} t={t} />}
      {versions.data?.length === 0 && <p role="status">{t('尚未发布，暂无可选版本。', 'Unpublished. No version can be selected.')}</p>}
      <ul className="scenario-list">
        {versions.isSuccess && versions.data.map(value => <li key={value.version}>
          <Link className="text-link" to={scenarioHref({ ...route, version: value.version }, lang)}>
            {t('选择发布版本', 'Select published version')} v{value.version}
          </Link>
          <VersionBasis value={value} t={t} lang={lang} />
        </li>)}
      </ul>
    </section>
    <section className="scenario-pane">
      <h2>{t('服务端方案草稿', 'Server scenario draft')}</h2>
      <p>{t('保存会更新项目草稿，已发布快照保持原版本。', 'Saving updates the project draft. Published snapshots keep their original versions.')}</p>
      {draft.isPending && <p role="status" className="kei-delayed-status">{t('正在读取草稿…', 'Loading draft…')}</p>}
      {draft.isError && <ReadFailure error={draft.error} retry={() => void draft.refetch()} t={t} />}
      {draft.isSuccess && <>
        <h3>{draft.data.name}</h3>
        <p>{draft.data.goal}</p>
        <p>{t('草稿修订', 'Draft revision')} {draft.data.revision} · {draft.data.suite_id} / {draft.data.suite_version_id}</p>
        {versions.isSuccess && <p>{versions.data.some(item => item.version === draft.data.revision)
          ? t('此修订已有发布快照。', 'This revision has a published snapshot.')
          : t('此草稿修订尚未发布。', 'This draft revision is unpublished.')}</p>}
      </>}
      {role === 'readonly' && <p>{t('当前项目为只读。', 'Your project access is read-only.')}</p>}
      {visible && !detail.isFetching && !role && <p className="scenario-actions">
        {t('编辑权限未核实', 'Edit access unverified')}
        <button type="button" className="btn small" onClick={() => void detail.refetch()}>{t('重试核权', 'Recheck access')}</button>
      </p>}
      {role !== 'readonly' && draft.data && (!draft.isError || !unavailable(draft.error)) &&
        <ScenarioDraftEditor key={route.id} current={draft.data}
          visible={visible} readable={canWrite && draft.isSuccess} canWriteNow={canWriteNow}
          checking={draft.isFetching || detail.isFetching} reload={() => draft.refetch()}
          recheckAccess={recheckAccess} t={t} />}
    </section>
  </div>
}

type Snapshot = ScenarioVersion['snapshot']
type SwitchItem = { name: string; count?: number } & ({ to: string } | { select: () => void })

function ScenarioSwitch({ items, selected, label }: {
  items: SwitchItem[]; selected: number; label: string
}) {
  const signature = items.map(item => item.name + ':' + (item.count ?? '')).join('|')
  const switchRef = useLiquidSwitch<HTMLElement>(selected, signature)
  const content = items.map((item, index) => 'to' in item
    ? <Link key={index} to={item.to} aria-current={index === selected ? 'page' : undefined}>{item.name}</Link>
    : <button key={index} type="button" aria-pressed={index === selected} onClick={item.select}>
      {item.name}{item.count !== undefined && <span>{item.count}</span>}
    </button>)
  if ('to' in items[0]) {
    return <nav ref={switchRef as RefObject<HTMLElement | null>} className="scenario-switch"
      aria-label={label} data-options={items.length}>{content}</nav>
  }
  return <div ref={switchRef as RefObject<HTMLDivElement | null>} className="scenario-switch" role="group"
    aria-label={label} data-options={items.length}>{content}</div>
}

function RuleList({ snapshot, t }: { snapshot: Snapshot; t: Translate }) {
  const checks = snapshot.cases.flatMap(item => item.result_checks ?? [])
  const methods = {
    amount: t('数值核验', 'Amount check'), citation_page: t('引用核验', 'Citation check'),
    refusal: t('缺证应答', 'Response with missing evidence'),
  }
  return <section className="scenario-pane scenario-rule-list">
    <div className="scenario-section-head"><span className="scenario-stamp"><BookOpenCheck aria-hidden="true" /></span>
      <h2>{t('判定标准', 'Decision rules')}</h2>
    </div>
    <ul className="scenario-list">
      <li><div className="scenario-rule-label"><ScanLine aria-hidden="true" /><strong>{t('适用范围', 'Scope')}</strong></div>
        <p>{snapshot.goal}</p>
      </li>
      {snapshot.rule.criteria.map(rule => {
        const applicable = checks.filter(check => check.criterion_id === rule.id)
        const legacy = snapshot.cases.some(item => !item.result_checks?.length && item.criterion_id === rule.id)
        const required = applicable.some(check => check.required)
        return <li key={rule.id}>
          <div className="scenario-rule-label"><FileText aria-hidden="true" />
            <strong>{rule.method ? methods[rule.method] : rule.id}</strong>
            {applicable.length > 0 && <span className={required ? 'scenario-required' : 'scenario-diagnostic'}>
              {required ? t('含必过项', 'Includes required checks') : t('仅诊断', 'Diagnostic')}
            </span>}
            {legacy && <span>{t('含必过性未知的旧式判据', 'Includes legacy checks of unknown requirement')}</span>}
            {!applicable.length && !legacy && <span>{t('未绑定题目', 'No bound cases')}</span>}
          </div>
          <p>{rule.condition}</p>
          {rule.method && <small>{t('判据标识', 'Check ID')} · <code>{rule.id}</code></small>}
        </li>
      })}
    </ul>
    <p className="scenario-caption"><code>{snapshot.rule.id} / {snapshot.rule.version_id}</code></p>
  </section>
}

function LinkedCase({ snapshot, t, caseId }: { snapshot: Snapshot; t: Translate; caseId: string | null }) {
  const item = caseId ? snapshot.cases.find(item => item.id === caseId) : snapshot.cases[0]
  if (!item) return null
  const location = item.source ?? item.result_checks?.find(check => check.source)?.source
  const excerpt = findSource(snapshot.sources, location)
  return <section className="scenario-linked-case">
    <h3>{item.input_text}</h3>
    <small className="scenario-caption">{t('关联题目', 'Linked case')} · <code>{item.id}</code></small>
    {excerpt ? <blockquote className="scenario-excerpt">
      <strong><FileText aria-hidden="true" />{t('原文', 'Source excerpt')} · {t('第 ' + excerpt.page + ' 页', 'Page ' + excerpt.page)}</strong>{excerpt.text}
    </blockquote> : <p>{t('本题未附对应原文摘录。', 'No matching source excerpt is attached.')}</p>}
    <p className="scenario-answer"><strong>{t('参考答案', 'Reference answer')}</strong>{item.expected}</p>
  </section>
}

function Examples({ t, snapshot, caseId }: { t: Translate; snapshot: Snapshot; caseId: string | null }) {
  const [selected, select] = useState(0)
  const names = [t('正例', 'Positive'), t('反例', 'Negative'), t('缺证', 'Missing evidence'), t('范围外', 'Out of scope')]
  return <section className="scenario-examples" aria-label={t('关联样例', 'Linked examples')}>
    <h2 id="scenario-examples" tabIndex={-1}>{t('关联样例', 'Linked examples')}</h2>
    <ScenarioSwitch items={names.map((name, index) => ({ name, select: () => select(index) }))}
      selected={selected} label={t('样例类别', 'Example category')} />
    <div key={selected} className="kei-panel-enter">
      <LinkedCase snapshot={snapshot} t={t} caseId={caseId} />
      <p className="scenario-no-example" role="status">{t('暂无关联样例', 'No linked examples')}</p>
    </div>
  </section>
}

function EditorDirectory({ route, visible, lang, t, memory, record }: Pane & { record?: ScenarioVersion }) {
  const catalog = useScenarioDirectory(route.project, visible)
  const neighbors = (catalog.data ?? []).filter(item => item.id !== record?.snapshot.id).slice(0, 5)
  const summaries = useQueries({ queries: neighbors.map(item => versionOptions(route.project, item.id, visible)) })
  return <nav className="scenario-pane scenario-editor-directory" aria-label={t('场景目录', 'Scenario directory')}>
    <h2>{t('场景目录', 'Scenario directory')}</h2>
    <div className="scenario-editor-entry" aria-current="page">
      <span className="scenario-stamp"><BookOpenCheck aria-hidden="true" /></span>
      <div><strong>{record?.snapshot.name ?? t('本地规则草稿', 'Local rule draft')}</strong>
        {record && <small>{t('基于场景版本', 'Based on publication')} v{record.version}</small>}</div>
    </div>
    {neighbors.map((item, index) => {
      const summary = summaries[index]
      const latest = summary.isSuccess ? newestSummary(summary.data) : undefined
      const target = { ...route, id: item.id, cases: false, caseId: null, version: latest?.version }
      const currentTitle = latest && latest.version !== item.revision
        ? t('已发布场景', 'Published scenario') + ' · ' + item.id.slice(0, 8) : item.name
      const draft = latest && ruleDraftKey(item.id, latest.version)
      return <Link key={item.id} className="scenario-editor-entry" to={latest ? localDraftHref(target, lang, 'edit') : scenarioHref(target, lang)}>
        <span className="scenario-stamp"><BookOpenCheck aria-hidden="true" /></span>
        <span><strong>{currentTitle}</strong><small>{draft && (memory.drafts.has(draft) || memory.edits.has(draft))
          ? t('本地规则稿', 'Local rule draft') + ' · v' + latest.version
          : latest ? 'v' + latest.version : t('查看版本', 'View versions')}</small></span>
        <ChevronRight aria-hidden="true" />
      </Link>
    })}
    <div className="scenario-editor-basis">
      <p><FileText aria-hidden="true" />{t('关联评测集', 'Linked test set')}</p>
      {record ? <strong>{record.snapshot.suite_title} · {record.snapshot.suite_version_id}</strong>
        : <span>{t('尚未关联', 'No linked test set')}</span>}
    </div>
    <Link className="scenario-text-action" to={scenarioHref({ project: route.project, id: '' }, lang)}>
      {t('查看全部场景', 'All scenarios')}<ChevronRight aria-hidden="true" />
    </Link>
  </nav>
}

function CaseEvidence({ snapshot, t, hidden, target, pane, version }: {
  snapshot: Snapshot; t: Translate; hidden: boolean; target: string | null; pane: Pane; version: number
}) {
  const { route, lang, memory, rememberEvaluation } = pane
  const [params, setParams] = useSearchParams()
  const { key, state } = useLocation()
  const basis = ruleDraftKey(route.id, version)
  const saved = memory.cases.get(basis) ?? { search: '', table: false }
  const [search, setSearch] = useState(saved.search)
  const [table, setTable] = useState(saved.table)
  const caseTitle = useRef<HTMLHeadingElement>(null)
  const focusCase = useRef(Boolean(target))
  const term = search.trim().toLocaleLowerCase()
  const cases = snapshot.cases.filter(item =>
    [item.id, item.input_text, item.expected].some(text => text.toLocaleLowerCase().includes(term)))
  const missingTarget = Boolean(target && !snapshot.cases.some(item => item.id === target))
  const active = target ? cases.find(item => item.id === target) : cases[0]
  const locations = active ? [active.source, ...(active.result_checks ?? []).map(check => check.source)] : []
  const excerpts = new Set(locations.map(location => findSource(snapshot.sources, location)).filter(value => value !== undefined))
  useLayoutEffect(() => {
    if (!table && !hidden && focusCase.current) {
      focusCase.current = false
      caseTitle.current?.focus()
    }
  }, [active?.id, table, hidden])
  function select(id: string, focus = false) {
    focusCase.current = focus
    const next = new URLSearchParams(params)
    next.set('case', id)
    setParams(next, { replace: true, state })
    showTable(false)
  }
  function showTable(next: boolean) {
    memory.cases.set(basis, { search, table: next })
    setTable(next)
  }
  return <section className="scenario-pane" hidden={hidden}>
    <h3>{t('评测集详情', 'Test set details')}</h3>
    <div className="scenario-actions">
      <ScenarioSwitch selected={table ? 1 : 0} label={t('题目视图', 'Case view')} items={[
        { name: t('逐题核对', 'Inspect cases'), select: () => showTable(false) },
        { name: t('表格查看', 'Table view'), select: () => showTable(true) },
      ]} />
      <label>{t('搜索题目', 'Search cases')} <input type="search" value={search} onChange={event => {
        memory.cases.set(basis, { table, search: event.currentTarget.value })
        setSearch(event.currentTarget.value)
      }} /></label>
    </div>
    {missingTarget && <p role="status">{t('此发布版本没有链接所指的题目。', 'The linked case is missing from this publication.')}</p>}
    {!active && !missingTarget && <p role="status">{t('没有匹配的题目。', 'No matching cases.')}</p>}
    {table && cases.length > 0 && <div className="scenario-table" tabIndex={0}>
      <table><thead><tr><th scope="col">{t('题目', 'Case')}</th><th scope="col">{t('参考答案', 'Reference answer')}</th></tr></thead>
        <tbody>{cases.map(item => <tr key={item.id}><th scope="row">
          <button type="button" className="text-link" onClick={() => select(item.id, true)}>{item.id} · {item.input_text}</button>
        </th><td>{item.expected}</td></tr>)}</tbody>
      </table>
    </div>}
    {!table && cases.length > 0 && <label>{t('题目', 'Case')} <select value={active?.id ?? ''} onChange={event => select(event.currentTarget.value)}>
        {!active && <option value="" disabled>{t('选择题目', 'Select a case')}</option>}
        {cases.map(item => <option key={item.id} value={item.id}>{item.id}</option>)}
      </select></label>}
    {!table && active && <>
      <h4 className="scenario-case-title" ref={caseTitle} tabIndex={-1}>{active.input_text}</h4>
      <p className="scenario-answer"><strong>{t('参考答案', 'Reference answer')}</strong>{active.expected}</p>
      {active.critical && <p>{t('关键题', 'Critical case')}</p>}
      <ul className="scenario-list">
        {(active.result_checks?.length ? active.result_checks : [
          { criterion_id: active.criterion_id, required: undefined, expected: undefined, source: active.source },
        ]).map(check => <li key={check.criterion_id}>
          <code>{check.criterion_id}</code> · {check.required === undefined ? t('必过性未知（旧式单判据）', 'Unknown requirement (legacy check)')
            : check.required ? t('必过', 'Required') : t('仅诊断', 'Diagnostic')}
          {snapshot.rule.criteria.find(rule => rule.id === check.criterion_id)?.method &&
            <p>{t('判定方法', 'Method')} · <code>{snapshot.rule.criteria.find(rule => rule.id === check.criterion_id)?.method}</code></p>}
          {check.expected && <p>{check.expected}</p>}
          {check.source && <p><code>{check.source.source_id} / {check.source.version_id}</code> · {t('第 ' + check.source.page + ' 页', 'Page ' + check.source.page)}
            {!findSource(snapshot.sources, check.source) && <> · {t('对应摘录缺失', 'Matching excerpt missing')}</>}
          </p>}
        </li>)}
      </ul>
      <h4>{t('来源与原文', 'Sources and excerpts')}</h4>
      {!excerpts.size && <p>{t('本题未附原文摘录。', 'No excerpt is attached to this case.')}</p>}
      {[...excerpts].map(source => <article key={source.source_id + '/' + source.version_id + '/' + source.page}>
        <h5>{source.title} · {t('第 ' + source.page + ' 页', 'Page ' + source.page)}</h5>
        <blockquote>{source.text}</blockquote>
        <p><code>{source.source_id} / {source.version_id}</code></p>
        <details><summary>{t('摘录摘要', 'Excerpt digest')}</summary><code>{source.sha256}</code></details>
      </article>)}
      <Link className="btn" data-resource-focus="scenario-case" state={{ resourceOrigin: key }}
        to={newEvaluationHref({ project: route.project, mode: 'trial', scenario: route.id, version, caseId: active.id }, lang)}
        onClick={() => rememberEvaluation('scenario-case', scenarioHref({ ...route, caseId: active.id }, lang))}>
        {t('用此题新建评测', 'New evaluation with this case')}
      </Link>
    </>}
  </section>
}

function Published(pane: Pane & { route: ScenarioRoute & { version: number } }) {
  const { route, visible, lang, t, memory, rememberEvaluation, returnReading } = pane
  const { project, id, version } = route
  const [params] = useSearchParams()
  const { key, hash } = useLocation()
  const caseId = params.get('case')
  const editing = params.get('ruleDraft') === 'edit'
  const [historyOpen, setHistoryOpen] = useState(false)
  const heading = useRef<HTMLHeadingElement>(null)
  const body = useRef<HTMLDivElement>(null)
  const hasFocused = useRef(false)
  const versions = useVersions(route, visible)
  const record = useQuery({
    queryKey: ['scenario-version', project, id, version],
    queryFn: ({ signal }) => readPublishedScenario(project, id, version, signal),
    enabled: query => visible && query.state.status !== 'error', ...fetchOptions,
  })
  useLayoutEffect(() => {
    if (visible && record.isSuccess && !hasFocused.current && heading.current) {
      hasFocused.current = true
      const trigger = returnReading && [...(body.current?.querySelectorAll<HTMLElement>('[data-resource-focus]') ?? [])]
        .find(item => item.dataset.resourceFocus === returnReading.focus && !item.closest('[hidden]'))
      if (trigger && returnReading) {
        window.scrollTo(0, returnReading.top)
        trigger.focus({ preventScroll: true })
      } else if (!caseId || !route.cases || !record.data.snapshot.case_ids.includes(caseId)) {
        heading.current.focus({ preventScroll: true })
      }
    }
  }, [caseId, record.data, record.isSuccess, returnReading, route.cases, visible])
  useLayoutEffect(() => {
    if (!visible || !record.isSuccess || hash !== '#scenario-examples') return
    const samples = body.current?.querySelector<HTMLElement>('#scenario-examples')
    samples?.focus({ preventScroll: true })
    samples?.scrollIntoView({ block: 'start' })
  }, [hash, record.isSuccess, visible])
  if (record.isError) return <ReadFailure error={record.error} retry={() => void record.refetch()} t={t} />
  if (record.isPending) return <p role="status" className="kei-delayed-status">{t('正在读取已发布方案…', 'Loading the published plan…')}</p>
  const { snapshot } = record.data
  const historical = versions.data?.some(item => item.version > version)
  const base = { ...route, caseId }
  const draftKey = ruleDraftKey(id, version)
  return <div ref={body}>
    <header className="scenario-selection">
      <div className="scenario-actions">
        {editing && <Link className="scenario-text-action" to={scenarioHref(base, lang)}><ArrowLeft aria-hidden="true" />{t('返回场景详情', 'Back to details')}</Link>}
      </div>
      <div className="scenario-selection-main">
        <div>
          <div className="scenario-section-head">
            <h1 ref={heading} tabIndex={-1}>{snapshot.name}</h1>
            <PublicationStatus tone={editing ? 'draft' : 'published'}>{editing ? t('本地规则稿', 'Local rule draft')
              : historical ? t('旧发布版本', 'Earlier publication') : t('已发布', 'Published')}</PublicationStatus>
          </div>
          <p className="scenario-caption">{editing ? t('基于场景版本', 'Based on publication') : t('当前选择', 'Selected version')} v{version}
            {' · '}<strong>{snapshot.suite_title}</strong> · <code>{snapshot.suite_id} / {snapshot.suite_version_id}</code>
            {' · '}{t(snapshot.cases.length + ' 道题', snapshot.cases.length + ' cases')}</p>
        </div>
        <div className="scenario-actions">
          <button className="scenario-action" type="button" onClick={() => setHistoryOpen(true)}><History aria-hidden="true" />
            {t('版本记录', 'Version history')}</button>
          {!editing && <Link className="scenario-action scenario-primary" to={localDraftHref(base, lang, 'edit')}>
            <Pencil aria-hidden="true" />{memory.drafts.has(draftKey) || memory.edits.has(draftKey)
              ? t('继续编辑草稿', 'Resume draft') : t('基于此版编辑', 'Edit as draft')}
          </Link>}
        </div>
      </div>
      {!editing && <div className="scenario-actions scenario-publication-entry">
        <Link className="scenario-text-action" data-resource-focus="scenario-version" state={{ resourceOrigin: key }}
          onClick={() => rememberEvaluation('scenario-version', scenarioHref(base, lang) + hash)}
          to={newEvaluationHref({ project, mode: 'trial', scenario: id, version }, lang)}>
          {t('用此发布版本新建评测', 'New evaluation with this version')} <ArrowUpRight aria-hidden="true" />
        </Link>
      </div>}
      {versions.isError && <div className="scenario-actions">
        <p role="alert">{t('暂时无法核对版本列表，当前快照仍可查看。', 'Unable to check the version list. The selected snapshot remains available.')}</p>
        <button className="btn" type="button" onClick={() => void versions.refetch()}>{t('重试版本列表', 'Retry version list')}</button>
      </div>}
    </header>
    {historyOpen && <Modal title={t('版本记录', 'Version history')} close={() => setHistoryOpen(false)}>
      <div className="p05-dialog-body" tabIndex={0}>
        {versions.isPending && <p role="status" className="kei-delayed-status">{t('正在读取发布版本…', 'Loading published versions…')}</p>}
        {versions.isError && <ReadFailure error={versions.error} t={t} retry={() => void versions.refetch()} />}
        <ul className="scenario-list">
          {versions.isSuccess && versions.data.map(value => <li key={value.version}>
            <Link className="scenario-text-action" to={scenarioHref({ project, id, version: value.version }, lang)}
              aria-current={value.version === version ? 'page' : undefined} onClick={() => setHistoryOpen(false)}>
              {t('查看发布版', 'View publication')} v{value.version}
            </Link>
            <VersionBasis value={value} t={t} lang={lang} />
          </li>)}
        </ul>
      </div>
    </Modal>}
    {editing ? <div className="scenario-editor-grid">
      <EditorDirectory {...pane} record={record.data} />
      <ScenarioRuleDraft draftKey={draftKey} record={record.data} memory={memory} t={t}
        example={scenarioHref({ ...base, cases: false }, lang) + '#scenario-examples'} />
    </div> : <>
    <ScenarioSwitch selected={route.cases ? 1 : 0} label={t('已发布方案视图', 'Published plan views')} items={[
      { name: t('判定标准', 'Decision rules'), to: scenarioHref({ ...base, cases: false }, lang) },
      { name: t('查看题本与原文', 'Inspect cases and excerpts'), to: scenarioHref({ ...base, cases: true }, lang) },
    ]} />
    <div key={String(Boolean(route.cases))} className="scenario-columns kei-panel-enter">
      <CaseEvidence key={record.data.snapshot_sha256} snapshot={snapshot} t={t} hidden={!route.cases}
        target={caseId} pane={pane} version={version} />
      {!route.cases && <RuleList snapshot={snapshot} t={t} />}
      <section className="scenario-pane">
        {!route.cases && <Examples snapshot={snapshot} caseId={caseId} t={t} />}
        <details className="record-details">
          <summary>{t('版本依据', 'Version basis')}</summary>
          <VersionBasis value={record.data} lang={lang} t={t} />
          <dl className="scenario-basis">
            <div><dt>{t('项目', 'Project')}</dt><dd><code>{project}</code></dd></div>
            <div><dt>{t('场景', 'Scenario')}</dt><dd><code>{id}</code></dd></div>
          </dl>
        </details>
      </section>
    </div></>}
  </div>
}

export function ScenarioLibraryView({ route, visible, english, langParam, recheckAccess, access, memory, rememberEvaluation, returnReading }: {
  route: ScenarioRoute; visible: boolean; english: boolean; langParam?: string | null; recheckAccess: () => void
  access: WorkspaceProjects; memory: ScenarioReading; rememberEvaluation: RememberEvaluation; returnReading?: Pane['returnReading']
}) {
  const [params] = useSearchParams()
  const { state } = useLocation()
  const navigate = useNavigate()
  const localDraft = !route.id ? params.get('ruleDraft') : null
  const editingPublished = route.version !== undefined && params.get('ruleDraft') === 'edit'
  const heading = useRef<HTMLHeadingElement>(null)
  const lastFocused = useRef('')
  const destination = scenarioHref(route)
  useLayoutEffect(() => {
    if (visible && lastFocused.current !== destination) {
      lastFocused.current = destination
      // The directory restores its own trigger once the relevant page is known.
      if (route.id || localDraft || !memory.directory.focus) heading.current?.focus({ preventScroll: true })
    }
  }, [destination, localDraft, memory, route.id, visible])
  const t: Translate = (zh, en) => english ? en : zh
  const back = localDraft ? scenarioHref(route, langParam) : !route.id ? catalogLink(route.project) + (english ? '&lang=en' : '')
    : scenarioHref({ project: route.project, id: route.version === undefined ? '' : route.id }, langParam)
  const pane = { route, visible, lang: langParam, t, recheckAccess, memory, rememberEvaluation, returnReading }
  return <section className="scenario-workspace" lang={english ? 'en' : 'zh-CN'}>
    <header className="scenario-header">
      {!editingPublished && <Link className="scenario-text-action" to={back}><ArrowLeft aria-hidden="true" />
        {route.version !== undefined ? t('返回版本列表', 'Back to versions')
          : route.id || localDraft ? t('返回场景目录', 'Back to scenarios') : t('返回项目目录', 'Back to project')}
      </Link>}
      {route.version === undefined && <div className="scenario-directory-head">
        <div><h1 ref={heading} tabIndex={-1}>{t('场景与标准', 'Scenarios and standards')}</h1>
          {!route.id && !localDraft && <p className="scenario-caption">{t('按业务场景核对判定条件与所需证据。',
            'Review decision rules and required evidence for each scenario.')}</p>}
        </div>
        {!route.id && !localDraft && <Link className="scenario-action scenario-primary" to={localDraftHref(route, langParam, 'new')}>
          <Plus size={16} aria-hidden="true" />{t('新增场景', 'New scenario')}
        </Link>}
      </div>}
    </header>
    {localDraft ? localDraft === 'new' || memory.drafts.has(localDraft) || memory.edits.has(localDraft)
      ? <div className="scenario-editor-grid"><EditorDirectory {...pane} />
        <ScenarioRuleDraft key={localDraft} draftKey={localDraft} memory={memory} t={t}
        initiallySaved={state?.localRuleDraft === localDraft} onSave={id => {
          if (id !== localDraft) void navigate(localDraftHref(route, langParam, id), { replace: true, state: { localRuleDraft: id } })
      }} /></div>
      : <p role="status">{t('此草稿已不可用。刷新后本地草稿会清空。', 'This draft is unavailable. Local drafts clear on reload.')}</p>
      : !route.id ? <Directory {...pane} />
        : route.version === undefined ? <Versions key={route.id} {...pane} access={access} />
        : <Published key={route.id + '/' + route.version} {...pane} route={{ ...route, version: route.version }} />}
  </section>
}
