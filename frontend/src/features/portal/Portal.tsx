import { Component, createRef, lazy, Suspense, useEffect, useLayoutEffect, useMemo, useRef, useState, type ComponentProps, type ReactNode } from 'react'
import { Link, useLocation, useNavigate, useNavigationType } from 'react-router'
import { QueryClient, QueryClientProvider, useMutation, useQuery, useQueryClient, type UseQueryResult } from '@tanstack/react-query'
import {
  Activity,
  ArrowUpRight,
  Boxes,
  ChevronRight,
  CircleDot,
  Clock3,
  Globe2,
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
import { authQuery, browserSessionRevision, getCurrentUser, getHealth, logoutUser, ProjectRequestError, type CurrentUser } from '@/api/client'
import { defaultAuthLocale } from '@/app/authEntry'
import { LoginLink, recheckBrowserSession, SessionAccess, useBrowserSession } from '../auth/SessionAccess'
import { useSmokeTransition } from '../auth/SmokeTransition'
import {
  clearInitialProjects, getLoadedCalibrationWorkspace, getLoadedProjectSettingsWorkspace,
  loadCalibrationWorkspace, loadProjectSettingsWorkspace,
} from './workspacePrefetch'
import { Catalog, Drafts, Lineage, Runs, Schema, TaskForm } from './AssetViews'
import { AssistantManagementView } from './AssistantManagementView'
import { CoverDeck } from './CoverDeck'
import {
  LocalAnswerCheckForm,
  LocalAnswerCheckResult,
  LocalAnswerCheckUnavailable,
  LocalCheckEntrySection,
} from './LocalAnswerCheckView'
import {
  checkLocalFinancialAnswer,
  type LocalCheckDraft,
  type LocalCheckOrigin,
  type LocalCheckRecord,
} from './localAnswerCheck'
import { MovingMark, assetViews } from './Motion'
import { NewEvaluationView } from './NewEvaluationView'
import { PaperTurn } from './PaperTurn'
import { ProjectRegistry, ProjectSwitcher, RegistryFailure } from './ProjectRegistry'
import { comparisonPageTitle, ProjectExperiments } from './ProjectExperiments'
import { Quality, Source } from './Quality'
import { ProjectRunHistory } from './RunHistory'
import { ProjectRunWorkspace, type RunReading } from './ProjectRunWorkspace'
import { AnalysisWorkspace } from './AnalysisWorkspace'
import type { ReviewMemory } from './HumanReviewWorkspace'
import type { AnalysisReading } from './AnalysisUI'
import { ScenarioLibraryView } from './ScenarioLibraryView'
import { createScenarioReading } from './ScenarioRuleDraft'
import { lastProject, useWorkspaceProjects, type WorkspaceProjects } from './workspaceProjects'
import { WorkspaceEntry } from './WorkspaceEntry'
import { WorkspaceOverview, type OverviewReturn } from './WorkspaceOverview'
import { WorkspaceShell } from './WorkspaceShell'
import { TestSetWorkspace } from './TestSetWorkspace'
import { TestSetEvaluation } from './TestSetEvaluation'
import type { TestSetReturn } from './testSets'
import { workspaceHref, workspaceText, type WorkspaceLanguage } from './workspaceNavigation'
import { useDraftRuns } from './useDraftRuns'
import {
  catalogLink, codes, Empty, href, localCheckHref, Mark, Modal, newEvaluationHref, ProjectDialogAccess, projectOverviewHref, projectTitles, titles, usePortalRoute, views,
  type Draft, type LocalDraftTarget, type PortalRoute, type Row, type Run, type View,
} from './shared'
import './portal.css'
import './workspace-shell.css'

const LazyCalibrationWorkspace = lazy(async () => ({ default: (await loadCalibrationWorkspace()).CalibrationWorkspace }))
const LazyProjectSettingsWorkspace = lazy(async () => ({ default: (await loadProjectSettingsWorkspace()).ProjectSettingsWorkspace }))

function CalibrationRoute({ english, ...props }: ComponentProps<typeof LazyCalibrationWorkspace> & { english: boolean }) {
  const Loaded = getLoadedCalibrationWorkspace()
  if (Loaded) return <Loaded {...props} />
  return <Suspense fallback={<p role="status" className="kei-delayed-status">{english ? 'Loading calibration…' : '正在读取校准工作区…'}</p>}>
    <LazyCalibrationWorkspace {...props} />
  </Suspense>
}

function ProjectSettingsRoute({ english, ...props }: ComponentProps<typeof LazyProjectSettingsWorkspace> & { english: boolean }) {
  const Loaded = getLoadedProjectSettingsWorkspace()
  if (Loaded) return <Loaded {...props} />
  return <Suspense fallback={<p role="status" className="kei-delayed-status">{english ? 'Loading project settings…' : '正在读取项目设置…'}</p>}>
    <LazyProjectSettingsWorkspace {...props} />
  </Suspense>
}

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

function ApiConnection({ language = 'zh' }: { language?: WorkspaceLanguage }) {
  const health = useQuery({
    queryKey: ['api-health'],
    queryFn: ({ signal }) => getHealth(signal),
    staleTime: 30_000,
  })
  const t = (zh: string, en: string) => workspaceText(language, zh, en)
  const status = health.isFetching ? t('正在检查…', 'Checking…')
    : health.isError ? t('连接失败，请检查服务是否已启动。', 'Connection failed. Check whether the service is running.')
      : health.data ? t('已连接 · kei-fabric', 'Connected · kei-fabric') : t('等待检查', 'Waiting to check')
  return (
    <section className="api-connection" aria-label={t('API 连接状态', 'API connection status')}>
      <Activity size={15} aria-hidden="true" />
      <span aria-live="polite">{t('API 连接', 'API connection')} <strong>{status}</strong></span>
      <button className="btn small" type="button" disabled={health.isFetching}
        onClick={() => void health.refetch()}>
        {health.isError ? t('重试连接', 'Retry connection') : t('重新检查', 'Check again')}
      </button>
    </section>
  )
}

type SessionProps = {
  session: UseQueryResult<CurrentUser>; logout: () => void; logoutFailed: boolean
  overviewIdentityCheck?: { failed: boolean; retry: () => void }
  initialEntry?: boolean
  refreshLocale?: WorkspaceLanguage
  onRefreshLocale: (language: WorkspaceLanguage) => void
}
type PortalVisit = {
  key: string; project: string | null; newEvaluation: boolean; resource: boolean; initial?: boolean; refreshLocale?: WorkspaceLanguage
  runAddress?: string
  analysisAddress?: string
  check?: 'checking' | 'silent' | 'waiting-for-foreground' | 'failed' | CurrentUser
}

function routeProjectId(route: PortalRoute | null): string | null {
  if (!route) return null
  return route.workspace?.project ?? route.experiment?.project ?? route.assistant?.project ??
    route.scenario?.project ?? route.newEvaluation?.project ?? route.testSet?.project ??
    route.runWorkspace?.project ?? route.analysis?.project ?? route.calibration?.project ??
    route.settings?.project ?? null
}
type ResourcePicks = { scenario: string; version: number | null; caseId: string; agentKey: string }
type ResourceDeparture = {
  project: string; key: string; href: string; kind: 'scenario' | 'assistant'
  reading: { focus: string; top: number }; picks?: ResourcePicks
}

type ScenarioAccessProps = { ready: boolean; scope: string; children: ReactNode }
type ScenarioFocus = { target: HTMLElement; selection?: [number, number, 'forward' | 'backward' | 'none'] }

class ScenarioAccess extends Component<ScenarioAccessProps> {
  private frame = createRef<HTMLDivElement>()
  private saved: ScenarioFocus | null = null

  getSnapshotBeforeUpdate(previous: ScenarioAccessProps): ScenarioFocus | null {
    const target = document.activeElement
    if (!previous.ready || this.props.ready || previous.scope !== this.props.scope ||
      !(target instanceof HTMLElement) || !this.frame.current?.contains(target)) return null
    if ((target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement) &&
      target.selectionStart !== null && target.selectionEnd !== null) {
      return { target, selection: [target.selectionStart, target.selectionEnd, target.selectionDirection ?? 'none'] }
    }
    return { target }
  }

  private clear = () => {
    this.saved = null
    document.removeEventListener('focusin', this.onFocus, true)
    document.removeEventListener('pointerdown', this.clear, true)
    document.removeEventListener('keydown', this.onKey, true)
  }

  private onFocus = (event: FocusEvent) => {
    if (event.target !== document.body && event.target !== this.saved?.target) this.clear()
  }

  private onKey = (event: KeyboardEvent) => {
    if (event.key === 'Tab') this.clear()
  }

  componentDidUpdate(previous: ScenarioAccessProps, _state: unknown, snapshot: ScenarioFocus | null) {
    if (previous.scope !== this.props.scope) this.clear()
    if (snapshot) {
      this.saved = snapshot
      document.addEventListener('focusin', this.onFocus, true)
      document.addEventListener('pointerdown', this.clear, true)
      document.addEventListener('keydown', this.onKey, true)
    }
    if (previous.ready || !this.props.ready || !this.saved) return
    const { target, selection } = this.saved
    this.clear()
    if ((document.activeElement !== document.body && document.activeElement !== target) ||
      !this.frame.current?.contains(target) || target.closest('[hidden], [inert]') || !target.getClientRects().length) return
    target.focus({ preventScroll: true })
    if (selection && (target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement)) {
      target.setSelectionRange(...selection)
    }
  }

  componentWillUnmount() { this.clear() }

  render() {
    return <div ref={this.frame} inert={!this.props.ready}
      style={{ display: 'contents', visibility: this.props.ready ? undefined : 'hidden' }}>{this.props.children}</div>
  }
}

function ProjectContent({ session, access, project, notFound, language = 'zh', scenarioScope, recheckNotice, recheckLang, children }: {
  session: UseQueryResult<CurrentUser>; access: WorkspaceProjects; project: string; notFound?: string; language?: WorkspaceLanguage
  scenarioScope?: string; recheckNotice?: string; recheckLang?: string; children: ReactNode
}) {
  const denied = scenarioScope && access.error instanceof ProjectRequestError &&
    [401, 403, 404].includes(access.error.status)
  const allowed = !denied && access.items.some(item => item.id === project)
  const showRecheckNotice = Boolean(recheckNotice && allowed && access.checking && !access.ready && !access.error)
  const t = (zh: string, en: string) => workspaceText(language, zh, en)
  return <SessionAccess session={session} language={language}>
    {access.error && <RegistryFailure error={access.error} retry={access.retry} language={language} />}
    {access.checking && !showRecheckNotice && !access.error && (
      <p role="status" className="kei-delayed-status" lang={recheckLang}>{recheckNotice ?? t('正在核对项目访问权限…', 'Checking project access…')}</p>
    )}
    {showRecheckNotice && (
      <p
        role="status"
        className="registry-alert"
        lang={recheckLang}
        style={{ position: 'sticky', top: 76, zIndex: 2 }}
      >
        {recheckNotice}
      </p>
    )}
    {access.ready && !allowed && <div className="registry-alert">
      <p role="status">{notFound ?? t('项目不存在或无权访问。', 'Project not found or access denied.')}</p>
      <button className="btn" type="button" onClick={access.retry}>{t('重试读取', 'Retry')}</button>{' '}
      <Link className="text-link" to={workspaceHref('/portal', language)}>{t('返回工作区', 'Back to workspace')}</Link>
    </div>}
    {allowed && <ProjectDialogAccess.Provider value={access.ready}>
      {scenarioScope ? <ScenarioAccess ready={access.ready} scope={scenarioScope}>{children}</ScenarioAccess>
        : <div inert={!access.ready} style={{ display: 'contents', visibility: access.ready ? undefined : 'hidden' }}>
          {children}
        </div>}
    </ProjectDialogAccess.Provider>}
  </SessionAccess>
}

function PortalWorkspace({ asset, view, detail, workspace, experiment, assistant, scenario, newEvaluation, testSet, runWorkspace, analysis, calibration, settings,
  session, logout, logoutFailed, overviewIdentityCheck, initialEntry, refreshLocale, onRefreshLocale }: PortalRoute & SessionProps) {
  // Every principal owns its query cache, including requests still settling during a switch.
  const [workspaceCache] = useState(() => new QueryClient({ defaultOptions: { queries: { retry: false } } }))
  useLayoutEffect(() => () => workspaceCache.clear(), [workspaceCache])
  const { key, pathname, search, hash, state } = useLocation()
  const navigate = useNavigate()
  const navigationType = useNavigationType()
  const overviewDeparture = useRef<{ user: string; view: OverviewReturn; destination?: string } | undefined>(undefined)
  const setDeparture = useRef<TestSetReturn | undefined>(undefined)
  const resourceDeparture = useRef<ResourceDeparture | undefined>(undefined)
  const checkingOverviewKey = useRef<string | undefined>(undefined)
  const tabNav = useRef<HTMLElement>(null)
  const content = useRef<HTMLElement>(null)
  const [drafts, setDrafts] = useState<Draft[]>([])
  const [localChecks, setLocalChecks] = useState<LocalCheckRecord[]>([])
  const [editCheckDraft, setEditCheckDraft] = useState<LocalCheckDraft | null>(null)
  const [freshRevealCheckKey, setFreshRevealCheckKey] = useState<string | null>(null)
  const nextCheckSequence = useRef(1)
  const pendingRevealCheckKey = useRef<string | null>(null)
  const [notice, setNotice] = useState('')
  const [dialog, setDialog] = useState<{ key: string; overlay: Overlay } | null>(null)
  const overlay = dialog?.key === key ? dialog.overlay : null
  const params = new URLSearchParams(search)
  const rawLang = params.get('lang')
  const language = refreshLocale ?? (rawLang === 'en' || rawLang === 'zh' ? rawLang : defaultAuthLocale())
  const user = session.isSuccess ? session.data.user?.id : undefined
  const revision = browserSessionRevision()
  const confirmedIdentity = useRef<{ user: string; revision: string } | undefined>(undefined)
  if (session.isSuccess && !session.isFetching) {
    if (session.data.authenticated && user && typeof revision === 'string') {
      confirmedIdentity.current = { user, revision }
    } else {
      confirmedIdentity.current = undefined
    }
  } else if (session.isError || (session.isSuccess && !session.data.authenticated)) {
    confirmedIdentity.current = undefined
  }
  const sameSessionBackgroundFetch = Boolean(
    session.isSuccess &&
    session.isFetching &&
    session.data.authenticated &&
    user &&
    typeof revision === 'string' &&
    confirmedIdentity.current?.user === user &&
    confirmedIdentity.current?.revision === revision &&
    !overviewIdentityCheck,
  )
  const sessionConfirmed = session.isSuccess && (!session.isFetching || sameSessionBackgroundFetch)
  const confirmingIdentity = Boolean(user) && !sessionConfirmed
  const activeLocalCheck = view === 'check' && detail && !confirmingIdentity
    ? localChecks.find((item) => item.key === detail) : undefined
  const p02Result = Boolean(activeLocalCheck?.origin)
  const p02Draft = newEvaluation && localChecks.find(item => item.origin &&
    item.origin.project === newEvaluation.project && (state?.localCheckEdit === item.key || item.origin.entryKey === key))
  const runProject = view === 'runs' ? params.get('runProject') : null
  const currentProject = workspace?.project ?? experiment?.project ?? assistant?.project ?? scenario?.project ??
    newEvaluation?.project ?? testSet?.project ?? runWorkspace?.project ?? analysis?.project ?? calibration?.project ?? settings?.project ?? activeLocalCheck?.origin?.project ?? (workspace ? null : view === 'catalog' ? params.get('project')
      : view === 'drafts' || view === 'runs' ? params.get('runProject') : null)
  const projectRegistry = Boolean(!workspace && !experiment && !assistant && !scenario && !newEvaluation && !testSet && !runWorkspace && !analysis && !calibration && !settings &&
    view === 'catalog' && currentProject)
  const formal = Boolean(workspace || experiment || assistant || scenario || newEvaluation || p02Result || testSet || runProject || runWorkspace || analysis || calibration || settings ||
    projectRegistry || view === 'drafts' && currentProject)
  const langParam = refreshLocale ?? (rawLang === 'en' || rawLang === 'zh' ? rawLang : formal && language === 'en' ? language : null)
  const english = langParam === 'en'
  const assetView = !formal && view !== 'catalog' && view !== 'drafts' && view !== 'check'
  const revealFreshLocalCheck =
    view === 'check' && Boolean(activeLocalCheck) && freshRevealCheckKey === activeLocalCheck?.key
  const finance = asset === 'finance'
  // Start a fresh project visit after the identity check. The previous visit's
  // private reads are retired while the destination is concealed.
  const access = useWorkspaceProjects(workspaceCache, overviewIdentityCheck ? undefined : user, key,
    overviewIdentityCheck ? null : currentProject, sessionConfirmed && !overviewIdentityCheck ? session.data : undefined)
  const activeProject = access.ready ? access.items.find(item => item.id === currentProject) : undefined
  const runReading = useMemo<RunReading>(() => ({ board: {} }), [user, currentProject])
  const analysisReading = useMemo<AnalysisReading>(() => new Map(), [user, currentProject])
  const reviewMemory = useMemo<ReviewMemory>(() => ({ revision: undefined, drafts: new Map(), pending: new Map(), retests: new Map() }), [user, currentProject])
  if (reviewMemory.revision !== revision) {
    reviewMemory.drafts.clear()
    reviewMemory.pending.clear()
    reviewMemory.retests.clear()
    reviewMemory.revision = revision
  }
  useLayoutEffect(() => {
    if (!currentProject || access.rejected.has(currentProject)) {
      reviewMemory.drafts.clear()
      reviewMemory.pending.clear()
      reviewMemory.retests.clear()
    }
  }, [access.rejected, currentProject, reviewMemory])
  const scenarioMemory = useMemo(createScenarioReading, [currentProject])
  const resourceVisit = resourceDeparture.current
  const fromResource = resourceVisit && newEvaluation?.project === resourceVisit.project &&
    state?.resourceOrigin === resourceVisit.key ? resourceVisit : undefined
  const returningResource = resourceVisit && currentProject === resourceVisit.project &&
    (scenario && resourceVisit.kind === 'scenario' || assistant && resourceVisit.kind === 'assistant') &&
    (key === resourceVisit.key || state?.resourceReturn === resourceVisit.key) ? resourceVisit : undefined
  const expiredResourceEntry = Boolean(newEvaluation?.project && state?.resourceOrigin && !fromResource && !initialEntry)
  const refreshingResourceEntry = useMemo(() => {
    if (!initialEntry || navigationType !== 'POP' || fromResource ||
      !newEvaluation?.project || typeof state?.resourceOrigin !== 'string' || !state.resourceOrigin) return false
    const entry = performance.getEntriesByType('navigation')[0] as PerformanceNavigationTiming | undefined
    if (entry?.type !== 'reload') return false
    const documentUrl = new URL(entry.name)
    return documentUrl.pathname === pathname && documentUrl.search === search
  }, [fromResource, initialEntry, navigationType, newEvaluation?.project, pathname, search, state])
  // Keep this entry's key until the new visit has authorization. Commit its pending
  // language and retire the old source together in the first same-entry replacement.
  useLayoutEffect(() => {
    if (!refreshingResourceEntry || !newEvaluation?.project || !access.canReadProjectNow(newEvaluation.project)) return
    const { resourceOrigin: _expiredOrigin, ...currentState } = state
    const target = refreshLocale ? workspaceHref(pathname + search + hash, refreshLocale) : { pathname, search, hash }
    void navigate(target, { replace: true, state: currentState })
  }, [access.canReadProjectNow, hash, navigate, newEvaluation?.project, pathname, refreshLocale, refreshingResourceEntry, search, state])
  useLayoutEffect(() => {
    if (resourceVisit && (resourceVisit.project !== currentProject || access.ready && !activeProject ||
      access.rejected.has(resourceVisit.project))) resourceDeparture.current = undefined
    if (currentProject && (access.ready && !activeProject || access.rejected.has(currentProject))) {
      scenarioMemory.drafts.clear()
      scenarioMemory.edits.clear()
      scenarioMemory.cases.clear()
      Object.assign(scenarioMemory.directory, createScenarioReading().directory)
    }
  }, [access.ready, access.rejected, activeProject, currentProject, resourceVisit, scenarioMemory])
  function rememberResource(kind: ResourceDeparture['kind'], focus: string, source?: string) {
    if (!currentProject || !access.canReadProjectNow(currentProject)) return
    resourceDeparture.current = {
      project: currentProject, key, kind, href: source ?? pathname + search, reading: { focus, top: window.scrollY },
    }
  }
  const setVisit = setDeparture.current
  const returningToSet = setVisit && setVisit.user === user && testSet?.project === setVisit.project &&
    testSet.suite === setVisit.suite && testSet.version === setVisit.version &&
    (key === setVisit.origin || state?.testSetReturn === setVisit.transfer.key) ? setVisit : undefined
  // Resolve the selection from the live visit. A route entry only identifies it.
  const carryingSet = setVisit && setVisit.user === user && newEvaluation?.project === setVisit.project &&
    state?.testSetTransferKey === setVisit.transfer.key &&
    state?.testSetTransfer?.returnKey === setVisit.origin ? setVisit.transfer : undefined
  useLayoutEffect(() => {
    if (setVisit && setDeparture.current === setVisit &&
      (access.ready && !activeProject || !returningToSet && !carryingSet)) setDeparture.current = undefined
  }, [access.ready, activeProject, carryingSet, returningToSet, setVisit])
  const selectedProject = activeProject?.id
  // Carry the same visit through P12's identity recheck. ProjectContent still gates every read.
  const reviewOrigin = analysis?.kind === 'review' && state?.analysisReturn?.p01 ? analysis.project : undefined
  const overviewVisit = workspace?.project ?? reviewOrigin
  const panelProject = overviewVisit && !access.rejected.has(overviewVisit) ? overviewVisit : undefined
  const overviewPanelScope = useMemo(() => user && panelProject
    ? Array.from(crypto.getRandomValues(new Uint32Array(4))).join('-') : undefined, [user, panelProject])
  const checkingOverview = Boolean(overviewIdentityCheck)
  const abandonedReturn = checkingOverviewKey.current !== undefined && checkingOverviewKey.current !== key
  const departure = abandonedReturn ? undefined : overviewDeparture.current
  // Match the actual outbound entry and consume its return once. Only the
  // router entry key goes into the destination's history state.
  const fromOverview = departure && departure.user === user && (newEvaluation?.project ?? analysis?.project) === departure.view.project &&
    state?.p01Origin === departure.view.origin &&
    (!departure.destination || departure.destination === key || navigationType === 'REPLACE')
  const returnVisit = !overviewIdentityCheck && departure?.destination && departure.user === user &&
    (key === departure.view.origin || state?.p01Return === departure.view.origin) && workspace?.project === departure.view.project
    ? { ...departure.view, destination: departure.destination } : undefined
  const pendingOverviewReturn = checkingOverview || Boolean(returnVisit)
  useLayoutEffect(() => {
    if (abandonedReturn) overviewDeparture.current = undefined
    checkingOverviewKey.current = pendingOverviewReturn ? key : undefined
  }, [abandonedReturn, key, pendingOverviewReturn])
  useLayoutEffect(() => {
    if (overviewIdentityCheck || !departure || overviewDeparture.current !== departure) return
    if ((access.ready && !activeProject) || (!fromOverview && !returnVisit)) overviewDeparture.current = undefined
    else if (fromOverview) departure.destination = key
    else if (access.ready) overviewDeparture.current = undefined
  }, [access.ready, activeProject, departure, fromOverview, key, overviewIdentityCheck, returnVisit])
  useLayoutEffect(() => {
    if (user && selectedProject) lastProject(user, selectedProject)
  }, [user, selectedProject])
  const comparisonSection = analysis?.kind === 'comparisons' || analysis?.kind === 'comparison' && !params.has('report') ||
    analysis?.kind === 'diagnosis' && params.has('comparison_id')
  const qualitySection = analysis?.kind === 'review' || analysis?.kind === 'retest' ? analysis.kind : undefined
  const pageId = calibration ? 'calibration' : settings ? 'settings' : analysis ? qualitySection ?? (comparisonSection ? 'comparison' : 'report') : workspace ? 'overview' : testSet ? 'sets' : assistant ? 'assistants' : scenario ? 'criteria'
    : experiment ? 'comparison' : runProject || runWorkspace ? 'runs' : newEvaluation ? 'new' : p02Result ? 'local-result' : view
  const heading = calibration ? (english ? 'Calibration' : '评分器校准')
    : settings ? (english ? 'Project settings' : '项目设置')
    : analysis ? qualitySection === 'review' ? (english ? 'Human review' : '人工复核')
    : qualitySection === 'retest' ? (english ? 'Retest' : '问题复测') : analysis.kind === 'diagnosis' ? (english ? 'Issue diagnosis' : '问题诊断')
    : comparisonSection ? (english ? 'Compare versions' : '版本比较') : (english ? 'Evaluation reports' : '评测报告')
    : workspace ? (workspace.project ? (english ? 'Overview' : '项目总览') : (english ? 'Projects' : '项目'))
    : testSet ? (english ? 'Test sets' : '评测集') : assistant ? (english ? 'Agents' : '助手管理') : scenario ? (english ? 'Scenarios & rules' : '场景与标准')
      : experiment ? (english ? 'Compare versions' : '版本比较') : runProject || runWorkspace ? (english ? 'Runs' : '评测运行')
        : newEvaluation ? (english ? 'New evaluation' : '新建评测')
          : p02Result ? (english ? 'Evaluation result' : '评测结果') : views[view]
  const previousProject = useRef(currentProject)
  const crossProject = previousProject.current !== currentProject
  useLayoutEffect(() => {
    previousProject.current = currentProject
  }, [currentProject])
  const draftRuns = useDraftRuns(workspaceCache, access, key, setDrafts)
  const mayView = (project: string) => access.ready && access.items.some(item => item.id === project)
  const showRunTitle = runProject && mayView(runProject)
  const showAssistantTitle = Boolean(assistant && mayView(assistant.project))
  const showNewEvalTitle = Boolean(newEvaluation?.project && mayView(newEvaluation.project))
  const draftProject = overlay?.kind === 'task' ? overlay.target?.projectId : undefined
  const retainDraft = !draftProject || user && access.items.some(item => item.id === draftProject)
  const visibleDrafts = drafts.filter(draft => !draft.target ||
    (!currentProject || draft.target.projectId === currentProject) && mayView(draft.target.projectId))

  useLayoutEffect(() => {
    if (workspace || runWorkspace || analysis || calibration || settings) {
      document.title = (activeProject ? activeProject.name + ' · ' : '') + heading + ' | KEI Fabric'
      return
    }
    if (experiment) return
    if (newEvaluation) {
      const newEvalTitle = english ? 'New evaluation' : '新建评测'
      document.title = (showNewEvalTitle && newEvaluation.project ? newEvaluation.project + ' · ' : '') + newEvalTitle + ' | KEI Fabric'
      return
    }
    if (scenario) {
      document.title = (english ? 'Scenarios and standards' : '场景与标准') + ' | KEI Fabric'
      return
    }
    if (assistant) {
      const assistantTitle = english ? 'Manage agents' : '助手管理'
      document.title = (showAssistantTitle ? assistant.project + ' · ' : '') + assistantTitle + ' | KEI Fabric'
      return
    }
    if (view === 'check') {
      const checkTitle = english ? 'Check existing answer' : views.check
      document.title = (activeLocalCheck ? activeLocalCheck.id + ' · ' : '') + checkTitle + ' | KEI Fabric'
      return
    }
    const subject = showRunTitle ? runProject : assetView ? titles[asset] : ''
    document.title = (subject ? subject + ' · ' : '') + views[view] + ' | KEI Fabric'
  }, [activeProject, heading, workspace, asset, view, assetView, runProject, runWorkspace, experiment, assistant, scenario, newEvaluation, analysis, calibration, settings, showAssistantTitle, showNewEvalTitle, showRunTitle, activeLocalCheck, english])

  useLayoutEffect(() => {
    document.documentElement.lang = (view === 'check' || formal) && english ? 'en' : 'zh-CN'
    return () => {
      document.documentElement.lang = 'zh-CN'
    }
  }, [formal, view, english])

  useEffect(() => {
    if (revealFreshLocalCheck) setFreshRevealCheckKey(null)
  }, [revealFreshLocalCheck])

  useEffect(() => {
    if (!access.rejected.size) return
    setDrafts(previous => {
      const remaining = previous.filter(draft => !draft.target || !access.rejected.has(draft.target.projectId))
      return remaining.length < previous.length ? remaining : previous
    })
    if (draftProject && access.rejected.has(draftProject)) setDialog(null)
  }, [access.rejected, draftProject])

  useEffect(() => {
    setDialog((previous) => previous?.key === key ? previous : null)
    function search(event: KeyboardEvent) {
      if (!formal && (event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k' &&
        !document.querySelector('dialog[open]')) {
        event.preventDefault()
        setDialog({ key, overlay: { kind: 'search' } })
      }
    }
    window.addEventListener('keydown', search)
    return () => window.removeEventListener('keydown', search)
  }, [formal, key])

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
    if (draft.target && !mayView(draft.target.projectId)) return
    setDrafts((previous) => [draft, ...previous])
    close()
    setNotice('已保存任务草稿')
    const draftUrl = draft.target
      ? workspaceHref(link('drafts') + '?' + new URLSearchParams({ runProject: draft.target.projectId }), language)
      : link('drafts')
    void navigate(draftUrl)
  }

  function submitLocalCheck(draft: LocalCheckDraft, from?: Pick<LocalCheckOrigin, 'mode' | 'importText'>) {
    const origin = from ? { ...from, project: newEvaluation?.project, entryKey: key } : undefined
    const record = checkLocalFinancialAnswer(draft, nextCheckSequence.current++, undefined, origin)
    pendingRevealCheckKey.current = record.key
    setFreshRevealCheckKey(record.key)
    setLocalChecks((previous) => [record, ...previous])
    setEditCheckDraft(null)
    void navigate(localCheckHref(record.key, langParam))
  }

  function editLocalCheck(record: LocalCheckRecord) {
    if (record.origin) {
      void navigate(newEvaluationHref(record.origin, langParam), { state: { localCheckEdit: record.key } })
      return
    }
    setEditCheckDraft({
      goal: record.goal,
      answer: record.answer,
      page: record.page,
      excerpt: record.excerpt,
    })
    void navigate(localCheckHref('', langParam))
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

  const page = (
      <PaperTurn page={workspace ? 'workspace/' + (workspace.project ?? 'entry') : calibration ? 'calibration/' + calibration.project : settings ? 'settings/' + settings.project : testSet ? 'sets/' + testSet.project : newEvaluation ? 'new/' + (newEvaluation.project ?? 'standalone') : scenario ? 'scenarios/' + scenario.project : assistant ? 'assistant/' + assistant.project : assetView ? asset : view === 'check' ? 'check/' + detail : view} order={assetView ? 1 : view === 'catalog' && !assistant && !scenario && !newEvaluation && !testSet && !calibration && !settings ? 0 : 2}
        privatePage={Boolean(workspace?.project || testSet || runWorkspace || analysis || calibration || settings)}
        liveOnly={Boolean(scenario || assistant || fromResource || expiredResourceEntry || view === 'check' || newEvaluation || runWorkspace || analysis || calibration || settings)}
        suppressCopy={(Boolean(user) && !access.ready) || revealFreshLocalCheck || crossProject} authorization={access.rejected}>
        {(!formal || projectRegistry) && <div className="bread" lang="zh-CN">
          <Link to={link('catalog')}><Boxes size={14} />资产目录</Link>
          {user && <ProjectSwitcher project={currentProject} user={user} access={access} />}
          <ChevronRight size={13} /><span lang={(view === 'check' || Boolean(assistant || scenario || newEvaluation)) && english ? 'en' : undefined}>{experiment ? '改动对比' : assistant ? (english ? 'Manage agents' : '助手管理') : scenario ? (english ? 'Scenarios and standards' : '场景与标准') : newEvaluation ? (english ? 'New evaluation' : '新建评测') : assetView ? '评测集' : view === 'check' ? (english ? 'Check existing answer' : views.check) : views[view]}</span>
          {assetView && <><ChevronRight size={13} /><code>{codes[asset]}</code></>}
          {activeLocalCheck && <><ChevronRight size={13} /><code>{activeLocalCheck.id}</code></>}
        </div>}
        {workspace ? workspace.project ? (
          <ProjectContent session={session} access={access} project={workspace.project} language={language}>
            {user && overviewPanelScope && access.items.filter(item => item.id === workspace.project).map(project =>
              <WorkspaceOverview key={user + '/' + project.id} project={project} user={user} language={language}
                panelScope={overviewPanelScope} returnVisit={returnVisit}
                canReadProjectNow={access.canReadProjectNow} readAuthorizedProject={access.readAuthorizedProject}
                rememberReturn={view => { overviewDeparture.current = { user, view } }} />)}
          </ProjectContent>
        ) : (
          <SessionAccess session={session} language={language}>
            {user && <WorkspaceEntry access={access} user={user} language={language} />}
          </SessionAccess>
        ) : testSet ? <ProjectContent session={session} access={access} language={language} project={testSet.project}>
          {user && <TestSetWorkspace key={JSON.stringify([user, testSet.project])} route={testSet} user={user}
            language={language} access={access} visible={mayView(testSet.project)} returned={returningToSet}
            rememberReturn={visit => { setDeparture.current = visit }} />}
        </ProjectContent> : runWorkspace ? <ProjectContent session={session} access={access} language={language}
          project={runWorkspace.project} scenarioScope={pathname}>
          {user && <ProjectRunWorkspace key={user + '/' + runWorkspace.project} route={runWorkspace} reading={runReading}
            language={language} access={access} visible={mayView(runWorkspace.project)} />}
        </ProjectContent> : analysis ? <ProjectContent session={session} access={access} language={language}
          project={analysis.project} scenarioScope={pathname}>
          {user && mayView(analysis.project) && <AnalysisWorkspace key={user + '/' + pathname} route={analysis}
            language={language} access={access} reading={analysisReading} reviewMemory={reviewMemory} />}
        </ProjectContent> : calibration ? (
          access.ready && !mayView(calibration.project) ? (
            <SessionAccess session={session} language={language}>
              {user && <CalibrationRoute key={user + '/' + calibration.project + '/blind'} english={english}
                project={calibration.project} calibrationId={calibration.id} language={language}
                access={access} memberOfProject={false} />}
            </SessionAccess>
          ) : (
            <ProjectContent session={session} access={access} language={language} project={calibration.project} scenarioScope={pathname}>
              {user && mayView(calibration.project) && <CalibrationRoute key={user + '/' + calibration.project} english={english}
                project={calibration.project} calibrationId={calibration.id} language={language}
                access={access} memberOfProject />}
            </ProjectContent>
          )
        ) : settings ? <ProjectContent session={session} access={access} language={language} project={settings.project} scenarioScope={pathname}>
          {user && mayView(settings.project) && <ProjectSettingsRoute key={user + '/' + settings.project} english={english}
            project={settings.project} language={language} access={access} />}
        </ProjectContent> : experiment ? <ProjectContent session={session} access={access} language={language} project={experiment.project}
          notFound={experiment.id ? '这条对比记录不存在或你没有访问权限。' : undefined}>
          <ProjectExperiments key={experiment.project + '/' + experiment.id} route={experiment} visible={mayView(experiment.project)} />
        </ProjectContent> : assistant ? <ProjectContent session={session} access={access} language={language} project={assistant.project} scenarioScope={key}>
          <AssistantManagementView
            key={assistant.project}
            route={assistant}
            visible={mayView(assistant.project)}
            english={english}
            langParam={langParam}
            access={access}
            rememberEvaluation={(focus, source) => rememberResource('assistant', focus, source)}
            returnReading={returningResource?.reading}
            onLocalDraft={(target) => open({ kind: 'task', retest: false, target })}
          />
        </ProjectContent> : scenario ? <ProjectContent session={session} access={access} language={language} project={scenario.project} scenarioScope={key}
          notFound={english ? 'Project not found or access denied.' : undefined}>
          <ScenarioLibraryView key={scenario.project} route={scenario} visible={mayView(scenario.project)}
            english={english} langParam={langParam} recheckAccess={access.retry} access={access} memory={scenarioMemory}
            rememberEvaluation={(focus, source) => rememberResource('scenario', focus, source)}
            returnReading={returningResource?.reading} />
        </ProjectContent> : newEvaluation ? (
          newEvaluation.project ? (
            <ProjectContent session={session} access={access} language={language} project={newEvaluation.project} scenarioScope={key}
              notFound={english ? 'Project not found or access denied.' : undefined}
              recheckNotice={english ? 'Checking project access. Preview paused.' : '正在核对项目访问权限，预览已暂停。'}
              recheckLang={english ? 'en' : 'zh-CN'}>
              {user && expiredResourceEntry && <div className="registry-alert" role="status">
                <p>{english ? 'The source selection has expired. Reopen it in the current project.' : '来源选择已失效，请在当前项目重新选择。'}</p>
                <Link className="text-link" to={workspaceHref(projectOverviewHref(newEvaluation.project), language)}>
                  {english ? 'Back to overview' : '返回项目总览'}
                </Link>
              </div>}
              {user && !expiredResourceEntry && <TestSetEvaluation project={newEvaluation.project} user={user} language={language} carry={carryingSet}
                visible={mayView(newEvaluation.project)} access={access}>{(locked, authorized, onPreviewReady) => <NewEvaluationView
                key={newEvaluation.project}
                route={newEvaluation}
                session={session}
                access={access}
                visible={authorized}
                onCarriedPreviewReady={onPreviewReady}
                english={english}
                langParam={langParam}
                recheckAccess={access.retry}
                fixedSetSelection={locked}
                returnToOverview={fromOverview && activeProject ? departure.view.href : undefined}
                returnToResource={fromResource && activeProject ? {
                  href: workspaceHref(fromResource.href, language), key: fromResource.key, kind: fromResource.kind,
                } : undefined}
                resourcePicks={fromResource?.picks}
                rememberResourcePicks={fromResource ? picks => {
                  if (resourceDeparture.current === fromResource) fromResource.picks = picks
                } : undefined}
                onSubmitLocalCheck={submitLocalCheck}
                restoredLocal={p02Draft || undefined}
              />}</TestSetEvaluation>}
            </ProjectContent>
          ) : (
            <NewEvaluationView
              key="standalone"
              route={newEvaluation}
              session={session}
              access={access}
              visible
              english={english}
              langParam={langParam}
              recheckAccess={access.retry}
              onSubmitLocalCheck={submitLocalCheck}
              restoredLocal={p02Draft || undefined}
            />
          )
        ) : assetView ? (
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
        ) : view === 'check' ? (
          <div className="standalone motion-page" key={'check/' + detail}>
            {!p02Result && <div className="local-check-language">
              <button className="workspace-locale" type="button" aria-label={english ? '切换中文' : 'Switch to English'}
                onClick={() => void navigate(workspaceHref(pathname + search + hash, english ? 'zh' : 'en'), { replace: true, state })}>
                <Globe2 size={15} aria-hidden="true" />{english ? '中文' : 'EN'}
              </button>
            </div>}
            {detail ? (
              activeLocalCheck ? (
                <LocalAnswerCheckResult
                  item={activeLocalCheck}
                  english={english}
                  langParam={langParam}
                  pendingRevealKeyRef={pendingRevealCheckKey}
                  onEdit={editLocalCheck}
                />
              ) : (
                <LocalAnswerCheckUnavailable
                  english={english}
                  langParam={langParam}
                  onStartFresh={() => setEditCheckDraft(null)}
                />
              )
            ) : (
              <LocalAnswerCheckForm
                key={editCheckDraft ? 'edit-' + editCheckDraft.answer + '-' + editCheckDraft.page : 'fresh'}
                initial={editCheckDraft}
                english={english}
                langParam={langParam}
                onSubmit={submitLocalCheck}
              />
            )}
          </div>
        ) : (
          <div className="standalone motion-page" key={view}>
            <header>
              <h1>{runProject && english ? 'Run history' : views[view]}</h1>
              <p>{runProject ? <Link className="text-link" to={workspaceHref(catalogLink(showRunTitle ? runProject : undefined), language)}>
              {english ? 'Back to project registry' : '返回项目目录'}</Link>
                : view === 'catalog' ? '查看项目版本、对比与运行记录，或浏览公开评测集。'
                : '查看当前页面的草稿与已提交的本地运行。'}</p>
            </header>
            {runProject ? <ProjectContent session={session} access={access} language={language} project={runProject}>
              <ProjectRunHistory project={runProject} detail={detail} />
            </ProjectContent>
              : view === 'catalog' ? <>
                <ProjectRegistry session={session} access={access} onLocalDraft={(target) => open({ kind: 'task', retest: false, target })} />
                <LocalCheckEntrySection
                  records={localChecks}
                  english={english}
                  langParam={langParam}
                  onStartFresh={() => setEditCheckDraft(null)}
                />
                <section className="public-catalog" aria-labelledby="public-catalog-title">
                  <h2 id="public-catalog-title">公开只读示例</h2><Catalog />
                </section>
              </> : currentProject ? <ProjectContent session={session} access={access} language={language} project={currentProject}>
                <Drafts rows={visibleDrafts} asset={asset} newTask={startDraft} session={session} runs={draftRuns} />
              </ProjectContent> : <>
                {draftRuns.waitingForAccess && (access.error ? <RegistryFailure error={access.error} retry={access.retry} />
                  : <p role="status">正在核对项目权限…</p>)}
                <Drafts rows={visibleDrafts} asset={asset} newTask={startDraft} session={session} runs={draftRuns} />
              </>}
          </div>
        )}
      </PaperTurn>
  )
  const dialogs = <>
    {!formal && overlay?.kind === 'search' && <Modal title="查找评测集" close={close}><Catalog close={close} /></Modal>}
    {overlay?.kind === 'source' && <Source row={overlay.row} close={close} />}
    {overlay?.kind === 'task' && retainDraft && <ProjectDialogAccess.Provider value={draftProject ? mayView(draftProject) : null}>
      <TaskForm asset={asset} request={overlay} close={close} save={save} />
    </ProjectDialogAccess.Provider>}
    {draftProject && retainDraft && access.checking && <div className="toast" role="status">正在核对项目权限，草稿输入已保留。</div>}
    {notice && <div className="toast" role="status">{notice}</div>}
    {!formal && logoutFailed && <div className="toast" role="alert">退出失败，请检查连接后重试。</div>}
  </>
  if (overviewIdentityCheck) {
    const t = (zh: string, en: string) => workspaceText(language, zh, en)
    return <main className="loading">
      <p role="status" className={overviewIdentityCheck.failed ? undefined : 'kei-delayed-status'}>{overviewIdentityCheck.failed
        ? t('暂时无法确认登录状态。', 'Unable to check your session.')
        : t('正在确认登录状态…', 'Checking your session…')}</p>
      {overviewIdentityCheck.failed && <button className="btn" type="button" onClick={overviewIdentityCheck.retry}>
        {t('重试读取', 'Retry')}
      </button>}
    </main>
  }
  if (formal) {
    return <QueryClientProvider client={workspaceCache}>
      <WorkspaceShell title={heading} active={pageId} language={language} project={activeProject}
        projectRunPage={Boolean(runWorkspace || analysis || calibration || settings)}
        projects={access.ready ? access.items : []} user={access.identityConfirmed ? session.data?.user ?? undefined : undefined}
        checking={session.isPending || Boolean(user && !access.ready)} content={content}
        overviewPanelScope={overviewPanelScope}
        testSetReturn={access.ready && !activeProject ? undefined : returningToSet?.transfer.key}
        resourceReturn={access.ready && activeProject ? returningResource?.key : undefined}
        onRefreshLocale={refreshingResourceEntry ? onRefreshLocale : undefined}
        logout={logout} logoutFailed={access.identityConfirmed && logoutFailed}
        footer={workspace?.project || scenario || assistant || runWorkspace || analysis || calibration || settings || testSet || newEvaluation ? undefined : <ApiConnection language={language} />}>
        {page}
        {dialogs}
      </WorkspaceShell>
    </QueryClientProvider>
  }

  return (
    <QueryClientProvider client={workspaceCache}>
    <div className="portal-page">
      <a href="#content" className="skip" lang="zh-CN" onClick={(event) => {
        event.preventDefault()
        content.current?.focus()
      }}>跳到工作区</a>
      <header className="topbar" lang="zh-CN">
        <div className="top-identity">
          <Link className="wordmark" to="/" reloadDocument aria-label="KEI Fabric 首页">KEI<Mark /></Link>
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
          <Link className="return-home" to="/" reloadDocument aria-label="返回首页">首页<ArrowUpRight size={15} /></Link>
          {sessionConfirmed && session.data?.user ? <div className="account-menu">
            <span title={session.data.user.display_name}>{session.data.user.display_name}</span>
            <button type="button" onClick={logout}>退出登录</button>
          </div> : <LoginLink className="account-login">登录 / 注册</LoginLink>}
        </div>
      </header>
      <div className="shell">
        <nav className="rail" lang="zh-CN" aria-label="工作区导航">
          <div>{navigation.map(([id, label, Icon]) => (
            <Link key={id} to={link(id)} aria-current={(id === 'quality' ? assetView : view === id) ? 'page' : undefined}>
              <Icon size={20} /><span>{label}</span>
            </Link>
          ))}</div>
          <Link className="rail-home" to="/" reloadDocument aria-label="返回 KEI Fabric 首页">
            <Home size={18} /><span>首页</span>
          </Link>
        </nav>
        <main id="content" ref={content} tabIndex={-1}>
          {page}
          <footer className="page-footer" lang="zh-CN">
            <span lang={(view === 'check' || Boolean(assistant || scenario || newEvaluation)) && english ? 'en' : undefined}><i />{experiment ? '项目对比记录' : assistant ? (english ? 'Authorized project · Version capabilities' : '项目助手能力与依据') : scenario ? (english ? 'Project records' : '项目记录') : newEvaluation ? (english ? 'New evaluation · Preview separated from confirmation' : '新建评测 · 预览与确认分离') : runProject ? '本地运行记录' : view === 'check' ? (english ? 'Local check · No model calls' : '本地检查 · 不调用模型') : '本地示例'}</span>
            <ApiConnection />
            <Link to="/" reloadDocument>KEI Fabric <ArrowUpRight size={12} /></Link>
          </footer>
        </main>
      </div>
      {dialogs}
    </div>
    </QueryClientProvider>
  )
}

export default function Portal() {
  const route = usePortalRoute()
  const { key, pathname, search } = useLocation()
  const { session, notifySessionChange, rechecking } = useBrowserSession()
  const { cancelTransition } = useSmokeTransition()
  const cache = useQueryClient()
  const userId = session.data?.user?.id
  const { mutate, isPending, isError, context: logoutUserId, reset } = useMutation({
    mutationFn: logoutUser,
    onMutate: () => {
      cancelTransition()
      clearInitialProjects()
      notifySessionChange(true)
      return userId
    },
    onSettled: () => {
      notifySessionChange()
      return recheckBrowserSession(cache)
    },
  })
  useEffect(() => {
    if (rechecking) cancelTransition()
  }, [cancelTransition, rechecking])
  const confirmedLogoutUser = session.isSuccess && !!userId && userId === logoutUserId
  useEffect(() => {
    if (isError && session.isSuccess && !confirmedLogoutUser) reset()
  }, [isError, session.isSuccess, confirmedLogoutUser, reset])

  const project = routeProjectId(route)
  const newEvaluation = Boolean(route?.newEvaluation?.project)
  const resource = Boolean(route?.scenario || route?.assistant)
  const runAddress = route?.runWorkspace ? pathname : undefined
  const analysisAddress = (route?.analysis || route?.calibration || route?.settings) ? pathname : undefined
  const [visit, setVisit] = useState<PortalVisit>({ key, project, newEvaluation, resource, runAddress, analysisAddress, initial: true })
  // Fence the first render of a return as well as the async read. A same-page
  // cookie change does not necessarily notify this React tree.
  // Within the same confirmed user & project in a visible tab, re-verify silently
  // so sidebar module switching never flashes a blocking white screen.
  if (visit.key !== key) {
    const check = (visit.newEvaluation && (route?.workspace?.project || resource)) ||
      (visit.resource && newEvaluation) || (runAddress && runAddress !== visit.runAddress) ||
      (analysisAddress && analysisAddress !== visit.analysisAddress) || (visit.analysisAddress && route?.workspace?.project)
    const sameConfirmedProject = Boolean(
      session.isSuccess && !session.isFetching && session.data.authenticated && userId &&
      project && project === visit.project && document.visibilityState === 'visible',
    )
    setVisit({
      key, project, newEvaluation, resource, runAddress, analysisAddress,
      check: check ? (sameConfirmedProject ? 'silent' : 'checking') : undefined,
    })
  } else if (rechecking && visit.check && visit.check !== 'checking' && visit.check !== 'waiting-for-foreground') {
    setVisit({ ...visit, check: 'checking' })
  } else if (typeof visit.check === 'object' && session.isSuccess &&
      session.data.authenticated === visit.check.authenticated && userId === visit.check.user?.id) {
    setVisit({ ...visit, check: undefined })
  }
  useLayoutEffect(() => {
    if (visit.key !== key) return
    if (visit.check === 'waiting-for-foreground') {
      function confirmInForeground() {
        if (document.visibilityState === 'visible') setVisit({ ...visit, check: 'checking' })
      }
      document.addEventListener('visibilitychange', confirmInForeground)
      confirmInForeground()
      return () => document.removeEventListener('visibilitychange', confirmInForeground)
    }
    if ((visit.check !== 'checking' && visit.check !== 'silent') || rechecking || isPending) return
    const silent = visit.check === 'silent'
    if (!silent) window.scrollTo(0, 0)
    const controller = new AbortController()
    const { signal } = controller
    const currentSession = { queryKey: authQuery.queryKey, exact: true }
    async function confirmReturn() {
      await cache.cancelQueries(currentSession)
      const confirmed = await getCurrentUser(signal, {
        requireReadableRevision: true,
        beforeAccept: () => cache.cancelQueries(currentSession),
      })
      signal.throwIfAborted()
      if (document.visibilityState !== 'visible') {
        // Shared cookies can change before this tab returns to the foreground.
        setVisit({ ...visit, check: 'waiting-for-foreground' })
        return
      }
      cache.setQueryData(authQuery.queryKey, confirmed)
      if (silent && confirmed.authenticated && confirmed.user?.id === userId) {
        setVisit({ ...visit, check: undefined })
      } else {
        setVisit({ ...visit, check: confirmed })
      }
    }
    void confirmReturn().catch(() => {
      if (!signal.aborted) setVisit({ ...visit, check: 'failed' })
    })
    return () => controller.abort()
  }, [cache, isPending, key, rechecking, userId, visit])

  const refreshLocale = visit.key === key ? visit.refreshLocale : undefined
  const language = refreshLocale ?? new URLSearchParams(search).get('lang') ?? defaultAuthLocale()
  const english = language === 'en'
  const needsComparisonTitle = !!route?.experiment && (isPending || !session.isSuccess || !session.data.authenticated)
  useLayoutEffect(() => {
    if (isPending || rechecking || !route) document.title = route?.experiment ? comparisonPageTitle : 'KEI Fabric'
    else if (needsComparisonTitle) document.title = comparisonPageTitle
  }, [isPending, needsComparisonTitle, rechecking, route])

  if (route && isPending) {
    return <main className="loading" role="status">{english ? 'Signing out…' : '正在退出登录…'}</main>
  }
  if (route && rechecking) {
    return <main className="loading kei-delayed-status" role="status">{english ? 'Checking your session…' : '正在确认登录状态…'}</main>
  }
  const blockingCheck = visit.check && visit.check !== 'silent'
  return route ? <PortalWorkspace key={session.isSuccess ? session.data.user?.id ?? 'guest' : 'guest'}
    {...route} initialEntry={visit.key === key && visit.initial} refreshLocale={refreshLocale}
    onRefreshLocale={language => setVisit(current => current.key === key && current.initial
      ? { ...current, refreshLocale: language } : current)}
    session={session} logout={() => mutate()} logoutFailed={isError && confirmedLogoutUser}
    overviewIdentityCheck={blockingCheck ? {
      failed: visit.check === 'failed', retry: () => setVisit({ ...visit, check: 'checking' }),
    } : undefined} /> : (
    <main className="loading">
      <h1>{english ? 'Page not found' : '页面不存在'}</h1>
      <Link to={workspaceHref('/portal', english ? 'en' : 'zh')}>{english ? 'Back to workspace' : '返回工作区'}</Link>
    </main>
  )
}
