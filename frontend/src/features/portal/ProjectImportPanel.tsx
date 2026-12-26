/**
 * P02「导入项目」视图（方案 A · 摘要优先）：
 * 左侧核对导入记录与目标绑定，右侧项目导入预览卡、授权勾选、保存与项目运行记录回读。
 *
 * 导入只是把提交方声明的记录保存到已冻结计划；不触发助手调用、不产生平台执行、不计费。
 */
import {
  createContext,
  useContext,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ChangeEvent,
  type ReactNode,
  type RefObject,
} from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Link } from 'react-router'
import { useLiquidSwitch } from './useLiquidSwitch'
import { ArrowRight, CheckCircle2, Layers, LockKeyhole, RefreshCw, ShieldCheck, TriangleAlert } from 'lucide-react'
import {
  browserSessionRevision,
  getAssessmentRun,
  getCurrentUser,
  getProject,
  importAssessmentRun,
  listAssessmentRuns,
  listAssessments,
  projectQuery,
  ProjectRequestError,
  readAssessment,
  readVersionConnection,
  versionConnectionQuery,
  type AssessmentRunSummary,
  type FrozenAssessment,
  type FrozenAssessmentRun,
  type VersionConnection,
} from '@/api/client'
import { LoginLink } from '../auth/SessionAccess'
import { projectRunsHref } from './projectRunRoutes'
import { workspaceHref } from './workspaceNavigation'
import {
  consentSignature,
  describeFrozenPlan,
  describeImportTarget,
  describeRunSummary,
  isConsentValid,
  isStaleSaveResponse,
  matchesImportedRun,
  matchesRunBinding,
  MAX_IMPORT_BYTES,
  parseProjectImportRecord,
  resolveBuildMatch,
  resolveSaveBlocker,
  sampleImportText,
  summarizeImportRecord,
  type BuildMatchState,
  type FrozenPlanOption,
  type ImportAccessState,
  type ImportRecordSummary,
  type ImportSavePhase,
  type ImportSaveSnapshot,
  type ImportTarget,
  type ProjectImportParseErrorCode,
  type ProjectImportParseResult,
  type SaveBlocker,
} from './projectImport'

export type ImportDestination = 'local' | 'project'

type ImportConfirmation = { signature: string; userId: string; revision: string | null }

export function ImportDestinationSwitch({
  value,
  onChange,
  english,
}: {
  value: ImportDestination
  onChange: (next: ImportDestination) => void
  english: boolean
}) {
  const t = (zh: string, en: string) => (english ? en : zh)
  const switchRef = useLiquidSwitch<HTMLDivElement>(value, english ? 'en' : 'zh')
  return (
    <div className="p2-import-choice">
      <span>{t('保存位置', 'Destination')}</span>
      <div ref={switchRef} role="group" aria-label={t('保存位置', 'Destination')}>
        <button type="button" aria-pressed={value === 'local'} onClick={() => onChange('local')}>
          {t('仅本地检查', 'Local only')}
        </button>
        <button type="button" aria-pressed={value === 'project'} onClick={() => onChange('project')}>
          {t('导入项目', 'Project')}
        </button>
      </div>
    </div>
  )
}

function shortDigest(value: string): string {
  return value ? value.slice(0, 12) : '—'
}

function parseErrorMessage(
  code: ProjectImportParseErrorCode,
  detail: string | undefined,
  english: boolean,
): string {
  const zh: Record<ProjectImportParseErrorCode, string> = {
    empty: '请先粘贴一条已脱敏的运行记录。',
    invalid_json: 'JSON 格式不完整，请检查引号与括号。',
    not_object: '仅支持单条 JSON 对象，不支持数组或标量。',
    unexpected_field: '记录含未声明字段' + (detail ? '（' + detail + '）' : '') + '，请按运行记录样例核对。',
    forbidden_execution: '记录不得自带平台执行关联（execution），导入只接受提交方声明。',
    invalid_run_id: '运行编号须为 1–96 位字母、数字、点、下划线或连字符。',
    invalid_source: 'source 仅支持 synthetic 或 imported。',
    invalid_coverage: 'coverage 仅支持 complete 或 partial。',
    invalid_status: 'status 仅支持 completed、failed、running 或 unknown。',
    invalid_metadata: (detail === 'collector' ? 'collector 须为运行编号。' : 'final_output_summary 须为不超过 2000 字的摘要文本。'),
    invalid_steps: '步骤结构无效，请核对字段、类型和时间。',
    duplicate_step_id: '步骤编号重复' + (detail ? '（' + detail + '）' : '') + '。',
    invalid_step_kind: '步骤类型须为 node、retrieval、rerank、tool 或 model' + (detail ? '（' + detail + '）' : '') + '。',
    invalid_step_status: '步骤状态须为 completed、failed、running 或 unknown' + (detail ? '（' + detail + '）' : '') + '。',
    invalid_step_trace: '步骤轨迹须含合法尝试编号' + (detail ? '（' + detail + '）' : '') + '。',
    too_many_steps: '步骤最多 100 步。',
    invalid_framework_capture: '框架采集声明须含框架、版本、采集方式、来源与至少一条合法尝试记录。',
    invalid_annotations: '标注须含合法 source_ref、schema_version "1"，答复、引用、材料链与访问记录须符合契约。',
    invalid_missing_steps: 'missing_step_ids 须为最多 100 项的运行编号数组。',
    invalid_time: 'started_at 与 ended_at 须为带时区的 ISO 时间' + (detail ? '（' + detail + '）' : '') + '。',
    too_large: '记录超过 256 KiB UTF-8 上限。',
  }
  const en: Record<ProjectImportParseErrorCode, string> = {
    empty: 'Paste one redacted run record first.',
    invalid_json: 'Incomplete JSON. Check quotes and brackets.',
    not_object: 'Only a single JSON object is supported.',
    unexpected_field: 'Undeclared field' + (detail ? ' (' + detail + ')' : '') + '; check the record sample.',
    forbidden_execution: 'A record must not carry a platform execution link (execution); imports are declarations only.',
    invalid_run_id: 'Run ID must be 1–96 characters of letters, digits, dot, underscore or hyphen.',
    invalid_source: 'source must be synthetic or imported.',
    invalid_coverage: 'coverage must be complete or partial.',
    invalid_status: 'status must be completed, failed, running or unknown.',
    invalid_metadata: detail === 'collector'
      ? 'collector must be a run ID.'
      : 'final_output_summary must be summary text of at most 2000 characters.',
    invalid_steps: 'Invalid step structure. Check fields, types and times.',
    duplicate_step_id: 'Duplicate step ID' + (detail ? ' (' + detail + ')' : '') + '.',
    invalid_step_kind: 'Step kind must be node, retrieval, rerank, tool or model' + (detail ? ' (' + detail + ')' : '') + '.',
    invalid_step_status: 'Step status must be completed, failed, running or unknown' + (detail ? ' (' + detail + ')' : '') + '.',
    invalid_step_trace: 'Step trace needs a valid attempt ID' + (detail ? ' (' + detail + ')' : '') + '.',
    too_many_steps: 'At most 100 steps are accepted.',
    invalid_framework_capture: 'framework_capture needs framework, version, capture_method, source_ref and at least one valid attempt.',
    invalid_annotations: 'annotations need a valid source_ref, schema_version "1", and contract-shaped answer, citation, material steps and access records.',
    invalid_missing_steps: 'missing_step_ids must be an array of at most 100 run IDs.',
    invalid_time: 'started_at and ended_at must be timezone-aware ISO times' + (detail ? ' (' + detail + ')' : '') + '.',
    too_large: 'The record exceeds the 256 KiB UTF-8 limit.',
  }
  return (english ? en : zh)[code]
}

