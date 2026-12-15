import React, { useEffect, useRef } from 'react'
import { ArrowLeft, ArrowRight, CheckCircle2, CircleDashed, FileText, RotateCcw, TriangleAlert } from 'lucide-react'
import { Button } from './button'

// The local example has a fixed document and a strict, amount-only answer format.
const report = {
  version: 'sample/first · v1',
  income: { page: 2, amount: 1200000 },
  expense: { page: 3, amount: 300000 },
}

function parseAmount(text) {
  const match = /^(?:CNY\s*)?(\d{1,3}(?:,\d{3})+|\d+)(?:\.(\d{1,2}))?\s*(万元|元|CNY)?$/i.exec(text)
  if (!match || (!match[3] && !/^CNY/i.test(text)) || (/^CNY/i.test(text) && match[3])) return null
  const units = Number(match[1].replaceAll(',', ''))
  const cents = (units * 100 + Number((match[2] || '').padEnd(2, '0'))) * (match[3] === '万元' ? 10000 : 1)
  return Number.isSafeInteger(cents) ? cents : null
}

export function checkAnswer(draft, sequence) {
  const answer = draft.answer.trim()
  const amount = parseAmount(answer)
  const expected = draft.expense ? report.expense : report.income
  const value = amount === null ? null : amount === expected.amount * 100
  const position = draft.page ? draft.page === expected.page : null
  const cited = [report.income, report.expense].find((row) => row.page === draft.page)
  const support = !draft.excerpt || !cited ? null
    : cited !== expected ? false
    : amount === null ? null : amount === cited.amount * 100
  const tone = [value, position, support].includes(false) ? 'red' : support === true ? 'green' : 'amber'
  return {
    id: 'LOCAL-' + String(sequence).padStart(2, '0'),
    key: 'local-' + Date.now(),
    answer, page: draft.page, excerpt: draft.excerpt, expense: draft.expense,
    goal: draft.goal, imported: draft.imported, report, value, position, support, tone,
  }
}

export function checkLabel({ tone }, t) {
  if (tone === 'green') return t('通过', 'Passed')
  if (tone === 'red') return t('未通过', 'Failed')
  return t('待核对', 'Needs review')
}

export const question = (t, expense) => expense
  ? t('本期支出是多少？请注明出处。', 'What were the expenses for this period? Cite the source.')
  : t('本期收入是多少？请注明出处。', 'What was the revenue for this period? Cite the source.')
const pageName = (page, t) => page ? t('第 ' + page + ' 页', 'Page ' + page) : t('未采集引用', 'No citation captured')
const notice = (t) => t('仅在本地检查，不调用模型，不计入项目成绩。', 'Checked locally. No model call or impact on project scores.')

function Finding({ title, passed, children, t }) {
  const Icon = passed === null ? CircleDashed : passed ? CheckCircle2 : TriangleAlert
  const tone = passed === null ? 'amber' : passed ? 'green' : 'red'
  return (
    <li>
      <div className="row">
        <b>{title}</b>
        <strong className={tone}><Icon />{checkLabel({ tone }, t)}</strong>
      </div>
      <p>{children}</p>
    </li>
  )
}

