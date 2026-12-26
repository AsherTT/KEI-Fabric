import type { ProjectMemberDirectory, ProjectSettingsConfig, ProjectSettingsView } from '../../api/client.ts'

export type SettingsCategoryKey = 'budget' | 'connection' | 'sources' | 'trace' | 'diagnostics' | 'members'

export const SETTINGS_CATEGORY_ORDER: readonly SettingsCategoryKey[] = [
  'budget',
  'connection',
  'sources',
  'trace',
  'diagnostics',
  'members',
]

export function currencySymbol(currency: 'CNY' | 'USD'): string {
  return currency === 'USD' ? '$' : '¥'
}

export function formatBudgetCents(cents: number | null | undefined, currency: 'CNY' | 'USD'): string | null {
  if (cents === null || cents === undefined) return null
  const amount = cents / 100
  const formatted = amount.toLocaleString('en-US', {
    minimumFractionDigits: cents % 100 === 0 ? 0 : 2,
    maximumFractionDigits: 2,
  })
  return currencySymbol(currency) + formatted
}

export function centsToInputText(cents: number | null | undefined): string {
  if (cents === null || cents === undefined) return ''
  return cents % 100 === 0 ? String(cents / 100) : (cents / 100).toFixed(2)
}

export type ParsedBudgetResult =
  | { ok: true; cents: number | null }
  | { ok: false; reason: 'invalid_format' | 'must_be_positive' | 'too_large' }

const MAX_BUDGET_CENTS = 9_007_199_254_740_991

export function parseBudgetInput(raw: string): ParsedBudgetResult {
  const trimmed = raw.trim()
  if (!trimmed) return { ok: true, cents: null }
  if (!/^\d+(?:\.\d{1,2})?$/.test(trimmed)) return { ok: false, reason: 'invalid_format' }
  const [wholePart, fracPart = ''] = trimmed.split('.')
  const whole = Number(wholePart)
  const frac = Number(fracPart.padEnd(2, '0'))
  if (!Number.isSafeInteger(whole)) return { ok: false, reason: 'too_large' }
  const cents = whole * 100 + frac
  if (!Number.isSafeInteger(cents) || cents > MAX_BUDGET_CENTS) return { ok: false, reason: 'too_large' }
  if (cents < 1) return { ok: false, reason: 'must_be_positive' }
  return { ok: true, cents }
}

export type BudgetValidationIssue = {
  field: 'per_run' | 'monthly'
  code: 'invalid_format' | 'must_be_positive' | 'too_large' | 'per_run_exceeds_monthly' | 'monthly_below_observed'
}

export function validateBudgetInputs(
  perRunRaw: string,
  monthlyRaw: string,
  observedMonthlyCents: number,
): { ok: true; perRunCents: number | null; monthlyCents: number | null } | { ok: false; issue: BudgetValidationIssue } {
  const perRun = parseBudgetInput(perRunRaw)
  if (!perRun.ok) return { ok: false, issue: { field: 'per_run', code: perRun.reason } }
  const monthly = parseBudgetInput(monthlyRaw)
  if (!monthly.ok) return { ok: false, issue: { field: 'monthly', code: monthly.reason } }
  if (monthly.cents !== null && monthly.cents < observedMonthlyCents) {
    return { ok: false, issue: { field: 'monthly', code: 'monthly_below_observed' } }
  }
  if (perRun.cents !== null && monthly.cents !== null && perRun.cents > monthly.cents) {
    return { ok: false, issue: { field: 'per_run', code: 'per_run_exceeds_monthly' } }
  }
  return { ok: true, perRunCents: perRun.cents, monthlyCents: monthly.cents }
}

export type PreflightStatus = {
  category: SettingsCategoryKey
  blocked: boolean
  ready: boolean
}

export function evaluatePreflightChecks(
  view: ProjectSettingsView,
  members: ProjectMemberDirectory | undefined,
  scope: 'single' | 'batch',
): Record<SettingsCategoryKey, PreflightStatus> {
  const cfg = view.settings
  const monthlyCap = cfg.monthly_budget_cents ?? null
  const perRunCap = cfg.per_run_budget_cents ?? null
  const remaining = monthlyCap !== null
    ? monthlyCap - view.spend_summary.observed_cents
    : null
  const budgetBlocked =
    (monthlyCap !== null && remaining !== null && remaining <= 0) ||
    (scope === 'batch' && perRunCap === null && monthlyCap === null)
  const connectionBlocked = cfg.connection_mode === 'paused' || view.available_versions.length === 0
  const sourcesBlocked = cfg.retrieval_policy === 'disabled'
  const traceBlocked = false
  const diagnosticsBlocked = false
  const membersBlocked = !view.permissions.can_run_evaluations || (members ? members.admin_count < 1 : false)

  return {
    budget: { category: 'budget', blocked: budgetBlocked, ready: !budgetBlocked },
    connection: { category: 'connection', blocked: connectionBlocked, ready: !connectionBlocked },
    sources: { category: 'sources', blocked: sourcesBlocked, ready: !sourcesBlocked },
    trace: { category: 'trace', blocked: traceBlocked, ready: !traceBlocked },
    diagnostics: { category: 'diagnostics', blocked: diagnosticsBlocked, ready: !diagnosticsBlocked },
    members: { category: 'members', blocked: membersBlocked, ready: !membersBlocked },
  }
}

export type SettingsDraft = {
  connection_mode: ProjectSettingsConfig['connection_mode']
  default_environment_id: string
  default_version_key: string
  retrieval_policy: ProjectSettingsConfig['retrieval_policy']
  default_suite_key: string
  budget_currency: ProjectSettingsConfig['budget_currency']
  per_run_budget: string
  monthly_budget: string
  trace_capture_mode: ProjectSettingsConfig['trace_capture_mode']
  trace_retention_days: ProjectSettingsConfig['trace_retention_days']
  diagnostic_rule_replay: ProjectSettingsConfig['diagnostic_rule_replay']
}

export function draftFromSettings(cfg: ProjectSettingsConfig): SettingsDraft {
  return {
    connection_mode: cfg.connection_mode,
    default_environment_id: cfg.default_environment_id ?? '',
    default_version_key: cfg.default_agent_id && cfg.default_version_id
      ? `${cfg.default_agent_id}::${cfg.default_version_id}` : '',
    retrieval_policy: cfg.retrieval_policy,
    default_suite_key: cfg.default_suite_id && cfg.default_suite_version_id
      ? `${cfg.default_suite_id}::${cfg.default_suite_version_id}` : '',
    budget_currency: cfg.budget_currency,
    per_run_budget: centsToInputText(cfg.per_run_budget_cents),
    monthly_budget: centsToInputText(cfg.monthly_budget_cents),
    trace_capture_mode: cfg.trace_capture_mode,
    trace_retention_days: cfg.trace_retention_days,
    diagnostic_rule_replay: cfg.diagnostic_rule_replay,
  }
}

export function isDraftDirty(draft: SettingsDraft, saved: ProjectSettingsConfig): boolean {
  const baseline = draftFromSettings(saved)
  return (Object.keys(baseline) as (keyof SettingsDraft)[]).some(key => String(draft[key]) !== String(baseline[key]))
}
