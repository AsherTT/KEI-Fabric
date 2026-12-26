import type { CSSProperties } from 'react'
import { BookOpen, ChevronRight, FileText, GitCompareArrows } from 'lucide-react'
import { Link, Navigate, useLocation, useSearchParams } from 'react-router'
import { getAnalysisReport, resolveAnalysisReport, type AnalysisReport, type AnalysisReportRef } from '@/api/client'
import {
  analysisReportHref, analysisRunHref, attemptQuery, comparisonsHref, humanReviewHref, problemRetestHref, readAttempt, reportsHref, type AnalysisRoute,
} from './analysisRoutes'
import { AnalysisBack, AnalysisLink, AnalysisMismatch, AnalysisPager, AnalysisResult, AnalysisSearch, EvidenceFocus,
  statusText, useAnalysis, useAnalysisRead, type AnalysisCopy } from './AnalysisUI'
import { pieAngles, questionStates, rate, reportStats, type pairStats, type Question, type QuestionStatus } from './analysisStats'
import { RunSegments } from './ProjectRunBoard'
import { projectRunsHref } from './projectRunRoutes'
import { workspaceHref } from './workspaceNavigation'

type ReportRoute = Extract<AnalysisRoute, { kind: 'report' }> | (Extract<AnalysisRoute, { run: string }> & { kind: 'run-report' })
type ReportQuestion = Question & { question?: string; href?: string; detail?: string; rounds?: string[]; review?: string; retest?: string;
  checks?: { id: string; status: QuestionStatus | 'not_applicable'; href: string; review?: string; retest?: string }[] }
type ReportComparison = {
  side: 'baseline' | 'candidate'; baseline: string; candidate: string; baselineVersion: number
  href: string; stats: ReturnType<typeof pairStats>
}

export function reportKindText(kind: AnalysisReport['kind'], t: AnalysisCopy) {
  if (kind === 'import') return t('已存原判', 'Saved original verdict')
  if (kind === 'rejudge') return t('已存重判', 'Saved rejudgment')
  return t('读时规则核对', 'Rules checked on read')
}

export function referenceOf(report: AnalysisReport): AnalysisReportRef {
  const id = report.saved?.snapshot.id ?? report.read_time?.run_id
  if (!id) throw new AnalysisMismatch()
  return { kind: report.kind, id, digest: report.sha256 }
}

export function AnalysisReportPage({ route }: { route: ReportRoute }) {
  const { project, t, language } = useAnalysis()
  const location = useLocation()
  const [params] = useSearchParams()
  const proof = ['assessment', 'batch', 'round', 'attempt', 'read_time', 'expect'].map(key => params.get(key))
  const result = useAnalysisRead(['report', route, ...proof], async signal => {
    const located = readAttempt(params)
    if (route.kind === 'run-report') {
      const data = await resolveAnalysisReport(project, route.run, route.digest, located, signal, params.has('read_time'))
      const score = 'sha256' in data ? data.saved?.snapshot.score ?? data.read_time : undefined
      if (score && (score.run_sha256 !== route.digest || score.run_id !== route.run)) throw new AnalysisMismatch()
      if (params.has('expect') && (!('sha256' in data) || data.kind !== 'import' || data.saved?.snapshot.id !== params.get('expect'))) {
        throw new AnalysisMismatch()
      }
      return data
    }
    const data = await getAnalysisReport(project, route.reference, signal)
    const expected = referenceOf(data)
    if (expected.id !== route.reference.id || expected.digest !== route.reference.digest || expected.kind !== route.reference.kind) {
      throw new AnalysisMismatch()
    }
    return data
  })
  return <AnalysisResult result={result}>{data => {
    if ('sha256' in data) {
      if (route.kind === 'run-report') {
        if (result.isPlaceholderData || result.isFetching) {
          return <p role="status" className="analysis-notice kei-delayed-status">
            {t('正在读取评测记录…', 'Reading evaluation records…')}
          </p>
        }
        const variant = analysisReportHref(project, referenceOf(data))
        const context = attemptQuery(new URLSearchParams(), readAttempt(params))
        return <Navigate replace to={workspaceHref(variant + (context.size ? '?' + context : ''), language)} state={location.state} />
      }
      return <SavedReport data={data} />
    }
    return <>
      <AnalysisBack fallback={projectRunsHref(project)} label={t('返回评测运行', 'Back to evaluation runs')} />
      <h1>{t('评测报告', 'Evaluation report')}</h1>
      <p className="analysis-notice" role="status">{data.kind === 'inconsistent'
        ? t('已有记录的冻结绑定存在冲突，无法确定原报告。', 'Conflicting frozen bindings prevent selecting an original report.')
        : t('本次尝试未关联报告。', 'No report is linked to this attempt.')}</p>
    </>
  }}</AnalysisResult>
}

