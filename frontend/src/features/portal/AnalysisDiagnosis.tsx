import { useLayoutEffect, useRef, useState } from 'react'
import { BookOpen, Bot, ClipboardCheck, Clock, Database, FlaskConical, GitFork, ListFilter, X } from 'lucide-react'
import { useLocation, useSearchParams } from 'react-router'
import { Dialog } from 'radix-ui'
import { getAnalysisComparison, getDiagnosisRun, overviewReviewResultKey, readAssessmentFindingEvidence,
  type AnalysisComparisonRef, type AnalysisDiagnosis, type ProjectRunEvidence } from '@/api/client'
import { Button } from '@/components/ui/button'
import {
  analysisComparisonHref, analysisReportHref, humanReviewHref, problemRetestHref, readAttempt, readDiagnosisSources, reportsHref,
} from './analysisRoutes'
import { AnalysisBack, AnalysisLink, AnalysisMismatch, AnalysisResult, EvidenceFocus, statusText, useAnalysis, useAnalysisRead } from './AnalysisUI'
import { formatRunMillis, RunSegments, runStatus } from './ProjectRunBoard'
import { pageName, stepName, Timeline, timeWindow } from './ProjectRunEvidence'
import { projectRunsHref } from './projectRunRoutes'
import { clockSpan } from './analysisStats'

type Step = ProjectRunEvidence['steps'][number]
type Page = ProjectRunEvidence['references'][number]
type SourceLocation = Pick<Page, 'source_id' | 'version_id' | 'page'>
type DialogTarget = { source: SourceLocation; digest?: string | null } | 'basis' | 'all-material' | 'receipt' | 'recheck' | 'collect' | 'review' | 'calibrate'

function hasReceiptGap(step: Step) {
  return Boolean(step.issue || (step.input == null && step.output == null && !step.receipt && !step.marker_receipts?.length))
}

function sourceKey(item: SourceLocation) { return `${item.source_id}\u0000${item.version_id}\u0000${item.page}` }

function StepIcon({ step }: { step: Step }) {
  if (step.kind === 'retrieval' || step.kind === 'lookup') return <Database aria-hidden="true" />
  if (step.kind === 'rerank') return <ListFilter aria-hidden="true" />
  if (step.kind === 'model') return <Bot aria-hidden="true" />
  return <GitFork aria-hidden="true" />
}

function ExecutionPath({ steps, selected, select }: { steps: Step[]; selected?: string; select: (id: string) => void }) {
  const { t } = useAnalysis()
  const frame = useRef<HTMLDivElement>(null)
  const [paths, setPaths] = useState<string[]>([])
  useLayoutEffect(() => {
    const element = frame.current
    if (!element) return
    const buttons = Array.from(element.querySelectorAll<HTMLElement>('[data-diagnosis-step]'))
    function arrange() {
      if (!element) return
      const bounds = element.getBoundingClientRect()
      const nodes = new Map(buttons.map(button => [button.dataset.diagnosisStep, button.getBoundingClientRect()]))
      setPaths(steps.flatMap(step => {
        const target = nodes.get(step.id)
        if (!target) return []
        return step.upstream.flatMap(parent => {
          const origin = nodes.get(parent)
          if (!origin) return []
          if (origin.right + 8 < target.left) {
            const x = origin.right - bounds.left, y = origin.top + origin.height / 2 - bounds.top
            const endX = target.left - bounds.left, endY = target.top + target.height / 2 - bounds.top
            return [`M ${x} ${y} C ${(x + endX) / 2} ${y} ${(x + endX) / 2} ${endY} ${endX} ${endY}`]
          }
          if (origin.bottom + 8 < target.top) {
            const x = origin.left + origin.width / 2 - bounds.left, y = origin.bottom - bounds.top
            const endX = target.left + target.width / 2 - bounds.left, endY = target.top - bounds.top
            return [`M ${x} ${y} C ${x} ${(y + endY) / 2} ${endX} ${(y + endY) / 2} ${endX} ${endY}`]
          }
          const x = target.left - bounds.left + 2
          const y = origin.bottom - bounds.top
          const endY = target.top - bounds.top
          return [`M ${x} ${y} C ${x - 12} ${y} ${x - 12} ${endY} ${x} ${endY}`]
        })
      }))
    }
    const observer = new ResizeObserver(arrange)
    observer.observe(element)
    buttons.forEach(button => observer.observe(button))
    arrange()
    return () => observer.disconnect()
  }, [steps])
  if (!steps.length) return <p className="analysis-notice">{t('没有采集到内部执行路径。可核对已保存答复与引用。',
    'No internal execution path was captured. Review the retained answer and citation.')}</p>
  return <div className="analysis-execution-path" ref={frame}>
    <svg aria-hidden="true" className="analysis-step-paths"><defs>
      <marker id="analysis-step-arrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
        <path d="M 0 0 L 10 5 L 0 10 z" />
      </marker>
    </defs>{paths.map((path, index) => <path key={index} fill="none" d={path} markerEnd="url(#analysis-step-arrow)" />)}</svg>
    {steps.map(step => <button type="button" key={step.id} data-diagnosis-step={step.id} aria-pressed={selected === step.id}
      data-step-issue={hasReceiptGap(step) ? step.issue ?? 'unrecorded' : undefined} onClick={() => select(step.id)}>
      <StepIcon step={step} /><span><strong>{stepName(step, t)}</strong><small>{runStatus(step.status, t)}</small></span>
      {hasReceiptGap(step) && <small>{t('缺少可核回执', 'Receipt unavailable')}</small>}
    </button>)}
  </div>
}

