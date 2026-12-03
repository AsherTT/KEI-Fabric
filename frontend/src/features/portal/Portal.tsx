import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { Link, useLocation, useNavigate } from 'react-router'
import { QueryClient, QueryClientProvider, useMutation, useQuery, useQueryClient, type UseQueryResult } from '@tanstack/react-query'
import {
  Activity,
  ArrowUpRight,
  Boxes,
  ChevronRight,
  CircleDot,
  Clock3,
  FilePenLine,
  FileText,
  FolderOpen,
  Home,
  Layers3,
  Network,
  Plus,
  Search,
  Sheet,
  SquareCheck,
} from 'lucide-react'
import { getHealth, logoutUser, type CurrentUser } from '@/api/client'
import { LoginLink, recheckBrowserSession, SessionAccess, useBrowserSession } from '../auth/SessionAccess'
import { Catalog, Drafts, Lineage, Runs, Schema, TaskForm } from './AssetViews'
import { CoverDeck } from './CoverDeck'
import { MovingMark, assetViews } from './Motion'
import { PaperTurn } from './PaperTurn'
import { ProjectRegistry, ProjectSwitcher } from './ProjectRegistry'
import { comparisonPageTitle, ProjectExperiments } from './ProjectExperiments'
import { Quality, Source } from './Quality'
import { ProjectRunHistory } from './RunHistory'
import {
  catalogLink, codes, Empty, href, Mark, Modal, projectTitles, titles, usePortalRoute, views,
  type Draft, type LocalDraftTarget, type PortalRoute, type Row, type Run, type View,
} from './shared'
import './portal.css'

const tabs = [
  ['quality', SquareCheck],
  ['schema', Sheet],
  ['lineage', Network],
  ['runs', Clock3],
] as const

const navigation = [
  ['catalog', '目录', FolderOpen],
  ['quality', '评测集', Layers3],
  ['drafts', '草稿', FilePenLine],
] as const

type Overlay =
  | { kind: 'search' }
  | { kind: 'source'; row: Row }
  | { kind: 'task'; retest: boolean; run?: Run; target?: LocalDraftTarget }

function ApiConnection() {
  const health = useQuery({
    queryKey: ['api-health'],
    queryFn: ({ signal }) => getHealth(signal),
    staleTime: 30_000,
  })
  const status = health.isFetching ? '正在检查…'
    : health.isError ? '连接失败，请检查服务是否已启动。'
      : health.data ? '已连接 · kei-fabric' : '等待检查'
  return (
    <section className="api-connection" aria-label="API 连接状态">
      <Activity size={15} aria-hidden="true" />
      <span aria-live="polite">API 连接 <strong>{status}</strong></span>
      <button className="btn small" type="button" disabled={health.isFetching}
        onClick={() => void health.refetch()}>
        {health.isError ? '重试连接' : '重新检查'}
      </button>
    </section>
  )
}

type SessionProps = { session: UseQueryResult<CurrentUser>; logout: () => void; logoutFailed: boolean }

