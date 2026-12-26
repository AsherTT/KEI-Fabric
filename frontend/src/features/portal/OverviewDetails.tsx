import { useQuery } from '@tanstack/react-query'
import { ArrowLeft, ChevronRight } from 'lucide-react'
import { useState, type ReactNode } from 'react'
import { Link } from 'react-router'
import {
  ProjectRequestError, readOverviewResult, readOverviewRunRecord, readOverviewTrial, readRunRecord,
  listSuiteVersions, readSuiteVersion, type OverviewResultRef, type OverviewRun,
} from '@/api/client'
import { denominator, overviewDate, percentage, rate, type OverviewBasis } from './OverviewTrend'
import { workspaceHref, workspaceText, type WorkspaceLanguage } from './workspaceNavigation'
import { projectRunsHref } from './projectRunRoutes'
import type { ReviewPanel } from './OverviewReviews'

export type Copy = (zh: string, en: string) => string
export type CaseFilter = 'all' | 'passed' | 'failed' | 'pending'
export type ResultPanel = { kind: 'result'; result: OverviewResultRef; filter: CaseFilter }
  | { kind: 'comparison'; result: OverviewResultRef; filter: 'all' | 'regressions' }
export type OverviewPanel = ResultPanel | { kind: 'basis' } | { kind: 'suites'; suite?: string; version?: string }
  | { kind: 'runs'; run?: Pick<OverviewRun, 'id' | 'kind' | 'assessment_id'> }
  | ReviewPanel

const detailReadOptions = {
  // A missing child triggers a project access recheck. Keep its error when the
  // project gate remounts this dialog, while revalidating successful cached reads.
  retryOnMount: false,
  refetchOnMount: 'always' as const,
}

export function OverviewLoad({ pending, error, retry, t, children }: {
  pending: boolean; error: Error | null; retry: () => unknown; t: Copy; children: ReactNode
}) {
  if (error) {
    const missing = error instanceof ProjectRequestError && [401, 403, 404].includes(error.status)
    return <div className="p01-notice" role="status">
      <p>{missing ? t('记录不可用或当前账号无权查看。', 'This record is unavailable or access is required.')
        : t('暂时无法读取。', 'Unable to load this data.')}</p>
      {!missing && <button type="button" className="p01-link" onClick={retry}>{t('重试读取', 'Retry')}</button>}
    </div>
  }
  if (pending) return <p className="p01-notice kei-delayed-status" role="status">{t('正在读取…', 'Loading…')}</p>
  return children
}

function judgment(value: string, t: Copy) {
  if (value === 'passed') return t('通过', 'Passed')
  if (value === 'failed') return t('未通过', 'Failed')
  return t('待判', 'Unjudged')
}

function caseReason(value: string, t: Copy) {
  if (value === 'missing_case') return t('该版本未提供同题证据', 'This version has no evidence for this question')
  if (value === 'no_single_verdict') return t('多轮结果未冻结整题结论', 'No frozen question verdict across rounds')
  return t('检查项结论见下方原始依据', 'See the stored checks below')
}

export function activityOrigin(origin: OverviewRun['origin'], t: Copy) {
  return {
    product_execution: t('产品实跑', 'Product execution'),
    import_declaration: t('导入声明', 'Imported declaration'),
    unverified_record: t('未核运行记录', 'Unverified run record'),
    trial: t('试跑批次', 'Trial batch'),
    queue: t('本机队列', 'Local queue'),
  }[origin]
}

export function activityStatus(status: string, t: Copy) {
  if (status === 'completed' || status === 'exec_completed') return t('执行结束', 'Execution finished')
  if (status === 'succeeded') return t('执行结束', 'Execution finished')
  if (status === 'running' || status === 'exec_running') return t('运行中', 'Running')
  if (status === 'queued' || status === 'exec_queued') return t('排队中', 'Queued')
  if (status === 'failed') return t('执行失败', 'Execution failed')
  if (status === 'unknown') return t('执行状态未知', 'Execution status unknown')
  if (status === 'cancelled' || status === 'exec_cancelled') return t('已取消', 'Cancelled')
  return status
}