function FeeDetails({ evidence, selected }: { evidence: ProjectRunEvidence; selected?: string }) {
  const { t } = useAnalysis()
  const fees = evidence.fees ?? []
  const order = [...fees].sort((left, right) => Number(right.id === selected) - Number(left.id === selected))
  const labels = { actual: t('实记', 'Recorded'), estimated: t('估算', 'Estimated'), reserved: t('预留', 'Reserved'),
    unknown: t('未知', 'Unknown'), inconsistent: t('证据不一致', 'Inconsistent evidence') }
  return <div className="analysis-fees">
    {!fees.length && <p>{t('没有本次尝试的费用记录。', 'No fee records for this attempt.')}</p>}
    <ul>{order.map(fee => <li key={fee.id} data-selected={fee.id === selected}>
      <strong>{fee.scope === 'participant' ? t('参与方', 'Participant') : t('判定方', 'Evaluator')}</strong> · {labels[fee.state]}
      {fee.charge?.amount_micros != null && <> · {fee.charge.currency} {fee.charge.amount_micros} {t('微单位', 'microunits')}</>}
      {fee.reserved_micros != null && <> · {fee.charge?.currency ?? '—'} {fee.reserved_micros} {t('微单位', 'microunits')}</>}
      {fee.charge && <> · {fee.charge.source}{fee.charge.price_version ? ' · ' + fee.charge.price_version : ''}</>}
      {fee.usage?.tool_calls != null && <> · {t('工具调用', 'Tool calls')} {fee.usage.tool_calls}</>}
      {fee.usage?.input_bytes != null && <> · {t('输入字节', 'Input bytes')} {fee.usage.input_bytes}</>}
      {fee.usage?.output_bytes != null && <> · {t('输出字节', 'Output bytes')} {fee.usage.output_bytes}</>}
      <code>{fee.id}</code>
    </li>)}</ul>
  </div>
}

function MaterialPanel({ evidence, step, open }: { evidence: ProjectRunEvidence; step?: Step; open: (target: DialogTarget) => void }) {
  const { t } = useAnalysis()
  const lanes = [
    [t('检索返回', 'Retrieved'), step?.retrieved], [t('重排保留', 'Reranked'), step?.reranked],
    [t('模型实收', 'Model context'), step?.context], [t('工具返回', 'Tool returns'), step?.returned],
  ] as const
  return <>
    {step && <div className="analysis-material-lanes">{lanes.map(([label, refs]) => <div key={label}>
      <h4>{label}</h4>
      {refs == null ? <span>{t('未采集', 'Not captured')}</span> : refs.length === 0 ? <span>{t('已确认空', 'Confirmed empty')}</span>
        : <ul>{refs.map((ref, index) => <li key={index}>{ref.location ? <button type="button" className="analysis-link"
          onClick={() => { if (ref.location) open({ source: ref.location, digest: ref.excerpt_sha256 }) }}>{pageName(ref.location, t)}</button>
          : [ref.source_id, ref.source_version_id, ref.chunk_id, ref.chunk_version_id].filter(Boolean).join(' · ')}</li>)}</ul>}
    </div>)}</div>}
    {evidence.answer?.citation && <button type="button" className="analysis-link" onClick={() => {
      if (evidence.answer?.citation) open({ source: evidence.answer.citation })
    }}>{t('答复引用', 'Answer citation')} · {pageName(evidence.answer.citation, t)}</button>}
  </>
}

