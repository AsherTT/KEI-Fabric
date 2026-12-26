import { useId, useState, type CSSProperties, type KeyboardEvent } from 'react'
import {
  ArrowDownRight, ArrowRight, BookOpen, ChevronRight, Clock, Coins, GitCompareArrows,
  Info, ListChecks, Repeat2, ShieldCheck, TriangleAlert,
} from 'lucide-react'
import { useLocation, useNavigate, useSearchParams } from 'react-router'
import { getAnalysisComparison, getDiagnosisRun, overviewReviewResultKey, readProjectRunEvidence, type AnalysisComparison,
  type AnalysisComparisonRef, type AnalysisComparisonSource, type ProjectRunEvidence } from '@/api/client'
import { Choice } from '@/components/ui/choice'
import { analysisComparisonHref, comparisonDiagnosisHref, comparisonsHref, humanReviewHref, problemRetestHref } from './analysisRoutes'
import { AnalysisBack, AnalysisLink, AnalysisMismatch, AnalysisPager, AnalysisResult, AnalysisSearch, EvidenceFocus,
  statusText, useAnalysis, useAnalysisRead, type AnalysisCopy } from './AnalysisUI'
import { flowStates, pairStates, pairStats, rate, type PairStatus } from './analysisStats'
import { ReportQuestions } from './AnalysisReports'
import { RunSegments } from './ProjectRunBoard'
import { Modal } from './shared'

type ComparedVariant = AnalysisComparison['candidate']
type ComparedCase = ComparedVariant['cases'][number]
type ComparedRound = ComparedCase['rounds'][number]
type QuestionPair = AnalysisComparison['pairs'][number]
type EvidenceLocation = { caseId: string; round: number; check: ComparedRound['checks'][number] }
const evidenceKeys = ['evidence_case', 'evidence_round', 'evidence_check'] as const

function pairText(state: PairStatus, t: AnalysisCopy) {
  const labels = {
    effective: ['有效配对', 'Valid pairs'], pending: ['同条件待复核', 'Comparable, pending'], unpaired: ['未配对', 'Unpaired'],
    different: ['条件不同', 'Different conditions'], missing: ['缺测', 'Not measured'], unverified: ['证据不足', 'Insufficient evidence'],
  } as const
  return t(labels[state][0], labels[state][1])
}

function percent(value: number | null) { return value === null ? '—' : `${value.toFixed(1)}%` }

function flowLabel(from: QuestionPair['baseline_result'], to: QuestionPair['candidate_result'], t: AnalysisCopy) {
  if (from === 'failed' && to === 'passed') return t('改善', 'Improved')
  if (from === 'passed' && to === 'failed') return t('退步', 'Regressed')
  if (from === 'passed' && to === 'passed') return t('两版均通过', 'Both passed')
  if (from === 'failed' && to === 'failed') return t('持续未通过', 'Both failed')
  if (from && to) return `${statusText(from, t)} → ${statusText(to, t)}`
  return t('无有效流向', 'No valid transition')
}

