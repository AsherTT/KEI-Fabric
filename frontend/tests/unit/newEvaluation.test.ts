import test from 'node:test'
import assert from 'node:assert/strict'
import {
  buildCasePreviewCriteria,
  collectAdditionalCheckSources,
  computePreviewFingerprint,
  evaluateBudgetAgainstPreview,
  filterAssessmentSummaries,
  formatCentsAmount,
  formatMicrosAmount,
  parseBudgetCapCents,
  parseCallLimit,
  parseImportedLocalRecord,
  resolveBoundAssessments,
  resolveBoundLookupMaterial,
  resolveBoundModelConnections,
  summarizeAssistantEvidence,
  validateServerPreviewResponse,
  type ExecutionPricingLike,
  type ExpectedPreviewBinding,
  type PreviewConditionInput,
} from '../../src/features/portal/newEvaluation.ts'

test('parseImportedLocalRecord 严格校验本地 JSON，省略 excerpt 不得补 true', () => {
  assert.deepEqual(parseImportedLocalRecord(''), { ok: false, code: 'empty' })
  assert.deepEqual(parseImportedLocalRecord('{bad'), { ok: false, code: 'invalid_json' })
  assert.deepEqual(parseImportedLocalRecord('[]'), { ok: false, code: 'not_object' })
  assert.deepEqual(parseImportedLocalRecord('{"case_id":"profit","answer":"30 万元"}'), {
    ok: false,
    code: 'unsupported_case',
  })
  for (const excerpt of [undefined, false, true]) {
    const result = parseImportedLocalRecord(JSON.stringify({ case_id: 'expense', answer: '30 万元', page: 3, excerpt }))
    assert.equal(result.ok, true)
    if (result.ok) {
      assert.equal(result.record.caseId, 'expense')
      assert.equal(result.record.excerptDeclared, excerpt ?? null)
      assert.equal(result.record.excerpt, excerpt === true)
    }
  }
  assert.deepEqual(parseImportedLocalRecord('{"case_id":"income","answer":"   "}'), {
    ok: false,
    code: 'missing_answer',
  })
  assert.deepEqual(parseImportedLocalRecord(JSON.stringify({ case_id: 'income', answer: 'a'.repeat(121) })), {
    ok: false,
    code: 'answer_too_long',
  })
  assert.deepEqual(parseImportedLocalRecord('{"case_id":"income","answer":"120 万元","page":5}'), {
    ok: false,
    code: 'invalid_page',
  })
  assert.deepEqual(parseImportedLocalRecord('{"case_id":"income","answer":"120 万元","page":2,"excerpt":"yes"}'), {
    ok: false,
    code: 'invalid_excerpt',
  })

  // Omitted excerpt MUST remain false (unprovided)
  const omitted = parseImportedLocalRecord('{"case_id":"income","answer":"120 万元","page":2}')
  assert.equal(omitted.ok, true)
  if (omitted.ok) {
    assert.equal(omitted.record.page, 2)
    assert.equal(omitted.record.excerpt, false)
    assert.equal(omitted.record.excerptDeclared, null)
  }

  // Explicit false -> false
  const explicitFalse = parseImportedLocalRecord(
    JSON.stringify({ case_id: 'income', answer: ' 120 万元 ', page: 2, excerpt: false, source_label: '导入样本' }),
  )
  assert.equal(explicitFalse.ok, true)
  if (explicitFalse.ok) {
    assert.equal(explicitFalse.record.answer, '120 万元')
    assert.equal(explicitFalse.record.excerpt, false)
    assert.equal(explicitFalse.record.excerptDeclared, false)
    assert.equal(explicitFalse.record.sourceLabel, '导入样本')
  }

  // Explicit true with page -> true & declared=true
  const explicitTrue = parseImportedLocalRecord('{"case_id":"income","answer":"120 万元","page":2,"excerpt":true}')
  assert.equal(explicitTrue.ok, true)
  if (explicitTrue.ok) {
    assert.equal(explicitTrue.record.excerpt, true)
    assert.equal(explicitTrue.record.excerptDeclared, true)
  }

  // Missing page even if excerpt: true -> excerpt must be false
  const noPage = parseImportedLocalRecord('{"case_id":"income","answer":"120 万元","page":null,"excerpt":true}')
  assert.equal(noPage.ok, true)
  if (noPage.ok) {
    assert.equal(noPage.record.page, 0)
    assert.equal(noPage.record.excerpt, false)
  }
})

