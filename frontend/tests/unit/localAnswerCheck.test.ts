import test from 'node:test'
import assert from 'node:assert/strict'
import { cases as homeCases } from '../../src/features/home/cases.ts'
import {
  SAMPLE_FIRST_REPORT,
  checkLocalFinancialAnswer,
  createLocalCheckKey,
  defaultLocalCheckDraft,
  isLocalCheckRouteKey,
  isOpaqueLocalCheckKey,
  parseCnyAmountCents,
} from '../../src/features/portal/localAnswerCheck.ts'

test('parseCnyAmountCents 严格解析元、万元、CNY 为安全整数分，禁止从整句猜测或浮点近似', () => {
  const validTo120Wan = [
    '120 万元',
    '120万元',
    '120.0 万元',
    '120.00 万元',
    '1200000 元',
    '1,200,000 元',
    '1,200,000.00 元',
    '1,200,000 CNY',
    '1200000 cny',
    'CNY 1,200,000',
    'cny 1200000.00',
    '  120 万元  ',
  ]
  for (const input of validTo120Wan) {
    assert.equal(parseCnyAmountCents(input), 120_000_000, `expected 120_000_000 for ${input}`)
  }

  assert.equal(parseCnyAmountCents('0 元'), 0)
  assert.equal(parseCnyAmountCents('0.01 元'), 1)
  assert.equal(parseCnyAmountCents('30 万元'), 30_000_000)
  assert.equal(parseCnyAmountCents('1199999.99 元'), 119_999_999)
  assert.equal(parseCnyAmountCents('120.01 万元'), 120_010_000)

  const rejected = [
    '',
    '   ',
    '120',
    '1200000',
    '120 万',
    '120.001 万元',
    '1,200,000.123 元',
    'CNY 120 万元',
    'CNY 1200000 CNY',
    'CNY 1200000 元',
    '本期收入为 120 万元',
    '收入 120 万元。',
    '约 120 万元',
    '-120 万元',
    '+120 万元',
    '120 USD',
    '$1,200,000',
    '¥1,200,000',
    '1,20,000 元',
    '1200,000 元',
    '9007199254740993 元',
    '90071992547409.92 元',
    '900719925475 万元',
    '999999999999999999999 元',
  ]
  for (const input of rejected) {
    assert.equal(parseCnyAmountCents(input), null, `expected null for ${JSON.stringify(input)}`)
  }
})

test('支出题分别核对金额、参考页和正文', () => {
  const draft = defaultLocalCheckDraft(false, 'expense')
  const results = [draft, { ...draft, page: 2 as const }, { ...draft, excerpt: false }, { ...draft, answer: '300000' }]
    .map((input, index) => checkLocalFinancialAnswer(input, index + 1))
  assert.deepEqual(results.map(r => [r.caseId, r.value, r.position, r.support, r.headline]), [
    ['expense', true, true, true, 'all_match'],
    ['expense', true, false, false, 'correct_amount_wrong_page'],
    ['expense', true, true, null, 'missing_excerpt'],
    ['expense', null, true, null, 'review_format'],
  ])
})