function ComparisonFlows({ stats, active, select }: {
  stats: ReturnType<typeof pairStats>; active: string; select: (flow: string) => void
}) {
  const { t } = useAnalysis()
  const gid = useId().replace(/:/g, '')
  if (!stats.flows.length) return <div className="analysis-flow-empty">
    <GitCompareArrows aria-hidden="true" />
    <p>{t('没有可核对的结果流向。', 'No verified result transitions.')}</p>
  </div>
  const total = stats.left.reduce((sum, count) => sum + count, 0)
  const unit = 150 / total
  // Leave room for wrapped endpoint labels even when adjacent nodes have zero weight.
  const base = (counts: number[]) => counts.map((_, i) => 20 + i * 40 + unit * counts.slice(0, i).reduce((a, b) => a + b, 0))
  const left = base(stats.left)
  const right = base(stats.right)
  const offsetLeft = [...left]
  const offsetRight = [...right]
  function accept(event: KeyboardEvent<SVGPathElement>, key: string) {
    if (event.key !== 'Enter' && event.key !== ' ') return
    event.preventDefault()
    select(key)
  }
  function endpoints(side: 'left' | 'right', counts: number[], positions: number[]) {
    return <div className="analysis-flow-endpoints" data-side={side}>
      {flowStates.map((status, i) => <span key={status} className="analysis-flow-endpoint" data-result={status}
        style={{ top: positions[i] + counts[i] * unit / 2 }}>
        {status === 'pending' ? t('待复核', 'Pending') : statusText(status, t)} <strong>{counts[i]}</strong>
      </span>)}
    </div>
  }
  const gradientFor = (key: string) => {
    if (key === 'passed:passed') return `url(#${gid}-pass)`
    if (key === 'failed:passed') return `url(#${gid}-imp)`
    if (key === 'passed:failed') return `url(#${gid}-reg)`
    if (key === 'failed:failed') return `url(#${gid}-fail)`
    return `url(#${gid}-wait)`
  }
  const ribbons = stats.flows.map(flow => {
    const width = flow.cases.length * unit
    const a = offsetLeft[flow.i] + width / 2
    const b = offsetRight[flow.j] + width / 2
    offsetLeft[flow.i] += width
    offsetRight[flow.j] += width
    const key = `${flow.from}:${flow.to}`
    return { flow, width, d: `M 7 ${a} C 82 ${a}, 158 ${b}, 233 ${b}`, key }
  })
  return <div className="analysis-flow">
    <div className="analysis-flow-diagram" role="group" aria-label={t('按题配对的结果流向', 'Question-level paired transitions')}>
      {endpoints('left', stats.left, left)}
      <svg viewBox="0 0 240 270" preserveAspectRatio="none">
        <defs>
          <linearGradient id={`${gid}-pass`} gradientUnits="userSpaceOnUse" x1="7" y1="0" x2="233" y2="0">
            <stop offset="0%" stopColor="#9acabf" /><stop offset="100%" stopColor="#5aa492" />
          </linearGradient>
          <linearGradient id={`${gid}-imp`} gradientUnits="userSpaceOnUse" x1="7" y1="0" x2="233" y2="0">
            <stop offset="0%" stopColor="#ce7f89" /><stop offset="100%" stopColor="#358d78" />
          </linearGradient>
          <linearGradient id={`${gid}-reg`} gradientUnits="userSpaceOnUse" x1="7" y1="0" x2="233" y2="0">
            <stop offset="0%" stopColor="#6eb4a4" /><stop offset="100%" stopColor="#c4505f" />
          </linearGradient>
          <linearGradient id={`${gid}-fail`} gradientUnits="userSpaceOnUse" x1="7" y1="0" x2="233" y2="0">
            <stop offset="0%" stopColor="#cf8e96" /><stop offset="100%" stopColor="#b96d78" />
          </linearGradient>
          <linearGradient id={`${gid}-wait`} gradientUnits="userSpaceOnUse" x1="7" y1="0" x2="233" y2="0">
            <stop offset="0%" stopColor="#dec18a" /><stop offset="100%" stopColor="#c8a05a" />
          </linearGradient>
        </defs>
        {ribbons.map(({ flow, width, d, key }) => (
          <path key={key} role="button" tabIndex={0} fill="none" data-flow={key} aria-pressed={active === key}
            aria-label={`${flowLabel(flow.from, flow.to, t)} ${flow.cases.length}`}
            stroke={gradientFor(key)}
            strokeWidth={width} d={d}
            onClick={() => select(key)} onKeyDown={event => accept(event, key)} />
        ))}
        {ribbons.filter(item => item.key === 'passed:failed' || item.key === 'failed:passed').map(({ width, d, key }) => (
          <path key={key + '-dash'} className="analysis-flow-dash" data-flow-accent={key}
            fill="none" pointerEvents="none" strokeWidth={Math.min(Math.max(width * 0.16, 2), 4)} d={d} />
        ))}
        {flowStates.map((status, i) => <g key={status} data-result={status}>
          <rect x="0" y={left[i]} width="7" height={stats.left[i] * unit} rx="3" />
          <rect x="233" y={right[i]} width="7" height={stats.right[i] * unit} rx="3" />
        </g>)}
      </svg>
      {endpoints('right', stats.right, right)}
    </div>
    <div className="analysis-legend">
      {stats.flows.map(flow => {
        const key = `${flow.from}:${flow.to}`
        return <button className="analysis-pill analysis-flow-pill" data-flow-kind={key} key={key} type="button"
          aria-pressed={active === key}
          onClick={() => select(key)}>{flowLabel(flow.from, flow.to, t)} {flow.cases.length}</button>
      })}
    </div>
  </div>
}

function comparisonStatus(record: ComparedCase): 'passed' | 'failed' | 'pending' | 'missing' | 'unverified' {
  if (!record.rounds.some(round => round.run_id && round.run_sha256)) return 'missing'
  if (record.rounds.length !== 1) return 'unverified'
  return record.rounds[0].status
}

function comparisonReference(data: AnalysisComparison, caseId: string, side: AnalysisComparisonRef['side'], round: number) {
  return { id: data.id, digest: data.sha256, candidate: data.candidate.id, case: caseId, side, round }
}

function caseDiagnosis(project: string, data: AnalysisComparison, record: ComparedCase, side: AnalysisComparisonRef['side'], round: ComparedRound) {
  if (!round.run_id || !round.run_sha256) return
  return comparisonDiagnosisHref(project, round.run_id, round.run_sha256, comparisonReference(data, record.case_id, side, round.number))
}

function ComparedCitation({ citation, pages }: {
  citation: NonNullable<NonNullable<ProjectRunEvidence['answer']>['citation']>
  pages: ProjectRunEvidence['references']
}) {
  const { t } = useAnalysis()
  const page = pages.find(item => item.source_id === citation.source_id &&
    item.version_id === citation.version_id && item.page === citation.page)
  const label = `${citation.source_id} · ${citation.version_id} · ${t('第', 'p. ')}${citation.page}${t('页', '')}`
  return page ? <details><summary><BookOpen aria-hidden="true" />{label}</summary><blockquote>{page.text}</blockquote></details>
    : <p>{label} · {t('未留存此页原文', 'No retained excerpt for this page')}</p>
}