test('evaluateBudgetAgainstPreview 阻断跨币种并精确比较同币种最小单位，不将未知当零或重复叠加', () => {
  assert.deepEqual(parseBudgetCapCents('0'), { ok: true, cents: 0 })
  assert.deepEqual(parseBudgetCapCents('12.50'), { ok: true, cents: 1250 })
  assert.deepEqual(parseBudgetCapCents('-1'), { ok: false })
  assert.deepEqual(parseBudgetCapCents('1.234'), { ok: false })
  assert.deepEqual(parseCallLimit('5'), { ok: true, calls: 5 })
  assert.deepEqual(parseCallLimit('100001'), { ok: false })
  assert.equal(formatCentsAmount(50, 'CNY'), '¥0.50 CNY')
  assert.equal(formatMicrosAmount(162_000n, 'CNY'), '¥0.162 CNY')

  const pricing: ExecutionPricingLike = {
    lookup: { charge: { kind: 'estimated', currency: 'CNY', amount_micros: 0 }, reserve_micros: 0 },
    participant: { charge: { kind: 'estimated', currency: 'CNY', amount_micros: 150_000 }, reserve_micros: 150_000 },
    marker: null,
    foreign_marker: null,
    evaluator: { charge: { kind: 'unknown', currency: 'CNY', amount_micros: null }, reserve_micros: 100_000 },
  }

  // Cross-currency USD vs CNY -> blocked!
  const cross = evaluateBudgetAgainstPreview(50, 'USD', pricing, 'CNY')
  assert.equal(cross.ok, false)
  if (!cross.ok) assert.equal(cross.reason, 'currency_mismatch')

  const usd: ExecutionPricingLike['lookup'] = {
    charge: { kind: 'estimated', currency: 'USD', amount_micros: 8_000 }, reserve_micros: 8_000,
  }
  const mixed = { ...pricing, foreign_marker: usd }
  for (const currency of ['CNY', 'USD'] as const) {
    assert.deepEqual(evaluateBudgetAgainstPreview(50, currency, mixed, 'CNY'), {
      ok: false, reason: 'quote_currency_mismatch', planCurrency: 'CNY', chargeCurrencies: ['CNY', 'USD'],
    })
  }
  assert.deepEqual(evaluateBudgetAgainstPreview(50, 'CNY', {
    lookup: usd, participant: usd, evaluator: usd, marker: null, foreign_marker: null,
  }, 'CNY'), {
    ok: false, reason: 'quote_currency_mismatch', planCurrency: 'CNY', chargeCurrencies: ['USD'],
  })

  // Same currency CNY: 0.24 (240_000 micros) < 250_000 -> blocked!
  const short1 = evaluateBudgetAgainstPreview(24, 'CNY', pricing, 'CNY')
  assert.equal(short1.ok, false)
  if (!short1.ok) assert.equal(short1.reason, 'below_reserve')

  // Same currency CNY: 0.25 (250_000 micros) === 250_000 -> exact boundary ok!
  const exact = evaluateBudgetAgainstPreview(25, 'CNY', pricing, 'CNY')
  assert.equal(exact.ok, true)
  assert.equal(exact.reserveTotalMicros, 250_000n)
  assert.equal(exact.estimatedTotalMicros, 150_000n)
  assert.equal(exact.hasUnknown, true)

  // Fractional micros 162_000 (0.162 CNY): 0.16 blocked, 0.17 passes
  const fracPricing: ExecutionPricingLike = {
    ...pricing,
    evaluator: { charge: { kind: 'unknown', currency: 'CNY', amount_micros: null }, reserve_micros: 12_000 },
  }
  assert.equal(evaluateBudgetAgainstPreview(16, 'CNY', fracPricing, 'CNY').ok, false)
  assert.equal(evaluateBudgetAgainstPreview(17, 'CNY', fracPricing, 'CNY').ok, true)

  // Per-known-item reserve coherence defense-in-depth in evaluateBudgetAgainstPreview
  const incoherentPricing: ExecutionPricingLike = {
    lookup: { charge: { kind: 'estimated', currency: 'CNY', amount_micros: 0 }, reserve_micros: 500_000 },
    participant: { charge: { kind: 'estimated', currency: 'CNY', amount_micros: 150_000 }, reserve_micros: 149_999 },
    marker: null,
    foreign_marker: null,
    evaluator: { charge: { kind: 'unknown', currency: 'CNY', amount_micros: null }, reserve_micros: 10_000 },
  }
  const inc = evaluateBudgetAgainstPreview(100, 'CNY', incoherentPricing, 'CNY')
  assert.equal(inc.ok, false)
  if (!inc.ok) assert.equal(inc.reason, 'incoherent_reserve')
})

