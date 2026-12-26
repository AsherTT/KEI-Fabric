import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { Link, useLocation, useNavigate } from 'react-router'
import {
  ArrowDown,
  ArrowLeft,
  Bot,
  Check,
  ChevronRight,
  Clock3,
  Coins,
  FileCheck2,
  FileText,
  GitBranch,
  History,
  Info,
  LockKeyhole,
  MessageSquare,
  Play,
  PlugZap,
  RefreshCw,
  ScanLine,
  ShieldCheck,
} from 'lucide-react'
import {
  ProjectRequestError,
  projectQuery,
  runVersionConnectionCheck,
  versionConnectionQuery,
  type ConnectionCheck,
  type VersionConnection,
} from '@/api/client'
import { CopyButton } from '@/components/CopyButton'
import {
  accessBadge,
  accessExplanation,
  buildChecklistRows,
  buildEvidenceFacts,
  checkSourceLabel,
  createConnectionCheckId,
  formatCapabilityDate,
  matchesRegisteredConnection,
  readinessBadge,
  roleLabel,
  type ChecklistRow,
} from './assistantCapabilities'
import { wantsLessMotion } from './Motion'
import { RegistryFailure } from './ProjectRegistry'
import { registeredVersionLabels, versionKey } from './recordLabels'
import type { WorkspaceProjects } from './workspaceProjects'
import {
  assistantHref,
  catalogLink,
  experimentHref,
  localCheckHref,
  Modal,
  newEvaluationHref,
  runHistoryHref,
  type AssistantRoute,
  type LocalDraftTarget,
} from './shared'

type Props = {
  route: AssistantRoute
  visible: boolean
  english: boolean
  langParam: string | null
  access: WorkspaceProjects
  rememberEvaluation: (focus: string, source?: string) => void
  returnReading?: { focus: string; top: number }
  onLocalDraft: (target: LocalDraftTarget) => void
}

type CheckAction = {
  id: string; epoch: number; target: string; project: string; agent: string; version: string
  environmentId: string; buildSha256: string
}

type SavedFocusTarget =
  | { kind: 'scroller' }
  | { kind: 'tech_summary'; factId: string }
  | { kind: 'close' }
  | null

type SavedReading = {
  targetKey: string
  scrollTop: number
  focusTarget: SavedFocusTarget
}

function rowIcon(row: ChecklistRow, canRunSmoke: boolean) {
  switch (row.id) {
    case 'connection':
      return PlugZap
    case 'access':
      return canRunSmoke ? ShieldCheck : LockKeyhole
    case 'answer_citation':
      return MessageSquare
    case 'execution_steps':
      return ScanLine
    case 'timing':
      return Clock3
    case 'usage_cost':
      return Coins
    case 'business_receipt':
      return FileCheck2
  }
}

function factIcon(id: string) {
  switch (id) {
    case 'member_access':
      return ShieldCheck
    case 'answer':
    case 'citation':
      return MessageSquare
    case 'execution_steps':
      return ScanLine
    case 'timing':
      return Clock3
    case 'usage':
    case 'cost':
      return Coins
    case 'business_receipt':
      return FileCheck2
    default:
      return Info
  }
}

function shortDigest(digest: string) {
  return digest.length > 16 ? `${digest.slice(0, 12)}…${digest.slice(-4)}` : digest
}

