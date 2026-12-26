export type CitedPage = 0 | 2 | 3
export type LocalCheckCase = 'income' | 'expense'
export type CheckTone = 'green' | 'amber' | 'red'
export type CheckHeadline =
  | 'correct_amount_wrong_page'
  | 'amount_mismatch'
  | 'review_format'
  | 'missing_citation'
  | 'missing_excerpt'
  | 'all_match'

export type ReportPassage = Readonly<{
  page: 2 | 3
  amountYuan: number
  amountCents: number
}>

export type SampleFirstReport = Readonly<{
  version: 'sample/first · v1'
  income: ReportPassage
  expense: ReportPassage
}>

export type LocalCheckDraft = {
  goal: string
  answer: string
  page: CitedPage
  excerpt: boolean
  caseId?: LocalCheckCase
}

export type LocalCheckOrigin = Readonly<{
  mode: 'local' | 'import'
  project?: string
  entryKey: string
  importText?: string
}>

export type LocalCheckRecord = Readonly<{
  id: string
  key: string
  sequence: number
  goal: string
  answer: string
  parsedCents: number | null
  page: CitedPage
  excerpt: boolean
  caseId: LocalCheckCase
  origin?: LocalCheckOrigin
  report: SampleFirstReport
  value: boolean | null
  position: boolean | null
  support: boolean | null
  tone: CheckTone
  headline: CheckHeadline
}>

// Fixed sample/first v1 financial summary: page 2 revenue 120 万 (1,200,000 CNY), page 3 expenses 30 万 (300,000 CNY).
export const SAMPLE_FIRST_REPORT: SampleFirstReport = Object.freeze({
  version: 'sample/first · v1',
  income: Object.freeze({ page: 2, amountYuan: 1_200_000, amountCents: 120_000_000 }),
  expense: Object.freeze({ page: 3, amountYuan: 300_000, amountCents: 30_000_000 }),
})

const AMOUNT_PATTERN = /^(?:CNY\s*)?(\d{1,3}(?:,\d{3})+|\d+)(?:\.(\d{1,2}))?\s*(万元|元|CNY)?$/i
const MAX_SAFE_CENTS = BigInt(Number.MAX_SAFE_INTEGER)
const LEGACY_LOCAL_CHECK_KEY_PATTERN = /^local-\d+$/
const OPAQUE_LOCAL_CHECK_KEY_PATTERN =
  /^local-(?:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}|[0-9a-f]{32})$/

export function isOpaqueLocalCheckKey(value: string): boolean {
  return OPAQUE_LOCAL_CHECK_KEY_PATTERN.test(value)
}

export function isLocalCheckRouteKey(value: string): boolean {
  return LEGACY_LOCAL_CHECK_KEY_PATTERN.test(value) || OPAQUE_LOCAL_CHECK_KEY_PATTERN.test(value)
}

export function createLocalCheckKey(): string {
  const cryptoApi = globalThis.crypto
  if (typeof cryptoApi?.randomUUID === 'function') {
    return 'local-' + cryptoApi.randomUUID().toLowerCase()
  }
  if (typeof cryptoApi?.getRandomValues === 'function') {
    const bytes = new Uint8Array(16)
    cryptoApi.getRandomValues(bytes)
    return 'local-' + Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('')
  }
  throw new Error('Secure random generator unavailable for local check key')
}

export function localQuestion(caseId: LocalCheckCase, english: boolean) {
  if (caseId === 'expense') return english ? 'What were the expenses for this period? Cite the source.' : '本期支出是多少？请注明出处。'
  return english ? 'What is this year’s consolidated revenue? Cite the source.' : '本年度合并收入是多少？请注明出处。'
}

export function defaultLocalCheckDraft(english = false, caseId: LocalCheckCase = 'income'): LocalCheckDraft {
  if (caseId === 'expense') return {
    goal: english ? 'Check expenses and citation' : '核对财报支出金额与引用出处',
    answer: english ? '300,000 CNY' : '30 万元',
    page: 3,
    excerpt: true,
    caseId,
  }
  return {
    goal: english ? 'Check revenue and citation' : '核对财报收入金额与引用出处',
    answer: english ? '1,200,000 CNY' : '120 万元',
    page: 3,
    excerpt: true,
  }
}

/**
 * Strictly parses a non-negative CNY amount string with explicit unit (元 / 万元 / CNY)
 * and at most 2 decimal places into exact integer cents. Never guesses numbers from sentences.
 */
export function parseCnyAmountCents(raw: string): number | null {
  const text = raw.trim()
  if (!text) return null
  const match = AMOUNT_PATTERN.exec(text)
  if (!match) return null
  const hasPrefixCny = /^CNY/i.test(text)
  const suffix = match[3]
  if ((!suffix && !hasPrefixCny) || (hasPrefixCny && suffix)) return null
  const integerPart = match[1].replaceAll(',', '')
  const fractionalPart = (match[2] ?? '').padEnd(2, '0')
  const scale = suffix === '万元' ? 10_000n : 1n
  const cents = (BigInt(integerPart) * 100n + BigInt(fractionalPart)) * scale
  if (cents > MAX_SAFE_CENTS) return null
  return Number(cents)
}

export function checkLocalFinancialAnswer(
  draft: LocalCheckDraft,
  sequence: number,
  routeKey: string = createLocalCheckKey(),
  origin?: LocalCheckOrigin,
): LocalCheckRecord {
  const answer = draft.answer.trim()
  const caseId = draft.caseId ?? 'income'
  const goal = draft.goal.trim() || defaultLocalCheckDraft(false, caseId).goal
  const page: CitedPage = draft.page === 2 || draft.page === 3 ? draft.page : 0
  const excerpt = page === 0 ? false : Boolean(draft.excerpt)
  const parsedCents = parseCnyAmountCents(answer)
  const expected = SAMPLE_FIRST_REPORT[caseId]

  const value: boolean | null = parsedCents === null ? null : parsedCents === expected.amountCents
  const position: boolean | null = page === 0 ? null : page === expected.page
  const cited = page === 2 ? SAMPLE_FIRST_REPORT.income : page === 3 ? SAMPLE_FIRST_REPORT.expense : null
  const support: boolean | null =
    !excerpt || !cited
      ? null
      : cited !== expected
        ? false
        : parsedCents === null
          ? null
          : parsedCents === cited.amountCents

  // Explicit failure takes priority over needs-review.
  const tone: CheckTone =
    value === false || position === false || support === false
      ? 'red'
      : support === true
        ? 'green'
        : 'amber'

  const headline: CheckHeadline =
    value === true && position === false
      ? 'correct_amount_wrong_page'
      : value === false
        ? 'amount_mismatch'
        : value === null
          ? 'review_format'
          : page === 0
            ? 'missing_citation'
            : !excerpt
              ? 'missing_excerpt'
              : 'all_match'

  return Object.freeze({
    id: 'LOCAL-' + String(sequence).padStart(2, '0'),
    key: routeKey,
    sequence,
    goal,
    answer,
    parsedCents,
    page,
    excerpt,
    caseId,
    ...(origin ? { origin: Object.freeze({ ...origin }) } : {}),
    report: SAMPLE_FIRST_REPORT,
    value,
    position,
    support,
    tone,
    headline,
  })
}