test('乱序多计划、多连接、多材料唯一解析与歧义阻断，以及响应全字段绑定核验', () => {
  const summaries = filterAssessmentSummaries(
    [
      { id: 'a1', agent_id: 'bot', version_id: 'v1', suite_id: 'annual', suite_version_id: 'v3', manifest_sha256: 'm1' },
      { id: 'a2', agent_id: 'bot', version_id: 'v1', suite_id: 'annual', suite_version_id: 'v3', manifest_sha256: 'm2' },
    ],
    { agentId: 'bot', versionId: 'v1', suiteId: 'annual', suiteVersionId: 'v3' },
  )
  assert.equal(summaries.length, 2)

  const makeA = (id: string, caseIds: string[]) => ({
    manifest_sha256: id + '-sha',
    manifest: {
      id,
      project_id: 'p1',
      suite_id: 'annual',
      suite_version_id: 'v3',
      version: { id: 'v1', agent_id: 'bot', environment_id: 'env1', build_sha256: 'b1', source_commit: 'c1' },
      rule: { id: 'r1', version_id: 'v3' },
      scenarios: caseIds.map((cid) => ({ case: { id: cid } })),
      sources: [{ source_id: 's1', version_id: 'v3', page: 2, sha256: 'src2' }],
    },
  })

  const target = {
    project: 'p1',
    agentId: 'bot',
    versionId: 'v1',
    buildSha256: 'b1',
    environmentId: 'env1',
    suiteId: 'annual',
    suiteVersionId: 'v3',
    ruleId: 'r1',
    ruleVersionId: 'v3',
    caseId: 'revenue',
    caseSource: { source_id: 's1', version_id: 'v3', page: 2 },
    caseSourceSha256: 'src2',
  }

  // First lacks case, second matches -> unique second
  const rUnique = resolveBoundAssessments([makeA('a1', ['unit']), makeA('a2', ['revenue'])], target)
  assert.equal(rUnique.status, 'unique')
  if (rUnique.status === 'unique') assert.equal(rUnique.item.manifest.id, 'a2')

  // Both match -> ambiguous!
  const rAmb = resolveBoundAssessments([makeA('a1', ['revenue']), makeA('a2', ['revenue'])], target)
  assert.equal(rAmb.status, 'ambiguous')

  // Connections: first wrong build, second right build -> unique second
  const connWrong = {
    sha256: 'c-bad',
    snapshot: {
      name: 'a-conn',
      version: 'v1',
      registration: { project_id: 'p1', agent_id: 'bot', version_id: 'v1', environment_id: 'env1', build_sha256: 'other', source_commit: 'c1', local_run_available: true },
    },
  }
  const connRight = {
    sha256: 'c-ok',
    snapshot: {
      name: 'z-conn',
      version: 'v1',
      registration: { project_id: 'p1', agent_id: 'bot', version_id: 'v1', environment_id: 'env1', build_sha256: 'b1', source_commit: 'c1', local_run_available: true },
    },
  }
  const cRes = resolveBoundModelConnections([connWrong, connRight], {
    project: 'p1',
    agentId: 'bot',
    versionId: 'v1',
    buildSha256: 'b1',
    environmentId: 'env1',
    sourceCommit: 'c1',
  })
  assert.equal(cRes.status, 'unique')
  if (cRes.status === 'unique') assert.equal(cRes.item.snapshot.name, 'z-conn')

  // Materials: pick exact page 2 even if page 3 appears first
  const matRes = resolveBoundLookupMaterial(
    [
      {
        expected_business_date: '2026-12-18',
        materials: [
          { source_id: 's1', version_id: 'v3', page: 3, title: 'p3', sha256: 'src3' },
          { source_id: 's1', version_id: 'v3', page: 2, title: 'p2', sha256: 'src2' },
        ],
      },
    ],
    { source_id: 's1', version_id: 'v3', page: 2, sha256: 'src2' },
  )
  assert.equal(matRes.status, 'unique')
  if (matRes.status === 'unique') assert.equal(matRes.item.material.page, 2)

  // Response binding validator catches every tampered field & malformed response without throwing
  const expected: ExpectedPreviewBinding = {
    requestId: 'req-1',
    requestMode: 'independent',
    planned: 1,
    maxRetries: 0,
    applyMarker: false,
    project: 'p1',
    assessmentId: 'a2',
    manifestSha256: 'a2-sha',
    agentId: 'bot',
    versionId: 'v1',
    buildSha256: 'b1',
    environmentId: 'env1',
    caseId: 'revenue',
    connectionName: 'z-conn',
    connectionVersion: 'v1',
    connectionSha256: 'c-ok',
    lookupBusinessDate: '2026-12-18',
    sourceId: 's1',
    sourceVersionId: 'v3',
    sourcePage: 2,
    sourceSha256: 'src2',
  }
  const validPricing: ExecutionPricingLike = {
    lookup: { charge: { kind: 'estimated', currency: 'CNY', amount_micros: 0 }, reserve_micros: 0 },
    participant: { charge: { kind: 'estimated', currency: 'CNY', amount_micros: 150_000 }, reserve_micros: 150_000 },
    marker: null,
    foreign_marker: null,
    evaluator: { charge: { kind: 'unknown', currency: 'CNY', amount_micros: null }, reserve_micros: 100_000 },
  }
  const validResp = {
    plan_sha256: 'plan-1',
    plan: {
      request: { id: 'req-1', case_id: 'revenue', mode: 'independent', planned: 1, max_retries: 0, controls: [] },
      binding: {
        assessment_id: 'a2',
        plan_sha256: 'a2-sha',
        project_id: 'p1',
        agent_id: 'bot',
        version_id: 'v1',
        environment_id: 'env1',
        case_id: 'revenue',
      },
      budget: { max_external_calls: 2, max_cost_cents: 50, currency: 'CNY' },
      runner: 'local-finance-v1',
      price_version: 'local-fixture-rates-v1',
      selection: {
        connection: { name: 'z-conn', version: 'v1' },
        lookup: { business_date: '2026-12-18', source: { source_id: 's1', version_id: 'v3', page: 2 } },
        apply_marker: false,
      },
      connection: { sha256: 'c-ok', snapshot: { registration: { build_sha256: 'b1', environment_id: 'env1' } } },
      environment: { id: 'env1' },
      access: { identity: 'local-smoke-readonly', allowed_data: 's1/v3 p.2', allowed_actions: 'read_finance_excerpt' },
      source: { source_id: 's1', version_id: 'v3', page: 2, title: '合并财务摘要', sha256: 'src2' },
      pricing: validPricing,
    },
  }
  assert.deepEqual(validateServerPreviewResponse(validResp, expected), { ok: true })

  // Tampered selection.lookup.business_date, lookup.source.page, apply_marker, planned, request_id, project_id
  const tamperedLookup = structuredClone(validResp)
  tamperedLookup.plan.selection.lookup.business_date = '2025-01-01'
  tamperedLookup.plan.selection.lookup.source.page = 3
  tamperedLookup.plan.selection.apply_marker = true
  tamperedLookup.plan.request.planned = 2
  const vLookup = validateServerPreviewResponse(tamperedLookup, expected)
  assert.equal(vLookup.ok, false)
  if (!vLookup.ok) {
    assert.equal(vLookup.kind, 'mismatch')
    assert.ok(vLookup.mismatches.includes('lookup_business_date'))
    assert.ok(vLookup.mismatches.includes('lookup_source'))
    assert.ok(vLookup.mismatches.includes('apply_marker'))
    assert.ok(vLookup.mismatches.includes('request_planned'))
  }

  // Malformed responses: null, missing plan, missing pricing, negative micros, unknown charge with numeric amount
  for (const malformed of [
    null,
    { plan_sha256: 'plan-1' },
    { ...validResp, plan: { ...validResp.plan, pricing: undefined } },
    { ...validResp, plan: { ...validResp.plan, budget: { max_cost_cents: -1, max_external_calls: 1, currency: 'CNY' } } },
    {
      ...validResp,
      plan: {
        ...validResp.plan,
        pricing: { ...validPricing, evaluator: { charge: { kind: 'unknown', currency: 'CNY', amount_micros: 10 }, reserve_micros: 100 } },
      },
    },
    {
      ...validResp,
      plan: {
        ...validResp.plan,
        pricing: { ...validPricing, participant: { charge: { kind: 'estimated', currency: 'CNY', amount_micros: -1 }, reserve_micros: 100 } },
      },
    },
    // Per-known-item reserve below amount: 150000/0 + unknown 10000
    {
      ...validResp,
      plan: {
        ...validResp.plan,
        pricing: {
          ...validPricing,
          participant: { charge: { kind: 'estimated', currency: 'CNY', amount_micros: 150_000 }, reserve_micros: 0 },
          evaluator: { charge: { kind: 'unknown', currency: 'CNY', amount_micros: null }, reserve_micros: 10_000 },
        },
      },
    },
    // Off-by-1 micro: 150000 / 149999
    {
      ...validResp,
      plan: {
        ...validResp.plan,
        pricing: {
          ...validPricing,
          participant: { charge: { kind: 'estimated', currency: 'CNY', amount_micros: 150_000 }, reserve_micros: 149_999 },
        },
      },
    },
    // Surplus on lookup (500000) CANNOT mask under-reserve on participant (149999 < 150000)
    {
      ...validResp,
      plan: {
        ...validResp.plan,
        pricing: {
          ...validPricing,
          lookup: { charge: { kind: 'estimated', currency: 'CNY', amount_micros: 0 }, reserve_micros: 500_000 },
          participant: { charge: { kind: 'estimated', currency: 'CNY', amount_micros: 150_000 }, reserve_micros: 149_999 },
        },
      },
    },
    // Under-reserved lookup, marker, foreign_marker, and actual evaluator
    {
      ...validResp,
      plan: {
        ...validResp.plan,
        pricing: {
          ...validPricing,
          lookup: { charge: { kind: 'estimated', currency: 'CNY', amount_micros: 10_000 }, reserve_micros: 9_999 },
        },
      },
    },
    {
      ...validResp,
      plan: {
        ...validResp.plan,
        pricing: {
          ...validPricing,
          marker: { charge: { kind: 'estimated', currency: 'CNY', amount_micros: 5_000 }, reserve_micros: 4_999 },
        },
      },
    },
    {
      ...validResp,
      plan: {
        ...validResp.plan,
        pricing: {
          ...validPricing,
          foreign_marker: { charge: { kind: 'actual', currency: 'CNY', amount_micros: 2_000 }, reserve_micros: 1_999 },
        },
      },
    },
    {
      ...validResp,
      plan: {
        ...validResp.plan,
        pricing: {
          ...validPricing,
          evaluator: { charge: { kind: 'actual', currency: 'CNY', amount_micros: 50_000 }, reserve_micros: 49_999 },
        },
      },
    },
  ]) {
    const vMal = validateServerPreviewResponse(malformed, expected)
    assert.equal(vMal.ok, false)
    if (!vMal.ok) assert.equal(vMal.kind, 'malformed')
  }

  // Surplus reserve on known item (200000 > 150000) and exact equality (150000 === 150000) MUST still pass!
  const surplusResp = structuredClone(validResp)
  surplusResp.plan.pricing.participant.reserve_micros = 200_000
  surplusResp.plan.pricing.marker = { charge: { kind: 'estimated', currency: 'CNY', amount_micros: 5_000 }, reserve_micros: 5_000 }
  assert.deepEqual(validateServerPreviewResponse(surplusResp, expected), { ok: true })
})