function PortalWorkspace({ asset, view, detail, experiment, session, logout, logoutFailed }: PortalRoute & SessionProps) {
  // Every principal owns its query cache, including requests still settling during a switch.
  const [workspaceCache] = useState(() => new QueryClient({ defaultOptions: { queries: { retry: false } } }))
  useLayoutEffect(() => () => workspaceCache.clear(), [workspaceCache])
  const { key, search } = useLocation()
  const navigate = useNavigate()
  const tabNav = useRef<HTMLElement>(null)
  const content = useRef<HTMLElement>(null)
  const [drafts, setDrafts] = useState<Draft[]>([])
  const [notice, setNotice] = useState('')
  const [dialog, setDialog] = useState<{ key: string; overlay: Overlay } | null>(null)
  const overlay = dialog?.key === key ? dialog.overlay : null
  const params = new URLSearchParams(search)
  const runProject = view === 'runs' ? params.get('runProject') : null
  const currentProject = experiment?.project ?? (view === 'catalog' ? params.get('project')
    : view === 'drafts' || view === 'runs' ? params.get('runProject') : null)
  const assetView = view !== 'catalog' && view !== 'drafts' && !runProject
  const finance = asset === 'finance'

  useEffect(() => {
    if (experiment) return
    const subject = runProject || (assetView ? titles[asset] : '')
    document.title = (subject ? subject + ' · ' : '') + views[view] + ' | KEI Fabric'
  }, [asset, view, assetView, runProject, experiment])

  useEffect(() => {
    setDialog((previous) => previous?.key === key ? previous : null)
    function search(event: KeyboardEvent) {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k' &&
        !document.querySelector('dialog[open]')) {
        event.preventDefault()
        setDialog({ key, overlay: { kind: 'search' } })
      }
    }
    window.addEventListener('keydown', search)
    return () => window.removeEventListener('keydown', search)
  }, [key])

  useEffect(() => {
    if (!notice) return
    const timeout = window.setTimeout(() => setNotice(''), 3200)
    return () => window.clearTimeout(timeout)
  }, [notice])

  const open = (value: Overlay) => setDialog({ key, overlay: value })
  const close = () => setDialog(null)
  const startDraft = () => open({ kind: 'task', retest: false })
  const openSource = (row: Row) => open({ kind: 'source', row })
  const link = (next: View) => href(asset, next)

  function save(draft: Draft) {
    setDrafts((previous) => [draft, ...previous])
    close()
    setNotice('已保存任务草稿')
    void navigate(link('drafts'))
  }

  let data
  if (!finance) {
    data = (
      <Empty title="这个评测集暂无数据" text="这个示例还没有题目、资料或运行记录。"
        action="查看财报问答评测集" onAction={() => void navigate(href('finance', 'quality'))} />
    )
  } else if (view === 'quality') {
    data = <Quality detail={detail} openSource={openSource} retest={() => open({ kind: 'task', retest: true })} />
  } else if (view === 'schema') {
    data = <Schema openSource={openSource} />
  } else if (view === 'lineage') {
    data = <Lineage detail={detail} openSource={openSource} />
  } else if (view === 'runs') {
    data = <Runs detail={detail} create={(run) => open({ kind: 'task', retest: false, run })} />
  }

  return (
    <QueryClientProvider client={workspaceCache}>
    <div className="portal-page">
      <a href="#content" className="skip" onClick={(event) => {
        event.preventDefault()
        content.current?.focus()
      }}>跳到工作区</a>
      <header className="topbar">
        <div className="top-identity">
          <Link className="wordmark" to="/" aria-label="KEI Fabric 首页">KEI<Mark /></Link>
          <i /><span>Fabric</span>
        </div>
        <span className="workspace-label">评测工作区</span>
        <div className="top-end">
          <button className="global-search" type="button" aria-label="查找评测集"
            title="查找评测集（Ctrl K）" onClick={() => open({ kind: 'search' })}>
            <Search size={15} /><span>查找评测集</span><kbd>Ctrl K</kbd>
          </button>
          <Link className="mobile-drafts" aria-label="查看任务草稿" to={link('drafts')}>
            <FilePenLine size={16} />
          </Link>
          <Link className="return-home" to="/" aria-label="返回首页">首页<ArrowUpRight size={15} /></Link>
          {session.isSuccess && session.data.user ? <div className="account-menu">
            <span title={session.data.user.display_name}>{session.data.user.display_name}</span>
            <button type="button" onClick={logout}>退出登录</button>
          </div> : <LoginLink className="account-login">登录 / 注册</LoginLink>}
        </div>
      </header>
      <div className="shell">
        <nav className="rail" aria-label="工作区导航">
          <div>{navigation.map(([id, label, Icon]) => (
            <Link key={id} to={link(id)} aria-current={(id === 'quality' ? assetView : view === id) ? 'page' : undefined}>
              <Icon size={20} /><span>{label}</span>
            </Link>
          ))}</div>
          <Link className="rail-home" to="/" aria-label="返回 KEI Fabric 首页">
            <Home size={18} /><span>首页</span>
          </Link>
        </nav>
        <main id="content" ref={content} tabIndex={-1}>
          <PaperTurn page={assetView ? asset : view} order={assetView ? 1 : view === 'catalog' ? 0 : 2}>
            <div className="bread">
              <Link to={link('catalog')}><Boxes size={14} />资产目录</Link>
              {session.isSuccess && session.data.authenticated && <ProjectSwitcher project={currentProject} />}
              <ChevronRight size={13} /><span>{experiment ? '改动对比' : assetView ? '评测集' : views[view]}</span>
              {assetView && <><ChevronRight size={13} /><code>{codes[asset]}</code></>}
            </div>
            {experiment ? <SessionAccess session={session}><ProjectExperiments key={experiment.project + '/' + experiment.id} route={experiment} /></SessionAccess> : assetView ? (
              <>
                <header className="asset-head">
                  <div className="identity">
                    <h1>{titles[asset]}</h1>
                    <p>{finance ? '用同一份财务摘要，逐题核对 Agent 改动前后的回答。' : '核对客服答复与质检规则。'}</p>
                    <div className="asset-type">
                      <Layers3 size={14} /><span>评测集</span><i />
                      <span>本地示例</span>
                    </div>
                  </div>
                  <CoverDeck asset={asset} view={view} />
                </header>
                <dl className="metadata">
                  <div><dt>所属项目</dt><dd>
                    <button type="button" onClick={() => open({ kind: 'search' })}>
                      <FolderOpen size={15} />{projectTitles[asset]}<ChevronRight size={12} />
                    </button>
                  </dd></div>
                  <div><dt>评测对象</dt><dd>{finance ? '财报问答 Agent' : '客服质检 Agent'}</dd></div>
                  <div><dt>评测资料</dt><dd>{finance ? (
                    <Link to={href(asset, 'lineage', 'source')}>
                      <FileText size={14} />财务摘要<ArrowUpRight size={12} />
                    </Link>
                  ) : '暂无资料'}</dd></div>
                  <div><dt>最近运行</dt><dd>{finance ? (
                    <Link to={href(asset, 'runs', 'RUN-1048')}>
                      <CircleDot size={14} />改动后答完四道题<ArrowUpRight size={12} />
                    </Link>
                  ) : '暂无运行'}</dd></div>
                </dl>
                <div className="tabbar">
                  <nav ref={tabNav} aria-label="评测资产视图">
                    {tabs.map(([id, Icon]) => (
                      <Link key={id} to={link(id)} className={view === id ? 'current' : undefined}
                        aria-current={view === id ? 'page' : undefined}>
                        <Icon size={16} />{views[id]}
                      </Link>
                    ))}
                    <MovingMark host={tabNav} selector="a.current" version={view} />
                  </nav>
                  <button className="primary new-task" type="button" onClick={startDraft}>
                    <Plus size={15} />新建任务
                  </button>
                </div>
                <PaperTurn page={view} order={assetViews.indexOf(view)}>
                  <div className="workspace-body motion-page" data-view={view} key={asset + '/' + view}>
                    {data}
                  </div>
                </PaperTurn>
              </>
            ) : (
              <div className="standalone motion-page" key={view}>
                <header>
                  <h1>{views[view]}</h1>
                  <p>{runProject ? <Link className="text-link" to={catalogLink(runProject)}>返回项目目录</Link>
                    : view === 'catalog' ? '查看项目版本、对比与运行记录，或浏览公开评测集。'
                    : '查看当前页面的草稿与已提交的本地运行。'}</p>
                </header>
                {runProject ? <SessionAccess session={session}><ProjectRunHistory project={runProject} detail={detail} /></SessionAccess>
                  : view === 'catalog' ? <>
                    <ProjectRegistry session={session} onLocalDraft={(target) => open({ kind: 'task', retest: false, target })} />
                    <section className="public-catalog" aria-labelledby="public-catalog-title">
                      <h2 id="public-catalog-title">公开只读示例</h2><Catalog />
                    </section>
                  </> : <Drafts rows={drafts} asset={asset} newTask={startDraft} session={session} />}
              </div>
            )}
          </PaperTurn>
          <footer className="page-footer">
            <span><i />{experiment ? '项目对比记录' : runProject ? '本地运行记录' : '本地示例'}</span>
            <ApiConnection />
            <Link to="/">KEI Fabric <ArrowUpRight size={12} /></Link>
          </footer>
        </main>
      </div>
      {overlay?.kind === 'search' && <Modal title="查找评测集" close={close}><Catalog close={close} /></Modal>}
      {overlay?.kind === 'source' && <Source row={overlay.row} close={close} />}
      {overlay?.kind === 'task' && <TaskForm asset={asset} request={overlay} close={close} save={save} />}
      {notice && <div className="toast" role="status">{notice}</div>}
      {logoutFailed && <div className="toast" role="alert">退出失败，请检查连接后重试。</div>}
    </div>
    </QueryClientProvider>
  )
}