function StoredRun({ project, id, expected, t }: { project: string; id: string; expected?: string | null; t: Copy }) {
  const run = useQuery({
    ...detailReadOptions,
    queryKey: ['overview-record', project, id, expected],
    queryFn: ({ signal }) => readOverviewRunRecord(project, id, signal, expected),
  })
  const record = run.data?.snapshot.evidence
  return <OverviewLoad pending={run.isPending} error={run.error} retry={run.refetch} t={t}>
    {record && (expected && run.data!.sha256 !== expected
      ? <p role="status">{t('原始运行版本不匹配。', 'The stored run version does not match.')}</p>
      : <dl className="p01-source">
        <dt>{t('原始运行', 'Stored run')}</dt><dd>{record.run_id}</dd>
        <dt>{t('采集来源', 'Recorded source')}</dt><dd>{record.collector ?? record.source}</dd>
        <dt>{t('执行状态', 'Execution status')}</dt><dd>{activityStatus(record.status, t)}</dd>
        <dt>{t('记录的回答', 'Recorded answer')}</dt>
        <dd className="p01-answer">{(record.execution ? record.final_output_summary : record.annotations?.answer?.text)
          || t('没有保存回答', 'No answer was saved')}</dd>
      </dl>)}
  </OverviewLoad>
}

export function ResultDetails({ project, panel, basis, language, select }: {
  project: string; panel: ResultPanel; basis: OverviewBasis; language: WorkspaceLanguage
  select: (panel: ResultPanel) => void
}) {
  const t = (zh: string, en: string) => workspaceText(language, zh, en)
  const { result, filter } = panel
  const stored = useQuery({
    ...detailReadOptions,
    queryKey: ['overview-result', project, result.source, result.id, result.sha256, result.variant],
    queryFn: ({ signal }) => readOverviewResult(project, result, signal),
  })
  const detail = stored.data
  const paired = panel.kind === 'comparison' ? detail?.comparison : undefined
  const rows = detail?.cases.filter(row => filter === 'all' || row.verdict === filter)
  const variants = detail?.variants.filter(item => panel.kind === 'result' || item.variant !== paired?.baseline.variant)
  const current = detail?.result
  return <OverviewLoad pending={stored.isPending || (stored.isFetching && !stored.isError)}
    error={stored.error} retry={stored.refetch} t={t}>
    {current && <>
      <p className="p01-context">{current.version ?? current.variant ?? t('版本未登记', 'Version unavailable')}
        {' · '}{t('结果记录时间', 'Result recorded')}{' '}{overviewDate(current.recorded_at, language)}</p>
      <dl className="p01-source">
        <dt>{t('冻结结果', 'Frozen result')}</dt><dd>{current.id}{current.variant && ' · ' + current.variant}</dd>
        <dt>{t('评测集', 'Test set')}</dt>
        <dd>{current.standard.suite_title ?? current.standard.suite_id} · {current.standard.suite_version_id}</dd>
        <dt>{t('判定规则', 'Rules')}</dt><dd>{current.standard.rule_id} · {current.standard.rule_version_id}</dd>
        <dt>{t('全部题目', 'All questions')}</dt><dd>{current.counts.passed}/{denominator(current, 'all')} · {percentage(rate(current, 'all'))}</dd>
        <dt>{t('已判题目', 'Judged questions')}</dt><dd>{current.counts.passed}/{denominator(current, 'judged')} · {percentage(rate(current, 'judged'))}</dd>
        <dt>{t('待判', 'Unjudged')}</dt><dd>{current.counts.pending}</dd>
      </dl>
      {!!variants?.length && <div className="p01-variants" aria-label={t('比较版本', 'Compared versions')}>
        {variants.map(variant => <button className="p01-pill" key={variant.variant}
          type="button" aria-pressed={variant.variant === current.variant}
          onClick={() => select({ ...panel, result: variant, filter: 'all' })}>
          {variant.variant}{variant.version && variant.variant !== variant.version && ' · ' + variant.version}
        </button>)}
      </div>}
      {detail.baseline && <p className="p01-context">{t('可比基线', 'Comparable baseline')}
        {' · '}{detail.baseline.version ?? detail.baseline.variant} · {percentage(rate(detail.baseline, basis))}</p>}
      {panel.kind === 'comparison' ? (paired ? <ComparisonEvidence project={project} paired={paired}
        candidate={current.version ?? current.variant} onlyRegressions={filter === 'regressions'} t={t} />
        : <p className="p01-notice" role="status">{t('该版本没有可核对的比较。', 'No traceable comparison for this version.')}</p>)
        : rows?.length ? <div className="p01-detail-rows">
        {rows.map(row => <details key={row.id}>
          <summary><b>{row.id}</b><span data-verdict={row.verdict}>{judgment(row.verdict, t)}</span></summary>
          <CaseEvidence project={project} row={row} t={t} />
        </details>)}
      </div> : <p className="p01-notice" role="status">{t('该范围没有题目。', 'No questions in this scope.')}</p>}
    </>}
  </OverviewLoad>
}