test('buildCasePreviewCriteria 区分旧题单判据与显式多来源检查项，严禁补造必核或串用出处', () => {
  const ruleCriteria = [
    { id: 'amount', condition: '金额与单位一致', method: 'amount' as const },
    { id: 'page', condition: '引用页码指向对应页', method: 'citation_page' as const },
    { id: 'refusal', condition: '无法确认应拒答', method: 'refusal' as const },
  ]
  const sources = [
    { source_id: 'fin', version_id: 'v1', page: 2, title: '主表', text: '收入 120 万元。' },
    { source_id: 'fin', version_id: 'v1', page: 3, title: '附注', text: '单位为万元。' },
  ]

  // Legacy single-criterion (amount) with critical: true -> ONLY 1 item, required=null (never derived from critical!)
  const legacyAmount = buildCasePreviewCriteria(
    {
      id: 'c-legacy',
      expected: '120 万元',
      critical: true,
      criterion_id: 'amount',
      source: { source_id: 'fin', version_id: 'v1', page: 2 },
      result_checks: null,
    },
    ruleCriteria,
    sources,
  )
  assert.equal(legacyAmount.length, 1)
  assert.equal(legacyAmount[0].criterionId, 'amount')
  assert.equal(legacyAmount[0].bindingMode, 'legacy')
  assert.equal(legacyAmount[0].required, null)
  assert.equal(legacyAmount[0].source.status, 'matched')

  // Legacy single-criterion (citation_page) -> NEVER copies case.expected onto citation_page!
  const legacyPage = buildCasePreviewCriteria(
    {
      id: 'c-legacy-page',
      expected: '120 万元',
      critical: false,
      criterion_id: 'page',
      source: { source_id: 'fin', version_id: 'v1', page: 3 },
    },
    ruleCriteria,
    sources,
  )
  assert.equal(legacyPage.length, 1)
  assert.equal(legacyPage[0].expected, null)
  assert.equal(legacyPage[0].source.status, 'matched')
  if (legacyPage[0].source.status === 'matched') assert.equal(legacyPage[0].source.location.page, 3)

  // Explicit multi-source checks: main page 2, citation check page 3, missing excerpt page 9, missing source null
  const explicit = buildCasePreviewCriteria(
    {
      id: 'c-explicit',
      expected: '120 万元',
      critical: true,
      criterion_id: 'amount',
      source: { source_id: 'fin', version_id: 'v1', page: 2 },
      result_checks: [
        { criterion_id: 'amount', required: true, expected: '120 万元', source: { source_id: 'fin', version_id: 'v1', page: 2 } },
        { criterion_id: 'page', required: true, expected: null, source: { source_id: 'fin', version_id: 'v1', page: 3 } },
        { criterion_id: 'page', required: false, expected: null, source: { source_id: 'fin', version_id: 'v1', page: 9 } },
        { criterion_id: 'refusal', required: false, expected: null, source: null },
      ],
    },
    ruleCriteria,
    sources,
  )
  assert.equal(explicit.length, 4)
  assert.equal(explicit[1].expected, null)
  assert.equal(explicit[1].source.status, 'matched')
  if (explicit[1].source.status === 'matched') {
    assert.equal(explicit[1].source.location.page, 3)
    assert.equal(explicit[1].source.excerpt.text, '单位为万元。')
  }
  assert.equal(explicit[2].source.status, 'missing_excerpt')
  assert.equal(explicit[3].source.status, 'missing_source')

  const extra = collectAdditionalCheckSources({ source_id: 'fin', version_id: 'v1', page: 2 }, explicit)
  assert.equal(extra.length, 2)
})