function ComparedEvidence({ data, record, side, round }: {
  data: AnalysisComparison; record: ComparedCase; side: AnalysisComparisonRef['side']; round: ComparedRound
}) {
  const { t, project } = useAnalysis()
  const reference = comparisonReference(data, record.case_id, side, round.number)
  const result = useAnalysisRead(['compared-evidence', reference, round.run_id, round.run_sha256], async signal => {
    if (!round.run_id || !round.run_sha256) throw new AnalysisMismatch()
    const actual = await getDiagnosisRun(project, round.run_id, round.run_sha256, undefined, undefined, reference, signal)
    const { evidence, comparison_round: bound } = actual
    if (evidence.id !== round.run_id || evidence.run_sha256 !== round.run_sha256 || evidence.case_id !== record.case_id ||
      bound?.number !== round.number || bound.run_id !== round.run_id || bound.run_sha256 !== round.run_sha256 ||
      (record.source?.kind === 'batch' && (evidence.assessment_id !== record.source.assessment_id ||
        evidence.batch_id !== record.source.batch_id || evidence.round !== round.trial_number))) throw new AnalysisMismatch()
    if (evidence.attempt == null) return { evidence, delivery: evidence }
    if (evidence.attempt !== evidence.attempts?.at(-1)) throw new AnalysisMismatch()

    // The attempt contains the model output. The run record attributes the published answer and its citation.
    const delivery = await readProjectRunEvidence(project, round.run_id, signal)
    if (delivery.id !== evidence.id || delivery.run_sha256 !== evidence.run_sha256 || delivery.case_id !== evidence.case_id ||
      delivery.assessment_id !== evidence.assessment_id || delivery.delivered_output !== evidence.delivered_output) {
      throw new AnalysisMismatch()
    }
    return { evidence, delivery }
  })
  return <AnalysisResult result={result}>{({ evidence, delivery }) => {
    const delivered = delivery.answer?.text ?? (delivery.origin === 'product_execution' ? delivery.delivered_output : null)
    const model = evidence.attempt == null ? null : evidence.answer
    const showModel = model && (!model.step_id || model.step_id !== delivery.answer?.step_id)
    const modelHeading = evidence.status === 'succeeded'
      ? t('模型输出（交付关系未证实）', 'Model output (delivery link unverified)')
      : t('未交付的模型输出', 'Undelivered model output')
    return <div className="analysis-compared-answer">
      {delivered ? <section aria-label={t('实际交付答复', 'Delivered answer')}>
        <h5>{t('实际交付答复', 'Delivered answer')}</h5><p>{delivered}</p>
        {delivery.answer?.citation ? <ComparedCitation citation={delivery.answer.citation} pages={delivery.references} />
          : <p>{t('没有已核实的交付引用', 'No verified delivery citation')}</p>}
      </section> : <p>{t('未留存实际交付', 'No recorded delivery')}</p>}
      {!delivered && evidence.attempt == null && delivery.delivered_output &&
        <p>{t('运行留存摘要', 'Recorded run summary')} · {delivery.delivered_output}</p>}
      {showModel && <section aria-label={modelHeading}>
        <h5>{modelHeading}</h5><p>{model.text}</p>
        {model.citation && <ComparedCitation citation={model.citation} pages={evidence.references} />}
      </section>}
    </div>
  }}</AnalysisResult>
}

function ComparisonSide({ data, side, record, evidence }: {
  data: AnalysisComparison; side: AnalysisComparisonRef['side']; record: ComparedCase; evidence?: EvidenceLocation
}) {
  const { project, t } = useAnalysis()
  const [expanded, setExpanded] = useState(false)
  const single = record.rounds.length === 1 ? record.rounds[0] : undefined
  return <section className="analysis-compared-side" aria-label={side === 'baseline' ? t('基线', 'Baseline') : t('候选', 'Candidate')}>
    <header><h4>{data[side].id}</h4><span data-result={comparisonStatus(record)}>
      {record.source ? statusText(comparisonStatus(record), t) : pairText('unpaired', t)}</span></header>
    <p>{data[side].agent_version_id ?? '—'} · {data[side].standard.version}</p>
    {single?.run_id && single.run_sha256 && <button type="button" className="analysis-link" aria-expanded={expanded}
      onClick={() => setExpanded(value => !value)}>{t('核对该侧原答', 'Read this side’s answer')}</button>}
    {expanded && single && <ComparedEvidence data={data} record={record} side={side} round={single} />}
    <ul>{record.rounds.map(round => {
      const href = caseDiagnosis(project, data, record, side, round)
      const variant = data[side].id
      const located = evidence?.caseId === record.case_id && evidence.round === round.number ? evidence.check : undefined
      const checkId = `comparison-check-${side}-${record.case_id}-${round.number}`
      return <li key={round.number}>
        {located && <section id={checkId} tabIndex={-1} className="analysis-notice">
          <EvidenceFocus id={checkId} />
          <strong>{t('轮次', 'Round')} {round.number} · {located.id} · {statusText(located.status, t)}</strong>
          <p>{located.reason}</p>
        </section>}
        <div className="analysis-actions">
          {href ? <AnalysisLink href={href} anchor={`compare-diagnosis-${side}-${record.case_id}-${round.number}`}>
            {single ? t('定位问题', 'Open diagnosis') : `${t('打开本轮', 'Open round')} ${round.number}`} <ArrowRight aria-hidden="true" />
          </AnalysisLink> : <span>{t('轮次', 'Round')} {round.number} · {record.source
            ? t('没有可回读的运行', 'No retained run') : t('未提供同题来源', 'No matching question source')}</span>}
          {round.run_id && round.result_scorer && <AnalysisLink href={humanReviewHref(project, {
            result: overviewReviewResultKey({ source: 'comparison', id: data.id, sha256: data.sha256, variant }),
            case_id: record.case_id, round: round.number, run_id: round.run_id,
          })} anchor={`compare-review-${side}-${record.case_id}-${round.number}`}>{t('人工复核', 'Human review')}</AnalysisLink>}
          {round.run_id && side === 'candidate' && <AnalysisLink href={problemRetestHref(project, {
            source: 'comparison', source_id: data.id, source_sha: data.sha256, variant, case_id: record.case_id, round: round.number,
          })} anchor={`compare-retest-${record.case_id}-${round.number}`}>{t('问题复测', 'Retest')}</AnalysisLink>}
        </div>
      </li>
    })}</ul>
  </section>
}

