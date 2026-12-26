import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type FormEvent,
  type KeyboardEvent,
  type MutableRefObject,
  type ReactNode,
} from 'react'
import { Link, useNavigationType } from 'react-router'
import { RadioGroup } from 'radix-ui'
import { useLiquidSwitch } from './useLiquidSwitch'
import {
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  CircleDashed,
  FileText,
  Layers,
  RotateCcw,
  TriangleAlert,
} from 'lucide-react'
import { cases as exampleCases } from './exampleData'
import {
  SAMPLE_FIRST_REPORT,
  defaultLocalCheckDraft,
  localQuestion,
  type CheckHeadline,
  type CheckTone,
  type CitedPage,
  type LocalCheckDraft,
  type LocalCheckRecord,
} from './localAnswerCheck'
import { wantsLessMotion } from './Motion'
import { catalogLink, localCheckHref, newEvaluationHref } from './shared'

const PAGE_OPTIONS: readonly CitedPage[] = [2, 3, 0]

const incomeExample = exampleCases.find((row) => row.id === 'FIN-01')
const expenseExample = exampleCases.find((row) => row.id === 'FIN-02')

function useT(english: boolean) {
  return (zh: string, en: string) => (english ? en : zh)
}

function pageLabel(page: CitedPage, english: boolean) {
  if (page === 2) return english ? 'Page 2' : '第 2 页'
  if (page === 3) return english ? 'Page 3' : '第 3 页'
  return english ? 'No citation captured' : '未采集引用'
}

function toneLabel(tone: CheckTone, english: boolean) {
  if (tone === 'green') return english ? 'Passed' : '通过'
  if (tone === 'red') return english ? 'Failed' : '未通过'
  return english ? 'Needs review' : '待核对'
}

function headlineText(headline: CheckHeadline, english: boolean) {
  switch (headline) {
    case 'correct_amount_wrong_page':
      return english ? 'Correct amount, wrong page' : '金额正确，引用页有误'
    case 'amount_mismatch':
      return english ? 'Amount does not match' : '回答金额与原文不符'
    case 'review_format':
      return english ? 'Review the answer format' : '回答格式需人工核对'
    case 'missing_citation':
      return english ? 'Correct amount, missing citation' : '金额正确，缺少引用'
    case 'missing_excerpt':
      return english ? 'Correct page, excerpt missing' : '页码正确，正文待核对'
    case 'all_match':
      return english ? 'Amount and citation match' : '金额和出处均正确'
  }
}

function formatMoney(amountYuan: number, english: boolean) {
  return english
    ? amountYuan.toLocaleString('en-US') + ' CNY'
    : String(amountYuan / 10_000) + ' 万元'
}

function catalogWithLang(langParam: string | null) {
  const base = catalogLink()
  return langParam === 'en' || langParam === 'zh' ? base + '?lang=' + langParam : base
}

