import React, { useEffect, useRef, useState } from 'react'
import { RadioGroup } from 'radix-ui'
import { ArrowLeft, ArrowRight, ChevronDown, Layers, Play, TriangleAlert } from 'lucide-react'
import { Button } from './button'
import { Input } from './input'
import { question } from './answer-check'

function parseRecord(text) {
  try {
    const row = JSON.parse(text)
    if (
      !['income', 'expense'].includes(row.case_id) ||
      typeof row.answer !== 'string' ||
      !row.answer.trim() ||
      row.answer.length > 120 ||
      ![2, 3, null, undefined].includes(row.page) ||
      (row.excerpt !== undefined && typeof row.excerpt !== 'boolean')
    )
      return null
    return {
      expense: row.case_id === 'expense',
      answer: row.answer.trim(),
      page: row.page ?? 0,
      excerpt: row.excerpt ?? true,
      imported: true,
    }
  } catch {
    return null
  }
}

export function NewEvaluation({
  t,
  fromSet,
  initial,
  Choice,
  cases,
  version,
  busy,
  submit,
  simulate,
  back,
  backLabel,
  config,
}) {
  const [mode, setMode] = useState(
    !initial && (fromSet || new URLSearchParams(location.search).get('mode') === 'trial') ? 'trial' : 'local',
  )
  const [forward, setForward] = useState(true)
  const [goal, setGoal] = useState(initial?.goal ?? null)
  const [draft, setDraft] = useState(
    initial || {
      expense: false,
      answer: t('120 万元', '1,200,000 CNY'),
      page: 3,
      excerpt: true,
    },
  )
  const [text, setText] = useState('')
  const [candidate, choose] = useState('0')
  const [caseIndex, pickCase] = useState('0')
  const heading = useRef(null)
  useEffect(() => {
    heading.current?.focus({ preventScroll: true })
  }, [])
  const [scene, setScene] = useState('ok')
  const [failed, fail] = useState(false)
  const states = [
    ['ok', t('正常示例', 'Ready')],
    ['partial', t('仅有回答', 'Answer only')],
    ['permission', t('无权限', 'No access')],
    ['budget', t('预算不足', 'Over budget')],
    ['empty', t('暂无助手', 'No agent')],
    ['fail', t('提交失败', 'Submit error')],
  ]
  const sceneTo = (v) => {
    setScene(v)
    fail(false)
  }
  useEffect(() => fail(false), [caseIndex, candidate, goal])
  const trial = mode === 'trial'
  const importing = mode === 'import'
  const row = importing ? parseRecord(text) : draft
  const current = cases[Number(caseIndex)]
  const target =
    goal ??
    (trial
      ? t('检查财报助手的回答', 'Check the finance assistant')
      : row?.expense
        ? t('核对财报支出金额与引用出处', 'Check expenses and citation')
        : t('核对财报收入金额与引用出处', 'Check revenue and citation'))
  const blocked =
    trial &&
    (['empty', 'permission', 'budget'].includes(scene) ||
      config.model === 2 ||
      config.data === 2 ||
      config.monthly <= 186)
  const ready = !!target.trim() && (trial ? !busy && !blocked : !!row?.answer.trim())
  const modes = [
    ['local', t('检查已有回答', 'Check answer')],
    ['import', t('导入评测记录', 'Import record')],
    ['trial', t('调用助手', 'Try assistant')],
  ]
  const title = (n, label) => (
    <h3>
      <span>{n}</span>
      {label}
    </h3>
  )
  const select = (label, props) => (
    <div className="field">
      {label}
      <Choice modal={false} label={label} {...props} />
    </div>
  )
  const rules = trial
    ? [
        [t('判断标准', 'Criterion'), current.rule],
        [t('参考依据', 'Evidence'), current.ev],
      ]
    : [
        [
          row?.expense ? t('支出金额', 'Expenses') : t('收入金额', 'Revenue'),
          t('核对数值和单位', 'Compare the amount and currency'),
        ],
        [t('引用位置', 'Citation location'), t('核对引用页与参考位置', 'Check the referenced page')],
        [
          t('正文支持', 'Textual support'),
          t('判断原文能否支持回答', 'Check whether the source supports the answer'),
        ],
      ]
  const pageLabel = (n) => (n ? t('第 ' + n + ' 页', 'Page ' + n) : t('未采集引用', 'No citation captured'))
  function begin(event) {
    event.preventDefault()
    if (!ready) return
    if (trial && scene === 'fail' && !failed) {
      fail(true)
      return
    }
    if (trial) simulate({ goal: target.trim(), candidate, caseIndex })
    else submit({ ...row, goal: target.trim() })
  }
  return (
    <section className="creator p2detail">
      <button className="link" onClick={back}>
        <ArrowLeft />
        {t('返回', 'Back to ')}
        {backLabel}
      </button>
      <div className="row createTitle">
        <div className="p2Title">
          <h1 ref={heading} tabIndex={-1}>
            {t('新建评测', 'New evaluation')}
          </h1>
        </div>
        <div className="p2Scene">
          {trial ? (
            <Choice
              label={t('模拟状态', 'Preview')}
              modal={false}
              value={scene}
              items={states}
              onChange={sceneTo}
            />
          ) : (
            <span className="pill">{t('财报问答 · 示例项目', 'Financial Q&A · Sample')}</span>
          )}
        </div>
      </div>
      <form className="createGrid" onSubmit={begin}>
        <section className="glass createFields">
          <div>
            {title(1, t('选择评测方式', 'Evaluation method'))}
            <RadioGroup.Root
              className="method"
              aria-label={t('评测方式', 'Method')}
              style={{ '--selected': modes.findIndex(([key]) => key === mode) }}
              data-forward={forward}
              value={mode}
              onValueChange={(next) => {
                const index = (value) => modes.findIndex(([key]) => key === value)
                setForward(index(next) > index(mode))
                setMode(next)
                sceneTo('ok')
              }}
            >
              {modes.map(([key, label]) => (
                <RadioGroup.Item value={key} key={key}>
                  {label}
                </RadioGroup.Item>
              ))}
            </RadioGroup.Root>
            <label>
              {t('评测目标', 'Goal')}
              <Input
                value={target}
                maxLength={80}
                required
                aria-invalid={!target.trim()}
                onChange={(e) => setGoal(e.target.value)}
              />
              {!target.trim() && (
                <small role="alert" className="red">
                  {t('请填写评测目标', 'Enter a goal.')}
                </small>
              )}
            </label>
          </div>
          <div>
            {title(
              2,
              importing ? t('粘贴一条记录', 'Paste one record') : t('选择方案与题目', 'Plan and question'),
            )}
            {importing ? (
              <>
                <label>
                  {t('单题 JSON · 仅在本地读取', 'Single JSON record · local only')}
                  <textarea
                    rows={4}
                    value={text}
                    maxLength={2000}
                    spellCheck={false}
                    placeholder='{"case_id":"income","answer":"120 万元","page":2}'
                    aria-invalid={!!text && !row}
                    onChange={(e) => setText(e.target.value)}
                  />
                </label>
                <button
                  type="button"
                  className="link fillExample"
                  onClick={() =>
                    setText(
                      JSON.stringify(
                        {
                          case_id: 'income',
                          answer: t('120 万元', '1,200,000 CNY'),
                          page: 2,
                        },
                        null,
                        2,
                      ),
                    )
                  }
                >
                  {t('填入示例记录', 'Fill in an example')}
                </button>
                <small className={text && !row ? 'red' : ''} role="status">
                  {text && !row && t('记录无效。', 'Invalid record. ')}
                  {t(
                    'case_id 选 income 或 expense，answer 填 1–120 字，page 填 2、3 或 null。',
                    'Use income or expense for case_id, 1–120 characters for answer, and 2, 3 or null for page.',
                  )}
                </small>
              </>
            ) : (
              <>
                <div className="field">
                  {t('评测方案', 'Evaluation plan')}
                  <details className="planInfo">
                    <summary>
                      <Layers />
                      {trial
                        ? t('年度财报问答', 'Annual report Q&A')
                        : t('财报金额与出处', 'Amounts and citations')}
                      <span className="pill">{trial ? 'v3' : 'v1'}</span>
                      <ChevronDown />
                    </summary>
                    <p>
                      {trial
                        ? t(
                            '从年度财报问答中选一题，使用预置的回答和判断标准。',
                            'Choose a sample with a preset answer and criterion.',
                          )
                        : t(
                            '固定使用同一份模拟财报。金额按元或万元核对，完整句子留待人工核对。',
                            'Uses a fixed sample report. Enter an amount with units. Full sentences need review.',
                          )}
                    </p>
                  </details>
                </div>
                {trial
                  ? select(t('试跑题目', 'Trial case'), {
                      value: caseIndex,
                      onChange: pickCase,
                      items: cases.map((c, i) => [String(i), c.id + ' · ' + c.title]),
                    })
                  : select(t('题目', 'Question'), {
                      value: draft.expense ? 'expense' : 'income',
                      onChange: (id) => setDraft({ ...draft, expense: id === 'expense' }),
                      items: [
                        ['income', question(t, false)],
                        ['expense', question(t, true)],
                      ],
                    })}
              </>
            )}
          </div>
          <div>
            {title(
              3,
              trial ? t('选择被测助手', 'Choose an assistant') : t('确认回答与引用', 'Answer and citation'),
            )}
            {trial ? (
              <>
                {scene === 'empty' ? (
                  <small role="status">{t('项目尚未接入助手', 'No agent connected')}</small>
                ) : (
                  select(t('财报助手 · 模拟版本', 'Finance assistant · simulated'), {
                    value: candidate,
                    onChange: choose,
                    items: ['0', '1', '2'].map((k) => [k, version(+k)]),
                  })
                )}
                <small>
                  {t(
                    '沿用项目的只读检索权限与费用上限。仅模拟，不调用模型。',
                    'Uses project limits and read-only tools. No model calls.',
                  )}
                </small>
              </>
            ) : importing ? (
              <p className="importSummary">
                {row
                  ? [
                      row.answer,
                      pageLabel(row.page),
                      row.page && !row.excerpt ? t('未采集正文', 'No excerpt') : '',
                    ]
                      .filter(Boolean)
                      .join(' · ')
                  : t('粘贴有效记录后，在这里确认内容。', 'Paste a valid record to see its contents.')}
              </p>
            ) : (
              <>
                <div className="answerFields">
                  <label>
                    {t('已有回答', 'Existing answer')}
                    <Input
                      value={draft.answer}
                      required
                      maxLength={120}
                      aria-invalid={!draft.answer.trim()}
                      placeholder={t('请填写金额和单位', 'Amount and unit')}
                      onChange={(e) => setDraft({ ...draft, answer: e.target.value })}
                    />
                  </label>
                  {select(t('引用位置', 'Cited page'), {
                    value: draft.page,
                    onChange: (page) => setDraft({ ...draft, page, excerpt: true }),
                    items: [2, 3, 0].map((n) => [n, pageLabel(n)]),
                  })}
                </div>
                {!draft.answer.trim() && (
                  <small role="alert" className="red">
                    {t('请先填写回答。', 'Enter an answer first.')}
                  </small>
                )}
                {draft.page ? (
                  <label className="excerptToggle">
                    <input
                      type="checkbox"
                      checked={!draft.excerpt}
                      onChange={(e) => setDraft({ ...draft, excerpt: !e.target.checked })}
                    />
                    {t('仅有页码，未采集引用正文', 'Page number only, no excerpt')}
                  </label>
                ) : (
                  <small>
                    {t(
                      '没有引用时，引用位置和正文支持均待核对。',
                      'Without a citation, location and support need review.',
                    )}
                  </small>
                )}
              </>
            )}
          </div>
        </section>
        <DetailPreview
          key={mode}
          {...{
            t,
            mode,
            row,
            current,
            version,
            candidate,
            ready,
            blocked,
            rules,
            pageLabel,
            scene,
            failed,
            config,
            busy,
          }}
          plan={
            trial
              ? t('年度财报问答 v3', 'Annual report Q&A v3')
              : t('财报金额与出处 v1', 'Amounts and citations v1')
          }
          recover={() => sceneTo('ok')}
        />
      </form>
    </section>
  )
}

