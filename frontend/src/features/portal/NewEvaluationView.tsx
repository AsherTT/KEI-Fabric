import { useQuery, type UseQueryResult } from '@tanstack/react-query'
import {
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type FormEvent,
  type KeyboardEvent,
} from 'react'
import { Link, useLocation, useNavigate } from 'react-router'
import { RadioGroup } from 'radix-ui'
import { useLiquidSwitch } from './useLiquidSwitch'
import {
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  ChevronDown,
  Layers,
  LockKeyhole,
  RefreshCw,
  ShieldCheck,
  TriangleAlert,
} from 'lucide-react'
import {
  listAssessments,
  listAssessmentTools,
  listModelConnections,
  listScenarios,
  listScenarioVersions,
  previewTrialBatch,
  projectQuery,
  ProjectRequestError,
  readAssessment,
  readModelConnection,
  versionConnectionQuery,
  type CurrentUser,
  type ExecutionPreview,
  type FrozenAssessment,
  type FrozenModelConnection,
} from '@/api/client'
import { LoginLink } from '../auth/SessionAccess'
import {
  SAMPLE_FIRST_REPORT,
  defaultLocalCheckDraft,
  localQuestion,
  type CitedPage,
  type LocalCheckCase,
  type LocalCheckDraft,
  type LocalCheckOrigin,
  type LocalCheckRecord,
} from './localAnswerCheck'
import {
  buildCasePreviewCriteria,
  collectAdditionalCheckSources,
  computePreviewFingerprint,
  evaluateBudgetAgainstPreview,
  filterAssessmentSummaries,
  formatCentsAmount,
  formatMicrosAmount,
  matchesPublishedAssessment,
  parseBudgetCapCents,
  parseCallLimit,
  parseImportedLocalRecord,
  resolveBoundAssessments,
  resolveBoundLookupMaterial,
  resolveBoundModelConnections,
  summarizeAssistantEvidence,
  validateServerPreviewResponse,
  type BudgetCurrency,
  type CapabilityKey,
  type CapabilitySnapshotItem,
  type EvaluationMode,
  type ImportParseErrorCode,
} from './newEvaluation'
import {
  ImportDestinationSwitch,
  ProjectImportForm,
  ProjectImportPreview,
  ProjectImportProvider,
  type ImportDestination,
} from './ProjectImportPanel'
import { registeredVersionLabels, versionKey } from './recordLabels'
import { matchesRegisteredConnection } from './assistantCapabilities'
import { readPublishedScenario } from './publishedScenarios'
import {
  assistantHref,
  catalogLink,
  newEvaluationHref,
  scenarioHref,
  type NewEvaluationRoute,
} from './shared'
import type { WorkspaceProjects } from './workspaceProjects'
import './new-evaluation.css'

type Props = {
  route: NewEvaluationRoute
  session: UseQueryResult<CurrentUser>
  access: WorkspaceProjects
  visible: boolean
  english: boolean
  langParam: string | null
  recheckAccess: () => void
  returnToOverview?: string
  returnToResource?: { href: string; key: string; kind: 'scenario' | 'assistant' }
  resourcePicks?: { scenario: string; version: number | null; caseId: string; agentKey: string }
  rememberResourcePicks?: (picks: NonNullable<Props['resourcePicks']>) => void
  fixedSetSelection?: boolean
  onCarriedPreviewReady?: (ready: boolean) => void
  restoredLocal?: LocalCheckRecord
  onSubmitLocalCheck: (draft: LocalCheckDraft, from: Pick<LocalCheckOrigin, 'mode' | 'importText'>) => void
}

type ConfirmedReceipt = {
  fingerprint: string
  shortFingerprint: string
  project: string
  scenarioLabel: string
  assistantLabel: string
  caseLabel: string
  serverPlanSha256: string
}

type ConfirmationState =
  | { status: 'idle' }
  | { status: 'confirmed'; receipt: ConfirmedReceipt }
  | { status: 'invalidated'; reason: 'condition_changed' | 'repricing' | 'access_changed' }

type ServerPreviewState =
  | { status: 'idle' }
  | { status: 'loading'; previousPlanSha256: string | null }
  | { status: 'ready'; preview: ExecutionPreview; authorityKey: string }
  | { status: 'stale_role'; previousPlanSha256: string | null }
  | { status: 'error'; message: string; previousPlanSha256: string | null }
  | { status: 'mismatch'; mismatches: readonly string[]; previousPlanSha256: string | null }
  | { status: 'malformed'; previousPlanSha256: string | null }

const MODES: readonly EvaluationMode[] = ['local', 'import', 'trial']
const PAGE_OPTIONS: readonly CitedPage[] = [2, 3, 0]

function parseModeParam(raw: string | null, hasProject: boolean): EvaluationMode {
  if (raw === 'local' || raw === 'import' || raw === 'trial') return raw
  return hasProject ? 'trial' : 'local'
}

function parsePositiveIntParam(raw: string | null): number | null {
  if (!raw || !/^[1-9][0-9]{0,9}$/.test(raw)) return null
  const value = Number(raw)
  return Number.isSafeInteger(value) && value <= 2_147_483_647 ? value : null
}

function shortDigest(value: string): string {
  return value ? value.slice(0, 12) : '—'
}

function trimSentencePunctuation(text: string): string {
  return text.trim().replace(/[。；;]+$/u, '')
}

function stableShortHash(text: string): string {
  let hash = 2166136261
  for (let i = 0; i < text.length; i += 1) {
    hash ^= text.charCodeAt(i)
    hash = Math.imul(hash, 16777619)
  }
  return (hash >>> 0).toString(16).padStart(8, '0')
}

function createPreviewRequestId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID()
  }
  return '00000000-0000-4000-8000-' + String(Date.now()).slice(-12).padStart(12, '0')
}

function capabilityLabel(key: CapabilityKey, english: boolean): string {
  switch (key) {
    case 'answer':
      return english ? 'Answer text' : '回答文本'
    case 'citation':
      return english ? 'Citation' : '引用出处'
    case 'execution_steps':
      return english ? 'Execution steps' : '内部步骤'
    case 'timing':
      return english ? 'Timing' : '耗时'
    case 'usage':
      return english ? 'Token usage' : 'Token 用量'
    case 'cost':
      return english ? 'Call cost' : '调用费用'
    case 'business_receipt':
      return english ? 'Business receipt' : '业务回执'
  }
}

function localizedCapabilityReason(item: CapabilitySnapshotItem, english: boolean): string {
  if (!english) return trimSentencePunctuation(item.basis) || '暂无观测记录'
  if (item.status === 'available') {
    switch (item.source) {
      case 'local_smoke_receipt':
        return 'Observed via local smoke receipt'
      case 'connection_check':
        return 'Observed via connection check'
      case 'experiment_output':
        return 'Observed in recorded evaluation output'
      case 'attempt_evidence':
        return 'Observed in recorded attempt evidence'
      default:
        return 'Observed in registration metadata'
    }
  }
  if (item.status === 'partial') return 'Partially observed; details incomplete'
  if (item.status === 'unavailable') return 'Not available for this version'
  switch (item.key) {
    case 'answer':
      return 'No recorded answer text observed for this version'
    case 'citation':
      return 'No citation page or source excerpt observed yet'
    case 'execution_steps':
      return 'Internal execution steps are not captured'
    case 'timing':
      return 'Latency has not been measured yet'
    case 'usage':
      return 'Token usage has not been captured'
    case 'cost':
      return 'Per-call cost has not been captured'
    case 'business_receipt':
      return 'No local smoke receipt recorded yet'
  }
}

function readableCriterionName(id: string, english: boolean): string {
  const lower = id.trim().toLowerCase()
  if (lower === 'amount' || lower === 'revenue') return english ? 'Amount and unit' : '金额与单位'
  if (lower === 'page' || lower === 'citation' || lower === 'citation_page') {
    return english ? 'Citation page' : '引用页码'
  }
  if (lower === 'excerpt' || lower === 'support') return english ? 'Source excerpt support' : '原文支持'
  if (lower === 'refusal') return english ? 'Refusal handling' : '拒答判断'
  return id
}

function memberRoleText(role: 'admin' | 'member' | 'readonly', english: boolean): string {
  if (role === 'admin') return english ? 'Project admin' : '项目管理员'
  if (role === 'member') return english ? 'Project member' : '项目成员'
  return english ? 'Read-only member' : '只读成员'
}

function importErrorMessage(code: ImportParseErrorCode, english: boolean): string {
  switch (code) {
    case 'empty':
      return english ? 'Paste one JSON record first.' : '请先粘贴一条 JSON 记录。'
    case 'invalid_json':
      return english ? 'Invalid JSON syntax.' : 'JSON 语法无效，请检查括号与引号。'
    case 'not_object':
      return english ? 'Record must be a single JSON object.' : '仅支持单条 JSON 对象，不支持数组或标量。'
    case 'unsupported_case':
      return english
        ? 'Use case_id "income" or "expense" for local verification.'
        : '本地校验支持 case_id 为 "income" 或 "expense" 的单题记录。'
    case 'missing_answer':
      return english ? 'Enter a non-empty string for answer.' : 'answer 必须为非空字符串。'
    case 'answer_too_long':
      return english ? 'answer must be 120 characters or fewer.' : 'answer 长度不能超过 120 字。'
    case 'invalid_page':
      return english ? 'page must be 2, 3, or null.' : 'page 仅支持 2、3 或 null。'
    case 'invalid_excerpt':
      return english ? 'excerpt must be true or false when provided.' : 'excerpt 仅支持 true 或 false。'
  }
}

function pageLabel(page: CitedPage, english: boolean): string {
  if (page === 2) return english ? 'Page 2' : '第 2 页'
  if (page === 3) return english ? 'Page 3' : '第 3 页'
  return english ? 'No citation captured' : '未采集引用'
}

function sanitizePreviewErrorMessage(error: unknown, english: boolean): string {
  if (error instanceof ProjectRequestError) {
    const raw = error.message.trim()
    const looksInternal = /\b(TypeError|ReferenceError|SyntaxError|Cannot read|undefined is not|null is not)\b/i.test(raw)
    if (raw && !looksInternal) {
      return (english ? 'Read-only server preview failed: ' : '服务端只读预览失败：') + raw
    }
    return english
      ? `Read-only server preview failed (HTTP ${error.status}). Retry verification.`
      : `服务端只读预览失败（状态码 ${error.status}），请重试核对。`
  }
  return english
    ? 'Read-only server preview failed. Your input is preserved—retry verification.'
    : '服务端只读预览失败，当前输入已保留，请重试核对。'
}

function isAccessDenied(error: unknown): boolean {
  return error instanceof ProjectRequestError && [401, 403, 404].includes(error.status)
}

function langSuffix(langParam: string | null): string {
  return langParam === 'en' || langParam === 'zh' ? '?lang=' + langParam : ''
}