function saveErrorMessage(error: unknown, english: boolean): string {
  if (error instanceof ProjectRequestError) {
    const detail = typeof error.detail === 'string' ? error.detail.trim() : ''
    switch (error.status) {
      case 401:
        return english
          ? 'Session expired; sign in again before saving.'
          : '登录已失效，请重新登录后再保存。'
      case 403:
        return english
          ? 'Project write permission is missing or expired; saving is disabled.'
          : '项目写权限缺失或已失效，已停用保存。'
      case 404:
        return english
          ? 'The target plan or case was not found, or you have no access.'
          : '目标计划或题目不存在，或无权访问。'
      case 409:
        return english
          ? 'This run ID is already bound to different content; use a new run_id.'
          : '该运行编号已固定其他内容，请更换 run_id 后重试。'
      case 413:
        return english ? 'The record exceeds the 256 KiB limit.' : '记录超过 256 KiB 上限。'
      case 415:
        return english ? 'Only JSON run records can be imported.' : '仅接受 JSON 运行记录。'
      case 422:
        return detail || (english
          ? 'Check fields, step kinds and lengths against the record sample, and confirm redaction.'
          : '请使用运行记录样例核对字段、步骤类型和长度，并确认材料已脱敏。')
      case 503:
        return english
          ? 'The record service is temporarily unavailable; your input is preserved.'
          : '评测记录服务暂不可用，当前输入已保留。'
      default:
        return detail || (english ? 'Save failed (HTTP ' + error.status + ').' : '保存失败（状态码 ' + error.status + '）。')
    }
  }
  return english
    ? 'Network error; your input and run ID are preserved.'
    : '网络异常，当前输入与原运行编号已保留。'
}

type ImportContextValue = {
  english: boolean
  t: (zh: string, en: string) => string
  authenticated: boolean
  project: string
  projectName: string
  plansLoading: boolean
  plansFailed: boolean
  retryPlans: () => void
  plans: readonly FrozenAssessment[]
  plan: FrozenAssessment | null
  planOption: FrozenPlanOption | null
  selectPlan: (assessmentId: string) => void
  caseId: string
  selectCase: (caseId: string) => void
  target: ImportTarget | null
  recordText: string
  replaceRecord: (next: string) => void
  parsed: ProjectImportParseResult
  summary: ImportRecordSummary | null
  buildMatch: BuildMatchState
  consent: boolean
  canConfirm: boolean
  setConsent: (checked: boolean) => void
  blocker: SaveBlocker | null
  phase: ImportSavePhase
  errorMessage: string | null
  savedRunId: string | null
  savedSha256: string | null
  save: () => void
  uploadError: string | null
  setUploadError: (message: string | null) => void
  runs: readonly AssessmentRunSummary[] | null
  runsLoading: boolean
  runsFailed: boolean
  retryRuns: () => void
  access: ImportAccessState
  needsAccessRecheck: boolean
  retryAccess: () => void
  readRun: (row: AssessmentRunSummary, signal: AbortSignal) => Promise<FrozenAssessmentRun>
  checkUnknown: () => void
}

const ProjectImportContext = createContext<ImportContextValue | null>(null)

function useProjectImport(): ImportContextValue {
  const value = useContext(ProjectImportContext)
  if (!value) throw new Error('ProjectImportPanel must be rendered inside ProjectImportProvider')
  return value
}

function importWriteAccess(
  projectRole: VersionConnection['access']['role'] | null | undefined,
  connection: VersionConnection,
  plan: FrozenAssessment,
): 'write' | 'readonly' | 'unverified' {
  const { registration, access } = connection
  const { project_id, version, environment } = plan.manifest
  if (registration?.project_id !== project_id || registration.agent_id !== version.agent_id ||
    registration.version_id !== version.id || registration.build_sha256 !== version.build_sha256 ||
    registration.environment_id !== environment.id || !access) return 'unverified'
  const { role, can_write } = access
  const writable = role === 'admin' || role === 'member'
  if ((!writable && role !== 'readonly') || can_write !== writable ||
    (projectRole != null && projectRole !== role)) return 'unverified'
  return writable ? 'write' : 'readonly'
}