export function LocalCheckEntrySection({
  records,
  english,
  langParam,
  onStartFresh,
}: {
  records: readonly LocalCheckRecord[]
  english: boolean
  langParam: string | null
  onStartFresh: () => void
}) {
  const t = useT(english)
  return (
    <section
      className="local-check-entry"
      lang={english ? 'en' : 'zh-CN'}
      aria-labelledby="local-check-entry-title"
    >
      <div className="local-check-entry-head">
        <div>
          <p className="local-check-kicker">{t('免配置单题检查 · 模拟财报 sample/first v1', 'No-setup single check · sample/first v1')}</p>
          <h2 id="local-check-entry-title">{t('检查已有回答', 'Check existing answer')}</h2>
          <p className="local-check-entry-desc">
            {t(
              '免登录、无需项目。用第 2 页收入与第 3 页支出原文，本地核对金额、引用位置与正文支持，不调用模型、不计项目成绩。',
              'No login or project required. Locally verifies revenue amount, cited page and source excerpt without model calls or project scoring.',
            )}
          </p>
        </div>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10, alignItems: 'center' }}>
          <Link className="btn" to={newEvaluationHref({ mode: 'local' }, langParam)}>
            {t('新建评测与预览', 'New evaluation & preview')}
          </Link>
          <Link className="primary local-check-cta" to={localCheckHref('', langParam)} onClick={onStartFresh}>
            {t('检查已有回答', 'Check existing answer')}
            <ArrowRight size={15} />
          </Link>
        </div>
      </div>
      {records.length > 0 && (
        <div className="local-check-history" aria-label={t('本次页面本地检查记录', 'Local checks in this session')}>
          <div className="local-history-label">
            <span>{t('本地检查记录', 'Local check records')}</span>
            <small>{t('仅保留在当前页面内存，刷新或切换账号后清空', 'Session memory only; cleared on reload or account switch')}</small>
          </div>
          <div className="local-history-list">
            {records.map((item) => (
              <Link
                key={item.key}
                className="asset-result local-history-item"
                to={localCheckHref(item.key, langParam)}
              >
                <span className={'local-pill ' + item.tone}>{toneLabel(item.tone, english)}</span>
                <span className="local-history-meta">
                  <b>
                    {item.id} · {headlineText(item.headline, english)}
                  </b>
                  <small>
                    {item.answer} · {pageLabel(item.page, english)}
                    {item.page && !item.excerpt ? (english ? ' · Page only' : ' · 仅页码') : ''}
                  </small>
                </span>
                <ChevronRight size={16} />
              </Link>
            ))}
          </div>
        </div>
      )}
    </section>
  )
}

