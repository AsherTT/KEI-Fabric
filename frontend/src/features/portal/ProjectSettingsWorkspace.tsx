import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import {
  ArrowLeft,
  Check,
  CheckCircle2,
  ChevronRight,
  ClipboardCheck,
  CloudOff,
  Database,
  Eye,
  History,
  Info,
  LockKeyhole,
  PlugZap,
  RefreshCw,
  ScanLine,
  ShieldCheck,
  TriangleAlert,
  Users,
  Wallet,
  Workflow,
  X,
} from 'lucide-react'
import { Dialog } from 'radix-ui'
import { useSearchParams } from 'react-router'
import {
  browserSessionRevision,
  listProjectMembers,
  ProjectRequestError,
  readProjectSettings,
  updateProjectMemberRole,
  updateProjectSettings,
  type ProjectMemberItem,
  type ProjectSettingsView,
} from '@/api/client'
import { Button } from '@/components/ui/button'
import {
  draftFromSettings,
  evaluatePreflightChecks,
  formatBudgetCents,
  isDraftDirty,
  SETTINGS_CATEGORY_ORDER,
  validateBudgetInputs,
  type SettingsCategoryKey,
  type SettingsDraft,
} from './projectSettingsModel'
import { RunSegments } from './ProjectRunBoard'
import { workspaceText, type WorkspaceLanguage } from './workspaceNavigation'
import type { WorkspaceProjects } from './workspaceProjects'
import './project-runs.css'
import './project-settings.css'

type SettingsWorkspaceProps = {
  project: string
  language: WorkspaceLanguage
  access: WorkspaceProjects
}

type RoleOption = ProjectMemberItem['role']

const categoryIcons: Record<SettingsCategoryKey, typeof Users> = {
  members: Users,
  connection: PlugZap,
  sources: Database,
  budget: Wallet,
  trace: ScanLine,
  diagnostics: Workflow,
}

function categoryName(cat: SettingsCategoryKey, t: (zh: string, en: string) => string): string {
  const map: Record<SettingsCategoryKey, [string, string]> = {
    members: ['成员与权限', 'Members & roles'],
    connection: ['模型与连接', 'Model connections'],
    sources: ['工具与资料', 'Tools & sources'],
    budget: ['费用与预算', 'Spend limits'],
    trace: ['过程记录', 'Trace capture'],
    diagnostics: ['辅助诊断', 'Diagnostics'],
  }
  return t(...map[cat])
}

function roleLabel(role: RoleOption, t: (zh: string, en: string) => string): string {
  if (role === 'admin') return t('项目管理员', 'Project admin')
  if (role === 'member') return t('协作成员', 'Collaborator')
  return t('仅查看', 'View only')
}

function connectionModeLabel(mode: string, t: (zh: string, en: string) => string): string {
  if (mode === 'sandbox') return t('隔离沙箱', 'Sandbox')
  if (mode === 'paused') return t('暂停连接', 'Paused')
  return t('评测环境', 'Test environment')
}

function retrievalPolicyLabel(policy: string, t: (zh: string, en: string) => string): string {
  return policy === 'disabled' ? t('暂停检索', 'Disabled') : t('只读固定版本', 'Read-only pinned')
}

function traceModeLabel(mode: string, t: (zh: string, en: string) => string): string {
  return mode === 'answers_only' ? t('仅回答', 'Answers only') : t('脱敏步骤', 'Redacted steps')
}

function replayLabel(mode: string, t: (zh: string, en: string) => string): string {
  return mode === 'disabled' ? t('不复查', 'No replay') : t('最多 1 次', 'Once at most')
}

function SettingsDialog({
  title,
  open,
  onClose,
  t,
  children,
}: {
  title: string
  open: boolean
  onClose: () => void
  t: (zh: string, en: string) => string
  children: React.ReactNode
}) {
  return (
    <Dialog.Root open={open} onOpenChange={next => { if (!next) onClose() }}>
      <Dialog.Portal>
        <Dialog.Overlay className="workspace-overlay" />
        <Dialog.Content className="workspace-popup ps15-dialog" aria-describedby={undefined}>
          <header>
            <Dialog.Title>{title}</Dialog.Title>
            <Dialog.Close asChild>
              <button type="button" className="workspace-icon" aria-label={t('关闭', 'Close')}>
                <X aria-hidden="true" />
              </button>
            </Dialog.Close>
          </header>
          {children}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  )
}