export function ProjectImportProvider({
  active,
  project,
  english,
  userId,
  readable,
  canReadProjectNow,
  recheckAccess,
  children,
}: {
  active: boolean
  project: string
  english: boolean
  userId: string | undefined
  readable: boolean
  canReadProjectNow: (project: string) => boolean
  recheckAccess: () => void
  children: ReactNode
}) {
  const authenticated = Boolean(userId)
  const t = (zh: string, en: string) => (english ? en : zh)
  const cache = useQueryClient()
  const [selectedAssessmentId, setSelectedAssessmentId] = useState('')
  const [selectedCaseId, setSelectedCaseId] = useState('')
  const [recordText, setRecordText] = useState('')
  const [confirmation, setConfirmation] = useState<ImportConfirmation | null>(null)
  const [phase, setPhase] = useState<ImportSavePhase>('idle')
  const [errorMessage, setErrorMessage] = useState<string | null>(null)
  const [savedRunId, setSavedRunId] = useState<string | null>(null)
  const [savedSha256, setSavedSha256] = useState<string | null>(null)
  const [uploadError, setUploadError] = useState<string | null>(null)
  const [checkFailure, setCheckFailure] = useState<'denied' | 'failed' | null>(null)
  const saveSeqRef = useRef(0)
  const operationRef = useRef<number | null>(null)
  const mountedRef = useRef(true)
  // 当前目标的最新快照：迟到响应必须与它比对，才不会覆盖新目标的预览态。
  const latestTargetRef = useRef<ImportSaveSnapshot>({
    projectId: project,
    assessmentId: '',
    caseId: '',
    recordText: '',
  })

  useLayoutEffect(() => {
    mountedRef.current = true
    return () => {
      mountedRef.current = false
      saveSeqRef.current += 1
    }
  }, [])

  const enabled = active && authenticated && readable && Boolean(project)

  // 切换项目等于换目标：在途响应立即失效，旧目标的结果不得落到新项目上。
  useLayoutEffect(() => {
    saveSeqRef.current += 1
    operationRef.current = null
    setSelectedAssessmentId('')
    setSelectedCaseId('')
    setRecordText('')
    setUploadError(null)
    setConfirmation(null)
    setPhase('idle')
    setErrorMessage(null)
    setSavedRunId(null)
    setSavedSha256(null)
    setCheckFailure(null)
  }, [project, userId])

  // Leaving the project destination drops the staged record and any granted consent.
  useLayoutEffect(() => {
    if (active) return
    saveSeqRef.current += 1
    operationRef.current = null
    setSelectedAssessmentId('')
    setSelectedCaseId('')
    setRecordText('')
    setConfirmation(null)
    setPhase('idle')
    setErrorMessage(null)
    setSavedRunId(null)
    setSavedSha256(null)
    setUploadError(null)
    setCheckFailure(null)
  }, [active])

  const plansQuery = useQuery({
    queryKey: ['b06-import-plans', project] as const,
    queryFn: async ({ signal }): Promise<FrozenAssessment[]> => {
      const summaries = await listAssessments(project, signal)
      return Promise.all(summaries.map((item) => readAssessment(project, item.id, signal)))
    },
    enabled,
    staleTime: 0,
    gcTime: 60_000,
  })

  const projectDetailQuery = useQuery({
    ...projectQuery(project),
    enabled,
    staleTime: 0,
    gcTime: 60_000,
  })
  const resolvedProjectName = projectDetailQuery.data?.name ?? project

  const plans = useMemo(() => plansQuery.data ?? [], [plansQuery.data])
  const plan = useMemo(() => {
    if (plans.length === 0) return null
    if (!selectedAssessmentId) return plans[0]
    return plans.find((item) => item.manifest.id === selectedAssessmentId) ?? null
  }, [plans, selectedAssessmentId])
  const planOption = useMemo(() => (plan ? describeFrozenPlan(plan, resolvedProjectName) : null), [plan, resolvedProjectName])
  const caseId = useMemo(() => {
    if (!plan) return ''
    const ids = plan.manifest.scenarios.map((scenario) => scenario.case.id)
    if (selectedCaseId && ids.includes(selectedCaseId)) return selectedCaseId
    return ids[0] ?? ''
  }, [plan, selectedCaseId])
  const target = useMemo(() => (plan && caseId ? describeImportTarget(plan, caseId) : null), [plan, caseId])

  // 当前目标的最新快照：在渲染期同步更新，迟到响应必须与它比对，才不会覆盖新目标的预览态。
  latestTargetRef.current = {
    projectId: project,
    assessmentId: plan?.manifest.id ?? '',
    caseId,
    recordText,
  }

  const planVersion = plan?.manifest.version ?? null
  const accessQuery = useQuery({
    ...versionConnectionQuery(project, planVersion?.agent_id ?? '', planVersion?.id ?? ''),
    enabled: enabled && Boolean(planVersion),
  })
  const detail = projectDetailQuery.data
  const observedAccess = plan && detail?.id === project && accessQuery.data
    ? importWriteAccess(detail.member_role, accessQuery.data, plan) : 'unverified'
  const canWrite = observedAccess === 'write'
  const writeDenied = checkFailure === 'denied'
  const access: ImportAccessState = !planVersion || projectDetailQuery.isPending || projectDetailQuery.isFetching ||
    accessQuery.isPending || accessQuery.isFetching
    ? 'pending'
    : checkFailure === 'failed' || projectDetailQuery.isError || accessQuery.isError || observedAccess === 'unverified'
      ? 'failed'
      : 'ready'

  const runsQuery = useQuery({
    queryKey: ['b06-import-runs', project, plan?.manifest.id ?? '', caseId] as const,
    queryFn: ({ signal }) =>
      listAssessmentRuns(project, { assessment_id: plan!.manifest.id, case_id: caseId }, signal),
    enabled: enabled && Boolean(plan) && Boolean(caseId),
    staleTime: 0,
    gcTime: 60_000,
  })

  const parsed = useMemo(() => parseProjectImportRecord(recordText), [recordText])
  const summary = useMemo(() => (parsed.ok ? summarizeImportRecord(parsed.record) : null), [parsed])
  const buildMatch = useMemo(() => resolveBuildMatch(summary, plan), [summary, plan])
  const revision = browserSessionRevision()
  const targetKey = JSON.stringify([project, plan?.manifest.id, plan?.manifest_sha256, caseId,
    planVersion?.agent_id, planVersion?.id, planVersion?.build_sha256])
  const currentSignature = consentSignature(recordText, targetKey, caseId)
  const consent = confirmation !== null && confirmation.userId === userId && confirmation.revision === revision &&
    isConsentValid(confirmation.signature, currentSignature)

  const saveInputs = {
    parsed: uploadError ? ({ ok: false, code: 'invalid_metadata' } as const) : parsed,
    plan,
    caseId,
    buildMatch,
    authenticated,
    access,
    canWrite,
    writeDenied,
    consent,
    phase,
  }
  const blocker = resolveSaveBlocker(saveInputs)
  const latestSave = useRef({ enabled, userId, targetKey, confirmation, canReadProjectNow })
  latestSave.current = { enabled, userId, targetKey, confirmation, canReadProjectNow }
  const needsAccessRecheck = enabled && Boolean(planVersion) && (writeDenied || access === 'failed')
  const canConfirm = Boolean(enabled && target && summary && !uploadError && buildMatch !== 'mismatch' &&
    revision !== undefined && access === 'ready' && canWrite && !writeDenied && blocker !== 'saving' && phase !== 'conflict')

  useLayoutEffect(() => {
    if (!confirmation || enabled && access === 'ready' && canWrite && consent) return
    setConfirmation(null)
  }, [access, canWrite, confirmation, consent, enabled])

  function resetOutcome() {
    // 换记录、换计划或换题目都会让在途响应过期：旧目标的结果不得覆盖新目标。
    saveSeqRef.current += 1
    operationRef.current = null
    setPhase('idle')
    setErrorMessage(null)
    setSavedRunId(null)
    setSavedSha256(null)
  }

  function replaceRecord(next: string) {
    setRecordText(next)
    setConfirmation(null)
    setUploadError(null)
    resetOutcome()
  }

  function selectPlan(next: string) {
    setSelectedAssessmentId(next)
    setSelectedCaseId('')
    setConfirmation(null)
    resetOutcome()
  }

  function selectCase(next: string) {
    setSelectedCaseId(next)
    setConfirmation(null)
    resetOutcome()
  }

  function setConsent(checked: boolean) {
    const currentRevision = browserSessionRevision()
    if (operationRef.current !== null) return
    setConfirmation(checked && canConfirm && userId && currentRevision === revision && currentRevision !== undefined &&
      canReadProjectNow(project) ? { signature: currentSignature, userId, revision: currentRevision } : null)
  }

  function viewGuard(currentRevision: string | null | undefined) {
    return () => mountedRef.current && latestSave.current.enabled && latestSave.current.userId === userId &&
      latestSave.current.targetKey === targetKey && currentRevision !== undefined &&
      browserSessionRevision() === currentRevision && latestSave.current.canReadProjectNow(project)
  }

  async function readRun(row: AssessmentRunSummary, signal: AbortSignal) {
    const valid = viewGuard(browserSessionRevision())
    if (!valid() || !plan || !matchesRunBinding(row.binding, plan, caseId) || !/^[a-f0-9]{64}$/.test(row.sha256)) {
      throw new Error('Run selection could not be verified')
    }
    const account = await getCurrentUser(signal, { requireReadableRevision: true })
    if (!valid() || account.user?.id !== userId) throw new Error('Run access changed')
    const run = await getAssessmentRun(project, row.run_id, signal)
    if (!valid() || !matchesRunBinding(run.snapshot.binding, plan, caseId) || run.sha256 !== row.sha256 ||
      run.snapshot.evidence.run_id !== row.run_id) throw new Error('Run does not match the list entry')
    return run
  }

  async function runImport(action: 'save' | 'recheck' | 'find') {
    if (operationRef.current !== null || !enabled || !userId || !plan || plan.manifest.project_id !== project || !planVersion || !caseId) return
    if (action === 'save' && (blocker || !confirmation || !parsed.ok || !target || phase === 'saved' || phase === 'conflict')) return
    if (action === 'recheck' && (!needsAccessRecheck || access === 'pending')) return
    if (action === 'find' && (phase !== 'unknown' || !parsed.ok)) return
    const currentRevision = action === 'save' ? confirmation?.revision : browserSessionRevision()
    const valid = viewGuard(currentRevision)
    if (!valid()) {
      setConfirmation(null)
      return
    }
    const seq = ++saveSeqRef.current
    operationRef.current = seq
    const snapshot: ImportSaveSnapshot = {
      projectId: project,
      assessmentId: plan.manifest.id,
      caseId,
      recordText,
    }
    const sameOperation = () => !isStaleSaveResponse({
        mounted: mountedRef.current,
        seq,
        currentSeq: saveSeqRef.current,
        snapshot,
        current: latestTargetRef.current,
      })
    const stillAuthorized = () => sameOperation() && valid() &&
      (action !== 'save' || latestSave.current.confirmation === confirmation)
    const knownConflict = phase === 'conflict'
    if (!knownConflict) setPhase('checking')
    setErrorMessage(null)
    const signal = AbortSignal.timeout(8_000)
    let submitted = false
    try {
      if (action === 'find' && parsed.ok) {
        const rows = await listAssessmentRuns(project, { assessment_id: snapshot.assessmentId, case_id: caseId }, signal)
        if (!stillAuthorized()) return
        const row = rows.find(item => item.run_id === parsed.record.run_id)
        const found = row ? await readRun(row, signal) : null
        if (!stillAuthorized()) return
        if (!found) {
          setPhase('unknown')
          setErrorMessage(t('暂未找到原记录，可按原编号重试。', 'No matching record was found. You can retry with the same ID.'))
          return
        }
        if (!matchesImportedRun(found, plan, caseId, parsed.record)) {
          setConfirmation(null)
          setPhase('conflict')
          void runsQuery.refetch()
          return
        }
        setSavedRunId(found.snapshot.evidence.run_id)
        setSavedSha256(found.sha256)
        setPhase('saved')
        void runsQuery.refetch()
        return
      }
      const account = await getCurrentUser(signal, { requireReadableRevision: true })
      if (!stillAuthorized()) return
      if (account.user?.id !== userId || account.user.auth_method !== 'cookie') {
        throw new ProjectRequestError(401)
      }
      const detail = await getProject(project, signal)
      if (!stillAuthorized()) return
      if (detail.id !== project) throw new ProjectRequestError(404)
      if (detail.member_role === 'readonly') throw new ProjectRequestError(403, undefined, 'FORBIDDEN_READONLY_ROLE')
      const connection = await readVersionConnection(project, planVersion.agent_id, planVersion.id, signal)
      if (!stillAuthorized()) return
      const writeAccess = importWriteAccess(detail.member_role, connection, plan)
      if (writeAccess === 'unverified') throw new ProjectRequestError(409)
      if (writeAccess === 'readonly') throw new ProjectRequestError(403, undefined, 'FORBIDDEN_READONLY_ROLE')
      cache.setQueryData(projectQuery(project).queryKey, detail)
      cache.setQueryData(versionConnectionQuery(project, planVersion.agent_id, planVersion.id).queryKey, connection)
      setCheckFailure(null)
      if (action === 'recheck') {
        setConfirmation(null)
        if (!knownConflict) setPhase('idle')
        return
      }
      if (!stillAuthorized() || !parsed.ok || !confirmation) return
      submitted = true
      setPhase('saving')
      const saved = await importAssessmentRun(snapshot.projectId, snapshot.assessmentId, snapshot.caseId,
        parsed.record, confirmation, AbortSignal.timeout(15_000))
      if (!stillAuthorized()) return
      if (!matchesImportedRun(saved, plan, caseId, parsed.record)) {
        setPhase('unknown')
        return
      }
      const listed = await runsQuery.refetch()
      if (!stillAuthorized()) return
      const matching = listed.data?.filter(row => row.run_id === parsed.record.run_id)
      if (!listed.isSuccess || matching?.length !== 1 || matching[0].sha256 !== saved.sha256 ||
        !matchesRunBinding(matching[0].binding, plan, caseId)) {
        setPhase('unknown')
        return
      }
      setPhase('saved')
      setSavedRunId(saved.snapshot.evidence.run_id)
      setSavedSha256(saved.sha256)
    } catch (error: unknown) {
      if (!stillAuthorized()) return
      const expired = error instanceof ProjectRequestError &&
        ([401, 403, 404].includes(error.status) || error.code === 'IMPORT_CONFIRMATION_EXPIRED')
      if (action === 'find') {
        setPhase('unknown')
        setErrorMessage(t('无法核对原记录，请重试读取。', 'Could not verify the original record. Retry the read.'))
      } else if (!submitted || expired) {
        setConfirmation(null)
        setCheckFailure(expired ? 'denied' : 'failed')
        if (!knownConflict) setPhase('failed')
        if (expired) recheckAccess()
        setErrorMessage(t('未能确认当前账号和目标权限。请重新核对并确认。', 'Account and target permissions could not be confirmed. Recheck access and confirm again.'))
      } else if (error instanceof ProjectRequestError && error.code === 'IDEMPOTENCY_CONFLICT') {
        setConfirmation(null)
        setPhase('conflict')
        void runsQuery.refetch()
      } else {
        const unknown = !(error instanceof ProjectRequestError) || error.status >= 500
        setPhase(unknown ? 'unknown' : 'failed')
        setErrorMessage(saveErrorMessage(error, english))
      }
    } finally {
      if (operationRef.current === seq) {
        operationRef.current = null
        if (sameOperation() && !stillAuthorized()) {
          setConfirmation(null)
          if (!knownConflict) setPhase('idle')
        }
      }
    }
  }

  const value: ImportContextValue = {
    english,
    t,
    authenticated,
    project,
    projectName: resolvedProjectName,
    plansLoading: plansQuery.isLoading,
    plansFailed: plansQuery.isError,
    retryPlans: () => void plansQuery.refetch(),
    plans,
    plan,
    planOption,
    selectPlan,
    caseId,
    selectCase,
    target,
    recordText,
    replaceRecord,
    parsed,
    summary,
    buildMatch,
    consent,
    canConfirm,
    setConsent,
    blocker,
    phase,
    errorMessage,
    savedRunId,
    savedSha256,
    save: () => void runImport('save'),
    uploadError,
    setUploadError: (message) => {
      setUploadError(message)
      if (message) {
        setConfirmation(null)
        resetOutcome()
      }
    },
    runs: enabled && runsQuery.isSuccess ? runsQuery.data : null,
    runsLoading: runsQuery.isLoading,
    runsFailed: runsQuery.isError,
    retryRuns: () => void runsQuery.refetch(),
    access,
    needsAccessRecheck,
    retryAccess: () => void runImport('recheck'),
    readRun,
    checkUnknown: () => void runImport('find'),
  }

  return <ProjectImportContext.Provider value={value}>{children}</ProjectImportContext.Provider>
}

