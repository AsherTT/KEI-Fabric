import { useEffect, useRef, type FormEvent } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { ArrowLeft, ArrowRight } from 'lucide-react'
import { Link } from 'react-router'
import { projectQuery, openIssue, openRetest, readCaseWorkflow, submitDiagnosis, workspaceCacheTimes,
  type DiagnosisReport, type ExperimentComparison,
} from '@/api/client'
import { AttemptEvidence } from './AttemptEvidence'
import { RegistryFailure } from './ProjectRegistry'
import { JudgedOutput, QualityActionError } from './Quality'
import { RetestResults } from './RetestResults'
import { distinctRecordLabels, findSource, registeredVersionLabels, sourceLabel, versionKey, versionName } from './recordLabels'
import { experimentHref, useNarrow } from './shared'

type CasePair = ExperimentComparison['cases'][number]
type Refresh = () => Promise<unknown>
type CaseTarget = { project: string; experiment: string; caseId: string }
const findCause = '找原因'

function useCaseWorkflow({ project, experiment, caseId }: CaseTarget, enabled: boolean, poll = false) {
  return useQuery({
    queryKey: ['case-workflow', project, experiment, caseId],
    queryFn: ({ signal }) => readCaseWorkflow(project, experiment, caseId, signal),
    enabled, ...workspaceCacheTimes,
    refetchInterval: ({ state }) => poll && state.status === 'success' && state.data?.diagnosis?.state === 'queued'
      ? 1000 : false,
  })
}

export function CaseWorkflowLink({ project, experiment, caseId, regressed }: CaseTarget & { regressed: boolean }) {
  const saved = useCaseWorkflow({ project, experiment, caseId }, !regressed)
  if (!regressed && !saved.data?.diagnosis) return null
  return <div className="case-actions">
    <Link className="btn small" to={experimentHref(project, experiment, 'quality', caseId) + '?repair=1'}>
      找原因并复测 <ArrowRight size={14} />
    </Link>
  </div>
}

function DiagnosisEvidence({ report }: { report: DiagnosisReport }) {
  const evidenceLabel = { available: '有运行记录', missing: '缺少运行记录', damaged: '运行记录校验失败' }
  const verification = { confirmed: '与原结果一致', different: '与原结果不同', budget_exhausted: '未重新评分' }
  return <div className="repair-diagnosis">
    <p><strong>{report.finding === 'failed_step_observed' ? '发现有步骤运行失败' : '现有记录无法确定哪一步出错'}</strong></p>
    <p>{evidenceLabel[report.evidence_status]} · {verification[report.verification.status]}</p>
    {report.failed_steps.length > 0 && <ul>{report.failed_steps.map(step => <li key={step.id}>
      {step.name}{step.error_code && <> · <code>{step.error_code}</code></>}
    </li>)}</ul>}
    <p>{report.next_check}</p>
  </div>
}

function OriginalEvidence({ project, comparison, pair, diagnosis }: {
  project: string; comparison: ExperimentComparison; pair: CasePair;
  diagnosis: Awaited<ReturnType<typeof readCaseWorkflow>>['diagnosis'];
}) {
  const { id, suite, baseline, candidate } = comparison.manifest
  const narrow = useNarrow()
  const original = diagnosis?.report?.comparison ?? pair
  const question = suite.cases.find(item => item.id === pair.case_id)!
  const location = diagnosis?.report ? diagnosis.report.source : question.source
  const source = findSource(suite.sources, location)
  const attempt = diagnosis?.attempt ?? original.candidate.attempt?.attempt
  return <aside className="repair-card repair-origin" aria-label="原始证据" tabIndex={narrow ? undefined : 0}>
    <h2>原始证据</h2>
    <p className="repair-question">{question.input_text}</p>
    <dl className="registry-version">
      <div><dt>这次使用的评测集</dt><dd><Link className="text-link" to={experimentHref(project, id)}>{suite.title}</Link></dd></div>
      <div><dt>预期回答</dt><dd>{question.expected}</dd></div>
    </dl>
    <div className="answers">
      <JudgedOutput label="改动前回答" name={versionName(baseline)} result={original.baseline} sources={suite.sources} />
      <JudgedOutput label={diagnosis?.report ? '查找原因时的回答' : '改动后回答'} name={versionName(candidate)}
        result={original.candidate} sources={suite.sources} />
    </div>
    {source ? <blockquote className="repair-source">
      <strong>{sourceLabel(source)}</strong>
      <p>{source.text}</p>
    </blockquote> : <p>这道题未附原文。</p>}
    {attempt && <AttemptEvidence project={project} experiment={id} version={candidate.id} caseId={pair.case_id} attempt={attempt} />}
    {diagnosis && <details className="run-evidence" open>
      <summary>查找原因的记录</summary>
      {diagnosis.report && <DiagnosisEvidence report={diagnosis.report} />}
    </details>}
    <details className="record-details">
      <summary>技术记录</summary>
      <dl className="registry-version">
        <div><dt>对比记录编号</dt><dd><code>{id}</code></dd></div>
        <div><dt>题目编号</dt><dd><code>{pair.case_id}</code></dd></div>
        <div><dt>评测集记录</dt><dd><code>{suite.suite_id} / {suite.version_id}</code></dd></div>
        {source && <div><dt>资料记录</dt><dd><code>{source.source_id} / {source.version_id}</code></dd></div>}
        {diagnosis && <div><dt>原因检查编号</dt><dd><code>{diagnosis.id}</code></dd></div>}
      </dl>
    </details>
  </aside>
}