function MaterialDetails({ target, evidence }: { target: { source: SourceLocation; digest?: string | null } | 'all-material'; evidence: ProjectRunEvidence }) {
  const { t } = useAnalysis()
  const references = target === 'all-material' ? evidence.references : evidence.references.filter(page => sourceKey(page) === sourceKey(target.source))
  const evidencePages = evidence.excerpts.filter(page => evidence.steps.some(step => (
    [...(step.retrieved ?? []), ...(step.reranked ?? []), ...(step.context ?? []), ...(step.returned ?? [])].some(ref =>
      ref.location && sourceKey(ref.location) === sourceKey(page) && ref.excerpt_sha256 === page.sha256)
  )))
  const observed = target === 'all-material' ? evidencePages : evidencePages.filter(page => sourceKey(page) === sourceKey(target.source) &&
    (!target.digest || target.digest === page.sha256))
  const conflict = target !== 'all-material' && target.digest && observed.length === 0 &&
    [...references, ...evidencePages].some(page => sourceKey(page) === sourceKey(target.source) && page.sha256 !== target.digest)
  function sources(pages: Page[]) {
    return pages.map(page => <article key={`${sourceKey(page)}:${page.sha256}`} className="analysis-excerpt">
      <h4>{page.title}</h4><p>{pageName(page, t)}</p><blockquote>{page.text}</blockquote><code>{page.sha256}</code>
    </article>)
  }
  return <>
    {target !== 'all-material' && <p>{pageName(target.source, t)}</p>}
    <div className="analysis-compare-sides"><section><h3>{t('核对到的实收摘录', 'Verified received excerpts')}</h3>
      {observed.length ? sources(observed) : <p>{conflict
        ? t('材料摘要与当前证据绑定不一致。', 'The excerpt digest does not match the evidence binding.')
        : t('本次未采集可核对的实收摘录。', 'No verifiable received excerpt was captured.')}</p>}</section>
    <section><h3>{t('冻结参考摘录', 'Frozen reference excerpts')}</h3>
      {references.length ? sources(references) : <p>{t('这一版本和页码暂无参考摘录。', 'No reference excerpt for this version and page.')}</p>}</section></div>
  </>
}