function ComparisonQuestions({ data, visible, evidence }: {
  data: AnalysisComparison; visible: QuestionPair[]; evidence?: EvidenceLocation
}) {
  const { t } = useAnalysis()
  return <div className="analysis-compare-questions">{visible.map(pair => {
    const baseline = data.baseline.cases.find(record => record.case_id === pair.case_id)
    const candidate = data.candidate.cases.find(record => record.case_id === pair.case_id)
    if (!baseline || !candidate) throw new AnalysisMismatch()
    return <article className="analysis-card analysis-compare-question" key={pair.case_id}>
      <header><h3>{pair.case_id}</h3><span>{pair.state === 'effective' ? flowLabel(pair.baseline_result, pair.candidate_result, t)
        : pairText(pair.state, t)}</span>{pair.critical && <span className="analysis-pill">{t('关键题', 'Critical')}</span>}</header>
      <div className="analysis-compare-sides">
        <ComparisonSide data={data} side="baseline" record={baseline} />
        <ComparisonSide data={data} side="candidate" record={candidate} evidence={evidence} />
      </div>
      {pair.differences.length > 0 && <details><summary>{t('查看逐题条件', 'Check question conditions')}</summary>
        <ul>{pair.differences.map((item, index) => <li key={index}>{item.field} · {item.disposition} · {item.reason}</li>)}</ul>
      </details>}
    </article>
  })}</div>
}

function FeeRows({ data }: { data: AnalysisComparison }) {
  const { t } = useAnalysis()
  return <div className="analysis-compare-sides">{[data.baseline, data.candidate].map(side => <section key={side.id}>
    <h3>{side.id}</h3>
    <p>{side.fee_state === 'known' ? t('已记录费用', 'Recorded fees') : side.fee_state === 'partial'
      ? t('部分费用缺记录', 'Fees partially available') : t('费用未知', 'Fees unknown')}</p>
    <ul>{side.fees.map((fee, index) => <li key={index}>{fee.scope} · {fee.currency} {' '}
      {fee.amount_micros === null ? t('未知', 'Unknown') : (fee.amount_micros / 1_000_000).toFixed(6)} · {' '}
      {fee.kind === 'actual' ? t('实记', 'Recorded') : t('估算', 'Estimated')} · {fee.source} · {fee.price_version ?? '—'}</li>)}</ul>
  </section>)}</div>
}

function Observations({ data }: { data: AnalysisComparison }) {
  const { t } = useAnalysis()
  return <div className="analysis-compare-sides">{(['baseline', 'candidate'] as const).map(position => {
    const side = data[position]
    const rounds = data[`${position}_rounds`]
    const independent = rounds.filter(round => round.independent).length
    return <section key={side.id}><h3>{side.id}</h3><dl>
      <dt>{t('计划轮次', 'Planned rounds')}</dt><dd>{rounds.length}</dd>
      <dt>{t('可验的执行轮次', 'Verified executed rounds')}</dt><dd>{rounds.filter(round => round.executed).length}</dd>
      <dt>{t('已判轮次', 'Decided rounds')}</dt><dd>{rounds.filter(round => round.judged).length}</dd>
      <dt>{t('受控轮次', 'Controlled rounds')}</dt><dd>{rounds.filter(round => round.cohort === 'controlled').length}</dd>
      <dt>{t('独立普通有效轮', 'Valid independent ordinary rounds')}</dt>
      <dd>{independent}{rounds.some(round => round.cohort === 'unknown') && ` · ${t('部分轮次归属未知', 'Some cohort memberships are unknown')}`}</dd>
    </dl></section>
  })}</div>
}

export function AnalysisComparisonPage({ id, candidate, digest }: { id: string; candidate: string; digest: string }) {
  const { project } = useAnalysis()
  const [params] = useSearchParams()
  const source = { report: params.get('from_report') ?? undefined, run: params.get('from_run') ?? undefined,
    sourceDigest: params.get('source_digest') ?? undefined }
  const result = useAnalysisRead(['comparison', id, candidate, digest, source], async signal => {
    const data = await getAnalysisComparison(project, id, digest, candidate, signal, source)
    if (data.id !== id || data.candidate.id !== candidate || data.sha256 !== digest) throw new AnalysisMismatch()
    return data
  })
  return <AnalysisResult result={result}>{data => <ComparisonBody data={data} source={source} />}</AnalysisResult>
}