function RegisterIssue({ project, diagnosisId, assignees, refresh }: {
  project: string; diagnosisId: string; assignees: string[]; refresh: Refresh;
}) {
  const submit = useMutation({
    mutationFn: (assignee: string) => openIssue(project, { diagnosis_id: diagnosisId, assignee }),
    onSuccess: refresh,
  })
  function register(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!submit.isPending) submit.mutate(String(new FormData(event.currentTarget).get('assignee')))
  }

  if (!assignees.length) return <p role="status">项目暂无可选负责人。</p>
  return <form className="repair-form" onSubmit={register}>
    <label>负责人<select name="assignee" required defaultValue="" disabled={submit.isPending}>
      <option value="">选择项目内负责人</option>
      {assignees.map(subject => <option value={subject} key={subject}>{subject}</option>)}
    </select></label>
    {submit.error && <QualityActionError error={submit.error} action="登记问题" />}
    <button className="primary" type="submit" disabled={submit.isPending}>
      {submit.isPending ? '正在登记…' : submit.isError ? '重试登记' : '登记问题'}
    </button>
  </form>
}

function EstablishRetest({ project, issue, comparison, caseId, refresh }: {
  project: string; issue: { id: string; assignee: string }; comparison: ExperimentComparison;
  caseId: string; refresh: Refresh;
}) {
  const { baseline, candidate, suite } = comparison.manifest
  const registry = useQuery(projectQuery(project))
  const cache = useQueryClient()
  const submit = useMutation({
    mutationFn: (body: Parameters<typeof openRetest>[2]) => openRetest(project, issue.id, body),
    onSuccess: () => Promise.all([refresh(), cache.invalidateQueries({ queryKey: ['project-experiments', project] })]),
  })
  const repairs = registry.data?.versions.filter(version => version.agent_id === candidate.agent_id &&
    version.id !== baseline.id && version.id !== candidate.id) ?? []
  const versionLabels = registry.data && registeredVersionLabels(registry.data)
  const passedCases = new Set(comparison.cases.filter(item => item.case_id !== caseId &&
    item.candidate.status === 'passed').map(item => item.case_id))
  const controls = suite.cases.filter(item => passedCases.has(item.id))
  const controlLabels = distinctRecordLabels(controls.map(item => item.input_text))
  function establish(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (submit.isPending) return
    const fields = new FormData(event.currentTarget)
    submit.mutate({ repair_version_id: String(fields.get('version')), control_case_id: String(fields.get('control')) })
  }

  return <>
    <dl className="registry-version repair-meta">
      <div><dt>问题单</dt><dd><code>{issue.id}</code></dd></div>
      <div><dt>负责人</dt><dd>{issue.assignee}</dd></div>
    </dl>
    {registry.isPending && <p role="status">正在读取可用于复测的版本…</p>}
    {registry.isError && <RegistryFailure error={registry.error} retry={() => void registry.refetch()} />}
    {registry.isSuccess && !repairs.length && <p role="status">这个 Agent 还没有登记可用于复测的其他版本。</p>}
    {!controls.length && <p role="status">改动后没有可用作对照的其他答对题目。</p>}
    {registry.isSuccess && repairs.length > 0 && controls.length > 0 && <form className="repair-form" onSubmit={establish}>
      <label>用于复测的修复版本<select name="version" required defaultValue="" disabled={submit.isPending}>
        <option value="">选择修复版本</option>
        {repairs.map(version => <option key={version.id} value={version.id}>
          {versionLabels?.get(versionKey(version.agent_id, version.id))}
        </option>)}
      </select></label>
      <label>改动后已答对的另一道题<select name="control" required defaultValue="" disabled={submit.isPending}>
        <option value="">选一道题检查修复有没有影响它</option>
        {controls.map((item, index) => <option value={item.id} key={item.id}>{controlLabels[index]}</option>)}
      </select></label>
      {submit.error && <QualityActionError error={submit.error} action="建立复测" />}
      <button className="primary" type="submit" disabled={submit.isPending}>
        {submit.isPending ? '正在建立…' : submit.isError ? '重试建立' : '建立两题复测'}
      </button>
    </form>}
  </>
}