function FindingLines({ data, focus, open }: { data: AnalysisDiagnosis; focus: (id: string) => void; open: (target: DialogTarget) => void }) {
  const { project, t } = useAnalysis()
  const location = useLocation()
  const findings = data.report?.read_time?.findings ?? []
  const checks = data.report?.saved?.snapshot.score.checks ?? []
  const comparison = data.comparison_round?.checks ?? []
  const capturedSteps = new Set(data.evidence.steps.map(step => step.id))
  const appliesHere = (item: typeof findings[number]) => data.evidence.attempt == null ||
    item.step_ids.length > 0 && item.step_ids.every(step => capturedSteps.has(step))
  const attemptFindings = findings.filter(appliesHere)
  const runFindings = findings.filter(item => !appliesHere(item))
  const rows = [
    ...attemptFindings.map(item => ({ id: item.id, status: item.status, reason: item.observation, step: item.focus_step_id })),
    ...checks.map(item => ({ id: item.criterion_id, status: item.status, saved: true,
      reason: item.condition, step: data.saved_answer_matches_attempt ? data.report?.saved?.snapshot.score.answer_step_id : undefined })),
    ...comparison.map(item => ({ id: item.id, status: item.status, reason: item.reason, step: item.reevaluation?.step_ids[0] })),
  ]
  return <>
    {rows.length ? <ul className="analysis-findings">{rows.map((row, index) => {
      const saved = 'saved' in row
      const query = new URLSearchParams(location.search)
      query.set('criterion', row.id)
      const diagnostic = attemptFindings.find(item => item.id === row.id)
      const readTime = data.report?.read_time
      return <li key={`${row.id}:${index}`}>
      <span data-result={row.status}>{statusText(row.status, t)}</span><div><strong>{row.id}</strong><p>{row.reason}</p>
        {saved && <small>{t('冻结报告判定', 'Saved report judgment')}</small>}</div>
      {saved && row.id !== data.saved_check?.check.criterion_id
        ? <AnalysisLink href={location.pathname + '?' + query} anchor={`saved-check-${row.id}`}>{t('查看依据', 'Evidence')}</AnalysisLink>
        : <button className="analysis-link" type="button" onClick={() => {
        if (row.step && data.evidence.steps.some(step => step.id === row.step)) focus(row.step)
        else open('basis')
      }}>{t('查看依据', 'Evidence')}</button>}
      {diagnostic && readTime && <AnalysisLink href={problemRetestHref(project, { source: 'diagnostic', source_id: readTime.run_id,
        source_sha: readTime.run_sha256, check: diagnostic.id, case_id: data.evidence.case_id })}
        anchor={`diagnosis-retest-${row.id}-${index}`}>{t('问题复测', 'Retest')}</AnalysisLink>}
    </li>})}</ul> : <p>{t('本次没有可定位的已存诊断依据。', 'No saved diagnosis basis can be located for this attempt.')}</p>}
    {runFindings.length > 0 && <details><summary>{t('运行级核对', 'Run-level findings')}</summary>
      <p>{t('以下依据来自完整运行。', 'These findings describe the complete run.')}</p>
      <ul>{runFindings.map(item => <li key={item.id}>{item.id} · {statusText(item.status, t)} · {item.observation}</li>)}</ul>
    </details>}
    {attemptFindings.flatMap(finding => finding.possible_causes ?? []).length > 0 && <details>
      <summary>{t('待验假设', 'Hypotheses to verify')}</summary>
      <ul>{attemptFindings.flatMap(finding => finding.possible_causes ?? []).map((cause, index) => <li key={index}>{cause}</li>)}</ul>
    </details>}
  </>
}

function SavedJudgment({ data, details }: { data: AnalysisDiagnosis; details?: boolean }) {
  const { t } = useAnalysis()
  const saved = data.report?.saved
  const check = data.saved_check
  if (!saved || !check) return null
  const step = saved.snapshot.score.answer_step_id
  const answer = check.evidence.actual_answer
  const verified = Boolean(step && answer?.step_id === step && check.evidence.steps.some(item => item.id === step))
  return <section className="analysis-notice" aria-label={t('冻结报告依据', 'Saved judgment evidence')}>
    <h3>{saved.snapshot.kind === 'import' ? t('原判所用答复', 'Answer used for the original judgment')
      : t('重判所用答复', 'Answer used for the rejudgment')}</h3>
    {verified ? <p>{answer?.text}</p> : <p>{t('无法核对冻结判定所用的答复步骤。', 'The answer step used in this saved judgment cannot be verified.')}</p>}
    <p>{check.check.criterion_id} · {statusText(check.check.status, t)}{step && ' · ' + step}</p>
    {details && <>
      <p>{check.check.condition} · {check.check.reason}</p>
      <p>{t('冻结报告摘要', 'Saved report digest')} · <code>{check.report_sha256}</code></p>
      <p>{t('冻结规则与评分版本', 'Frozen rule and scorer versions')} · {saved.snapshot.score.rule_id} · {' '}
        {saved.snapshot.score.rule_version_id} · {saved.snapshot.score.scorer_version}</p>
      {verified && answer?.citation && <p>{t('判定所用引用', 'Citation used for the judgment')} · {pageName(answer.citation, t)}</p>}
      {check.evidence.sources.map(source => <p key={sourceKey(source)}>{pageName(source, t)} · <code>{source.sha256}</code></p>)}
    </>}
  </section>
}