type OverviewDetail = Awaited<ReturnType<typeof readOverviewResult>>

function CaseEvidence({ project, row, t }: { project: string; row: OverviewDetail['cases'][number]; t: Copy }) {
  const batch = row.batch_path?.split('/')
  const assessment = batch?.at(-3)
  const batchId = batch?.at(-1)
  return <>
    {row.reason && <p>{caseReason(row.reason, t)}</p>}
    {row.report_path && <p className="p01-context">{t('原始报告', 'Stored report')} · {row.report_path.split('/').at(-1)}</p>}
    {assessment && batchId && <EvidenceDisclosure label={t('查看试跑批次', 'View trial batch')}>
      <TrialDetails project={project} assessment={assessment} id={batchId} t={t} />
    </EvidenceDisclosure>}
    {row.rounds.map(round => <section key={round.number} className="p01-round">
      <h3>{t('第 ' + round.number + ' 轮', 'Round ' + round.number)} · {judgment(round.verdict, t)}</h3>
      {round.reason && <p>{round.reason}</p>}
      {round.execution_outcome && <p>{t('执行结果', 'Execution outcome')} · {round.execution_outcome}</p>}
      {round.attempts > 0 && <p>{t('实际尝试', 'Recorded attempts')} · {round.attempts}</p>}
      {round.checks.length > 0 && <ul>{round.checks.map(check => <li key={check.id}>
        <b>{check.id}</b> · {judgment(check.verdict, t)} · {check.reason}
      </li>)}</ul>}
      {round.run_id && <SourceDisclosure project={project} id={round.run_id} expected={round.run_sha256} t={t} />}
    </section>)}
  </>
}

function comparisonStatus(status: 'comparable' | 'limited' | 'incomparable', t: Copy) {
  return {
    comparable: t('条件可比', 'Comparable'),
    limited: t('可比依据不足', 'Limited comparability'),
    incomparable: t('条件不可比', 'Not comparable'),
  }[status]
}