export function CaseWorkflow({ project, comparison, pair, refreshComparison }: {
  project: string; comparison: ExperimentComparison; pair: CasePair; refreshComparison: () => void;
}) {
  const { id: experiment, candidate } = comparison.manifest
  const caseId = pair.case_id
  const workflow = useCaseWorkflow({ project, experiment, caseId }, true, true)
  const refresh = () => workflow.refetch()
  const diagnosis = workflow.data?.diagnosis
  const issue = workflow.data?.issue
  const retest = workflow.data?.retest
  const attempt = pair.candidate.attempt?.attempt
  const submission = useMutation({
    mutationFn: (sequence: number) => submitDiagnosis(project, {
      experiment_id: experiment, case_id: caseId, version_id: candidate.id, attempt: sequence, max_rechecks: 1,
    }),
    onSuccess: refresh,
  })
  const title = useRef<HTMLHeadingElement>(null)
  const step = useRef<HTMLHeadingElement>(null)
  const label = retest ? '发布判断' : issue ? '建立复测' : diagnosis?.report ? '登记问题' : findCause
  const stepTitle = retest?.decision ? '判断已记录' : label
  useEffect(() => {
    window.scrollTo(0, 0)
    title.current?.focus({ preventScroll: true })
  }, [])
  useEffect(() => {
    if (stepTitle !== findCause) step.current?.focus()
  }, [stepTitle])
  const back = experimentHref(project, experiment, 'quality', caseId)

  return <section className="standalone repair-workflow">
    <header>
      <Link className="text-link" to={back}><ArrowLeft size={15} />返回单题详情</Link>
      <h1 tabIndex={-1} ref={title}>找原因并复测</h1>
    </header>
    <div className="repair-layout">
      <section className="repair-card repair-step" aria-label="处理进度">
        <ol className="repair-steps" aria-label="处理步骤">
          {[findCause, '登记问题', '建立复测', '发布判断'].map(name => <li key={name}
            aria-current={name === label ? 'step' : undefined}>{name}</li>)}
        </ol>
        <h2 tabIndex={-1} ref={step}>{stepTitle}</h2>
        {workflow.isPending && <p role="status">正在读取处理记录…</p>}
        {workflow.isError && <RegistryFailure error={workflow.error} retry={() => void refresh()}
          unavailable="处理记录暂不可用。" notFound="这道题不存在或你没有访问权限。" />}
        {workflow.isSuccess && (retest && issue ? <RetestResults project={project} retest={retest} issue={issue}
          comparison={comparison} refresh={refresh} />
          : issue ? <EstablishRetest project={project} issue={issue} comparison={comparison} caseId={caseId} refresh={refresh} />
          : diagnosis?.report ? <RegisterIssue project={project} diagnosisId={diagnosis.id}
            assignees={workflow.data.assignees ?? []} refresh={refresh} />
          : diagnosis ? <div className="repair-actions">
            <p role="status">已提交原因检查，正在排队。</p>
            <button className="btn" type="button" disabled={workflow.isFetching} onClick={() => void refresh()}>刷新检查进度</button>
          </div> : pair.change === 'regressed' && attempt ? <div className="repair-actions">
            <p>检查改动后第 {attempt} 次答题的运行记录，并按当时的规则重新评分。</p>
            {submission.error && <QualityActionError error={submission.error} action="提交原因检查" />}
            <button className="primary" type="button" disabled={submission.isPending} onClick={() => submission.mutate(attempt)}>
              {submission.isPending ? '正在提交…' : submission.isError ? '重试检查' : '开始找原因'}
            </button>
            {submission.isError && <button type="button" className="btn" onClick={refreshComparison}>刷新答题结果</button>}
          </div> : <p role="status">这道题目前无需查找改错的原因。</p>)}
      </section>
      <OriginalEvidence project={project} comparison={comparison} pair={pair} diagnosis={workflow.isSuccess ? diagnosis : null} />
    </div>
  </section>
}