export function NewEvaluationView({
  route,
  session,
  access,
  visible,
  english,
  langParam,
  recheckAccess,
  returnToOverview,
  returnToResource,
  resourcePicks,
  rememberResourcePicks,
  fixedSetSelection = false,
  onCarriedPreviewReady,
  restoredLocal,
  onSubmitLocalCheck,
}: Props) {
  const t = (zh: string, en: string) => (english ? en : zh)
  const location = useLocation()
  const navigate = useNavigate()
  const params = useMemo(() => new URLSearchParams(location.search), [location.search])
  const routeProject = route.project ?? ''

  const rawModeParam = params.get('mode')
  const explicitScenarioParam = params.get('scenario') ?? ''
  const rawVersionParam = params.get('version')
  const explicitVersionParam = parsePositiveIntParam(rawVersionParam)
  const invalidVersionSyntax = rawVersionParam !== null && explicitVersionParam === null
  const rawCaseParam = params.get('case')
  const explicitCaseParam = rawCaseParam ?? ''
  const explicitAgentParam = params.get('agent') ?? ''
  const explicitAgentVersionParam = params.get('agentVersion') ?? ''
  const incompleteAgent = (params.has('agent') || params.has('agentVersion')) && (!explicitAgentParam || !explicitAgentVersionParam)

  const [mode, setMode] = useState<EvaluationMode>(() => restoredLocal?.origin?.mode ?? parseModeParam(rawModeParam, Boolean(routeProject)))
  const methodSwitchRef = useLiquidSwitch<HTMLDivElement>(mode, english ? 'en' : 'zh')
  const [revealSources, setRevealSources] = useState(false)
  const [revealBinding, setRevealBinding] = useState(false)

  // Local & import states
  const [goalOverride, setGoalOverride] = useState<string | null>(restoredLocal?.goal ?? null)
  const [localCase, setLocalCase] = useState<LocalCheckCase>(restoredLocal?.caseId ?? 'income')
  const [localDraft, setLocalDraft] = useState<LocalCheckDraft>(() => restoredLocal?.origin?.mode === 'local'
    ? { goal: restoredLocal.goal, answer: restoredLocal.answer, page: restoredLocal.page, excerpt: restoredLocal.excerpt }
    : defaultLocalCheckDraft(english))
  const [localAnswerEdited, setLocalAnswerEdited] = useState(restoredLocal?.origin?.mode === 'local')
  const [importText, setImportText] = useState(restoredLocal?.origin?.importText ?? '')
  // 保存位置：默认保留 B03 既有「仅本地检查」入口，切换到「导入项目」才走项目写入。
  const [importDestination, setImportDestination] = useState<ImportDestination>('local')

  // Update untouched sample answer when toggling ZH/EN, NEVER rewrite user-edited answer (N-08)
  useEffect(() => {
    if (localAnswerEdited) return
    const nextDefault = defaultLocalCheckDraft(english, localCase).answer
    setLocalDraft((prev) => (prev.answer === nextDefault ? prev : { ...prev, answer: nextDefault }))
  }, [english, localAnswerEdited, localCase])

  // Trial selection states
  const [selectedScenarioId, setSelectedScenarioId] = useState(resourcePicks?.scenario ?? explicitScenarioParam)
  const [selectedVersionNum, setSelectedVersionNum] = useState<number | null>(resourcePicks?.version ?? explicitVersionParam)
  const [selectedCaseId, setSelectedCaseId] = useState(resourcePicks?.caseId ?? explicitCaseParam)
  const [selectedAgentKey, setSelectedAgentKey] = useState(
    resourcePicks?.agentKey ?? (explicitAgentParam && explicitAgentVersionParam
      ? versionKey(explicitAgentParam, explicitAgentVersionParam)
      : ''),
  )
  const [maxCallsInput, setMaxCallsInput] = useState('1')
  const [maxBudgetInput, setMaxBudgetInput] = useState('0.50')
  const [currency, setCurrency] = useState<BudgetCurrency>('CNY')

  // Server preview & one-shot confirmation states
  const [serverPreviewState, setServerPreviewState] = useState<ServerPreviewState>({ status: 'idle' })
  const [confirmationState, setConfirmationState] = useState<ConfirmationState>({ status: 'idle' })
  const [pendingRoleRecheck, setPendingRoleRecheck] = useState(false)

  const previewAbortRef = useRef<AbortController | null>(null)
  const previewSeqRef = useRef(0)
  const roleRecheckSeqRef = useRef(0)
  const wasAccessCheckingRef = useRef(false)
  const mountedRef = useRef(true)
  const nonLangNavKey = JSON.stringify([
    routeProject, rawModeParam, explicitScenarioParam, rawVersionParam, rawCaseParam,
    explicitAgentParam, explicitAgentVersionParam,
  ])
  const lastNavKeyRef = useRef(nonLangNavKey)
  const lastFocusedRouteRef = useRef<string>('')

  const headingRef = useRef<HTMLHeadingElement>(null)
  const goalId = useId()
  const importId = useId()
  const answerId = useId()
  const pageId = useId()
  const projectSelectId = useId()
  const scenarioSelectId = useId()
  const versionSelectId = useId()
  const caseSelectId = useId()
  const agentSelectId = useId()
  const callsId = useId()
  const budgetId = useId()
  const currencyId = useId()

  useEffect(() => {
    mountedRef.current = true
    return () => {
      mountedRef.current = false
      previewAbortRef.current?.abort()
    }
  }, [])

  // Sync URL navigation params ONLY when non-language URL parameters change (preserves edits & focus on ZH/EN toggle!)
  useLayoutEffect(() => {
    if (lastNavKeyRef.current === nonLangNavKey) return
    lastNavKeyRef.current = nonLangNavKey
    setMode(parseModeParam(rawModeParam, Boolean(routeProject)))
    setSelectedScenarioId(explicitScenarioParam)
    setSelectedVersionNum(explicitVersionParam)
    setSelectedCaseId(explicitCaseParam)
    setSelectedAgentKey(
      explicitAgentParam && explicitAgentVersionParam
        ? versionKey(explicitAgentParam, explicitAgentVersionParam)
        : '',
    )
  }, [
    nonLangNavKey,
    routeProject,
    rawModeParam,
    explicitScenarioParam,
    explicitVersionParam,
    explicitCaseParam,
    explicitAgentParam,
    explicitAgentVersionParam,
  ])

  const userId = session.isSuccess && session.data.user ? session.data.user.id : ''
  const isAuthenticated = Boolean(userId)
  const activeProject = routeProject
  const projectListed = Boolean(activeProject && access.items.some((item) => item.id === activeProject))
  const projectRejected = Boolean(activeProject && access.rejected.has(activeProject))
  const projectPermitted = Boolean(activeProject && visible && access.ready && projectListed && !projectRejected)
  useLayoutEffect(() => {
    if (projectPermitted) rememberResourcePicks?.({
      scenario: selectedScenarioId, version: selectedVersionNum, caseId: selectedCaseId, agentKey: selectedAgentKey,
    })
  }, [projectPermitted, rememberResourcePicks, selectedAgentKey, selectedCaseId, selectedScenarioId, selectedVersionNum])
  // Keep trial queries enabled while project is listed (not rejected) so periodic access recheck doesn't unmount query data
  const trialQueryEnabled = Boolean(mode === 'trial' && isAuthenticated && activeProject && projectListed && !projectRejected)

  // Project detail (agents, versions, environments)
  const projectDetailQuery = useQuery({
    ...projectQuery(activeProject),
    staleTime: 0,
    enabled: trialQueryEnabled,
  })

  // Scenarios list (project at queryKey[1] for automatic revocation cancel/remove)
  const scenariosQuery = useQuery({
    queryKey: ['b03-scenarios', activeProject] as const,
    queryFn: ({ signal }) => listScenarios(activeProject, signal),
    staleTime: 0,
    gcTime: 60_000,
    enabled: trialQueryEnabled,
  })

  const scenarios = scenariosQuery.data ?? []
  const scenarioDeepLinkInvalid = Boolean(
    ((params.has('scenario') || rawVersionParam !== null || params.has('case')) && !explicitScenarioParam) ||
    (explicitScenarioParam && scenariosQuery.isSuccess && !scenarios.some((s) => s.id === explicitScenarioParam)),
  )

  const effectiveScenarioId = useMemo(() => {
    if (scenarioDeepLinkInvalid) return ''
    if (explicitScenarioParam && scenarios.some((s) => s.id === explicitScenarioParam)) {
      return explicitScenarioParam
    }
    if (selectedScenarioId) return scenarios.some((s) => s.id === selectedScenarioId) ? selectedScenarioId : ''
    return scenarios[0]?.id ?? ''
  }, [scenarios, selectedScenarioId, explicitScenarioParam, scenarioDeepLinkInvalid])

  // Published versions for selected scenario
  const versionsQuery = useQuery({
    queryKey: ['b03-scenario-versions', activeProject, effectiveScenarioId] as const,
    queryFn: ({ signal }) => listScenarioVersions(activeProject, effectiveScenarioId, signal),
    staleTime: 0,
    gcTime: 60_000,
    enabled: trialQueryEnabled && Boolean(effectiveScenarioId),
  })

  const publishedVersions = useMemo(
    () => [...(versionsQuery.data ?? [])].sort((a, b) => b.version - a.version),
    [versionsQuery.data],
  )
  const versionDeepLinkInvalid = Boolean(
    !scenarioDeepLinkInvalid &&
      (invalidVersionSyntax || Boolean(explicitScenarioParam && rawVersionParam === null) ||
        (explicitVersionParam !== null &&
          versionsQuery.isSuccess &&
          !publishedVersions.some((v) => v.version === explicitVersionParam))),
  )

  const effectiveScenarioVersion = useMemo(() => {
    if (scenarioDeepLinkInvalid || versionDeepLinkInvalid) return null
    if (explicitVersionParam !== null && publishedVersions.some((v) => v.version === explicitVersionParam)) {
      return explicitVersionParam
    }
    if (selectedVersionNum !== null) return publishedVersions.some((v) => v.version === selectedVersionNum) ? selectedVersionNum : null
    return publishedVersions[0]?.version ?? null
  }, [publishedVersions, selectedVersionNum, explicitVersionParam, scenarioDeepLinkInvalid, versionDeepLinkInvalid])

  // Immutable published snapshot
  const snapshotQuery = useQuery({
    queryKey: ['b03-scenario-snapshot', activeProject, effectiveScenarioId, effectiveScenarioVersion] as const,
    queryFn: ({ signal }) =>
      readPublishedScenario(activeProject, effectiveScenarioId, effectiveScenarioVersion!, signal),
    staleTime: 0,
    gcTime: 60_000,
    enabled: trialQueryEnabled && Boolean(effectiveScenarioId) && effectiveScenarioVersion !== null,
  })

  const snapshotRecord = snapshotQuery.isSuccess ? snapshotQuery.data : undefined
  const snapshot = snapshotRecord?.snapshot
  const snapshotCases = snapshot?.cases ?? []
  const caseDeepLinkInvalid = Boolean(
    !scenarioDeepLinkInvalid &&
      !versionDeepLinkInvalid &&
      params.has('case') &&
      snapshotQuery.isSuccess &&
      !snapshotCases.some((c) => c.id === explicitCaseParam),
  )

  const effectiveCaseId = useMemo(() => {
    if (caseDeepLinkInvalid) return ''
    if (explicitCaseParam && snapshotCases.some((c) => c.id === explicitCaseParam)) return explicitCaseParam
    if (selectedCaseId) return snapshotCases.some((c) => c.id === selectedCaseId) ? selectedCaseId : ''
    return snapshotCases[0]?.id ?? ''
  }, [snapshotCases, selectedCaseId, explicitCaseParam, caseDeepLinkInvalid])
  const activeCase = snapshotCases.find((c) => c.id === effectiveCaseId) ?? null

  // Registered assistant versions & capabilities
  const projectDetail = projectDetailQuery.data
  const registeredVersions = projectDetail?.versions ?? []
  const versionLabels = useMemo(
    () => (projectDetail ? registeredVersionLabels(projectDetail) : new Map<string, string>()),
    [projectDetail],
  )
  const agentDeepLinkInvalid = Boolean(
    incompleteAgent ||
    (explicitAgentParam &&
      explicitAgentVersionParam &&
      projectDetailQuery.isSuccess &&
      !registeredVersions.some((v) => v.agent_id === explicitAgentParam && v.id === explicitAgentVersionParam)),
  )

  const effectiveAgentVersion = useMemo(() => {
    if (agentDeepLinkInvalid) return null
    if (explicitAgentParam && explicitAgentVersionParam) {
      return registeredVersions.find(v => v.agent_id === explicitAgentParam && v.id === explicitAgentVersionParam) ?? null
    }
    if (selectedAgentKey) {
      return registeredVersions.find((v) => versionKey(v.agent_id, v.id) === selectedAgentKey) ?? null
    }
    return registeredVersions.find((v) => v.local_run_available) ?? registeredVersions[0] ?? null
  }, [registeredVersions, selectedAgentKey, agentDeepLinkInvalid, explicitAgentParam, explicitAgentVersionParam])

  const connectionQuery = useQuery({
    ...versionConnectionQuery(
      activeProject,
      effectiveAgentVersion?.agent_id ?? '',
      effectiveAgentVersion?.id ?? '',
    ),
    enabled: trialQueryEnabled && Boolean(effectiveAgentVersion),
  })
  const usableConnection = connectionQuery.isSuccess && !connectionQuery.isFetching && effectiveAgentVersion &&
    matchesRegisteredConnection(connectionQuery.data, activeProject, effectiveAgentVersion) &&
    (!projectDetail?.member_role || projectDetail.member_role === connectionQuery.data.access.role)
    ? connectionQuery.data : undefined

  // Periodic/focus access recheck coordination:
  // Re-prove project list, project detail, AND current version connection on every refresh cycle;
  // pause quote & confirmation while in flight, and fail closed if ANY of the three errors!
  const lastFocusCountRef = useRef(access.focusCount)
  useLayoutEffect(() => {
    if (mode !== 'trial' || !activeProject) {
      wasAccessCheckingRef.current = false
      lastFocusCountRef.current = access.focusCount
      setPendingRoleRecheck(false)
      return
    }
    if (access.checking) {
      wasAccessCheckingRef.current = true
      setPendingRoleRecheck(true)
      return
    }
    const focusTriggered = access.focusCount !== lastFocusCountRef.current
    if (focusTriggered) lastFocusCountRef.current = access.focusCount
    if (wasAccessCheckingRef.current || focusTriggered) {
      wasAccessCheckingRef.current = false
      // The transfer check may still be pending after the project list settles.
      if (access.ready && projectListed && !projectRejected) {
        const seq = ++roleRecheckSeqRef.current
        setPendingRoleRecheck(true)
        const refetches: Promise<unknown>[] = [projectDetailQuery.refetch()]
        if (effectiveAgentVersion) refetches.push(connectionQuery.refetch())
        void Promise.allSettled(refetches).finally(() => {
          if (mountedRef.current && seq === roleRecheckSeqRef.current) {
            setPendingRoleRecheck(false)
          }
        })
      } else {
        setPendingRoleRecheck(false)
      }
    }
  }, [access.checking, access.focusCount, access.ready, projectListed, projectRejected, mode, activeProject, effectiveAgentVersion?.agent_id, effectiveAgentVersion?.id])

  const accessListFailed = Boolean(
    mode === 'trial' && activeProject && !projectRejected && !access.checking && Boolean(access.error),
  )
  const projectDetailFailed = Boolean(
    mode === 'trial' && trialQueryEnabled && !projectDetailQuery.isFetching && projectDetailQuery.isError,
  )
  const connectionFailed = Boolean(
    mode === 'trial' &&
      trialQueryEnabled &&
      Boolean(effectiveAgentVersion) &&
      !connectionQuery.isFetching &&
      (connectionQuery.isError || connectionQuery.isSuccess && !usableConnection),
  )
  const isAuthRefreshFailed = Boolean(accessListFailed || projectDetailFailed || connectionFailed)

  const isReverifyingAccess = Boolean(
    mode === 'trial' &&
      activeProject &&
      !projectRejected &&
      !isAuthRefreshFailed &&
      (access.checking ||
        pendingRoleRecheck ||
        (projectListed && !visible) ||
        connectionQuery.isFetching ||
        projectDetailQuery.isFetching),
  )
  const pauseCarriedView = fixedSetSelection && (isReverifyingAccess || isAuthRefreshFailed)

  useLayoutEffect(() => {
    onCarriedPreviewReady?.(visible && !pauseCarriedView)
    return () => onCarriedPreviewReady?.(false)
  }, [onCarriedPreviewReady, visible, pauseCarriedView])

  useLayoutEffect(() => {
    const focusKey = routeProject || '__standalone__'
    const heading = headingRef.current
    if (visible && !pauseCarriedView && heading && lastFocusedRouteRef.current !== focusKey) {
      lastFocusedRouteRef.current = focusKey
      heading.focus({ preventScroll: true })
    }
  }, [visible, pauseCarriedView, routeProject])

  // Current-round authority is ONLY proven when ALL THREE (project list, project detail, version connection)
  // succeeded in the current cycle with zero pending/fetching/error state (stale cached data cannot pass!).
  const authReverifiedSuccess = Boolean(
    mode === 'trial' &&
      projectPermitted &&
      !isReverifyingAccess &&
      !isAuthRefreshFailed &&
      projectDetailQuery.isSuccess &&
      Boolean(effectiveAgentVersion) &&
      connectionQuery.isSuccess &&
      Boolean(usableConnection),
  )

  // Candidate assessments & full manifest inspection (never pick first item blindly!)
  const assessmentsQuery = useQuery({
    queryKey: ['b03-assessments', activeProject] as const,
    queryFn: ({ signal }) => listAssessments(activeProject, signal),
    staleTime: 0,
    gcTime: 60_000,
    enabled: trialQueryEnabled,
  })

  const matchingSummaries = useMemo(() => {
    if (!effectiveAgentVersion || !snapshot) return []
    return filterAssessmentSummaries(assessmentsQuery.data ?? [], {
      agentId: effectiveAgentVersion.agent_id,
      versionId: effectiveAgentVersion.id,
      suiteId: snapshot.suite_id,
      suiteVersionId: snapshot.suite_version_id,
    })
  }, [assessmentsQuery.data, effectiveAgentVersion, snapshot])

  const summaryIdsKey = matchingSummaries.map((s) => s.id).sort().join(',')

  const candidateAssessmentsQuery = useQuery({
    queryKey: ['b03-assessment-details', activeProject, summaryIdsKey] as const,
    queryFn: async ({ signal }): Promise<FrozenAssessment[]> => {
      return Promise.all(matchingSummaries.map((s) => readAssessment(activeProject, s.id, signal)))
    },
    staleTime: 0,
    gcTime: 60_000,
    enabled: trialQueryEnabled && matchingSummaries.length > 0,
  })

  const activeCaseSourceExcerpt = useMemo(() => {
    if (!snapshot || !activeCase?.source) return null
    const src = activeCase.source
    return (
      snapshot.sources.find(
        (s) => s.source_id === src.source_id && s.version_id === src.version_id && s.page === src.page,
      ) ?? null
    )
  }, [snapshot, activeCase])

  const assessmentResolution = useMemo(() => {
    if (!effectiveAgentVersion || !snapshot || !activeCase || matchingSummaries.length === 0) {
      return { status: 'none' as const }
    }
    return resolveBoundAssessments(candidateAssessmentsQuery.data ?? [], {
      project: activeProject,
      agentId: effectiveAgentVersion.agent_id,
      versionId: effectiveAgentVersion.id,
      buildSha256: effectiveAgentVersion.build_sha256,
      environmentId: effectiveAgentVersion.environment_id,
      suiteId: snapshot.suite_id,
      suiteVersionId: snapshot.suite_version_id,
      ruleId: snapshot.rule.id,
      ruleVersionId: snapshot.rule.version_id,
      caseId: activeCase.id,
      caseSource: activeCase.source ?? null,
      caseSourceSha256: activeCaseSourceExcerpt?.sha256 ?? null,
    })
  }, [
    activeProject,
    effectiveAgentVersion,
    snapshot,
    activeCase,
    activeCaseSourceExcerpt,
    matchingSummaries.length,
    candidateAssessmentsQuery.data,
  ])

  const uniqueAssessment = assessmentResolution.status === 'unique' && snapshot && activeCase &&
    matchesPublishedAssessment(assessmentResolution.item, snapshot, activeCase.id) ? assessmentResolution.item : null

  const assessmentToolsQuery = useQuery({
    queryKey: ['b03-assessment-tools', activeProject, uniqueAssessment?.manifest.id ?? '', effectiveCaseId] as const,
    queryFn: ({ signal }) => listAssessmentTools(activeProject, uniqueAssessment!.manifest.id, effectiveCaseId, signal),
    staleTime: 0,
    gcTime: 60_000,
    enabled: trialQueryEnabled && Boolean(uniqueAssessment) && Boolean(effectiveCaseId),
  })

  const modelConnectionsQuery = useQuery({
    queryKey: ['b03-model-connections', activeProject, uniqueAssessment?.manifest.id ?? ''] as const,
    queryFn: async ({ signal }): Promise<FrozenModelConnection[]> => {
      const selections = await listModelConnections(activeProject, signal)
      return Promise.all(selections.map((sel) => readModelConnection(activeProject, sel.name, sel.version, signal)))
    },
    staleTime: 0,
    gcTime: 60_000,
    enabled: trialQueryEnabled && Boolean(uniqueAssessment),
  })

  const connectionResolution = useMemo(() => {
    if (!uniqueAssessment || !effectiveAgentVersion) return { status: 'none' as const }
    return resolveBoundModelConnections(modelConnectionsQuery.data ?? [], {
      project: activeProject,
      agentId: effectiveAgentVersion.agent_id,
      versionId: effectiveAgentVersion.id,
      buildSha256: effectiveAgentVersion.build_sha256,
      environmentId: effectiveAgentVersion.environment_id,
      sourceCommit: uniqueAssessment.manifest.version.source_commit,
    })
  }, [activeProject, uniqueAssessment, effectiveAgentVersion, modelConnectionsQuery.data])

  const materialResolution = useMemo(() => {
    if (!uniqueAssessment || !activeCase?.source) return { status: 'none' as const }
    return resolveBoundLookupMaterial(assessmentToolsQuery.data ?? [], {
      source_id: activeCase.source.source_id,
      version_id: activeCase.source.version_id,
      page: activeCase.source.page,
      sha256: activeCaseSourceExcerpt?.sha256 ?? null,
    })
  }, [uniqueAssessment, activeCase, activeCaseSourceExcerpt, assessmentToolsQuery.data])

  const bindingQueriesLoading = Boolean(
    trialQueryEnabled &&
      (assessmentsQuery.isPending ||
        (matchingSummaries.length > 0 && candidateAssessmentsQuery.isPending) ||
        (Boolean(uniqueAssessment) && (assessmentToolsQuery.isPending || modelConnectionsQuery.isPending))),
  )

  const serverBinding = useMemo(() => {
    if (bindingQueriesLoading) return { status: 'loading' as const }
    if (assessmentResolution.status === 'ambiguous') {
      return {
        status: 'ambiguous' as const,
        reason: t(
          `有 ${assessmentResolution.count} 份适用的冻结计划，无法唯一选择。服务端核价与确认已停用，仍可编辑本地摘要。`,
          `${assessmentResolution.count} frozen plans match. A single plan cannot be selected. Server quoting and confirmation are blocked. You can continue editing the local summary.`,
        ),
      }
    }
    const conflictingCandidate = candidateAssessmentsQuery.data?.some(plan =>
      plan.manifest.scenarios.some(item => item.case.id === activeCase?.id))
    if (assessmentsQuery.isError || candidateAssessmentsQuery.isError ||
      (assessmentResolution.status === 'unique' || conflictingCandidate) && !uniqueAssessment) {
      return {
        status: 'incomplete' as const,
        blocksConfirmation: true,
        reason: t('无法确认冻结计划与所选发布版本的题目、检查项或资料一致。请重新选择可核对的方案。',
          'Could not verify that the frozen plan matches this published case, its checks and sources. Select a verifiable plan.'),
      }
    }
    if (assessmentResolution.status === 'none') {
      return { status: 'none' as const }
    }
    if (connectionResolution.status === 'ambiguous') {
      return {
        status: 'ambiguous' as const,
        reason: t(
          `存在 ${connectionResolution.count} 份同构建与环境的模型连接，无法自动唯一确定；已停用服务端核价与确认。`,
          `${connectionResolution.count} model connections match this build and environment. Server quoting and confirmation are blocked.`,
        ),
      }
    }
    if (materialResolution.status === 'ambiguous') {
      return {
        status: 'ambiguous' as const,
        reason: t(
          `存在 ${materialResolution.count} 份匹配资料，无法唯一确定检索材料；已停用服务端核价与确认。`,
          `${materialResolution.count} lookup materials match this source. Server quoting and confirmation are blocked.`,
        ),
      }
    }
    if (connectionResolution.status === 'unique' && materialResolution.status === 'unique') {
      return {
        status: 'unique' as const,
        assessment: assessmentResolution.item,
        connection: connectionResolution.item,
        tool: materialResolution.item.tool,
        material: materialResolution.item.material,
      }
    }
    return {
      status: 'incomplete' as const,
      blocksConfirmation: false,
      reason: t(
        '已找到唯一冻结计划，但缺少同构建/环境的可用模型连接或对应出处检索材料，暂无法执行服务端只读核价。',
        'A unique frozen plan exists, but no matching model connection or lookup material for this source was found for server quoting.',
      ),
    }
  }, [bindingQueriesLoading, assessmentResolution, connectionResolution, materialResolution, activeCase?.id,
    assessmentsQuery.isError, candidateAssessmentsQuery.data, candidateAssessmentsQuery.isError, uniqueAssessment, t])

  // Trigger access recheck if any project-scoped query returns 401/403/404
  useEffect(() => {
    const errors = [
      projectDetailQuery.error,
      scenariosQuery.error,
      versionsQuery.error,
      snapshotQuery.error,
      connectionQuery.error,
      assessmentsQuery.error,
      candidateAssessmentsQuery.error,
    ]
    if (errors.some(isAccessDenied)) recheckAccess()
  }, [
    projectDetailQuery.error,
    scenariosQuery.error,
    versionsQuery.error,
    snapshotQuery.error,
    connectionQuery.error,
    assessmentsQuery.error,
    candidateAssessmentsQuery.error,
    recheckAccess,
  ])

  // Clear preview & confirmation immediately on revocation or user change
  useEffect(() => {
    if (projectRejected || (activeProject && !isAuthenticated)) {
      previewAbortRef.current?.abort()
      previewAbortRef.current = null
      previewSeqRef.current += 1
      setServerPreviewState({ status: 'idle' })
      setConfirmationState({ status: 'idle' })
    }
  }, [projectRejected, activeProject, isAuthenticated])

  // Abort & clear serverPreview ONLY on substantive selection/identity change (NOT transient periodic access recheck!)
  const uniqueBindingKey =
    serverBinding.status === 'unique'
      ? [
          serverBinding.assessment.manifest.id,
          serverBinding.assessment.manifest_sha256,
          serverBinding.connection.sha256,
          serverBinding.material.sha256,
        ].join(':')
      : serverBinding.status

  const serverPreviewDepsKey = [
    userId,
    activeProject,
    mode,
    effectiveScenarioId,
    effectiveScenarioVersion ?? '',
    snapshotRecord?.snapshot_sha256 ?? '',
    effectiveCaseId,
    effectiveAgentVersion?.agent_id ?? '',
    effectiveAgentVersion?.id ?? '',
    effectiveAgentVersion?.build_sha256 ?? '',
    effectiveAgentVersion?.environment_id ?? '',
    uniqueBindingKey,
  ].join('|')

  const prevServerDepsRef = useRef(serverPreviewDepsKey)
  useEffect(() => {
    if (prevServerDepsRef.current === serverPreviewDepsKey) return
    prevServerDepsRef.current = serverPreviewDepsKey
    previewAbortRef.current?.abort()
    previewAbortRef.current = null
    previewSeqRef.current += 1
    setServerPreviewState({ status: 'idle' })
  }, [serverPreviewDepsKey])

  // Mode switch with liquid direction
  function switchMode(next: EvaluationMode) {
    if (fixedSetSelection || next === mode) return
    setMode(next)
    setRevealSources(false)
  }

  function handleMethodKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    if (fixedSetSelection) return
    if (
      event.key !== 'ArrowLeft' &&
      event.key !== 'ArrowRight' &&
      event.key !== 'ArrowUp' &&
      event.key !== 'ArrowDown'
    ) {
      return
    }
    event.preventDefault()
    const currentIndex = MODES.indexOf(mode)
    const delta = event.key === 'ArrowLeft' || event.key === 'ArrowUp' ? -1 : 1
    const nextIndex = (currentIndex + delta + MODES.length) % MODES.length
    switchMode(MODES[nextIndex])
    const items = event.currentTarget.querySelectorAll<HTMLButtonElement>('[role="radio"]')
    items[nextIndex]?.focus()
  }

  function changeDeepLink(values: Record<string, string | null>) {
    const nextParams = new URLSearchParams(location.search)
    const changesPlan = 'scenario' in values || 'version' in values || 'case' in values
    if (changesPlan && !params.has('agent') && !params.has('agentVersion') && selectedAgentKey && effectiveAgentVersion) {
      nextParams.set('agent', effectiveAgentVersion.agent_id)
      nextParams.set('agentVersion', effectiveAgentVersion.id)
    }
    for (const [name, value] of Object.entries(values)) {
      if (value === null) nextParams.delete(name)
      else nextParams.set(name, value)
    }
    void navigate({ pathname: location.pathname, search: nextParams.toString() }, { replace: true, state: location.state })
  }

  // Deep-link invalid summary
  const invalidDeepLinkMessage = useMemo(() => {
    if (mode !== 'trial' || !projectPermitted) return null
    if (scenarioDeepLinkInvalid) {
      return t(
        `深链指定的评测方案（${explicitScenarioParam}）不存在或不属于当前项目，未自动替换，请重新选择。`,
        `The linked plan (${explicitScenarioParam}) was not found in this project. It was not replaced automatically; choose an available plan.`,
      )
    }
    if (versionDeepLinkInvalid) {
      if (rawVersionParam === null) {
        return versionsQuery.isSuccess && publishedVersions.length > 0
          ? t('请选择明确的发布版本。', 'Select a specific published version.')
          : null
      }
      return t(
        `深链指定的发布版本（${rawVersionParam}）不存在，未自动回退到其他版本，请重新选择。`,
        `The linked published version (${rawVersionParam}) was not found. It was not replaced automatically; choose an available version.`,
      )
    }
    if (caseDeepLinkInvalid) {
      if (rawCaseParam === '') return t('请选择本次试跑题目。', 'Select the case for this trial.')
      return t(
        `深链指定的题目（${explicitCaseParam}）不在当前发布版本中，未自动替换，请重新选择。`,
        `The linked case (${explicitCaseParam}) is not in this published version; choose an available case.`,
      )
    }
    if (agentDeepLinkInvalid) {
      if (incompleteAgent) return t('深链缺少完整的助手和版本标识，请重新选择。', 'The link needs both assistant and version identifiers. Select a version.')
      return t(
        `深链指定的助手版本（${explicitAgentParam}/${explicitAgentVersionParam}）未登记于当前项目，未自动替换，请重新选择。`,
        `The linked assistant version (${explicitAgentParam}/${explicitAgentVersionParam}) is not registered in this project; choose an available version.`,
      )
    }
    return null
  }, [
    mode,
    projectPermitted,
    scenarioDeepLinkInvalid,
    explicitScenarioParam,
    versionDeepLinkInvalid,
    rawVersionParam,
    versionsQuery.isSuccess,
    publishedVersions.length,
    caseDeepLinkInvalid,
    explicitCaseParam,
    rawCaseParam,
    agentDeepLinkInvalid,
    incompleteAgent,
    explicitAgentParam,
    explicitAgentVersionParam,
    t,
  ])

  // Derived goal, parsed import, parsed budgets
  const defaultGoal =
    mode === 'trial'
      ? snapshot?.goal || t('核对已发布方案与助手试跑条件', 'Verify published plan and assistant conditions')
      : mode === 'import'
        ? t('本地预检导入的财报问答记录', 'Locally verify an imported financial Q&A record')
        : defaultLocalCheckDraft(english, localCase).goal
  const effectiveGoal = goalOverride ?? defaultGoal
  const importParsed = useMemo(() => parseImportedLocalRecord(importText), [importText])
  const checkCase = mode === 'import' && importParsed.ok ? importParsed.record.caseId : localCase
  const checkReference = SAMPLE_FIRST_REPORT[checkCase]
  const parsedCalls = useMemo(() => parseCallLimit(maxCallsInput), [maxCallsInput])
  const parsedBudget = useMemo(() => parseBudgetCapCents(maxBudgetInput), [maxBudgetInput])

  // Capabilities split (real facts)
  const connectionData = usableConnection
  const evidenceSplit = useMemo(
    () => summarizeAssistantEvidence(connectionData?.capabilities.items),
    [connectionData],
  )

  const connScopeKey = [
    userId,
    activeProject,
    effectiveAgentVersion?.agent_id ?? '',
    effectiveAgentVersion?.id ?? '',
  ].join('|')

  // Fresh, scope-aligned version connection read (independent of whether projectDetailQuery failed in the same round!).
  // Never treats cached data from an errored fetch or another principal/project/agent/version as a new read.
  const freshConnectionMatchesScope = Boolean(
    mode === 'trial' &&
      userId &&
      activeProject &&
      effectiveAgentVersion &&
      !projectRejected &&
      connectionQuery.isSuccess &&
      !connectionQuery.isFetching &&
      connectionData &&
      connectionQuery.dataUpdatedAt > 0 &&
      connectionData.registration.project_id === activeProject &&
      connectionData.registration.agent_id === effectiveAgentVersion.agent_id &&
      connectionData.registration.version_id === effectiveAgentVersion.id,
  )

  const observedConnectionAuthorityKey =
    freshConnectionMatchesScope && connectionData
      ? [
          userId,
          activeProject,
          connectionData.registration.agent_id,
          connectionData.registration.version_id,
          connectionData.access.role,
          String(connectionData.access.can_run_local_smoke),
          connectionData.registration.entry_kind,
          connectionData.registration.build_sha256,
          connectionData.registration.environment_id,
        ].join('|')
      : ''

  // Unlocking quote display & actions strictly requires ALL current-round auth checks to succeed!
  const settledAuthorityKey =
    authReverifiedSuccess && observedConnectionAuthorityKey ? observedConnectionAuthorityKey : ''

  const liveAuthorityKeyRef = useRef(settledAuthorityKey)
  const isReverifyingAccessRef = useRef(isReverifyingAccess)
  const liveAuthReverifiedRef = useRef(authReverifiedSuccess)
  const lastConnScopeRef = useRef(connScopeKey)
  const lastConsumedConnAtRef = useRef(0)
  const lastObservedAuthorityRef = useRef('')

  useLayoutEffect(() => {
    liveAuthorityKeyRef.current = settledAuthorityKey
    isReverifyingAccessRef.current = isReverifyingAccess
    liveAuthReverifiedRef.current = authReverifiedSuccess
  }, [settledAuthorityKey, isReverifyingAccess, authReverifiedSuccess])

  // Reset observation baselines strictly when principal / project / agent / version scope changes
  useLayoutEffect(() => {
    if (lastConnScopeRef.current === connScopeKey) return
    lastConnScopeRef.current = connScopeKey
    lastConsumedConnAtRef.current = 0
    lastObservedAuthorityRef.current = ''
  }, [connScopeKey])

  // Abort any in-flight preview request the moment access re-verification starts OR fails!
  useLayoutEffect(() => {
    if (!isReverifyingAccess && !isAuthRefreshFailed) return
    if (fixedSetSelection && isAuthRefreshFailed && serverPreviewState.status === 'ready') {
      setServerPreviewState({ status: 'stale_role', previousPlanSha256: serverPreviewState.preview.plan_sha256 })
      return
    }
    if (serverPreviewState.status !== 'loading') return
    previewAbortRef.current?.abort()
    previewAbortRef.current = null
    previewSeqRef.current += 1
    setServerPreviewState({
      status: 'stale_role',
      previousPlanSha256: serverPreviewState.previousPlanSha256,
    })
  }, [fixedSetSelection, isReverifyingAccess, isAuthRefreshFailed, serverPreviewState])

  // ONE-WAY IMMEDIATE RETIREMENT on any fresh reliable role/capability/build change from version connection —
  // even when projectDetailQuery failed (503) or is still pending in the same refresh round!
  useLayoutEffect(() => {
    if (mode !== 'trial' || !freshConnectionMatchesScope || !observedConnectionAuthorityKey) return
    const updatedAt = connectionQuery.dataUpdatedAt
    const prev = lastObservedAuthorityRef.current
    if (updatedAt < lastConsumedConnAtRef.current) return
    if (updatedAt === lastConsumedConnAtRef.current && prev === observedConnectionAuthorityKey) return
    lastConsumedConnAtRef.current = updatedAt

    if (!prev) {
      lastObservedAuthorityRef.current = observedConnectionAuthorityKey
      return
    }
    if (prev === observedConnectionAuthorityKey) return
    lastObservedAuthorityRef.current = observedConnectionAuthorityKey
    previewAbortRef.current?.abort()
    previewAbortRef.current = null
    previewSeqRef.current += 1
    setServerPreviewState((cur) => {
      if (cur.status === 'ready') {
        return { status: 'stale_role', previousPlanSha256: cur.preview.plan_sha256 }
      }
      if (cur.status === 'loading') {
        return { status: 'stale_role', previousPlanSha256: cur.previousPlanSha256 }
      }
      return cur
    })
    setConfirmationState((cur) =>
      cur.status === 'confirmed' ? { status: 'invalidated', reason: 'access_changed' } : cur,
    )
  }, [mode, freshConnectionMatchesScope, observedConnectionAuthorityKey, connectionQuery.dataUpdatedAt])

  // Active server quote is strictly hidden unless current-round project/detail/connection auth succeeded AND matches authorityKey!
  const activeServerPreview =
    authReverifiedSuccess &&
    serverPreviewState.status === 'ready' &&
    Boolean(settledAuthorityKey) &&
    serverPreviewState.authorityKey === settledAuthorityKey
      ? serverPreviewState.preview
      : null

  const budgetEvaluation = useMemo(() => {
    if (!activeServerPreview) return null
    const result = evaluateBudgetAgainstPreview(
      parsedBudget.ok ? parsedBudget.cents : 0,
      currency,
      activeServerPreview.plan.pricing,
      activeServerPreview.plan.budget.currency,
    )
    return parsedBudget.ok || (!result.ok && result.reason === 'quote_currency_mismatch') ? result : null
  }, [activeServerPreview, parsedBudget, currency])

  const quoteAmounts = budgetEvaluation && (budgetEvaluation.ok || budgetEvaluation.reason !== 'quote_currency_mismatch')
    ? budgetEvaluation : null
  const quoteCurrencyIssue = budgetEvaluation && !budgetEvaluation.ok && budgetEvaluation.reason === 'quote_currency_mismatch'
    ? t(`报价费用币种为 ${budgetEvaluation.chargeCurrencies.join('、')}，计划币种为 ${budgetEvaluation.planCurrency}。无法合并报价或确认，请重新核对报价。`,
      `Quote charges use ${budgetEvaluation.chargeCurrencies.join(', ')}. The plan uses ${budgetEvaluation.planCurrency}. These amounts cannot be combined or confirmed. Verify the quote again.`)
    : null

  // Explicit read-only server preview handler with strict response validation + immediate confirmation invalidation
  async function handleVerifyServerPreview() {
    if (
      serverBinding.status !== 'unique' ||
      !effectiveAgentVersion ||
      !snapshot ||
      !authReverifiedSuccess ||
      !settledAuthorityKey ||
      !access.canReadProjectNow(activeProject)
    ) {
      return
    }
    previewAbortRef.current?.abort()
    const controller = new AbortController()
    previewAbortRef.current = controller
    const seq = ++previewSeqRef.current
    const requestId = createPreviewRequestId()
    const sentAuthorityKey = settledAuthorityKey
    const previousPlanSha256 =
      serverPreviewState.status === 'ready'
        ? serverPreviewState.preview.plan_sha256
        : serverPreviewState.status === 'error' ||
            serverPreviewState.status === 'mismatch' ||
            serverPreviewState.status === 'malformed' ||
            serverPreviewState.status === 'stale_role'
          ? serverPreviewState.previousPlanSha256
          : null

    // Starting a re-quote immediately invalidates any active confirmation and retires the old active quote!
    setConfirmationState((prev) =>
      prev.status === 'confirmed' ? { status: 'invalidated', reason: 'repricing' } : prev,
    )
    setServerPreviewState({ status: 'loading', previousPlanSha256 })

    try {
      const result: unknown = await previewTrialBatch(
        activeProject,
        serverBinding.assessment.manifest.id,
        {
          id: requestId,
          case_id: effectiveCaseId,
          mode: 'independent',
          planned: 1,
          max_retries: 0,
          controls: [],
          execution: {
            connection: {
              name: serverBinding.connection.snapshot.name,
              version: serverBinding.connection.snapshot.version,
            },
            lookup: {
              business_date: serverBinding.tool.expected_business_date,
              source: {
                source_id: serverBinding.material.source_id,
                version_id: serverBinding.material.version_id,
                page: serverBinding.material.page,
              },
            },
            apply_marker: false,
          },
        },
        controller.signal,
      )
      if (
        seq !== previewSeqRef.current ||
        controller.signal.aborted ||
        projectRejected ||
        isReverifyingAccessRef.current ||
        !liveAuthReverifiedRef.current ||
        !liveAuthorityKeyRef.current ||
        liveAuthorityKeyRef.current !== sentAuthorityKey
      ) {
        return
      }

      const validation = validateServerPreviewResponse(result, {
        requestId,
        requestMode: 'independent',
        planned: 1,
        maxRetries: 0,
        applyMarker: false,
        project: activeProject,
        assessmentId: serverBinding.assessment.manifest.id,
        manifestSha256: serverBinding.assessment.manifest_sha256,
        agentId: effectiveAgentVersion.agent_id,
        versionId: effectiveAgentVersion.id,
        buildSha256: effectiveAgentVersion.build_sha256,
        environmentId: effectiveAgentVersion.environment_id,
        caseId: effectiveCaseId,
        connectionName: serverBinding.connection.snapshot.name,
        connectionVersion: serverBinding.connection.snapshot.version,
        connectionSha256: serverBinding.connection.sha256,
        lookupBusinessDate: serverBinding.tool.expected_business_date,
        sourceId: serverBinding.material.source_id,
        sourceVersionId: serverBinding.material.version_id,
        sourcePage: serverBinding.material.page,
        sourceSha256: serverBinding.material.sha256,
      })

      if (!validation.ok) {
        if (validation.kind === 'malformed') {
          setServerPreviewState({
            status: 'malformed',
            previousPlanSha256,
          })
          return
        }
        setServerPreviewState({
          status: 'mismatch',
          mismatches: validation.mismatches,
          previousPlanSha256,
        })
        return
      }
      setServerPreviewState({
        status: 'ready',
        preview: result as ExecutionPreview,
        authorityKey: sentAuthorityKey,
      })
    } catch (error) {
      if (
        seq !== previewSeqRef.current ||
        controller.signal.aborted ||
        isReverifyingAccessRef.current ||
        liveAuthorityKeyRef.current !== sentAuthorityKey
      ) {
        return
      }
      if (isAccessDenied(error)) {
        recheckAccess()
        setServerPreviewState({
          status: 'error',
          message: t(
            '项目权限已变更或记录不存在，服务端只读预览已中止。',
            'Access changed or record missing; read-only server preview stopped.',
          ),
          previousPlanSha256,
        })
        return
      }
      setServerPreviewState({
        status: 'error',
        message: sanitizePreviewErrorMessage(error, english),
        previousPlanSha256,
      })
    }
  }

  // Trial blockers (honest, granular, strict)
  const trialBlocker = useMemo((): string | null => {
    if (mode !== 'trial') return null
    if (!isAuthenticated) {
      return t(
        '调用助手需先登录并选择已授权项目；也可先使用免登录本地检查。',
        'Sign in and select an authorized project to try an assistant, or use local check without login.',
      )
    }
    if (!activeProject) {
      return access.items.length === 0
        ? t(
            '当前账号暂无已授权项目，无法调用项目助手；仍可使用检查已有回答。',
            'No authorized projects yet; you can still check an existing answer.',
          )
        : t('请先选择一个已授权项目。', 'Select an authorized project first.')
    }
    if (projectRejected || (!access.checking && !projectListed)) {
      return t('项目不存在或无权访问。', 'Project not found or access denied.')
    }
    if (invalidDeepLinkMessage) {
      return invalidDeepLinkMessage
    }
    if (isAuthRefreshFailed) {
      return t(
        '项目列表、项目详情或版本权限核对失败，已暂停当前报价并作废原确认；当前输入已保留，请先重试读取。',
        'Project list, project detail, or version permission check failed; active quote is suspended and prior confirmation invalidated. Your input is preserved—retry loading.',
      )
    }
    if (
      scenariosQuery.isError ||
      versionsQuery.isError ||
      snapshotQuery.isError
    ) {
      return t('部分项目只读数据加载失败，请先重试读取。', 'Some project read-only data failed to load. Retry before confirming.')
    }
    if (
      projectDetailQuery.isPending ||
      scenariosQuery.isPending ||
      (Boolean(effectiveScenarioId) && versionsQuery.isPending) ||
      (effectiveScenarioVersion !== null && snapshotQuery.isPending) ||
      (Boolean(effectiveAgentVersion) && connectionQuery.isPending) ||
      bindingQueriesLoading
    ) {
      return t('正在读取已发布方案与助手能力，请稍候…', 'Loading published plan and assistant capabilities…')
    }
    if (scenarios.length === 0) {
      return t('当前项目暂无评测方案，请先在场景库发布版本。', 'No evaluation plans in this project yet. Publish one in Scenarios first.')
    }
    if (publishedVersions.length === 0 || !snapshot) {
      return t(
        '当前选中的方案仅为未发布草稿，不可用于调用助手预览，请先在场景库发布版本。',
        'This plan is an unpublished draft and cannot be used for assistant preview. Publish a version first.',
      )
    }
    if (!activeCase) {
      return t('当前发布版本未包含可执行题目。', 'The selected published version has no available case.')
    }
    if (!effectiveAgentVersion || !connectionData) {
      return t('当前项目尚未登记可用助手版本，请先在助手管理核对。', 'No registered assistant version in this project. Check Manage agents first.')
    }
    if (connectionData.access.role === 'readonly' || !connectionData.access.can_run_local_smoke) {
      return connectionData.access.role === 'readonly'
        ? t('当前身份为只读成员，无运行权限，无法确认调用助手条件。', 'Your role is read-only; you cannot confirm assistant execution conditions.')
        : t(
            connectionData.registration.mode === 'historical'
              ? '当前版本仅用于历史导入核对，无法确认本机试跑条件。'
              : '当前助手版本暂不支持本机试跑（仅登记或外部入口），无法确认试跑条件。',
            connectionData.registration.mode === 'historical'
              ? 'This version is for historical import review. Local smoke execution is unavailable.'
              : 'This assistant version does not support local smoke execution; cannot confirm.',
          )
    }
    if (serverBinding.status === 'ambiguous' || serverBinding.status === 'incomplete' && serverBinding.blocksConfirmation) {
      return serverBinding.reason
    }
    if (serverPreviewState.status === 'loading') {
      return t('正在核对服务端只读报价，完成前不可确认。', 'Fetching read-only server quote; wait before confirming.')
    }
    if (serverPreviewState.status === 'stale_role') {
      return t(
        '成员权限曾发生变化，此前服务端报价已作废；请重新点击「重新核对服务端预览」后再确认。',
        'Member permissions changed; the previous server quote was retired. Click "Re-verify server preview" before confirming.',
      )
    }
    if (serverPreviewState.status === 'error') {
      return t('服务端只读核价失败，当前不能确认；请重新核对或调整条件。', 'Server quote failed; retry or change conditions before confirming.')
    }
    if (serverPreviewState.status === 'mismatch') {
      return t('服务端预览响应绑定不符，已拒绝展示并阻止确认。', 'Server preview response binding mismatch; rejected and confirmation blocked.')
    }
    if (serverPreviewState.status === 'malformed') {
      return t(
        '服务端预览响应结构、金额或预留存在矛盾或异常，已拒绝展示并阻止确认；请重试核对。',
        'Server preview returned an incomplete structure or inconsistent amount/reserve; rejected and confirmation blocked. Retry verification.',
      )
    }
    if (!parsedCalls.ok || parsedCalls.calls <= 0) {
      return t('调用次数上限不足或格式无效（需填写至少 1 次的整数）。', 'Call cap must be an integer of at least 1.')
    }
    if (!parsedBudget.ok || parsedBudget.cents <= 0) {
      return t('费用预算上限不足或格式无效（需填写大于 0 的金额，最多两位小数）。', 'Budget cap must be greater than 0 (up to 2 decimal places).')
    }
    if (budgetEvaluation && !budgetEvaluation.ok) {
      if (budgetEvaluation.reason === 'quote_currency_mismatch') return quoteCurrencyIssue
      if (budgetEvaluation.reason === 'incoherent_reserve') {
        return t(
          '服务端报价存在已知费项预留低于估算金额的矛盾，已拒绝该报价并阻止确认；请重试核对。',
          'Server quote has a known fee whose reserve is below its amount; rejected and confirmation blocked. Retry verification.',
        )
      }
      if (budgetEvaluation.reason === 'currency_mismatch') {
        return t(
          `本地设定币种（${budgetEvaluation.userCurrency}）与服务端报价币种（${budgetEvaluation.quoteCurrency}）不一致，当前无换算契约，已阻止确认；请切换为 ${budgetEvaluation.quoteCurrency}。`,
          `Local cap currency (${budgetEvaluation.userCurrency}) does not match server quote currency (${budgetEvaluation.quoteCurrency}). No FX conversion exists; switch to ${budgetEvaluation.quoteCurrency}.`,
        )
      }
      return t(
        `本地设定费用上限（${formatCentsAmount(parsedBudget.cents, currency)}）低于服务端总预留（${formatMicrosAmount(budgetEvaluation.reserveTotalMicros, budgetEvaluation.quoteCurrency)}），请调高上限后再确认。`,
        `Local budget cap (${formatCentsAmount(parsedBudget.cents, currency)}) is below the server total reserve (${formatMicrosAmount(budgetEvaluation.reserveTotalMicros, budgetEvaluation.quoteCurrency)}). Raise the cap before confirming.`,
      )
    }
    return null
  }, [
    mode,
    isAuthenticated,
    activeProject,
    access.items.length,
    access.checking,
    projectListed,
    projectRejected,
    invalidDeepLinkMessage,
    isAuthRefreshFailed,
    projectDetailQuery.isPending,
    scenariosQuery.isError,
    scenariosQuery.isPending,
    versionsQuery.isError,
    versionsQuery.isPending,
    snapshotQuery.isError,
    snapshotQuery.isPending,
    connectionQuery.isPending,
    bindingQueriesLoading,
    scenarios.length,
    effectiveScenarioId,
    publishedVersions.length,
    effectiveScenarioVersion,
    snapshot,
    activeCase,
    effectiveAgentVersion,
    connectionData,
    serverBinding,
    serverPreviewState.status,
    parsedCalls,
    parsedBudget,
    budgetEvaluation,
    quoteCurrencyIssue,
    currency,
    t,
  ])

  // Fingerprint of ALL confirmed conditions
  const currentFingerprint = useMemo(
    () =>
      computePreviewFingerprint({
        userId,
        project: activeProject,
        mode,
        goal: effectiveGoal,
        scenarioId: effectiveScenarioId,
        scenarioVersion: effectiveScenarioVersion,
        snapshotSha256: snapshotRecord?.snapshot_sha256 ?? '',
        caseId: effectiveCaseId,
        agentId: effectiveAgentVersion?.agent_id ?? '',
        agentVersionId: effectiveAgentVersion?.id ?? '',
        buildSha256: effectiveAgentVersion?.build_sha256 ?? '',
        memberRole: connectionData?.access.role ?? '',
        canRunLocalSmoke: connectionData?.access.can_run_local_smoke ?? false,
        registrationKind: connectionData?.registration.entry_kind ?? '',
        maxCalls: parsedCalls.ok ? parsedCalls.calls : null,
        maxCostCents: parsedBudget.ok ? parsedBudget.cents : null,
        currency,
        serverPlanSha256: activeServerPreview?.plan_sha256 ?? '',
      }),
    [
      userId,
      activeProject,
      mode,
      effectiveGoal,
      effectiveScenarioId,
      effectiveScenarioVersion,
      snapshotRecord?.snapshot_sha256,
      effectiveCaseId,
      effectiveAgentVersion?.agent_id,
      effectiveAgentVersion?.id,
      effectiveAgentVersion?.build_sha256,
      connectionData?.access.role,
      connectionData?.access.can_run_local_smoke,
      connectionData?.registration.entry_kind,
      parsedCalls,
      parsedBudget,
      currency,
      activeServerPreview?.plan_sha256,
    ],
  )

  // ONE-SHOT PERMANENT INVALIDATION:
  // Once ANY condition changes (or mode switches or role downgrades), transition confirmed -> invalidated permanently!
  // Changing the value back NEVER resurrects confirmation!
  useLayoutEffect(() => {
    if (confirmationState.status !== 'confirmed') return
    if (isReverifyingAccess) return
    if (
      mode !== 'trial' ||
      trialBlocker !== null ||
      confirmationState.receipt.fingerprint !== currentFingerprint
    ) {
      setConfirmationState({
        status: 'invalidated',
        reason: mode !== 'trial' ? 'condition_changed' : 'condition_changed',
      })
    }
  }, [confirmationState, isReverifyingAccess, mode, trialBlocker, currentFingerprint])

  const showConfirmedReceipt = Boolean(
    confirmationState.status === 'confirmed' &&
      authReverifiedSuccess &&
      !isReverifyingAccess &&
      !isAuthRefreshFailed &&
      mode === 'trial' &&
      !trialBlocker &&
      confirmationState.receipt.fingerprint === currentFingerprint,
  )

  const showInvalidatedNotice = Boolean(
    mode === 'trial' &&
      (confirmationState.status === 'invalidated' ||
        (confirmationState.status === 'confirmed' &&
          !isReverifyingAccess &&
          (isAuthRefreshFailed || trialBlocker !== null || confirmationState.receipt.fingerprint !== currentFingerprint))),
  )

  const importToProject = mode === 'import' && importDestination === 'project'
  const localReady = Boolean(effectiveGoal.trim() && localDraft.answer.trim())
  const importReady = Boolean(effectiveGoal.trim() && importParsed.ok)
  const trialConfirmReady = Boolean(
    mode === 'trial' && effectiveGoal.trim() && authReverifiedSuccess && !trialBlocker && !isReverifyingAccess && !isAuthRefreshFailed,
  )

  function handleFormSubmit(event: FormEvent) {
    event.preventDefault()
    if (mode === 'trial' || importToProject) return
    if (mode === 'local') {
      if (!localReady) return
      onSubmitLocalCheck({
        caseId: localCase,
        goal: effectiveGoal.trim(),
        answer: localDraft.answer.trim(),
        page: localDraft.page,
        excerpt: localDraft.page === 0 ? false : localDraft.excerpt,
      }, { mode: 'local' })
      return
    }
    if (!importReady || !importParsed.ok) return
    onSubmitLocalCheck({
      caseId: importParsed.record.caseId,
      goal: effectiveGoal.trim(),
      answer: importParsed.record.answer,
      page: importParsed.record.page,
      excerpt: importParsed.record.excerpt,
    }, { mode: 'import', importText })
  }

  function handleConfirmTrialPreview() {
    if (!trialConfirmReady || !access.canReadProjectNow(activeProject) || !snapshot || !activeCase || !effectiveAgentVersion) return
    const assistantLabel =
      versionLabels.get(versionKey(effectiveAgentVersion.agent_id, effectiveAgentVersion.id)) ??
      `${effectiveAgentVersion.agent_id} / ${effectiveAgentVersion.id}`
    setConfirmationState({
      status: 'confirmed',
      receipt: {
        fingerprint: currentFingerprint,
        shortFingerprint: stableShortHash(currentFingerprint),
        project: activeProject,
        scenarioLabel: `${snapshot.name} v${effectiveScenarioVersion}`,
        assistantLabel,
        caseLabel: activeCase.id,
        serverPlanSha256: activeServerPreview?.plan_sha256 ?? '',
      },
    })
  }

  function handleRetryAllTrialQueries() {
    recheckAccess()
    void projectDetailQuery.refetch()
    void scenariosQuery.refetch()
    if (effectiveScenarioId) void versionsQuery.refetch()
    if (effectiveScenarioId && effectiveScenarioVersion !== null) void snapshotQuery.refetch()
    if (effectiveAgentVersion) void connectionQuery.refetch()
    void assessmentsQuery.refetch()
  }

  // Current-case rules & per-check reference evidence (N-01: exact legacy single-criterion + per-check source)
  const resolvedCaseCriteria = useMemo(() => {
    if (mode !== 'trial' || !snapshot || !activeCase) return []
    return buildCasePreviewCriteria(activeCase, snapshot.rule.criteria, snapshot.sources)
  }, [mode, snapshot, activeCase])

  const additionalCheckSources = useMemo(() => {
    if (mode !== 'trial' || !activeCase) return []
    return collectAdditionalCheckSources(activeCase.source ?? null, resolvedCaseCriteria)
  }, [mode, activeCase, resolvedCaseCriteria])

  const previewRules = useMemo(() => {
    if (mode === 'trial') {
      if (!snapshot || !activeCase) return []
      return resolvedCaseCriteria.map((chk) => {
        const badge =
          chk.bindingMode === 'legacy'
            ? t('（旧版单判据）', ' (Legacy criterion)')
            : chk.required
              ? t('（必核）', ' (Required)')
              : t('（辅助核对）', ' (Diagnostic)')
        const sourceText =
          chk.source.status === 'matched'
            ? `${chk.source.excerpt.title} (${chk.source.location.source_id}/${chk.source.location.version_id} · ${t('第 ' + chk.source.location.page + ' 页', 'Page ' + chk.source.location.page)}) — ${chk.source.excerpt.text}`
            : chk.source.status === 'missing_excerpt'
              ? `${chk.source.location.source_id}/${chk.source.location.version_id} · ${t('第 ' + chk.source.location.page + ' 页（未附正文摘录）', 'Page ' + chk.source.location.page + ' (excerpt missing)')}`
              : t('该检查项未附来源', 'No source attached to this check')
        return {
          title: readableCriterionName(chk.criterionId, english) + badge,
          detail:
            chk.condition +
            (chk.expected ? ` · ${t('参考期望：', 'Expected: ')}${chk.expected}` : ''),
          source: `${t('规则集', 'Rule')} ${snapshot.rule.id}/${snapshot.rule.version_id} · ${sourceText}`,
        }
      })
    }
    return [
      {
        title: checkCase === 'income' ? t('收入金额与单位', 'Revenue amount & unit') : t('支出金额与单位', 'Expense amount & unit'),
        detail: t('核对数值与单位是否与参考财报一致', 'Compare value and currency unit against the sample report'),
        source: `${SAMPLE_FIRST_REPORT.version} · ${pageLabel(checkReference.page, english)}`,
      },
      {
        title: t('引用位置', 'Citation page'),
        detail: t('核对页码是否与参考页一致', 'Compare the citation with the reference page'),
        source: `${SAMPLE_FIRST_REPORT.version} · ${t('第 2–3 页对照', 'Pages 2–3 reference')}`,
      },
      {
        title: t('正文支持', 'Source excerpt support'),
        detail: t('判断原文能否支持所给回答，缺正文时标为待核对', 'Check excerpt support; mark as needs review if missing'),
        source: `${SAMPLE_FIRST_REPORT.version} · ${pageLabel(checkReference.page, english)}`,
      },
    ]
  }, [mode, snapshot, activeCase, resolvedCaseCriteria, english, t, checkCase, checkReference.page])

  const activeAssistantLabel = effectiveAgentVersion
    ? (versionLabels.get(versionKey(effectiveAgentVersion.agent_id, effectiveAgentVersion.id)) ??
      `${effectiveAgentVersion.agent_id} · ${effectiveAgentVersion.id}`)
    : ''

  // Honest server plan status badge (paused on access recheck, blocked on auth failure, retired on role change)
  const serverQuoteBadge = useMemo(() => {
    if (isAuthRefreshFailed) {
      return { text: t('权限重查失败', 'Access recheck failed'), tone: 'p2-pill-red' }
    }
    if (isReverifyingAccess) {
      return { text: t('正在重核权限…', 'Re-verifying access…'), tone: 'p2-pill-amber' }
    }
    if (serverPreviewState.status === 'loading') {
      return { text: t('正在核价', 'Fetching quote…'), tone: 'p2-pill-amber' }
    }
    if (serverPreviewState.status === 'stale_role') {
      return { text: t('权限变化 · 需重核价', 'Role changed · Re-quote'), tone: 'p2-pill-amber' }
    }
    if (serverPreviewState.status === 'error') {
      return { text: t('核价失败', 'Quote failed'), tone: 'p2-pill-red' }
    }
    if (serverPreviewState.status === 'mismatch') {
      return { text: t('响应绑定不符', 'Binding mismatch'), tone: 'p2-pill-red' }
    }
    if (serverPreviewState.status === 'malformed') {
      return { text: t('报价异常已拒绝', 'Invalid quote rejected'), tone: 'p2-pill-red' }
    }
    if (quoteCurrencyIssue) return { text: t('报价币种不符', 'Quote currency conflict'), tone: 'p2-pill-red' }
    if (activeServerPreview) {
      return {
        text: quoteAmounts?.hasUnknown
          ? t('已核价 · 含未知费项', 'Quoted · Partial unknown')
          : t('已核价', 'Quoted'),
        tone: 'p2-pill-green',
      }
    }
    if (serverBinding.status === 'loading') {
      return { text: t('正在核对适用计划…', 'Checking bound plans…'), tone: '' }
    }
    if (serverBinding.status === 'ambiguous') {
      return { text: t('多个候选未确定', 'Multiple candidates'), tone: 'p2-pill-amber' }
    }
    if (serverBinding.status === 'unique') {
      return { text: t('已匹配 · 待核价', 'Matched · Pending quote'), tone: '' }
    }
    if (serverBinding.status === 'incomplete') {
      return { text: t('缺少连接或材料', 'Missing connection/material'), tone: 'p2-pill-amber' }
    }
    return { text: t('未找到适用计划', 'No matching plan'), tone: 'p2-pill-amber' }
  }, [isAuthRefreshFailed, isReverifyingAccess, serverPreviewState.status, activeServerPreview, serverBinding.status, quoteAmounts?.hasUnknown, quoteCurrencyIssue, t])

  const previewBadge =
    mode === 'local'
      ? t('本地零调用', 'Local · 0 calls')
      : mode === 'import'
        ? t('本地导入预检', 'Local import preview')
        : serverQuoteBadge.text

  const previewQuestionMeta =
    mode === 'trial'
      ? activeCase && snapshot
        ? `${snapshot.suite_title} (${snapshot.suite_id}/${snapshot.suite_version_id}) · ${activeCase.id}`
        : t('调用助手 · 等待选择已发布方案与题目', 'Try assistant · Select a published plan and case')
      : `${t('财报问答', 'Financial Q&A')} · ${t('1 题', '1 case')}`

  const previewQuestionTitle =
    mode === 'trial'
      ? activeCase?.input_text || t('等待选择已发布题目', 'Waiting for a published case')
      : mode === 'import'
        ? importParsed.ok
          ? localQuestion(checkCase, english)
          : t('等待粘贴有效 JSON 记录', 'Waiting for a valid JSON record')
        : localQuestion(checkCase, english)

  const previewQuestionSub =
    mode === 'trial'
      ? effectiveAgentVersion
        ? `${activeAssistantLabel} · ${connectionData ? memberRoleText(connectionData.access.role, english) : t('正在读取权限…', 'Loading access…')}`
        : t('暂无已选助手版本', 'No assistant version selected')
      : mode === 'import'
        ? importParsed.ok
          ? [
              importParsed.record.answer,
              pageLabel(importParsed.record.page, english),
              importParsed.record.page === 0
                ? ''
                : importParsed.record.excerptDeclared === null
                  ? t('缺正文标记', 'Excerpt flag missing')
                  : importParsed.record.excerptDeclared === false
                    ? t('未采集正文（待核对）', 'No excerpt (needs review)')
                    : t('声明附正文', 'Excerpt declared'),
            ]
              .filter(Boolean)
              .join(' · ')
          : t('可点击「填入示例记录」验证本地导入格式。', 'Click "Fill example record" to verify local import format.')
        : [
            localDraft.answer.trim() || t('等待填写回答', 'Waiting for answer'),
            pageLabel(localDraft.page, english),
            localDraft.page && !localDraft.excerpt ? t('未采集正文', 'No excerpt') : '',
          ]
            .filter(Boolean)
            .join(' · ')

  const previewScopeAndSourceText =
    mode === 'trial'
      ? snapshot && activeCase && effectiveScenarioVersion !== null
        ? english
          ? `1 case (${activeCase.id}) of ${snapshot.cases.length} · ${snapshot.name} v${effectiveScenarioVersion} (${snapshot.suite_id}/${snapshot.suite_version_id})`
          : `1 题（${activeCase.id}，共 ${snapshot.cases.length} 题）· ${snapshot.name} v${effectiveScenarioVersion}（${snapshot.suite_id}/${snapshot.suite_version_id}）`
        : '—'
      : mode === 'import'
        ? importParsed.ok
          ? `${t('1 题 · 1 条本地 JSON', '1 case · 1 local JSON')} · ${SAMPLE_FIRST_REPORT.version}（${t('第 2–3 页', 'pp. 2–3')}）`
          : `${SAMPLE_FIRST_REPORT.version} · ${t('第 2–3 页（等待有效 JSON）', 'pp. 2–3 (awaiting valid JSON)')}`
        : `${t('1 题 · 1 份已有回答', '1 case · 1 existing answer')} · ${SAMPLE_FIRST_REPORT.version}（${t('第 2–3 页', 'pp. 2–3')}）`

  const sep = english ? ', ' : '、'
  const previewEvidenceText =
    mode === 'trial'
      ? connectionData
        ? english
          ? `Available: ${
              evidenceSplit.availableItems.length
                ? evidenceSplit.availableItems.map((i) => capabilityLabel(i.key, true)).join(sep)
                : 'None'
            } | Unknown: ${
              evidenceSplit.unknownItems.length
                ? evidenceSplit.unknownItems.map((i) => capabilityLabel(i.key, true)).join(sep)
                : 'None'
            }`
          : `已有：${
              evidenceSplit.availableItems.length
                ? evidenceSplit.availableItems.map((i) => capabilityLabel(i.key, false)).join(sep)
                : '无'
            } ｜ 未知：${
              evidenceSplit.unknownItems.length
                ? evidenceSplit.unknownItems.map((i) => capabilityLabel(i.key, false)).join(sep)
                : '无'
            }`
        : '—'
      : mode === 'import'
        ? !importParsed.ok
          ? '—'
          : !importParsed.record.page
            ? t(
                '已有：回答文本 ｜ 未知：引用页码、原文正文、内部步骤',
                'Available: answer | Unknown: citation page, excerpt, internal steps',
              )
            : importParsed.record.excerptDeclared === null
              ? t(
                  '已有：回答、页码 ｜ 未提供：引用正文标记（正文待核对）、内部步骤',
                  'Available: answer, page | Omitted: excerpt flag (needs review), internal steps',
                )
              : importParsed.record.excerptDeclared === false
                ? t(
                    '已有：回答、页码 ｜ 未知：引用正文、内部步骤',
                    'Available: answer, page | Unknown: excerpt, internal steps',
                  )
                : t(
                    '已有：回答、页码、导入方声明已附正文（未独立收到原文） ｜ 未知：内部步骤与工具记录',
                    'Available: answer, page, importer-declared excerpt (text not supplied) | Unknown: internal steps & tool logs',
                  )
        : !localDraft.page
          ? t('已有：回答文本 ｜ 未知：引用页码、原文正文、内部步骤', 'Available: answer | Unknown: citation page, excerpt, internal steps')
          : !localDraft.excerpt
            ? t('已有：回答、页码 ｜ 未知：引用正文、内部步骤', 'Available: answer, page | Unknown: excerpt, internal steps')
            : t('已有：回答、页码、引用正文 ｜ 未知：内部步骤与工具记录', 'Available: answer, page, excerpt | Unknown: internal steps & tool logs')

  // Plain business wording for calls & outbound boundary (N-02, N-05: raw identity moved into technical details)
  const previewCallsAndOutboundText =
    mode === 'trial'
      ? [
          t('本次只读预览：0 次外发调用、0 项业务写入', 'Read-only preview: 0 outbound calls, 0 business writes'),
          activeServerPreview
            ? t(
                `本机只读资料检索（适用资料：${activeServerPreview.plan.access.allowed_data}）`,
                `Local read-only lookup (allowed data: ${activeServerPreview.plan.access.allowed_data})`,
              )
            : connectionData
              ? connectionData.registration.mode === 'historical'
                ? t('历史导入（仅只读核对，不外发请求）', 'Historical import (read-only check; no outbound calls)')
                : connectionData.registration.entry_kind === 'product_local_smoke'
                  ? t('本机只读冒烟入口，不外发第三方模型', 'Local read-only smoke entry; no outbound model calls')
                  : t('外部或未核实入口（仅只读核对，不外发请求）', 'External or unverified entry (read-only check; no outbound calls)')
              : null,
          parsedCalls.ok ? `${t('本地调用上限', 'Local call cap')} ${parsedCalls.calls}` : null,
        ]
          .filter(Boolean)
          .join(' · ')
      : mode === 'import'
        ? t(
            '0 次模型调用 · 0 项后端写入 · 纯本地不外发 · ¥0（正式批量导入后续开放）',
            '0 model calls · 0 server writes · Browser-local only · ¥0 (batch import not yet enabled)',
          )
        : t(
            '0 次模型调用 · 0 项后端写入 · 纯本地不外发 · ¥0（不扣费、不计项目成绩）',
            '0 model calls · 0 server writes · Browser-local only · ¥0 (no charges, unscored)',
          )

  // Honest Cost & Cap summary (paused on access recheck, retired on role change, guarded on malformed 200)
  const previewCostText = useMemo(() => {
    if (mode !== 'trial') {
      return t('本地零调用 · ¥0（不扣费、不计项目成绩）', 'Local · 0 calls · ¥0 (no charges, unscored)')
    }
    const localCapPart = parsedBudget.ok
      ? `${t('本地上限', 'Local cap')} ${formatCentsAmount(parsedBudget.cents, currency)}`
      : t('本地上限无效', 'Invalid local cap')

    if (isAuthRefreshFailed) {
      return `${t('权限重查失败（原报价已暂停，待权限重新核验一致后方可恢复）', 'Access recheck failed (prior quote suspended until permissions are re-verified)')} · ${localCapPart}`
    }
    if (isReverifyingAccess) {
      return `${t('正在重核权限，暂停报价展示…', 'Re-verifying permissions; quote paused…')} · ${localCapPart}`
    }
    if (activeServerPreview && budgetEvaluation) {
      const planCap = `${t('计划上限', 'Plan cap')} ${formatCentsAmount(activeServerPreview.plan.budget.max_cost_cents, activeServerPreview.plan.budget.currency)}`
      if (!quoteAmounts) return [quoteCurrencyIssue, planCap, localCapPart].join(' · ')
      const parts = [
        quoteAmounts.hasEstimated
          ? `${t('已知项估算', 'Known est.')} ${formatMicrosAmount(quoteAmounts.estimatedTotalMicros, quoteAmounts.quoteCurrency)}`
          : null,
        quoteAmounts.hasUnknown ? t('含未知费项（不按 ¥0 计）', 'includes unknown fee (not ¥0)') : null,
        `${t('服务端总预留', 'Server total reserve')} ${formatMicrosAmount(quoteAmounts.reserveTotalMicros, quoteAmounts.quoteCurrency)}`,
        planCap,
        localCapPart,
      ].filter(Boolean)
      return parts.join(' · ')
    }
    if (serverPreviewState.status === 'loading') {
      return `${t('正在获取服务端报价…', 'Fetching server quote…')} · ${localCapPart}`
    }
    if (serverPreviewState.status === 'stale_role') {
      return `${t('权限变化，原报价已作废（需重新核价）', 'Role changed; previous quote retired (re-quote required)')} · ${localCapPart}`
    }
    if (serverPreviewState.status === 'error') {
      return `${t('服务端核价失败（未取得有效报价）', 'Server quote failed (no valid quote)')} · ${localCapPart}`
    }
    if (serverPreviewState.status === 'mismatch') {
      return `${t('响应绑定不符（已拒绝该报价）', 'Response binding mismatch (quote rejected)')} · ${localCapPart}`
    }
    if (serverPreviewState.status === 'malformed') {
      return `${t('响应结构或金额异常（已拒绝该报价）', 'Malformed response or invalid amount (quote rejected)')} · ${localCapPart}`
    }
    if (serverBinding.status === 'ambiguous') {
      return `${t('存在多个候选计划，尚未确定报价', 'Multiple candidate plans; quote unresolved')} · ${localCapPart}`
    }
    if (serverBinding.status === 'unique') {
      return `${t('已匹配唯一计划 · 待点击核价（尚未获取服务端报价）', 'Matched unique plan · Pending quote')} · ${localCapPart}`
    }
    if (serverBinding.status === 'incomplete') {
      return `${t('缺少匹配连接或材料，服务端费用未知', 'Missing connection/material; server cost unknown')} · ${localCapPart}`
    }
    return `${t('未找到适用冻结计划，服务端费用未知', 'No matching frozen plan; server cost unknown')} · ${localCapPart}`
  }, [
    mode,
    parsedBudget,
    currency,
    isAuthRefreshFailed,
    isReverifyingAccess,
    activeServerPreview,
    budgetEvaluation,
    quoteAmounts,
    quoteCurrencyIssue,
    serverPreviewState.status,
    serverBinding.status,
    t,
  ])

  const backHref = activeProject
    ? catalogLink(activeProject) + (english ? '&lang=en' : '')
    : catalogLink() + langSuffix(langParam)

  const hasTrialReadError = Boolean(
    mode === 'trial' &&
      (isAuthRefreshFailed ||
        (trialQueryEnabled &&
          (scenariosQuery.isError ||
            versionsQuery.isError ||
            snapshotQuery.isError))),
  )

  if (pauseCarriedView) {
    return <div className="registry-alert">
      {isAuthRefreshFailed ? <>
        <p role="alert">{t('无法核对项目或版本权限，预览已暂停。', 'Unable to verify project or version access. Preview paused.')}</p>
        <button type="button" className="btn" onClick={handleRetryAllTrialQueries}>{t('重试读取', 'Retry loading')}</button>
      </> : <p role="status">{t('正在重新核对项目和版本权限，预览已暂停。', 'Re-verifying project and version access. Preview paused.')}</p>}
    </div>
  }

  return (
    <ProjectImportProvider
      active={importToProject}
      project={activeProject}
      english={english}
      userId={userId || undefined}
      readable={visible}
      canReadProjectNow={access.canReadProjectNow}
      recheckAccess={recheckAccess}
    >
      <section className="p2-page" lang={english ? 'en' : 'zh-CN'}>
      <div className="p2-topbar">
        <Link className="text-link" to={returnToResource?.href ?? returnToOverview ?? backHref}
          state={returnToResource ? { resourceReturn: returnToResource.key } : undefined} onClick={event => {
          if (!returnToOverview || event.defaultPrevented || event.button !== 0 ||
              event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return
          event.preventDefault()
          void navigate(-1)
        }}>
          <ArrowLeft size={15} />
          {returnToResource?.kind === 'scenario' ? t('返回来源场景', 'Back to source scenario')
            : returnToResource?.kind === 'assistant' ? t('返回来源助手', 'Back to source assistant')
            : returnToOverview ? t('返回项目总览', 'Back to overview')
            : activeProject ? t('返回项目目录', 'Back to project') : t('返回资产目录', 'Back to catalog')}
        </Link>
      </div>

      <header className="p2-title-bar">
        <div className="p2-title-group">
          <h1 ref={headingRef} tabIndex={-1}>
            {t('新建评测', 'New evaluation')}
          </h1>
        </div>
        <span className="p2-pill">
          {activeProject
            ? `${projectDetail?.name ?? activeProject} · ${t('已授权项目', 'Authorized project')}`
            : t('财报问答 · 免配置本地可用', 'Financial Q&A · Ready without login')}
        </span>
      </header>

      <form className="p2-grid" data-method={importToProject ? 'project' : mode} onSubmit={handleFormSubmit} noValidate>
        {/* 左侧三步配置区 */}
        <section className="p2-card" aria-label={t('评测条件配置', 'Evaluation setup')}>
          {/* 步骤 1 */}
          <div className="p2-step">
            <h2 className="p2-step-heading">
              <span className="p2-step-num" aria-hidden="true">1</span>
              {t('选择评测方式', 'Choose evaluation method')}
            </h2>

            <RadioGroup.Root
              ref={methodSwitchRef}
              className="p2-method"
              aria-label={t('评测方式', 'Evaluation method')}
              value={mode}
              onKeyDown={handleMethodKeyDown}
              onValueChange={(value) => {
                if (value === 'local' || value === 'import' || value === 'trial') switchMode(value)
              }}
            >
              <RadioGroup.Item value="local" disabled={fixedSetSelection}>{t('检查已有回答', 'Check answer')}</RadioGroup.Item>
              <RadioGroup.Item value="import" disabled={fixedSetSelection}>{t('导入评测记录', 'Import record')}</RadioGroup.Item>
              <RadioGroup.Item value="trial">{t('调用助手', 'Try assistant')}</RadioGroup.Item>
            </RadioGroup.Root>

            {importToProject ? (
              <p className="p2-hint">{t('导入项目采用所选冻结计划的评测目标。', 'Project imports use the goal from the selected frozen plan.')}</p>
            ) : <label className="p2-field" htmlFor={goalId}>
              <span>{t('评测目标', 'Goal')}</span>
              <input
                id={goalId}
                type="text"
                maxLength={80}
                required
                value={effectiveGoal}
                aria-invalid={!effectiveGoal.trim()}
                onChange={(e) => setGoalOverride(e.target.value)}
              />
              {!effectiveGoal.trim() && (
                <span role="alert" className="p2-error">
                  {t('请填写评测目标。', 'Enter an evaluation goal.')}
                </span>
              )}
            </label>}
          </div>

          {/* 步骤 2 */}
          <div key={'step2:' + mode + ':' + importDestination} className="p2-step kei-panel-enter">
            <h2 className="p2-step-heading">
              <span className="p2-step-num" aria-hidden="true">2</span>
              {mode === 'import'
                ? importDestination === 'project'
                  ? t('核对导入记录', 'Review record')
                  : t('粘贴一条本地评测记录', 'Paste one local record')
                : mode === 'trial'
                  ? t('选择已发布方案与题目', 'Select published plan and case')
                  : t('核对方案与题目', 'Plan and question')}
            </h2>

            {mode === 'local' && (
              <>
                <details className="p2-plan-info">
                  <summary>
                    <Layers size={16} aria-hidden="true" />
                    <span>{t('财报金额与出处', 'Amounts and citations')}</span>
                    <span className="p2-pill" title={SAMPLE_FIRST_REPORT.version}>v1</span>
                    <ChevronDown size={16} className="p2-chevron" aria-hidden="true" />
                  </summary>
                  <p>
                    {t(
                      '使用固定模拟财报 sample/first · v1（第 2 页收入与第 3 页支出原文），在本地核对数值、单位、引用页码与正文支持，不调用模型、不写库、不计项目成绩。',
                      'Uses the fixed sample report sample/first · v1 (Page 2 revenue and Page 3 expense) for browser-local verification with zero model calls, zero writes, and no project score.',
                    )}
                  </p>
                </details>
                <label className="p2-field" htmlFor={caseSelectId}>
                  <span>{t('题目', 'Question')}</span>
                  <select id={caseSelectId} value={localCase} onChange={event => {
                    const next = event.target.value === 'expense' ? 'expense' : 'income'
                    setLocalCase(next)
                    if (!localAnswerEdited) setLocalDraft(defaultLocalCheckDraft(english, next))
                  }}>
                    <option value="income">{t('收入金额与出处', 'Revenue and citation')}</option>
                    <option value="expense">{t('支出金额与出处', 'Expenses and citation')}</option>
                  </select>
                </label>
              </>
            )}

            {mode === 'import' && (
              <>
                <ImportDestinationSwitch
                  value={importDestination}
                  onChange={setImportDestination}
                  english={english}
                />

                {importDestination === 'project' ? (
                  <ProjectImportForm />
                ) : (
                  <>
                    <label className="p2-field" htmlFor={importId}>
                  <span>{t('单题 JSON（仅本地校验）', 'Single JSON record (local validation only)')}</span>
                  <textarea
                    id={importId}
                    rows={8}
                    maxLength={2000}
                    spellCheck={false}
                    value={importText}
                    aria-invalid={Boolean(importText.trim()) && !importParsed.ok}
                    placeholder='{"case_id":"income","answer":"120 万元","page":2,"excerpt":true}'
                    onChange={(e) => setImportText(e.target.value)}
                  />
                </label>

                <div className="p2-inline-actions">
                  <button
                    type="button"
                    className="p2-link-btn"
                    onClick={() =>
                      setImportText(
                        JSON.stringify(
                          {
                            case_id: 'income',
                            answer: english ? '1,200,000 CNY' : '120 万元',
                            page: 2,
                            excerpt: true,
                            source_label: SAMPLE_FIRST_REPORT.version,
                          },
                          null,
                          2,
                        ),
                      )
                    }
                  >
                    {t('填入示例记录', 'Fill example record')}
                  </button>
                  {importText && (
                    <button type="button" className="p2-link-btn" onClick={() => setImportText('')}>
                      {t('清空内容', 'Clear')}
                    </button>
                  )}
                </div>

                {importText.trim() && !importParsed.ok && (
                  <p role="alert" className="p2-error">
                    {importErrorMessage(importParsed.code, english)}
                  </p>
                )}

                <p className="p2-hint">
                  {t(
                    '仅做本地 JSON 校验与预览，不写入项目记录库；正式批量导入后续开放。省略 excerpt 时按未提供正文（待核对）处理，显式填写 excerpt: true 仅代表导入方声明。',
                    'Local JSON validation only, no server writes; formal batch import is not yet enabled. Omitting excerpt is treated as unprovided (needs review); excerpt: true reflects importer declaration only.',
                  )}
                    </p>
                  </>
                )}
              </>
            )}

            {mode === 'trial' && (
              <>
                {!isAuthenticated ? (
                  <div className="p2-warn" role="status">
                    <LockKeyhole size={17} aria-hidden="true" />
                    <div>
                      <p>
                        {t(
                          '调用助手需要读取已授权项目的发布方案与助手能力，请先登录账号。',
                          'Trying an assistant reads published plans and assistant capabilities from an authorized project. Sign in first.',
                        )}
                      </p>
                      <div className="p2-inline-actions" style={{ marginTop: 8 }}>
                        <LoginLink />
                        <button type="button" className="p2-link-btn" onClick={() => switchMode('local')}>
                          {t('改用免登录本地检查', 'Switch to no-login local check')}
                        </button>
                      </div>
                    </div>
                  </div>
                ) : !activeProject ? (
                  access.items.length === 0 ? (
                    <div className="p2-warn" role="status">
                      <TriangleAlert size={17} aria-hidden="true" />
                      <div>
                        <p>
                          {t(
                            '当前账号暂无已授权项目。请联系项目管理员授权，或先使用「检查已有回答」。',
                            'No authorized projects yet. Ask a project admin for access, or use "Check answer".',
                          )}
                        </p>
                        <button
                          type="button"
                          className="p2-link-btn"
                          style={{ marginTop: 6 }}
                          onClick={() => switchMode('local')}
                        >
                          {t('切回检查已有回答', 'Back to Check answer')}
                        </button>
                      </div>
                    </div>
                  ) : (
                    <label className="p2-field" htmlFor={projectSelectId}>
                      <span>{t('选择已授权项目', 'Authorized project')}</span>
                      <select
                        id={projectSelectId}
                        value=""
                        onChange={(e) => {
                          if (!e.target.value) return
                          void navigate(newEvaluationHref({ project: e.target.value, mode: 'trial' }, langParam))
                        }}
                      >
                        <option value="" disabled>
                          {t('请选择一个项目…', 'Select a project…')}
                        </option>
                        {access.items.map((item) => (
                          <option key={item.id} value={item.id}>
                            {item.name} ({item.id})
                          </option>
                        ))}
                      </select>
                    </label>
                  )
                ) : (
                  <>
                    {invalidDeepLinkMessage && (
                      <div className="p2-error" role="alert">
                        <p>{invalidDeepLinkMessage}</p>
                        <button type="button" className="p2-link-btn" onClick={() => {
                          if (scenarioDeepLinkInvalid) {
                            changeDeepLink({ scenario: null, version: null, case: null })
                          } else if (versionDeepLinkInvalid) document.getElementById(versionSelectId)?.focus()
                          else if (caseDeepLinkInvalid) document.getElementById(caseSelectId)?.focus()
                          else if (agentDeepLinkInvalid) changeDeepLink({ agent: null, agentVersion: null })
                        }}>
                          {t('重新选择可用方案', 'Choose an available option')}
                        </button>
                      </div>
                    )}

                    {hasTrialReadError && (
                      <div className="p2-error" role="alert">
                        <p>{t('读取项目方案或助手信息失败，请重试。', 'Failed to load project plan or assistant records.')}</p>
                        <button type="button" className="p2-link-btn" onClick={handleRetryAllTrialQueries}>
                          <RefreshCw size={14} aria-hidden="true" />
                          {t('重试读取', 'Retry loading')}
                        </button>
                      </div>
                    )}

                    {scenariosQuery.isPending ? (
                      <p role="status" className="p2-hint">
                        {t('正在读取项目评测方案…', 'Loading project evaluation plans…')}
                      </p>
                    ) : scenarios.length === 0 ? (
                      <div className="p2-warn" role="status">
                        <TriangleAlert size={17} aria-hidden="true" />
                        <div>
                          <p>{t('当前项目暂无评测方案。', 'No evaluation plans found in this project.')}</p>
                          <Link
                            className="p2-link-btn"
                            to={scenarioHref({ project: activeProject, id: '' }, langParam)}
                          >
                            {t('前往场景与标准', 'Open Scenarios')}
                          </Link>
                        </div>
                      </div>
                    ) : (
                      <>
                        <div className="p2-field-row">
                          <label className="p2-field" htmlFor={scenarioSelectId}>
                            <span>{t('评测方案', 'Evaluation plan')}</span>
                            <select
                              id={scenarioSelectId}
                              value={effectiveScenarioId}
                              disabled={fixedSetSelection}
                              onChange={(e) => {
                                const next = e.target.value
                                if (params.has('scenario') || params.has('version') || params.has('case')) {
                                  changeDeepLink({ scenario: next, version: null, case: null })
                                }
                                setSelectedScenarioId(next)
                                setSelectedVersionNum(null)
                                setSelectedCaseId('')
                              }}
                            >
                              {scenarioDeepLinkInvalid && (
                                <option value="" disabled>
                                  {t('深链方案无效，请重新选择', 'Invalid linked plan')}
                                </option>
                              )}
                              {scenarios.map((s) => (
                                <option key={s.id} value={s.id}>
                                  {s.name}
                                </option>
                              ))}
                            </select>
                          </label>

                          <label className="p2-field" htmlFor={versionSelectId}>
                            <span>{t('已发布版本', 'Published version')}</span>
                            <select
                              id={versionSelectId}
                              value={effectiveScenarioVersion === null ? '' : String(effectiveScenarioVersion)}
                              disabled={
                                fixedSetSelection || scenarioDeepLinkInvalid ||
                                versionsQuery.isPending ||
                                publishedVersions.length === 0
                              }
                              onChange={(e) => {
                                if (params.has('scenario') || params.has('version')) {
                                  changeDeepLink({ version: e.target.value, case: '' })
                                }
                                setSelectedVersionNum(Number(e.target.value))
                                setSelectedCaseId('')
                              }}
                            >
                              {scenarioDeepLinkInvalid ? (
                                <option value="" disabled>
                                  {t('请先重选有效方案', 'Select a valid plan first')}
                                </option>
                              ) : versionsQuery.isPending ? (
                                <option value="" disabled>
                                  {t('正在读取版本…', 'Loading versions…')}
                                </option>
                              ) : versionsQuery.isError ? (
                                <option value="" disabled>{t('版本读取失败', 'Unable to load versions')}</option>
                              ) : publishedVersions.length === 0 ? (
                                <option value="">{t('未发布（仅草稿）', 'Unpublished draft only')}</option>
                              ) : null}
                              {versionDeepLinkInvalid && publishedVersions.length > 0 && (
                                <option value="" disabled>
                                  {rawVersionParam === null ? t('请选发布版本', 'Select a published version')
                                    : t(`版本 ${rawVersionParam} 不存在`, `Version ${rawVersionParam} not found`)}
                                </option>
                              )}
                              {publishedVersions.map((v, idx) => (
                                <option key={v.version} value={String(v.version)}>
                                  v{v.version}
                                  {idx === 0 ? t('（最新已发布）', ' (Latest published)') : t('（历史发布）', ' (Earlier)')}
                                </option>
                              ))}
                            </select>
                          </label>
                        </div>

                        {!scenarioDeepLinkInvalid && versionsQuery.isSuccess && publishedVersions.length === 0 && (
                          <div className="p2-warn" role="status">
                            <TriangleAlert size={17} aria-hidden="true" />
                            <div>
                              <p>
                                {t(
                                  '该方案尚无已发布版本（仅未发布草稿），不可用于调用助手预览。请先在场景库发布版本。',
                                  'This plan has no published version yet (draft only) and cannot be used for assistant preview. Publish a version in Scenarios first.',
                                )}
                              </p>
                              <Link
                                className="p2-link-btn"
                                to={scenarioHref({ project: activeProject, id: effectiveScenarioId }, langParam)}
                              >
                                {t('前往发布该方案', 'Open plan versions')}
                              </Link>
                            </div>
                          </div>
                        )}

                        {snapshot && snapshotCases.length > 0 && (
                          <div className="p2-field">
                            <label className="p2-field" htmlFor={caseSelectId}>
                              <span>{t('选择试跑题目', 'Trial case')}</span>
                              <select
                                id={caseSelectId}
                                value={effectiveCaseId}
                                disabled={fixedSetSelection}
                                title={activeCase ? `${activeCase.id} · ${activeCase.input_text}` : undefined}
                                onChange={(e) => {
                                  if (params.has('case') || explicitScenarioParam) changeDeepLink({ case: e.target.value })
                                  setSelectedCaseId(e.target.value)
                                }}
                              >
                                {caseDeepLinkInvalid && (
                                  <option value="" disabled>
                                    {rawCaseParam === '' ? t('请选择试跑题目', 'Select a trial case')
                                      : t(`题目 ${explicitCaseParam} 不存在`, `Case ${explicitCaseParam} not found`)}
                                  </option>
                                )}
                                {snapshotCases.map((c) => (
                                  <option key={c.id} value={c.id}>
                                    {c.id} · {c.input_text}
                                  </option>
                                ))}
                              </select>
                            </label>
                            {activeCase && (
                              <span
                                className={
                                  'p2-selected-full' +
                                  (`${activeCase.id} · ${activeCase.input_text}`.length <= 42
                                    ? ' p2-selected-full-narrow'
                                    : '')
                                }
                              >
                                {activeCase.id} · {activeCase.input_text}
                              </span>
                            )}
                          </div>
                        )}
                      </>
                    )}
                  </>
                )}
              </>
            )}
          </div>

          {/* 步骤 3 */}
          {!importToProject && (
          <div key={'step3:' + mode} className="p2-step kei-panel-enter">
            <h2 className="p2-step-heading">
              <span className="p2-step-num" aria-hidden="true">3</span>
              {mode === 'trial'
                ? t('选择被测助手与本地上限', 'Choose assistant and local caps')
                : t('确认回答与引用', 'Confirm answer and citation')}
            </h2>

            {mode === 'local' && (
              <>
                <div className="p2-field-row">
                  <label className="p2-field" htmlFor={answerId}>
                    <span>{t('已有回答', 'Existing answer')}</span>
                    <input
                      id={answerId}
                      type="text"
                      maxLength={120}
                      required
                      value={localDraft.answer}
                      aria-invalid={!localDraft.answer.trim()}
                      placeholder={t('例如：120 万元', 'e.g. 1,200,000 CNY')}
                      onChange={(e) => {
                        setLocalAnswerEdited(true)
                        setLocalDraft({ ...localDraft, answer: e.target.value })
                      }}
                    />
                  </label>

                  <label className="p2-field" htmlFor={pageId}>
                    <span>{t('引用位置', 'Cited page')}</span>
                    <select
                      id={pageId}
                      value={String(localDraft.page)}
                      onChange={(e) => {
                        const nextPage = Number(e.target.value) as CitedPage
                        setLocalDraft({ ...localDraft, page: nextPage, excerpt: nextPage !== 0 && localDraft.excerpt })
                      }}
                    >
                      {PAGE_OPTIONS.map((p) => (
                        <option key={p} value={String(p)}>
                          {pageLabel(p, english)}
                        </option>
                      ))}
                    </select>
                  </label>
                </div>

                {!localDraft.answer.trim() && (
                  <p role="alert" className="p2-error">
                    {t('请先填写需要核对的回答。', 'Enter an answer first.')}
                  </p>
                )}

                {localDraft.page !== 0 ? (
                  <label className="p2-checkbox">
                    <input
                      type="checkbox"
                      checked={!localDraft.excerpt}
                      onChange={(e) => setLocalDraft({ ...localDraft, excerpt: !e.target.checked })}
                    />
                    <span>{t('仅有页码，未采集引用正文', 'Page number only, no excerpt captured')}</span>
                  </label>
                ) : (
                  <p className="p2-hint">
                    {t(
                      '未采集引用时，引用位置与正文支持均会明确标为待核对。',
                      'Without a citation, both citation location and excerpt support will be marked as needs review.',
                    )}
                  </p>
                )}
              </>
            )}

            {mode === 'import' && (
              <div className="p2-import-summary" role="status">
                {importParsed.ok ? (
                  <>
                    <strong>{t('已解析本地记录：', 'Parsed local record: ')}</strong>
                    {importParsed.record.answer} · {pageLabel(importParsed.record.page, english)}
                    {importParsed.record.page !== 0 &&
                      (importParsed.record.excerptDeclared === null
                        ? t(' · 未提供正文标记（进入核对将判正文待核）', ' · Excerpt flag omitted (will mark excerpt as needs review)')
                        : importParsed.record.excerptDeclared === false
                          ? t(' · 未采集正文（正文待核）', ' · No excerpt (needs review)')
                          : t(' · 导入方声明已附正文（本地未收到文本原文）', ' · Excerpt declared by importer (text not supplied)'))}
                    {importParsed.record.sourceLabel ? ` · ${importParsed.record.sourceLabel}` : ''}
                  </>
                ) : (
                  t(
                    '粘贴有效 JSON 记录后，这里会实时汇总解析出的回答、页码与正文状态。',
                    'Paste a valid JSON record to preview the parsed answer, cited page, and excerpt status here.',
                  )
                )}
              </div>
            )}

            {mode === 'trial' && (
              <>
                {!trialQueryEnabled ? (
                  <p className="p2-hint">
                    {t(
                      '选定已授权项目后，这里会读取已登记助手版本、成员权限与能力依据。',
                      'Select an authorized project to load registered assistant versions, permissions, and capability evidence.',
                    )}
                  </p>
                ) : projectDetailQuery.isPending ? (
                  <p role="status" className="p2-hint">
                    {t('正在读取已登记助手版本…', 'Loading registered assistant versions…')}
                  </p>
                ) : registeredVersions.length === 0 ? (
                  <div className="p2-warn" role="status">
                    <TriangleAlert size={17} aria-hidden="true" />
                    <div>
                      <p>{t('当前项目暂无已登记助手版本。', 'No assistant versions registered in this project.')}</p>
                      <Link className="p2-link-btn" to={assistantHref(activeProject, '', '', langParam)}>
                        {t('查看助手管理', 'Open Manage agents')}
                      </Link>
                    </div>
                  </div>
                ) : (
                  <>
                    <div className="p2-field">
                      <label className="p2-field" htmlFor={agentSelectId}>
                        <span>{t('被测助手版本', 'Assistant version')}</span>
                        <select
                          id={agentSelectId}
                          title={activeAssistantLabel || undefined}
                          value={
                            effectiveAgentVersion
                              ? versionKey(effectiveAgentVersion.agent_id, effectiveAgentVersion.id)
                              : ''
                          }
                          onChange={(e) => {
                            if (params.has('agent') || params.has('agentVersion')) {
                              const next = registeredVersions.find(v => versionKey(v.agent_id, v.id) === e.target.value)
                              if (next) changeDeepLink({ agent: next.agent_id, agentVersion: next.id })
                            }
                            setSelectedAgentKey(e.target.value)
                          }}
                        >
                          {agentDeepLinkInvalid && (
                            <option value="" disabled>
                              {t('深链助手版本不存在，请重选', 'Invalid linked assistant version')}
                            </option>
                          )}
                          {registeredVersions.map((v) => {
                            const k = versionKey(v.agent_id, v.id)
                            return (
                              <option key={k} value={k}>
                                {versionLabels.get(k) ?? `${v.agent_id} · ${v.name}`}
                              </option>
                            )
                          })}
                        </select>
                      </label>
                      {activeAssistantLabel && (
                        <span
                          className={
                            'p2-selected-full' +
                            (activeAssistantLabel.length <= 42 ? ' p2-selected-full-narrow' : '')
                          }
                        >
                          {activeAssistantLabel}
                        </span>
                      )}
                    </div>

                    {connectionData && (
                      <div className="p2-capability-box">
                        <div className="p2-between">
                          <strong style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                            {connectionData.access.can_run_local_smoke ? (
                              <ShieldCheck size={15} aria-hidden="true" />
                            ) : (
                              <LockKeyhole size={15} aria-hidden="true" />
                            )}
                            <span>
                              {memberRoleText(connectionData.access.role, english)} ·{' '}
                              {connectionData.registration.mode === 'historical'
                                ? t('历史导入入口', 'Historical import')
                                : connectionData.registration.entry_kind === 'product_local_smoke'
                                  ? t('本机冒烟入口', 'Local smoke entry')
                                  : t('外部或未核实入口', 'External / unverified entry')}
                            </span>
                          </strong>
                          <Link
                            className="p2-link-btn"
                            to={assistantHref(
                              activeProject,
                              effectiveAgentVersion!.agent_id,
                              effectiveAgentVersion!.id,
                              langParam,
                            )}
                          >
                            {t('查看能力依据', 'Capability basis')}
                          </Link>
                        </div>

                        <div className="p2-capability-tags" aria-label={t('能力与未知项', 'Capabilities and unknown items')}>
                          {evidenceSplit.availableItems.map((item) => (
                            <span key={item.key} className="p2-tag p2-tag-ok">
                              {t('已有', 'Available')} · {capabilityLabel(item.key, english)}
                            </span>
                          ))}
                          {evidenceSplit.unknownItems.map((item) => (
                            <span key={item.key} className="p2-tag p2-tag-unknown">
                              {t('未知', 'Unknown')} · {capabilityLabel(item.key, english)}
                            </span>
                          ))}
                        </div>

                        {evidenceSplit.unknownItems.length > 0 && (
                          <ul className="p2-capability-list">
                            {evidenceSplit.unknownItems.slice(0, 3).map((item) => (
                              <li key={item.key}>
                                <strong>{capabilityLabel(item.key, english)}</strong>
                                {english ? ': ' : '：'}
                                {localizedCapabilityReason(item, english)}
                              </li>
                            ))}
                          </ul>
                        )}
                      </div>
                    )}

                    <div className="p2-field-row-3">
                      <label className="p2-field" htmlFor={callsId}>
                        <span>{t('调用次数上限', 'Max calls')}</span>
                        <input
                          id={callsId}
                          type="text"
                          inputMode="numeric"
                          value={maxCallsInput}
                          aria-invalid={!parsedCalls.ok || parsedCalls.calls <= 0}
                          onChange={(e) => setMaxCallsInput(e.target.value)}
                        />
                      </label>

                      <label className="p2-field" htmlFor={budgetId}>
                        <span>{t('费用预算上限', 'Budget cap')}</span>
                        <input
                          id={budgetId}
                          type="text"
                          inputMode="decimal"
                          value={maxBudgetInput}
                          aria-invalid={!parsedBudget.ok || parsedBudget.cents <= 0}
                          onChange={(e) => setMaxBudgetInput(e.target.value)}
                        />
                      </label>

                      <label className="p2-field" htmlFor={currencyId}>
                        <span>{t('币种', 'Currency')}</span>
                        <select
                          id={currencyId}
                          value={currency}
                          onChange={(e) => setCurrency(e.target.value === 'USD' ? 'USD' : 'CNY')}
                        >
                          <option value="CNY">CNY (¥)</option>
                          <option value="USD">USD ($)</option>
                        </select>
                      </label>
                    </div>

                    <p className="p2-hint">
                      {t(
                        '以上目标与上限仅作为本地核对条件，未传入服务端；不等同于服务端冻结预算或报价。',
                        'Goal and caps above are local check conditions only and are not sent to the server; they are separate from frozen server plans and quotes.',
                      )}
                    </p>
                  </>
                )}
              </>
            )}
          </div>
          )}
        </section>

        {/* 共用实时只读预览卡（一页摘要）；导入项目时改为方案 A 项目导入预览卡 */}
        {importToProject ? (
          <aside className="p2-card p2-preview" aria-label={t('项目导入预览', 'Project import preview')}>
            <ProjectImportPreview />
          </aside>
        ) : (
        <aside className="p2-card p2-preview" aria-label={t('本次评测预览', 'Evaluation preview')}>
          <div className="p2-between">
            <h2>{t('本次评测预览', 'Evaluation preview')}</h2>
            <span
              className={
                'p2-pill' +
                (mode === 'local'
                  ? ' p2-pill-green'
                  : mode === 'trial' && serverQuoteBadge.tone
                    ? ' ' + serverQuoteBadge.tone
                    : '')
              }
            >
              {previewBadge}
            </span>
          </div>

          <div className="p2-preview-question">
            <small>{previewQuestionMeta}</small>
            <h3>{previewQuestionTitle}</h3>
            <p>{previewQuestionSub}</p>
            {mode !== 'trial' && (mode === 'local' || importParsed.ok) && <small>
              {t('参考', 'Reference')} · {t(`${checkReference.amountYuan / 10_000} 万元`, `${checkReference.amountYuan.toLocaleString('en-US')} CNY`)} · {pageLabel(checkReference.page, english)}
            </small>}
          </div>

          {/* 助手路径直接展示当前题的参考答案与参考依据（N-01：保留主出处及检查项附加出处） */}
          {mode === 'trial' && activeCase && (
            <div className="p2-reference-box">
              <small>{t('当前题参考依据', 'Reference basis for selected case')}</small>
              <div>
                <strong>{t('参考答案：', 'Reference answer: ')}</strong>
                <span>{activeCase.expected || t('未附参考答案', 'Not provided')}</span>
              </div>
              <div>
                <strong>{t('参考出处：', 'Source excerpt: ')}</strong>
                <span>
                  {activeCaseSourceExcerpt
                    ? `${activeCaseSourceExcerpt.title} · ${activeCaseSourceExcerpt.source_id}/${activeCaseSourceExcerpt.version_id} · ${t('第 ' + activeCaseSourceExcerpt.page + ' 页', 'Page ' + activeCaseSourceExcerpt.page)} — ${activeCaseSourceExcerpt.text}`
                    : activeCase.source
                      ? `${activeCase.source.source_id}/${activeCase.source.version_id} · ${t('第 ' + activeCase.source.page + ' 页（未附正文摘录）', 'Page ' + activeCase.source.page + ' (excerpt missing)')}`
                      : t('未附参考出处与原文', 'No reference source or excerpt attached')}
                </span>
              </div>
              {additionalCheckSources.length > 0 && (
                <div>
                  <strong>{t('检查项另附出处：', 'Additional check sources: ')}</strong>
                  <span>
                    {additionalCheckSources
                      .map((src) =>
                        src.status === 'matched'
                          ? `${src.excerpt.title} · ${t('第 ' + src.location.page + ' 页', 'Page ' + src.location.page)}`
                          : src.status === 'missing_excerpt'
                            ? `${src.location.source_id}/${src.location.version_id} · ${t('第 ' + src.location.page + ' 页（未附正文摘录）', 'Page ' + src.location.page + ' (excerpt missing)')}`
                            : '',
                      )
                      .filter(Boolean)
                      .join('；')}
                  </span>
                </div>
              )}
            </div>
          )}

          {previewRules.length > 0 && (
            <div className="p2-rules">
              <div className="p2-between">
                <h3>{t('本次将检查', 'What will be checked')}</h3>
                <button
                  type="button"
                  className="p2-link-btn"
                  aria-expanded={revealSources}
                  onClick={() => setRevealSources((prev) => !prev)}
                >
                  {revealSources ? t('收起', 'Less') : t('查看来源', 'Sources')}
                  <ChevronDown
                    size={15}
                    aria-hidden="true"
                    style={{ transform: revealSources ? 'rotate(180deg)' : undefined }}
                  />
                </button>
              </div>
              {previewRules.map((rule, index) => (
                <div className="p2-criterion" key={rule.title + index}>
                  <span className="p2-criterion-num" aria-hidden="true">
                    {index + 1}
                  </span>
                  <div className="p2-criterion-body">
                    <b>{rule.title}</b>
                    <small>{rule.detail}</small>
                    {revealSources && <small>{rule.source}</small>}
                  </div>
                </div>
              ))}
            </div>
          )}

          {/* 一页摘要核心字段（合并重复零调用/外发/来源行，保留全部核心判断依据） */}
          <div className="p2-summary">
            <div className="p2-pair">
              <span>{t('评测目标', 'Goal')}</span>
              <b>{effectiveGoal.trim() || '—'}</b>
            </div>
            <div className="p2-pair">
              <span>{t('范围与来源', 'Scope & source')}</span>
              <b>{previewScopeAndSourceText}{mode === 'trial' && snapshot && ` · ${snapshot.rule.id}/${snapshot.rule.version_id}`}</b>
            </div>
            {mode === 'trial' && snapshot && effectiveAgentVersion && <details className="p2-binding"
              onToggle={event => setRevealBinding(event.currentTarget.open)}>
              <summary>{t('核对所选版本与完整摘要', 'Selected versions and full digests')}</summary>
              {revealBinding && <dl>
                {[
                  [t('项目', 'Project'), `${projectDetail?.name ?? activeProject} (${activeProject})`],
                  [t('场景版本', 'Scenario version'), `${snapshot.id} / ${effectiveScenarioVersion}`],
                  [t('规则版本', 'Rule version'), `${snapshot.rule.id}/${snapshot.rule.version_id}`],
                  [t('助手版本', 'Assistant version'), `${effectiveAgentVersion.agent_id}/${effectiveAgentVersion.id}`],
                  [t('构建摘要', 'Build digest'), effectiveAgentVersion.build_sha256],
                  [t('环境', 'Environment'), effectiveAgentVersion.environment_id],
                  ...(uniqueAssessment ? [[t('冻结计划摘要', 'Frozen plan digest'), uniqueAssessment.manifest_sha256]] : []),
                ].map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}
              </dl>}
              {revealBinding && uniqueAssessment && <>
                <p><strong>{t('冻结计划要求的证据', 'Evidence required by the frozen plan')}</strong></p>
                <dl>
                  {uniqueAssessment.manifest.scenarios.find(item => item.case.id === activeCase?.id)?.checks.map(check => (
                    <div key={check.id}><dt>{check.condition}</dt><dd>{check.required_evidence}</dd></div>
                  ))}
                </dl>
              </>}
            </details>}
            <div className="p2-pair">
              <span>{t('证据与未知项', 'Evidence & unknowns')}</span>
              <b>{previewEvidenceText}</b>
            </div>
            <div className="p2-pair">
              <span>
                {mode === 'trial'
                  ? t('调用与外发', 'Calls & outbound')
                  : t('调用、外发与费用', 'Calls, outbound & cost')}
              </span>
              <b>{previewCallsAndOutboundText}</b>
            </div>
            {mode === 'trial' && (
              <div className="p2-pair">
                <span>{t('费用与上限', 'Cost & cap')}</span>
                <b>{previewCostText}</b>
              </div>
            )}
          </div>

          {/* 调用助手路径的可选只读服务端计划与核价区 */}
          {mode === 'trial' && projectPermitted && snapshot && effectiveAgentVersion && !invalidDeepLinkMessage && (
            <div className="p2-server-box">
              <strong>{t('服务端只读计划与核价', 'Read-only server plan & quote')}</strong>

              {serverBinding.status === 'unique' ? (
                <>
                  <p className="p2-hint">
                    {isAuthRefreshFailed
                      ? t(
                          '当前权限核对失败，服务端核价已暂停；请先点击下方「重试读取」恢复权限验证。',
                          'Permission check failed and server quoting is paused; click "Retry loading" below first.',
                        )
                      : isReverifyingAccess
                        ? t(
                            '正在重新核对项目与版本权限，核对通过前暂不可发起服务端核价。',
                            'Re-verifying project and version permissions; server quoting is paused until verified.',
                          )
                        : serverPreviewState.status === 'stale_role'
                          ? t(
                              '权限已变更，原服务端报价已退役；请重新核对只读报价（不产生调用或写入）。',
                              'Permissions changed and the previous quote was retired; re-verify a fresh read-only quote below.',
                            )
                          : t(
                              '已唯一匹配冻结计划，可点击下方按钮核对服务端只读报价（不产生调用或写入）。',
                              'Unique frozen plan matched. Click below to fetch a read-only server quote (no calls or writes).',
                            )}
                  </p>
                  <button
                    type="button"
                    className="p2-btn-secondary"
                    disabled={
                      serverPreviewState.status === 'loading' ||
                      isReverifyingAccess ||
                      isAuthRefreshFailed ||
                      !authReverifiedSuccess
                    }
                    onClick={() => void handleVerifyServerPreview()}
                  >
                    <RefreshCw size={15} aria-hidden="true" />
                    {serverPreviewState.status === 'loading'
                      ? t('正在核对服务端只读预览…', 'Verifying read-only server preview…')
                      : activeServerPreview || serverPreviewState.status === 'stale_role'
                        ? t('重新核对服务端预览', 'Re-verify server preview')
                        : t('核对服务端预览', 'Verify server preview')}
                  </button>
                </>
              ) : serverBinding.status === 'ambiguous' || serverBinding.status === 'incomplete' ? (
                <p className="p2-hint">{serverBinding.reason}</p>
              ) : serverBinding.status === 'loading' ? (
                <p className="p2-hint">{t('正在核对适用的冻结计划与连接…', 'Checking bound frozen plans and connections…')}</p>
              ) : (
                <p className="p2-hint">
                  {t(
                    '当前方案与助手版本未匹配到已冻结的服务端计划（不按名称猜配、不自动新建）；上方展示本地只读摘要，服务端费用记为未知。',
                    'No frozen server plan matches this plan and assistant version (never guessed by name or auto-created). Showing local read-only summary with unknown server cost.',
                  )}
                </p>
              )}

              {isAuthRefreshFailed && (
                <div role="alert" className="p2-error">
                  <span>
                    {t(
                      '权限重查失败，已暂停当前报价并作废原确认；您的输入已保留，请先重试读取权限。',
                      'Permission recheck failed; active quote suspended and confirmation invalidated. Your input is preserved—retry loading.',
                    )}
                  </span>
                  <button type="button" className="p2-link-btn" onClick={handleRetryAllTrialQueries}>
                    <RefreshCw size={14} aria-hidden="true" />
                    {t('重试读取', 'Retry loading')}
                  </button>
                </div>
              )}

              {serverPreviewState.status === 'error' && (
                <div role="alert" className="p2-error">
                  <span>{serverPreviewState.message}</span>
                  {serverPreviewState.previousPlanSha256 && (
                    <small>
                      {t(
                        `此前报价（${shortDigest(serverPreviewState.previousPlanSha256)}）已失效，仅供参考，不可继续确认。`,
                        `Previous quote (${shortDigest(serverPreviewState.previousPlanSha256)}) is invalidated and cannot be confirmed.`,
                      )}
                    </small>
                  )}
                </div>
              )}

              {serverPreviewState.status === 'mismatch' && (
                <div role="alert" className="p2-error">
                  <span>
                    {t(
                      `服务端预览响应绑定不符（失配字段：${serverPreviewState.mismatches.join(', ')}），已拒绝展示并阻止确认。`,
                      `Server preview response binding mismatch (${serverPreviewState.mismatches.join(', ')}); rejected and confirmation blocked.`,
                    )}
                  </span>
                </div>
              )}

              {serverPreviewState.status === 'malformed' && (
                <div role="alert" className="p2-error">
                  <span>
                    {t(
                      '服务端预览返回的结构、金额或预留存在矛盾或异常，已拒绝展示并阻止确认；当前输入已保留，请重试核对。',
                      'Server preview returned an incomplete structure or inconsistent amount/reserve; rejected and confirmation blocked. Your input is preserved—retry verification.',
                    )}
                  </span>
                </div>
              )}

              {activeServerPreview && budgetEvaluation && (
                <details className="p2-details-box">
                  <summary>
                    {t('服务端只读计划与技术依据', 'Server plan & technical details')} ·{' '}
                    <code>{shortDigest(activeServerPreview.plan_sha256)}</code>
                  </summary>
                  <dl className="p2-details-dl">
                    <div>
                      <dt>{t('计划摘要', 'Plan digest')}</dt>
                      <dd>
                        <code>{activeServerPreview.plan_sha256}</code>
                      </dd>
                    </div>
                    {quoteAmounts ? <>
                    <div>
                      <dt>{t('检索费用', 'Lookup')}</dt>
                      <dd>
                        {activeServerPreview.plan.pricing.lookup.charge.kind === 'estimated' &&
                        activeServerPreview.plan.pricing.lookup.charge.amount_micros !== null
                          ? `${t('估算', 'Est.')} ${formatMicrosAmount(activeServerPreview.plan.pricing.lookup.charge.amount_micros, activeServerPreview.plan.pricing.lookup.charge.currency)}`
                          : `${t('未知', 'Unknown')} (${t('预留', 'reserve')} ${formatMicrosAmount(activeServerPreview.plan.pricing.lookup.reserve_micros, activeServerPreview.plan.pricing.lookup.charge.currency)})`}
                      </dd>
                    </div>
                    <div>
                      <dt>{t('被测回答', 'Participant')}</dt>
                      <dd>
                        {activeServerPreview.plan.pricing.participant.charge.kind === 'estimated' &&
                        activeServerPreview.plan.pricing.participant.charge.amount_micros !== null
                          ? `${t('估算', 'Est.')} ${formatMicrosAmount(activeServerPreview.plan.pricing.participant.charge.amount_micros, activeServerPreview.plan.pricing.participant.charge.currency)}`
                          : `${t('未知', 'Unknown')} (${t('预留', 'reserve')} ${formatMicrosAmount(activeServerPreview.plan.pricing.participant.reserve_micros, activeServerPreview.plan.pricing.participant.charge.currency)})`}
                      </dd>
                    </div>
                    <div>
                      <dt>{t('评审核对', 'Evaluator')}</dt>
                      <dd>
                        {activeServerPreview.plan.pricing.evaluator.charge.kind === 'estimated' &&
                        activeServerPreview.plan.pricing.evaluator.charge.amount_micros !== null
                          ? `${t('估算', 'Est.')} ${formatMicrosAmount(activeServerPreview.plan.pricing.evaluator.charge.amount_micros, activeServerPreview.plan.pricing.evaluator.charge.currency)}`
                          : `${t('未知', 'Unknown')} (${t('预留', 'reserve')} ${formatMicrosAmount(activeServerPreview.plan.pricing.evaluator.reserve_micros, activeServerPreview.plan.pricing.evaluator.charge.currency)})`}
                      </dd>
                    </div>
                    <div>
                      <dt>{t('服务端总预留', 'Server total reserve')}</dt>
                      <dd>{formatMicrosAmount(quoteAmounts.reserveTotalMicros, quoteAmounts.quoteCurrency)}</dd>
                    </div>
                    </> : <div><dt>{t('报价币种', 'Quote currencies')}</dt><dd>{quoteCurrencyIssue}</dd></div>}
                    <div>
                      <dt>{t('执行器与价目', 'Runner & pricing')}</dt>
                      <dd>
                        {activeServerPreview.plan.runner} · {activeServerPreview.plan.price_version}
                      </dd>
                    </div>
                    <div>
                      <dt>{t('执行身份', 'Execution identity')}</dt>
                      <dd>
                        <code>{activeServerPreview.plan.access.identity}</code> · {activeServerPreview.plan.access.allowed_actions}
                      </dd>
                    </div>
                    <div>
                      <dt>{t('检索资料快照', 'Lookup material')}</dt>
                      <dd>
                        {activeServerPreview.plan.source.title} ({activeServerPreview.plan.source.source_id}/
                        {activeServerPreview.plan.source.version_id} p.{activeServerPreview.plan.source.page})
                      </dd>
                    </div>
                  </dl>
                </details>
              )}
            </div>
          )}

          {/* 权限重查暂停 / 确认作废 / 阻断告警 */}
          {isReverifyingAccess && (
            <div className="p2-warn" role="status">
              <RefreshCw size={16} aria-hidden="true" />
              <span>
                {t(
                  '正在重新核对项目与版本权限，核对通过前暂停确认状态…',
                  'Re-verifying project and version permissions; confirmation is paused until verified…',
                )}
              </span>
            </div>
          )}

          {showInvalidatedNotice && !isReverifyingAccess && (
            <div className="p2-warn" role="status">
              <TriangleAlert size={17} aria-hidden="true" />
              <span>
                {t(
                  '条件已变化，原确认已作废。即使改回原值也不会恢复旧确认，请重新核对预览后再确认。',
                  'Conditions changed; previous confirmation invalidated. Reverting values will not resurrect it—review and confirm again.',
                )}
              </span>
            </div>
          )}

          {mode === 'trial' && trialBlocker && !isReverifyingAccess && (
            <div className="p2-warn" role="status">
              <TriangleAlert size={17} aria-hidden="true" />
              <span>{trialBlocker}</span>
            </div>
          )}

          {/* 底部动作区：已确认态展示单一回执（V-03），无重复主按钮 */}
          <div className="p2-submit-area">
            {mode === 'trial' ? (
              showConfirmedReceipt && confirmationState.status === 'confirmed' ? (
                <div className="p2-confirmed" role="status">
                  <div className="p2-confirmed-head">
                    <CheckCircle2 size={17} aria-hidden="true" />
                    <span>
                      {t('已锁定本次预览确认（只确认预览，不执行）', 'Preview confirmation locked (preview only, no execution)')}
                    </span>
                  </div>
                  <span>
                    {confirmationState.receipt.scenarioLabel} · {confirmationState.receipt.caseLabel} ·{' '}
                    {confirmationState.receipt.assistantLabel}
                  </span>
                  <span>
                    {quoteAmounts
                      ? `${t('服务端总预留', 'Server reserve')} ${formatMicrosAmount(quoteAmounts.reserveTotalMicros, quoteAmounts.quoteCurrency)}`
                      : t('服务端费用未知', 'Server cost unknown')}
                    {' · '}{t('本地上限', 'Local cap')} {parsedBudget.ok ? formatCentsAmount(parsedBudget.cents, currency) : '—'}
                  </span>
                  <div className="p2-between">
                    <small>
                      {t('确认编号', 'Receipt')} {confirmationState.receipt.shortFingerprint} ·{' '}
                      {t('0 次外发调用、0 项业务写入', '0 outbound calls, 0 writes')}
                    </small>
                    <button
                      type="button"
                      className="p2-link-btn"
                      onClick={() => setConfirmationState({ status: 'idle' })}
                    >
                      {t('取消本次确认', 'Clear confirmation')}
                    </button>
                  </div>
                </div>
              ) : (
                <>
                  <button
                    type="button"
                    className="p2-btn-primary"
                    disabled={!trialConfirmReady}
                    onClick={handleConfirmTrialPreview}
                  >
                    <ShieldCheck size={16} aria-hidden="true" />
                    {t('确认本次预览条件（不执行）', 'Confirm preview only (no run)')}
                  </button>
                  <p className="p2-submit-note">
                    {t(
                      '预览与确认分离：切换方式、按回车或刷新均不会执行或写入；点击上方按钮仅锁定本次只读预览。',
                      'Preview and confirmation are separated: switching methods, pressing Enter, or reloading never executes or writes.',
                    )}
                  </p>
                </>
              )
            ) : (
              <>
                <button
                  type="submit"
                  className="p2-btn-primary"
                  disabled={mode === 'local' ? !localReady : !importReady}
                >
                  <span>
                    {mode === 'import'
                      ? t('导入并本地检查', 'Import and check locally')
                      : t('检查这一题', 'Check answer')}
                  </span>
                  <ArrowRight size={16} aria-hidden="true" />
                </button>
                <p className="p2-submit-note">
                  {mode === 'import'
                    ? t(
                        '仅在浏览器本地核对这条记录，不调用模型、不写入项目库。',
                        'Verified locally in browser only; no model calls or project writes.',
                      )
                    : t(
                        '仅本地检查，不调用模型、不扣费；刷新页面清空，不计项目成绩。',
                        'Local only, zero model calls or charges; cleared on reload, unscored.',
                      )}
                </p>
              </>
            )}
          </div>
        </aside>
        )}
      </form>
      </section>
    </ProjectImportProvider>
  )
}