export default function Portal() {
  const route = usePortalRoute()
  const { session, notifySessionChange } = useBrowserSession()
  const cache = useQueryClient()
  const userId = session.data?.user?.id
  const { mutate, isPending, isError, context: logoutUserId, reset } = useMutation({
    mutationFn: logoutUser,
    onMutate: () => userId,
    onSettled: () => {
      notifySessionChange()
      return recheckBrowserSession(cache)
    },
  })
  const confirmedLogoutUser = session.isSuccess && !!userId && userId === logoutUserId
  useEffect(() => {
    if (isError && session.isSuccess && !confirmedLogoutUser) reset()
  }, [isError, session.isSuccess, confirmedLogoutUser, reset])

  const needsComparisonTitle = !!route?.experiment && (isPending || !session.isSuccess || !session.data.authenticated)
  useLayoutEffect(() => {
    if (needsComparisonTitle) document.title = comparisonPageTitle
  }, [needsComparisonTitle])

  if (route && isPending) {
    return <main className="loading" role="status">正在退出登录…</main>
  }
  return route ? <PortalWorkspace key={session.isSuccess ? session.data.user?.id ?? 'guest' : 'guest'}
    {...route} session={session} logout={() => mutate()} logoutFailed={isError && confirmedLogoutUser} /> : (
    <main className="loading">
      <h1>页面不存在</h1>
      <Link to="/portal">返回资产目录</Link>
    </main>
  )
}
