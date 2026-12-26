import { ArrowRight, Calculator } from 'lucide-react'
import { ToggleGroup } from 'radix-ui'
import { useId, useState } from 'react'
import type { OverviewPoint } from '@/api/client'
import { useLiquidSwitch } from './useLiquidSwitch'
import { workspaceText, type WorkspaceLanguage } from './workspaceNavigation'

export type OverviewBasis = 'all' | 'judged'
export type OverviewRange = 6 | 12

export function denominator(point: OverviewPoint, basis: OverviewBasis) {
  const { total, passed, failed } = point.counts
  return basis === 'all' ? total : passed + failed
}

export function rate(point: OverviewPoint, basis: OverviewBasis) {
  const count = denominator(point, basis)
  return count ? point.counts.passed / count * 100 : null
}

export function percentage(value: number | null) {
  return value === null ? '—' : value.toFixed(1) + '%'
}

export function overviewDate(date: string, language: WorkspaceLanguage) {
  return new Intl.DateTimeFormat(language === 'zh' ? 'zh-CN' : 'en', {
    dateStyle: 'medium', timeStyle: 'short',
  }).format(new Date(date))
}

export function pointKey(point: OverviewPoint) {
  return [point.source, point.id, point.variant].join('/')
}

export function OverviewTrend({ point, trend, baseline, range, changeRange, basis, language, showBasis, openResult,
  selection, setSelection }: {
  point: OverviewPoint; trend: OverviewPoint[]; baseline: OverviewPoint | null
  range: OverviewRange; changeRange: (range: OverviewRange) => void
  basis: OverviewBasis; language: WorkspaceLanguage; showBasis: () => void
  openResult: (point: OverviewPoint, focusId: string) => void
  selection: string | undefined; setSelection: (point: string | undefined) => void
}) {
  const t = (zh: string, en: string) => workspaceText(language, zh, en)
  const gradient = useId()
  const [peek, setPeek] = useState<string>()
  const rangeRef = useLiquidSwitch<HTMLDivElement>(range, language)
  const current = rate(point, basis)
  const reference = baseline ? rate(baseline, basis) : null
  const difference = current !== null && reference !== null ? current - reference : null
  const shown = trend.slice(-range)
  const values = shown.map(item => rate(item, basis))
  const x = (index: number) => shown.length === 1 ? 50 : 3 + 94 * index / (shown.length - 1)
  const y = (value: number) => 8 + 84 * (1 - value / 100)
  const pointId = (item: OverviewPoint) => 'overview-point-' + item.id
  const key = selection ?? peek
  const selected = shown.find(item => pointKey(item) === key)
  const segments: Array<Array<[number, number]>> = []
  let segment: Array<[number, number]> = []
  values.forEach((value, index) => {
    if (value === null) {
      if (segment.length) segments.push(segment)
      segment = []
    } else {
      segment.push([x(index), y(value)])
    }
  })
  if (segment.length) segments.push(segment)
  const ticks = [100, 75, 50, 25, 0]
  const title = basis === 'all' ? t('全部题目通过率', 'Pass rate · All questions')
    : t('已判题目通过率', 'Pass rate · Judged questions')
  return <div className="p01-trend">
    <div className="p01-row p01-trend-tools">
      <strong>{title}</strong>
      <button id="p01-basis" type="button" className="p01-basis-trigger" onClick={showBasis}>
        <Calculator aria-hidden="true" />{t('核对口径', 'Check calculation')}
      </button>
      <ToggleGroup.Root ref={rangeRef} type="single" value={String(range)} className="p01-range"
        aria-label={t('趋势范围', 'Trend range')} onValueChange={value => {
          if (value === '6' || value === '12') {
            setSelection(undefined)
            changeRange(value === '6' ? 6 : 12)
          }
        }}>
        <ToggleGroup.Item value="6">{t('近 6 次', 'Last 6')}</ToggleGroup.Item>
        <ToggleGroup.Item value="12">{t('近 12 次', 'Last 12')}</ToggleGroup.Item>
      </ToggleGroup.Root>
    </div>
    <div key={range + ':' + basis} className="p01-trend-body kei-panel-enter">
      <div className="p01-score">
        <strong>{percentage(current)}</strong>
        {current === null && <small>{t('无可计算分母', 'No calculable denominator')}</small>}
        {difference !== null && <b data-decline={difference < 0}>
          {difference > 0 ? '↑ ' : difference < 0 ? '↓ ' : ''}{Math.abs(difference).toFixed(1)}
          {' '}{t('个百分点', 'percentage points')}
        </b>}
        <small>{reference === null ? t('无可比基线', 'No comparable baseline')
          : t('较基线 ', 'Baseline ') + percentage(reference)}</small>
      </div>
      <div className="p01-chart">
        <div className="p01-chart-axis" aria-hidden="true">
          {ticks.map(value => <span key={value} style={{ top: y(value) + '%' }}>{value}%</span>)}
        </div>
        <div className="p01-chart-plot"
          onKeyDown={event => { if (event.key === 'Escape') { setSelection(undefined); setPeek(undefined) } }}>
          <svg aria-hidden="true" viewBox="0 0 100 100" preserveAspectRatio="none">
            <defs>
              <linearGradient id={gradient} x2="0%" y2="100%">
                <stop offset="0%" stopColor="currentColor" stopOpacity=".2" />
                <stop offset="100%" stopColor="currentColor" stopOpacity="0" />
              </linearGradient>
            </defs>
            {ticks.map(value => <line key={value} className="p01-axis-line" x1="0" x2="100"
              y1={y(value)} y2={y(value)} vectorEffect="non-scaling-stroke" />)}
            {reference !== null && <line className="p01-baseline-line" x1="0" x2="100"
              y1={y(reference)} y2={y(reference)} vectorEffect="non-scaling-stroke" />}
            {segments.filter(group => group.length > 1).map(group => {
              const route = group.slice(1).reduce((curve, [right, bottom], index) => {
                const [left, top] = group[index]
                const middle = (left + right) / 2
                return `${curve} C${middle},${top} ${middle},${bottom} ${right},${bottom}`
              }, `${group[0][0]},${group[0][1]}`)
              return <g key={route}>
                <path d={'M' + route + ' L' + group.at(-1)![0] + ',92 L' + group[0][0] + ',92 Z'}
                  fill={'url(#' + gradient + ')'} />
                <path d={'M' + route} className="p01-trend-line" vectorEffect="non-scaling-stroke" />
              </g>
            })}
          </svg>
          {shown.map((item, index) => {
            const id = pointKey(item)
            const value = values[index]
            const label = `${overviewDate(item.recorded_at, language)} · ${item.version ?? item.variant ?? ''}
              · ${value === null ? t('无可计算比率', 'Rate unavailable') : percentage(value)}`
            return <button type="button" className="p01-chart-point" key={id} id={pointId(item)}
              data-missing={value === null} style={{ left: x(index) + '%', top: (value === null ? 100 : y(value)) + '%' }}
              aria-label={label} aria-expanded={selection === id}
              onMouseEnter={() => setPeek(id)} onMouseLeave={() => setPeek(undefined)}
              onFocus={() => setPeek(id)} onBlur={() => setPeek(undefined)}
              onClick={() => setSelection(selection === id ? undefined : id)} />
          })}
        </div>
        <div className="p01-chart-steps" aria-hidden="true">{shown.map((item, index) => <span key={pointKey(item)}
          style={{ left: x(index) + '%' }}>{index + 1}</span>)}</div>
        {(selected || shown.length < range) && <div className="p01-chart-note">
          {selected ? <>
            <span>{overviewDate(selected.recorded_at, language)} · {selected.version ?? selected.variant}
              {' · '}{selected.counts.passed}/{denominator(selected, basis)} · {percentage(rate(selected, basis))}</span>
            {selection && <button type="button" className="p01-link" onClick={() => openResult(selected, pointId(selected))}>
              {t('查看当次明细', 'View result')} <ArrowRight aria-hidden="true" />
            </button>}
          </> : t(`记录条件一致的结果 ${shown.length} 次`, `${shown.length} ${shown.length === 1 ? 'result' : 'results'} in the recorded scope`)}
        </div>}
      </div>
    </div>
  </div>
}