export function AssistantManagementView({
  route,
  visible,
  english,
  langParam,
  access,
  rememberEvaluation,
  returnReading,
  onLocalDraft,
}: Props) {
  const navigate = useNavigate()
  const location = useLocation()
  const cache = useQueryClient()
  const [showEvidence, setShowEvidence] = useState(false)
  const [openTechIds, setOpenTechIds] = useState<string[]>([])
  const [checkFeedback, setCheckFeedback] = useState<{
    epoch: number
    target: string
    kind: 'ok' | 'err'
    error?: Error
  } | null>(null)
  const panelsRef = useRef<HTMLDivElement>(null)
  const scopeSectionRef = useRef<HTMLElement>(null)
  const scopeHeadingRef = useRef<HTMLHeadingElement>(null)
  const evidenceTriggerRef = useRef<HTMLButtonElement>(null)
  const evidenceBodyRef = useRef<HTMLDivElement>(null)
  const evidenceScrollRef = useRef<HTMLDivElement>(null)
  const savedReadingRef = useRef<SavedReading | null>(null)
  const userClosingRef = useRef(false)
  const shouldRestoreTriggerRef = useRef(false)
  const sectionRef = useRef<HTMLElement>(null)
  const restored = useRef(false)
  const epochRef = useRef({ selection: '', resolved: '', epoch: 0 })
  const latestAuthority = useRef({ epoch: 0, target: '', proof: 0 })
  const inFlight = useRef<CheckAction | null>(null)
  const uncertain = useRef<CheckAction | null>(null)

  const project = useQuery({
    ...projectQuery(route.project),
    queryKey: ['registered-project', route.project, 'assistant-authority', String(access.proof)],
    staleTime: 0,
    enabled: visible,
  })

  const detail = project.isSuccess && !project.isFetching && project.data.id === route.project ? project.data : undefined
  const versionLabels = detail ? registeredVersionLabels(detail) : undefined

  const hasExplicitVersion = Boolean(route.agent && route.version)
  const selected = detail
    ? hasExplicitVersion
      ? detail.versions.find((item) => item.agent_id === route.agent && item.id === route.version)
      : detail.versions.find((item) => item.local_run_available) ?? detail.versions[0]
    : undefined

  const targetKey = selected ? [route.project, selected.agent_id, selected.id, selected.build_sha256, selected.environment_id].join('/') : ''
  const routeKey = `${route.project}/${route.agent}/${route.version}`
  const lastResolvedTargetRef = useRef('')
  const selection = routeKey + '/' + location.pathname
  if (epochRef.current.selection !== selection ||
      targetKey && epochRef.current.resolved && epochRef.current.resolved !== targetKey) {
    epochRef.current = { selection, resolved: targetKey, epoch: epochRef.current.epoch + 1 }
  }
  if (targetKey) epochRef.current.resolved = targetKey
  const epoch = epochRef.current.epoch

  const connection = useQuery({
    ...versionConnectionQuery(route.project, selected?.agent_id ?? '', selected?.id ?? ''),
    enabled: query => visible && Boolean(selected) && query.state.status !== 'error',
  })

  const lastFocusCountRef = useRef(access.focusCount)
  useEffect(() => {
    if (access.focusCount === lastFocusCountRef.current) return
    lastFocusCountRef.current = access.focusCount
    if (!visible || !access.ready) return
    void project.refetch()
    if (selected) void connection.refetch()
  }, [access.focusCount, access.ready, connection, project, selected, visible])

  const bound = selected && matchesRegisteredConnection(connection.data, route.project, selected) &&
    connection.data?.registration.mode === selected.mode &&
    connection.data.registration.local_run_available === Boolean(selected.local_run_available)
  const rolesAgree = !detail?.member_role || detail.member_role === connection.data?.access.role
  const invalidEvidence = visible && connection.isSuccess && !connection.isFetching && (!bound || !rolesAgree)
  const activeConnection: VersionConnection | undefined =
    visible &&
    connection.isSuccess &&
    !connection.isFetching &&
    bound && rolesAgree
      ? connection.data
      : undefined
  const target = activeConnection ? targetKey + '/' + activeConnection.access.role : ''
  latestAuthority.current = { target, epoch, proof: access.proof }
  const modalOpen = Boolean(visible && showEvidence && activeConnection && !userClosingRef.current &&
    savedReadingRef.current?.targetKey === targetKey)
  const latestCheck = activeConnection?.latest_check
  const checkMatches = latestCheck && latestCheck.registration?.project_id === route.project &&
    latestCheck.registration.agent_id === selected?.agent_id && latestCheck.registration.version_id === selected?.id &&
    latestCheck.registration.build_sha256 === selected?.build_sha256 && latestCheck.registration.environment_id === selected?.environment_id &&
    latestCheck.input?.build_sha256 === selected?.build_sha256 && latestCheck.input?.environment_id === selected?.environment_id

  // Clear evidence reading state on route change or switching to a different resolved version.
  // Do NOT clear when targetKey transiently becomes '' during an authorized refetch.
  useEffect(() => {
    setShowEvidence(false)
    setOpenTechIds([])
    savedReadingRef.current = null
    userClosingRef.current = false
  }, [routeKey])

  useEffect(() => {
    if (!targetKey) return
    if (lastResolvedTargetRef.current && lastResolvedTargetRef.current !== targetKey) {
      setShowEvidence(false)
      setOpenTechIds([])
      savedReadingRef.current = null
      userClosingRef.current = false
    }
    lastResolvedTargetRef.current = targetKey
  }, [targetKey])

  useEffect(() => {
    if (project.isError || connection.isError || invalidEvidence || (targetKey && savedReadingRef.current && savedReadingRef.current.targetKey !== targetKey)) {
      setShowEvidence(false)
      setOpenTechIds([])
      savedReadingRef.current = null
      userClosingRef.current = false
    }
  }, [project.isError, connection.isError, invalidEvidence, targetKey])

  // If a recheck interrupts an in-progress user-initiated close animation, settle closed immediately.
  useEffect(() => {
    if (!visible && userClosingRef.current) {
      setShowEvidence(false)
      setOpenTechIds([])
      savedReadingRef.current = null
      userClosingRef.current = false
    }
  }, [visible])

  // Prune any expanded technical disclosure IDs that no longer have a sourcePath in the fresh response.
  useEffect(() => {
    if (!activeConnection) return
    const validIds = new Set(
      buildEvidenceFacts(activeConnection, english)
        .filter((fact) => Boolean(fact.sourcePath))
        .map((fact) => fact.id),
    )
    setOpenTechIds((prev) => {
      const next = prev.filter((id) => validIds.has(id))
      return next.length === prev.length ? prev : next
    })
  }, [activeConnection, english])

  // Restore scroll position and focus inside the modal when an authorized recheck resumes reading.
  useLayoutEffect(() => {
    if (!modalOpen) {
      if (shouldRestoreTriggerRef.current && visible && !showEvidence) {
        shouldRestoreTriggerRef.current = false
        const trigger = evidenceTriggerRef.current
        if (trigger && trigger.isConnected && !trigger.closest('[inert]')) {
          trigger.focus({ preventScroll: true })
        }
      }
      return
    }
    const scrollEl = evidenceScrollRef.current
    const saved = savedReadingRef.current
    if (scrollEl && saved && saved.targetKey === targetKey) {
      scrollEl.scrollTop = saved.scrollTop
      const target = saved.focusTarget
      if (target?.kind === 'tech_summary') {
        const summary = scrollEl.querySelector<HTMLElement>(
          `details.p06-tech-source[data-fact-id="${target.factId}"] > summary`,
        )
        if (summary && summary.isConnected) {
          summary.focus({ preventScroll: true })
        } else {
          // Item disappeared or lost technical path in the fresh response: fall back safely to scroller.
          scrollEl.focus({ preventScroll: true })
        }
      } else if (target?.kind === 'scroller') {
        scrollEl.focus({ preventScroll: true })
      } else if (target?.kind === 'close') {
        const dialog = evidenceBodyRef.current?.closest('dialog')
        dialog?.querySelector<HTMLElement>('.dialog-head button')?.focus({ preventScroll: true })
      }
    }
  }, [modalOpen, showEvidence, targetKey, visible])

  useLayoutEffect(() => {
    if (!returnReading || restored.current || !activeConnection) return
    const link = sectionRef.current?.querySelector<HTMLElement>('[data-resource-focus="assistant-version"]')
    if (!link) return
    restored.current = true
    window.scrollTo(0, returnReading.top)
    link.focus({ preventScroll: true })
  }, [returnReading, activeConnection])

  // Keep Tab / Shift+Tab cycling strictly inside the open P06 native modal dialog.
  useEffect(() => {
    if (!modalOpen) return
    const bodyEl = evidenceBodyRef.current
    const dialog = bodyEl?.closest('dialog')
    if (!dialog) return

    function onKeyDown(event: KeyboardEvent) {
      if (event.key !== 'Tab') return
      const focusables = Array.from(
        dialog!.querySelectorAll<HTMLElement>(
          'button:not([disabled]), a[href], summary, [tabindex]:not([tabindex="-1"])',
        ),
      ).filter((el) => {
        if (el.closest('details:not([open]) > :not(summary)')) return false
        return el.getClientRects().length > 0
      })
      if (focusables.length === 0) return
      const first = focusables[0]
      const last = focusables[focusables.length - 1]
      const active = document.activeElement
      if (event.shiftKey) {
        if (active === first || !dialog!.contains(active)) {
          event.preventDefault()
          last.focus()
        }
      } else if (active === last || !dialog!.contains(active)) {
        event.preventDefault()
        first.focus()
      }
    }

    function onFocusIn() {
      const scrollEl = evidenceScrollRef.current
      if (!scrollEl) return
      const active = document.activeElement
      let focusTarget: SavedFocusTarget = null
      if (active === scrollEl) {
        focusTarget = { kind: 'scroller' }
      } else if (active instanceof HTMLElement && active.tagName === 'SUMMARY') {
        const factId = active.closest('details.p06-tech-source')?.getAttribute('data-fact-id')
        if (factId) focusTarget = { kind: 'tech_summary', factId }
      } else if (active instanceof HTMLElement && active.closest('.dialog-head')) {
        focusTarget = { kind: 'close' }
      }
      savedReadingRef.current = {
        targetKey,
        scrollTop: scrollEl.scrollTop,
        focusTarget,
      }
    }

    dialog.addEventListener('keydown', onKeyDown)
    dialog.addEventListener('focusin', onFocusIn)
    return () => {
      dialog.removeEventListener('keydown', onKeyDown)
      dialog.removeEventListener('focusin', onFocusIn)
    }
  }, [modalOpen, targetKey])

  const checkMutation = useMutation({
    mutationFn: async (vars: CheckAction & { proof: number }): Promise<ConnectionCheck> => {
      const receipt = await runVersionConnectionCheck(vars.project, vars.agent, vars.version, {
        id: vars.id,
        environment_id: vars.environmentId,
        build_sha256: vars.buildSha256,
      }, AbortSignal.timeout(8_000))
      if (receipt.id !== vars.id || receipt.registration.project_id !== vars.project ||
          receipt.registration.agent_id !== vars.agent || receipt.registration.version_id !== vars.version ||
          receipt.registration.environment_id !== vars.environmentId || receipt.registration.build_sha256 !== vars.buildSha256 ||
          receipt.input.environment_id !== vars.environmentId || receipt.input.build_sha256 !== vars.buildSha256) {
        throw new Error('Connection check receipt binding mismatch')
      }
      return receipt
    },
    onSuccess: (_result, vars) => {
      if (uncertain.current === vars) uncertain.current = null
      if (!canAccept(vars)) return
      void cache.invalidateQueries({
        queryKey: ['version-connection', vars.project, vars.agent, vars.version],
      })
      setCheckFeedback({ epoch: vars.epoch, target: vars.target, kind: 'ok' })
    },
    onError: (error, vars) => {
      if (uncertain.current === vars && error instanceof ProjectRequestError && error.status < 500) {
        uncertain.current = null
      }
      if (!canAccept(vars)) return
      if (error instanceof ProjectRequestError && [401, 403, 404].includes(error.status)) access.retry()
      setCheckFeedback({ epoch: vars.epoch, target: vars.target, kind: 'err', error })
    },
    onSettled: (_result, _error, vars) => {
      if (inFlight.current === vars) inFlight.current = null
    },
  })

  function canAccept(vars: CheckAction & { proof: number }) {
    const current = latestAuthority.current
    return current.epoch === vars.epoch && current.target === vars.target &&
      current.proof === vars.proof && access.canReadProjectNow(vars.project)
  }

  const localCheckUrl = localCheckHref('', langParam)

  function openEvidence() {
    userClosingRef.current = false
    shouldRestoreTriggerRef.current = false
    setOpenTechIds([])
    savedReadingRef.current = { targetKey, scrollTop: 0, focusTarget: null }
    setShowEvidence(true)
  }

  function startDismissEvidence() {
    userClosingRef.current = true
    setOpenTechIds([])
    savedReadingRef.current = null
    shouldRestoreTriggerRef.current = true
  }

  function closeEvidence() {
    userClosingRef.current = false
    setOpenTechIds([])
    savedReadingRef.current = null
    shouldRestoreTriggerRef.current = true
    setShowEvidence(false)
  }

  function jumpToPanels() {
    ;(scopeSectionRef.current ?? panelsRef.current)?.scrollIntoView({
      behavior: wantsLessMotion() ? 'auto' : 'smooth',
      block: 'start',
    })
    scopeHeadingRef.current?.focus({ preventScroll: true })
  }

  function handleSelectVersion(agentId: string, versionId: string) {
    setCheckFeedback(null)
    void navigate(assistantHref(route.project, agentId, versionId, langParam))
    if (typeof window !== 'undefined' && window.innerWidth <= 950) {
      requestAnimationFrame(() => {
        panelsRef.current?.scrollIntoView({
          behavior: wantsLessMotion() ? 'auto' : 'smooth',
          block: 'start',
        })
      })
    }
  }

  function handleRunCheck() {
    if (!selected || !activeConnection?.access.can_check_connection || activeConnection.access.role === 'readonly' ||
      !access.canReadProjectNow(route.project) || inFlight.current?.epoch === epoch) return
    setCheckFeedback(null)
    const retry = uncertain.current
    const action = {
      id: retry?.epoch === epoch && retry.target === target ? retry.id : createConnectionCheckId(),
      target, epoch, proof: access.proof,
      project: route.project,
      agent: selected.agent_id,
      version: selected.id,
      environmentId: activeConnection.registration.environment_id,
      buildSha256: activeConnection.registration.build_sha256,
    }
    inFlight.current = action
    uncertain.current = action
    checkMutation.mutate(action)
  }

  if (project.isPending || (project.isFetching && !detail)) {
    return (
      <section className="p06-hub" lang={english ? 'en' : 'zh-CN'}>
        <p role="status" className="kei-delayed-status">{english ? 'Loading project assistant versions…' : '正在读取项目助手版本…'}</p>
      </section>
    )
  }

  if (project.isError || !detail) {
    return (
      <section className="p06-hub" lang={english ? 'en' : 'zh-CN'}>
        <div className="p06-glass p06-area p06-none">
          <Bot size={28} aria-hidden="true" />
          <h2>{english ? 'Unable to load assistant versions' : '助手版本读取失败'}</h2>
          <p>{english ? 'Your selection is preserved. Try again.' : '已保留当前路径，请重新读取项目记录。'}</p>
          {project.error ? (
            <RegistryFailure
              error={project.error}
              retry={() => void project.refetch()}
              unavailable={english ? 'Temporarily unable to read project records.' : '暂时无法读取项目记录。'}
              notFound={english ? 'Project not found or access denied.' : '项目不存在或无权访问。'}
            />
          ) : (
            <button type="button" className="p06-act p06-dark" onClick={() => void project.refetch()}>
              {english ? 'Retry' : '重试读取'}
            </button>
          )}
        </div>
      </section>
    )
  }

  const headBar = (
    <div className="p06-spread p06-title">
      <div>
        <div className="p06-back-row">
          <Link className="p06-link" to={catalogLink(detail.id)}>
            <ArrowLeft size={15} aria-hidden="true" />
            {english ? 'Back to catalog' : '返回项目目录'}
          </Link>
        </div>
        <h1>{english ? 'Manage agents' : '助手管理'}</h1>
        <p>
          {english
            ? 'Review member access and real evidence each version can provide before running checks.'
            : '核对当前成员权限与每个版本实际可返回的证据，再决定是否核对连接或本机试跑。'}
        </p>
      </div>
      <div className="p06-inline">
        <Link className="p06-act p06-dark" to={localCheckUrl}>
          <FileText size={16} aria-hidden="true" />
          {english ? 'Check existing answer' : '检查已有回答'}
        </Link>
      </div>
    </div>
  )

  if (detail.versions.length === 0) {
    return (
      <section className="p06-hub" lang={english ? 'en' : 'zh-CN'}>
        {headBar}
        <div className="p06-glass p06-area p06-none" role="status">
          <Bot size={28} aria-hidden="true" />
          <h2>{english ? 'No assistant versions yet' : '暂无已登记助手版本'}</h2>
          <p>
            {english
              ? 'This project has no registered assistant versions. You can still check an existing answer without setup.'
              : '当前项目尚未登记助手版本。可先使用免配置「检查已有回答」，或返回目录查看其他项目。'}
          </p>
        </div>
      </section>
    )
  }

  if (hasExplicitVersion && !selected) {
    return (
      <section className="p06-hub" lang={english ? 'en' : 'zh-CN'}>
        {headBar}
        <div className="p06-glass p06-area p06-none" role="alert">
          <Bot size={28} aria-hidden="true" />
          <h2>{english ? 'Assistant version not found' : '此项目下没有该助手版本'}</h2>
          <p>
            {english
              ? 'The requested agent or version does not belong to this project, or is unavailable.'
              : '请求的 Agent 或版本编号不属于当前项目，或已被移除。'}
          </p>
          <div className="p06-inline">
            <Link className="p06-act p06-dark" to={assistantHref(detail.id, '', '', langParam)}>
              {english ? 'View available versions' : '查看本项目已登记版本'}
            </Link>
            <Link className="p06-act" to={catalogLink(detail.id)}>
              {english ? 'Back to catalog' : '返回项目目录'}
            </Link>
          </div>
        </div>
      </section>
    )
  }

  const activeVersion = selected!
  const activeAgent = detail.agents.find((a) => a.id === activeVersion.agent_id)
  const assistantLabel = (id: string, name?: string) => name && detail.agents.some(agent => agent.id !== id && agent.name === name)
    ? name + ' (' + id + ')' : name ?? id
  const activeAssistantName = assistantLabel(activeVersion.agent_id, activeAgent?.name)
  const activeEnv = detail.environments.find((e) => e.id === activeVersion.environment_id)
  const activeVersionLabel =
    versionLabels?.get(versionKey(activeVersion.agent_id, activeVersion.id)) ?? activeVersion.name

  const readiness = activeConnection ? readinessBadge(activeConnection.capabilities.readiness, english) : null
  const perm = activeConnection ? accessBadge(activeConnection.access, english) : null
  const explained = activeConnection
    ? accessExplanation(activeConnection.access, activeConnection.capabilities.readiness, english)
    : null
  const checklist = activeConnection ? buildChecklistRows(activeConnection, english) : []
  const evidenceFacts = activeConnection ? buildEvidenceFacts(activeConnection, english) : []
  const isReadonly = activeConnection?.access.role === 'readonly'
  const currentFeedback = checkFeedback?.target === target && checkFeedback.epoch === epoch ? checkFeedback : null

  return (
    <section className="p06-hub" ref={sectionRef} lang={english ? 'en' : 'zh-CN'}>
      {headBar}

      {isReadonly && (
        <div className="p06-read-banner" role="status">
          <Info size={16} aria-hidden="true" />
          <span>
            {english
              ? 'Read-only project access. You can inspect capabilities and historical evidence, but cannot trigger connection checks or local smoke runs.'
              : '当前为项目只读成员：可核对版本能力依据与历史记录，发起连接核对或本机试跑需项目管理员授权。'}
          </span>
        </div>
      )}

      <div className="p06-spread p06-group">
        <div className="p06-inline">
          <Bot size={20} aria-hidden="true" />
          <h2>{detail.name}</h2>
          <span className="p06-tag">
            {detail.versions.length} {english ? 'versions' : '个已登记版本'}
          </span>
        </div>
      </div>

      <div className="p06-current-bar" role="region" aria-label={english ? 'Selected version summary' : '当前查看版本提示'}>
        <div className="p06-inline">
          <small>{english ? 'Viewing' : '当前查看'}</small>
          <code className="p06-ver-code">{activeVersion.id}</code>
          <strong>{activeVersion.name === activeVersion.id ? activeAssistantName : activeVersion.name}</strong>
          {perm && <span className={'p06-tag ' + perm.tone}>{perm.label}</span>}
        </div>
        <button type="button" className="p06-link" onClick={jumpToPanels}>
          {english ? 'Jump to scope' : '定位到能力清单'}
          <ArrowDown size={14} aria-hidden="true" />
        </button>
      </div>

      <div className="p06-deck" role="group" aria-label={english ? 'Registered assistant versions' : '已登记助手版本'}>
        {detail.versions.map((item) => {
          const isCurrent = item.agent_id === activeVersion.agent_id && item.id === activeVersion.id
          const itemAgent = detail.agents.find((a) => a.id === item.agent_id)
          const itemEnv = detail.environments.find((e) => e.id === item.environment_id)
          const historical = item.mode === 'historical'
          // Version cards state registration configuration only — never caller write permission.
          const cardTag = historical
            ? { label: english ? 'Historical only' : '仅历史/导入', tone: 'warm' }
            : item.local_run_available
              ? { label: english ? 'Local entry configured' : '已配置本机入口', tone: '' }
              : { label: english ? 'Registered only' : '仅登记', tone: '' }
          return (
            <button
              key={item.agent_id + '/' + item.id}
              type="button"
              className="p06-glass p06-version"
              aria-pressed={isCurrent}
              onClick={() => handleSelectVersion(item.agent_id, item.id)}
            >
              <span className="p06-spread p06-card-id-row">
                <span className="p06-inline">
                  <span className="p06-stamp" aria-hidden="true">
                    {historical ? <History size={15} /> : <GitBranch size={15} />}
                  </span>
                  <b>{item.id}</b>
                </span>
                <span className={'p06-tag ' + cardTag.tone}>{cardTag.label}</span>
              </span>
              {item.name !== item.id && <strong>{item.name}</strong>}
              <small>{assistantLabel(item.agent_id, itemAgent?.name)} · {itemEnv?.name ?? item.environment_id}</small>
              <span className="p06-spread p06-vfoot">
                <small>
                  {historical
                    ? english ? 'Historical record' : '历史/导入模式'
                    : english ? 'Current registration' : '当前登记版本'}
                </small>
                <span className="p06-inline">
                  {isCurrent ? (
                    <>
                      <Check size={14} aria-hidden="true" />
                      {english ? 'Selected' : '当前查看'}
                    </>
                  ) : (
                    english ? 'Select' : '查看版本'
                  )}
                </span>
              </span>
            </button>
          )
        })}
      </div>

      <div className="p06-panels" ref={panelsRef}>
        {connection.isError || invalidEvidence ? (
          <section className="p06-glass p06-area p06-none p06-span-all" role="alert">
            <Bot size={26} aria-hidden="true" />
            <h2>{english ? 'Unable to load capability evidence' : '能力与权限核对读取失败'}</h2>
            <p>
              {english
                ? 'Your version selection is preserved. Retry loading server verification data.'
                : '已保留当前所选版本，请重试读取服务端权限与可采证据信息。'}
            </p>
            {invalidEvidence ? <>
              <p>{english ? 'The evidence does not match the current registration or role.' : '回执与当前版本登记或成员角色不一致。'}</p>
              <button type="button" className="p06-act" onClick={() => {
                void project.refetch()
                void connection.refetch()
              }}>{english ? 'Retry' : '重试核对'}</button>
            </> : connection.error && <RegistryFailure
              error={connection.error}
              retry={() => void connection.refetch()}
              unavailable={english ? 'Connection service temporarily unavailable.' : '连接与能力核对服务暂不可用。'}
              notFound={english ? 'Version not found or access revoked.' : '版本不存在或访问权限已撤销。'}
            />}
          </section>
        ) : !activeConnection ? (
          <section className="p06-glass p06-area p06-span-all kei-delayed-status" role="status">
            <p>{english ? 'Checking member permissions and real version evidence…' : '正在向服务端核对成员权限与版本真实证据…'}</p>
          </section>
        ) : (
          <>
            <section
              key={activeVersion.agent_id + '/' + activeVersion.id + '/overview'}
              className="p06-glass p06-area kei-panel-enter"
              aria-label={english ? 'Version overview' : '版本概况'}
            >
              <div className="p06-spread">
                <div>
                  <h2>
                    <code className="p06-ver-code">{activeVersion.id}</code>{' '}
                    {activeVersion.name !== activeVersion.id ? activeVersion.name : activeAssistantName}
                  </h2>
                  <div className="p06-inline p06-badges">
                    {readiness && <span className={'p06-tag ' + readiness.tone}>{readiness.label}</span>}
                    {perm && <span className={'p06-tag ' + perm.tone}>{perm.label}</span>}
                  </div>
                </div>
                <Link className="p06-link" to={catalogLink(detail.id, activeVersion.agent_id, activeVersion.id)}>
                  {english ? 'Registry details' : '旧版登记详情'}
                  <ChevronRight size={15} aria-hidden="true" />
                </Link>
              </div>

              <dl className="p06-facts">
                <div className="p06-spread p06-digest-row">
                  <dt>{english ? 'Build digest (SHA-256)' : '构建校验值'}</dt>
                  <dd>
                    <span className="p06-inline">
                      <code title={activeConnection.registration.build_sha256}>
                        {shortDigest(activeConnection.registration.build_sha256)}
                      </code>
                      <CopyButton
                        key={activeConnection.registration.build_sha256}
                        value={activeConnection.registration.build_sha256}
                        label={english ? 'Build SHA-256' : '构建校验值'}
                      />
                    </span>
                    <details className="p06-digest-full">
                      <summary>{english ? 'Full value' : '查看完整值'}</summary>
                      <code>{activeConnection.registration.build_sha256}</code>
                    </details>
                  </dd>
                </div>
                <div className="p06-spread">
                  <dt>{english ? 'Latest verification' : '最近核查来源与时间'}</dt>
                  <dd>
                    {activeConnection.capabilities.latest_check_source === 'connection_check' && !checkMatches
                      ? english ? 'Receipt binding cannot be verified' : '回执归属未核实'
                      : <>{checkSourceLabel(activeConnection.capabilities.latest_check_source, english)} ·{' '}
                        {formatCapabilityDate(activeConnection.capabilities.latest_check_at, english)}</>}
                  </dd>
                </div>
                <div className="p06-spread">
                  <dt>{english ? 'Current member role' : '当前成员角色'}</dt>
                  <dd>{roleLabel(activeConnection.access.role, english)}</dd>
                </div>
              </dl>
              <details className="p06-registration">
                <summary>{english ? 'Registration and receipt details' : '技术登记与回执'}</summary>
                <dl className="p06-facts">
                  <div className="p06-spread">
                    <dt>{english ? 'Project / Agent / Version' : '项目 / 助手 / 版本'}</dt>
                    <dd><code>{detail.id}</code> / <code>{activeVersion.agent_id}</code> / <code>{activeVersion.id}</code></dd>
                  </div>
                  <div className="p06-spread">
                    <dt>{english ? 'Environment' : '使用环境'}</dt>
                    <dd>{activeEnv?.name ?? activeVersion.environment_id} (<code>{activeVersion.environment_id}</code>)</dd>
                  </div>
                  <div className="p06-spread">
                    <dt>{english ? 'Record type' : '版本性质'}</dt>
                    <dd>{activeConnection.capabilities.is_historical
                      ? english ? 'Historical / imported only' : '历史/导入记录（不发起新调用）'
                      : english ? 'Current registration' : '当前登记版本'}</dd>
                  </div>
                  {latestCheck && <div className="p06-spread">
                    <dt>{english ? 'Connection check receipt' : '连接核对回执'}</dt>
                    <dd>{checkMatches
                      ? <><code>{latestCheck.id}</code> · {formatCapabilityDate(latestCheck.checked_at, english)}</>
                      : english ? 'Receipt binding cannot be verified' : '回执归属未核实'}</dd>
                  </div>}
                </dl>
                {explained && <div className="p06-explain">
                  <Info size={16} aria-hidden="true" />
                  <div><p>{explained.reason}</p><p className="p06-next-step">{explained.nextStep}</p></div>
                </div>}
              </details>

              {currentFeedback && (
                <div
                  className={currentFeedback.kind === 'err' ? 'p06-feedback p06-feedback-err' : 'p06-feedback'}
                  role={currentFeedback.kind === 'err' ? 'alert' : 'status'}
                >
                  {currentFeedback.kind === 'ok'
                    ? english ? 'Connection check recorded from server registration and local receipts.' : '已按当前登记与本机回执完成一次连接核对。'
                    : currentFeedback.error instanceof ProjectRequestError && currentFeedback.error.code === 'FORBIDDEN_READONLY_ROLE'
                      ? english ? 'Read-only project members cannot trigger connection checks.' : '当前项目成员角色为只读，无权发起连接核对。'
                      : english ? 'Connection check could not be confirmed. Please retry.' : '未能确认连接核对结果，请重试。'}
                </div>
              )}

              <div className="p06-spread p06-foot">
                <div className="p06-inline">
                  <Link className="p06-link" to={experimentHref(detail.id)}>
                    {english ? 'Comparisons' : '改动对比'}
                    <ChevronRight size={14} aria-hidden="true" />
                  </Link>
                  <Link className="p06-link" to={runHistoryHref(detail.id)}>
                    {english ? 'Run history' : '运行历史'}
                    <ChevronRight size={14} aria-hidden="true" />
                  </Link>
                </div>
                <div className="p06-inline">
                  <button
                    type="button"
                    className="p06-act"
                    disabled={isReadonly || !activeConnection.access.can_check_connection || Boolean(checkMutation.isPending && inFlight.current?.epoch === epoch)}
                    onClick={handleRunCheck}
                  >
                    <RefreshCw size={15} aria-hidden="true" />
                    {checkMutation.isPending && inFlight.current?.epoch === epoch
                      ? english ? 'Checking…' : '核对中…'
                      : english ? 'Check connection' : '核对连接与回执'}
                  </button>
                  {!isReadonly && activeConnection.access.can_run_local_smoke && activeVersion.local_run_available ? (
                    <button
                      type="button"
                      className="p06-act"
                      onClick={() => {
                        if (!access.canReadProjectNow(route.project)) return
                        onLocalDraft({
                          projectId: detail.id,
                          projectName: detail.name,
                          agentId: activeVersion.agent_id,
                          versionId: activeVersion.id,
                          versionName: activeVersionLabel,
                          buildSha256: activeVersion.build_sha256,
                          environmentId: activeVersion.environment_id,
                        })
                      }}
                    >
                      <Play size={15} aria-hidden="true" />
                      {english ? 'Create local smoke draft' : '建立本机试跑草稿'}
                    </button>
                  ) : (
                    <button type="button" className="p06-act" disabled>
                      <LockKeyhole size={15} aria-hidden="true" />
                      {activeConnection.access.status === 'readonly_role'
                        ? english ? 'No run access' : '只读角色不可试跑'
                        : activeConnection.access.status === 'historical_only'
                          ? english ? 'Review history only' : '仅复查历史记录'
                          : english ? 'Not runnable locally' : '暂不可本机试跑'}
                    </button>
                  )}
                  <Link className="p06-act p06-dark" data-resource-focus="assistant-version"
                    state={{ resourceOrigin: location.key }}
                    to={newEvaluationHref({ project: detail.id, mode: 'trial',
                      agent: activeVersion.agent_id, agentVersion: activeVersion.id }, langParam)}
                    onClick={() => rememberEvaluation('assistant-version', assistantHref(detail.id, activeVersion.agent_id, activeVersion.id, langParam))}>
                    {english ? 'New evaluation with this version' : '用此助手版本新建评测'}
                  </Link>
                </div>
              </div>
            </section>

            <section
              key={activeVersion.agent_id + '/' + activeVersion.id + '/scope'}
              ref={scopeSectionRef}
              className="p06-glass p06-area p06-scope kei-panel-enter"
              aria-label={english ? 'Version capabilities checklist' : '版本能力一页清单'}
            >
              <div className="p06-spread">
                <div className="p06-inline">
                  <h2 ref={scopeHeadingRef} tabIndex={-1}>
                    {english ? 'Evaluation scope' : '可以评测什么'}
                  </h2>
                  <code className="p06-ver-code">{activeVersion.id}</code>
                </div>
                <button
                  ref={evidenceTriggerRef}
                  type="button"
                  className="p06-link"
                  onClick={openEvidence}
                >
                  {english ? 'Evidence' : '查看依据'}
                  <ChevronRight size={15} aria-hidden="true" />
                </button>
              </div>

              <div className="p06-list">
                {checklist.map((row) => {
                  const Icon = rowIcon(row, activeConnection.access.can_run_local_smoke)
                  return (
                    <div key={row.id} className={'p06-line' + (row.weak ? ' p06-weak' : '')}>
                      <span>
                        <Icon size={16} aria-hidden="true" />
                        {row.label}
                      </span>
                      <b>{row.value}</b>
                    </div>
                  )
                })}
              </div>

            </section>
          </>
        )}
      </div>

      {modalOpen && activeConnection && (
        <Modal
          title={`${activeVersion.id} · ${english ? 'Connection and evidence' : '接入权限与可采证据依据'}`}
          close={closeEvidence}
          startDismiss={startDismissEvidence}
          resumeOnAccess={true}
        >
          <div ref={evidenceBodyRef} className="p06-modal-body" lang={english ? 'en' : 'zh-CN'}>
            <div
              ref={evidenceScrollRef}
              className="p06-facts-modal"
              tabIndex={0}
              role="region"
              aria-label={english ? 'Evidence details' : '可采证据详情'}
              onScroll={(event) => {
                savedReadingRef.current = {
                  targetKey,
                  scrollTop: event.currentTarget.scrollTop,
                  focusTarget:
                    savedReadingRef.current?.targetKey === targetKey
                      ? savedReadingRef.current.focusTarget
                      : document.activeElement === event.currentTarget
                        ? { kind: 'scroller' }
                        : null,
                }
              }}
            >
              {evidenceFacts.map((fact) => {
                const Icon = factIcon(fact.id)
                return (
                  <div key={fact.id} className={fact.weak ? 'p06-fact-weak' : undefined}>
                    <div className="p06-fact-head">
                      <b>
                        <Icon size={16} aria-hidden="true" />
                        {fact.label}
                      </b>
                      <strong>{fact.value}</strong>
                    </div>
                    <small className="p06-fact-source">
                      {english ? 'Source: ' : '依据来源：'}
                      {fact.sourceLabel}
                    </small>
                    <p className="p06-fact-detail">{fact.detail}</p>
                    {fact.sourcePath && (
                      <details
                        className="p06-tech-source"
                        data-fact-id={fact.id}
                        open={openTechIds.includes(fact.id)}
                        onToggle={(event) => {
                          const isOpen = event.currentTarget.open
                          setOpenTechIds((prev) =>
                            isOpen
                              ? prev.includes(fact.id)
                                ? prev
                                : [...prev, fact.id]
                              : prev.filter((id) => id !== fact.id),
                          )
                        }}
                      >
                        <summary>{english ? 'Technical record path' : '技术记录路径'}</summary>
                        <code>{fact.sourcePath}</code>
                      </details>
                    )}
                  </div>
                )
              })}
            </div>
            <p className="p06-modal-footnote">
              {english
                ? 'All items come from real project registrations, connection checks, local smoke receipts, and matching frozen experiment records. Unknown metrics are never fabricated, and local smoke does not equal external model execution or answer quality.'
                : '以上结论均由服务端按真实项目登记、连接核对、本机冒烟回执及同环境同构建冻结实验记录计算；未知项不作补造，连接可用或本机冒烟不代表回答正确或已接通外部模型。'}
            </p>
          </div>
        </Modal>
      )}
    </section>
  )
}