function SavedReport({ data }: { data: AnalysisReport }) {
  const { project, t, language } = useAnalysis()
  const [params, setParams] = useSearchParams()
  const { state } = useLocation()
  const info = params.get('info') === 'true'
  const stored = data.saved?.snapshot
  const score = stored?.score ?? data.read_time
  if (!score) throw new AnalysisMismatch()
  const ref = referenceOf(data)
  const located = readAttempt(params)
  const exact = analysisRunHref(project, 'diagnosis', score.run_id, score.run_sha256, located)
  const diagnosis = new URL(exact, location.origin)
  diagnosis.searchParams.set('report_kind', ref.kind)
  diagnosis.searchParams.set('report_id', ref.id)
  diagnosis.searchParams.set('report_digest', ref.digest)
  const diagnosisHref = diagnosis.pathname + diagnosis.search
  const comparisons = comparisonsHref(project) + '?' + new URLSearchParams(stored
    ? { report: stored.id, source_digest: ref.digest } : { run: score.run_id, source_digest: score.run_sha256 })
  const versions = reportsHref(project) + '?' + new URLSearchParams({ run: score.run_id })
  const checks = (stored?.score.checks.map(check => ({ id: check.criterion_id, status: check.status })) ??
    data.read_time?.findings.map(check => ({ id: check.id, status: check.status })) ?? []).map(check => ({
    ...check, href: diagnosisHref + '&criterion=' + encodeURIComponent(check.id),
    review: stored ? humanReviewHref(project, { report_id: ref.id, report_sha256: ref.digest,
      case_id: score.binding.case_id, criterion: check.id, round: 1, run_id: score.run_id }) : undefined,
    retest: stored ? problemRetestHref(project, { source: 'report', source_id: ref.id, source_sha: ref.digest,
      check: check.id, case_id: score.binding.case_id }) : undefined,
  }))
  const rows: ReportQuestion[] = [{ id: score.binding.case_id, question: data.question,
    status: score.result === 'not_applicable' ? 'unverified' : score.result, href: diagnosisHref, checks,
    review: stored && !checks.length ? humanReviewHref(project, { report_id: ref.id, report_sha256: ref.digest,
      case_id: score.binding.case_id, round: 1, run_id: score.run_id }) : undefined,
    retest: stored && !checks.length ? problemRetestHref(project, {
      source: 'report', source_id: ref.id, source_sha: ref.digest, case_id: score.binding.case_id,
    }) : undefined }]
  const original = stored?.original_report_path?.match(/\/reports\/v2\/([a-f\d-]{36})$/i)?.[1]
  const readTime = analysisRunHref(project, 'run-report', score.run_id, score.run_sha256, located, true)
  const originalReport = new URL(analysisRunHref(project, 'run-report', score.run_id, score.run_sha256, located), location.origin)
  if (original) originalReport.searchParams.set('expect', original)
  const runLink = located ? projectRunsHref(project, { kind: 'attempt', id: located.batch, assessment: located.assessment,
    round: located.round, attempt: located.attempt }) : projectRunsHref(project, { kind: 'record', id: score.run_id })
  const view = params.get('view') === 'questions' ? 'questions' : 'overview'
  function setView(nextView: string) {
    const next = new URLSearchParams(params)
    next.set('view', nextView)
    setParams(next, { state, replace: true, preventScrollReset: true })
  }
  return <>
    <AnalysisBack fallback={runLink} label={t('返回来源', 'Back to source')} />
    <div className="analysis-title analysis-head-inline">
      <div className="analysis-title-lead">
        <h1>{t('评测报告', 'Evaluation report')}</h1>
        <RunSegments items={[["overview", t('报告概览', 'Report overview')], ["questions", t('逐题结果', 'Question results')]]}
          selected={view} onChange={setView} label={t('报告视图', 'Report view')} />
      </div>
      <div className="analysis-actions">
        <button type="button" className="analysis-btn-outline" aria-expanded={info} aria-controls="analysis-report-info"
          onClick={() => {
            const next = new URLSearchParams(params)
            if (info) next.delete('info')
            else next.set('info', 'true')
            setParams(next, { state, replace: true, preventScrollReset: true })
          }}><FileText aria-hidden="true" />{t('报告信息', 'Report information')}</button>
        <AnalysisLink href={comparisons} anchor="analysis-related" className="analysis-btn-primary">
          <GitCompareArrows aria-hidden="true" />
          {t('关联版本比较', 'Related comparisons')}
        </AnalysisLink>
      </div>
    </div>
    <p className="analysis-meta"><strong>{score.binding.case_id}</strong><span>{score.binding.agent_id} · {score.binding.version_id}</span>
      <span>{reportKindText(data.kind, t)}</span>
      <span>{stored ? `${stored.score.suite_id} · ${stored.score.suite_version_id}` : data.read_time?.rules_version}</span>
    </p>
    {info && <section className="analysis-card analysis-identities" id="analysis-report-info">
      <dl><dt>{t('报告标识与摘要', 'Report identity and digest')}</dt><dd><code>{ref.id}</code><code>{ref.digest}</code></dd>
        <dt>{t('运行标识与摘要', 'Run identity and digest')}</dt><dd><code>{score.run_id}</code><code>{score.run_sha256}</code></dd>
        <dt>{t('冻结计划与规则版本', 'Frozen plan and rule version')}</dt>
        <dd><code>{score.binding.assessment_id}</code><code>{score.binding.plan_sha256}</code>{score.rule_id} · {score.rule_version_id}</dd>
        {stored && <><dt>{t('场景发布版本', 'Published scenario version')}</dt>
          <dd>{stored.score.scenario_id} · v{stored.score.scenario_version}<code>{stored.score.scenario_sha256}</code></dd></>}
      </dl>
      {original && <AnalysisLink href={originalReport.pathname + originalReport.search} anchor="original-report">
        {t('关联已存原判', 'Linked saved original')} · <code>{original}</code></AnalysisLink>}
      {stored?.kind === 'rejudge' && !original && <p>{t('原始引用指向读时核对。', 'The original reference points to a rules check on read.')}</p>}
      <div className="analysis-actions">
        <AnalysisLink href={versions} anchor="report-version-directory">{t('查看已存版本', 'Browse saved versions')}</AnalysisLink>
        {data.kind !== 'read_time' && <AnalysisLink href={readTime} anchor="report-read-time">{t('读时规则核对', 'Check rules on read')}</AnalysisLink>}
        <Link className="analysis-link" to={workspaceHref(runLink, language)}><BookOpen aria-hidden="true" />
          {t('运行原件', 'Run source')}</Link>
      </div>
    </section>}
    <ReportQuestions rows={rows} hideModeBar />
  </>
}