function buildMatchLabel(buildMatch: BuildMatchState, t: (zh: string, en: string) => string): string {
  switch (buildMatch) {
    case 'match':
      return t('与计划一致', 'Matches plan')
    case 'mismatch':
      return t('与计划不符', 'Mismatch')
    case 'undeclared':
      return t('未声明，无法核对', 'Not declared')
    case 'unknown_plan':
      return t('未选计划，无法核对', 'No plan selected')
  }
}

export function ProjectImportForm() {
  const {
    t,
    english,
    authenticated,
    project,
    plans,
    plansLoading,
    plansFailed,
    retryPlans,
    plan,
    selectPlan,
    caseId,
    selectCase,
    recordText,
    replaceRecord,
    parsed,
    summary,
    buildMatch,
    uploadError,
    setUploadError,
    projectName,
  } = useProjectImport()
  const planSelectId = useId()
  const caseSelectId = useId()
  const recordId = useId()
  const errorId = useId()
  const fileRef = useRef<HTMLInputElement>(null)
  const editorRef = useRef<HTMLTextAreaElement>(null)
  const focusEditor = useRef(false)
  const fileSeq = useRef(0)
  const [editing, setEditing] = useState(false)

  useEffect(() => {
    if (editing && focusEditor.current) {
      focusEditor.current = false
      editorRef.current?.focus()
    }
  }, [editing])

  function loadRecord(text: string) {
    fileSeq.current += 1
    replaceRecord(text)
    setEditing(false)
  }

  async function onFile(event: ChangeEvent<HTMLInputElement>) {
    const input = event.currentTarget
    const file = input.files?.[0]
    if (!file) return
    const seq = ++fileSeq.current
    if (file.size > MAX_IMPORT_BYTES) {
      setUploadError(t('文件超过 256 KiB 上限，未载入。', 'File exceeds the 256 KiB limit and was not loaded.'))
      input.value = ''
      return
    }
    input.value = ''
    try {
      const text = await file.text()
      if (input.isConnected && seq === fileSeq.current) loadRecord(text)
    } catch {
      if (input.isConnected && seq === fileSeq.current) setUploadError(t('读取文件失败，请重新选择。', 'Could not read the file. Choose it again.'))
    }
  }

  const parseFailed = Boolean(recordText.trim()) && !parsed.ok
  const showEditor = editing || !summary

  return (
    <>
      {!authenticated ? (
        <div className="p2-warn" role="status">
          <LockKeyhole size={17} aria-hidden="true" />
          <div>
            <p>{t('导入项目需要登录，并具备目标项目的写权限。', 'Importing into a project requires sign-in and project write permission.')}</p>
            <div className="p2-inline-actions">
              <LoginLink />
            </div>
          </div>
        </div>
      ) : !project ? (
        <p className="p2-hint" role="status">
          {t('请先从工作区选择一个项目，再导入到已冻结计划。', 'Choose a project in the workspace before importing into a frozen plan.')}
        </p>
      ) : plansLoading ? (
        <p role="status" className="p2-hint">
          {t('正在读取已冻结评测计划…', 'Loading frozen evaluation plans…')}
        </p>
      ) : plansFailed ? (
        <div className="p2-error" role="alert">
          <span>{t('读取已冻结评测计划失败。', 'Failed to load frozen evaluation plans.')}</span>
          <button type="button" className="p2-link-btn" onClick={retryPlans}>
            <RefreshCw size={14} aria-hidden="true" />
            {t('重试读取', 'Retry loading')}
          </button>
        </div>
      ) : plans.length === 0 ? (
        <div className="p2-warn" role="status">
          <TriangleAlert size={17} aria-hidden="true" />
          <div>
            <p>{t('当前项目暂无已冻结评测计划，无法导入记录。', 'This project has no frozen evaluation plan, so records cannot be imported.')}</p>
            <p>{t('请先在「调用助手」方式下冻结评测计划，或联系项目管理员。', 'Freeze a plan under "Try assistant" first, or ask a project admin.')}</p>
          </div>
        </div>
      ) : (
        <div className="p2-import-targets">
          <label className="p2-field" htmlFor={planSelectId}>
            <span>{t('目标冻结计划', 'Target frozen plan')}</span>
            <select
              id={planSelectId}
              value={plan?.manifest.id ?? ''}
              onChange={(event) => selectPlan(event.target.value)}
            >
              {!plan && (
                <option value="" disabled>
                  {t('原选计划已不可用，请重新选择', 'The selected plan is no longer available; choose again')}
                </option>
              )}
              {plans.map((item) => (
                <option key={item.manifest.id} value={item.manifest.id}>
                  {describeFrozenPlan(item, projectName).label}
                </option>
              ))}
            </select>
          </label>

          {plan && (
            <label className="p2-field" htmlFor={caseSelectId}>
              <span>{t('目标题目', 'Target case')}</span>
              <select id={caseSelectId} value={caseId} onChange={(event) => selectCase(event.target.value)}>
                {plan.manifest.scenarios.map((scenario) => (
                  <option key={scenario.case.id} value={scenario.case.id}>
                    {scenario.case.id} · {scenario.case.input_text}
                  </option>
                ))}
              </select>
            </label>
          )}

        </div>
      )}

      {summary && (
        <div className="p2-import-record-bar">
          <div>
            <b>{summary.runId}</b>
            <small>{summary.answerText ? t('有答复', 'Answer included') : t('无答复', 'No answer')} · {t(`${summary.stepCount} 个步骤`, `${summary.stepCount} steps`)}</small>
          </div>
          <button type="button" className="p2-link-btn" aria-expanded={showEditor} onClick={() => {
            if (!editing) focusEditor.current = true
            setEditing(!editing)
          }}>
            {editing ? t('收起 JSON', 'Collapse JSON') : t('更换记录', 'Change record')}
          </button>
        </div>
      )}

      <div className="p2-import-tools">
        <button type="button" className="p2-link-btn" onClick={() => fileRef.current?.click()}>
          {t('上传 JSON 文件', 'Upload JSON file')}
        </button>
        <input
          ref={fileRef}
          type="file"
          accept="application/json,.json"
          className="p2-import-file-input"
          tabIndex={-1}
          onChange={(event) => void onFile(event)}
        />
        <button type="button" className="p2-link-btn" onClick={() => loadRecord(sampleImportText())}>
          {t('填入完整示例', 'Load full sample')}
        </button>
        <button type="button" className="p2-link-btn" disabled={!recordText} onClick={() => loadRecord('')}>
          {t('清空', 'Clear')}
        </button>
      </div>

      {showEditor && (
        <label className="p2-field" htmlFor={recordId}>
          <span>{t('粘贴已脱敏的运行记录 JSON', 'Paste redacted run record JSON')}</span>
          <textarea
            id={recordId}
            ref={editorRef}
            rows={5}
            spellCheck={false}
            value={recordText}
            aria-invalid={parseFailed}
            aria-describedby={parseFailed ? errorId : undefined}
            placeholder={t('粘贴一条运行记录，或填入示例', 'Paste one record or load the sample')}
            onChange={(event) => {
              fileSeq.current += 1
              setEditing(true)
              replaceRecord(event.target.value)
            }}
          />
        </label>
      )}

      {uploadError && (
        <p role="alert" className="p2-error">
          {uploadError}
        </p>
      )}

      {parseFailed && !parsed.ok && (
        <p id={errorId} role="alert" className="p2-error">
          {parseErrorMessage(parsed.code, parsed.detail, english)}
        </p>
      )}

      {!recordText.trim() && (
        <p role="status" className="p2-hint">
          {t('请先粘贴一条已脱敏的运行记录，或点击「填入完整示例」。', 'Paste one redacted run record, or click "Load full sample".')}
        </p>
      )}

      {summary && (
        <>
          <div className="p2-summary p2-import-lines">
            <div className="p2-pair">
              <span>{t('运行编号', 'Run ID')}</span>
              <b>{summary.runId}</b>
            </div>
            <div className="p2-pair">
              <span>{t('采集构建', 'Reported build')}</span>
              <b className={buildMatch === 'mismatch' || buildMatch === 'undeclared' ? 'p2-import-flag' : undefined}>
                {buildMatchLabel(buildMatch, t)}
              </b>
            </div>
            <div className="p2-pair">
              <span>{t('实收步骤', 'Steps received')}</span>
              <b className={summary.partialEvidence ? 'p2-import-flag' : undefined}>
                {t('实收 ' + summary.stepCount + ' 步', summary.stepCount + ' steps received')} ·{' '}
                {summary.coverage === 'partial'
                  ? t('提交方声明部分轨迹', 'submitter declares partial')
                  : t('提交方声明完整', 'submitter declares complete')}
                {summary.stepCount === 0 && summary.coverage === 'complete'
                  ? t('（未采到步骤）', ' (no steps captured)')
                  : ''}
              </b>
            </div>
            <div className="p2-pair">
              <span>{t('答复引用', 'Citation')}</span>
              <b className={summary.citation ? undefined : 'p2-import-flag'}>
                {summary.citation
                  ? summary.citation.sourceId + ' / ' + summary.citation.versionId + ' · ' + t('第 ' + summary.citation.page + ' 页', 'p. ' + summary.citation.page)
                  : t('未采到引用', 'No citation')}
              </b>
            </div>
          </div>

          <details className="p2-details-box p2-import-detail">
            <summary>{t('查看步骤与字段来源', 'Steps and provenance')}</summary>
            <p>
              {t(
                '记录由提交方提供。只比较构建摘要，不验证外部身份或业务回执。',
                'The submitter provided this record. Matching hashes do not verify identity or external receipts.',
              )}
            </p>
            {summary.stepCount === 0 ? (
              <p>{t('没有记录到步骤。', 'No steps captured.')}</p>
            ) : (
              <div className="p2-rules p2-import-steps">
                {summary.steps.map((step, index) => (
                  <div className="p2-criterion" key={step.id}>
                    <span className="p2-criterion-num" aria-hidden="true">
                      {index + 1}
                    </span>
                    <div className="p2-criterion-body">
                      <b>{step.id}</b>
                      <small>
                        {step.kind} · {step.status}
                      </small>
                    </div>
                  </div>
                ))}
              </div>
            )}
            {summary.missingStepIds.length > 0 && (
              <p>
                {t('提交方声明缺失步骤：', 'Submitter-declared missing steps: ')}
                {summary.missingStepIds.join(english ? ', ' : '、')}
              </p>
            )}
            <dl className="p2-details-dl">
              <div>
                <dt>{t('记录来源', 'Record source')}</dt>
                <dd>{summary.source}</dd>
              </div>
              <div>
                <dt>{t('采集方', 'Collector')}</dt>
                <dd>{summary.collector ?? '—'}</dd>
              </div>
              <div>
                <dt>{t('覆盖声明', 'Declared coverage')}</dt>
                <dd>{summary.coverage}</dd>
              </div>
              <div>
                <dt>{t('框架采集声明', 'Framework capture')}</dt>
                <dd>{summary.hasFrameworkCapture ? summary.frameworkName ?? '—' : t('未提供', 'Not provided')}</dd>
              </div>
              <div>
                <dt>{t('声明构建摘要', 'Declared build digest')}</dt>
                <dd>
                  <code>{summary.declaredBuildSha256 ?? t('未声明', 'Not declared')}</code>
                </dd>
              </div>
              <div>
                <dt>{t('自报输出摘要', 'Self-reported output')}</dt>
                <dd>{summary.finalOutputSummary ?? '—'}</dd>
              </div>
              <div>
                <dt>{t('标注来源', 'Annotation source')}</dt>
                <dd>{summary.annotationsSourceRef ?? '—'}</dd>
              </div>
              <div>
                <dt>{t('可判答复', 'Answer to judge')}</dt>
                <dd>{summary.answerText ?? t('未提供', 'Not provided')}</dd>
              </div>
            </dl>
          </details>
        </>
      )}

    </>
  )
}