export function CheckResult({ item, t, back, edit }) {
  const { report, page, excerpt, value, position, support, tone } = item
  const heading = useRef(null)
  const evidence = useRef(null)
  useEffect(() => { heading.current?.focus({ preventScroll: true }) }, [])
  const money = (n) => t(n / 10000 + ' 万元', n.toLocaleString('en-US') + ' CNY')
  const expected = item.expense ? report.expense : report.income
  const subject = item.expense ? t('支出', 'Expenses') : t('收入', 'Revenue')
  const headline = value && position === false ? t('金额正确，引用页有误', 'Correct amount, wrong page')
    : value === false ? t('回答金额与原文不符', 'Amount does not match')
    : value === null ? t('回答格式需人工核对', 'Review the answer format')
    : !page ? t('金额正确，缺少引用', 'Correct amount, missing citation')
    : !excerpt ? t('页码正确，正文待核对', 'Correct page, excerpt missing')
    : t('金额和出处均正确', 'Amount and citation match')
  return (
    <div className="localResult">
      <button className="link" onClick={back}><ArrowLeft />{t('评测运行', 'Runs')}</button>
      <div className="checkHeading">
        <div>
          <small>{item.id} · {item.imported ? t('本地导入', 'Local import') : t('本地检查', 'Local check')} · {item.goal}</small>
          <h1 tabIndex={-1} ref={heading}>{headline}</h1>
        </div>
        <div className="actions">
          <button className="link jumpToSource" onClick={() => {
            evidence.current.focus({ preventScroll: true })
            evidence.current.scrollIntoView({ block: 'start' })
          }}><FileText />{t('查看原文', 'View source')}</button>
          <Button onClick={edit}><RotateCcw />{t('修改后重查', 'Edit and recheck')}</Button>
        </div>
      </div>
      <div className="checkGrid">
        <section className="glass content">
          <h3>{question(t, item.expense)}</h3>
          <div className="givenAnswer">
            <small>{t('本次回答', 'Submitted answer')}</small>
            <b>{item.answer}</b>
            <span>{pageName(page, t)}</span>
          </div>
          <div className="row">
            <h2>{t('逐项判定', 'Checks')}</h2>
            <b className={'pill ' + tone}>{checkLabel(item, t)}</b>
          </div>
          <ul className="findings">
            <Finding title={subject + t('金额', '')} passed={value} t={t}>
              {value === null
                ? t('格式不符合金额串要求，未判断事实对错。请只填金额和单位。', 'Use an amount and unit only. Factual accuracy was not assessed.')
                : t('参考金额为 ', 'Expected amount: ') + money(expected.amount) + t('，', '. ') +
                  (value ? t('换算后与回答一致。', 'The normalized amounts match.') : t('与回答不同。', 'The amounts differ.'))}
            </Finding>
            <Finding title={t('引用位置', 'Citation location')} passed={position} t={t}>
              {!page ? t('未采集到引用，补充页码后再检查。', 'Add a citation to check its location.')
                : position ? t('引用指向正确位置：', 'The reference matches ') + pageName(page, t) + t('。', '.')
                : t('引用指向第 ' + page + ' 页，' + subject + '在第 ' + expected.page + ' 页。', 'Page ' + page + ' was cited. See page ' + expected.page + '.')}
            </Finding>
            <Finding title={t('正文支持', 'Textual support')} passed={support} t={t}>
              {!page || !excerpt ? t('缺少引用正文，暂时无法确认。', 'No cited text is available for verification.')
                : !position ? item.expense
                  ? t('该段记录的是收入，不能用来证明支出。', 'This passage describes revenue, not expenses.')
                  : t('该段记录的是支出，不能用来证明收入。', 'This passage describes expenses, not revenue.')
                : value === null ? t('请人工对照回答和原文。', 'Compare the answer with the excerpt manually.')
                : value ? t('该段明确写出了回答中的金额。', 'The excerpt confirms the amount stated in the answer.')
                : t('虽然页码正确，但原文不支持这个金额。', 'The page is right, but its figure differs.')}
            </Finding>
          </ul>
        </section>
        <section className="glass content">
          <div className="row">
            <h2 ref={evidence} tabIndex={-1}>{t('原文对照', 'Source comparison')}</h2>
            <small>{t('模拟财报', 'Sample report')} · {report.version}</small>
          </div>
          {[report.income, report.expense].map((row) => {
            const income = row === report.income
            const reference = row === expected
            const cited = page === row.page
            const missing = cited && !excerpt
            return (
              <article className="checkSheet" key={row.page}>
                <div className="row">
                  <small>{t('财务摘要', 'Financial summary')} · {pageName(row.page, t)}</small>
                  <strong className={reference ? 'green' : 'red'}>
                    {reference && t('参考位置', 'Reference')}{reference && cited && ' · '}{cited && t('本次引用', 'Cited')}
                  </strong>
                </div>
                {missing ? <p>{t('未采集本页正文，仅保留引用位置。', 'Page location only. No excerpt was captured.')}</p>
                  : <p>{t('本期', '')}<mark>{income ? t('收入', 'Revenue') : t('支出', 'Expenses')}</mark>
                    {t('为 ', income ? ' for the period was ' : ' for the period were ')}<b>{money(row.amount)}</b>{t('。', '.')}</p>}
              </article>
            )
          })}
          <small>{notice(t)} {t('重查会保留原记录，刷新后清空。', 'Rechecking preserves this record until reload.')}</small>
        </section>
      </div>
    </div>
  )
}