export function LocalAnswerCheckForm({
  initial,
  english,
  langParam,
  onSubmit,
}: {
  initial?: LocalCheckDraft | null
  english: boolean
  langParam: string | null
  onSubmit: (draft: LocalCheckDraft) => void
}) {
  const t = useT(english)
  const [draft, setDraft] = useState<LocalCheckDraft>(() =>
    initial ? { ...initial } : defaultLocalCheckDraft(english),
  )
  const pageSwitchRef = useLiquidSwitch<HTMLDivElement>(draft.page, english ? 'en' : 'zh')
  const [revealSources, setRevealSources] = useState(false)
  const headingRef = useRef<HTMLHeadingElement>(null)
  const goalInputRef = useRef<HTMLInputElement>(null)
  const answerInputRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    headingRef.current?.focus({ preventScroll: true })
  }, [])

  const goalValid = draft.goal.trim().length > 0
  const answerValid = draft.answer.trim().length > 0
  const ready = goalValid && answerValid
  const missingEvidence = draft.page === 0 || !draft.excerpt
  const selectedIndex = PAGE_OPTIONS.indexOf(draft.page)

  const evidenceSummary =
    draft.page === 0
      ? t('缺少引用，出处待核', 'Missing citation')
      : !draft.excerpt
        ? t('只有页码，正文待核', 'Page only, excerpt missing')
        : t('回答、页码及引用正文', 'Answer, page and excerpt')

  const rules: [string, string, string][] = [
    [
      t('收入金额', 'Revenue'),
      t('核对数值和单位', 'Compare the amount and currency'),
      t('财报金额与出处 v1 · sample/first v1', 'Amounts and citations v1 · sample/first v1'),
    ],
    [
      t('引用位置', 'Citation location'),
      t('核对引用页与参考位置', 'Check the referenced page'),
      t('模拟财报 · 第 2–3 页（收入在第 2 页）', 'Example report · pp. 2–3 (revenue on p. 2)'),
    ],
    [
      t('正文支持', 'Textual support'),
      t('判断原文能否支持回答', 'Check whether the source supports the answer'),
      t('财报金额与出处 v1 · sample/first v1', 'Amounts and citations v1 · sample/first v1'),
    ],
  ]

  function selectPage(nextPage: CitedPage) {
    setDraft((prev) => ({
      ...prev,
      page: nextPage,
      excerpt: nextPage === 0 ? false : true,
    }))
  }

  function handlePageKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    if (
      event.key !== 'ArrowLeft' &&
      event.key !== 'ArrowRight' &&
      event.key !== 'ArrowUp' &&
      event.key !== 'ArrowDown'
    ) {
      return
    }
    event.preventDefault()
    const delta = event.key === 'ArrowLeft' || event.key === 'ArrowUp' ? -1 : 1
    const nextIndex = (selectedIndex + delta + PAGE_OPTIONS.length) % PAGE_OPTIONS.length
    selectPage(PAGE_OPTIONS[nextIndex])
    const items = event.currentTarget.querySelectorAll<HTMLButtonElement>('[role="radio"]')
    items[nextIndex]?.focus()
  }

  function handleSubmit(event: FormEvent) {
    event.preventDefault()
    if (!goalValid) {
      goalInputRef.current?.focus()
      return
    }
    if (!answerValid) {
      answerInputRef.current?.focus()
      return
    }
    onSubmit({ ...draft })
  }

  return (
    <section className="local-check-page" lang={english ? 'en' : 'zh-CN'}>
      <Link className="text-link local-back" to={catalogWithLang(langParam)}>
        <ArrowLeft size={15} />
        {t('返回资产目录', 'Back to catalog')}
      </Link>
      <div className="local-check-title">
        <h1 ref={headingRef} tabIndex={-1}>
          {t('检查已有回答', 'Check existing answer')}
        </h1>
        <span className="local-pill">{t('财报问答 · 本地样例', 'Financial Q&A · Sample')}</span>
      </div>
      <form className="local-check-grid" onSubmit={handleSubmit} noValidate>
        <section className="local-card local-fields">
          <div className="local-step">
            <h3>
              <span aria-hidden="true">1</span>
              {t('确认评测目标', 'Evaluation goal')}
            </h3>
            <label className="local-field">
              <span>{t('评测目标', 'Goal')}</span>
              <input
                ref={goalInputRef}
                type="text"
                value={draft.goal}
                maxLength={80}
                required
                aria-invalid={!goalValid}
                onChange={(event) => setDraft((prev) => ({ ...prev, goal: event.target.value }))}
              />
              {!goalValid && (
                <small role="alert" className="local-error">
                  {t('请填写评测目标', 'Enter a goal.')}
                </small>
              )}
            </label>
          </div>

          <div className="local-step">
            <h3>
              <span aria-hidden="true">2</span>
              {t('固定方案与题目', 'Plan and question')}
            </h3>
            <div className="local-field">
              <span>{t('评测方案', 'Evaluation plan')}</span>
              <details className="local-plan-info">
                <summary>
                  <Layers size={16} aria-hidden="true" />
                  <span>{t('财报金额与出处', 'Amounts and citations')}</span>
                  <span className="local-pill">v1</span>
                  <ChevronDown size={16} aria-hidden="true" />
                </summary>
                <p>
                  {t(
                    '固定使用模拟财报 sample/first v1（第 2 页收入 120 万元，第 3 页支出 30 万元）。金额按元、万元或 CNY 核对，完整句子留待人工核对。',
                    'Uses fixed sample/first v1 (Page 2 revenue 1,200,000 CNY, Page 3 expenses 300,000 CNY). Enter an amount with units. Full sentences need review.',
                  )}
                </p>
              </details>
            </div>
            <div className="local-field">
              <span>{t('题目', 'Question')}</span>
              <div className="local-fixed-question">
                <strong>{t('本期收入是多少？请注明出处。', 'What was the revenue for this period? Cite the source.')}</strong>
                <small>{t('sample/first · v1 · 仅核对本期收入题', 'sample/first · v1 · Revenue question only')}</small>
              </div>
            </div>
          </div>

          <div className="local-step">
            <h3>
              <span aria-hidden="true">3</span>
              {t('确认回答与引用', 'Answer and citation')}
            </h3>
            <label className="local-field">
              <span>{t('已有回答', 'Existing answer')}</span>
              <input
                ref={answerInputRef}
                type="text"
                value={draft.answer}
                maxLength={120}
                required
                aria-invalid={!answerValid}
                placeholder={t('请填写金额和单位，如 120 万元', 'Amount and unit, e.g. 1,200,000 CNY')}
                onChange={(event) => setDraft((prev) => ({ ...prev, answer: event.target.value }))}
              />
              {!answerValid && (
                <small role="alert" className="local-error">
                  {t('请先填写回答。', 'Enter an answer first.')}
                </small>
              )}
            </label>

            <div className="local-field">
              <span id="local-cited-page-label">{t('引用位置', 'Cited page')}</span>
              <RadioGroup.Root
                ref={pageSwitchRef}
                className="local-method"
                aria-labelledby="local-cited-page-label"
                value={String(draft.page)}
                onKeyDown={handlePageKeyDown}
                onValueChange={(nextValue) => selectPage(Number(nextValue) as CitedPage)}
              >
                {PAGE_OPTIONS.map((pageOption) => (
                  <RadioGroup.Item
                    key={pageOption}
                    value={String(pageOption)}
                    className="local-method-btn"
                  >
                    {pageOption === 0
                      ? t('未采集引用', 'No citation')
                      : pageLabel(pageOption, english)}
                  </RadioGroup.Item>
                ))}
              </RadioGroup.Root>
            </div>

            {draft.page !== 0 ? (
              <label className="local-excerpt-toggle">
                <input
                  type="checkbox"
                  checked={!draft.excerpt}
                  onChange={(event) =>
                    setDraft((prev) => ({ ...prev, excerpt: !event.target.checked }))
                  }
                />
                <span>{t('仅有页码，未采集引用正文', 'Page number only, no excerpt')}</span>
              </label>
            ) : (
              <small className="local-hint">
                {t(
                  '没有引用时，引用位置和正文支持均待核对。',
                  'Without a citation, location and support need review.',
                )}
              </small>
            )}
          </div>
        </section>

        <aside className="local-card local-preview" aria-label={t('本次评测预览', 'Evaluation preview')}>
          <div className="local-between">
            <h2>{t('本次评测预览', 'Evaluation preview')}</h2>
            <span className="local-pill">{t('本地检查', 'Local check')}</span>
          </div>

          <div className="local-preview-question">
            <small>{t('财报问答 · 1 题', 'Financial Q&A · 1 case')}</small>
            <h3>{t('本期收入是多少？请注明出处。', 'What was the revenue for this period? Cite the source.')}</h3>
            <p>
              {[draft.answer.trim() || t('等待回答', 'Waiting for answer'), pageLabel(draft.page, english)].join(
                ' · ',
              )}
            </p>
          </div>

          <div className="local-preview-rules">
            <div className="local-between">
              <h3>{t('本次将检查', 'What we check')}</h3>
              <button
                type="button"
                className="text-link local-reveal-btn"
                aria-expanded={revealSources}
                onClick={() => setRevealSources((prev) => !prev)}
              >
                {revealSources ? t('收起', 'Less') : t('查看来源', 'Sources')}
                <ChevronDown size={15} aria-hidden="true" />
              </button>
            </div>
            {rules.map(([name, hint, source], index) => (
              <div className="local-criterion" key={name}>
                <span aria-hidden="true">{index + 1}</span>
                <div>
                  <b>{name}</b>
                  <small>{hint}</small>
                  {revealSources && <small className="local-source-note">{source}</small>}
                </div>
              </div>
            ))}
          </div>

          <dl className="local-preview-summary">
            <div>
              <dt>{t('评测范围', 'Scope')}</dt>
              <dd>{t('1 题 · 1 份回答', '1 case · 1 answer')}</dd>
            </div>
            <div>
              <dt>{t('资料版本', 'Source')}</dt>
              <dd>{t('模拟财报 sample/first v1 · 第 2–3 页', 'Sample report sample/first v1 · pp. 2–3')}</dd>
            </div>
            <div>
              <dt>{t('证据范围', 'Evidence')}</dt>
              <dd>{evidenceSummary}</dd>
            </div>
            <div>
              <dt>{t('费用', 'Cost')}</dt>
              <dd>{t('本地执行 · ¥0', 'Local only · ¥0')}</dd>
            </div>
          </dl>

          {missingEvidence && (
            <div className="local-warn" role="status">
              <TriangleAlert size={16} aria-hidden="true" />
              <span>{evidenceSummary}</span>
            </div>
          )}

          <div className="local-submit-box">
            <small>
              {t(
                '仅本地检查，不调用模型。刷新清空，不计成绩。',
                'Local only. No model calls. Cleared on reload. Unscored.',
              )}
            </small>
            <button type="submit" className="primary local-submit-btn" disabled={!ready}>
              {t('检查这一题', 'Check answer')}
              <ArrowRight size={15} />
            </button>
          </div>
        </aside>
      </form>
    </section>
  )
}