export function AnalysisDiagnosisPage({ run, digest }: { run: string; digest: string }) {
  const { project } = useAnalysis()
  const { search } = useLocation()
  const params = new URLSearchParams(search)
  params.delete('lang')
  const result = useAnalysisRead(['diagnosis', run, digest, params.toString()], async signal => {
    const attempt = readAttempt(params)
    const { report, comparison } = readDiagnosisSources(params)
    const findingId = params.get('evidence_finding')
    const data = await getDiagnosisRun(project, run, digest, attempt, report, comparison, signal, params.get('criterion') ?? undefined)
    if (data.evidence.id !== run || data.evidence.run_sha256 !== digest || (
      attempt && (data.evidence.batch_id !== attempt.batch || data.evidence.assessment_id !== attempt.assessment ||
        data.evidence.round !== attempt.round || data.evidence.attempt !== attempt.attempt)
    ) || comparison && data.evidence.case_id !== comparison.case) throw new AnalysisMismatch()
    if (findingId && !attempt && !comparison && !report) {
      const record = await readAssessmentFindingEvidence(project, run, findingId, signal)
      if (record.run_id !== run || record.run_sha256 !== digest || record.finding.id !== findingId) throw new AnalysisMismatch()
      return { ...data, finding: record.finding }
    }
    return data
  })
  return <AnalysisResult result={result}>{data => <DiagnosisBody data={data} key={data.evidence.attempt} />}</AnalysisResult>
}

function DiagnosisComparisonReview({ comparison, data }: { comparison: AnalysisComparisonRef; data: AnalysisDiagnosis }) {
  const { project, t } = useAnalysis()
  const result = useAnalysisRead(['diagnosis-review-comparison', comparison], async signal => {
    const source = await getAnalysisComparison(project, comparison.id, comparison.digest, comparison.candidate, signal)
    if (source.id !== comparison.id || source.sha256 !== comparison.digest ||
      source.candidate.id !== comparison.candidate) throw new AnalysisMismatch()
    return source[comparison.side].id
  })
  return <AnalysisResult result={result}>{variant => <AnalysisLink href={humanReviewHref(project, {
    result: overviewReviewResultKey({ source: 'comparison', id: comparison.id, sha256: comparison.digest, variant }),
    case_id: comparison.case, run_id: data.evidence.id, round: comparison.round,
  })} anchor="diagnosis-open-comparison-review" returnAnchor="diagnosis-review-trigger">
    {t('查看此比较轮次的复核', 'Find reviews for this comparison round')}
  </AnalysisLink>}</AnalysisResult>
}