const palette: Record<QuestionStatus, string> = {
  passed: '#317b6a', failed: '#b94d5a', pending: '#b47a2a', missing: '#737b87', unverified: '#7e7198',
}

function displayRate(value: number | null, t: AnalysisCopy) {
  return value === null ? t('无可判样本', 'No judged sample') : `${value.toFixed(1)}%`
}

function ReportPie({ distribution }: { distribution: ReturnType<typeof reportStats>['distribution'] }) {
  const { t } = useAnalysis()
  let angle = 0
  const wedges = pieAngles(distribution)
  const stops = wedges.map(wedge => {
    const start = angle
    angle += wedge.degrees
    return `${palette[wedge.state]} ${start}deg ${angle}deg`
  })
  return stops.length ? <figure className="analysis-pie" role="img" aria-label={wedges.map(wedge =>
    `${statusText(wedge.state, t)} ${wedge.size}`).join(' · ')}
    style={{ '--analysis-pie': `conic-gradient(${stops.join(', ')})` } as CSSProperties} />
    : <p>{t('无可判样本', 'No judged sample')}</p>
}

function ReportBars({ stats, filterCategory }: {
  stats: ReturnType<typeof reportStats>; filterCategory: (category?: string) => void
}) {
  const { t } = useAnalysis()
  return <div className="analysis-bars" aria-label={t('分类通过率', 'Pass rate by category')}>
    <div className="analysis-bar-axis" aria-hidden="true">{[100, 75, 50, 25, 0].map(value => <span key={value}>{value}%</span>)}</div>
    {Array.from(new Set(stats.all.map(item => item.category)), category => {
      const rows = stats.categories.get(category) ?? []
      const passed = rows.filter(item => item.status === 'passed').length
      const percent = rate(passed, rows.length)
      return <button key={category ?? ''} className="analysis-bar" type="button" onClick={() => filterCategory(category)}
        aria-label={`${category ?? t('未分类', 'Unclassified')} · ${displayRate(percent, t)} · ${passed}/${rows.length}`}>
        <span className="analysis-bar-column">
          <b style={{ '--bar-height': `${percent ?? 0}%` } as CSSProperties}>{displayRate(percent, t)}</b>
          {percent !== null && percent > 0 && <i style={{ height: `${percent}%` }} />}
        </span>
        <span>{category ?? t('未分类', 'Unclassified')}</span>
      </button>
    })}
  </div>
}