export function ProjectSettingsWorkspace({ project, language, access }: SettingsWorkspaceProps) {
  const t = (zh: string, en: string) => workspaceText(language, zh, en)
  const [params, setParams] = useSearchParams()
  const queryClient = useQueryClient()
  const currentAccess = useRef(access)
  useLayoutEffect(() => { currentAccess.current = access }, [access])

  const initialCat = (SETTINGS_CATEGORY_ORDER.includes(params.get('cat') as SettingsCategoryKey)
    ? (params.get('cat') as SettingsCategoryKey)
    : 'budget')
  const [cat, setCat] = useState<SettingsCategoryKey>(initialCat)
  const [scope, setScope] = useState<'single' | 'batch'>('batch')
  const [draft, setDraft] = useState<SettingsDraft | null>(null)
  const [memberRoleDrafts, setMemberRoleDrafts] = useState<Record<string, RoleOption>>({})
  const [fieldError, setFieldError] = useState<{ field?: string; message: string } | null>(null)
  const [memberMessage, setMemberMessage] = useState<{ tone: 'ok' | 'error'; text: string } | null>(null)
  const [savedNotice, setSavedNotice] = useState(false)
  const [dialog, setDialog] = useState<'' | 'ops' | 'history'>('')
  const [pendingAction, setPendingAction] = useState<(() => void) | null>(null)

  const listRef = useRef<HTMLDivElement>(null)
  const detailRef = useRef<HTMLElement>(null)
  const pos = SETTINGS_CATEGORY_ORDER.indexOf(cat)
  const prevPos = useRef(pos)

  useEffect(() => {
    setDraft(null)
    setMemberRoleDrafts({})
    setFieldError(null)
    setMemberMessage(null)
    setSavedNotice(false)
    setDialog('')
    setPendingAction(null)
  }, [project])

  useEffect(() => {
    if (!savedNotice) return
    const id = window.setTimeout(() => setSavedNotice(false), 3000)
    return () => window.clearTimeout(id)
  }, [savedNotice])

  const sessionRevision = browserSessionRevision() ?? ''
  const settingsQuery = useQuery({
    queryKey: ['project-settings', project, access.proof, sessionRevision],
    queryFn: async ({ signal }) => {
      const rev = browserSessionRevision()
      const data = await currentAccess.current.readAuthorizedProject(project, signal, () => readProjectSettings(project, signal))
      signal.throwIfAborted()
      if (rev !== browserSessionRevision()) throw new ProjectRequestError(401)
      return data
    },
    retry: false,
    staleTime: 0,
    gcTime: 30_000,
    refetchOnMount: 'always',
  })

  const membersQuery = useQuery({
    queryKey: ['project-members', project, access.proof, sessionRevision],
    queryFn: async ({ signal }) => {
      const rev = browserSessionRevision()
      const data = await currentAccess.current.readAuthorizedProject(project, signal, () => listProjectMembers(project, signal))
      signal.throwIfAborted()
      if (rev !== browserSessionRevision()) throw new ProjectRequestError(401)
      return data
    },
    retry: false,
    staleTime: 0,
    gcTime: 30_000,
    refetchOnMount: 'always',
  })

  const view: ProjectSettingsView | undefined = settingsQuery.data
  const hasView = Boolean(view)
  const activeDraft: SettingsDraft | null = view ? (draft ?? draftFromSettings(view.settings)) : null
  const dirty = Boolean(view && activeDraft && isDraftDirty(activeDraft, view.settings))

  useLayoutEffect(() => {
    const el = listRef.current
    if (!el) return
    if (pos !== prevPos.current) {
      el.dataset.forward = String(pos > prevPos.current)
    }
    prevPos.current = pos
    el.dataset.ready = 'true'
  }, [pos, hasView])

  useEffect(() => {
    if (!hasView) return
    let raf2 = 0
    const raf1 = requestAnimationFrame(() => {
      raf2 = requestAnimationFrame(() => {
        if (listRef.current) listRef.current.dataset.animated = 'true'
      })
    })
    return () => {
      cancelAnimationFrame(raf1)
      cancelAnimationFrame(raf2)
    }
  }, [hasView])

  const saveSettingsMutation = useMutation({
    mutationFn: async (nextDraft: SettingsDraft) => {
      if (!view) throw new Error('Settings not loaded')
      const budget = validateBudgetInputs(
        nextDraft.per_run_budget,
        nextDraft.monthly_budget,
        nextDraft.budget_currency === view.spend_summary.currency ? view.spend_summary.observed_cents : 0,
      )
      if (!budget.ok) {
        const msgMap = {
          invalid_format: t('请输入有效的正数金额（最多两位小数），或留空表示不设上限。', 'Enter a positive amount (up to 2 decimals) or leave blank.'),
          must_be_positive: t('金额上限必须大于 0。', 'Budget cap must be greater than 0.'),
          too_large: t('金额超出允许范围。', 'Amount exceeds maximum limit.'),
          per_run_exceeds_monthly: t('单次评测上限不能超过项目月度上限。', 'Per-run cap cannot exceed monthly cap.'),
          monthly_below_observed: t('项目月度上限不能低于本月已记录费用。', 'Monthly cap cannot be below observed monthly spend.'),
        } as const
        throw Object.assign(new Error(msgMap[budget.issue.code]), { field: budget.issue.field })
      }
      const [agentId, versionId] = nextDraft.default_version_key ? nextDraft.default_version_key.split('::') : [null, null]
      const [suiteId, suiteVersionId] = nextDraft.default_suite_key ? nextDraft.default_suite_key.split('::') : [null, null]
      return updateProjectSettings(project, {
        expected_revision: view.revision,
        connection_mode: nextDraft.connection_mode,
        default_environment_id: nextDraft.default_environment_id || null,
        default_agent_id: agentId || null,
        default_version_id: versionId || null,
        retrieval_policy: nextDraft.retrieval_policy,
        default_suite_id: suiteId || null,
        default_suite_version_id: suiteVersionId || null,
        budget_currency: nextDraft.budget_currency,
        per_run_budget_cents: budget.perRunCents,
        monthly_budget_cents: budget.monthlyCents,
        trace_capture_mode: nextDraft.trace_capture_mode,
        trace_retention_days: nextDraft.trace_retention_days,
        diagnostic_rule_replay: nextDraft.diagnostic_rule_replay,
      })
    },
    onSuccess: updated => {
      queryClient.setQueryData(['project-settings', project, access.proof, sessionRevision], updated)
      setDraft(draftFromSettings(updated.settings))
      setFieldError(null)
      setSavedNotice(true)
    },
    onError: error => {
      if (error instanceof ProjectRequestError) {
        setFieldError({
          message: error.detail
            ?? (error.status === 403
              ? t('权限不足，仅项目管理员可修改项目设置。', 'Admin role required to update project settings.')
              : t('保存失败，未保存的修改已保留，请重试。', 'Save failed. Your draft is preserved; please retry.')),
        })
        return
      }
      const field = error && typeof error === 'object' && 'field' in error ? String(error.field) : undefined
      setFieldError({
        field,
        message: error instanceof Error ? error.message : t('保存失败，请重试。', 'Save failed. Please retry.'),
      })
    },
  })

  const saveMemberMutation = useMutation({
    mutationFn: ({ subject, role }: { subject: string; role: RoleOption }) =>
      updateProjectMemberRole(project, subject, { role }),
    onSuccess: async updated => {
      setMemberMessage({
        tone: 'ok',
        text: t(
          `已将 ${updated.display_name}（${updated.subject}）的角色更新为「${roleLabel(updated.role, t)}」。`,
          `Updated ${updated.display_name} (${updated.subject}) to ${roleLabel(updated.role, t)}.`,
        ),
      })
      setMemberRoleDrafts(prev => {
        const next = { ...prev }
        delete next[updated.subject]
        return next
      })
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['project-members', project] }),
        queryClient.invalidateQueries({ queryKey: ['project-settings', project] }),
        queryClient.invalidateQueries({ queryKey: ['registered-project', project] }),
      ])
    },
    onError: error => {
      setMemberMessage({
        tone: 'error',
        text: error instanceof ProjectRequestError && error.detail
          ? error.detail
          : t('成员角色更新失败，请重试。', 'Unable to update member role. Please retry.'),
      })
    },
  })

  if (!settingsQuery.data && (settingsQuery.isPending || settingsQuery.isFetching)) {
    return (
      <section className="ps15-page" lang={language === 'en' ? 'en' : 'zh-CN'}>
        <header className="ps15-between"><h1>{t('项目设置', 'Project settings')}</h1></header>
        <p role="status" className="ps15-hint kei-delayed-status">{t('正在读取项目设置与成员权限…', 'Loading project settings and members…')}</p>
      </section>
    )
  }

  if (settingsQuery.isError || !view || !activeDraft) {
    return (
      <section className="ps15-page" lang={language === 'en' ? 'en' : 'zh-CN'}>
        <header className="ps15-between"><h1>{t('项目设置', 'Project settings')}</h1></header>
        <section className="ps15-glass" style={{ padding: 24, display: 'grid', gap: 12 }}>
          <div className="ps15-hint is-error" role="alert">
            <CloudOff aria-hidden="true" />
            <span>
              {settingsQuery.error instanceof ProjectRequestError && settingsQuery.error.detail
                ? settingsQuery.error.detail
                : t('项目设置加载失败，请检查网络连接后重试。', 'Unable to load project settings. Please retry.')}
            </span>
          </div>
          <div>
            <Button type="button" variant="outline" onClick={() => { void settingsQuery.refetch(); void membersQuery.refetch() }}>
              <RefreshCw aria-hidden="true" />
              {t('重试读取', 'Retry')}
            </Button>
          </div>
        </section>
      </section>
    )
  }

  const members = membersQuery.data
  const checks = evaluatePreflightChecks(view, members, scope)
  const readyCount = SETTINGS_CATEGORY_ORDER.filter(key => checks[key].ready).length
  const firstBlocked = SETTINGS_CATEGORY_ORDER.find(key => checks[key].blocked)
  const readonlySettings = !view.permissions.can_manage_settings

  function selectCategory(next: SettingsCategoryKey) {
    const focusDetail = () => {
      window.requestAnimationFrame(() => {
        if (window.matchMedia('(max-width: 960px)').matches) {
          detailRef.current?.focus({ preventScroll: true })
          detailRef.current?.scrollIntoView({ block: 'start' })
        }
      })
    }
    if (next === cat) {
      focusDetail()
      return
    }
    const proceed = () => {
      setDraft(draftFromSettings(view!.settings))
      setFieldError(null)
      setSavedNotice(false)
      setCat(next)
      const nextParams = new URLSearchParams(params)
      nextParams.set('cat', next)
      setParams(nextParams, { replace: true })
      focusDetail()
    }
    if (dirty) {
      setPendingAction(() => proceed)
    } else {
      proceed()
    }
  }

  function updateDraft(patch: Partial<SettingsDraft>) {
    setDraft({ ...activeDraft!, ...patch })
    setFieldError(null)
    setSavedNotice(false)
  }

  function revertDraft() {
    setDraft(draftFromSettings(view!.settings))
    setFieldError(null)
  }

  const perRunFormatted = formatBudgetCents(view.settings.per_run_budget_cents, view.settings.budget_currency)
  const monthlyFormatted = formatBudgetCents(view.settings.monthly_budget_cents, view.settings.budget_currency)
  const observedFormatted = formatBudgetCents(view.spend_summary.observed_cents, view.spend_summary.currency) ?? '¥0'
  const monthlyCapCents = view.settings.monthly_budget_cents ?? null
  const remainingCents = monthlyCapCents !== null
    ? monthlyCapCents - view.spend_summary.observed_cents
    : null
  const remainingFormatted = remainingCents !== null
    ? formatBudgetCents(Math.max(0, remainingCents), view.settings.budget_currency)
    : null

  function rowSummary(key: SettingsCategoryKey): string {
    const cfg = view!.settings
    if (key === 'budget') {
      const a = perRunFormatted ? `${perRunFormatted} / ${t('次', 'run')}` : t('单次未设', 'No per-run cap')
      const b = monthlyFormatted ? `${monthlyFormatted} / ${t('月', 'mo')}` : t('月度未设', 'No monthly cap')
      return `${a} · ${b}`
    }
    if (key === 'connection') {
      const target = cfg.default_agent_id && cfg.default_version_id
        ? `${cfg.default_agent_id} · ${cfg.default_version_id}`
        : view!.available_versions.length
          ? t(`共 ${view!.available_versions.length} 个已登记版本`, `${view!.available_versions.length} versions registered`)
          : t('暂无已登记版本', 'No registered versions')
      return `${connectionModeLabel(cfg.connection_mode, t)} · ${target}`
    }
    if (key === 'sources') {
      const suite = cfg.default_suite_id && cfg.default_suite_version_id
        ? `${cfg.default_suite_id} / ${cfg.default_suite_version_id}`
        : t('未指定默认题本', 'No default test set')
      return `${retrievalPolicyLabel(cfg.retrieval_policy, t)} · ${suite}`
    }
    if (key === 'trace') {
      return `${traceModeLabel(cfg.trace_capture_mode, t)} · ${cfg.trace_retention_days} ${t('天', 'days')}`
    }
    if (key === 'diagnostics') {
      return `KEI Verifier · ${replayLabel(cfg.diagnostic_rule_replay, t)}`
    }
    return `${roleLabel(view!.permissions.member_role, t)} · ${members ? t(`共 ${members.items.length} 人`, `${members.items.length} members`) : t('读取中', 'Loading')}`
  }

  const ticketHeader = {
    budget: [
      t('项目预算上限', 'Project spend caps'),
      monthlyFormatted ?? t('未设置月度上限', 'Monthly cap unset'),
      perRunFormatted ? t(`单次上限 ${perRunFormatted}`, `Per-run ${perRunFormatted}`) : t('单次上限未设置（不从计划推断）', 'Per-run unset (independent)'),
    ],
    connection: [
      t('当前连接策略', 'Connection mode'),
      connectionModeLabel(view.settings.connection_mode, t),
      view.settings.default_environment_id
        ? t(`默认环境：${view.settings.default_environment_id}`, `Default env: ${view.settings.default_environment_id}`)
        : t('按评测任务选择环境', 'Selected per run'),
    ],
    sources: [
      t('资料与检索策略', 'Source policy'),
      retrievalPolicyLabel(view.settings.retrieval_policy, t),
      t('外部写入已强制禁止', 'External writes disabled'),
    ],
    trace: [
      t('过程记录策略', 'Trace capture'),
      traceModeLabel(view.settings.trace_capture_mode, t),
      `${view.settings.trace_retention_days} ${t('天保留 · 不留密钥', 'days · secrets excluded')}`,
    ],
    diagnostics: [
      t('辅助诊断策略', 'Diagnostics'),
      'KEI Verifier',
      replayLabel(view.settings.diagnostic_rule_replay, t),
    ],
    members: [
      t('项目成员', 'Project members'),
      members ? t(`${members.items.length} 人`, `${members.items.length} people`) : '—',
      members ? t(`管理员 ${members.admin_count} 人`, `${members.admin_count} admin(s)`) : '—',
    ],
  }[cat]

  const TicketIcon = cat === 'budget' ? ClipboardCheck : categoryIcons[cat]
  const usedRatio = view.settings.monthly_budget_cents && view.settings.monthly_budget_cents > 0
    ? Math.min(100, (view.spend_summary.observed_cents / view.settings.monthly_budget_cents) * 100)
    : 0

  return (
    <section className="ps15-page" lang={language === 'en' ? 'en' : 'zh-CN'}>
      <header className="ps15-between">
        <h1>{t('项目设置', 'Project settings')}</h1>
        <div className="ps15-inline">
          <Button type="button" variant="outline" onClick={() => setDialog('history')}>
            {savedNotice ? <Check className="ps15-green" aria-hidden="true" /> : <History aria-hidden="true" />}
            {t('变更记录', 'Changes')}
            {view.recent_changes.length > 0 ? ` · ${view.recent_changes.length}` : ''}
          </Button>
        </div>
      </header>

      <div className="ps15-meta ps15-between">
        <div className="ps15-inline">
          <b>{view.project_name}</b>
          <span>{view.project_id}</span>
          <span className="ps15-badge">
            {readonlySettings ? <Eye aria-hidden="true" /> : <ShieldCheck aria-hidden="true" />}
            {roleLabel(view.permissions.member_role, t)}
          </span>
        </div>
        <div className="ps15-inline">
          <small aria-live="polite" className={savedNotice ? 'ps15-saved' : ''}>
            {savedNotice
              ? t(`已保存至数据库（修订 v${view.revision}）`, `Saved to database (rev ${view.revision})`)
              : view.configured
                ? t(`已保存配置 · 修订 v${view.revision}`, `Saved config · rev ${view.revision}`)
                : t('尚未保存独立项目配置', 'Not yet configured')}
          </small>
          <button type="button" className="analysis-link" onClick={() => setDialog('ops')}>
            <ShieldCheck aria-hidden="true" />
            {t('运行保障', 'Operations')}
            <ChevronRight aria-hidden="true" />
          </button>
        </div>
      </div>

      {view.permissions.restricted_reason && (
        <div className="ps15-hint is-warn" role="status">
          <LockKeyhole aria-hidden="true" />
          <span>{view.permissions.restricted_reason}</span>
        </div>
      )}

      <div className="ps15-run">
        <section className="ps15-glass ps15-checklist" aria-label={t('运行前检查清单', 'Preflight checklist')}>
          <div className="ps15-between">
            <h2>{t('运行前检查', 'Preflight checks')}</h2>
            <RunSegments
              label={t('检查范围', 'Check scope')}
              items={[
                ['single', t('试一题', 'One case')],
                ['batch', t('批量评测', 'Batch')],
              ]}
              selected={scope}
              onChange={setScope}
            />
          </div>

          <div
            className="ps15-rows"
            ref={listRef}
            style={{ '--idx': pos } as CSSProperties}
            role="group"
            aria-label={t('项目设置分类', 'Settings categories')}
          >
            {SETTINGS_CATEGORY_ORDER.map(key => {
              const Icon = categoryIcons[key]
              const status = checks[key]
              return (
                <button
                  key={key}
                  type="button"
                  className={'ps15-line' + (status.blocked ? ' ps15-line-risk' : '')}
                  aria-pressed={cat === key}
                  aria-controls="psDetail"
                  data-cat={key}
                  onClick={() => selectCategory(key)}
                >
                  <span className={'ps15-glyph ps15-g-' + key} aria-hidden="true"><Icon /></span>
                  <span className="ps15-line-text">
                    <b>{categoryName(key, t)}</b>
                    <small>{rowSummary(key)}</small>
                  </span>
                  <span className={'ps15-status ' + (status.blocked ? 'ps15-warn' : 'ps15-green')}>
                    {status.blocked ? <TriangleAlert aria-hidden="true" /> : <CheckCircle2 aria-hidden="true" />}
                    {status.blocked ? t('需调整', 'Check') : t('就绪', 'Ready')}
                  </span>
                  <ChevronRight aria-hidden="true" />
                </button>
              )
            })}
          </div>

          <div className="ps15-between ps15-count" role="status">
            <b>{t('已就绪', 'Ready')} {readyCount} / 6</b>
            {firstBlocked ? (
              <button type="button" className="analysis-link" onClick={() => selectCategory(firstBlocked)}>
                {t('查看', 'Review ')}{categoryName(firstBlocked, t)}
                <ChevronRight aria-hidden="true" />
              </button>
            ) : (
              <span className="ps15-green">{t('项目运行条件就绪', 'Project checks ready')}</span>
            )}
          </div>
        </section>

        <section
          className="ps15-glass ps15-receipt"
          id="psDetail"
          ref={detailRef}
          tabIndex={-1}
          aria-label={categoryName(cat, t)}
        >
          <div key={cat + ':ticket'} className="ps15-ticket kei-panel-enter">
            <div className="ps15-between">
              <span className="ps15-inline">
                <TicketIcon aria-hidden="true" />
                {ticketHeader[0]}
              </span>
              <span className="ps15-desktop-tag">{view.project_id}</span>
              <button
                type="button"
                className="ps15-back"
                onClick={() => {
                  const row = listRef.current?.children[pos] as HTMLElement | undefined
                  row?.focus({ preventScroll: true })
                  row?.scrollIntoView({ block: 'center' })
                }}
              >
                <ArrowLeft aria-hidden="true" />
                {t('回到清单', 'Checks')}
              </button>
            </div>
            <div className="ps15-estimate">{ticketHeader[1]}</div>
            {cat === 'budget' && monthlyCapCents !== null && (
              <div className="ps15-scale" aria-hidden="true">
                <i style={{ width: `${usedRatio}%` }} />
              </div>
            )}
            <div className="ps15-between">
              <span>{ticketHeader[2]}</span>
              <b>{view.configured ? t(`修订 v${view.revision}`, `Rev ${view.revision}`) : t('默认值', 'Defaults')}</b>
            </div>
          </div>

          <div key={cat + ':slip'} className="ps15-slip kei-panel-enter">
            {cat === 'budget' && (
              <div className="ps15-between ps15-balance">
                <span>
                  {t(`本月已记（${view.spend_summary.month}）`, `Observed (${view.spend_summary.month})`)} {observedFormatted}
                </span>
                <b>
                  {remainingFormatted
                    ? `${t('剩余 ', 'Left ')}${remainingFormatted}`
                    : t('未设月度上限', 'No monthly cap')}
                </b>
              </div>
            )}

            <div className="ps15-editor">
              {cat === 'members' ? (
                <>
                  <p className="ps15-intro">
                    {t(
                      '查看项目成员与角色分工。仅项目管理员可变更成员权限，且项目至少须保留一名管理员。',
                      'Review project members and roles. Only project admins can change roles, and at least one admin must remain.',
                    )}
                  </p>
                  {membersQuery.isError ? (
                    <div className="ps15-hint is-error" role="alert">
                      <TriangleAlert aria-hidden="true" />
                      <span>{t('成员列表加载失败。', 'Unable to load project members.')}</span>
                    </div>
                  ) : (
                    <div className="ps15-form">
                      {(members?.items ?? []).map(member => {
                        const selectedRole = memberRoleDrafts[member.subject] ?? member.role
                        const changed = selectedRole !== member.role
                        return (
                          <div className="ps15-field" key={member.subject}>
                            <div>
                              <b>
                                {member.display_name}
                                {member.is_current_user ? ` · ${t('我', 'You')}` : ''}
                              </b>
                              <small>
                                <code>{member.subject}</code>
                                {!member.is_active ? ` · ${t('已停用', 'Inactive')}` : ''}
                              </small>
                            </div>
                            {members?.can_manage_members ? (
                              <div className="ps15-inline">
                                <select
                                  className="ps15-select"
                                  aria-label={t(`${member.display_name} 的角色`, `Role for ${member.display_name}`)}
                                  value={selectedRole}
                                  disabled={saveMemberMutation.isPending}
                                  onChange={e => {
                                    setMemberMessage(null)
                                    setMemberRoleDrafts(prev => ({ ...prev, [member.subject]: e.target.value as RoleOption }))
                                  }}
                                >
                                  <option value="readonly">{t('仅查看 (readonly)', 'View only (readonly)')}</option>
                                  <option value="member">{t('协作成员 (member)', 'Collaborator (member)')}</option>
                                  <option value="admin">{t('项目管理员 (admin)', 'Project admin (admin)')}</option>
                                </select>
                                {changed && (
                                  <Button
                                    type="button"
                                    disabled={saveMemberMutation.isPending}
                                    onClick={() => saveMemberMutation.mutate({ subject: member.subject, role: selectedRole })}
                                  >
                                    {t('更新角色', 'Apply')}
                                  </Button>
                                )}
                              </div>
                            ) : (
                              <span className="ps15-value">{roleLabel(member.role, t)}</span>
                            )}
                          </div>
                        )
                      })}
                    </div>
                  )}
                  {memberMessage && (
                    <div className={'ps15-hint ' + (memberMessage.tone === 'error' ? 'is-error' : '')} role={memberMessage.tone === 'error' ? 'alert' : 'status'}>
                      {memberMessage.tone === 'error' ? <TriangleAlert aria-hidden="true" /> : <Check aria-hidden="true" />}
                      <span>{memberMessage.text}</span>
                    </div>
                  )}
                </>
              ) : (
                <>
                  <fieldset disabled={readonlySettings || saveSettingsMutation.isPending} className="ps15-form">
                    {cat === 'budget' && (
                      <>
                        <div className="ps15-field">
                          <div>
                            <b>{t('计费币种', 'Currency')}</b>
                            <small>{t('用于项目级单次与月度上限校验', 'Applies to project-level spend caps')}</small>
                          </div>
                          <select
                            className="ps15-select"
                            aria-label={t('计费币种', 'Currency')}
                            value={activeDraft.budget_currency}
                            onChange={e => updateDraft({ budget_currency: e.target.value as 'CNY' | 'USD' })}
                          >
                            <option value="CNY">CNY (¥)</option>
                            <option value="USD">USD ($)</option>
                          </select>
                        </div>

                        <label className="ps15-field">
                          <span>
                            <b>{t('单次评测上限', 'Per-run cap')}</b>
                            <small>{t('独立项目设置，留空表示不设单次上限', 'Independent project setting; blank means unset')}</small>
                          </span>
                          <span className="ps15-money">
                            <span>{activeDraft.budget_currency === 'USD' ? '$' : '¥'}</span>
                            <input
                              aria-label={t('单次评测上限', 'Per-run cap')}
                              inputMode="decimal"
                              autoComplete="off"
                              placeholder={t('未设置', 'Unset')}
                              value={activeDraft.per_run_budget}
                              aria-invalid={fieldError?.field === 'per_run'}
                              onChange={e => updateDraft({ per_run_budget: e.target.value })}
                            />
                          </span>
                        </label>

                        <label className="ps15-field">
                          <span>
                            <b>{t('项目月度上限', 'Monthly cap')}</b>
                            <small>{t('所有成员共用，修改不影响历史费用或报告', 'Shared across members; never alters historical costs')}</small>
                          </span>
                          <span className="ps15-money">
                            <span>{activeDraft.budget_currency === 'USD' ? '$' : '¥'}</span>
                            <input
                              aria-label={t('项目月度上限', 'Monthly cap')}
                              inputMode="decimal"
                              autoComplete="off"
                              placeholder={t('未设置', 'Unset')}
                              value={activeDraft.monthly_budget}
                              aria-invalid={fieldError?.field === 'monthly'}
                              onChange={e => updateDraft({ monthly_budget: e.target.value })}
                            />
                          </span>
                        </label>
                      </>
                    )}

                    {cat === 'connection' && (
                      <>
                        <div className="ps15-field">
                          <div>
                            <b>{t('评测连接模式', 'Connection mode')}</b>
                            <small>{t('控制新任务的默认执行环境策略', 'Controls default run execution policy')}</small>
                          </div>
                          <select
                            className="ps15-select"
                            aria-label={t('评测连接模式', 'Connection mode')}
                            value={activeDraft.connection_mode}
                            onChange={e => updateDraft({ connection_mode: e.target.value as SettingsDraft['connection_mode'] })}
                          >
                            <option value="test_environment">{t('评测环境', 'Test environment')}</option>
                            <option value="sandbox">{t('隔离沙箱', 'Sandbox')}</option>
                            <option value="paused">{t('暂停连接', 'Paused')}</option>
                          </select>
                        </div>

                        <div className="ps15-field">
                          <div>
                            <b>{t('默认评测环境', 'Default environment')}</b>
                            <small>{t('从本项目已登记环境中选择', 'Registered environments in this project')}</small>
                          </div>
                          <select
                            className="ps15-select"
                            aria-label={t('默认评测环境', 'Default environment')}
                            value={activeDraft.default_environment_id}
                            onChange={e => updateDraft({ default_environment_id: e.target.value })}
                          >
                            <option value="">{t('按任务自选', 'Choose per run')}</option>
                            {view.available_environments.map(env => (
                              <option key={env.id} value={env.id}>{env.name} ({env.id})</option>
                            ))}
                          </select>
                        </div>

                        <div className="ps15-field">
                          <div>
                            <b>{t('默认助手版本', 'Default agent version')}</b>
                            <small>{t('关联已登记的不可变构建', 'Bound to a registered immutable build')}</small>
                          </div>
                          <select
                            className="ps15-select"
                            aria-label={t('默认助手版本', 'Default agent version')}
                            value={activeDraft.default_version_key}
                            onChange={e => updateDraft({ default_version_key: e.target.value })}
                          >
                            <option value="">{t('按任务自选', 'Choose per run')}</option>
                            {view.available_versions.map(ver => (
                              <option key={`${ver.agent_id}::${ver.version_id}`} value={`${ver.agent_id}::${ver.version_id}`}>
                                {ver.agent_name} · {ver.version_name} ({ver.environment_id})
                              </option>
                            ))}
                          </select>
                        </div>
                      </>
                    )}

                    {cat === 'sources' && (
                      <>
                        <div className="ps15-field">
                          <div>
                            <b>{t('文档检索策略', 'Retrieval policy')}</b>
                            <small>{t('固定题本与资料版本，变更不影响历史报告', 'Pin suite sources without rewriting past reports')}</small>
                          </div>
                          <select
                            className="ps15-select"
                            aria-label={t('文档检索策略', 'Retrieval policy')}
                            value={activeDraft.retrieval_policy}
                            onChange={e => updateDraft({ retrieval_policy: e.target.value as SettingsDraft['retrieval_policy'] })}
                          >
                            <option value="readonly_pinned">{t('只读固定版本', 'Read-only pinned')}</option>
                            <option value="disabled">{t('暂停检索', 'Disabled')}</option>
                          </select>
                        </div>

                        <div className="ps15-field">
                          <div>
                            <b>{t('默认评测集版本', 'Default test set version')}</b>
                            <small>{t('已发布的不可变题本快照', 'Published immutable test set snapshot')}</small>
                          </div>
                          <select
                            className="ps15-select"
                            aria-label={t('默认评测集版本', 'Default test set version')}
                            value={activeDraft.default_suite_key}
                            onChange={e => updateDraft({ default_suite_key: e.target.value })}
                          >
                            <option value="">{t('按任务自选', 'Choose per run')}</option>
                            {view.available_suites.map(suite => (
                              <option key={`${suite.suite_id}::${suite.version_id}`} value={`${suite.suite_id}::${suite.version_id}`}>
                                {suite.title} ({suite.suite_id} / {suite.version_id})
                              </option>
                            ))}
                          </select>
                        </div>

                        <div className="ps15-field">
                          <div>
                            <b>{t('外部系统写入', 'External writes')}</b>
                            <small>{t('评测期强制隔离写副作用', 'Enforced read-only isolation during evaluation')}</small>
                          </div>
                          <span className="ps15-inline"><LockKeyhole aria-hidden="true" />{t('强制禁止', 'Disabled')}</span>
                        </div>
                      </>
                    )}

                    {cat === 'trace' && (
                      <>
                        <div className="ps15-field">
                          <div>
                            <b>{t('记录范围', 'Capture scope')}</b>
                            <small>{t('仅保留定位问题所需的结构化轨迹', 'Keep only structured evidence needed for diagnosis')}</small>
                          </div>
                          <RunSegments
                            label={t('记录范围', 'Capture scope')}
                            items={[
                              ['answers_only', t('仅回答', 'Answers only')],
                              ['redacted_steps', t('脱敏步骤', 'Redacted steps')],
                            ]}
                            selected={activeDraft.trace_capture_mode}
                            onChange={mode => !readonlySettings && updateDraft({ trace_capture_mode: mode })}
                          />
                        </div>

                        <div className="ps15-field">
                          <div>
                            <b>{t('保留时间', 'Retention')}</b>
                            <small>{t('超过期限后可按治理策略清理', 'Retention window for captured traces')}</small>
                          </div>
                          <select
                            className="ps15-select"
                            aria-label={t('保留时间', 'Retention')}
                            value={activeDraft.trace_retention_days}
                            onChange={e => updateDraft({ trace_retention_days: Number(e.target.value) as 7 | 30 | 90 })}
                          >
                            <option value={7}>7 {t('天', 'days')}</option>
                            <option value={30}>30 {t('天', 'days')}</option>
                            <option value={90}>90 {t('天', 'days')}</option>
                          </select>
                        </div>

                        <div className="ps15-field">
                          <div>
                            <b>{t('原始请求与密钥', 'Raw requests & secrets')}</b>
                            <small>{t('平台侧强制脱敏不入库', 'Always excluded from persistence')}</small>
                          </div>
                          <span className="ps15-value">{t('不保留', 'Excluded')}</span>
                        </div>
                      </>
                    )}

                    {cat === 'diagnostics' && (
                      <>
                        <div className="ps15-field">
                          <div>
                            <b>{t('诊断证据来源', 'Evidence source')}</b>
                            <small>{t('跟随当前过程记录配置', 'Follows current trace capture mode')}</small>
                          </div>
                          <span className="ps15-value">{traceModeLabel(view.settings.trace_capture_mode, t)}</span>
                        </div>

                        <div className="ps15-field">
                          <div>
                            <b>{t('原规则复查', 'Rule replay')}</b>
                            <small>{t('不重跑助手，不覆盖已有原判', 'Never reruns the agent or overwrites original verdicts')}</small>
                          </div>
                          <RunSegments
                            label={t('原规则复查', 'Rule replay')}
                            items={[
                              ['disabled', t('不复查', 'No replay')],
                              ['once', t('最多 1 次', 'Once at most')],
                            ]}
                            selected={activeDraft.diagnostic_rule_replay}
                            onChange={mode => !readonlySettings && updateDraft({ diagnostic_rule_replay: mode })}
                          />
                        </div>
                      </>
                    )}
                  </fieldset>

                  <div className={'ps15-hint' + (cat === 'budget' && checks.budget.blocked ? ' is-warn' : '')}>
                    <Info aria-hidden="true" />
                    <span>
                      {cat === 'budget'
                        ? view.spend_summary.basis
                        : cat === 'connection'
                          ? t('不在此处保存明文密钥。连接凭据统一通过环境引用核验。', 'No raw secrets are stored here. Credentials remain referenced externally.')
                          : cat === 'sources'
                            ? t('变更默认题本版本只影响后续新建评测，历史报告严格保留原版本快照。', 'Changing defaults affects future runs only; historical reports keep their original snapshots.')
                            : cat === 'trace'
                              ? t('仅保存回答时，内部检索、重排步骤和耗时明细无法核对。', 'Answer-only capture omits internal step traces and timings.')
                              : t('辅助诊断不重跑助手，也不改写原判；规则修订需通过评分器校准验证。', 'Diagnostics never rerun agents or alter original verdicts.')}
                    </span>
                  </div>

                  {fieldError && (
                    <div className="ps15-hint is-error" role="alert">
                      <TriangleAlert aria-hidden="true" />
                      <span>{fieldError.message}</span>
                    </div>
                  )}

                  {readonlySettings ? (
                    <div className="ps15-inline ps15-value">
                      <Eye aria-hidden="true" />
                      {t('当前账号无项目管理员权限，配置为只读。', 'Read-only view. Project admin role is required to save changes.')}
                    </div>
                  ) : (
                    <div className="ps15-between ps15-foot">
                      <small>
                        {dirty
                          ? t('有未保存的修改', 'Unsaved changes')
                          : t('与服务器已保存状态一致', 'Synced with server')}
                      </small>
                      <div className="ps15-inline">
                        <Button type="button" variant="outline" disabled={!dirty || saveSettingsMutation.isPending} onClick={revertDraft}>
                          {t('撤销', 'Revert')}
                        </Button>
                        <Button
                          type="button"
                          disabled={!dirty || saveSettingsMutation.isPending}
                          onClick={() => saveSettingsMutation.mutate(activeDraft)}
                        >
                          {saveSettingsMutation.isPending
                            ? t('保存中…', 'Saving…')
                            : savedNotice && !dirty
                              ? t('已保存', 'Saved')
                              : t('保存设置', 'Save changes')}
                        </Button>
                      </div>
                    </div>
                  )}
                </>
              )}
            </div>
          </div>
        </section>
      </div>

      <SettingsDialog title={t('运行保障', 'Operations')} open={dialog === 'ops'} onClose={() => setDialog('')} t={t}>
        <div className="ps15-log">
          <div>
            <b>{t('已登记资源', 'Registered assets')}</b>
            <p>
              {t(
                `环境 ${view.available_environments.length} 个 · 助手版本 ${view.available_versions.length} 个 · 题本版本 ${view.available_suites.length} 个 · 模型连接 ${view.available_connections.length} 个`,
                `${view.available_environments.length} env(s) · ${view.available_versions.length} agent version(s) · ${view.available_suites.length} suite version(s) · ${view.available_connections.length} connection(s)`,
              )}
            </p>
          </div>
          <div>
            <b>{t('本月观测费用与项目预算', 'Observed spend & project budget')}</b>
            <p>
              {t('本月已记', 'Observed')}: {observedFormatted} · {t('月度上限', 'Monthly cap')}: {monthlyFormatted ?? t('未设置', 'Unset')} · {t('单次上限', 'Per-run cap')}: {perRunFormatted ?? t('未设置', 'Unset')}
            </p>
          </div>
          <div>
            <b>{t('写入切换模式', 'Cutover mode')}</b>
            <p><code>{view.cutover_mode}</code></p>
          </div>
        </div>
        <div className="ps15-hint">
          <Info aria-hidden="true" />
          <span>{t('此处为只读运行保障快照，不会启动评测任务或切换线上版本。', 'Read-only operations summary. Starts no jobs or deployments.')}</span>
        </div>
      </SettingsDialog>

      <SettingsDialog title={t('设置变更记录', 'Settings change log')} open={dialog === 'history'} onClose={() => setDialog('')} t={t}>
        <div className="ps15-log">
          {view.recent_changes.length === 0 ? (
            <p>{t('本项目尚无持久化设置变更记录。', 'No persisted settings changes recorded yet.')}</p>
          ) : (
            view.recent_changes.map(item => (
              <div key={item.sequence}>
                <b>#{item.sequence} · {categoryName(item.category, t)} · {item.actor}</b>
                <p>{item.summary}</p>
                <small>{item.changed_at}</small>
              </div>
            ))
          )}
        </div>
      </SettingsDialog>

      <SettingsDialog title={t('放弃未保存的修改？', 'Discard unsaved changes?')} open={Boolean(pendingAction)} onClose={() => setPendingAction(null)} t={t}>
        <p style={{ color: 'var(--workspace-sub, #5b6572)', margin: '0 0 16px' }}>
          {t('切换分类将丢弃当前表单中未保存的修改。', 'Switching categories will discard unsaved form edits.')}
        </p>
        <div className="ps15-between">
          <Button type="button" variant="outline" onClick={() => setPendingAction(null)}>
            {t('继续编辑', 'Keep editing')}
          </Button>
          <Button type="button" onClick={() => { const fn = pendingAction; setPendingAction(null); fn?.() }}>
            {t('放弃修改', 'Discard')}
          </Button>
        </div>
      </SettingsDialog>
    </section>
  )
}
