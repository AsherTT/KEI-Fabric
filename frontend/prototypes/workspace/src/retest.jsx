import {useChecks, Checks, Proof} from './checks'
// P13 — local design study. Every run and decision is scoped to this preview.
import React, { useState, useEffect, useRef } from 'react'
import { buildCases } from './report'
import { Button } from './button'
import { useLiquidSwitch } from './liquid-switch'
import {
  ArrowLeft,
  ArrowRight,
  ArrowUpRight,
  ArrowDownRight,
  ChevronLeft,
  ChevronRight,
  RotateCcw,
  GitCompareArrows,
  GitBranch,
  ShieldCheck,
  ChartNoAxesColumn,
  Flag,
  CircleCheck,
  CircleX,
  BookOpen,
  Clock3,
  Coins,
  ListChecks,
  TriangleAlert,
  FileSearch,
  SlidersHorizontal,
  Check,
  Play,
  Layers,
  Pause,
  Info,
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
export function Retest({ t, pool, Choice, Popup, Empty, via, go, historyState }) {
  const [view, setView] = useState(() =>
    new URLSearchParams(location.search).get('panel') === 'cases' ? 1 : 0,
  )
  const samples=['normal','changed','missing','empty','error','local','short','failed','pending','ready']
  const [scene, setScene] = useState(()=>Math.max(0,samples.indexOf(new URLSearchParams(location.search).get('sample')))),
    [modal, open] = useState('')
  const fromReport = via[0] === 'analysis'
  const { runs, addRuns, active, activate, decisions, save } = historyState
  const [draft, configure] = useState(0)
  const [busy, run] = useState(false),
    [picked, pick] = useState(2),
    [filter, narrow] = useState(0),
    [tab, inspect] = useState(0)
  const [notes, write] = useState({}),
    [error, fail] = useState(false)
  const input = useRef(null)
  const r = runs[active],
    builds = ['C · c17', 'D · d04'],
    build = builds[r.candidate]
  function changeView(i, group = 0) {
    setView(i)
    narrow(group)
    if (location.protocol !== 'file:') {
      const u = new URL(location.href)
      if (i) u.searchParams.set('panel', 'cases')
      else u.searchParams.delete('panel')
      history.replaceState(null, '', u)
    }
    window.scrollTo(0, 0)
  }
  const blocked = scene === 1,
    partial = scene === 2,
    valid = !blocked && !partial && scene!==5
  const risk = r.candidate === 0,
    passed = risk ? 105 : 106
  const g=useChecks({t,scene,risk,open,detail})
  const currentKey = r.code + '/' + scene,
    record = decisions[currentKey],
    note = notes[currentKey] || ''
  const original = buildCases(t, pool, {}, [
    t('报表口径', 'Scope'),
    t('期间与确认', 'Timing'),
    t('财务指标', 'Financials'),
    t('引用与出处', 'Citations'),
  ])
  const verdicts = [
    t('已修复', 'Fixed'),
    t('保持通过', 'Still passing'),
    t('关键退步', 'Critical regression'),
    t('缺回执', 'Missing receipt'),
    t('不可比', 'Unmatched'),
  ]
  const cases = ['FIN-08', 'FIN-32', 'FIN-01', 'FIN-02'].map((id, i) => {
    const source = original.find((x) => x.id === id)
    const status = blocked ? 4 : partial && i === 2 ? 3 : i < 2 ? 0 : i === 2 && risk ? 2 : 1
    const after = [
      t('按客户签收日确认收入。', 'Recognize revenue on receipt.'),
      t('合并时已抵销内部交易。', 'Internal sales are eliminated.'),
      risk ? t('仅母公司收入。', 'Parent company only.') : source.ans,
      source.ans,
    ][i]
    const cause = [
      t('收入确认时点', 'Revenue recognition'),
      t('关联交易抵销', 'Intercompany sales'),
      t('营业收入口径', 'Revenue scope'),
      t('营业收入期间', 'Revenue period'),
    ][i]
    return {
      ...source,
      i,
      cause,
      status,
      after: status === 3 ? '—' : after,
      kind: i < 2 ? t('原错题', 'Original failure') : t('正常对照', 'Control'),
      label: verdicts[status],
    }
  })
  const chosen = cases[picked]
  const status = (x) => {
    const Icon = [CircleCheck, CircleCheck, ArrowDownRight, TriangleAlert, TriangleAlert][x.status]
    return (
      <span className={'rtBadge rt' + x.status}>
        <Icon />
        {x.label}
      </span>
    )
  }
  const title = g.local ? t('两道原错题已修复，整批尚未运行','Both fixes passed. Full run pending.') : blocked
    ? t('资料版本不同，暂停比较', 'Different source versions')
    : partial
      ? t('缺少 FIN-01 的复测回执', 'FIN-01 has no retest receipt')
      : risk
        ? t('两道原错题已修复，一道正常题退步', 'Two fixes and one new regression')
        : t('两道原错题已修复，正常题均通过', 'Both fixes and controls passed')
  const summary = g.local ? t('只复测了 4 道题，请运行整批 120 题。','Only four checks ran. Run all 120 cases.') : blocked
    ? t('请用同一版资料重新复测。', 'Rerun with matching source versions.')
    : partial
      ? t('原错题已通过，对照结果不完整。', 'Both fixes passed. Controls are incomplete.')
      : risk
        ? t('FIN-01 将集团收入答成母公司收入，建议暂缓采用。', 'FIN-01 lost group scope. Hold this version.')
        : t(
            '114 对可比题未见新增退步，另有 6 题待复核。',
            'No regressions in 114 matched cases. Six are pending.',
          )
  function route(i) {
    activate(i)
    setScene(0)
    narrow(0)
    pick(2)
    fail(false)
    open('')
    changeView(0)
  }
  function simulate(i) {
    setScene(i)
    narrow(0)
    pick(2)
    fail(false)
  }
  function setup() {
    configure(r.candidate)
    open('setup')
  }
  function detail(i) {
    pick(i)
    inspect(0)
    open('case')
  }
  useEffect(() => {
    if (!busy) return
    const timer = setTimeout(() => {
      const next = { candidate: draft, code: 'FIN-' + String(25 + runs.length).padStart(3, '0') }
      addRuns((prev) => [...prev, next])
      route(runs.length)
      run(false)
    }, 1250)
    return () => clearTimeout(timer)
  }, [busy])
  const condition = (
    <button className={'rtMatch ' + (!valid ? 'rtWarning' : '')} onClick={() => open('settings')}>
      {valid ? <ShieldCheck /> : <TriangleAlert />}
      {g.local?t('仅 4 题','4 checks only'):blocked
        ? t('条件不同', 'Mismatch')
        : partial
          ? t('缺少回执', 'Partial')
          : t('同条件 · 114 对', 'Matched · 114 pairs')}
      <ChevronRight />
    </button>
  )
  const head = (
    <div className="vRow vHead">
      <h1>{t('问题复测', 'Retest')}</h1>
      <Seg
        cls="rtMode"
        label={t('复测视图', 'Retest view')}
        items={[t('复测概览', 'Overview'), t('逐题对照', 'Cases')]}
        value={view}
        set={changeView}
      />
      <div className="vActions">
        <Choice
          label={t('模拟状态', 'Preview')}
          value={scene}
          items={[
            t('本地模拟', 'Local demo'),
            t('资料变更', 'Source changed'),
            t('回执缺失', 'Missing receipt'),
            t('暂无记录', 'No runs'),
            t('加载失败', 'Load error'),
            t('整批未跑','No full run'),
            t('留出不足','Small holdout'),
            t('验证未达标','Below target'),
            t('关键题待核','Key cases open'),
            t('补核完成','Reviewed'),
          ].map((x, i) => [i, x])}
          onChange={simulate}
          modal={false}
        />
        <Button
          className="rtBack"
          variant="outline"
          onClick={() =>
            fromReport ? go('analysis', 'report') : go('review', via[0] === 'review' ? via[1] : '')
          }
        >
          <ArrowLeft />
          {fromReport ? t('评测报告', 'Report') : t('人工复核', 'Review')}
        </Button>
      </div>
    </div>
  )
  const context = (
    <div className="rtContext">
      <div className="rtVersions">
        <span>{t('原版 B', 'Base B')} · FIN-024</span>
        <ArrowRight />
        <Choice
          label={t('复测记录', 'Retest run')}
          value={active}
          items={runs.map((x, i) => [i, builds[x.candidate] + ' · ' + x.code])}
          onChange={route}
          modal={false}
        />
      </div>
      {condition}
      <Button className="rtRun" variant="outline" onClick={setup}>
        <RotateCcw />
        {t('重新复测', 'Rerun')}
      </Button>
    </div>
  )
  const actionLabel = record
    ? t('查看决定', 'View decision')
    : g.allowed?t('记录决定','Decide'):t('查看暂缓原因','Why hold?')
  const act = () => {
    fail(false)
    open('decision')
  }
  const action = (
    <Button className="rtAct" onClick={act}>
      {actionLabel}
      <ArrowRight />
    </Button>
  )
  const stats = [
    [ListChecks, t('原错题', 'Original failures'), blocked ? '—' : '2 / 2', t('修复', 'fixed')],
    [ShieldCheck, t('正常对照', 'Controls'), g.controls ? (risk ? '1 / 2' : '2 / 2') : '—', t('通过', 'passed')],
    [Layers, t('整批回归', 'Full run'), valid ? passed + ' / 120' : '—', t('通过', 'passed')],
    [
      Flag,
      t('采用决定', 'Decision'),
      record
        ? record.choice
          ? t('采用', 'Adopted')
          : t('暂缓', 'Held')
        : g.label,
      '',
    ],
  ]
  const caseRow = (x) => (
    <button key={x.id} className={'rtItem rt' + x.status} onClick={() => detail(x.i)}>
      <span className="rtId">{x.id}</span>
      <b>{x.cause}</b>
      {status(x)}
      <ChevronRight />
      <span className="rtAnswer">
        <span>B</span>
        {x.ans}
        <ArrowRight />
        <span>{build[0]}</span>
        {x.after}
      </span>
    </button>
  )
  const metrics = (
    <div className="rtMetrics">
      {[
        [Clock3, t('整批耗时', 'Elapsed time'), '154 s', risk ? '147 s' : '151 s'],
        [Coins, t('估算费用', 'Est. cost'), '¥12.80', risk ? '¥11.90' : '¥12.30'],
      ].map(([Icon, caption, a, z]) => (
        <div key={caption}>
          <b>
            <Icon />
            {caption}
          </b>
          <span>
            {a}
            <ArrowRight />
            <strong>{valid ? z : '—'}</strong>
          </span>
        </div>
      ))}
    </div>
  )
  const decide = (
    <section className="glass rtBox rtOutcome">
      <div className="vRow">
        <h2>
          <Flag />
          {t('版本决定', 'Version decision')}
        </h2>
        <small>{r.code}</small>
      </div>
      <h3 className={risk && g.controls ? 'rtRed' : ''}>
        {record
          ? record.choice
            ? t('已记录采用', 'Adoption recorded')
            : t('已记录暂缓', 'Hold recorded')
          : title}
      </h3>
      <p>{record ? record.reason : valid&&!risk&&!g.allowed?g.issues[0][3]:summary}</p>
      <div className="rtContrast">{cases.slice(2).map(caseRow)}</div>
      <div className="rtFoot">
        <button className="vLink rtAllCases" onClick={() => changeView(1)}>
          {t('对照 4 道题', 'Compare 4 cases')}
          <ChevronRight />
        </button>
        {action}
      </div>
    </section>
  )
  const steps = (
    <div className="rtSteps">
      {stats.map(([Icon, name, num, unit], i) => (
        <button
          className={'glass rtStep ' + (i === 1 && risk && g.controls ? 'danger' : '')}
          key={i}
          onClick={() => (i < 2 ? changeView(1, i + 1) : i === 2 ? open('batch') : act())}
        >
          <div>
            <Icon />
            <b>{name}</b>
            <ChevronRight />
          </div>
          <span>
            <strong>{num}</strong>
            <small>{num === '—' ? '' : unit}</small>
          </span>
        </button>
      ))}
      {[0, 1, 2].map((i) => (
        <ArrowRight aria-hidden key={'link' + i} className={'rtBridge bridge' + i} />
      ))}
    </div>
  )
  const table = (
    <section className="glass rtBox rtTable">
      <div className="vRow">
        <h2>
          <GitCompareArrows />
          {t('回答变化', 'Answer changes')}
        </h2>
        <Seg
          cls="rtFilter"
          label={t('筛选结果', 'Filter results')}
          items={[t('全部 4', 'All 4'), t('原错题 2', 'Failures 2'), t('正常对照 2', 'Controls 2')]}
          value={filter}
          set={narrow}
        />
      </div>
      <div className="rtTr rtLabels">
        <span>{t('题目', 'Case')}</span>
        <span>{t('原版回答', 'Original answer')} · B</span>
        <span>
          {t('复测回答', 'New answer')} · {build[0]}
        </span>
        <span>{t('结果', 'Result')}</span>
      </div>
      {cases
        .filter((x) => !filter || (filter === 1 ? x.i < 2 : x.i >= 2))
        .map((x) => (
          <button className={'rtTr rtDiff rt' + x.status} key={x.id} onClick={() => detail(x.i)}>
            <span>
              <b>{x.cause}</b>
              <small>
                {x.id} · {x.kind}
              </small>
            </span>
            <span>
              <i>B</i>
              {x.ans}
            </span>
            <span>
              <i>{build[0]}</i>
              {x.after}
            </span>
            {status(x)}
            <ChevronRight />
          </button>
        ))}
      <div className="rtFoot">
        <button className="vLink rtScope" onClick={() => open('batch')}>
          {t('整批结果', 'Full results')}
          <ChevronRight />
        </button>
        <b>{title}</b>
        {action}
      </div>
    </section>
  )
  const overview = (
    <div className="rtReport">
      <section className="glass rtBox rtOverview">
        <div className="vRow">
          <h2>
            <ChartNoAxesColumn />
            {t('整批结果', 'Full results')}
          </h2>
          <button className="vLink rtScope" onClick={() => open('batch')}>
            {t('统计口径', 'How it counts')}
            <Info />
          </button>
        </div>
        <div className="rtDelta">
          <strong>
            {valid
              ? t(
                  '通过题数净增 ' + (passed - 104) + ' 道',
                  'Net gain of ' + (passed - 104) + (passed === 105 ? ' pass' : ' passes'),
                )
              : t('暂无可比结果', 'No comparable result')}
          </strong>
          <span>
            {t('修复', 'Fixed')} {blocked ? '—' : 2}
          </span>
          <span className={risk && valid ? 'rtRed' : ''}>
            {t('退步', 'Regressed')} {valid ? (risk ? 1 : 0) : '—'}
          </span>
        </div>
        <Bars t={t} valid={valid} passed={passed} build={build} />
        {metrics}
      </section>
      {decide}
    </div>
  )
  const close = () => open('')
  const titles = {
    proof: t('采用依据','Adoption evidence'),
    setup: t('复测设置', 'Retest setup'),
    settings: t('复测条件', 'Conditions'),
    decision: t('版本决定', 'Version decision'),
    batch: t('整批回归', 'Full regression'),
    case: chosen.id + ' · ' + chosen.cause,
  }
  const line = (a, b) => (
    <div key={a} className="rtLine">
      <small>{a}</small>
      <b>{b}</b>
    </div>
  )
  const filters = (
    <>
      {line(t('原运行', 'Original run'), 'B · FIN-024')}
      {line(t('评测集', 'Test set'), t('年度财报问答 v3', 'Annual report Q&A v3'))}
      {line(
        t('资料', 'Source'),
        blocked && modal !== 'setup'
          ? t('年度报告 v1 → v2', 'Annual report v1 → v2')
          : t('2024 年度报告 v1', '2024 annual report v1'),
      )}
      {line(t('规则与初态', 'Rules and state'), t('财报规则 v2 · 同一快照', 'Finance v2 · Same snapshot'))}
      {line(
        t('复测范围', 'Coverage'),
        t('2 道原错题 + 2 道正常题 · 整批 120 题', '2 failures + 2 controls · 120 in total'),
      )}
    </>
  )
  function decideNow(choice) {
    if (!note.trim()) {
      fail(true)
      input.current?.focus()
      return
    }
    if (record || (choice && !g.allowed)) return
    save({ ...decisions, [currentKey]: { choice, reason: note.trim() } })
    close()
  }
  const itemDetail = (
    <>
      <div className="vRow">
        {status(chosen)}
        <small>
          {chosen.kind} · {r.code}
        </small>
      </div>
      <h3>{chosen.q}</h3>
      <Seg
        cls="rtInspect"
        label={t('查看证据', 'Evidence')}
        items={[t('答案对照', 'Answers'), t('执行记录', 'Trace')]}
        value={tab}
        set={inspect}
      />
      {tab === 0 ? (
        <>
          <div className="rtDuo">
            <div>
              <small>B · FIN-024</small>
              <p>{chosen.ans}</p>
            </div>
            <div>
              <small>
                {build} · {r.code}
              </small>
              <p>{chosen.after}</p>
            </div>
          </div>
          <div className="rtSource">
            <h3>
              <BookOpen />
              {t('原版参考原文', 'Original source')} · p. {chosen.page}
            </h3>
            <p>{chosen.ev}</p>
          </div>
          <p>{chosen.rule}</p>
        </>
      ) : (
        <>
          {line(t('原运行', 'Original'), 'FIN-024 / ' + chosen.id)}
          {line(t('复测记录', 'Retest'), r.code + ' / ' + chosen.id)}
          {line(t('原版检索', 'Base retrieval'), 'AR24-P' + chosen.page)}
          {line(
            t('复测检索', 'New retrieval'),
            blocked || chosen.status === 3 ? '—' : 'AR24-P' + chosen.page,
          )}
          {line(
            t('单题耗时', 'Case duration'),
            ['2.40 s', '—', '1.80 s', '—'][picked] +
              ' → ' +
              (blocked || chosen.status === 3 ? '—' : ['2.18 s', '2.06 s', '1.72 s', '1.86 s'][picked]),
          )}
          <p>
            {picked === 1
              ? t(
                  '原版缺少重排和生成回执，无法确认内部原因。',
                  'Original rerank and generation traces are missing.',
                )
              : t(
                  '仅展示样例采集的步骤，未提供的耗时记为未知。',
                  'Only captured steps are shown. Missing times are unknown.',
                )}
          </p>
        </>
      )}
      <div className="rtFoot">
        <button className="vLink" onClick={() => pick((picked + 3) % 4)}>
          <ChevronLeft />
          {t('上一题', 'Previous')}
        </button>
        <small>{picked + 1} / 4</small>
        <button className="vLink" onClick={() => pick((picked + 1) % 4)}>
          {t('下一题', 'Next')}
          <ChevronRight />
        </button>
      </div>
    </>
  )
  const body =
    modal==='proof'? <Proof g={g} Seg={Seg}/> : modal === 'case' ? (
      itemDetail
    ) : modal === 'setup' ? (
      <>
        <div className="rtBuild">
          <h3>{t('选择修复版本', 'Choose a build')}</h3>
          <Seg items={builds} label={t('修复版本', 'Build')} value={draft} set={configure} />
        </div>
        {filters}
        <p>
          {t(
            '仅模拟已在外部修复的构建，原运行和已有决定都保留。',
            'Simulate an externally fixed build. Prior runs and decisions are preserved.',
          )}
        </p>
        <Button
          className="rtStart"
          onClick={() => {
            close()
            run(true)
          }}
        >
          <Play />
          {t('开始模拟复测', 'Start simulated retest')}
        </Button>
      </>
    ) : modal === 'settings' ? (
      <>
        {filters}
        {line(t('修复版本', 'Build'), build + ' · ' + r.code)}
        <p>
          {!valid
            ? summary
            : t(
                '四道重点题已包含在整批中。只改变助手构建。',
                'The four checks are part of the full run. Only the build changes.',
              )}
        </p>
        <Button onClick={setup}>
          <SlidersHorizontal />
          {t('复测设置', 'Retest setup')}
        </Button>
      </>
    ) : modal === 'batch' ? (
      <>
        <Bars t={t} valid={valid} passed={passed} build={build} />
        {line(t('原版通过 / 未通过 / 待复核', 'Base pass / fail / pending'), '104 / 10 / 6')}
        {line(
          t('新版通过 / 未通过 / 待复核', 'New pass / fail / pending'),
          valid ? passed + ' / ' + (114 - passed) + ' / 6' : '—',
        )}
        <p>
          {valid
            ? t(
                '114 对题目均有判定。两次运行中相同的 6 道待复核题不计入变化。',
                '114 pairs have decisions. The same six pending cases are excluded from changes.',
              )
            : summary}
        </p>
        {metrics}
        {cases.slice(0, 2).map(caseRow)}
      </>
    ) : modal === 'decision' ? (
      <>
        {line(t('复测记录', 'Run'), build + ' · ' + r.code)}
        <h3>{title}</h3>
        <Checks g={g} compact/>
        {!g.allowed&&<small className="reason13">{g.issues[0][3]}</small>}
        {record ? (
          <>
            <h3>{record.choice ? t('已记录采用', 'Adoption recorded') : t('已记录暂缓', 'Hold recorded')}</h3>
            <p className="rtReason">{record.reason}</p>
          </>
        ) : (
          <>
            <label>
              {t('决定理由', 'Reason')}
              <textarea
                ref={input}
                rows={3}
                value={note}
                onChange={(e) => {
                  write({ ...notes, [currentKey]: e.target.value })
                  fail(false)
                }}
                aria-invalid={error}
                placeholder={t('说明采用或暂缓的依据…', 'Explain the decision…')}
              />
            </label>
            {error && (
              <p role="alert" className="rtRed">
                {t('请填写决定理由。', 'Enter a reason.')}
              </p>
            )}
            <div className="rtFoot">
              <Button
                variant={!g.allowed ? 'primary' : 'outline'}
                className="rtHold"
                onClick={() => decideNow(false)}
              >
                <Pause />
                {t('暂缓采用', 'Hold')}
              </Button>
              <Button className="rtAdopt" disabled={!g.allowed} onClick={() => decideNow(true)}>
                <Check />
                {t('记录采用', 'Adopt')}
              </Button>
            </div>
          </>
        )}
        <small>
          {t('决定仅在本次预览中保留，不会切换线上版本。', 'Preview only. No live version will change.')}
        </small>
      </>
    ) : null
  return (
    <div className={'v11 rt13 rtMix ' + (view ? 'rtCases' : 'rtHome')}>
      {head}
      {busy ? (
        <section className="glass rtLoading" role="status">
          <RotateCcw />
          {t('正在复测原错题、正常对照和整批题目…', 'Checking fixes, controls and full run…')}
        </section>
      ) : scene === 3 || scene === 4 ? (
        <section className="glass blank">
          <Empty
            icon={scene === 4 ? TriangleAlert : GitBranch}
            title={
              scene === 4 ? t('复测记录加载失败', 'Could not load runs') : t('暂无复测记录', 'No retests yet')
            }
            hint={t('原运行 B · FIN-024 已保留。', 'Original run B · FIN-024 is preserved.')}
            cta={scene === 4 ? t('重新加载', 'Retry') : t('发起复测', 'Start retest')}
            onClick={() => (scene === 4 ? simulate(0) : setup())}
          />
        </section>
      ) : (
        <>
          {context}
          {!valid && (
            <button className="rtAlert" onClick={() => open('settings')}>
              <TriangleAlert />
              {title} · {t('暂停采用', 'Decision paused')}
              <ChevronRight />
            </button>
          )}
          {view ? (
            table
          ) : (
            <>
              {steps}
              <Checks g={g}/>
              {overview}
            </>
          )}
        </>
      )}
      {modal && (
        <Popup title={titles[modal]} close={close} wide={modal === 'case'}>
          <div className="rtDialog">{body}</div>
        </Popup>
      )}
    </div>
  )
}
function Bars({ t, valid, passed, build }) {
  return (
    <div className="rtBars">
      {[104, valid ? passed : null].map((n, i) => (
        <div key={i}>
          <b>{i ? build[0] : 'B'}</b>
          <div>
            <i style={{ width: (n || 0) / 1.2 + '%' }} />
            <i style={{ width: n ? (114 - n) / 1.2 + '%' : 0 }} />
          </div>
          <b title={t('通过题数占全部 120 题的比例', 'Share of all 120 cases passed')}>
            {n ? (n / 1.2).toFixed(1) + '%' : '—'}
          </b>
          <small className="rtCounts">
            {n ? (
              <>
                <span>
                  {t('通过', 'Pass')} {n}
                </span>
                <span>
                  {t('未通过', 'Fail')} {114 - n}
                </span>
                <span>{t('待复核', 'Pending')} 6</span>
              </>
            ) : (
              t('暂无可比结果', 'No comparable result')
            )}
          </small>
        </div>
      ))}
    </div>
  )
}
