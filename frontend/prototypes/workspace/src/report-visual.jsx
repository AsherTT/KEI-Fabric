import React, { useState, useEffect } from 'react'
import {
  ArrowUpRight,
  ArrowRight,
  ChartPie,
  ChartColumn,
  ChevronRight,
  CircleCheck,
  CircleX,
  Clock3,
} from 'lucide-react'

const TAU = Math.PI * 2
const cos = Math.cos,
  sin = Math.sin
const pal = [
  ['#b3ebe0', '#75c7b5', '#3c9985', '#2d8677', '#196359', '#2c927e', '#54b8a6', '#167563', '#104f47'],
  ['#ffb3ae', '#f29288', '#dd625f', '#c14d53', '#9b333a', '#c44b50', '#f7877d', '#b94044', '#872c37'],
  ['#ffe5a6', '#ffd583', '#e9a844', '#db8d27', '#b67721', '#dc973e', '#ffd17b', '#df9632', '#ad6a1c'],
]
const statuses = ['pass', 'fail', 'wait'],
  icons = [CircleCheck, CircleX, Clock3]
const percent = (a, b = 120) => ((100 * a) / b).toFixed(1) + '%'

// Project a circular top, two radial faces, and only the camera-facing outer wall.
// All sectors share the same tilt and radius, angles are proportional to counts.
function sector(start, end, r, y, height, mid, gap) {
  const point = (a, z = 0) => [r * cos(a), y * r * sin(a) + z]
  const curve = (a, b, z = 0, dir = 1) =>
    'A' + r + ' ' + y * r + ' 0 ' + (Math.abs(b - a) > Math.PI ? 1 : 0) + ' ' + dir + ' ' + point(b, z)
  const top = 'M0 0L' + point(start) + curve(start, end) + 'Z'
  let wall = '',
    sides = ''
  for (let n = -1; n <= 1; n++) {
    const a = Math.max(start, n * TAU),
      b = Math.min(end, n * TAU + Math.PI)
    if (a < b) wall += 'M' + point(a) + curve(a, b) + 'L' + point(b, height) + curve(b, a, height, 0) + 'Z'
  }
  for (const a of [start, end])
    if ((a === start ? -1 : 1) * cos(a) > 0)
      sides += 'M0 0L' + point(a) + 'L' + point(a, height) + 'L0 ' + height + 'Z'
  return { wall, top, sides, pos: 'translate(' + gap * cos(mid) + ' ' + gap * y * sin(mid) + ')' }
}
function Surface() {
  return (
    <defs>
      {pal.map((colors, i) => (
        <React.Fragment key={i}>
          <linearGradient id={'top9' + i} x1="0" x2=".7" y1="0" y2="1">
            {[0, 1, 2, 3].map((n, j) => (
              <stop key={n} offset={[0, 0.34, 0.79, 1][j]} stopColor={colors[n]} />
            ))}
          </linearGradient>
          <linearGradient id={'wall9' + i} gradientUnits="userSpaceOnUse" x1="-161" x2="161" y1="0" y2="0">
            {[4, 5, 6, 5, 7, 8].map((n, j) => (
              <stop key={j} offset={[0, 0.07, 0.24, 0.45, 0.8, 1][j]} stopColor={colors[n]} />
            ))}
          </linearGradient>
        </React.Fragment>
      ))}
      <linearGradient id="sheen9" x1="0" x2=".2" y1="0" y2="1">
        <stop stopColor="#fff" stopOpacity=".32" />
        <stop offset=".48" stopColor="#fff" stopOpacity="0" />
        <stop offset="1" stopColor="#102634" stopOpacity=".1" />
      </linearGradient>
      <linearGradient id="edge9" x1=".3" x2=".7" y1="0" y2="1">
        <stop stopColor="white" stopOpacity=".94" />
        <stop offset=".6" stopColor="white" stopOpacity=".18" />
        <stop offset="1" stopColor="white" stopOpacity=".52" />
      </linearGradient>
      <filter id="shade9" x="-40%" y="-70%" width="180%" height="240%">
        <feGaussianBlur stdDeviation="10" />
      </filter>
    </defs>
  )
}
export function SolidPie({ d, hot, hover }) {
  const [progress, set] = useState(() => (matchMedia('(prefers-reduced-motion: reduce)').matches ? 1 : 0))
  useEffect(() => {
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) return
    let id, start
    const tick = (now) => {
      start ??= now
      const f = Math.min(1, (now - start) / 920)
      set(1 - (1 - f) ** 4)
      if (f < 1) id = requestAnimationFrame(tick)
    }
    id = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(id)
  }, [])
  const start = 0.24 + (1 - progress) * 0.78,
    yr = 0.625 + 0.21 * (1 - progress),
    h = 38 * progress + 2
  const total = d.count.reduce((sum, value) => sum + value, 0)
  const a = start + (d.count[2] / total) * TAU,
    b = a + (d.count[1] / total) * TAU
  const angles = [
    [b, start + TAU],
    [a, b],
    [start, a],
  ]
  const front = sector(b, Math.PI, 160, yr, h, 0, 0)
  const green = sector(b, start + TAU, 160, yr, h, (b + start + TAU) / 2, 2 + (1 - progress) * 20)
  return (
    <svg
      className="solid9"
      viewBox="-205 -143 410 316"
      role="group"
      aria-label={d.description || d.t('按评测结果查看', 'Results by status')}
    >
      <Surface />
      <ellipse
        cx="2"
        cy={h + 12}
        rx="154"
        ry={yr * 158}
        fill="#24423f"
        opacity={0.22 * progress}
        filter="url(#shade9)"
      />
      {[0, 2, 1].map((i) => {
        if (!d.count[i]) return null
        const [s, e] = angles[i],
          mid = (s + e) / 2
        const active = hot === i
        const { wall, top, sides, pos } = sector(s, e, 160, yr, h, mid, [2, 12, 7][i] + (1 - progress) * 20)
        return (
          <g key={i} transform={pos}>
            <g
              role="button"
              tabIndex="0"
              className={'solidControl9 hit' + i}
              aria-label={d.labels[i] + ' ' + d.count[i] + ' · ' + percent(d.count[i], total)}
              onPointerEnter={(e) => e.pointerType === 'mouse' && hover(i)}
              onPointerLeave={() => hover(-1)}
              onFocus={() => hover(i)}
              onBlur={() => hover(-1)}
              onClick={() => d.list(i + 1)}
              onKeyDown={(e) => {
                if (['Enter', ' '].includes(e.key)) {
                  e.preventDefault()
                  d.list(i + 1)
                }
              }}
            >
              <path d={top} fill="transparent" pointerEvents="all" />
              <g className={'slice9 s9' + i + (active ? ' lifted' : '')}>
                <path d={sides} fill={pal[i][4]} />
                <path d={wall} fill={'url(#wall9' + i + ')'} />
                <path d={wall} fill="url(#sheen9)" stroke={pal[i][4]} strokeWidth=".6" />
                <path
                  className="top9"
                  d={top}
                  fill={'url(#top9' + i + ')'}
                  stroke="url(#edge9)"
                  strokeLinejoin="round"
                  strokeWidth="2"
                />
              </g>
            </g>
          </g>
        )
      })}
      {/* The near face of the largest slice occludes the radial walls behind it. */}
      {b < Math.PI && (
        <g transform={green.pos}>
          <g
            className={'slice9 s90' + (hot === 0 ? ' lifted' : '')}
            aria-hidden="true"
            onPointerEnter={(e) => e.pointerType === 'mouse' && hover(0)}
            onPointerLeave={() => hover(-1)}
            onClick={() => d.list(1)}
          >
            <clipPath id="front9">
              <path d={front.top} />
            </clipPath>
            <path d={front.wall} fill="url(#wall90)" />
            <path d={front.wall} fill="url(#sheen9)" />
            <path
              clipPath="url(#front9)"
              d={green.top}
              fill="url(#top90)"
              stroke="url(#edge9)"
              strokeWidth="2"
            />
          </g>
        </g>
      )}
    </svg>
  )
}
export function Columns({ d, hot, hover }) {
  return (
    <div className="bars9">
      <div className="axis9">
        {[100, 75, 50, 25, 0].map((n) => (
          <span key={n} style={{ bottom: n + '%' }}>
            <small>{n}%</small>
          </span>
        ))}
      </div>
      {d.groups.map((g, i) => {
        const group = d.rows?.filter((r) => r.group === i),
          n = group?.filter((r) => r.status === 'pass').length
        const rate = d.ratios ? percent(d.ratios[i], 1) : percent(n, group.length)
        return (
          <button
            className={'bar9' + (hot === i ? ' raised' : '')}
            key={i}
            onClick={() => d.list(0, i)}
            onPointerEnter={(e) => e.pointerType === 'mouse' && hover(i)}
            onPointerLeave={() => hover(-1)}
            onFocus={() => hover(i)}
            onBlur={() => hover(-1)}
            aria-label={g + ' · ' + rate + (d.basis?' · '+n+' / '+group.length:'')}
          >
            <div className="barMotion" style={{ height: rate, '--delay': i * 70 + 'ms' }}>
              <div className="prism9">
                <strong>{rate}</strong>
                <i />
                <em />
                <span />
              </div>
            </div>
            <span className="barName">{g}</span>
          </button>
        )
      })}
    </div>
  )
}
export function ChartSwitch({ t, Seg, chart, setChart, hover }) {
  return (
    <Seg
      name="nSeg"
      label={t('图表', 'Chart')}
      value={chart}
      set={(i) => {
        hover(-1)
        setChart(i)
      }}
      items={[
        <>
          <ChartPie />
          {t('饼图', 'Pie')}
        </>,
        <>
          <ChartColumn />
          {t('柱状图', 'Bars')}
        </>,
      ]}
    />
  )
}