function Finding({
  title,
  passed,
  english,
  children,
}: {
  title: string
  passed: boolean | null
  english: boolean
  children: ReactNode
}) {
  const tone: CheckTone = passed === null ? 'amber' : passed ? 'green' : 'red'
  const Icon = passed === null ? CircleDashed : passed ? CheckCircle2 : TriangleAlert
  return (
    <li>
      <div className="local-between">
        <b>{title}</b>
        <strong className={'local-finding-status ' + tone}>
          <Icon size={16} aria-hidden="true" />
          {toneLabel(tone, english)}
        </strong>
      </div>
      <p>{children}</p>
    </li>
  )
}

export function LocalAnswerCheckResult({
  item,
  english,
  langParam,
  pendingRevealKeyRef,
  onEdit,
}: {
  item: LocalCheckRecord
  english: boolean
  langParam: string | null
  pendingRevealKeyRef?: MutableRefObject<string | null>
  onEdit: (record: LocalCheckRecord) => void
}) {
  const t = useT(english)
  const navigationType = useNavigationType()
  const headingRef = useRef<HTMLHeadingElement>(null)
  const sourceHeadingRef = useRef<HTMLHeadingElement>(null)
  const presented = useRef<string | undefined>(undefined)

  useLayoutEffect(() => {
    const heading = headingRef.current
    if (!heading || presented.current === item.key) return
    presented.current = item.key
    const isFreshSubmit = pendingRevealKeyRef?.current === item.key
    if (isFreshSubmit && pendingRevealKeyRef) {
      pendingRevealKeyRef.current = null
    }
    const shouldScroll =
      isFreshSubmit ||
      (navigationType !== 'POP' && (() => {
        const topbar = document.querySelector<HTMLElement>('.portal-page :is(.topbar, .workspace-top)')
        const topbarBottom = topbar ? Math.max(0, Math.ceil(topbar.getBoundingClientRect().bottom)) : 56
        const rect = heading.getBoundingClientRect()
        return rect.top < topbarBottom || rect.bottom > window.innerHeight
      })())
    if (shouldScroll) {
      const topbar = document.querySelector<HTMLElement>('.portal-page :is(.topbar, .workspace-top)')
      const topbarBottom = topbar ? Math.max(0, Math.ceil(topbar.getBoundingClientRect().bottom)) : 56
      const rect = heading.getBoundingClientRect()
      const absoluteTop = window.scrollY + rect.top
      const fitsAtTop =
        absoluteTop >= topbarBottom + 8 && absoluteTop + rect.height <= window.innerHeight - 16
      const targetTop = fitsAtTop ? 0 : Math.max(0, Math.round(absoluteTop - topbarBottom - 20))
      window.scrollTo({ top: targetTop, behavior: 'auto' })
    }
    if (isFreshSubmit || navigationType !== 'POP') {
      heading.focus({ preventScroll: true })
    }
  }, [item.key, navigationType, pendingRevealKeyRef])

  const expected = item.report[item.caseId]
  const income = item.caseId === 'income'
  const passages = [
    {
      passage: item.report.income,
      isIncome: true,
      zhSource: incomeExample?.source ?? '本期收入为 120 万元。',
    },
    {
      passage: item.report.expense,
      isIncome: false,
      zhSource: expenseExample?.source ?? '本期支出为 30 万元。',
    },
  ]

  function jumpToSource() {
    sourceHeadingRef.current?.focus({ preventScroll: true })
    sourceHeadingRef.current?.scrollIntoView({
      block: 'start',
      behavior: wantsLessMotion() ? 'auto' : 'smooth',
    })
  }

  return (
    <section className="local-check-page local-result-page" lang={english ? 'en' : 'zh-CN'}>
      <Link className="text-link local-back" to={item.origin ? newEvaluationHref(item.origin, langParam) : catalogWithLang(langParam)}>
        <ArrowLeft size={15} />
        {item.origin ? t('返回新建评测', 'Back to new evaluation') : t('返回资产目录', 'Back to catalog')}
      </Link>

      <div className="local-result-head">
        <div>
          <small className="local-result-kicker">
            {item.id} · {item.origin?.mode === 'import' ? t('本地导入', 'Local import') : t('本地检查', 'Local check')} · {item.goal}
          </small>
          <h1 ref={headingRef} tabIndex={-1}>
            {headlineText(item.headline, english)}
          </h1>
        </div>
        <div className="local-result-actions">
          <button type="button" className="btn local-jump-source" onClick={jumpToSource}>
            <FileText size={15} aria-hidden="true" />
            {t('查看原文', 'View source')}
          </button>
          <button type="button" className="primary" onClick={() => onEdit(item)}>
            <RotateCcw size={15} aria-hidden="true" />
            {t('修改后重查', 'Edit and recheck')}
          </button>
        </div>
      </div>

      <div className="local-result-grid">
        <section className="local-card local-result-card">
          <h3>{item.origin ? localQuestion(item.caseId, english) : t('本期收入是多少？请注明出处。', 'What was the revenue for this period? Cite the source.')}</h3>
          <div className="local-given-answer">
            <small>{t('本次回答', 'Submitted answer')}</small>
            <b>{item.answer}</b>
            <span>{pageLabel(item.page, english)}</span>
          </div>
          <div className="local-between">
            <h2>{t('逐项判定', 'Checks')}</h2>
            <b className={'local-pill ' + item.tone}>{toneLabel(item.tone, english)}</b>
          </div>
          <ul className="local-findings">
            <Finding title={income ? t('收入金额', 'Revenue') : t('支出金额', 'Expenses')} passed={item.value} english={english}>
              {item.value === null
                ? t(
                    '格式不符合金额串要求，未判断事实对错。请只填金额和单位。',
                    'Use an amount and unit only. Factual accuracy was not assessed.',
                  )
                : t('参考金额为 ', 'Expected amount: ') +
                  formatMoney(expected.amountYuan, english) +
                  t('，', '. ') +
                  (item.value
                    ? t('换算后与回答一致。', 'The normalized amounts match.')
                    : t('与回答不同。', 'The amounts differ.'))}
            </Finding>
            <Finding title={t('引用位置', 'Citation location')} passed={item.position} english={english}>
              {item.page === 0
                ? t('未采集到引用，补充页码后再检查。', 'Add a citation to check its location.')
                : item.position
                  ? t('引用指向正确位置：', 'The reference matches ') +
                    pageLabel(item.page, english) +
                    t('。', '.')
                  : t(
                      `引用指向第 ${item.page} 页，参考金额在第 ${expected.page} 页。`,
                      `Page ${item.page} was cited. See page ${expected.page}.`,
                    )}
            </Finding>
            <Finding title={t('正文支持', 'Textual support')} passed={item.support} english={english}>
              {item.page === 0 || !item.excerpt
                ? t('缺少引用正文，暂时无法确认。', 'No cited text is available for verification.')
                : !item.position
                  ? income ? t('该段记录的是支出，不能用来证明收入。', 'This passage describes expenses, not revenue.')
                    : t('该段记录的是收入，不能用来证明支出。', 'This passage reports revenue and cannot substantiate expenses.')
                  : item.value === null
                    ? t('请人工对照回答和原文。', 'Compare the answer with the excerpt manually.')
                    : item.value
                      ? t('该段明确写出了回答中的金额。', 'The excerpt confirms the amount stated in the answer.')
                      : t('虽然页码正确，但原文不支持这个金额。', 'The page is right, but its figure differs.')}
            </Finding>
          </ul>
        </section>

        <section className="local-card local-result-card">
          <div className="local-between">
            <h2 ref={sourceHeadingRef} tabIndex={-1}>
              {t('原文对照', 'Source comparison')}
            </h2>
            <small>
              {t('模拟财报', 'Sample report')} · {SAMPLE_FIRST_REPORT.version}
            </small>
          </div>
          {passages.map(({ passage, isIncome, zhSource }) => {
            const isReference = passage.page === expected.page
            const isCited = item.page === passage.page
            const missingExcerpt = isCited && !item.excerpt
            return (
              <article className="local-sheet" key={passage.page}>
                <div className="local-between local-sheet-head">
                  <small>
                    {t('财务摘要', 'Financial summary')} · {pageLabel(passage.page, english)}
                  </small>
                  {(isReference || isCited) && (
                    <strong className={isReference ? 'green' : 'red'}>
                      {isReference && t('参考位置', 'Reference')}
                      {isReference && isCited && ' · '}
                      {isCited && t('本次引用', 'Cited')}
                    </strong>
                  )}
                </div>
                {missingExcerpt ? (
                  <p>{t('未采集本页正文，仅保留引用位置。', 'Page location only. No excerpt was captured.')}</p>
                ) : english ? (
                  <p>
                    <mark>{isIncome ? 'Revenue' : 'Expenses'}</mark>
                    {isIncome ? ' for the period was ' : ' for the period were '}
                    <b>{formatMoney(passage.amountYuan, true)}</b>.
                  </p>
                ) : (
                  <p data-source={zhSource}>
                    本期<mark>{isIncome ? '收入' : '支出'}</mark>为{' '}
                    <b>{formatMoney(passage.amountYuan, false)}</b>。
                  </p>
                )}
              </article>
            )
          })}
          <small className="local-hint">
            {t(
              '仅在本地检查，不调用模型，不计入项目成绩。重查会保留原记录，刷新后清空。',
              'Checked locally. No model call or impact on project scores. Rechecking preserves this record until reload.',
            )}
          </small>
        </section>
      </div>
    </section>
  )
}