function ProjectRunRecords({ sectionRef }: { sectionRef: RefObject<HTMLElement | null> }) {
  const { t, english, project, authenticated, target, runs, runsLoading, runsFailed, retryRuns, savedRunId,
    savedSha256, readRun } = useProjectImport()
  const [expanded, setExpanded] = useState(false)
  const [locateSaved, setLocateSaved] = useState(false)
  const [digest, setDigest] = useState('')
  const [opened, setOpened] = useState<{ row: AssessmentRunSummary; run?: FrozenAssessmentRun; failed?: boolean } | null>(null)
  const request = useRef<AbortController | null>(null)
  const savedRef = useRef<HTMLLIElement>(null)
  const openedRef = useRef<HTMLDivElement>(null)
  const listId = useId()
  const visibleRows = runs?.filter(row => !digest || row.sha256 === digest.trim().toLowerCase()) ?? []
  const isSaved = (row: AssessmentRunSummary) => row.run_id === savedRunId && row.sha256 === savedSha256
  const savedListed = runs?.some(isSaved)
  const openedIsCurrent = opened && visibleRows.some(row => row.run_id === opened.row.run_id && row.sha256 === opened.row.sha256)

  useLayoutEffect(() => () => request.current?.abort(), [])
  const listAvailable = runs !== null
  useLayoutEffect(() => {
    if (listAvailable) return
    request.current?.abort()
    setOpened(null)
  }, [listAvailable])

  function closeRun() {
    request.current?.abort()
    setOpened(null)
  }

  async function openRun(row: AssessmentRunSummary) {
    request.current?.abort()
    const controller = new AbortController()
    request.current = controller
    setOpened({ row })
    try {
      const run = await readRun(row, AbortSignal.any([controller.signal, AbortSignal.timeout(8_000)]))
      if (!controller.signal.aborted) setOpened({ row, run })
    } catch {
      if (!controller.signal.aborted) setOpened({ row, failed: true })
    }
  }

  useEffect(() => {
    if (locateSaved && savedRef.current) {
      savedRef.current.focus()
      setLocateSaved(false)
    }
  }, [locateSaved, expanded])
  useEffect(() => {
    if (opened?.run && openedIsCurrent) openedRef.current?.focus()
  }, [opened, openedIsCurrent])

  return (
    <section ref={sectionRef} tabIndex={-1} className="p2-import-list" aria-label={t('项目运行记录', 'Project run records')}>
      <h3>{t('项目运行记录（服务端回读）', 'Project run records (server readback)')}</h3>
      {!project || !authenticated || !target ? (
        <p role="status" className="p2-hint">
          {t('选择项目、冻结计划和题目后可读回记录。', 'Choose a project, frozen plan and case to view saved records.')}
        </p>
      ) : runsLoading ? (
        <p role="status" className="p2-hint">
          {t('正在读取项目运行记录…', 'Loading project run records…')}
        </p>
      ) : runsFailed ? (
        <div className="p2-error" role="alert">
          <span>{t('读取项目运行记录失败。', 'Failed to load project run records.')}</span>
          <button type="button" className="p2-link-btn" onClick={retryRuns}>
            <RefreshCw size={14} aria-hidden="true" />
            {t('重试读取', 'Retry loading')}
          </button>
        </div>
      ) : !runs || runs.length === 0 ? (
        <p role="status" className="p2-hint">
          {t('该计划与题目下暂无运行记录。', 'No run records for this plan and case yet.')}
        </p>
      ) : (
        <>
          <label className="p2-field">
            <span>{t('按完整记录摘要查找', 'Find by full record digest')}</span>
            <input value={digest} maxLength={64} spellCheck={false} onChange={event => {
              closeRun()
              setDigest(event.target.value)
            }} />
          </label>
          {visibleRows.length === 0 && <p role="status">{t('未找到完全匹配的记录摘要。', 'No record has this exact digest.')}</p>}
          <div className="p2-inline-actions">
            {visibleRows.length > 3 && (
              <button type="button" className="p2-link-btn" aria-controls={listId} aria-expanded={expanded} onClick={() => setExpanded(!expanded)}>
                {expanded ? t('收起记录', 'Show fewer records') : t(`展开全部 ${visibleRows.length} 条`, `Show all ${visibleRows.length} records`)}
              </button>
            )}
            {savedListed && (
              <button type="button" className="p2-link-btn" onClick={() => { setDigest(''); setExpanded(true); setLocateSaved(true) }}>
                {t('定位本次保存', 'Find the saved record')}
              </button>
            )}
          </div>
          <ul id={listId}>
          {(expanded ? visibleRows : visibleRows.slice(0, 3)).map((item) => {
            const row = describeRunSummary(item, english)
            return (
              <li key={row.runId} ref={isSaved(item) ? savedRef : undefined} tabIndex={isSaved(item) ? -1 : undefined}>
                <div className="p2-between">
                  <b>{row.runId}</b>
                  <button type="button" className="p2-link-btn" aria-label={t('查看记录', 'Open record') + ' · ' + row.runId}
                    onClick={() => void openRun(item)}>
                    {t('查看记录', 'Open record')}
                  </button>
                </div>
                <div className="p2-summary">
                  <div className="p2-pair">
                    <span>{t('记录来源', 'Origin')}</span>
                    <b className={'p2-import-origin-' + row.origin}>{row.originLabel}</b>
                  </div>
                  <div className="p2-pair">
                    <span>{t('实收步骤', 'Steps received')}</span>
                    <b>{row.stepCount}</b>
                  </div>
                  <div className="p2-pair">
                    <span>{t('可判答复', 'Answer to judge')}</span>
                    <b>{row.answerLabel}</b>
                  </div>
                  <div className="p2-pair">
                    <span>{t('采集构建', 'Build')}</span>
                    <b className={row.buildMatch === false ? 'p2-import-flag' : undefined}>{row.buildLabel}</b>
                  </div>
                </div>
                <small>
                  {t('记录摘要', 'Record digest')} <code>{shortDigest(row.sha256)}</code>
                  {isSaved(item) ? ' · ' + t('本次保存', 'saved just now') : ''}
                </small>
              </li>
            )
          })}
          </ul>
          {openedIsCurrent && <div ref={openedRef} className="p2-run-detail" tabIndex={-1}>
            <div className="p2-between">
              <h4>{opened.row.run_id}</h4>
              <button type="button" className="p2-link-btn" onClick={closeRun}>{t('关闭记录', 'Close record')}</button>
            </div>
            {opened.failed ? <p role="alert">{t('记录不可读或与列表不符。', 'The record is unavailable or differs from the list.')}</p>
              : !opened.run ? <p role="status">{t('正在核对记录…', 'Checking the record…')}</p>
                : <>
                  <p>{t('完整记录摘要', 'Full record digest')} <code>{opened.run.sha256}</code></p>
                  <Link className="p2-link-btn" to={workspaceHref(projectRunsHref(opened.run.snapshot.binding.project_id, {
                    kind: 'record', id: opened.run.snapshot.evidence.run_id,
                  }), english ? 'en' : 'zh')}>{t('在评测运行中查看', 'Open in evaluation runs')}</Link>
                  <dl>
                    {[
                      [t('项目', 'Project'), opened.run.snapshot.binding.project_id],
                      [t('计划', 'Plan'), opened.run.snapshot.binding.assessment_id],
                      [t('计划摘要', 'Plan digest'), opened.run.snapshot.binding.plan_sha256],
                      [t('题目', 'Case'), opened.run.snapshot.binding.case_id],
                      [t('助手与构建版本', 'Assistant and build version'), opened.run.snapshot.binding.agent_id + ' / ' + opened.run.snapshot.binding.version_id],
                      [t('环境', 'Environment'), opened.run.snapshot.binding.environment_id],
                      [t('记录答复', 'Recorded answer'), opened.run.snapshot.evidence.annotations?.answer?.text ?? '—'],
                    ].map(([title, content]) => <div key={title}><dt>{title}</dt><dd>{content}</dd></div>)}
                  </dl>
                  <details>
                    <summary>{t('查看保存原文与步骤', 'View stored content and steps')}</summary>
                    <pre>{JSON.stringify(opened.run.snapshot.evidence, null, 2)}</pre>
                  </details>
                </>}
          </div>}
        </>
      )}
    </section>
  )
}

