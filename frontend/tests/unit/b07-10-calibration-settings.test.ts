import assert from 'node:assert/strict'
import test from 'node:test'
import {
  calibrationAgreementDeltaPp,
  calibrationAgreementMetrics,
  calibrationPieStops,
  formatAgreementPercent,
  pendingDisagreements,
} from '../../src/features/portal/calibrationModel.ts'
import {
  draftFromSettings,
  evaluatePreflightChecks,
  formatBudgetCents,
  isDraftDirty,
  parseBudgetInput,
  validateBudgetInputs,
} from '../../src/features/portal/projectSettingsModel.ts'

test('calibrationAgreementMetrics preserves exact denominator and never fabricates 0% on zero comparable samples', () => {
  const zero = calibrationAgreementMetrics({
    total: 3,
    reference_judged: 0,
    compared: 0,
    detected: 0,
    correct_pass: 0,
    false_positive: 0,
    false_negative: 0,
    scorer_pending: 1,
    reference_pending: 2,
  })
  assert.equal(zero.compared, 0)
  assert.equal(zero.ratePercent, null)
  assert.equal(formatAgreementPercent(zero.ratePercent, '无可判样本'), '无可判样本')
  assert.equal(calibrationPieStops(zero), null)

  const before = {
    total: 12,
    reference_judged: 10,
    compared: 10,
    detected: 3,
    correct_pass: 3,
    false_positive: 2,
    false_negative: 2,
    scorer_pending: 0,
    reference_pending: 2,
  }
  const after = {
    total: 12,
    reference_judged: 10,
    compared: 10,
    detected: 5,
    correct_pass: 4,
    false_positive: 1,
    false_negative: 0,
    scorer_pending: 0,
    reference_pending: 2,
  }
  assert.equal(calibrationAgreementMetrics(after).agreed, 9)
  assert.equal(calibrationAgreementMetrics(after).ratePercent, 90)
  assert.equal(calibrationAgreementDeltaPp(before, after), 30)
  assert.ok(calibrationPieStops(calibrationAgreementMetrics(after))?.startsWith('conic-gradient('))
})

test('pendingDisagreements only flags samples with all votes in, split verdicts, and no adjudication', () => {
  const mkVote = (subject: string, verdict: 'passed' | 'failed' | 'pending') => ({
    subject,
    submitted_at: '2026-12-24T00:00:00Z',
    ballot: { verdict, basis: 'basis', source: 'expert' as const },
  })
  const baseSample = {
    sample: { id: 's1' },
    sample_sha256: 'a'.repeat(64),
    question: 'Q',
    actual_answer: null,
    adjudication: null,
    resolution: null,
  } as unknown as Parameters<typeof pendingDisagreements>[0][number]

  const split = { ...baseSample, sample: { id: 'split' }, votes: [mkVote('r1', 'passed'), mkVote('r2', 'failed')] } as typeof baseSample
  const unanimous = { ...baseSample, sample: { id: 'same' }, votes: [mkVote('r1', 'passed'), mkVote('r2', 'passed')] } as typeof baseSample
  const incomplete = { ...baseSample, sample: { id: 'one' }, votes: [mkVote('r1', 'passed')] } as typeof baseSample
  const adjudicated = { ...split, sample: { id: 'done' }, adjudication: { subject: 'owner' } } as typeof baseSample

  const result = pendingDisagreements([split, unanimous, incomplete, adjudicated], 2)
  assert.deepEqual(result.map(item => item.sample.id), ['split'])
})

test('budget parser and validator enforce independent caps, exact cents, and observed spend floor', () => {
  assert.deepEqual(parseBudgetInput(''), { ok: true, cents: null })
  assert.deepEqual(parseBudgetInput('20'), { ok: true, cents: 2000 })
  assert.deepEqual(parseBudgetInput('20.5'), { ok: true, cents: 2050 })
  assert.deepEqual(parseBudgetInput('0'), { ok: false, reason: 'must_be_positive' })
  assert.deepEqual(parseBudgetInput('-5'), { ok: false, reason: 'invalid_format' })
  assert.deepEqual(parseBudgetInput('12.345'), { ok: false, reason: 'invalid_format' })
  assert.equal(formatBudgetCents(2050, 'CNY'), '¥20.50')
  assert.equal(formatBudgetCents(50000, 'USD'), '$500')
  assert.equal(formatBudgetCents(null, 'CNY'), null)

  const valid = validateBudgetInputs('25', '500', 18600)
  assert.deepEqual(valid, { ok: true, perRunCents: 2500, monthlyCents: 50000 })

  const belowSpend = validateBudgetInputs('25', '100', 18600)
  assert.equal(belowSpend.ok, false)
  if (!belowSpend.ok) assert.equal(belowSpend.issue.code, 'monthly_below_observed')

  const exceedsMonthly = validateBudgetInputs('600', '500', 0)
  assert.equal(exceedsMonthly.ok, false)
  if (!exceedsMonthly.ok) assert.equal(exceedsMonthly.issue.code, 'per_run_exceeds_monthly')
})

test('preflight checks and dirty detection reflect real project settings without inferring plan caps', () => {
  const view = {
    project_id: 'fin',
    project_name: 'Finance',
    configured: false,
    revision: 0,
    settings: {
      connection_mode: 'test_environment' as const,
      default_environment_id: null,
      default_agent_id: null,
      default_version_id: null,
      retrieval_policy: 'readonly_pinned' as const,
      default_suite_id: null,
      default_suite_version_id: null,
      budget_currency: 'CNY' as const,
      per_run_budget_cents: null,
      monthly_budget_cents: null,
      trace_capture_mode: 'redacted_steps' as const,
      trace_retention_days: 30 as const,
      diagnostic_rule_replay: 'once' as const,
      external_writes_allowed: false as const,
      raw_secrets_excluded: true as const,
    },
    permissions: {
      member_role: 'readonly' as const,
      can_manage_settings: false,
      can_manage_members: false,
      can_run_evaluations: false,
      restricted_reason: 'readonly',
    },
    spend_summary: {
      currency: 'CNY' as const,
      month: '2026-12',
      observed_cents: 0,
      observed_batches: 0,
      basis: 'none',
    },
    available_environments: [],
    available_versions: [],
    available_suites: [],
    available_connections: [],
    cutover_mode: 'legacy_only',
    recent_changes: [],
  }
  const checks = evaluatePreflightChecks(view, undefined, 'batch')
  assert.equal(checks.budget.blocked, true)
  assert.equal(checks.connection.blocked, true)
  assert.equal(checks.members.blocked, true)
  assert.equal(checks.trace.ready, true)

  const draft = draftFromSettings(view.settings)
  assert.equal(isDraftDirty(draft, view.settings), false)
  assert.equal(isDraftDirty({ ...draft, per_run_budget: '30' }, view.settings), true)
})
