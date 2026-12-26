import { useRef, useState, type ReactNode } from 'react'
import { Link, useLocation, useNavigate } from 'react-router'
import { Dialog } from 'radix-ui'
import { ArrowLeft, ArrowRight, BookOpen, Bot, Clock, Database, FileText, ListFilter, Network, X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import type { ProjectRunBatch, ProjectRunEvidence, RunRecord } from '@/api/client'
import { activityOrigin } from './OverviewDetails'
import { formatRunMillis, RunProgressView, RunSegments, RunVerdicts, runStatus, stopReason, type Copy } from './ProjectRunBoard'
import { projectRunsHref, type ProjectRunRoute } from './projectRunRoutes'
import { workspaceHref, type WorkspaceLanguage } from './workspaceNavigation'
import { analysisRunHref } from './analysisRoutes'

type Step = ProjectRunEvidence['steps'][number]
type Material = NonNullable<Step['retrieved']>[number]
type Page = ProjectRunEvidence['excerpts'][number]
type Location = NonNullable<Material['location']>
type SourceTarget = 'compare' | { location: Location; digest?: string | null }
type Fee = NonNullable<ProjectRunEvidence['fees']>[number]

function elapsed(start: string | null | undefined, end: string | null | undefined, t: Copy) {
  const window = timeWindow(start, end)
  if (!window) return t('未知', 'Unknown')
  return formatRunMillis(window.to - window.from, t('zh', 'en') === 'en' ? 'en' : 'zh')
}

function locationKey(page: Location) {
  return JSON.stringify([page.source_id, page.version_id, page.page])
}

export function pageName(page: Location, t: Copy) {
  return `${page.source_id} · ${page.version_id} · ${t('第', 'p. ')}${page.page}${t(' 页', '')}`
}

export function stepName(step: Step, t: Copy) {
  const known: Record<string, [string, string]> = {
    retrieval: ['检索', 'Retrieval'], rerank: ['重排', 'Rerank'], model: ['生成', 'Generation'],
    tool: ['工具', 'Tool'], node: ['步骤', 'Step'], lookup: ['资料查询', 'Lookup'],
    marker: ['本机动作', 'Local action'], evaluator: ['判定', 'Evaluation'],
  }
  return step.label || (known[step.kind] ? t(...known[step.kind]) : step.kind)
}

function StepIcon({ kind }: { kind: string }) {
  if (kind === 'retrieval' || kind === 'lookup' || kind === 'tool') return <Database aria-hidden="true" />
  if (kind === 'rerank') return <ListFilter aria-hidden="true" />
  if (kind === 'model') return <Bot aria-hidden="true" />
  return <Network aria-hidden="true" />
}

function verdict(value: NonNullable<ProjectRunEvidence['verdict']>, t: Copy) {
  const labels = {
    passed: t('通过', 'Passed'), failed: t('未通过', 'Failed'),
    pending: t('待复核', 'Pending'), not_applicable: t('不适用', 'Not applicable'),
  }
  return <span className="project-run-verdict" data-verdict={value.result}>
    {labels[value.result]} · {value.source === 'stored' ? t('已存原判', 'Stored original verdict')
      : t('读取时核对', 'Checked on read')} · {value.rules_version}
  </span>
}

function Excerpt({ page, t }: { page: Page; t: Copy }) {
  return <article className="project-run-excerpt">
    <h4>{page.title}</h4><p>{pageName(page, t)}</p><blockquote>{page.text}</blockquote>
    <small>{t('原文摘要', 'Excerpt digest')} <code>{page.sha256}</code></small>
  </article>
}

function SourceDialog({ evidence, target, close, t }: {
  evidence: ProjectRunEvidence; target: SourceTarget; close: () => void; t: Copy
}) {
  const original = target === 'compare' ? evidence.answer?.citation : target.location
  const digest = target === 'compare' ? null : target.digest
  const page = original && evidence.excerpts.find(item => locationKey(item) === locationKey(original) &&
    (!digest || item.sha256 === digest))
  const conflicting = !page && original && digest && [...evidence.references, ...evidence.excerpts]
    .some(item => locationKey(item) === locationKey(original) && item.sha256 !== digest)
  return <Dialog.Root open onOpenChange={open => { if (!open) close() }}>
    <Dialog.Portal>
      <Dialog.Overlay className="project-run-dialog-backdrop" />
      <Dialog.Content className="project-run-dialog">
        <header><Dialog.Title>{t('核对原文', 'Compare excerpts')}</Dialog.Title>
          <Dialog.Close asChild><Button variant="outline" aria-label={t('关闭原文', 'Close excerpts')}><X /></Button></Dialog.Close>
        </header>
        <Dialog.Description>{evidence.id} · {evidence.version}</Dialog.Description>
        <div className="project-run-excerpts">
          <section><h3>{original ? t('观察页与引用', 'Observed page or citation') : t('实收原文', 'Observed excerpts')}</h3>
            {original ? page ? <Excerpt page={page} t={t} /> : <p>{pageName(original, t)} · {conflicting
              ? t('原文摘要不一致', 'Excerpt digest mismatch') : t('原文缺失', 'Excerpt unavailable')}</p>
              : evidence.excerpts.length ? evidence.excerpts.map(item => <Excerpt key={locationKey(item)} page={item} t={t} />)
                : <p>{t('本次没有可校验的实收原文。', 'No verified excerpts were saved for this attempt.')}</p>}
          </section>
          <section><h3>{t('冻结参考原文', 'Frozen reference excerpts')}</h3>
            {evidence.references.length ? evidence.references.map(item => <Excerpt key={locationKey(item)} page={item} t={t} />)
              : <p>{t('暂无冻结参考原文。', 'No frozen reference excerpt is available.')}</p>}
          </section>
        </div>
      </Dialog.Content>
    </Dialog.Portal>
  </Dialog.Root>
}

function Materials({ materials, open, t }: {
  materials: Material[] | null | undefined; open: (page: SourceTarget, trigger: HTMLButtonElement) => void; t: Copy
}) {
  if (!materials) return <span>{t('未采集', 'Not captured')}</span>
  if (!materials.length) return <span>{t('已确认空', 'Confirmed empty')}</span>
  return <ul className="project-run-materials">{materials.map((item, index) => <li key={index}>
    {item.location ? <button type="button" className="project-run-link"
      onClick={event => { if (item.location) open({ location: item.location, digest: item.excerpt_sha256 }, event.currentTarget) }}>
      {pageName(item.location, t)}</button>
      : <span>{[item.source_id, item.source_version_id, item.chunk_id, item.chunk_version_id].filter(Boolean).join(' · ')}</span>}
  </li>)}</ul>
}

export function timeWindow(start?: string | null, end?: string | null) {
  if (!start || !end) return null
  const startMs = Date.parse(start), endMs = Date.parse(end)
  const remainder = (time: string) => Number(`0.${/\.(\d{3}(\d+))/.exec(time)?.[2] ?? '0'}`)
  const from = startMs + remainder(start), to = endMs + remainder(end)
  return Number.isFinite(from) && to >= from ? { from, to } : null
}

export function Timeline({ evidence, selected, select, language, t }: {
  evidence: ProjectRunEvidence; selected?: string; select: (step: string) => void; language: WorkspaceLanguage; t: Copy
}) {
  const windows = evidence.steps.map(step => timeWindow(step.started_at, step.ended_at))
  const observed = windows.filter(window => window !== null)
  const attempt = timeWindow(evidence.started_at, evidence.ended_at)
  const domain = attempt ?? (observed.length ? {
    from: Math.min(...observed.map(window => window.from)),
    to: Math.max(...observed.map(window => window.to)),
  } : null)
  const span = domain ? domain.to - domain.from : 0
  return <div className="project-run-timeline" aria-label={t('步骤时间轴', 'Step timeline')}>
    {domain ? <div className="project-run-time-scale">
      <small>{attempt ? t('尝试内', 'Within attempt') : t('已观测时段', 'Observed window')}</small>
      <div aria-hidden="true">{(span > 0 ? [0, 0.5, 1] : [0]).map(ratio =>
        <span key={ratio}>{formatRunMillis(ratio * span, language)}</span>)}</div>
    </div> : <p>{t('没有可定位的步骤起止时间。', 'No comparable step timing was recorded.')}</p>}
    <ol>{evidence.steps.map((step, index) => {
      const window = windows[index]
      const positioned = domain && window && window.from >= domain.from && window.to <= domain.to
      const extent = positioned && span > 0 ? 100 * (window.to - window.from) / span : 0
      const offset = positioned && span > 0 ? 100 * (window.from - domain.from) / span : 0
      const abnormal = Boolean(step.issue || ['failed', 'timeout', 'rejected'].includes(step.status))
      return <li key={step.id}><button type="button" aria-pressed={step.id === selected} data-issue={abnormal}
        onClick={() => select(step.id)}>
        <span className="project-run-time-step"><StepIcon kind={step.kind} /> {stepName(step, t)}</span>
        <span aria-hidden="true" className="project-run-time-track" data-axis={Boolean(domain)}>
          {positioned && <span data-instant={extent === 0} style={{ insetInlineStart: `${offset}%`, inlineSize: `${extent}%` }} />}
        </span>
        <span>{window ? positioned ? formatRunMillis(window.to - window.from, language)
          : t('时间不可比', 'Timing not comparable') : t('未采集', 'Not captured')}</span>
      </button></li>
    })}</ol>
  </div>
}

function FeePanel({ evidence, selected, select, language, detail, t }: {
  evidence: ProjectRunEvidence; selected?: string; select: (step: string) => void; language: WorkspaceLanguage;
  detail: ReactNode; t: Copy
}) {
  const labels: Record<Fee['state'], string> = {
    actual: t('实记', 'Recorded'), estimated: t('估算', 'Estimated'),
    reserved: t('预留', 'Reserved'), unknown: t('未知', 'Unknown'), inconsistent: t('证据不一致', 'Inconsistent evidence'),
  }
  const basis = (kind: Fee['scope']) => kind === 'participant' ? t('参与方', 'Participant') : t('判定方', 'Evaluator')
  const totals = new Map<string, { amount: bigint; currency: string; scope: Fee['scope']; state: Fee['state'] }>()
  for (const item of evidence.fees ?? []) {
    const amount = item.charge?.amount_micros
    if (amount === null || amount === undefined || !Number.isSafeInteger(amount) ||
      !item.charge || !['actual', 'estimated'].includes(item.state)) continue
    const key = [item.scope, item.charge.currency, item.state].join(':')
    const existing = totals.get(key)
    if (existing) existing.amount += BigInt(amount)
    else totals.set(key, { amount: BigInt(amount), currency: item.charge.currency, scope: item.scope, state: item.state })
  }
  const feeLine = (item: Fee) => <li key={item.id}>
    {basis(item.scope)} · {labels[item.state]}
    {item.charge?.amount_micros != null && ` · ${item.charge.currency} ${item.charge.amount_micros} ${t('微单位', 'microunits')}`}
    {item.reserved_micros != null && ` · ${item.charge?.currency ?? t('币种未知', 'Currency unknown')} ${item.reserved_micros} ${t('微单位', 'microunits')}`}
    {item.charge && ` · ${item.charge.source}`}
    {item.charge?.price_version && ` · ${item.charge.price_version}`}
    {item.usage?.tool_calls != null && ` · ${t('工具调用', 'Tool calls')} ${item.usage.tool_calls}`}
    {item.usage?.input_bytes != null && ` · ${t('输入字节', 'Input bytes')} ${item.usage.input_bytes}`}
    {item.usage?.output_bytes != null && ` · ${t('输出字节', 'Output bytes')} ${item.usage.output_bytes}`}
    <small><code>{item.id}</code></small>
  </li>
  const bound = evidence.fees?.filter(item => item.id === selected) ?? []
  return <div className="project-run-fees">
    {evidence.steps.length > 0 && <div className="project-run-time-detail">
      <Timeline evidence={evidence} selected={selected} select={select} language={language} t={t} />
      <div>
        {detail}
        {bound.length > 0 && <section aria-label={t('选中步骤费用', 'Selected step fees')}>
          <h3>{t('选中步骤费用', 'Selected step fees')}</h3><ul>{bound.map(feeLine)}</ul>
        </section>}
      </div>
    </div>}
    <h3>{t('本次尝试费用', 'Fees for this attempt')}</h3>
    {totals.size > 0 && <ul>{Array.from(totals, ([key, total]) => <li key={key}>
      {basis(total.scope)} · {labels[total.state]} · {total.currency} {total.amount.toString()} {t('微单位', 'microunits')}
    </li>)}</ul>}
    {evidence.fees?.length ? <details>
      <summary>{t('查看本次尝试费用明细', 'View attempt fee details')}</summary>
      <ul>{evidence.fees.map(feeLine)}</ul>
    </details> : <p>{t('本次没有可核对的费用。', 'No verifiable fees were recorded for this attempt.')}</p>}
  </div>
}

export function RunEvidenceView({ evidence, route, language, t, initial, remember }: {
  evidence: ProjectRunEvidence; route: ProjectRunRoute; language: WorkspaceLanguage; t: Copy
  initial?: { mode: 'flow' | 'fees'; step?: string }
  remember: (mode: 'flow' | 'fees', step?: string) => void
}) {
  const navigate = useNavigate()
  const location = useLocation()
  const [mode, setMode] = useState<'flow' | 'fees'>(initial?.mode ?? 'flow')
  const [selected, setSelected] = useState(evidence.steps.find(step => step.id === initial?.step)?.id ?? evidence.steps[0]?.id)
  const [source, setSource] = useState<SourceTarget>()
  const trigger = useRef<HTMLButtonElement>(null)
  function select(step: string) {
    setSelected(step)
    remember(mode, step)
  }
  function show(next: 'flow' | 'fees') {
    setMode(next)
    remember(next, selected)
  }
  function open(page: SourceTarget, button: HTMLButtonElement) {
    trigger.current = button
    setSource(page)
  }
  function close() {
    setSource(undefined)
    requestAnimationFrame(() => trigger.current?.focus())
  }
  const step = evidence.steps.find(item => item.id === selected)
  const answer = evidence.answer?.text ?? evidence.delivered_output
  const delivery = evidence.origin === 'trial' ? evidence.delivered_output : null
  const sameDelivery = delivery != null && delivery === answer
  const blackBox = !evidence.steps.length && !evidence.fees?.length &&
    !timeWindow(evidence.started_at, evidence.ended_at)
  const heading = evidence.origin === 'trial' ? t('单题试跑', 'Single trial')
    : evidence.origin === 'import_declaration' ? t('导入证据', 'Imported evidence') : t('运行记录', 'Run evidence')
  const querySteps = evidence.steps.filter(item => item.kind === 'lookup')
  const reportLocation = route.kind === 'attempt' ? { assessment: route.assessment, batch: route.id,
    round: route.round, attempt: route.attempt } : undefined
  const reportHref = workspaceHref(analysisRunHref(route.project, 'run-report', evidence.id, evidence.run_sha256, reportLocation), language)
  const retrieval = [t('检索返回', 'Retrieved'), 'retrieved'] as const
  const queryReturns = [t('资料查询返回', 'Lookup returns'), 'returned'] as const
  const lanes = [
    ...(querySteps.length && !evidence.steps.some(item => item.kind === 'retrieval' || item.retrieved != null) ? []
      : [retrieval]),
    ...(querySteps.length ? [queryReturns] : []),
    [t('重排保留', 'Reranked'), 'reranked'],
    [t('生成实收', 'Model context'), 'context'],
  ] as const
  const stepDetail = step && <div key={step.id} className="project-run-step-detail kei-panel-enter">
    <section><header><h3><StepIcon kind={step.kind} /> {stepName(step, t)}</h3><span>{runStatus(step.status, t)}</span></header>
      {step.issue && <p className="project-run-notice">{step.issue === 'inconsistent'
        ? t('同次证据绑定不一致。', 'Evidence bindings do not match this attempt.')
        : t('本次工具回执不可读。', 'The lookup receipt is unavailable.')}</p>}
      {step.input !== null && <p>{t('输入', 'Input')} · {step.input}</p>}
      {step.output !== null && <p>{t('输出', 'Output')} · {step.output}</p>}
      {step.receipt && <details><summary>{t('工具回执', 'Lookup receipt')}</summary>
        <code>{step.receipt}</code> · <code>{step.receipt_sha256}</code></details>}
      {(step.marker_receipts ?? []).map(receipt => <p key={receipt.receipt_id}>{t('本机动作回执', 'Local action receipt')}
        {' · '}<code>{receipt.receipt_id}</code> · <code>{receipt.effect_id}</code></p>)}
    </section>
    <section><h3>{t('资料依据', 'Material evidence')}</h3>
      <Materials materials={step.retrieved ?? step.reranked ?? step.context ?? step.returned} open={open} t={t} />
      {step.upstream.length > 0 && <ul>{step.upstream.map(id => <li key={id}>
        <button className="project-run-link" type="button" onClick={() => select(id)}>{t('已记录的依赖', 'Recorded dependency')} · {id}</button>
      </li>)}</ul>}
    </section>
  </div>
  return <div className="project-run-evidence">
    <div className="project-run-heading">
      <div><h1>{heading}</h1><p>{evidence.title} · {evidence.version}</p></div>
      <div className="project-run-actions">
      <Link id="run-report-entry" className="project-run-link" to={reportHref}
        state={{ analysisReturn: { href: location.pathname + location.search, anchor: 'run-report-entry', top: window.scrollY } }}>
        <FileText aria-hidden="true" />{t('查看评测报告', 'View evaluation report')}
      </Link>
      {evidence.references.length > 0 || evidence.excerpts.length > 0
        ? <Button variant="outline" onClick={event => open('compare', event.currentTarget)}>
          <BookOpen aria-hidden="true" />{t('核对原文', 'Compare excerpts')}</Button> : null}
      </div>
    </div>
    <div className="project-run-evidence-meta">
      <span>{evidence.case_id}</span>
      {route.kind === 'attempt' && <label>{t('第', 'Round ')}{route.round}{t(' 轮', '')}
        <select aria-label={t('选择尝试', 'Select attempt')} value={route.attempt}
          onChange={event => void navigate(workspaceHref(projectRunsHref(route.project, {
            ...route, attempt: Number(event.currentTarget.value),
          }), language))}>
          {(evidence.attempts ?? []).map(number => <option key={number} value={number}>{t('第', 'Attempt ')}{number}{t(' 次尝试', '')}</option>)}
        </select>
      </label>}
      <span>{t('记录状态', 'Record status')} · {runStatus(evidence.status, t)}</span>
      <span>{activityOrigin(evidence.origin, t)}</span>
      <details className="project-run-binding">
        <summary>{t('运行与绑定编号', 'Run and binding IDs')}</summary>
        <dl>
          <dt>{t('运行', 'Run')}</dt><dd><code>{evidence.id}</code></dd>
          <dt>{t('冻结计划', 'Frozen plan')}</dt><dd><code>{evidence.assessment_id}</code></dd>
          {evidence.batch_id && <><dt>{t('批次', 'Batch')}</dt><dd><code>{evidence.batch_id}</code></dd></>}
          <dt>{t('运行摘要', 'Run digest')}</dt><dd><code>{evidence.run_sha256}</code></dd>
        </dl>
      </details>
    </div>
    <section className="project-run-answer">
      <div className="project-run-answer-title"><h2>{evidence.question}</h2>
        {evidence.verdict && verdict(evidence.verdict, t)}</div>
      <div className="project-run-answer-body">
        <p><Bot aria-hidden="true" /> {sameDelivery && t('本轮最终交付', 'Final delivery for this round') + ' · '}
          <span>{answer ?? t('本次没有可回读的回答。', 'No answer was recorded for this attempt.')}</span></p>
        {evidence.answer?.citation && <button type="button" className="project-run-link"
          onClick={event => { if (evidence.answer?.citation) open({ location: evidence.answer.citation }, event.currentTarget) }}>
          <FileText aria-hidden="true" />{t('回答引用', 'Answer citation')} · {pageName(evidence.answer.citation, t)}
        </button>}
      </div>
      {delivery && !sameDelivery && <p>{t('本轮最终交付', 'Final delivery for this round')} · {delivery}</p>}
    </section>
    {evidence.steps.length > 0 && <div className="project-run-page-strip">
      {lanes.map(([label, field]) => {
        const observed = field === 'returned' ? querySteps : evidence.steps.filter(item =>
          item[field] != null && (field !== 'context' || item.kind === 'model'))
        return <section key={field}><h3>{label}</h3>
          {observed.length ? observed.map(item => <div key={item.id}>
            {observed.length > 1 && <small>{stepName(item, t)}</small>}
            {field === 'returned' && item.issue
              ? <span>{item.issue === 'inconsistent' ? t('回执不一致', 'Receipt mismatch') : t('回执不可读', 'Receipt unavailable')}</span>
              : <Materials materials={item[field]} open={open} t={t} />}
          </div>) : <span>{t('未采集', 'Not captured')}</span>}
        </section>
      })}
    </div>}
    {blackBox ? <section className="project-run-flow"><h3>{t('可读记录', 'Available record')}</h3>
      <p>{t('没有可观察的内部步骤、耗时或费用。', 'No internal steps, timing, or fees were observed.')}</p>
    </section> : <section className="project-run-flow">
      <div className="project-run-tools">
        <RunSegments<'flow' | 'fees'> items={[['flow', t('资料流向', 'Material flow')], ['fees', t('耗时与费用', 'Time and fees')]]}
          selected={mode} label={t('证据视图', 'Evidence view')} onChange={show} />
        <span className="project-run-time"><Clock aria-hidden="true" />{elapsed(evidence.started_at, evidence.ended_at, t)}</span>
      </div>
      <div key={mode} className="kei-panel-enter">
        {mode === 'fees' ? <FeePanel evidence={evidence} selected={selected} select={select} t={t}
          language={language} detail={stepDetail} />
          : evidence.steps.length > 0 ? <ol className="project-run-step-track">{evidence.steps.map((item, index) =>
            <li key={item.id} data-connected={index > 0 && item.upstream.includes(evidence.steps[index - 1].id)}>
              <button type="button" aria-pressed={selected === item.id}
                data-issue={Boolean(item.issue || ['failed', 'timeout', 'rejected'].includes(item.status))}
                onClick={() => select(item.id)}><span><StepIcon kind={item.kind} /></span>
                {stepName(item, t)}<small>{runStatus(item.status, t)}</small>
              </button>
            </li>)}</ol> : <p>{t('没有可观察的内部步骤。', 'No internal steps were observed.')}</p>}
      </div>
    </section>}
    {mode === 'flow' && stepDetail}
    {source && <SourceDialog evidence={evidence} target={source} close={close} t={t} />}
  </div>
}

export function RunBatchView({ data, route, language, t }: {
  data: ProjectRunBatch; route: Extract<ProjectRunRoute, { kind: 'trial' }>; language: WorkspaceLanguage; t: Copy
}) {
  const outcomes: Record<string, string> = {
    first_success: t('首次执行成功', 'Succeeded on first attempt'),
    recovered: t('重试后执行完成', 'Execution recovered'),
    degraded: t('降级交付', 'Fallback delivered'),
    failed: t('执行失败', 'Execution failed'),
    pending: t('执行结果待核', 'Execution outcome unverified'),
  }
  return <div className="project-run-batch">
    <header><h1>{data.title}</h1><p>{t('试跑批次', 'Trial batch')} · <code>{data.id}</code> · {data.version}</p>
      <p>{runStatus(data.state, t)}{data.stop_reason ? ' · ' + stopReason(data.stop_reason, t) : ''}</p></header>
    <RunProgressView progress={data.progress} t={t} />
    <RunVerdicts progress={data.progress} t={t} />
    <ul className="project-run-rounds">{data.rounds.map(round => <li key={round.number}>
      <div><strong>{data.case_id} · {t('第', 'Round ')}{round.number}{t(' 轮', '')}</strong>
        <span>{round.cohort === 'controlled' ? t('受控样本', 'Controlled') : t('普通样本', 'Normal')} · {runStatus(round.state, t)}
          {round.execution_outcome && outcomes[round.execution_outcome] && ' · ' + outcomes[round.execution_outcome]}</span>
      </div>
      {round.verdict && verdict(round.verdict, t)}
      <div className="project-run-actions">{round.attempts.map(number => <Link className="project-run-link" key={number}
        data-run-attempt={`${round.number}:${number}`} to={workspaceHref(projectRunsHref(route.project, {
          kind: 'attempt', assessment: route.assessment, id: route.id, round: round.number, attempt: number,
        }), language)}>{t('查看第', 'View attempt ')}{number}{t(' 次尝试', '')} <ArrowRight aria-hidden="true" /></Link>)}</div>
    </li>)}</ul>
  </div>
}

export function QueueRunView({ data, route, language, t }: {
  data: RunRecord; route: Extract<ProjectRunRoute, { kind: 'queue' }>; language: WorkspaceLanguage; t: Copy
}) {
  const attempt = data.attempts.find(item => item.number === route.attempt)
  return <div className="project-run-batch">
    <h1>{t('本机队列记录', 'Local queue record')}</h1><p><code>{data.id}</code> · {data.agent_id} · {data.version_id}</p>
    {route.attempt ? attempt ? <div className="project-run-notice">
      <h2>{t('第', 'Attempt ')}{attempt.number}{t(' 次尝试', '')} · {runStatus(attempt.status, t)}</h2>
      <p>{t('已记录耗时', 'Recorded elapsed')} · {elapsed(attempt.started_at, attempt.finished_at, t)}</p>
      <p>{t('本机队列没有可回读的题判、资料流向或单次费用。', 'The local queue has no saved question verdict, material flow, or per-attempt fees.')}</p>
      <Link className="project-run-link" to={workspaceHref(projectRunsHref(route.project, { kind: 'queue', id: data.id }), language)}>
        <ArrowLeft aria-hidden="true" />{t('返回队列详情', 'Back to queue details')}</Link>
    </div> : <p role="status">{t('找不到指定尝试。', 'The selected attempt was not found.')}</p> : <>
      <p>{runStatus(data.status, t)}</p><p>{data.input_text}</p>
      <ul className="project-run-rounds">{data.attempts.map(item => <li key={item.number}>
        <Link className="project-run-link" to={workspaceHref(projectRunsHref(route.project, {
          kind: 'queue', id: data.id, attempt: item.number,
        }), language)}>{t('查看第', 'View attempt ')}{item.number}{t(' 次尝试', '')} <ArrowRight aria-hidden="true" /></Link>
      </li>)}</ul>
    </>}
  </div>
}