function BasisLine({d,Seg}) {
  const {t,list,chart,basis:{decided,setDecided,done,all,count}} = d
  const total = decided ? done.length : all
  return <>
    <div className="toggle9">
      <Seg label={t('统计口径','Denominator')} items={[t('全部 ','All ')+all,t('已判 ','Decided ')+done.length]}
        value={Number(decided)} set={i=>setDecided(i===1)} />
      <button className="nLink" onClick={()=>list(3)}><Clock3/>{t('待复核 ','Pending ')}{count[2]}<ChevronRight/></button>
    </div>
    {chart===1 && <button className="compactRate9" onClick={()=>list(0)}>
      <span>{decided?t('已判题通过率','Decided rate'):t('全部题通过率','Overall rate')}</span>
      <b>{count[0]} / {total} · {percent(count[0],total)}</b><ChevronRight/>
    </button>}
  </>
}
export function Visual({ d, Seg }) {
  const { t, chart, setChart, count } = d
  const [hot, hover] = useState(-1)
  const activeGroup = chart && hot >= 0 ? d.rows.filter((r) => r.group === hot) : null
  const n = activeGroup
    ? activeGroup.filter((r) => r.status === 'pass').length
    : !chart && hot >= 0
      ? count[hot]
      : count[0]
  const total = activeGroup ? activeGroup.length : d.rows.length
  return (
    <section className="glass nPanel nHero visual9">
      <div className="nRow">
        <h2>{chart ? t('分类通过率', 'Pass rate by topic') : t('评测结果', 'Evaluation results')}</h2>
        <ChartSwitch {...{ t, Seg, chart, setChart, hover }} />
      </div>
      <BasisLine d={d} Seg={Seg}/>
      <div className={'stage9 ' + (chart ? 'colView9' : 'pieView9')}>
        {chart ? <Columns {...{ d, hot, hover }} /> : <SolidPie {...{ d, hot, hover }} />}
        <div className={'readout9 n' + statuses[!chart && hot >= 0 ? hot : 0]}>
          <small>
            {activeGroup
              ? d.groups[hot]
              : hot >= 0 && !chart
                ? d.labels[hot]
                : d.basis.decided?t('已判题通过率','Decided pass rate'):t('全部题通过率', 'Overall pass rate')}
          </small>
          <strong>{percent(n, total)}</strong>
          <div>
            {n} / {total} {t('题', 'cases')}
          </div>
          {hot < 0 && d.basis.decided?<span className="decidedNote9">{t('未计入 '+d.basis.count[2]+' 道待复核题',d.basis.count[2]+' pending excluded')}</span>:hot < 0 ? (
            <>
              <b>
                <ArrowUpRight />
                {t('较基线', 'vs. baseline')} +{((count[0] - 96) / 1.2).toFixed(1)} {t('个百分点', 'pp')}
              </b>
            </>
          ) : (
            <span className="chartHint">{t('点击图表查看题目', 'Select to see cases')}</span>
          )}
        </div>
      </div>
      <div className={'nTotals'+(d.basis.decided?' only9':'')}>
        {count.slice(0,d.basis.decided?2:3).map((n, i) => {
          const I = icons[i]
          return (
            <button
              key={i}
              className={'n' + statuses[i] + (!chart && hot === i ? ' active' : '')}
              onClick={() => d.list(i + 1)}
              onPointerEnter={(e) => !chart && e.pointerType === 'mouse' && hover(i)}
              onPointerLeave={() => hover(-1)}
              onFocus={() => !chart && hover(i)}
              onBlur={() => hover(-1)}
            >
              <I />
              {d.labels[i]}
              <strong>{n}</strong>
              <ChevronRight />
            </button>
          )
        })}
      </div>
    </section>
  )
}
