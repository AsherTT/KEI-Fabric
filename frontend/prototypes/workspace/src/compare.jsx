import {auditPairs, PairStrip, Alerts, PairDialog, CompareNote} from './pairs'
// P11 · comparison overview and paired evidence, keeping diagnosis in context.
import { Diagnosis } from './diagnosis'
import React, { useState, useEffect, useRef } from 'react'

import { buildCases } from './report'
import { Button } from './button'
import { Input } from './input'
import { useLiquidSwitch } from './liquid-switch'
import {
  ArrowLeft,
  ArrowRight,
  ArrowUpRight,
  ArrowDownRight,
  ChevronRight,
  ChevronLeft,
  ChartNoAxesColumn,
  Clock3,
  Coins,
  GitCompareArrows,
  ShieldCheck,
  ClipboardList,
  TriangleAlert,
  Check,
  CircleCheck,
  CircleX,
  FileSearch,
  BookOpen,
  Search,
  Scale,
  Layers,
  ScanSearch,
  Info,
  Equal,
  Minus,
  Timer,
  RefreshCw,
} from 'lucide-react'
const fixes = [2, 6, 15, 21, 29, 43, 54, 71, 88, 105]
const icons = [ArrowDownRight, ArrowUpRight, Minus, Check, Clock3]
const tones = ['reg', 'gain', 'same', 'steady', 'hold']
const pct = (n, total = 120) => ((100 * n) / total).toFixed(1) + '%'
const cash = (n) => '¥' + n.toFixed(3)
const num = (r) => +r.id.slice(4)