function ComparisonEvidence({ project, paired, candidate, onlyRegressions, t }: {
  project: string; paired: NonNullable<OverviewDetail['comparison']>; candidate: string | null
  onlyRegressions: boolean; t: Copy
}) {
  const rows = onlyRegressions ? paired.cases.filter(item => item.regressed) : paired.cases
  const baseline = paired.baseline.version ?? paired.baseline.variant
  return <div className="p01-paired-comparison">
    <p className="p01-context">{t('基线', 'Baseline')} {baseline} · {t('候选', 'Candidate')} {candidate}
      {' · '}{comparisonStatus(paired.comparability, t)}</p>
    {rows.length ? <div className="p01-detail-rows">
      {rows.map(item => <details key={item.candidate.id}>
        <summary><b>{item.candidate.id}</b>{judgment(item.baseline.verdict, t)} → {judgment(item.candidate.verdict, t)}
          {' · '}{item.regressed ? t('退步', 'Regressed') : comparisonStatus(item.comparability, t)}</summary>
        <div className="p01-comparison-sides">
          <section aria-label={t('基线原证据', 'Baseline evidence')}>
            <h3>{t('基线', 'Baseline')} · {baseline}</h3>
            <CaseEvidence project={project} row={item.baseline} t={t} />
          </section>
          <section aria-label={t('候选原证据', 'Candidate evidence')}>
            <h3>{t('候选', 'Candidate')} · {candidate}</h3>
            <CaseEvidence project={project} row={item.candidate} t={t} />
          </section>
        </div>
        <h3>{t('比较条件', 'Comparison conditions')}</h3>
        <p>{comparisonStatus(item.comparability, t)}</p>
        {item.differences.length > 0 && <ul className="p01-condition-list">{item.differences.map(change =>
          <li key={change.field + '/' + change.round}>
            <b>{change.field}</b> · {{
              allowed: t('已声明变更', 'Declared change'),
              unexpected: t('未声明变更', 'Undeclared change'),
              unverified: t('缺少可核对依据', 'Evidence unavailable'),
            }[change.disposition]}
            {change.round != null && ' · ' + t('第 ' + change.round + ' 轮', 'Round ' + change.round)}
            <div>{change.baseline?.sha256 ?? '—'} → {change.candidate?.sha256 ?? '—'}</div>
          </li>
        )}</ul>}
      </details>)}
    </div> : <p className="p01-notice" role="status">{t('该范围没有可确认的退步题。', 'No confirmed regressions in this scope.')}</p>}
  </div>
}

function SourceDisclosure({ project, id, expected, t }: { project: string; id: string; expected: string | null; t: Copy }) {
  return <EvidenceDisclosure label={t('查看原答和运行来源', 'View recorded answer and source')}>
    <StoredRun project={project} id={id} expected={expected} t={t} />
  </EvidenceDisclosure>
}

function EvidenceDisclosure({ label, children }: { label: string; children: ReactNode }) {
  const [expanded, setExpanded] = useState(false)
  return <details onToggle={event => setExpanded(event.currentTarget.open)}>
    <summary>{label}</summary>
    {expanded && children}
  </details>
}

export function SuiteDetails({ project, suite, version, t, select }: {
  project: string; suite?: string; version?: string; t: Copy
  select: (suite?: string, version?: string) => void
}) {
  const sets = useQuery({
    ...detailReadOptions,
    queryKey: ['overview-suites', project],
    queryFn: ({ signal }) => listSuiteVersions(project, signal),
    enabled: !(suite && version),
  })
  const current = useQuery({
    ...detailReadOptions,
    queryKey: ['overview-suite', project, suite, version],
    queryFn: ({ signal }) => readSuiteVersion(project, suite!, version!, signal),
    enabled: Boolean(suite && version),
  })
  if (suite && version) return <>
    <button className="p01-link" type="button" onClick={() => select()}><ArrowLeft aria-hidden="true" />
      {t('全部评测集', 'All test sets')}</button>
    <OverviewLoad pending={current.isPending} error={current.error} retry={current.refetch} t={t}>
      {current.data && <>
        <h3>{current.data.title} · {current.data.version_id}</h3>
        <p>{t('题本规则', 'Test set rules')} · {current.data.rule.id} · {current.data.rule.version_id}</p>
        <div className="p01-detail-rows">
          {current.data.cases.map(row => <details key={row.id}>
            <summary><b>{row.id}</b><span>{row.input_text}</span></summary>
            <p>{row.expected}</p>
            {row.source && current.data!.sources.filter(source => source.source_id === row.source?.source_id
              && source.version_id === row.source.version_id && source.page === row.source.page).map(source =>
              <blockquote key={source.sha256}>{source.title} · {source.page}<br />{source.text}</blockquote>)}
          </details>)}
        </div>
      </>}
    </OverviewLoad>
  </>
  return <OverviewLoad pending={sets.isPending} error={sets.error} retry={sets.refetch} t={t}>
    {sets.data?.length ? <div className="p01-detail-rows">
      {sets.data.map(item => <button className="p01-detail-link" key={item.suite_id + '/' + item.version_id}
        type="button" onClick={() => select(item.suite_id, item.version_id)}>
        <b>{item.title}</b><span>{item.version_id}</span><ChevronRight aria-hidden="true" />
      </button>)}
    </div> : <p className="p01-notice">{t('尚未发布评测集。', 'No published test sets yet.')}</p>}
  </OverviewLoad>
}