function DetailPreview({
  t,
  mode,
  row,
  current,
  version,
  candidate,
  plan,
  rules,
  ready,
  blocked,
  pageLabel,
  scene,
  recover,
  failed,
  config,
  busy,
}) {
  const trial = mode === 'trial',
    imp = mode === 'import'
  const [reveal, toggle] = useState(false)
  const missing = trial ? scene === 'partial' || !config.trace : row && (!row.page || !row.excerpt)
  const empty = imp && !row
  const label = trial
    ? t('模拟试跑', 'Simulation')
    : imp
      ? t('本地导入', 'Local import')
      : t('本地检查', 'Local check')
  const title = trial
    ? current.q
    : row
      ? question(t, row.expense)
      : t('等待导入有效记录', 'Waiting for a valid record')
  const desc = trial
    ? scene === 'empty'
      ? t('暂无可用助手', 'No agent')
      : t('财报助手 · ', 'Finance assistant · ') + version(+candidate)
    : row
      ? [row.answer.trim() || t('等待回答', 'Waiting for answer'), pageLabel(row.page)].join(' · ')
      : t('可先填入一条示例记录。', 'Try the sample record.')
  const doc = trial ? sourceLabel(t, config.data) : t('模拟财报 · 第 2–3 页', 'Example report · pp. 2–3')
  const criterion = trial
    ? current.rule
    : t('金额及单位、引用位置、正文支持', 'Amount and unit, citation and support')
  const evidence = trial
    ? scene === 'empty'
      ? '—'
      : missing
        ? t('仅回答，无法判断内部步骤', 'Answer only, steps unavailable')
        : t('回答、引用与脱敏步骤', 'Answer, citation and redacted steps')
    : empty
      ? '—'
      : !row.page
        ? t('缺少引用，出处待核', 'Missing citation')
        : !row.excerpt
          ? t('只有页码，正文待核', 'Page only, excerpt missing')
          : t('回答、页码及引用正文', 'Answer, page and excerpt')
  const budget = scene === 'budget' ? '0' : String(Math.min(config.limit, config.monthly - 186))
  const cost =
    trial && scene === 'empty'
      ? '—'
      : trial
        ? t('估算 ¥0.25 · 可用 ¥', 'Est. ¥0.25 · Available ¥') + budget
        : t('本地执行 · ¥0', 'Local only · ¥0')
  const notice = failed
    ? t('模拟提交失败。输入已保留，重试只提交一次。', 'Simulated error. Your input is safe. Retry once.')
    : blocked
      ? scene === 'permission'
        ? t('当前无运行权限，请联系项目管理员。', 'Ask a project admin for run access.')
        : scene === 'empty'
          ? t('没有可用助手，仍可检查已有回答。', 'No agent. You can still check an existing answer.')
          : scene === 'budget' || config.monthly <= 186
            ? t('可用额度不足，无法试跑。', 'Not enough budget to run.')
            : t('连接或检索已停用，请核对项目设置。', 'Connection or search paused. Check project settings.')
      : missing
        ? evidence
        : null
  const questionBlock = (
    <div className="previewQuestion">
      <small>
        {trial ? current.id : t('财报问答', 'Financial Q&A')} · {t('1 题', '1 case')}
      </small>
      <h3>{title}</h3>
      <p>{desc}</p>
    </div>
  )
  const detail = (
    <div className="p2View">
      {questionBlock}
      {!empty && (
        <div className="p2Simple">
          <div className="p2Between">
            <h3>{t('本次将检查', 'What we check')}</h3>
            <button type="button" aria-expanded={reveal} className="link" onClick={() => toggle(!reveal)}>
              {reveal ? t('收起', 'Less') : t('查看来源', 'Sources')}
              <ChevronDown />
            </button>
          </div>
          {rules.map(([name, hint], i) => (
            <div className="p2Criterion" key={i}>
              <span aria-hidden="true">{i + 1}</span>
              <div>
                <b>{name}</b>
                <small>{hint}</small>
                {reveal && (
                  <small>
                    {trial && i === 1
                      ? doc + ' · ' + t('第 ' + current.page + ' 页', 'Page ' + current.page)
                      : plan}
                  </small>
                )}
              </div>
            </div>
          ))}
        </div>
      )}
      <div className="p2Summary">
        <div className="p2Pair">
          <span>{t('评测范围', 'Scope')}</span>
          <b>
            {empty
              ? '—'
              : trial
                ? t('1 题 · 1 次模拟', '1 case · 1 simulation')
                : t('1 题 · 1 份回答', '1 case · 1 answer')}
          </b>
        </div>
        <div className="p2Pair">
          <span>{t('资料版本', 'Source')}</span>
          <b>{doc}</b>
        </div>
        <div className="p2Pair">
          <span>{t('证据范围', 'Evidence')}</span>
          <b>{evidence}</b>
        </div>
        <div className="p2Pair">
          <span>{t('费用', 'Cost')}</span>
          <b>{cost}</b>
        </div>
      </div>
    </div>
  )
  return (
    <aside className="glass createPreview p2preview" aria-label={t('本次评测预览', 'Evaluation preview')}>
      <div className="p2Between">
        <h2>{t('本次评测预览', 'Evaluation preview')}</h2>
        <span className="pill">{label}</span>
      </div>
      {detail}
      {notice && (
        <div className="p2Warn" role="status">
          <TriangleAlert />
          <span>{notice}</span>
          {blocked && ['permission', 'budget', 'empty'].includes(scene) && (
            <button type="button" className="link" onClick={recover}>
              {t('恢复示例', 'Reset demo')}
            </button>
          )}
        </div>
      )}
      <div className="previewSubmit">
        <small>
          {trial
            ? t(
                '实际调用 0 次，不外发、不扣费。刷新清空，不计成绩。',
                'No calls, data sent or charges. Cleared on reload. Unscored.',
              )
            : t(
                '仅本地检查，不调用模型。刷新清空，不计成绩。',
                'Local only. No model calls. Cleared on reload. Unscored.',
              )}
        </small>
        <Button type="submit" disabled={!ready} className="p2Start">
          {trial ? (
            <>
              <Play />
              {failed
                ? t('重新提交', 'Retry')
                : busy
                  ? t('正在处理', 'Working')
                  : t('开始模拟试跑', 'Start simulation')}
            </>
          ) : (
            <>
              {imp ? t('导入并检查', 'Import and check') : t('检查这一题', 'Check answer')}
              <ArrowRight />
            </>
          )}
        </Button>
      </div>
    </aside>
  )
}
function sourceLabel(t, k) {
  return [
    t('年报 2024', 'Annual report 2024'),
    t('年报 2023', 'Annual report 2023'),
    t('暂停检索', 'Search paused'),
  ][k]
}