function Seg({ items, set, value, label }) {
  const ref = useLiquidSwitch(value)
  return (
    <div className="vSeg liquidSwitch" ref={ref} role="group" aria-label={label}>
      {items.map((s, i) => (
        <button key={i} aria-pressed={i === value} onClick={() => set(i)}>
          {s}
        </button>
      ))}
    </div>
  )
}
function data(t, pool, a) {
  const groups = [
    t('报表口径', 'Scope'),
    t('期间与确认', 'Timing'),
    t('财务指标', 'Financials'),
    t('引用与出处', 'Sources'),
  ]
  // Same six pending IDs on both sides. Only pass/fail pairs enter the quality delta.
  return buildCases(t, pool, {}, groups)
    .map((r) => {
      const i = num(r)
      const base =
        r.status === 'wait'
          ? 'wait'
          : (r.status === 'fail' && !r.reg) || fixes.includes(i)
            ? 'fail'
            : 'pass'
      const result = a && (i === 90 || fixes.slice(8).includes(i)) ? 'fail' : r.status
      const k =
        base === 'wait' ? 4 : base === 'pass' ? (result === 'pass' ? 3 : 0) : result === 'pass' ? 1 : 2
      return { ...r, base, result, k, category: groups[r.group] }
    })
    .sort((x, y) => x.k - y.k || num(x) - num(y))
}
function Overview({ d }) {
  const { t, show, a, id, missing, count, pass, time, cost, den } = d
  const per = cost / d.audit.gross,
    old = 11.2 / d.audit.grossBase
  const metrics = [
    [
      ChartNoAxesColumn,
      t('配对通过率', 'Paired pass rate'),
      pct(d.audit.baseline, den),
      pct(pass, den),
      t(
        '+' + (((pass - d.audit.baseline) * 100) / den).toFixed(1) + ' 个百分点',
        '+' + (((pass - d.audit.baseline) * 100) / den).toFixed(1) + ' pp',
      ),
      d.audit.baseline / den,
      pass / den,
    ],
    [
      Clock3,
      t('整批耗时', 'Run time'),
      '183 s',
      time + ' s',
      '−' + (183 - time) + ' s',
      183 / 200,
      time / 200,
    ],
    [
      Coins,
      t('单题通过成本估算', 'Est. cost per pass'),
      cash(old),
      missing ? '—' : cash(per),
      missing ? t('无法比较', 'Unavailable') : '+' + ((per / old - 1) * 100).toFixed(1) + '%',
      old / 0.15,
      missing ? 0 : per / 0.15,
    ],
  ]
  return (
    <div className="vOverview">
      <div className="vHeadline">
        <h2>
          {t(
            count[1] + ' 题改善，' + count[0] + ' 题退步，通过题数净增 ' + (pass - d.audit.baseline) + ' 道',
            'Net gain of ' + (pass - d.audit.baseline) + ' passes, with ' + count[0] + ' regressions',
          )}
        </h2>
        <CompareNote d={d}/>
      </div>
      <PairStrip d={d}/>
      <div className="vMetrics">
        {metrics.map(([I, title, from, to, diff, x, y], j) => (
          <button className="glass vPanel vMetric" key={j} onClick={() => show(j ? 'metrics' : 'rules')}>
            <div className="vRow">
              <h3>
                <I />
                {title}
              </h3>
              <ChevronRight />
            </div>
            <div className="vMetricBody">
              <div>
                <div className="vValue">
                  <strong>{to}</strong>
                </div>
                <span className={'vChip ' + (j === 2 ? 'hold' : 'gain')}>
                  {j === 2 ? missing ? <Info /> : <ArrowUpRight /> : <Check />}
                  {diff}
                </span>
              </div>
              <div className="vMinis" aria-hidden="true">
                {[x, y].map((z, i) => (
                  <div key={i}>
                    <i
                      style={{
                        height: z * 100 + '%',
                        animationDelay: i * 100 + 'ms',
                        visibility: z ? 'visible' : 'hidden',
                      }}
                    />
                  </div>
                ))}
              </div>
            </div>
            <small>
              {t('基线', 'Baseline')} {from}　→　{id} {to}
            </small>
          </button>
        ))}
      </div>
      <div className="vPair">
        <Flow d={d} />
        <Changes d={d} />
      </div>
    </div>
  )
}
function sceneLabel(d){
 return d.scene===5?d.t('另有 2 题未进流带','2 outside flow'):d.t('点击流带查看题目','Select a flow')
}
function Flow({ d }) {
  const { t, count, filter, choose, id, label, pass } = d
  const [hover, highlight] = useState(null)
  const focus = hover ?? (filter === 5 ? 0 : filter)
  // Fixed status order. Each column uses the same scale. Align unchanged streams.
  const scale = 0.64
  const nodes = [d.audit.baseline,d.den-d.audit.baseline,count[4],pass,d.den-pass,count[4]].map((value, i) => {
    const y0 = [16, 169, 290][i % 3],
      x0 = i < 3 ? 10 : 500
    return { i, value, x0, y0, x1: x0 + 10, y1: y0 + value * scale }
  })
  const graph = {
    nodes,
    links: [
      [0, 3, 3],
      [0, 4, 0],
      [1, 3, 1],
      [1, 4, 2],
      [2, 5, 4],
    ].map(([a, b, k]) => {
      const width = count[k] * scale
      const from = nodes[a].y0 + width / 2 + (k === 0 ? count[3] * scale : k === 2 ? count[1] * scale : 0)
      const to = nodes[b].y0 + width / 2 + (k === 1 ? count[3] * scale : k === 2 ? count[0] * scale : 0)
      return { k, width, from, to }
    }),
  }
  const line = ({ from, to }) => 'M20 ' + from + 'C215 ' + from + ' 305 ' + to + ' 500 ' + to
  const labels = [t('通过', 'Passed'), t('失败', 'Failed'), t('待复核', 'Pending')]
  return (
    <section className="glass vPanel vFlow">
      <div className="vRow">
        <h2>
          <GitCompareArrows />
          {t('结果流向', 'Result transitions')}
        </h2>
        <button className="vLink" onClick={() => d.show('rules')}>
          <Info />
          {t('统计口径', 'Scoring')}
        </button>
      </div>
      <div className="vFlowKeys">
        <b>{t('基线版本', 'Baseline')}</b>
        <small>{sceneLabel(d)}</small>
        <b>{id}</b>
      </div>
      <div className="vDiagram slim11">
        <svg
          viewBox="0 0 520 320"
          preserveAspectRatio="none"
          role="img"
          aria-label={t('基线与候选的逐题流向', 'Baseline to candidate transitions')}
        >
          <defs>
            {graph.links.map(({ k }) => (
              <linearGradient key={k} gradientUnits="userSpaceOnUse" x1="20" x2="500" id={'vFlow' + k}>
                <stop stopColor={['#be5765', '#499d8a', '#ad8890', '#9eacd1', '#d6a961'][k]} />
                <stop offset="1" stopColor={['#ba3b51', '#24755e', '#b58f96', '#7589b8', '#d6973a'][k]} />
              </linearGradient>
            ))}
          </defs>
          {[3, 2, 4, 1, 0].map((k) => {
            const link = graph.links.find((x) => x.k === k)
            return (
              <g
                key={k}
                className="hitBand"
                onPointerEnter={() => highlight(k)}
                onPointerLeave={() => highlight(null)}
                onClick={() => choose(k)}
              >
                <path
                  className={'vStream st' + k + (focus === k ? ' selected' : '')}
                  d={line(link)}
                  fill="none"
                  stroke={'url(#vFlow' + k + ')'}
                  strokeWidth={link.width}
                />
                {k < 2 && (
                  <path
                    className={'runningBand ' + tones[k]}
                    d={line(link)}
                    fill="none"
                    stroke={'url(#vFlow' + k + ')'}
                    strokeWidth={focus === k ? 3 : 2}
                  />
                )}
                <path
                  d={line(link)}
                  fill="none"
                  stroke="transparent"
                  strokeWidth={Math.max(24, link.width)}
                >
                  <title>{label[k] + ' ' + count[k]}</title>
                </path>
              </g>
            )
          })}
          {graph.nodes.map((n) => (
            <rect
              key={n.i}
              x={n.x0}
              y={(n.y0 + n.y1) / 2 - Math.max(12, n.y1 - n.y0) / 2}
              width={n.x1 - n.x0}
              height={Math.max(12, n.y1 - n.y0)}
              rx="4"
              fill={['#397d69', '#b7505b', '#bf8b39'][n.i % 3]}
            />
          ))}
        </svg>
        <div className="bandButtons">
          {[0, 1, 2, 4].map((k) => (
            <button
              key={k}
              className={'bandTag tag' + k + ' ' + tones[k]}
              aria-pressed={filter === k}
              onClick={() => choose(k)}
            >
              {label[k]} <b>{count[k]}</b>
            </button>
          ))}
        </div>
        <button className="onStream" onClick={() => choose(3)}>
          {t('两版均通过', 'Both passed')} <b>{count[3]}</b>
        </button>
        {graph.nodes.map((n) => (
          <div
            key={n.i}
            className={'vEndpoint ' + (n.i < 3 ? 'start' : 'vEnd')}
            style={{ top: (n.y0 + n.y1) / 6.4 + '%' }}
          >
            <span>{labels[n.i % 3]}</span>
            <b>{n.value}</b>
          </div>
        ))}
      </div>
    </section>
  )
}
function Changes({ d }) {
  const { t, label, count, filter, rows, inspect, openGroup, id } = d
  const k = filter === 5 ? 0 : filter,
    I = icons[k]
  const group = rows.filter((r) => r.k === k)
  return (
    <section className="glass vPanel vRisk" id="selection11">
      <div className="vRow">
        <h2 className={tones[k]}>
          <I />
          {label[k]} · {count[k]}
        </h2>
        <button className="vLink" onClick={() => openGroup(k)}>
          {t('逐题核对', 'Review cases')}
          <ChevronRight />
        </button>
      </div>
      <p>
        {
          [
            t('基线通过，' + id + ' 未通过。', 'Passed on baseline, failed on ' + id + '.'),
            t('基线未通过，' + id + ' 通过。', 'Failed on baseline, passed on ' + id + '.'),
            t('两个版本均未通过。', 'Failed on both versions.'),
            t('两个版本均通过。', 'Passed on both versions.'),
            t('等待人工复核，未计入配对变化。', 'Pending review. Excluded from paired results.'),
          ][k]
        }
      </p>
      {k===0&&<Alerts d={d}/>}
      <div className="changeCases11 vFade"  key={k}>
        {group.slice(0, 2).map((r) => (
          <button className={'vIssue ' + tones[k]} key={r.id} onClick={() => inspect(r)}>
            <i>
              <I />
            </i>
            <span>
              <b>
                {r.title}
                <small>{r.id}</small>
                {d.audit.critical.includes(r)&&r.k===0&&<small className="flag11">{t('关键','Key')}</small>}
              </b>
              <span>{k === 0 && !d.a ? r.note : r.q}</span>
            </span>
            <ChevronRight />
          </button>
        ))}
      </div>
      <div className="vRow foot11">
        <small>{group.length > 2 ? t('显示前 2 题', 'First 2 shown') : t('已显示全部', 'All shown')}</small>
        <button className="vLink" onClick={() => openGroup(5)}>
          {(d.scene===5?t('查看流向明细 · '+rows.length+' 题',rows.length+' flow cases'):t('查看全部 120 题','All 120 cases'))}
          <ArrowRight />
        </button>
      </div>
    </section>
  )
}
function note(d, r) {
  const { t, a } = d
  if (r.k === 4) return t('待人工复核，未计入配对变化。', 'Pending review. Excluded from the paired delta.')
  if (a) return t('版本 A 只有模拟判定，未提供回答原文。', 'Only simulated verdicts are available for A.')
  if (r.k === 1)
    return t(
      '本次回答与原文一致。基线未通过，缺少当时的回答。',
      'The candidate matched the source. The original failed answer is unavailable.',
    )
  return r.note
}
function Status({ t, status }) {
  const I = status === 'pass' ? CircleCheck : status === 'fail' ? CircleX : Clock3
  return (
    <span className={'vStatus ' + status}>
      <I />
      {status === 'pass'
        ? t('通过', 'Passed')
        : status === 'fail'
          ? t('未通过', 'Failed')
          : t('待复核', 'Pending')}
    </span>
  )
}
function States({ d, r }) {
  return (
    <div className="vStates">
      <div>
        <small>{d.t('基线', 'Baseline')}</small>
        <Status t={d.t} status={r.base} />
      </div>
      <ArrowRight />
      <div>
        <small>{d.id}</small>
        <Status t={d.t} status={r.result} />
      </div>
    </div>
  )
}
function Pager({ d }) {
  const { t, filtered, selected, step } = d
  return (
    <div className="vPager">
      <button
        aria-label={t('上一题', 'Previous case')}
        disabled={filtered.length < 2}
        onClick={() => step(-1)}
      >
        <ChevronLeft />
      </button>
      <small>
        {filtered.indexOf(selected) + 1} / {filtered.length}
      </small>
      <button aria-label={t('下一题', 'Next case')} disabled={filtered.length < 2} onClick={() => step(1)}>
        <ChevronRight />
      </button>
    </div>
  )
}
function Evidence({ d, r }) {
  const { t, a, id } = d
  return (
    <div className="vEvidence vFade" key={r.id}>
      <div className="vRow">
        <small>
          {r.id}　/　{r.category}
        </small>
        <span className={'vChip ' + tones[r.k]}>{d.label[r.k]}</span>
      </div>
      <h2>{r.q}</h2>
      <div className="vSideBySide">
        {[r.base, r.result].map((x, i) => (
          <div key={i}>
            <div className="vRow">
              <b>{i ? id : t('基线', 'Baseline')}</b>
              <Status t={t} status={x} />
            </div>
            <p>{i && !a ? r.ans : t('未留存回答原文', 'Answer unavailable')}</p>
          </div>
        ))}
      </div>
      <div className="vFinding">
        <b>
          <BookOpen />
          {t('年报原文 · 第 ' + r.page + ' 页', 'Annual report · p.' + r.page)}
        </b>
        <p>
          <mark>{r.ev}</mark>
        </p>
      </div>
      <div>
        <small>{t('判定规则', 'Rule')}</small>
        <p>{r.rule}</p>
      </div>
      <p className="vNote">{note(d, r)}</p>
      <div className="vRow vBottom">
        {d.parallel ? <small>{r.category}</small> : <Pager d={d} />}
        {!a && r.result === 'fail' ? (
          <Button onClick={() => (d.pick(r.id), d.go('analysis', 'diagnosis/' + r.id + '/compare'))}>
            <ScanSearch />
            {t('定位问题', 'Diagnose')}
          </Button>
        ) : (
          <button className="vLink" onClick={() => d.show('rules')}>
            {t('核对比较条件', 'Check conditions')}
            <ChevronRight />
          </button>
        )}
      </div>
    </div>
  )
}
function Cases({ d }) {
  const { t, filter, choose, filtered, selected, pick, label, count, word, search } = d
  const start = Math.floor(filtered.indexOf(selected) / 6) * 6
  return (
    <div className="vCasePage">
      <div className="vRow vFilters">
        <Seg
          items={[...label, t('全部', 'All')].map((s, j) => s + ' ' + (count[j] ?? d.rows.length))}
          value={filter}
          set={choose}
          label={t('筛选题目', 'Filter cases')}
        />
        <div className="vNarrow">
          <d.Choice
            label={t('筛选题目', 'Filter cases')}
            items={[...label, t('全部', 'All')].map((s, i) => [i, s + ' ' + (count[i] ?? d.rows.length)])}
            value={filter}
            onChange={choose}
            modal={false}
          />
        </div>
        <label className="vSearch">
          <Search />
          <Input
            type="search"
            value={word}
            onChange={(e) => search(e.target.value)}
            placeholder={t('搜索题号或关键词', 'Search cases or IDs')}
            aria-label={t('搜索题目', 'Search cases')}
          />
        </label>
      </div>
      {filtered.length > 0 && filtered.length <= 3 ? (
        <div className={'few11 few' + filtered.length}>
          {filtered.map((r) => (
            <section key={r.id} className="glass vPanel vReader">
              <Evidence r={r} d={{ ...d, parallel: true }} />
            </section>
          ))}
        </div>
      ) : filtered.length ? (
        <div className="vPair">
          <section className="glass vPanel vCases">
            <div className="vRow">
              <h2>
                <ClipboardList />
                {t('题目差异', 'Case changes')}
              </h2>
              <small>
                {filtered.length} {t('题', 'cases')}
              </small>
            </div>
            {filtered.slice(start, start + 6).map((r) => (
              <button
                className={'vCase ' + tones[r.k]}
                key={r.id}
                aria-pressed={r.id === selected.id}
                onClick={() => {
                  pick(r.id)
                  if (innerWidth <= 820)
                    document.querySelector('.vEvidence').scrollIntoView({ block: 'start' })
                }}
              >
                <div>
                  <small>{r.id}</small>
                  <b>{r.title}</b>
                </div>
                <span>
                  <Status t={t} status={r.base} />
                  <ArrowRight />
                  <Status t={t} status={r.result} />
                </span>
                <ChevronRight />
              </button>
            ))}
            {filtered.length > 6 && (
              <div className="vRow vBottom">
                <small>
                  {start + 1}–{Math.min(start + 6, filtered.length)} / {filtered.length}
                </small>
                <div className="vPager">
                  <button
                    disabled={!start}
                    aria-label={t('上一页', 'Previous page')}
                    onClick={() => pick(filtered[start - 6].id)}
                  >
                    <ChevronLeft />
                  </button>
                  <button
                    aria-label={t('下一页', 'Next page')}
                    disabled={start + 6 >= filtered.length}
                    onClick={() => pick(filtered[start + 6].id)}
                  >
                    <ChevronRight />
                  </button>
                </div>
              </div>
            )}
          </section>
          <section className="glass vPanel vReader">
            <Evidence d={d} r={selected} />
          </section>
        </div>
      ) : (
        <section className="glass vEmpty">
          <FileSearch />
          <h2>{t('没有匹配题目', 'No matching cases')}</h2>
          <Button variant="outline" onClick={() => choose(5)}>
            {t('清除筛选', 'Clear filters')}
          </Button>
        </section>
      )}
    </div>
  )
}