function TrialDetails({ project, assessment, id, t }: { project: string; assessment: string; id: string; t: Copy }) {
  const trial = useQuery({
    ...detailReadOptions,
    queryKey: ['overview-trial', project, assessment, id],
    queryFn: ({ signal }) => readOverviewTrial(project, assessment, id, signal),
  })
  return <OverviewLoad pending={trial.isPending} error={trial.error} retry={trial.refetch} t={t}>
    {trial.data && <>
      <p>{t('试跑批次', 'Trial batch')} · {id}</p>
      <p>{t('冻结计划', 'Frozen plan')} · {assessment}</p>
      <p>{activityStatus('execution_state' in trial.data.batch ? trial.data.batch.execution_state : trial.data.batch.status, t)}</p>
      <p>{t('执行尝试', 'Attempts')} · {trial.data.attempts}</p>
    </>}
  </OverviewLoad>
}

function QueueDetails({ project, id, t }: { project: string; id: string; t: Copy }) {
  const job = useQuery({
    ...detailReadOptions,
    queryKey: ['overview-queue', project, id],
    queryFn: ({ signal }) => readRunRecord(project, id, signal),
  })
  return <OverviewLoad pending={job.isPending} error={job.error} retry={job.refetch} t={t}>
    {job.data && <>
      <p>{t('本机队列', 'Local queue')} · {id}</p>
      <p>{job.data.version_id} · {activityStatus(job.data.status, t)}</p>
      {job.data.attempts.map(attempt => <p key={attempt.number}>
        {t('执行尝试', 'Attempt')} {attempt.number} · {activityStatus(attempt.status, t)}
      </p>)}
    </>}
  </OverviewLoad>
}

export function ActivityDetails({ project, run, t, language }: {
  project: string; run: NonNullable<Extract<OverviewPanel, { kind: 'runs' }>['run']>; t: Copy; language: WorkspaceLanguage
}) {
  const entry = run.kind === 'trial'
    ? run.assessment_id ? projectRunsHref(project, { kind: 'trial', id: run.id, assessment: run.assessment_id }) : null
    : projectRunsHref(project, { kind: run.kind, id: run.id })
  const link = entry && <Link className="text-link" to={workspaceHref(entry, language)}>
    {t('在评测运行中查看', 'Open in evaluation runs')}</Link>
  if (run.kind === 'record') return <><StoredRun project={project} id={run.id} t={t} />{link}</>
  if (run.kind === 'trial' && run.assessment_id) {
    return <><TrialDetails project={project} assessment={run.assessment_id} id={run.id} t={t} />{link}</>
  }
  if (run.kind === 'queue') return <><QueueDetails project={project} id={run.id} t={t} />{link}</>
  return <p className="p01-notice">{t('运行缺少可回查来源。', 'No traceable run source.')}</p>
}