export function ProjectImportPreview() {
  const runRecordsRef = useRef<HTMLElement>(null)
  const {
    t,
    authenticated,
    planOption,
    target,
    summary,
    buildMatch,
    consent,
    canConfirm,
    setConsent,
    blocker,
    phase,
    errorMessage,
    savedRunId,
    savedSha256,
    save,
    replaceRecord,
    access,
    needsAccessRecheck,
    retryAccess,
    checkUnknown,
  } = useProjectImport()

  const badge =
    phase === 'saved'
      ? { text: t('已保存到项目', 'Saved to project'), tone: ' p2-pill-green' }
      : phase === 'unknown'
        ? { text: t('保存结果待核', 'Save outcome unknown'), tone: ' p2-pill-amber' }
      : phase === 'conflict'
        ? { text: t('运行编号冲突', 'Run ID conflict'), tone: ' p2-pill-red' }
      : phase === 'failed'
        ? { text: t('未保存', 'Not saved'), tone: ' p2-pill-red' }
        : { text: t('导入声明', 'Import declaration'), tone: '' }

  const consentDisabled = !canConfirm || phase === 'saved'

  const blockerMessage: Record<SaveBlocker, string> = {
    saving: t('正在保存到项目…', 'Saving to the project…'),
    no_record: t('等待一条已脱敏的运行记录。', 'Waiting for a redacted run record.'),
    invalid_record: t('记录格式有误，保存已停用。', 'The record is invalid; saving is disabled.'),
    no_plan: t('请先选择已冻结评测计划。', 'Select a frozen evaluation plan first.'),
    no_case: t('请先选择目标题目。', 'Select a target case first.'),
    access_checking: t('正在核对项目写权限，核对完成前不可保存。', 'Verifying project write permission; saving is paused until it completes.'),
    access_failed: t('项目写权限核对失败，未保存。', 'Project write permission could not be verified. Nothing was saved.'),
    sign_in_required: t('导入项目需要登录并具备项目写权限。', 'Importing into a project requires sign-in and project write permission.'),
    read_only: t('只读成员不能保存项目记录，需要项目写权限。', 'Read-only members cannot save project records; project write permission is required.'),
    write_denied: t('项目写权限已失效，未保存。', 'Project write permission expired. Nothing was saved.'),
    build_mismatch: t('采集构建与所选冻结计划不符，已阻止保存；请更换记录，原记录不会被修改。', 'The reported build does not match the selected frozen plan; saving is blocked. Choose another record; the original is not modified.'),
    consent_missing: t('勾选授权与脱敏确认后才能保存。', 'Tick the permission and redaction confirmation before saving.'),
  }

  const missingNotes = summary
    ? [
        !summary.citation ? t('缺少引用', 'Citation missing') : null,
        buildMatch === 'undeclared' ? t('构建未核实', 'Unverified build') : null,
        summary.partialEvidence ? t('步骤不完整', 'Partial trace') : null,
      ].filter((item): item is string => item !== null)
    : []

  const saveLabel =
    phase === 'checking'
      ? t('正在核对…', 'Checking…')
      : phase === 'saving'
      ? t('正在保存…', 'Saving…')
        : phase === 'failed' || phase === 'unknown'
          ? t('重试保存', 'Retry save')
        : phase === 'saved'
          ? t('已保存到项目', 'Saved to project')
          : t('保存到项目', 'Save to project')

  return (
    <>
      <div className="p2-between">
        <h2>{t('项目导入预览', 'Project import preview')}</h2>
        <span className={'p2-pill' + badge.tone}>{badge.text}</span>
      </div>

      <div className="p2-preview-question">
        <small>
          {target && planOption
            ? planOption.suiteLabel + ' · ' + target.caseId
            : t('等待选择目标计划与题目', 'Waiting for a target plan and case')}
        </small>
        <h3>{target ? target.caseInputText : t('请先选择已冻结评测计划', 'Select a frozen plan first')}</h3>
        <p>
          {t('导入答复', 'Imported answer')}　<b>{summary?.answerText ?? t('未提供可判答复', 'No answer to judge')}</b>
        </p>
      </div>

      {planOption && (
        <div className="p2-reference-box p2-import-plan">
          <Layers size={16} aria-hidden="true" />
          <div>
            <b>
              {t('目标计划', 'Target plan')} · {planOption.label}
            </b>
            <small>{planOption.buildLabel}</small>
            <small>{t('评测目标', 'Goal')} · {planOption.goal}</small>
            <small>{t('计划摘要', 'Plan digest')} <code>{shortDigest(planOption.manifestSha256)}</code> · {t('绑定构建', 'Bound build')} <code>{shortDigest(planOption.buildSha256)}</code></small>
          </div>
        </div>
      )}

      {target && (
        <div className="p2-reference-box">
          <small>{t('判断标准与参考依据', 'Criteria and reference')}</small>
          <div><strong>{target.caseExpected}</strong></div>
          {target.criteria.map((criterion) => (
            <div key={criterion.id}>
              <strong>{criterion.condition}</strong>
              <span>
                {' · '}
                {criterion.requiredEvidence}
              </span>
            </div>
          ))}
          <details>
            <summary>{t('查看来源', 'Sources')}</summary>
            {target.sources.length === 0 && <p>{t('未附来源。', 'No source attached.')}</p>}
            {target.sources.map(source => (
              <p key={source.sourceId + '/' + source.versionId + '/' + source.page}>
                <strong>{source.title ?? ''} {source.sourceId}/{source.versionId} · {t('第 ' + source.page + ' 页', 'p. ' + source.page)}</strong>
                <span>{' · '}{source.text ?? t('未附正文摘录', 'Excerpt missing')}</span>
              </p>
            ))}
          </details>
        </div>
      )}

      {summary && (
        <div className="p2-summary">
          <div className="p2-pair">
            <span>{t('记录来源', 'Record source')}</span>
            <b>
              {summary.source === 'synthetic'
                ? t('合成样例 · 非真实执行', 'Synthetic sample · no live run')
                : t('导入声明 · 未经外部核验', 'Submitter claim · unverified')}
            </b>
          </div>
          <div className="p2-pair">
            <span>{t('将保存', 'To be saved')}</span>
            <b>{t('回答、引用与已采集的步骤', 'Answer, citation and captured steps')}</b>
          </div>
        </div>
      )}

      {blocker && blocker !== 'saving' && (needsAccessRecheck ||
        !['consent_missing', 'no_record', 'access_checking'].includes(blocker)) && (
        <div
          className="p2-warn"
          role={
            needsAccessRecheck || blocker === 'build_mismatch' || blocker === 'read_only'
              ? 'alert'
              : 'status'
          }
        >
          {blocker === 'sign_in_required' ? <LockKeyhole size={17} aria-hidden="true" /> : <TriangleAlert size={17} aria-hidden="true" />}
          <div>
            <p>{blockerMessage[blocker]}</p>
            {needsAccessRecheck && phase !== 'saving' && (
              <>
                <p>{blockerMessage[access === 'failed' ? 'access_failed' : 'write_denied']}</p>
                <button type="button" className="p2-link-btn" disabled={access === 'pending'} onClick={retryAccess}>
                  {t('重新核对权限', 'Re-verify access')}
                </button>
              </>
            )}
            {blocker === 'sign_in_required' && !authenticated && (
              <div className="p2-inline-actions">
                <LoginLink />
              </div>
            )}
          </div>
        </div>
      )}

      {missingNotes.length > 0 && (
        <div className="p2-warn" role="status">
          <TriangleAlert size={17} aria-hidden="true" />
          <span>
            {missingNotes.join(' · ')}
            {t('。可保留记录，缺失项待核对。', '. Missing evidence stays unresolved.')}
          </span>
        </div>
      )}

      {(phase === 'failed' || phase === 'unknown') && errorMessage && (
        <div className="p2-error" role="alert">
          <span>{errorMessage}</span>
        </div>
      )}
      {phase === 'unknown' && <div className="p2-warn" role="status">
        <span>{t('可能已保存。可核对原项目的记录，或按原编号重试。', 'The record may have been saved. Check the original project or retry with the same ID.')}</span>
        <button type="button" className="p2-link-btn" onClick={checkUnknown}>{t('核对原记录', 'Check original record')}</button>
      </div>}
      {phase === 'conflict' && <div className="p2-error" role="alert">
        <p>{t('同编号的项目记录与本次内容不符。', 'The saved record with this ID differs from your submission.')}</p>
        <p>{t('查看原记录，并检查本次输入和运行编号。', 'Open the original record and check your input and run ID.')}</p>
        <button type="button" className="p2-link-btn" onClick={() => runRecordsRef.current?.focus()}>
          {t('查看项目运行记录', 'View project run records')}
        </button>
      </div>}

      {phase === 'saved' && (
        <div className="p2-confirmed" role="status">
          <div className="p2-confirmed-head">
            <CheckCircle2 size={17} aria-hidden="true" />
            <span>
              {t('已保存到项目', 'Saved to project')} · {savedRunId}
            </span>
          </div>
          <span>
            {t('记录摘要', 'Record digest')} <code>{savedSha256}</code>
          </span>
          <div className="p2-between">
            <small>{t('仅保存提交方声明，未执行、未调用助手、未计费。', 'Declaration saved only; no execution, assistant calls or charges.')}</small>
            <button type="button" className="p2-link-btn" onClick={() => replaceRecord('')}>
              {t('导入另一条记录', 'Import another record')}
            </button>
          </div>
        </div>
      )}

      <label className="p2-checkbox p2-import-consent">
        <input
          type="checkbox"
          checked={consent}
          disabled={consentDisabled}
          onChange={(event) => setConsent(event.target.checked)}
        />
        <span>{t('我已获得导入授权，并已在来源侧脱敏', 'I have permission and redacted the record at its source')}</span>
      </label>

      <div className="p2-submit-area">
        <button
          type="button"
          className="p2-btn-primary"
          disabled={blocker !== null || phase === 'saved' || phase === 'conflict'}
          onClick={() => void save()}
        >
          <span>{saveLabel}</span>
          <ArrowRight size={16} aria-hidden="true" />
        </button>
        <p className="p2-import-note">
          <ShieldCheck size={15} aria-hidden="true" />
          {t('非真实执行 · 不调用助手 · 不计费', 'Not a live run · no assistant calls · no charges')}
        </p>
      </div>

      <ProjectRunRecords key={target ? planOption?.manifestSha256 + '/' + target.caseId : ''} sectionRef={runRecordsRef} />
    </>
  )
}