test('checkLocalFinancialAnswer 按 sample/first v1 本期收入题真实计算三项结果且明确错误优先', () => {
  assert.equal(SAMPLE_FIRST_REPORT.version, 'sample/first · v1')
  assert.equal(SAMPLE_FIRST_REPORT.income.page, 2)
  assert.equal(SAMPLE_FIRST_REPORT.income.amountCents, 120_000_000)
  assert.equal(SAMPLE_FIRST_REPORT.expense.page, 3)
  assert.equal(SAMPLE_FIRST_REPORT.expense.amountCents, 30_000_000)
  assert.equal(parseCnyAmountCents(homeCases[0].expected), SAMPLE_FIRST_REPORT.income.amountCents)
  assert.equal(parseCnyAmountCents(homeCases[1].expected), SAMPLE_FIRST_REPORT.expense.amountCents)

  // Default: 120 万元 + page 3 + excerpt -> amount true, position false, support false, tone red
  const defaultDraft = defaultLocalCheckDraft(false)
  assert.equal(defaultDraft.answer, '120 万元')
  assert.equal(defaultDraft.page, 3)
  assert.equal(defaultDraft.excerpt, true)
  const rDefault = checkLocalFinancialAnswer(defaultDraft, 1)
  assert.deepEqual(
    { value: rDefault.value, position: rDefault.position, support: rDefault.support, tone: rDefault.tone, headline: rDefault.headline },
    { value: true, position: false, support: false, tone: 'red', headline: 'correct_amount_wrong_page' },
  )

  // Correct page 2 + excerpt -> passed (also with unit conversion)
  for (const answer of ['120 万元', '1,200,000 CNY', 'CNY 1200000', '1200000 元']) {
    const rPass = checkLocalFinancialAnswer({ ...defaultDraft, answer, page: 2, excerpt: true }, 2)
    assert.deepEqual(
      { value: rPass.value, position: rPass.position, support: rPass.support, tone: rPass.tone, headline: rPass.headline },
      { value: true, position: true, support: true, tone: 'green', headline: 'all_match' },
    )
  }

  // Missing citation -> needs review (amber)
  const rNoCite = checkLocalFinancialAnswer({ ...defaultDraft, page: 0, excerpt: true }, 3)
  assert.deepEqual(
    { value: rNoCite.value, position: rNoCite.position, support: rNoCite.support, tone: rNoCite.tone, headline: rNoCite.headline },
    { value: true, position: null, support: null, tone: 'amber', headline: 'missing_citation' },
  )

  // Page 2 only without excerpt -> needs review (amber)
  const rNoExcerpt = checkLocalFinancialAnswer({ ...defaultDraft, page: 2, excerpt: false }, 4)
  assert.deepEqual(
    { value: rNoExcerpt.value, position: rNoExcerpt.position, support: rNoExcerpt.support, tone: rNoExcerpt.tone, headline: rNoExcerpt.headline },
    { value: true, position: true, support: null, tone: 'amber', headline: 'missing_excerpt' },
  )

  // Explicit error beats needs-review (red)
  const explicitErrorCases = [
    { name: 'wrong-page-no-excerpt', draft: { ...defaultDraft, page: 3 as const, excerpt: false }, expected: { value: true, position: false, support: null, tone: 'red' } },
    { name: 'wrong-amount-no-citation', draft: { ...defaultDraft, answer: '210 万元', page: 0 as const, excerpt: true }, expected: { value: false, position: null, support: null, tone: 'red' } },
    { name: 'wrong-amount-page2-no-excerpt', draft: { ...defaultDraft, answer: '210 万元', page: 2 as const, excerpt: false }, expected: { value: false, position: true, support: null, tone: 'red' } },
    { name: 'wrong-amount-page2-excerpt', draft: { ...defaultDraft, answer: '210 万元', page: 2 as const, excerpt: true }, expected: { value: false, position: true, support: false, tone: 'red' } },
    { name: 'near-miss-cent-page2', draft: { ...defaultDraft, answer: '1199999.99 元', page: 2 as const, excerpt: true }, expected: { value: false, position: true, support: false, tone: 'red' } },
    { name: 'sentence-wrong-page', draft: { ...defaultDraft, answer: '本期收入为 120 万元', page: 3 as const, excerpt: true }, expected: { value: null, position: false, support: false, tone: 'red' } },
  ]
  for (const item of explicitErrorCases) {
    const res = checkLocalFinancialAnswer(item.draft, 5)
    assert.deepEqual(
      { value: res.value, position: res.position, support: res.support, tone: res.tone },
      item.expected,
      item.name,
    )
  }

  // Format-needs-review without explicit error -> amber
  for (const answer of ['本期收入为 120 万元', '1200000', '   ', '999999999999999999 元']) {
    const res = checkLocalFinancialAnswer({ ...defaultDraft, answer, page: 2, excerpt: true }, 6)
    assert.deepEqual(
      { value: res.value, position: res.position, support: res.support, tone: res.tone, headline: res.headline },
      { value: null, position: true, support: null, tone: 'amber', headline: 'review_format' },
      answer,
    )
  }
})

test('每次检查与重查生成独立不可变记录与唯一随机路由键，不被后续编辑或重计序号复写', () => {
  const draft = defaultLocalCheckDraft(false)
  const first = checkLocalFinancialAnswer(draft, 1)
  draft.answer = '1,200,000 CNY'
  draft.page = 2
  const second = checkLocalFinancialAnswer(draft, 2)
  const afterSessionReset = checkLocalFinancialAnswer(draft, 1)

  assert.equal(first.id, 'LOCAL-01')
  assert.ok(isOpaqueLocalCheckKey(first.key))
  assert.notEqual(first.key, 'local-1')
  assert.equal(first.answer, '120 万元')
  assert.equal(first.page, 3)
  assert.equal(first.tone, 'red')

  assert.equal(second.id, 'LOCAL-02')
  assert.ok(isOpaqueLocalCheckKey(second.key))
  assert.notEqual(second.key, first.key)
  assert.equal(second.answer, '1,200,000 CNY')
  assert.equal(second.page, 2)
  assert.equal(second.tone, 'green')

  assert.equal(afterSessionReset.id, 'LOCAL-01')
  assert.ok(isOpaqueLocalCheckKey(afterSessionReset.key))
  assert.notEqual(afterSessionReset.key, first.key)
  assert.notEqual(afterSessionReset.key, second.key)

  const extraKey = createLocalCheckKey()
  assert.ok(isOpaqueLocalCheckKey(extraKey))
  assert.ok(isLocalCheckRouteKey(extraKey))
  assert.ok(isLocalCheckRouteKey('local-1'))
  assert.ok(isLocalCheckRouteKey('local-42'))
  for (const invalid of ['local-', 'local-abc', 'invalid-id', 'local-1/extra', 'local-ABCDEF', '120']) {
    assert.equal(isLocalCheckRouteKey(invalid), false, `expected invalid key: ${invalid}`)
  }

  assert.ok(Object.isFrozen(first))
  assert.ok(Object.isFrozen(second))
  assert.ok(Object.isFrozen(afterSessionReset))
})
