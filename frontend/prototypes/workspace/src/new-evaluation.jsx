import React, { useEffect, useRef, useState } from 'react'
import { RadioGroup } from 'radix-ui'
import { ArrowLeft, ArrowRight, ChevronDown, Layers, Play } from 'lucide-react'
import { Button } from './button'
import { Input } from './input'
import { question } from './answer-check'

function parseRecord(text) {
  try {
    const row = JSON.parse(text)
    if (!['income', 'expense'].includes(row.case_id) || typeof row.answer !== 'string' ||
        !row.answer.trim() || row.answer.length > 120 || ![2, 3, null, undefined].includes(row.page) ||
        (row.excerpt !== undefined && typeof row.excerpt !== 'boolean')) return null
    return {
      expense: row.case_id === 'expense', answer: row.answer.trim(), page: row.page ?? 0,
      excerpt: row.excerpt ?? true, imported: true,
    }
  } catch {
    return null
  }
}

export function NewEvaluation({ t, fromSet, initial, Choice, cases, version, busy, submit, simulate, back, backLabel }) {
  const [mode, setMode] = useState(fromSet ? 'trial' : 'local')
  const [forward, setForward] = useState(true)
  const [goal, setGoal] = useState(initial?.goal ?? null)
  const [draft, setDraft] = useState(initial || {
    expense: false, answer: t('120 万元', '1,200,000 CNY'), page: 3, excerpt: true,
  })
  const [text, setText] = useState('')
  const [candidate, choose] = useState('0')
  const [caseIndex, pickCase] = useState('0')
  const heading = useRef(null)
  useEffect(() => { heading.current?.focus({ preventScroll: true }) }, [])
  const trial = mode === 'trial'
  const importing = mode === 'import'
  const row = importing ? parseRecord(text) : draft
  const current = cases[Number(caseIndex)]
  const target = goal ?? (trial
    ? t('检查财报助手的回答', 'Check the finance assistant')
    : row?.expense ? t('核对财报支出金额与引用出处', 'Check expenses and citation')
    : t('核对财报收入金额与引用出处', 'Check revenue and citation'))
  const ready = target.trim() && (trial ? !busy : row?.answer.trim())
  const modes = [
    ['local', t('检查已有回答', 'Check answer')],
    ['import', t('导入评测记录', 'Import record')],
    ['trial', t('调用助手', 'Try assistant')],
  ]
  const title = (n, label) => <h3><span>{n}</span>{label}</h3>
  const select = (label, props) => (
    <div className="field">{label}<Choice modal={false} label={label} {...props} /></div>
  )
  const rules = trial
    ? [[t('判断标准', 'Criterion'), current.rule], [t('参考依据', 'Evidence'), current.ev]]
    : [
        [row?.expense ? t('支出金额', 'Expenses') : t('收入金额', 'Revenue'), t('核对数值和单位', 'Compare the amount and currency')],
        [t('引用位置', 'Citation location'), t('核对引用页与参考位置', 'Check the referenced page')],
        [t('正文支持', 'Textual support'), t('判断原文能否支持回答', 'Check whether the source supports the answer')],
      ]
  const pageLabel = (n) => n ? t('第 ' + n + ' 页', 'Page ' + n) : t('未采集引用', 'No citation captured')
  function begin(event) {
    event.preventDefault()
    if (!ready) return
    if (trial) simulate({ goal: target.trim(), candidate, caseIndex })
    else submit({ ...row, goal: target.trim() })
  }
  return (
    <section className="creator">
      <button className="link" onClick={back}><ArrowLeft />{t('返回', 'Back to ')}{backLabel}</button>
      <div className="row createTitle">
        <div>
          <h1 ref={heading} tabIndex={-1}>{t('新建评测', 'New evaluation')}</h1>
          <p>{t('先检查一道题，看看回答与原文能否对得上。', 'Start with one answer and compare it with its source.')}</p>
        </div>
        <span className="pill">{t('财报问答　/　示例项目', 'Financial Q&A · Sample project')}</span>
      </div>
      <form className="createGrid" onSubmit={begin}>
        <section className="glass createFields">
          <div>
            {title(1, t('选择评测方式', 'Evaluation method'))}
            <RadioGroup.Root className="method" aria-label={t('评测方式', 'Method')}
              style={{ '--selected': modes.findIndex(([key]) => key === mode) }}
              data-forward={forward} value={mode} onValueChange={(next) => {
                const index = (value) => modes.findIndex(([key]) => key === value)
                setForward(index(next) > index(mode))
                setMode(next)
              }}>
              {modes.map(([key, label]) => <RadioGroup.Item value={key} key={key}>{label}</RadioGroup.Item>)}
            </RadioGroup.Root>
            <label>
              {t('评测目标', 'Goal')}
              <Input value={target} maxLength={80} required aria-invalid={!target.trim()}
                onChange={(e) => setGoal(e.target.value)} />
              {!target.trim() && <small role="alert" className="red">{t('请填写评测目标', 'Enter a goal.')}</small>}
            </label>
          </div>
          <div>
            {title(2, importing ? t('粘贴一条记录', 'Paste one record') : t('选择方案与题目', 'Plan and question'))}
            {importing ? (
              <>
                <label>
                  {t('单题 JSON · 仅在本地读取', 'Single JSON record · local only')}
                  <textarea rows={4} value={text} maxLength={2000} spellCheck={false}
                    placeholder='{"case_id":"income","answer":"120 万元","page":2}'
                    aria-invalid={!!text && !row} onChange={(e) => setText(e.target.value)} />
                </label>
                <button type="button" className="link fillExample" onClick={() => setText(JSON.stringify({
                  case_id: 'income', answer: t('120 万元', '1,200,000 CNY'), page: 2,
                }, null, 2))}>{t('填入示例记录', 'Fill in an example')}</button>
                <small className={text && !row ? 'red' : ''} role="status">
                  {text && !row && t('记录无效。', 'Invalid record. ')}
                  {t('case_id 选 income 或 expense，answer 填 1–120 字，page 填 2、3 或 null。', 'Use income or expense for case_id, 1–120 characters for answer, and 2, 3 or null for page.')}
                </small>
              </>
            ) : (
              <>
                <div className="field">
                  {t('评测方案', 'Evaluation plan')}
                  <details className="planInfo">
                    <summary><Layers />{trial ? t('年度财报问答', 'Annual report Q&A') : t('财报金额与出处', 'Amounts and citations')}
                      <span className="pill">{trial ? 'v3' : 'v1'}</span><ChevronDown /></summary>
                    <p>{trial
                      ? t('从年度财报问答中选一题，使用预置的回答和判断标准。', 'Choose a sample with a preset answer and criterion.')
                      : t('固定使用同一份模拟财报。金额按元或万元核对，完整句子留待人工核对。', 'Uses a fixed sample report. Enter an amount with units. Full sentences need review.')}</p>
                  </details>
                </div>
                {trial
                  ? select(t('试跑题目', 'Trial case'), {
                      value: caseIndex, onChange: pickCase, items: cases.map((c, i) => [String(i), c.id + ' · ' + c.title]),
                    })
                  : select(t('题目', 'Question'), {
                      value: draft.expense ? 'expense' : 'income',
                      onChange: (id) => setDraft({ ...draft, expense: id === 'expense' }),
                      items: [['income', question(t, false)], ['expense', question(t, true)]],
                    })}
              </>
            )}
          </div>
          <div>
            {title(3, trial ? t('选择被测助手', 'Choose an assistant') : t('确认回答与引用', 'Answer and citation'))}
            {trial ? (
              <>
                {select(t('财报助手 · 模拟版本', 'Finance assistant · simulated'), {
                  value: candidate, onChange: choose, items: ['0', '1', '2'].map((k) => [k, version(+k)]),
                })}
                <small>{t('未连接真实助手。本次试跑只展示预置回答，不向外发送数据。', 'No live connection. The trial uses a preset answer and sends no data.')}</small>
              </>
            ) : importing ? (
              <p className="importSummary">{row
                ? [row.answer, pageLabel(row.page), row.page && !row.excerpt ? t('未采集正文', 'No excerpt') : ''].filter(Boolean).join(' · ')
                : t('粘贴有效记录后，在这里确认内容。', 'Paste a valid record to see its contents.')}</p>
            ) : (
              <>
                <div className="answerFields">
                  <label>{t('已有回答', 'Existing answer')}
                    <Input value={draft.answer} required maxLength={120} aria-invalid={!draft.answer.trim()}
                      placeholder={t('请填写金额和单位', 'Amount and unit')}
                      onChange={(e) => setDraft({ ...draft, answer: e.target.value })} />
                  </label>
                  {select(t('引用位置', 'Cited page'), {
                    value: draft.page, onChange: (page) => setDraft({ ...draft, page, excerpt: true }),
                    items: [2, 3, 0].map((n) => [n, pageLabel(n)]),
                  })}
                </div>
                {!draft.answer.trim() && <small role="alert" className="red">{t('请先填写回答。', 'Enter an answer first.')}</small>}
                {draft.page ? (
                  <label className="excerptToggle">
                    <input type="checkbox" checked={!draft.excerpt}
                      onChange={(e) => setDraft({ ...draft, excerpt: !e.target.checked })} />
                    {t('仅有页码，未采集引用正文', 'Page number only, no excerpt')}
                  </label>
                ) : <small>{t('没有引用时，引用位置和正文支持均待核对。', 'Without a citation, location and support need review.')}</small>}
              </>
            )}
          </div>
        </section>
        <aside className="glass createPreview" aria-label={t('本次评测预览', 'Evaluation preview')}>
          <div className="row">
            <h2>{t('本次评测预览', 'Evaluation preview')}</h2>
            <span className="pill">{trial ? t('模拟试跑', 'Simulation') : importing ? t('本地导入', 'Local import') : t('本地检查', 'Local check')}</span>
          </div>
          <div className="previewQuestion" aria-live="polite">
            {trial || row ? (
              <>
                <div className="row">
                  <small>{trial ? current.id : t('示例题目　·　财报问答', 'Sample · Financial Q&A')}</small>
                  <span className="pill">{t('1 题', '1 case')}</span>
                </div>
                <h3>{trial ? current.q : question(t, row.expense)}</h3>
                <small>{trial
                  ? t('财报助手 · ', 'Finance assistant · ') + version(+candidate)
                  : t('模拟财报第 2–3 页', 'Sample report, pages 2–3')}</small>
                {!trial && <p>{row.answer.trim() || t('等待回答', 'No answer yet')} · {pageLabel(row.page)}
                  {row.page && !row.excerpt ? t(' · 缺少正文', ' · Excerpt missing') : ''}</p>}
              </>
            ) : <p>{t('等待导入有效的评测记录。', 'Waiting for a valid record.')}</p>}
          </div>
          {(trial || row) && <div>
            <h3>{trial ? t('试跑依据', 'Trial criteria') : t('将检查以下三项', 'Three checks')}</h3>
            <ol>{rules.map(([label, hint], i) => (
              <li key={label}><span>{i+1}</span><div><b>{label}</b><small>{hint}</small></div></li>
            ))}</ol>
          </div>}
          <dl>
            <div className="row"><dt>{t('评测范围', 'Scope')}</dt><dd>{trial ? t('1 道题 · 1 次模拟', '1 case · 1 simulation') : row ? t('1 道题 · 1 份回答', '1 case · 1 answer') : '—'}</dd></div>
            <div className="row"><dt>{t('实际模型调用', 'Live model calls')}</dt><dd>{t('0 次', '0')}</dd></div>
          </dl>
          <div className="previewSubmit">
            <small>{t('只保留在当前标签页，刷新后清空。不计入项目成绩。', 'Cleared on reload. Does not affect project scores.')}</small>
            <Button type="submit" disabled={!ready}>{trial ? <><Play />{t('开始模拟试跑', 'Start simulation')}</>
              : <>{importing ? t('导入并检查', 'Import and check') : t('检查这一题', 'Check answer')}<ArrowRight /></>}</Button>
          </div>
        </aside>
      </form>
    </section>
  )
}