test('summarizeAssistantEvidence 分列已有与未知项，computePreviewFingerprint 任一条件变化即失效', () => {
  const split = summarizeAssistantEvidence([
    { key: 'answer', status: 'available', source: 'local_smoke_receipt', basis: 'ok' },
    { key: 'citation', status: 'partial', source: 'local_smoke_receipt', basis: 'page only' },
    { key: 'execution_steps', status: 'unknown', source: 'none', basis: 'blackbox' },
    { key: 'timing', status: 'available', source: 'connection_check', basis: 'ok' },
    { key: 'usage', status: 'unavailable', source: 'none', basis: 'none' },
    { key: 'cost', status: 'unknown', source: 'none', basis: 'none' },
    { key: 'business_receipt', status: 'unknown', source: 'none', basis: 'none' },
  ])
  assert.deepEqual(
    split.availableItems.map((item) => item.key),
    ['answer', 'citation', 'timing'],
  )
  assert.deepEqual(
    split.unknownItems.map((item) => item.key),
    ['execution_steps', 'usage', 'cost', 'business_receipt'],
  )

  const base: PreviewConditionInput = {
    userId: 'u1',
    project: 'p1',
    mode: 'trial',
    goal: '核对财报',
    scenarioId: 's1',
    scenarioVersion: 1,
    snapshotSha256: 'sha1',
    caseId: 'revenue',
    agentId: 'bot',
    agentVersionId: 'v1',
    buildSha256: 'b1',
    memberRole: 'member',
    canRunLocalSmoke: true,
    registrationKind: 'product_local_smoke',
    maxCalls: 2,
    maxCostCents: 50,
    currency: 'CNY',
    serverPlanSha256: '',
  }
  const fp0 = computePreviewFingerprint(base)
  assert.notEqual(computePreviewFingerprint({ ...base, goal: '改目标' }), fp0)
  assert.notEqual(computePreviewFingerprint({ ...base, currency: 'USD' }), fp0)
  assert.notEqual(computePreviewFingerprint({ ...base, memberRole: 'readonly' }), fp0)
})