export function LocalAnswerCheckUnavailable({
  english,
  langParam,
  onStartFresh,
}: {
  english: boolean
  langParam: string | null
  onStartFresh: () => void
}) {
  const t = useT(english)
  const headingRef = useRef<HTMLHeadingElement>(null)

  useEffect(() => {
    headingRef.current?.focus({ preventScroll: true })
  }, [])

  return (
    <section className="local-check-page" lang={english ? 'en' : 'zh-CN'}>
      <div className="local-card local-unavailable" role="status">
        <h1 ref={headingRef} tabIndex={-1}>
          {t('找不到这次本地检查', 'Local check unavailable')}
        </h1>
        <p>
          {t(
            '检查记录只在当前页面会话的内存中保留，刷新页面或切换账号后会清空。',
            'Local checks only stay in this page session and clear after reload or account switch.',
          )}
        </p>
        <div className="local-unavailable-actions">
          <Link className="btn" to={catalogWithLang(langParam)}>
            <ArrowLeft size={15} />
            {t('返回资产目录', 'Back to catalog')}
          </Link>
          <Link className="primary" to={localCheckHref('', langParam)} onClick={onStartFresh}>
            {t('重新检查', 'Check again')}
            <ArrowRight size={15} />
          </Link>
        </div>
      </div>
    </section>
  )
}
