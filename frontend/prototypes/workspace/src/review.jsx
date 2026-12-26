import {useRouting,ResolveBox,Trail,Flag} from './routing'
// P12 • review queue and source reader, all decisions live in the current preview
import React, { useState, useEffect, useRef } from 'react'
import { Input } from './input'
import { Pager } from './pager'
import { buildCases } from './report'
import { Button } from './button'
import { useLiquidSwitch } from './liquid-switch'
import {
  ArrowLeft,
  ArrowRight,
  ChevronLeft,
  ChevronRight,
  ChevronDown,
  BookOpen,
  Scale,
  MessageSquareText,
  Search,
  X,
  Clock3,
  CircleX,
  CircleCheck,
  Expand,
  ClipboardCheck,
  List,
  RotateCcw,
  TriangleAlert,
  PenLine,
} from 'lucide-react'

function Seg({ items, value, set, label, cls = '' }) {
  const ref = useLiquidSwitch(value)
  return (
    <div className={'vSeg liquidSwitch ' + cls} role="group" aria-label={label} ref={ref}>
      {items.map((x, i) => (
        <button key={i} aria-pressed={i === value} onClick={() => set(i)}>
          {x}
        </button>
      ))}
    </div>
  )
}
const views = ['queue', 'read', 'list']
export function Review({
  t,
  go,
  review,
  pool,
  detail,
  Choice,
  Popup,
  Empty,
  message,
  standard,
  batch,
  setBatch,
  large,
  setLarge,
}) {
  const groups = [
    t('报表口径', 'Scope'),
    t('期间与确认', 'Timing'),
    t('财务指标', 'Financials'),
    t('引用与出处', 'Citations'),
  ]
  const cases = large
    ? buildCases(t, pool, {}, groups)
    : pool.slice(0, 6).map((x, i) => ({ ...x, group: [0, 0, 1, 3, 2, 2][i] }))
  const { decisions, notes, records, filter } = large ? batch : standard
  function updateField(field, value) {
    if (large) setBatch((prev) => ({ ...prev, [field]: value }))
    else standard.actions[field](value)
  }
  const judge = (value) => updateField('decisions', value)
  const filterBy = (value) => updateField('filter', value)
  const write = (value) => updateField('notes', value)
  const setRecords = (value) => updateField('records', value)
  const [term, search] = useState(''),
    [category, choose] = useState(-1)
  const saving=useRef(false)
  const [pendingId, setPendingId] = useState('')
  const done = detail === 'closed'
  const todo = cases.filter((x) => !decisions[x.id])
  const total = cases.length,
    completed = total - todo.length
  const key = term.trim().toLowerCase()
  const matches = cases.filter(
    (x) =>
      (category < 0 || x.group === category) &&
      (!key ||
        (/^\d+$/.test(key) ? Number(x.id.slice(4)) === Number(key) : x.id.toLowerCase().includes(key))),
  )
  const rows = matches.filter((x) => !!decisions[x.id] === done)
  const c = rows.find((x) => x.id === filter) || rows[0]
  function resetFilters() {
    search('')
    choose(-1)
  }
  function changeBatch(on) {
    setLarge(on)
    resetFilters()
    toggleScene(0)
    review('')
    setPendingId('')
    if (location.protocol !== 'file:') {
      const u = new URL(location.href)
      if (on) u.searchParams.set('batch', '120')
      else u.searchParams.delete('batch')
      history.replaceState(null, '', u)
    }
  }
  const query = new URLSearchParams(location.search)
  const [v, setV] = useState(() => Math.max(0, views.indexOf(query.get('view'))))
  const from = useRef(query.get('from') === 'list' ? 2 : 0)
  const backFocus = useRef(false),
    focusOnEnter = useRef(false)
  const [scene, simulate] = useState(query.get('sample')==='missing'?1:0),
    [popup, show] = useState(''),
    [err, error] = useState(''),
    [collapsed, fold] = useState(false)
  const note = useRef(null),
    submit = useRef(null)
  const id = c?.id,
    ix = rows.indexOf(c),
    n = pool.findIndex((x) => x.id === id),
    rec = records[id] || {},
    verdict = rec.verdict || '',
    missing = scene === 1
  // Keep pending page boundaries stable while decisions remove cases.
  const route=useRouting({t,id,rec,update,large,done,missing,scene,simulate,Popup})
  const per = v === 2 ? 10 : 6
  const ordered = done || rows.length <= per ? rows : matches
  const pages = []
  for (let at = 0; at < ordered.length; at += per) {
    const items = ordered.slice(at, at + per).filter((x) => !!decisions[x.id] === done)
    if (items.length) pages.push({ number: at / per + 1, items })
  }
  const pos = pages.findIndex((p) => p.items.includes(c))
  const visible = pages[pos]?.items || []
  const changePage = (number) => {
    const target = pages.find((page) => page.number === number)?.items[0]
    if (!target) return
    filterBy(target.id)
    fold(false)
    if (popup !== 'queue') window.scrollTo(0, 0)
  }
  const pager = pages.length > 1 && (
    <div className="rvPager">
      <Pager
        t={t}
        label={t('复核分页', 'Review pages')}
        number={pages[pos].number}
        size={per}
        count={ordered.length}
        available={pages.map((page) => page.number)}
        onPage={changePage}
        short={v !== 2}
        Choice={Choice}
      />
    </div>
  )
  const reasons = [
    t('选择归因', 'Select cause'),
    t('助手', 'Agent'),
    t('题本', 'Test set'),
    t('评分器', 'Evaluator'),
    t('采集', 'Capture'),
    t('环境', 'Environment'),
    t('尚不确定', 'Unknown'),
  ]
  const attention = [
    t('报表范围', 'Scope'),
    t('金额单位', 'Units'),
    t('报告期间', 'Period'),
    t('页码与附注', 'Citation'),
    t('比率变化', 'Change'),
    t('净额正负', 'Sign'),
  ]
  const hints = [
    t('回答只提到母公司，原文还包含子公司。', 'The answer omits subsidiaries.'),
    t('原文单位为百万元，回答用了万元。', 'The answer uses the wrong scale.'),
    t('核对回答与原文是否指同一年度。', 'Check the reporting year.'),
    t('核对页码与附注编号是否一致。', 'Check the page and note number.'),
    t('核对百分点的计算与表达。', 'Verify the percentage point change.'),
    t('原文净额为负，回答为正。', 'The signs differ.'),
  ]
  function changeView(i) {
    if (i === 1) {
      from.current = v
      focusOnEnter.current = true
    }
    backFocus.current = v === 1
    setV(i)
    fold(false)
    const u = new URL(location.href)
    if (i) u.searchParams.set('view', views[i])
    else u.searchParams.delete('view')
    if (i === 1 && from.current === 2) u.searchParams.set('from', 'list')
    else u.searchParams.delete('from')
    if (location.protocol !== 'file:') history.replaceState(null, '', u)
    window.scrollTo(0, 0)
  }
  useEffect(() => {
    if (backFocus.current) {
      document.querySelector('.rvProof')?.focus({ preventScroll: true })
      backFocus.current = false
    }
    if (v !== 1) return
    if (focusOnEnter.current) document.querySelector('.rvBack')?.focus({ preventScroll: true })
    const keys = (e) => {
      if (
        e.key === 'Escape' &&
        !e.defaultPrevented &&
        !document.querySelector('[role=dialog],[role=menu]') &&
        !e.target.closest('[aria-haspopup=menu],textarea,input')
      )
        changeView(from.current)
    }
    window.addEventListener('keydown', keys)
    return () => window.removeEventListener('keydown', keys)
  }, [v])
  useEffect(() => {
    error('')
    fold(false)
    saving.current=false
  }, [id, done, large])
  function select(x) {
    filterBy(x.id)
    show('')
    fold(false)
  }
  useEffect(() => {
    if (v !== 2 || collapsed || !id) return
    const frame = requestAnimationFrame(() => {
      const row = document.querySelector('.rvTrBtn[aria-expanded=true]')
      if (
        row &&
        (row.getBoundingClientRect().top < 64 ||
          (row.nextElementSibling.getBoundingClientRect().bottom > innerHeight && visible.indexOf(c) > 0))
      )
        row.scrollIntoView({ block: 'start' })
    })
    return () => cancelAnimationFrame(frame)
  }, [id, v, collapsed])
  function next(step) {
    select(rows[(ix + step + rows.length) % rows.length])
    window.scrollTo(0, 0)
  }
  function update(patch) {
    setRecords({ ...records, [id]: { ...rec, ...patch } })
    error('')
  }
  function toggleScene(i) {
    simulate(i)
    error('')
    show('')
  }
  function save() {
    if (missing || rec.sent || decisions[id] || saving.current) return
    if (!verdict) {
      error('verdict')
      document.querySelector('.rvVerdict button')?.focus()
      return
    }
    if (verdict === 'fail' && !rec.cause) {
      error('cause')
      document.querySelector('.rvCause button')?.focus()
      return
    }
    if (!notes[id]?.trim()) {
      error('note')
      note.current?.focus()
      return
    }
    if (scene === 2 && err !== 'save') {
      error('save')
      submit.current?.focus()
      return
    }
    simulate(0)
    saving.current=true
    route.log({kind:'verdict',verdict,cause:verdict==='fail'?rec.cause:null,note:notes[id].trim()})
    judge({ ...decisions, [id]: verdict })
    filterBy(rows[ix + 1]?.id || rows[0]?.id || '')
    message(
      id + ' · ' + (verdict === 'pass' ? '通过' : '未通过'),
      id + (verdict === 'pass' ? ' passed' : ' failed'),
    )
    window.scrollTo(0, 0)
  }
  const tab = (
    <Seg
      cls="rvTabs"
      label={t('复核状态', 'Status')}
      items={[t('待复核', 'Pending') + ' ' + todo.length, t('已复核', 'Reviewed') + ' ' + completed]}
      value={+done}
      set={(i) => {
        if (i !== +done) {
          if (i) setPendingId(id)
          resetFilters()
          toggleScene(0)
          review(i ? 'closed' : '', i ? '' : pendingId)
          if (large) filterBy(i ? '' : pendingId)
        }
      }}
    />
  )
  const controls = (
    <div className="vRow vHead">
      <h1>{v === 1 ? t('原文精读', 'Read source') : t('人工复核', 'Human review')}</h1>
      {v !== 1 && (
        <Seg
          cls="rvMode"
          label={t('复核视图', 'Review view')}
          items={[
            <>
              <ClipboardCheck />
              {t('逐题', 'Queue')}
            </>,
            <>
              <List />
              {t('列表', 'List')}
            </>,
          ]}
          value={v === 2 ? 1 : 0}
          set={(i) => changeView(i ? 2 : 0)}
        />
      )}
      <div className="vActions">
        <Choice
          label={t('模拟状态', 'Preview')}
          value={scene}
          items={[
            t('本地模拟', 'Local demo'),
            t('原文缺失', 'Missing source'),
            t('提交失败', 'Save error'),
            t('暂无题目', 'Empty queue'),
            t('加载失败', 'Load error'),
          ].map((s, i) => [i, s])}
          onChange={toggleScene}
          modal={false}
        />
        {v === 1 ? (
          <Button className="rvBack" variant="outline" onClick={() => changeView(from.current)}>
            <ArrowLeft />
            {from.current === 2 ? t('返回列表', 'Back to list') : t('返回队列', 'Back to queue')}
          </Button>
        ) : (
          <Button variant="outline" onClick={() => go('analysis', 'report')}>
            <ArrowLeft />
            {t('评测报告', 'Report')}
          </Button>
        )}
        {v !== 1 && (
          <Button className="rvRetest" variant="outline" onClick={() => review('issues')}>
            <RotateCcw/>{t('问题复测','Retest')}
          </Button>
        )}
      </div>
    </div>
  )
  const top = (
    <div className="vRow rvTop">
      {tab}
      <div className="rvBatch">
        <Choice
          label={t('复核批次', 'Batch')}
          modal={false}
          value={large ? 1 : 0}
          items={[
            [0, t('年度财报问答 v3', 'Annual report Q&A v3')],
            [1, t('大批量模拟 · 120 题', 'Bulk demo · 120')],
          ]}
          onChange={(i) => {
            if (Boolean(i) !== large) changeBatch(Boolean(i))
          }}
        />
      </div>
      {large && (
        <div className="rvFind">
          <label>
            <Search />
            <Input
              type="text"
              aria-label={t('搜索题号', 'Search ID')}
              value={term}
              placeholder={t('搜索题号', 'Search ID')}
              onChange={(e) => {
                search(e.target.value)
                filterBy('')
              }}
            />
            {term && (
              <button aria-label={t('清空', 'Clear')} onClick={() => search('')}>
                <X />
              </button>
            )}
          </label>
          <Choice
            label={t('问题分类', 'Topic')}
            items={[[-1, t('全部分类', 'All topics')], ...groups.map((g, i) => [i, g])]}
            value={category}
            onChange={(i) => {
              choose(i)
              filterBy('')
            }}
            modal={false}
          />
        </div>
      )}
      <div className="rvProgress">
        <progress max={total} value={completed} aria-label={t('复核进度', 'Review progress')} />
        {t('已完成', 'Done')} {completed} / {total}
      </div>
    </div>
  )
  const shell = (body) => (
    <div className={'v11 rv12 rvMix rv' + views[v]+' rvRouting'}>
      {controls}
      {top}
      {body}
    </div>
  )
  if (scene < 3 && !c && (term || category !== -1))
    return shell(
      <section className="glass blank">
        <Empty
          icon={Search}
          title={t('没有匹配的题目', 'No matching cases')}
          hint={t('请检查题号或问题分类。', 'Check the case ID or topic.')}
          cta={t('清除筛选', 'Clear filters')}
          onClick={resetFilters}
        />
      </section>,
    )
  if (scene >= 3 || !c) {
    const retry = scene >= 3
    return shell(
      <section className="glass blank">
        <Empty
          icon={scene === 4 ? TriangleAlert : ClipboardCheck}
          title={
            scene === 4
              ? t('未能加载复核队列', 'Queue failed to load')
              : scene === 3
                ? t('暂无复核题目', 'No cases available')
                : done
                  ? t('暂无复核记录', 'No decisions yet')
                  : t(total + ' 道题已全部复核', 'All ' + total + ' cases reviewed')
          }
          hint={
            retry
              ? t('本次复核记录已保留。', 'Your decisions are preserved.')
              : done
                ? t(
                    '提交后可在这里查看原判与人工结论。',
                    'Decisions will appear here alongside the original result.',
                  )
                : t('可查看本次复核记录。', 'View the decisions from this session.')
          }
          cta={
            retry
              ? t('重新加载', 'Reload')
              : done
                ? t('去复核', 'Start review')
                : t('查看记录', 'See decisions')
          }
          onClick={() => (retry ? toggleScene(0) : review(done ? '' : 'closed'))}
        />
      </section>,
    )
  }
  const labels = [t('通过', 'Pass'), t('未通过', 'Fail')]
  const status = (x) =>
    decisions[x.id] === 'pass' ? (
      <span className="rvState good">
        <CircleCheck />
        {labels[0]}
      </span>
    ) : decisions[x.id] === 'fail' ? (
      <span className="rvState bad">
        <CircleX />
        {labels[1]}
      </span>
    ) : records[x.id]?.sent ? <Flag t={t}/> : (
      <span className="rvState">
        <Clock3 />
        {t('待复核', 'Pending')}
      </span>
    )
  const nav = (
    <div className="rvNav">
      <button aria-label={t('上一题', 'Previous case')} disabled={rows.length === 1} onClick={() => next(-1)}>
        <ChevronLeft />
      </button>
      {ix + 1} / {rows.length}
      <button aria-label={t('下一题', 'Next case')} disabled={rows.length === 1} onClick={() => next(1)}>
        <ChevronRight />
      </button>
    </div>
  )
  const queue = (
    <div className="rvQueue">
      {visible.map((x) => (
        <button key={x.id} aria-current={id === x.id ? 'true' : undefined} onClick={() => select(x)}>
          <span>
            <small>{x.id}</small>
            <b>{x.title}</b>
          </span>
          {done ? status(x) : records[x.id]?.sent ? <Flag t={t}/> : <ChevronRight />}
        </button>
      ))}
    </div>
  )
  const page = t('第 ' + c.page + ' 页', 'p. ' + c.page)
  const source = t('2024 年度报告', '2024 Annual Report')
  const proof = (
    <button
      className="vLink rvProof"
      onClick={() => changeView(1)}
      aria-label={t('精读原文', 'Read source') + ' · ' + page}
    >
      <Expand />
      {t('精读原文', 'Read source')}
    </button>
  )
  const restore = (
    <div className="rvMissing">
      <TriangleAlert />
      {t('原文缺失，暂不能裁定。', 'Source unavailable. Decision paused.')}
      <button className="vLink" onClick={() => toggleScene(0)}>
        {t('重新加载', 'Retry')}
      </button>
    </div>
  )
  const keywords = [
    t('子公司的对外收入', 'subsidiaries'),
    t('百万元', 'millions'),
    t('2024 年', '2024'),
    t('附注六', 'Note 6'),
    t('24% 提升至 26%', '24% to 26%'),
    t('为负', 'negative'),
  ]
  const answerKeys = [
    t('仅包含母公司', 'Only the parent company'),
    t('万元', 'ten thousand'),
    t('全年', 'Full year'),
    t('附注六', 'Note 6'),
    t('2 个百分点', '2 percentage points'),
    t('为正', 'positive'),
  ]
  function mark(s, key) {
    if (!key) return s
    const k = s.indexOf(key)
    return k < 0 ? (
      s
    ) : (
      <>
        {s.slice(0, k)}
        <mark>{key}</mark>
        {s.slice(k + key.length)}
      </>
    )
  }
  const book = (
    <div className="rvDoc">
      <div className="vRow">
        <h3>
          <BookOpen />
          {source}
        </h3>
        <small>{page}</small>
      </div>
      {missing ? (
        restore
      ) : (
        <>
          <div className="rvPaper">
            <div className="vRow">
              <small>{t('原文摘录', 'Source excerpt')}</small>
              <small>{c.title}</small>
            </div>
            <strong>{mark(c.ev, keywords[n])}</strong>
            <div className="rvPage">— {c.page} —</div>
          </div>
        </>
      )}
    </div>
  )
  const answer = (
    <div className="rvAnswer">
      <h3>
        <MessageSquareText />
        {t('助手回答', 'Agent answer')}
      </h3>
      <p>{mark(c.ans, answerKeys[n])}</p>
    </div>
  )
  const evidence = (
    <div className="rvEv">
      <div className="vRow">
        <h3>
          <BookOpen />
          {t('参考原文', 'Source text')}
          {!missing && <small>· {page}</small>}
        </h3>
        {!missing && proof}
      </div>
      {missing ? restore : <p>{mark(c.ev, keywords[n])}</p>}
    </div>
  )
  const rule = (
    <div className="rvRule">
      <Scale />
      <div>
        <b>{t('判定标准', 'Rule')}</b>
        {c.rule}
      </div>
    </div>
  )
  const origin = (
    <div className="rvOrig">
      <Clock3 />
      {t('原判待复核', 'Originally pending')}
      {rec.history?.length>0&&<Trail route={{...route,reasons}}/>}
    </div>
  )
  const prompt = (
    <div className="rvQuestion">
      <div className="vRow">
        <div className="rvLine">
          <b>{id}</b>
          {origin}
        </div>
        {nav}
      </div>
      <h2>{c.q}</h2>
    </div>
  )
  const errText = {
    cause: t('请选择问题归因。', 'Select a cause.'),
    verdict: t('请选择人工结论。', 'Choose a verdict.'),
    note: t('请填写裁定理由。', 'Add a reason.'),
    save: t('未能提交，已保留当前选择和理由。', 'Save failed. Your choices and note are preserved.'),
  }
  const form = done ? (
    <div className="rvRecord">
      <div className="vRow">
        <h3>
          <ClipboardCheck />
          {t('人工结论', 'Decision')}
        </h3>
        {status(c)}
      </div>
      {verdict === 'fail' && (
        <b>
          {t('问题归因', 'Cause')} · {reasons[rec.cause]}
        </b>
      )}
      <p>{notes[id]}</p>
      <Button
        variant="outline"
        onClick={() => {
          const list = { ...decisions }
          route.log({kind:'reopen'})
          delete list[id]
          judge(list)
          resetFilters()
          review('', large ? '' : id)
          filterBy(id)
        }}
      >
        <RotateCcw />
        {t('重新复核', 'Reopen')}
      </Button>
    </div>
  ) : (
    <ResolveBox route={route}>
    <div className="rvForm">
      <div className="rvDecision">
        <h3>
          <PenLine />
          {t('人工结论', 'Decision')}
        </h3>
        <Seg
          cls={'rvVerdict ' + verdict}
          items={[
            <>
              <CircleCheck />
              {labels[0]}
            </>,
            <>
              <CircleX />
              {labels[1]}
            </>,
          ]}
          value={verdict === 'pass' ? 0 : verdict === 'fail' ? 1 : -1}
          set={(i) => update({ verdict: i ? 'fail' : 'pass' })}
          label={t('人工结论', 'Decision')}
        />
        {verdict === 'fail' && (
          <div className="rvCause">
            <Choice
              modal={false}
              label={t('问题归因', 'Cause')}
              items={reasons.map((s, i) => [i, s]).slice(1)}
              value={rec.cause || 0}
              onChange={(i) => update({ cause: i })}
            >
              {reasons[rec.cause || 0]}
            </Choice>
          </div>
        )}
      </div>
      <label className="rvNote">
        <span>{t('裁定理由', 'Reason')}</span>
        <textarea
          ref={note}
          value={notes[id] || ''}
          aria-invalid={err === 'note'}
          rows={2}
          placeholder={t('写下支持结论的原文或规则…', 'Cite the source or rule behind your decision…')}
          onChange={(e) => {
            write({ ...notes, [id]: e.target.value })
            error('')
          }}
        />
      </label>
      {err && (
        <div role="alert" className="rvError">
          <TriangleAlert />
          {errText[err]}
        </div>
      )}
      <div className="rvFoot">
        <button className="vLink rvSkip" disabled={rows.length === 1} onClick={() => next(1)}>
          {t('跳过', 'Skip')}
        </button>
        <Button className="rvSave" ref={submit} disabled={missing} onClick={save}>
          {err === 'save'
            ? t('重试提交', 'Retry')
            : rows.length === 1
              ? t('提交结论', 'Submit')
              : t('提交并下一题', 'Submit & next')}
          <ArrowRight />
        </Button>
      </div>
    </div>
    </ResolveBox>
  )
  const queueView = (
    <div className={'rvSplit' + (rows.length > 6 ? ' rvPaged' : '')}>
      <section className="glass rvRail">
        <h2>
          <List />
          {t('复核队列', 'Review queue')}
          <small>{rows.length}</small>
        </h2>
        {queue}
        {pager}
      </section>
      <button className="rvMobile glass vRow" onClick={() => show('queue')}>
        <List />
        {c.title}
        <ChevronDown />
      </button>
      <section className="glass rvMain" key={id}>
        {prompt}
        <div className="rvPair">
          {answer}
          {evidence}
        </div>
        {rule}
        {form}
      </section>
    </div>
  )
  const reader = (
    <div className="rvStudy" key={id}>
      <section className="glass rvMain">
        {prompt}
        {book}
        <div className="rvRules">
          {rule}
          {!missing && (
            <div className="rvRule">
              <ClipboardCheck />
              <div>
                <b>{t('核对重点', 'Check')}</b>
                {hints[n] || c.note}
              </div>
            </div>
          )}
        </div>
      </section>
      <section className="glass rvSide">
        {answer}
        {form}
      </section>
    </div>
  )
  const listView = (
    <section className="glass rvGrid">
      <div className="rvLine rvGridTitle">
        <h2>
          <ClipboardCheck />
          {t('复核列表', 'Review list')}
        </h2>
        <div className="rvLine">
          <small>
            {rows.length} {t('道题', 'cases')}
          </small>
          {pager}
        </div>
      </div>
      <div className="rvTr rvTh">
        <span>{t('题目', 'Case')}</span>
        <span>{t('助手回答', 'Agent answer')}</span>
        <span>{t('核对重点', 'Check')}</span>
        <span>{t('原文', 'Page')}</span>
        <span>{t('状态', 'Status')}</span>
      </div>
      {visible.map((x) => (
        <React.Fragment key={x.id}>
          <button
            className="rvTr rvTrBtn"
            aria-expanded={id === x.id && !collapsed}
            onClick={() => {
              if (id === x.id) fold(!collapsed)
              else select(x)
            }}
          >
            <span>
              <small>{x.id}</small>
              <b>{x.title}</b>
            </span>
            <span>{x.ans}</span>
            <span>{attention[pool.findIndex((row) => row.id === x.id)] || groups[x.group]}</span>
            <span>{missing ? '—' : 'p. ' + x.page}</span>
            {status(x)}
            <ChevronDown />
          </button>
          {id === x.id && !collapsed && (
            <div className="rvOpen">
              <div className="rvDetail">
                <div className="rvLine">
                  {origin}
                  <b>{c.q}</b>
                </div>
                {answer}
                {evidence}
                {rule}
              </div>
              {form}
            </div>
          )}
        </React.Fragment>
      ))}
    </section>
  )
  return shell(
    <>
      {[queueView, reader, listView][v]}
      {popup === 'queue' && (
        <Popup title={t('复核队列', 'Review queue')} close={() => show('')}>
          <div className="rvPickerQueue">
            {queue}
            {pager}
          </div>
        </Popup>
      )}
    </>,
  )
}