function Facts({ d, rules }) {
  const { t, id, a, pass, missing, blocked } = d
  const list = rules
    ? [
        [t('运行', 'Run'), 'FIN-022', a ? 'FIN-023' : 'FIN-024'],
        [t('评测集', 'Set'), t('年度财报问答 v3', 'Annual Q&A v3')],
        [t('资料', 'Source'), t('2024 年度报告', 'Annual report 2024')],
        [t('评分规则', 'Rules'), 'v2', blocked ? 'v3' : 'v2'],
        [t('初始状态', 'Initial state'), d.scene===5?t('1 题快照不同','1 snapshot mismatch'):t('同一快照', 'Same snapshot')],
        [t('各自已判', 'Decided per run'), d.audit.all.filter(r=>r.base!=='wait').length+' / 120',d.audit.all.filter(r=>r.result!=='wait').length+' / 120'],
        [t('有效配对','Valid pairs'),d.den+' / '+d.audit.all.length],
        ...(d.scene===5?[[t('未配对','Unmatched'),t('1 题缺少基线编号','1 missing baseline ID')]]:[]),
        [t('全部题目通过率', 'All cases'), pct(d.audit.grossBase), pct(d.audit.gross)],
        [t('配对通过率', 'Paired rate'), blocked ? '—' : pct(d.audit.baseline,d.den), blocked ? '—' : pct(pass,d.den)],
      ]
    : [
        [t('运行耗时', 'Run time'), '183 s', d.time + ' s'],
        [t('重试次数', 'Retries'), '5', missing ? '—' : a ? '4' : '2'],
        [t('模型用量', 'Tokens'), '84,000', missing ? '—' : a ? '95,000' : '92,000'],
        [t('计量覆盖', 'Metered'), '120 / 120', missing ? '118 / 120' : '120 / 120'],
        [t('整批估费', 'Run estimate'), '¥11.20', missing ? '—' : '¥' + d.cost.toFixed(2)],
        [t('通过题数', 'Passed'), d.audit.grossBase, d.audit.gross],
        [t('每通过一题估费', 'Cost per pass'), cash(11.2 / d.audit.grossBase), missing ? '—' : cash(d.cost / d.audit.gross)],
      ]
  return (
    <div className="vFacts">
      <div className="vData">
        <small>{t('对比项', 'Measure')}</small>
        <b>{t('基线', 'Baseline')}</b>
        <b>{id}</b>
      </div>
      {list.map(([n, b, c]) => (
        <div key={n} className="vData">
          <small>{n}</small>
          <span>{b}</span>
          <span>{c ?? b}</span>
        </div>
      ))}
      <p>
        {rules
          ? blocked
            ? t(
                '评分规则已变化，需用同一规则重新判定后再比较。',
                'Rescore both runs with one rule set before comparing.',
              )
            : t(
                '120 题中有 6 题在两版均待复核，占 5%。仅统计同题、同条件且双方都已判定的 ' + d.den + ' 对。',
                'Six of 120 (5%) are pending in both runs. Matched rates use '+d.den+' comparable cases decided in both.',
              )
          : missing
            ? t(
                '2 题缺少计量回执，未上报的费用不能当成零。',
                'Two metering receipts are missing. Unreported cost is unknown.',
              )
            : t(
                '整批被测方费用包含失败和重试，除以通过题数。估费使用模拟价格，不含评分费用。',
                'Run cost includes failures and retries, divided by passes. Estimates exclude grading.',
              )}
      </p>
      <small>
        {t(
          '本地模拟 · 逐题配对、重试和用量为补充样例。每版仅一次运行，无法判断稳定性。',
          'Local demo. Pairing, retries and usage are illustrative. One run per version cannot establish stability.',
        )}
      </small>
    </div>
  )
}
export function Compare({ t, go, pool, Choice, Popup, Empty, fromComparison, detail }) {
  const [v, V] = useState(fromComparison ? 1 : 0)
  const [a, setA] = useState(false),
    [scene, state] = useState(new URLSearchParams(location.search).get('sample')==='gaps'?5:0),
    [modal, show] = useState(detail === 'cost' ? 'metrics' : ''),
    [active, pick] = useState(fromComparison ? location.hash.split('/')[2] : 'FIN-08'),
    [filter, F] = useState(5),
    [word, search] = useState('')
  useEffect(() => {
    if (detail === 'cost') show('metrics')
  }, [detail])
  const blocked = scene === 1,
    missing = scene === 2
  const audit=auditPairs(data(t,pool,a),scene)
  const rows = audit.rows,
    count = tones.map((_, k) => rows.filter((x) => x.k === k).length),
    pass = count[3] + count[1]
  const label = [
    t('退步', 'Regressed'),
    t('改善', 'Fixed'),
    t('持续未通过', 'Still failing'),
    t('两版均通过', 'Both passed'),
    t('待复核', 'Pending'),
  ]
  const id = a ? t('版本 A', 'Version A') : t('版本 B', 'Version B')
  const filtered = rows.filter(
    (r) =>
      (filter === 5 || r.k === filter) &&
      [r.id, r.title, r.q, a ? '' : r.ans].join(' ').toLowerCase().includes(word.trim().toLowerCase()),
  )
  const selected = filtered.find((r) => r.id === active) || filtered[0] || rows[0]
  const step = (n) =>
    pick(filtered[(filtered.indexOf(selected) + n + filtered.length) % filtered.length].id)
  const choose = (i) => {
    F(i)
    search('')
    pick((rows.find((r) => r.k === i) || rows[0]).id)
  }
  const openGroup = (k) => {
    choose(k)
    V(1)
    scrollTo(0, 0)
  }
  const inspect = (r) => {
    F(r.k)
    search('')
    pick(r.id)
    V(1)
    scrollTo(0, 0)
  }
  const change = (i) => {
    if (i === v) return
    V(i)
    scrollTo(0, 0)
  }
  const diagnose = (pg, route) => {
    if (route === 'report') return go('analysis', 'compare')
    if (route.startsWith('diagnosis/')) go('analysis', route + '/compare')
  }
  if (fromComparison)
    return <Diagnosis t={t} rows={rows} go={diagnose} Choice={Choice} Popup={Popup} Empty={Empty} />
  const d = {
    v,
    t,
    go,
    Choice,
    a,
    id,
    scene,
    blocked,
    missing,
    rows,
    audit,den:audit.valid.length,
    count,
    pass,
    time: a ? 169 : 154,
    cost: a ? 13.5 : 12.8,
    label,
    filtered,
    selected,
    pick,
    filter,
    word,
    search,
    show,
    step,
    choose,
    openGroup,
    inspect,
  }
  const Body = v === 0 ? Overview : Cases
  return (
    <div className="v11 vCombined">
      <div className="vRow vHead">
        <h1>{t('版本比较', 'Compare runs')}</h1>
        {(scene < 3 || scene===5) && !blocked && (
          <div className="nav11">
            <Seg
              items={[t('比较概览', 'Overview'), t('逐题差异', 'Case changes')]}
              value={v}
              set={change}
              label={t('比较视图', 'Compare view')}
            />
          </div>
        )}
        <div className="vActions">
          <Choice
            label={t('模拟状态', 'Example')}
            items={[
              t('本地模拟', 'Local demo'),
              t('评分规则变化', 'Rules changed'),
              t('计量缺失', 'Partial metering'),
              t('暂无版本', 'No runs'),
              t('加载失败', 'Load error'),
              t('配对缺口','Pairing gaps'),
            ].map((s, i) => [i, s])}
            value={scene}
            onChange={v=>{state(v);F(5);V(0);pick('FIN-08');search('')}}
            modal={false}
          />
          <Button variant="outline" onClick={() => go('analysis', 'report')}>
            <ArrowLeft />
            {t('评测报告', 'Report')}
          </Button>
        </div>
      </div>
      {(scene < 3 || scene===5) ? (
        <>
          <div className="vRow vContext">
            <div className="vVersions">
              <b>{t('基线', 'Baseline')} · FIN-022</b>
              <ArrowRight />
              <Choice
                label={t('候选版本', 'Candidate')}
                items={[
                  [0, t('版本 B', 'Version B') + ' · FIN-024'],
                  [1, t('版本 A', 'Version A') + ' · FIN-023'],
                ]}
                value={+a}
                onChange={(x) => {
                  setA(!!x)
                  pick('FIN-08')
                  F(5)
                  search('')
                }}
                modal={false}
              />
            </div>
            <button className={'vCheck ' + (blocked ? 'reg' : scene===5?'hold':'gain')} onClick={() => show('rules')}>
              {blocked ? <TriangleAlert /> : <ShieldCheck />}
              {blocked ? t('条件不一致', 'Different rules') : (scene===5?t('配对有缺口','Pairing gaps'):t('核对条件','Conditions'))}
              <ChevronRight />
            </button>
            <button className="vLink usage11" onClick={() => show('metrics')}>
              <Coins />
              {t('成本明细', 'Cost details')}
            </button>
          </div>
          {missing && (
            <button className="vWarn" onClick={() => show('metrics')}>
              <TriangleAlert />
              {t(
                '2 题缺少计量回执，费用和用量暂不比较。',
                'Two metering receipts are missing. Cost and usage comparisons are unavailable.',
              )}
              <ChevronRight />
            </button>
          )}
          {blocked ? (
            <section className="glass vEmpty">
              <Scale />
              <h2>{t('评分规则变化，无法比较提升', 'Different scoring rules')}</h2>
              <p>
                {t(
                  '基线按 v2 判定，候选按 v3 判定。请用同一规则重判两次运行。',
                  'Baseline used v2, candidate used v3. Rescore both with the same rules.',
                )}
              </p>
              <div className="vActions">
                <Button variant="outline" onClick={() => show('rules')}>
                  {t('查看条件', 'Conditions')}
                </Button>
                <Button onClick={() => state(0)}>{t('返回同条件样例', 'Matched example')}</Button>
              </div>
            </section>
          ) : (
            <div className="vFade" key={v + '-' + scene + '-' + a}>
              <Body d={d} />
            </div>
          )}
        </>
      ) : (
        <section className="glass blank">
          <Empty
            title={
              scene === 3
                ? t('暂无可比较的版本', 'No versions to compare')
                : t('未能加载版本', 'Could not load runs')
            }
            hint={
              scene === 3
                ? t('需要同一套题的两次运行。', 'Two runs on the same set are needed.')
                : t('请重试。', 'Try again.')
            }
            cta={scene === 3 ? t('查看示例', 'Open demo') : t('重试', 'Retry')}
            onClick={() => state(0)}
          />
        </section>
      )}
      {modal.startsWith('audit:')?<PairDialog d={d} Popup={Popup} active={modal.slice(6)}/>:modal && (
        <Popup
          close={() => show('')}
          wide
          title={modal === 'rules' ? t('比较条件', 'Conditions') : t('用量与费用', 'Usage and cost')}
        >
          <div className="v11 vModal">
            <Facts d={d} rules={modal === 'rules'} />
            {modal==='rules'&&<button className="vLink verifyPairs11" onClick={()=>show('audit:'+(blocked?'different':'valid'))}>{t('逐题核对配对范围','Check pair eligibility')}<ChevronRight/></button>}
          </div>
        </Popup>
      )}
    </div>
  )
}