function DiagnosisBody({ data }: { data: AnalysisDiagnosis }) {
  const { t, language, project } = useAnalysis()
  const { evidence } = data
  const [params, setParams] = useSearchParams()
  const { state } = useLocation()
  const { report, comparison } = readDiagnosisSources(params)
  const evidenceFinding = params.get('evidence_finding')
  const [mode, setMode] = useState<'path' | 'time' | 'fees'>('path')
  const [view, setView] = useState<'step' | 'answer'>('step')
  const [dialog, setDialog] = useState<DialogTarget>()
  const [selected, setSelected] = useState(() => evidence.steps.find(step => step.id === params.get('step'))?.id ??
    evidence.steps.find(step => step.id === data.finding?.focus_step_id)?.id ??
    evidence.steps.find(step => step.id === data.report?.saved?.snapshot.score.answer_step_id)?.id ?? evidence.steps[0]?.id)
  const trigger = useRef<HTMLElement | null>(null)
  const step = evidence.steps.find(item => item.id === selected)
  const unknownUpstream = step ? data.unavailable_upstream?.[step.id] ?? [] : []
  const observedWindows = evidence.steps.map(node => timeWindow(node.started_at, node.ended_at)).filter(window => window !== null)
  const observed = clockSpan(observedWindows)
  const attemptWindow = timeWindow(evidence.started_at, evidence.ended_at)
  const wallClock = attemptWindow ? attemptWindow.to - attemptWindow.from : observed
  const open = (target: DialogTarget) => {
    if (!dialog) trigger.current = document.activeElement as HTMLElement | null
    setDialog(target)
  }
  const close = () => { setDialog(undefined); requestAnimationFrame(() => trigger.current?.focus()) }
  const fallback = comparison ? analysisComparisonHref(project, comparison.id, comparison.candidate, comparison.digest)
    : report ? analysisReportHref(project, report) : reportsHref(project)
  const saved = data.report?.saved
  const outcome = saved ? (data.saved_answer_matches_attempt ? saved.snapshot.score.result : undefined)
    : data.report?.read_time?.result ?? data.comparison_round?.status ?? evidence.verdict?.result
  const answer = evidence.attempt == null ? evidence.answer?.text ?? evidence.delivered_output
    : evidence.delivered_output ?? evidence.answer?.text
  const readTime = data.report?.read_time
  const verdictStandard = (data.saved_answer_matches_attempt && saved?.snapshot.score.checks.map(check => check.condition).join(' · ')) ||
    (readTime ? `${readTime.rule_id} · ${readTime.rule_version_id} · ${readTime.rules_version}` : data.comparison_standard_path)
  const title = dialog === 'basis' ? t('判定依据', 'Verdict evidence') : dialog === 'receipt' ? t('原始回执', 'Original receipt')
    : dialog === 'all-material' || typeof dialog === 'object' ? t('材料原文', 'Source excerpts') : t('操作预览', 'Action preview')
  const action = dialog === 'recheck' ? t('准备复验', 'Prepare verification') : dialog === 'collect' ? t('补采材料', 'Collect evidence')
    : dialog === 'review' ? t('人工复核', 'Human review') : t('规则校准', 'Rule calibration')
  const runLink = evidence.batch_id && evidence.round && evidence.attempt
    ? projectRunsHref(project, { kind: 'attempt', id: evidence.batch_id, assessment: evidence.assessment_id,
      round: evidence.round, attempt: evidence.attempt }) : projectRunsHref(project, { kind: 'record', id: evidence.id })
  return <>
    <AnalysisBack fallback={fallback} label={comparison ? t('返回版本比较', 'Back to comparison') : t('返回报告', 'Back to report')} />
    <div className="analysis-title"><h1>{t('问题诊断', 'Issue diagnosis')}</h1>
      <button className="analysis-link" type="button" onClick={() => open('basis')}><ClipboardCheck aria-hidden="true" />{t('判定依据', 'Verdict evidence')}</button>
    </div>
    <div className="analysis-meta"><strong>{evidence.case_id}</strong><span>{evidence.id} · {evidence.version}</span>
      {evidence.batch_id && evidence.round && evidence.attempt && <label>
        {t(`第 ${evidence.round} 轮`, `Round ${evidence.round}`)} <select aria-label={t('尝试', 'Attempt')} value={evidence.attempt} onChange={event => {
          const next = new URLSearchParams(params)
          next.set('assessment', evidence.assessment_id)
          next.set('batch', evidence.batch_id ?? '')
          next.set('round', String(evidence.round))
          next.set('attempt', event.currentTarget.value)
          setParams(next, { preventScrollReset: true, replace: true, state })
        }}>{(evidence.attempts ?? []).map(attempt => <option key={attempt} value={attempt}>
          {t(`第 ${attempt} 次尝试`, `Attempt ${attempt}`)}</option>)}</select>
      </label>}
    </div>
    <div className="analysis-question-heading"><h2>{evidence.question}</h2>
      {outcome && <span className="analysis-pill" data-result={outcome}>{statusText(outcome, t)}</span>}
      <button className="analysis-link" type="button" onClick={() => open('all-material')}><BookOpen aria-hidden="true" />
        {t('材料流转', 'Material evidence')}</button></div>
    <section className="analysis-card">
      <header><RunSegments items={[["path", t('执行路径', 'Execution path')], ["time", t('耗时分布', 'Timings')], ["fees", t('用量与费用', 'Usage and fees')]]}
        selected={mode} onChange={setMode} label={t('诊断视图', 'Diagnosis view')} />
      <span className="analysis-inline"><Clock aria-hidden="true" />{t('墙钟耗时', 'Wall time')} {' '}
        {wallClock === undefined ? t('未知', 'Unknown') : formatRunMillis(wallClock, language)}
        {wallClock !== undefined && !attemptWindow && ` · ${t('已观测时段', 'Observed window')}`}</span></header>
      <div key={mode} className="kei-panel-enter">
        {mode === 'path' ? <ExecutionPath steps={evidence.steps} selected={selected} select={setSelected} />
          : mode === 'time' ? <div className="project-runs"><Timeline evidence={evidence} selected={selected} select={setSelected} language={language} t={t} /></div>
            : <FeeDetails evidence={evidence} selected={selected} />}
      </div>
      <AnalysisLink href={runLink} anchor="diagnosis-run-source">{t('查看同次运行详情', 'View the same run or attempt')}</AnalysisLink>
    </section>
    <div className="analysis-overview-grid">
      <section className="analysis-card">
        <header><h2>{step ? stepName(step, t) : t('答复', 'Answer')}</h2>
          <RunSegments items={[["step", t('节点详情', 'Step details')], ["answer", t('答案对照', 'Answer comparison')]]}
            selected={view} onChange={setView} label={t('详情视图', 'Detail view')} /></header>
        <div key={view + ':' + (step?.id ?? '')} className="kei-panel-enter">
        {view === 'answer' || !step ? <div className="analysis-compare-sides">
          <section><h3>{evidence.attempt != null && evidence.delivered_output == null
            ? t('当次留存答复', 'Answer retained for this attempt') : t('实际答复', 'Delivered answer')}</h3>
            <p>{answer ?? t('未留存答复正文', 'No retained answer text')}</p></section>
          <section><h3>{t('判定标准', 'Verdict standard')}</h3><p>{verdictStandard ||
            t('尚无该次判定标准原件', 'No standard retained for this attempt')}</p></section>
        </div> : <>
          <div className="analysis-compare-sides"><section><h3>{t('输入节选', 'Input excerpt')}</h3>
            <p>{step.input ?? t('未采集', 'Not captured')}</p></section><section><h3>{t('输出', 'Output')}</h3>
            <p>{step.output ?? t('未采集', 'Not captured')}</p></section></div>
          <p>{step.id} · {runStatus(step.status, t)} {hasReceiptGap(step) && ` · ${t('回执不可核对', 'Receipt unavailable or inconsistent')}`}</p>
          {(step.upstream.length > 0 || unknownUpstream.length > 0) && <div className="analysis-actions">
            {step.upstream.map(id => <button className="analysis-link" key={id} type="button"
              onClick={() => setSelected(id)}>{t('已记录的依赖', 'Recorded dependency')} · {id}</button>)}
            {unknownUpstream.map(id => <span key={id}>{t('上游步骤未收录', 'Upstream step unavailable')} · {id}</span>)}
          </div>}
          <button type="button" className="analysis-link" onClick={() => open('receipt')}>{t('原始回执', 'Original receipt')}</button>
        </>}
        </div>
        {saved && !data.saved_answer_matches_attempt && <SavedJudgment data={data} />}
        <MaterialPanel evidence={evidence} step={step} open={open} />
      </section>
      <section className="analysis-card analysis-finding-card">
        <header><h2>{t('辅助诊断', 'Evidence-based diagnosis')}</h2></header>
        {evidenceFinding && (data.finding?.id === evidenceFinding ? <section id="diagnosis-recorded-finding" tabIndex={-1}
          className="analysis-notice"><EvidenceFocus id="diagnosis-recorded-finding" />
          <h3>{data.finding.id} · {statusText(data.finding.status, t)}</h3>
          <p>{data.finding.observation}</p><p>{data.finding.next_check}</p>
        </section> : <p role="status">{t('无法定位已登记的诊断。', 'The recorded finding could not be located.')}</p>)}
        <FindingLines data={data} focus={id => { setSelected(id); setView('step') }} open={open} />
        <div className="analysis-actions">
          <Button type="button" variant="outline" onClick={() => open('recheck')}><FlaskConical aria-hidden="true" />{t('准备复验', 'Prepare verification')}</Button>
          <Button type="button" variant="outline" onClick={() => open('collect')}>{t('补采材料', 'Collect evidence')}</Button>
          <Button id="diagnosis-review-trigger" type="button" variant="outline" onClick={() => open('review')}>{t('人工复核', 'Human review')}</Button>
          <Button type="button" variant="outline" onClick={() => open('calibrate')}>{t('检查判据', 'Check criteria')}</Button>
        </div>
      </section>
    </div>
    {dialog && <Dialog.Root open onOpenChange={opened => { if (!opened) close() }}>
      <Dialog.Portal>
        <Dialog.Overlay className="project-run-dialog-backdrop" />
        <Dialog.Content className="project-run-dialog analysis-dialog" onCloseAutoFocus={event => { event.preventDefault(); trigger.current?.focus() }}>
          <header><Dialog.Title>{title}</Dialog.Title><Dialog.Close asChild><Button type="button" variant="outline" aria-label={t('关闭', 'Close')}><X /></Button></Dialog.Close></header>
          <Dialog.Description>{evidence.case_id} · {evidence.id}{evidence.attempt ? ` · ${t('尝试', 'Attempt')} ${evidence.attempt}` : ''}</Dialog.Description>
          {dialog === 'all-material' || typeof dialog === 'object' ? <MaterialDetails target={dialog} evidence={evidence} />
            : dialog === 'basis' ? <>{data.saved_check && <SavedJudgment data={data} details />}{data.finding && <section className="analysis-notice">
              <h3>{data.finding.id} · {statusText(data.finding.status, t)}</h3>
              {evidence.attempt != null && (!data.finding.step_ids.length || !data.finding.step_ids.every(id =>
                evidence.steps.some(step => step.id === id))) && <p>{t('运行级核对', 'Run-level finding')}</p>}
              <p>{data.finding.observation}</p><p>{data.finding.next_check}</p></section>}
              <FindingLines data={data} focus={id => { setSelected(id); close() }} open={open} />
              <p>{t('运行摘要', 'Run digest')} · <code>{evidence.run_sha256}</code></p></>
              : dialog === 'receipt' ? <div>
                {step?.receipt && <p><code>{step.receipt}</code><code>{step.receipt_sha256}</code></p>}
                {step?.marker_receipts?.map(receipt => <p key={receipt.receipt_id}><code>{receipt.receipt_id}</code>
                  {' · '}<code>{receipt.effect_id}</code></p>)}
                {!step?.receipt && !step?.marker_receipts?.length && <p>{t('本步骤没有已保存的回执。', 'No receipt was saved for this step.')}</p>}
                {step?.input && <p>{t('输入', 'Input')} · {step.input}</p>}{step?.output && <p>{t('输出', 'Output')} · {step.output}</p>}
              </div> : <section>
                <h3>{action}</h3><p>{t('预览使用当前题目、版本和已定位的证据。尚未提交，未执行。',
                  'This preview uses the current question, version and located evidence. Nothing submitted or executed.')}</p>
                <p>{t('原件摘要', 'Source digest')} · <code>{evidence.run_sha256}</code></p>
                {!step && <p>{t('暂无可定位的步骤，复验仍需要补充依据。', 'No step can be located. Verification needs further evidence.')}</p>}
                {dialog === 'review' && saved && data.saved_answer_matches_attempt && <AnalysisLink href={humanReviewHref(project, {
                  report_id: saved.snapshot.id, report_sha256: saved.sha256,
                  case_id: evidence.case_id, run_id: saved.snapshot.score.run_id, round: 1, criterion: data.saved_check?.check.criterion_id,
                })} anchor="diagnosis-open-review" returnAnchor="diagnosis-review-trigger">{t('查看已登记复核', 'Find registered reviews')}</AnalysisLink>}
                {dialog === 'review' && comparison && data.comparison_round?.result_scorer &&
                  <DiagnosisComparisonReview data={data} comparison={comparison} />}
                {dialog === 'review' && !data.saved_answer_matches_attempt && !data.comparison_round?.result_scorer &&
                  <p>{t('此尝试没有可核对的冻结复核来源。', 'No frozen review source can be verified for this attempt.')}</p>}
                <Dialog.Close asChild><Button type="button" variant="outline">{t('取消', 'Cancel')}</Button></Dialog.Close>
              </section>}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>}
  </>
}