export function ReportQuestions({ rows, comparison, hideModeBar = false }: { rows: ReportQuestion[]; comparison?: ReportComparison; hideModeBar?: boolean }) {
  const { t } = useAnalysis()
  const [params, setParams] = useSearchParams()
  const { state } = useLocation()
  const view = params.get('view') === 'questions' ? 'questions' : 'overview'
  const chart = params.get('chart') === 'pie' ? 'pie' : 'bars'
  const decided = params.get('judged') === 'true'
  const filter = params.get('status') ?? 'all'
  const category = params.get('category')
  const search = params.get('q') ?? ''
  const page = Math.max(1, Number(params.get('page')) || 1)
  const selected = params.get('question')
  const stats = reportStats(rows, decided)
  const independentlySelected = filter === 'pending' || filter === 'missing' || filter === 'unverified'
  // The independent filters stay available while the chart is using the decided denominator.
  const visible = (independentlySelected ? stats.all : stats.scoped).filter(item =>
    (filter === 'all' || item.status === filter) && (category === null || (item.category ?? '') === category) &&
    (item.id + ' ' + (rows.find(row => row.id === item.id)?.question ?? '')).toLowerCase().includes(search.toLowerCase()))
  const size = 12
  const currentPage = Math.min(page, Math.max(1, Math.ceil(visible.length / size)))
  const current = visible.find(item => item.id === selected)
  const detail = rows.find(item => item.id === current?.id && !item.controlled)
  const evidenceCheck = params.get('evidence_check')
  const identifiedCheck = detail?.checks?.find(check => check.id === evidenceCheck)
  const failed = rows.filter(item => item.status === 'failed' && !item.controlled)
  const regressions = new Map(comparison?.side === 'candidate'
    ? comparison.stats.regressions.map(item => [item.case_id, item.critical]) : [])
  const priority = [...failed].sort((left, right) => {
    const rank = (id: string) => regressions.get(id) ? 0 : regressions.has(id) ? 1 : 2
    return rank(left.id) - rank(right.id)
  })
  const pending = stats.all.filter(item => item.status === 'pending').length
  function change(values: Record<string, string | null>) {
    const next = new URLSearchParams(params)
    for (const [key, value] of Object.entries(values)) {
      if (value === null) next.delete(key)
      else next.set(key, value)
    }
    setParams(next, { replace: true, preventScrollReset: true, state })
  }
  function show(status: string, category: string | null = null) {
    change({ view: 'questions', status, category, q: null, page: null, question: null, evidence_check: null })
  }
  return <>
    {!hideModeBar && <div className="analysis-mode-bar">
      <RunSegments items={[["overview", t('报告概览', 'Report overview')], ["questions", t('逐题结果', 'Question results')]]}
        selected={view} onChange={next => change({ view: next })} label={t('报告视图', 'Report view')} />
    </div>}
    {view === 'overview' ? <div key="overview" className="analysis-stack kei-panel-enter">
      <div className="analysis-overview-grid">
        <section className="analysis-card">
          <header><h2>{chart === 'pie' ? t('评测结果', 'Evaluation results') : t('分类通过率', 'Pass rate by category')}</h2>
            <RunSegments items={[["pie", t('饼图', 'Pie')], ["bars", t('柱状图', 'Bars')]]} selected={chart}
              onChange={next => change({ chart: next })} label={t('图表类型', 'Chart type')} /></header>
          <div className="analysis-filters">
            <RunSegments items={[["all", `${t('全部', 'All')} ${stats.all.length}`], ["decided", `${t('已判', 'Decided')} ${stats.decided.length}`]]}
              selected={decided ? 'decided' : 'all'} onChange={next => change({ judged: next === 'decided' ? 'true' : null,
                status: null, category: null, page: null, question: null })} label={t('通过率分母', 'Pass rate denominator')} />
            <button type="button" className="analysis-pill" onClick={() => show('pending')}>{statusText('pending', t)} {pending}</button>
          </div>
          <div key={chart + ':' + String(decided)} className="analysis-chart kei-panel-enter">
            {chart === 'bars' ? <ReportBars stats={stats} filterCategory={item => show('all', item ?? '')} />
              : <ReportPie distribution={stats.distribution} />}
            <div className="analysis-metric"><span>{decided ? t('已判题通过率', 'Decided pass rate') : t('全部题通过率', 'Overall pass rate')}</span>
              <strong>{displayRate(rate(stats.counts.passed, stats.scoped.length), t)}</strong>
              <span>{stats.counts.passed} / {stats.scoped.length} {t('题', 'questions')}</span></div>
          </div>
          <div className="analysis-legend">
            {questionStates.filter(state => state !== 'unverified' && state !== 'missing' || stats.counts[state] > 0)
              .map(state => <button type="button" className="analysis-link" key={state} data-result={state} onClick={() => show(state)}>
                <span />{statusText(state, t)} <strong>{stats.counts[state]}</strong></button>)}
          </div>
        </section>
        <section className="analysis-card">
          <header><h2>{t('优先核对', 'Review first')}</h2><button type="button" className="analysis-link" onClick={() => show('failed')}>
            {t('全部未通过', 'All failures')} <ChevronRight aria-hidden="true" /></button></header>
          {comparison ? <>
            <p>{comparison.side === 'baseline' ? t('当前为基线侧', 'Baseline side') : t('当前为候选侧', 'Candidate side')}
              {' · '}{comparison.baseline} → {comparison.candidate}</p>
            <AnalysisLink href={comparison.href} anchor="report-verified-basis">
              {t('冻结基线依据', 'Frozen baseline evidence')} · {comparison.baselineVersion}</AnalysisLink>
            <p>{comparison.stats.effective.length > 0
              ? <>{t('有效配对通过率', 'Valid paired pass rate')} · {comparison.stats.baseline}/{comparison.stats.effective.length}
                {' → '}{comparison.stats.candidate}/{comparison.stats.effective.length}</>
              : t('暂无可比较的已判题', 'No comparable judged questions')}</p>
          </> : <p>{t('当前报告未提供已核对的同条件基线。', 'This report has no verified matching baseline.')}</p>}
          {priority.length ? priority.slice(0, 2).map(row => <div key={row.id} className="analysis-row" data-question={row.id}>
            {row.href ? <AnalysisLink href={row.href} anchor={'failed-' + row.id}>{row.question ?? row.id}</AnalysisLink> : row.id}
            <span data-result="failed">{regressions.has(row.id)
              ? regressions.get(row.id) ? t('关键退步', 'Critical regression') : t('退步', 'Regression')
              : statusText(row.status, t)}</span>
          </div>) : <p>{t('此范围没有已判未通过的题。', 'There are no decided failures in this scope.')}</p>}
        </section>
      </div>
      <section className="analysis-card">
        <header><h2>{t('各类题目表现', 'Performance by category')}</h2><button className="analysis-link" type="button" onClick={() => show('all')}>
          {t('查看全部题目', 'View all questions')} <ChevronRight aria-hidden="true" /></button></header>
        <div className="analysis-categories">{Array.from(new Set(stats.all.map(item => item.category)), label => {
          const items = stats.categories.get(label) ?? []
          const passed = items.filter(item => item.status === 'passed').length
          const failedCount = items.filter(item => item.status === 'failed').length
          const pendingCount = items.length - passed - failedCount
          const total = Math.max(items.length, 1)
          return <button type="button" key={label ?? ''} onClick={() => show('all', label ?? '')}>
            <div className="analysis-cat-head">
              <span>{label ?? t('未分类', 'Unclassified')}</span>
              <strong>{displayRate(rate(passed, items.length), t)}</strong>
            </div>
            <div className="analysis-cat-strip" aria-hidden="true">
              <i className="is-pass" style={{ width: `${(passed / total) * 100}%` }} />
              <i className="is-fail" style={{ width: `${(failedCount / total) * 100}%` }} />
              <i className="is-wait" style={{ width: `${(pendingCount / total) * 100}%` }} />
            </div>
            <small>{passed} / {items.length}</small>
          </button>
        })}</div>
        {stats.controlled.length > 0 && <p>{t('受控题另列', 'Controlled questions shown separately')} · {stats.controlled.length}</p>}
      </section>
    </div> : <section key="questions" className="analysis-card kei-panel-enter">
      <header><h2>{t('逐题结果', 'Question results')}</h2>
        <RunSegments items={[["all", t('全部', 'All')], ["decided", t('已判', 'Decided')]]} selected={decided ? 'decided' : 'all'}
          onChange={next => change({ judged: next === 'decided' ? 'true' : null, status: null, page: null, question: null })}
          label={t('题目范围', 'Question scope')} /></header>
      <div className="analysis-filters">
        <select aria-label={t('结果筛选', 'Filter verdict')} value={filter}
          onChange={event => change({ status: event.currentTarget.value, page: null, question: null })}>
          <option value="all">{t('全部结果', 'All verdicts')}</option>
          {questionStates.map(state => <option value={state} key={state}>{statusText(state, t)}</option>)}
        </select>
        {category !== null && <button type="button" className="analysis-pill" onClick={() => change({ category: null, page: null, question: null })}>
          {category || t('未分类', 'Unclassified')} ×</button>}
        <AnalysisSearch key={search} search={search} submit={value => change({ q: value || null, page: null, question: null })}
          label={t('搜索题号或关键词', 'Search by question ID or keyword')} />
      </div>
      <RunSegments items={[["distribution", t('分布', 'Distribution')], ["list", t('列表', 'List')]]}
        selected={params.get('rows') === 'list' ? 'list' : 'distribution'} onChange={value => change({ rows: value })}
        label={t('逐题展示', 'Question display')} />
      <div key={(params.get('rows') === 'list' ? 'list' : 'dist') + ':' + currentPage + ':' + filter + ':' + String(decided)}
        className={(params.get('rows') === 'list' ? 'analysis-question-list' : 'analysis-distribution') + ' kei-panel-enter'}>
        {visible.slice((currentPage - 1) * size, currentPage * size).map(item => <button type="button" key={item.id}
          className="analysis-question" data-result={item.status} aria-pressed={item.id === selected}
          onClick={() => change({ question: item.id })}>
          <span>{item.id}</span><small>{statusText(item.status, t)}</small>
        </button>)}
      </div>
      {!visible.length && <p role="status">{t('没有匹配的题目。', 'No questions match these filters.')}</p>}
      {visible.length > size && <AnalysisPager start={(currentPage - 1) * size + 1} end={Math.min(currentPage * size, visible.length)}
        total={visible.length} previous={currentPage > 1 ? () => change({ page: String(currentPage - 1), question: null }) : undefined}
        next={currentPage * size < visible.length ? () => change({ page: String(currentPage + 1), question: null }) : undefined} />}
      {detail && <div className="analysis-card analysis-case kei-panel-enter" key={detail.id}>
        <h3>{detail.question ?? detail.id}</h3><p data-result={detail.status}>{statusText(detail.status, t)}</p>
        {detail.detail && <p>{detail.detail}</p>}{detail.rounds?.length ? <ul>{detail.rounds.map((round, index) => <li key={index}>{round}</li>)}</ul> : null}
        {Boolean(detail.checks?.length) && <details open={identifiedCheck ? true : undefined}><summary>{t('查看各项检查', 'View individual checks')}</summary>
          <ul>{detail.checks?.map(check => <li key={check.id} id={`report-check-${detail.id}-${check.id}`} tabIndex={-1}>
            {check === identifiedCheck && <EvidenceFocus id={`report-check-${detail.id}-${check.id}`} />}
            <AnalysisLink href={check.href} anchor={`diagnosis-${detail.id}-${check.id}`}>
            {check.id} · {statusText(check.status, t)}</AnalysisLink>
            <span className="analysis-actions">{check.review && <AnalysisLink href={check.review} anchor={`report-review-${detail.id}-${check.id}`}>
              {t('人工复核', 'Human review')}</AnalysisLink>}
              {check.retest && <AnalysisLink href={check.retest} anchor={`report-retest-${detail.id}-${check.id}`}>
                {t('问题复测', 'Retest')}</AnalysisLink>}</span></li>)}</ul></details>}
        {detail.href && <AnalysisLink href={detail.href} anchor={'diagnosis-' + detail.id}>{t('打开问题诊断', 'Open diagnosis')}</AnalysisLink>}
        {(detail.review || detail.retest) && <div className="analysis-actions">
          {detail.review && <AnalysisLink href={detail.review} anchor={'report-review-' + detail.id}>{t('人工复核', 'Human review')}</AnalysisLink>}
          {detail.retest && <AnalysisLink href={detail.retest} anchor={'report-retest-' + detail.id}>{t('问题复测', 'Retest')}</AnalysisLink>}
        </div>}
      </div>}
      {evidenceCheck && !identifiedCheck && <p role="status">{t('无法定位已登记的检查。', 'The recorded check could not be located.')}</p>}
    </section>}
  </>
}