function ComparisonBody({ data, source }: { data: AnalysisComparison; source: AnalysisComparisonSource }) {
  const { t, project } = useAnalysis()
  const [params, setParams] = useSearchParams()
  const navigate = useNavigate()
  const { state } = useLocation()
  const [dialog, setDialog] = useState<'conditions' | 'fees' | 'stability'>()
  const scope = params.get('report')
  const stats = pairStats(data.pairs)
  const comparable = stats.effective.length > 0
  const noPair = t('暂无可比较的已判题', 'No comparable judged questions')
  const gaps = pairStates.filter(state => state !== 'effective' && stats.groups.has(state))
  const view = params.get('view') === 'questions' ? 'questions' : 'overview'
  const filter = params.get('status') ?? 'all'
  const search = params.get('q') ?? ''
  const visible = stats.pairs.filter(pair => pair.case_id.toLowerCase().includes(search.toLowerCase()) && (
    filter === 'all' || filter === pair.state || filter === `${pair.baseline_result}:${pair.candidate_result}` &&
    (pair.state === 'effective' || pair.state === 'pending') ||
    filter === 'critical' && pair.critical && pair.state !== 'effective'
  ))
  const [evidenceCase, evidenceRound, evidenceCheck] = evidenceKeys.map(key => params.get(key))
  const requestedEvidence = evidenceKeys.some(key => params.has(key))
  const exactCases = data.candidate.cases.filter(record => record.case_id === evidenceCase)
  const rounds = exactCases.length === 1 ? exactCases[0].rounds.filter(round => String(round.number) === evidenceRound) : []
  const checks = rounds.length === 1 ? rounds[0].checks.filter(check => check.id === evidenceCheck) : []
  const exactIndex = checks.length === 1 && data.pairs.filter(pair => pair.case_id === evidenceCase).length === 1
    ? visible.findIndex(pair => pair.case_id === evidenceCase) : -1
  const evidence = exactIndex >= 0 ? { caseId: visible[exactIndex].case_id, round: rounds[0].number, check: checks[0] } : undefined
  const page = evidence ? Math.floor(exactIndex / 8) + 1
    : Math.min(Math.max(1, Math.ceil(visible.length / 8)), Math.max(1, Number(params.get('page')) || 1))
  function update(values: Record<string, string | null>) {
    const next = new URLSearchParams(params)
    evidenceKeys.forEach(key => next.delete(key))
    for (const [key, value] of Object.entries(values)) {
      if (value === null) next.delete(key)
      else next.set(key, value)
    }
    setParams(next, { replace: true, preventScrollReset: true, state })
  }
  function filterBy(state: string) { update({ view: 'questions', status: state, page: null, q: null }) }
  const comparisonLink = (side?: AnalysisComparisonRef['side']) =>
    analysisComparisonHref(project, data.id, data.candidate.id, data.sha256, source, side)
  const query = new URLSearchParams()
  if (source.report) query.set('report', source.report)
  if (source.run) query.set('run', source.run)
  if (source.sourceDigest) query.set('source_digest', source.sourceDigest)
  const directory = comparisonsHref(project) + (query.size ? '?' + query : '')
  const reportScope = scope === 'baseline' || scope === 'candidate' ? scope : undefined
  const baselineRate = rate(stats.baseline, stats.effective.length)
  const candidateRate = rate(stats.candidate, stats.effective.length)
  const baseMs = data.baseline.known_elapsed_ms
  const candMs = data.candidate.known_elapsed_ms
  const maxMs = Math.max(baseMs ?? 0, candMs ?? 0, 1)
  const hasDiffConditions = (stats.groups.get('different')?.length ?? 0) > 0
  const visiblePairStates = pairStates.filter(
    item => item === 'effective' || item === 'pending' || item === 'unpaired' || item === 'different' ||
      (stats.groups.get(item)?.length ?? 0) > 0,
  )
  const filterItems = [
    ['all', t('全部题目', 'All questions')] as const,
    ...pairStates.map(item => [item, `${pairText(item, t)} ${stats.groups.get(item)?.length ?? 0}`] as const),
    ...stats.flows.map(flow => [`${flow.from}:${flow.to}`, `${flowLabel(flow.from, flow.to, t)} ${flow.cases.length}`] as const),
    ['critical', t('关键题待核对', 'Critical cases needing review')] as const,
  ]
  const baseCost = data.baseline.fees.reduce((sum, fee) => sum + (fee.amount_micros ?? 0), 0)
  const candCost = data.candidate.fees.reduce((sum, fee) => sum + (fee.amount_micros ?? 0), 0)
  const hasKnownCost = data.baseline.fee_state !== 'unknown' || data.candidate.fee_state !== 'unknown'
  const maxCost = Math.max(baseCost, candCost, 1)
  const durationDelta = baseMs !== null && candMs !== null ? (candMs - baseMs) / 1000 : null
  const criticalRegressions = stats.regressions.filter(row => row.critical).length
  const criticalGaps = stats.pairs.filter(pair => pair.critical && ['missing', 'unpaired'].includes(pair.state)).length
  return <>
    <div className="analysis-title analysis-head-inline">
      <div className="analysis-title-lead">
        <h1>{reportScope ? t('评测报告', 'Evaluation report') : t('版本比较', 'Compare versions')}</h1>
        {!reportScope && <RunSegments items={[["overview", t('比较概览', 'Comparison overview')], ["questions", t('逐题差异', 'Question differences')]]}
          label={t('比较视图', 'Comparison view')} selected={view} onChange={value => update({ view: value })} />}
      </div>
      <div className="analysis-actions">
        <AnalysisBack className="analysis-btn-outline" fallback={reportScope ? comparisonLink() : directory} label={t('返回来源', 'Back to source')} />
      </div>
    </div>
    <div className="analysis-meta analysis-meta-comparison">
      <div className="analysis-version-pair">
        <strong>{t('基线', 'Baseline')} · {data.baseline.id}</strong>
        <ArrowRight aria-hidden="true" />
        <Choice
          label={t('候选版本', 'Candidate version')}
          items={data.candidates.map(item => [item, item] as const)}
          value={data.candidate.id}
          onChange={candidate => {
            const next = new URLSearchParams(params)
            next.delete('page')
            evidenceKeys.forEach(key => next.delete(key))
            void navigate(analysisComparisonHref(project, data.id, candidate, data.sha256) + '?' + next, { state })
          }}
        />
      </div>
      {!reportScope && <>
        <button type="button" className={'analysis-cond-pill' + (hasDiffConditions ? ' is-warn' : '')} onClick={() => setDialog('conditions')}>
          <ShieldCheck aria-hidden="true" />{t('核对条件', 'Check conditions')}<ChevronRight aria-hidden="true" />
        </button>
        <div className="analysis-context-links">
          <AnalysisLink href={comparisonLink('baseline')} anchor="comparison-report-left" className="analysis-context-link">
            {t('基线侧报告', 'Baseline report')}
          </AnalysisLink>
          <AnalysisLink href={comparisonLink('candidate')} anchor="comparison-report-right" className="analysis-context-link">
            {t('候选侧报告', 'Candidate report')}
          </AnalysisLink>
        </div>
        <button type="button" className="analysis-link analysis-fee-trigger" onClick={() => setDialog('fees')}>
          <Coins aria-hidden="true" />{t('费用明细', 'Fee details')}
        </button>
      </>}
    </div>
    {!reportScope && <div className="analysis-comparison-summary analysis-headline-row">
      <strong className="analysis-headline-text">
        {comparable ? <>{stats.improvement.length} {t('题改善', 'improved')} · {stats.regressions.length} {t('题退步', 'regressed')}
          {' · '}{t('通过数净变动', 'Net change')} {(stats.net ?? 0) > 0 ? '+' : ''}{stats.net}</> : noPair}
      </strong>
      <button className="analysis-link analysis-stability-link" type="button" onClick={() => setDialog('stability')}>
        <Repeat2 aria-hidden="true" />{t('轮次证据 · 稳定性未知', 'Round evidence · stability unknown')}<ChevronRight aria-hidden="true" />
      </button>
    </div>}
    {reportScope ? <>
      <p className="analysis-notice">{t('范围采用冻结比较的一侧。题目联合判定以该侧所选标准为准。',
        'This report uses one frozen comparison side and its selected standard for question verdicts.')}</p>
      <AnalysisLink href={comparisonLink()} anchor="report-to-comparison">{t('返回版本比较', 'Back to comparison')}</AnalysisLink>
      <ReportQuestions rows={data[reportScope].cases.map(record => ({ id: record.case_id, status: comparisonStatus(record),
        controlled: data[`${reportScope}_rounds`].filter(round => round.case_id === record.case_id).every(round => round.cohort === 'controlled'),
        href: record.rounds.length === 1 ? caseDiagnosis(project, data, record, reportScope, record.rounds[0]) : undefined,
        rounds: record.rounds.length > 1 ? record.rounds.map(round => `${t('轮次', 'Round')} ${round.number} · ` +
          (round.run_id ? statusText(round.status, t) : statusText('missing', t))) : undefined }))}
        comparison={{ side: reportScope, baseline: data.baseline.id, candidate: data.candidate.id,
          baselineVersion: data.baseline.standard.version, href: comparisonLink(), stats }} />
    </> : <>
      <div className="analysis-comparison-counts" role="group" aria-label={t('配对统计', 'Pair counts')}
        style={{ '--count-cols': visiblePairStates.length } as CSSProperties}>
        {visiblePairStates.map(item => <button type="button" key={item} data-pair-state={item} onClick={() => filterBy(item)}>
          <span>{pairText(item, t)}</span>
          <strong>{stats.groups.get(item)?.length ?? 0}{item === 'effective' ? ` / ${stats.pairs.length}` : ''}</strong>
          <ChevronRight aria-hidden="true" />
        </button>)}
      </div>
      {view === 'overview' ? <div key="overview" className="analysis-stack kei-panel-enter">
        <div className="analysis-metrics">
          <button type="button" className="analysis-card analysis-kpi-card" onClick={() => filterBy('effective')}>
            <div className="analysis-kpi-top">
              <h2><ListChecks aria-hidden="true" />{t('有效配对通过率', 'Valid paired pass rate')}</h2>
              <ChevronRight aria-hidden="true" className="analysis-kpi-arrow" />
            </div>
            <div className="analysis-kpi-body">
              <div className="analysis-kpi-copy">
                {stats.difference === null ? <>
                  <strong className="analysis-kpi-empty">{noPair}</strong>
                </> : <>
                  <strong className="analysis-kpi-value">{percent(candidateRate)}</strong>
                  <span className={'analysis-delta-badge' + (stats.difference < 0 ? ' is-down' : '')}>
                    {stats.difference > 0 ? '+' : ''}{stats.difference.toFixed(1)} {t('个百分点', 'pp')}
                  </span>
                </>}
              </div>
              {baselineRate !== null && candidateRate !== null && <div className="analysis-minis" aria-hidden="true">
                <span className="analysis-mini-bar is-base" style={{ '--bar-h': `${Math.max(18, Math.round(baselineRate))}%` } as CSSProperties} />
                <span className={'analysis-mini-bar ' + (stats.difference !== null && stats.difference < 0 ? 'is-down' : 'is-up')}
                  style={{ '--bar-h': `${Math.max(18, Math.round(candidateRate))}%` } as CSSProperties} />
              </div>}
            </div>
            <small className="analysis-kpi-foot">
              {stats.difference === null
                ? (gaps.map(item => `${pairText(item, t)} ${stats.groups.get(item)?.length}`).join(' · ') ||
                  t('此比较没有题目。', 'This comparison has no questions.'))
                : `${t('基线', 'Base')} ${percent(baselineRate)} → ${data.candidate.id} ${percent(candidateRate)}`}
            </small>
          </button>
          <button type="button" className="analysis-card analysis-kpi-card" onClick={() => setDialog('conditions')}>
            <div className="analysis-kpi-top">
              <h2><Clock aria-hidden="true" />{t('已记录题目耗时', 'Recorded question duration')}</h2>
              <ChevronRight aria-hidden="true" className="analysis-kpi-arrow" />
            </div>
            <div className="analysis-kpi-body">
              <div className="analysis-kpi-copy">
                {baseMs !== null || candMs !== null ? <>
                  <strong className="analysis-kpi-value">
                    {candMs === null ? '—' : `${(candMs / 1000).toFixed(2)}s`}
                  </strong>
                  {durationDelta !== null && <span className={'analysis-delta-badge' + (durationDelta > 0 ? ' is-down' : '')}>
                    {durationDelta > 0 ? '+' : ''}{durationDelta.toFixed(2)} s
                  </span>}
                </> : <strong className="analysis-kpi-empty">{t('暂无耗时记录', 'No timing recorded')}</strong>}
              </div>
              {(baseMs !== null || candMs !== null) && <div className="analysis-minis" aria-hidden="true">
                <span className="analysis-mini-bar is-base"
                  style={{ '--bar-h': `${baseMs === null ? 16 : Math.max(18, Math.round((baseMs / maxMs) * 100))}%` } as CSSProperties} />
                <span className={'analysis-mini-bar ' + (baseMs !== null && candMs !== null && candMs > baseMs ? 'is-down' : 'is-up')}
                  style={{ '--bar-h': `${candMs === null ? 16 : Math.max(18, Math.round((candMs / maxMs) * 100))}%` } as CSSProperties} />
              </div>}
            </div>
            <small className="analysis-kpi-foot">
              {baseMs !== null || candMs !== null
                ? `${t('基线', 'Base')} ${baseMs === null ? '—' : `${(baseMs / 1000).toFixed(2)}s`} → ${data.candidate.id} ${candMs === null ? '—' : `${(candMs / 1000).toFixed(2)}s`}`
                : `${data.baseline.id} ${data.baseline.timed_cases}/${data.baseline.cases.length} · ${data.candidate.id} ${data.candidate.timed_cases}/${data.candidate.cases.length}`}
            </small>
          </button>
          <button type="button" className="analysis-card analysis-kpi-card" onClick={() => setDialog('fees')}>
            <div className="analysis-kpi-top">
              <h2><Coins aria-hidden="true" />{t('费用口径', 'Fee basis')}</h2>
              <ChevronRight aria-hidden="true" className="analysis-kpi-arrow" />
            </div>
            <div className="analysis-kpi-body">
              <div className="analysis-kpi-copy">
                <strong className={hasKnownCost ? 'analysis-kpi-value' : 'analysis-kpi-empty'}>
                  {data.candidate.fee_state === 'known' ? t('已记录费用', 'Recorded fees')
                    : data.candidate.fee_state === 'partial' ? t('部分费用可用', 'Partial fees') : t('费用未知', 'Fees unknown')}
                </strong>
                <span className="analysis-delta-badge is-neutral">
                  {t('按版本核对明细', 'Inspect by version')}
                </span>
              </div>
              {hasKnownCost && <div className="analysis-minis" aria-hidden="true">
                <span className="analysis-mini-bar is-base"
                  style={{ '--bar-h': `${Math.max(18, Math.round((baseCost / maxCost) * 100))}%` } as CSSProperties} />
                <span className="analysis-mini-bar is-gold"
                  style={{ '--bar-h': `${Math.max(18, Math.round((candCost / maxCost) * 100))}%` } as CSSProperties} />
              </div>}
            </div>
            <small className="analysis-kpi-foot">
              {t('按版本查看已记录费用及其来源', 'Review recorded fees and sources by version')}
            </small>
          </button>
        </div>
        <div className="analysis-overview-grid analysis-compare-grid">
          <section className="analysis-card analysis-flow-card">
            <header>
              <h2><GitCompareArrows aria-hidden="true" />{t('结果流向', 'Result transitions')}</h2>
              <button type="button" className="analysis-link" onClick={() => setDialog('conditions')}>
                <Info aria-hidden="true" />{t('统计口径', 'How it counts')}
              </button>
            </header>
            <div className="analysis-flow-sub">
              <span>{t('基线版本', 'Baseline')} · {data.baseline.id}</span>
              <span>{t('点击流带查看题目', 'Click any band to inspect')}</span>
              <span>{data.candidate.id}</span>
            </div>
            <ComparisonFlows stats={stats} active={filter} select={filterBy} />
          </section>
          <section className="analysis-card analysis-risk-card">
            <header>
              <h2 className={stats.regressions.length ? 'is-danger-head' : ''}>
                <ArrowDownRight aria-hidden="true" />
                {comparable ? `${t('退步', 'Regressions')} · ${stats.regressions.length}` : t('关键缺口', 'Critical gaps')}
              </h2>
              {comparable && <button type="button" className="analysis-link"
                onClick={() => filterBy('passed:failed')}>{t('逐题核对', 'Review cases')}<ChevronRight aria-hidden="true" /></button>}
            </header>
            <p className="analysis-risk-sub">
              {comparable
                ? t('原版通过、候选未通过的题目优先定位原因。', 'Inspect questions that passed in baseline but failed in candidate.')
                : t('当前无可比已判题，请先核对关键题覆盖与配对条件。', 'No comparable judged cases yet. Check critical coverage and conditions.')}
            </p>
            <div className="analysis-risk-pills">
              {comparable && <span className="analysis-risk-tag is-critical">
                {t('关键退步', 'Critical regressions')} {criticalRegressions}
              </span>}
              <span className="analysis-risk-tag is-gap">
                {t('关键覆盖缺口', 'Critical coverage gaps')} {criticalGaps}
              </span>
            </div>
            {stats.regressions.length ? <div className="analysis-risk-list">
              {stats.regressions.slice(0, 3).map(pair => <button type="button" className="analysis-vissue" key={pair.case_id}
                onClick={() => update({ view: 'questions', status: 'passed:failed', q: pair.case_id, page: null })}>
                <span className="analysis-vissue-icon" aria-hidden="true"><TriangleAlert /></span>
                <span className="analysis-vissue-text">
                  <strong>{pair.case_id}</strong>
                  <small>{t('基线通过 → 候选未通过', 'Baseline passed → Candidate failed')}</small>
                </span>
                {pair.critical && <span className="analysis-vissue-tag">{t('关键', 'Critical')}</span>}
                <ChevronRight aria-hidden="true" />
              </button>)}
            </div> : <p className="analysis-risk-empty">{t('当前可比范围内未发现新增退步。', 'No new regressions detected in the comparable scope.')}</p>}
            <div className="analysis-risk-foot">
              <small>{t('已显示全部', 'Showing all')}</small>
              <button type="button" className="analysis-link" onClick={() => update({ view: 'questions', status: 'all', page: null, q: null })}>
                {t(`查看全部 ${stats.pairs.length} 题`, `View all ${stats.pairs.length} cases`)}<ArrowRight aria-hidden="true" />
              </button>
            </div>
          </section>
        </div>
      </div> : <div key="questions" className="analysis-stack kei-panel-enter">
        <div className="analysis-filters">
          <Choice
            label={t('配对筛选', 'Pair filter')}
            items={filterItems}
            value={filter}
            onChange={value => filterBy(value)}
          />
          <AnalysisSearch key={search} search={search} label={t('搜索题号', 'Search question IDs')}
            submit={value => update({ q: value || null, page: null })} />
        </div>
        {visible.length ? <ComparisonQuestions data={data} visible={visible.slice((page - 1) * 8, page * 8)} evidence={evidence} />
          : <p className="analysis-card" role="status">{t('没有匹配的题目。', 'No questions match these filters.')}</p>}
        {requestedEvidence && !evidence && <p role="status">{t('无法定位已登记的比较检查。', 'The recorded comparison check could not be located.')}</p>}
        <AnalysisPager total={visible.length} start={(page - 1) * 8 + 1} end={Math.min(page * 8, visible.length)}
          previous={page > 1 ? () => update({ page: String(page - 1) }) : undefined}
          next={page * 8 < visible.length ? () => update({ page: String(page + 1) }) : undefined} />
      </div>}
    </>}
    {dialog && <Modal title={dialog === 'fees' ? t('费用明细', 'Fee details') : dialog === 'stability'
      ? t('轮次证据', 'Round evidence') : t('核对条件', 'Check conditions')} close={() => setDialog(undefined)}>
      {dialog === 'fees' ? <FeeRows data={data} /> : dialog === 'stability' ? <Observations data={data} /> : <>
        <p>{t('比较标识', 'Comparison ID')} · <code>{data.id}</code></p><p><code>{data.sha256}</code></p>
        {[data.baseline, data.candidate].map(side => <div key={side.id} className="analysis-identities">
          <h3>{side.id}</h3><p>{t('冻结标准', 'Frozen standard')} · {side.standard.version}</p>
          <p><code>{side.standard.sha256}</code></p><p><code>{side.standard_path}</code></p>
        </div>)}
        <p>{t('冻结协议允许的构建变更', 'Build changes allowed by the frozen protocol')} · {data.allowed.join(' · ') || '—'}</p>
      </>}
    </Modal>}
  </>
}
