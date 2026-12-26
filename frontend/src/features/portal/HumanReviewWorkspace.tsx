import { useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react'
import { Link, useLocation } from 'react-router'
import {
  ArrowLeft, ArrowRight, BookOpen, ChevronLeft, ChevronRight, CircleCheck, CircleX, ClipboardCheck,
  ClipboardPen, Clock3, Code2, Expand, FileQuestion, History, Info, List, MessageSquareText, PenLine, RotateCcw, Scale,
} from 'lucide-react'
import { listWorkspaceReviews, overviewReviewResultKey, ProjectRequestError,
  readWorkspaceReview, recordWorkspaceReview, type ReviewActionEntry, type ReviewDestination,
  type LocalRetestSubmission, type ReviewMutation, type WorkspaceReview, type WorkspaceReviewItem, type WorkspaceReviewPage } from '@/api/client'
import { Button } from '@/components/ui/button'
import { Choice } from '@/components/ui/choice'
import { AnalysisBack, AnalysisDenied, AnalysisLink, AnalysisMismatch, AnalysisPager, AnalysisResult, AnalysisSearch,
  useAnalysis, useAnalysisRead, type AnalysisCopy } from './AnalysisUI'
import { analysisComparisonHref, analysisReportHref, problemRetestHref, reportsHref } from './analysisRoutes'
import { RunSegments } from './ProjectRunBoard'
import { isDefinitive, isDenied, positive, QualityDialog, useQualityAddress, useQualityWrite } from './QualityUI'
import { workspaceHref } from './workspaceNavigation'

type Draft = { reason: string; outcome?: 'pass' | 'fail' }
type Action = 'opinion' | 'withdraw' | ReviewDestination
export type ReviewMemory = { revision: string | null | undefined; drafts: Map<string, Draft>; pending: Map<string, ReviewMutation>;
  retests: Map<string, LocalRetestSubmission> }

const narrowQueue = matchMedia('(max-width: 760px)')
function subscribeQueue(change: () => void) {
  narrowQueue.addEventListener('change', change)
  return () => narrowQueue.removeEventListener('change', change)
}

const destinations: ReviewDestination[] = ['collect_evidence', 'question_error', 'challenge_score', 'development']
const destinationIcons = {
  collect_evidence: FileQuestion,
  question_error: ClipboardPen,
  challenge_score: Scale,
  development: Code2,
} as const
function destinationText(destination: ReviewDestination, t: AnalysisCopy) {
  const labels = {
    collect_evidence: ['补充证据', 'Collect evidence'], question_error: ['题目有误', 'Flag question'],
    challenge_score: ['质疑评分', 'Challenge score'], development: ['转交开发', 'Route to development'],
  } as const
  return t(labels[destination][0], labels[destination][1])
}

function reviewStatus(state: string, t: AnalysisCopy) {
  return state === 'open' ? t('待复核', 'Pending review') : state === 'closed' ? t('已结', 'Closed') : t('已撤销', 'Revoked')
}

function reviewIdentity(item: WorkspaceReviewItem, t: AnalysisCopy) {
  const label = {
    import: t('原判', 'Original judgment'), rejudge: t('重判', 'Rejudgment'),
    baseline: t('比较基线', 'Comparison baseline'), candidate: t('比较候选', 'Comparison candidate'),
  }[item.source_kind]
  return [label, item.variant, item.source_id.slice(0, 8), t(`第 ${item.round} 轮`, `Round ${item.round}`), item.criterion]
    .filter(Boolean).join(' · ')
}

function clearReviewDrafts(memory: ReviewMemory, item: string) {
  for (const key of memory.drafts.keys()) if (key.startsWith(item + '/')) memory.drafts.delete(key)
  memory.pending.delete(item)
}

function reviewSource(detail: WorkspaceReview, project: string) {
  const { anchor, report_id: report, report_sha256: digest } = detail.evidence
  if (anchor.source === 'comparison' && detail.comparison_candidate && detail.comparison_side) {
    return analysisComparisonHref(project, anchor.id, detail.comparison_candidate, anchor.sha256, {}, detail.comparison_side) +
      '&' + new URLSearchParams({ view: 'questions', q: anchor.case_id, question: anchor.case_id })
  }
  return report && digest && detail.report_kind ? analysisReportHref(project, { kind: detail.report_kind, id: report, digest }) : reportsHref(project)
}

function reviewIssue(detail: WorkspaceReview, project: string) {
  const { anchor } = detail.evidence
  return problemRetestHref(project, { source: anchor.source, source_id: anchor.id, source_sha: anchor.sha256,
    case_id: anchor.case_id, check: anchor.source === 'report' ? anchor.criterion : 'result:' + anchor.criterion,
    variant: anchor.variant ?? undefined, round: anchor.source === 'comparison' ? anchor.round : undefined })
}

function ReviewHistory({ detail }: { detail: WorkspaceReview }) {
  const [action, setAction] = useState<number>()
  const [fact, setFact] = useState<number>()
  const { project, t, language } = useAnalysis()
  const { item } = detail
  const result = useAnalysisRead(['review-history', item.id, detail.action_state.position, action, fact], signal =>
    readWorkspaceReview(project, item.id, signal, action, fact))
  const time = (value: string) => new Intl.DateTimeFormat(language, { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(value))
  function eventText(entry: ReviewActionEntry) {
    if (entry.action === 'route' && entry.destination) return destinationText(entry.destination, t)
    if (entry.action === 'withdraw') return t('撤回分流', 'Routing withdrawn')
    return entry.outcome === 'pass' ? t('人工通过', 'Human review passed') : t('人工未通过', 'Human review failed')
  }
  return <AnalysisResult result={result}>{data => <div className="quality-history">
    <h3>{t('人工操作', 'Human actions')}</h3>
    {data.actions.length ? <ul>{data.actions.map(event => <li key={event.event_id}>
      <strong>{eventText(event)}</strong> · {event.mine ? t('本人', 'You') : t('复核人', 'Reviewer')}
      {' · '}{time(event.received_at)}
      {event.reason && <p>{event.reason}</p>}
      <code>{event.event_id}</code>{event.target_event_id && <code>{t('原分流', 'Original routing')} {event.target_event_id}</code>}
    </li>)}</ul> : <p>{t('暂无人工操作。', 'No human actions recorded.')}</p>}
    {data.before_action && <Button type="button" variant="outline" onClick={() => setAction(data.before_action!)}>{t('较早操作', 'Earlier actions')}</Button>}
    {action && <Button type="button" variant="outline" onClick={() => setAction(undefined)}>{t('最新操作', 'Latest actions')}</Button>}
    <h3>{t('队列历史', 'Queue history')}</h3>
    <ul>{data.facts.map(event => <li key={event.revision}>
      {event.action === 'reopen' ? t('已复开', 'Reopened') : event.action === 'assign'
        ? t('更新指派', 'Assignment updated') : reviewStatus(event.state, t)} · {time(event.received_at)} · {t('修订', 'Revision')} {event.revision}
    </li>)}</ul>
    {data.before_fact && <Button type="button" variant="outline" onClick={() => setFact(data.before_fact!)}>{t('较早事实', 'Earlier queue entries')}</Button>}
    {fact && <Button type="button" variant="outline" onClick={() => setFact(undefined)}>{t('最新事实', 'Latest queue entries')}</Button>}
  </div>}</AnalysisResult>
}

function ReviewEvidence({ detail }: { detail: WorkspaceReview }) {
  const { t } = useAnalysis()
  const { evidence } = detail
  const { source } = evidence
  return <>
    <div className="quality-evidence-pair">
      <section className="quality-answer-box">
        <header><h3><MessageSquareText aria-hidden="true" />{t('助手回答', 'Assistant answer')}</h3></header>
        <p>{evidence.answer.text}</p>
        {evidence.answer.citation && <small>{evidence.answer.citation.source_id} · {evidence.answer.citation.version_id} · {evidence.answer.citation.page}</small>}
      </section>
      <section className="quality-source-box">
        <header>
          <h3><BookOpen aria-hidden="true" />{t('参考原文', 'Reference text')}{source ? <small> · {t('第', 'p. ')}{source.page}{t(' 页', '')}</small> : ''}</h3>
          {source && <QualityDialog title={t('精读原文', 'Read source')} trigger={<button type="button" className="analysis-link quality-proof-btn">
            <Expand aria-hidden="true" />{t('精读原文', 'Read source')}</button>}>
            <p>{source.title} · {source.source_id} · {source.version_id} · {t('页', 'p.')} {source.page}</p>
            <p className="quality-excerpt">{source.text}</p><code>{source.sha256}</code>
            <p>{t('主准则', 'Primary criterion')} · {evidence.anchor.criterion} · {evidence.condition}</p>
            <p>{evidence.rule_id} · {evidence.rule_version_id}</p>
          </QualityDialog>}
        </header>
        {source ? <p>{source.text}</p> : <p>{t('本次依据没有可读原文。', 'No source excerpt is available for this check.')}</p>}
      </section>
    </div>
    <div className="quality-criterion-row">
      <p className="quality-criterion"><Scale aria-hidden="true" /><span><strong>{t('判定标准', 'Criterion')}</strong> {evidence.condition}</span></p>
      <details className="quality-provenance"><summary>{t('冻结依据', 'Frozen evidence')}</summary>
        <dl><dt>{t('主准则', 'Primary criterion')}</dt><dd>{evidence.anchor.criterion}</dd>
          <dt>{t('评测集与规则', 'Test set and rule')}</dt><dd>{evidence.suite_id} · {evidence.suite_version_id} / {evidence.rule_id} · {evidence.rule_version_id}</dd>
          <dt>{t('运行与答复步骤', 'Run and answer step')}</dt><dd>{evidence.anchor.run_id} · {evidence.anchor.answer_step}</dd>
          <dt>{t('冻结标准摘要', 'Standard digest')}</dt><dd><code>{evidence.anchor.standard_sha256}</code></dd>
          <dt>{t('冻结答复摘要', 'Answer digest')}</dt><dd><code>{evidence.anchor.answer_sha256}</code></dd>
          {evidence.expected && <><dt>{t('期望结果', 'Expected result')}</dt><dd>{evidence.expected}</dd></>}
        </dl>
        {detail.secondary.map(other => <section key={other.criterion} className="quality-secondary">
          <strong>{other.criterion}</strong> · {other.condition} · {other.status}
          {other.source && <p>{other.source.source_id} · {other.source.version_id} · {other.source.page} · {other.source.text}</p>}
        </section>)}
      </details>
    </div>
    {!detail.basis_complete && <p className="quality-warning">{t('依据不完整，可登记补充证据。', 'Evidence is incomplete. You can request additional evidence.')}</p>}
  </>
}

function ReviewEditor({ detail, memory, changed, reportConflict, awaitingReceipt, skip, canSkip }: {
  detail: WorkspaceReview; memory: ReviewMemory; changed: (opinion: boolean, confirmedRevision?: number) => Promise<void>;
  reportConflict: (message: string, anchor?: WorkspaceReview['evidence']['anchor']) => void
  awaitingReceipt: boolean; skip?: (delta: number) => void; canSkip?: boolean
}) {
  const { project, t } = useAnalysis()
  const [choice, setChoice] = useState<Action>('opinion')
  const [editing, setEditing] = useState<Draft>()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const write = useQualityWrite()
  const { item, evidence, action_state: state } = detail
  const scope = `${item.id}/${state.revision}/`
  const current = memory.pending.get(item.id)
  const action = state.active_route && choice !== 'withdraw' ? 'opinion' : choice
  const draft = editing ?? memory.drafts.get(scope + action) ?? { reason: '' }
  const reasonLabel = action === 'opinion' ? t('裁定理由', 'Review reason')
    : action === 'withdraw' ? t('撤回理由', 'Withdrawal reason') : t('分流说明', 'Routing reason')

  useLayoutEffect(() => {
    if (detail.can_recover_action) return
    clearReviewDrafts(memory, item.id)
    setEditing(undefined)
  }, [detail.can_recover_action, item.id, memory])

  function select(action: Action) {
    setChoice(action)
    setEditing(undefined)
    setError('')
    reportConflict('')
  }

  function saveDraft(next: Draft) {
    memory.drafts.set(scope + action, next)
    setEditing(next)
  }

  async function submit(existing?: ReviewMutation) {
    if (busy || !detail.can_recover_action) return
    let body = existing
    const request = { anchor: evidence.anchor, expected_revision: state.revision, expected_position: state.position,
      confirmed: true as const, request_id: crypto.randomUUID(), reason: draft.reason.trim() }
    if (!body && request.reason) {
      if (action === 'opinion' && draft.outcome && detail.can_submit_opinion) body = { ...request, action, outcome: draft.outcome }
      else if (action === 'withdraw' && state.active_route?.mine) body = { ...request, action, target_event_id: state.active_route.event_id }
      else if (action !== 'opinion' && action !== 'withdraw' && detail.destinations.includes(action)) {
        body = { ...request, action: 'route', destination: action }
      }
    }
    if (!body) return
    memory.pending.set(item.id, body)
    setBusy(true)
    setError('')
    setNotice('')
    reportConflict('')
    try {
      let completed = false
      let confirmedRevision: number | undefined
      const saved = await write(signal => recordWorkspaceReview(project, item.id, body, signal), async (receipt, signal) => {
        const actual = await readWorkspaceReview(project, item.id, signal)
        if (!actual.can_recover_action || JSON.stringify(actual.evidence.anchor) !== JSON.stringify(evidence.anchor) ||
            !actual.actions.some(entry => entry.event_id === receipt.entry.event_id && entry.mine)) throw new ProjectRequestError(403)
        completed = actual.action_state.opinion?.event_id === receipt.entry.event_id
        if (awaitingReceipt && (!receipt.replayed || !completed || actual.item.revision !== body.expected_revision + 1)) {
          throw new ProjectRequestError(409)
        }
        if (completed && existing?.action === 'opinion') confirmedRevision = actual.item.revision
      })
      memory.pending.delete(item.id)
      const savedAction = body.action === 'route' ? body.destination : body.action
      if (savedAction === 'opinion') memory.drafts.delete(`${item.id}/${body.expected_revision}/${savedAction}`)
      if (savedAction === 'withdraw') memory.drafts.delete(scope + 'withdraw')
      setEditing(undefined)
      setNotice(t('已保存复核记录。', 'Review record saved.'))
      if (saved.entry.action === 'opinion' && !completed) {
        reportConflict(t('意见已保存，队列状态已有更新。', 'Opinion saved. The queue entry changed.'), evidence.anchor)
      }
      await changed(saved.entry.action === 'opinion' && completed && !existing, confirmedRevision)
    } catch (failure) {
      if (isDefinitive(failure)) {
        memory.pending.delete(item.id)
        if (isDenied(failure)) {
          clearReviewDrafts(memory, item.id)
          setEditing(undefined)
        }
        reportConflict(isDenied(failure) ? t('当前访问已失效，请重新读取。', 'Access changed. Read the record again.')
          : t('请求或复核状态已变化，请重新核对。', 'The review changed. Check its current state.'),
        failure instanceof ProjectRequestError && failure.status === 409 ? evidence.anchor : undefined)
        await changed(false)
      } else setError(t('尚未确认保存结果，请用原请求恢复。', 'The save outcome is unknown. Recover using the same request.'))
    } finally {
      setBusy(false)
    }
  }

  const recover = current && detail.can_recover_action && <Button type="button" disabled={busy} onClick={() => void submit(current)}>
    {busy ? t('正在核对提交…', 'Checking submission…') : t('恢复本次请求', 'Recover this request')}
  </Button>
  if (awaitingReceipt) return <div className="quality-review-editor">
    <p role="status">{t('尚未确认这次意见的回执，请核对原请求。', 'The opinion receipt is unconfirmed. Recover the original request.')}</p>
    {error && <p role="alert" className="quality-warning">{error}</p>}
    {recover}
  </div>

  const active = state.active_route
  const showForm = !current && ((action === 'withdraw' && active?.mine && item.can_continue) ||
    (action === 'opinion' && detail.can_submit_opinion) || (action !== 'opinion' && action !== 'withdraw' && detail.destinations.includes(action)))
  const form = showForm && <form onSubmit={event => { event.preventDefault(); void submit() }} className="quality-form">
    {action === 'opinion' && <div className="quality-decision-row">
      <h3><PenLine aria-hidden="true" />{t('人工结论', 'Human conclusion')}</h3>
      <RunSegments className={'quality-verdict-seg' + (draft.outcome ? ' is-' + draft.outcome : '')}
        items={[
          ['pass', <><CircleCheck aria-hidden="true" />{t('通过', 'Pass')}</>],
          ['fail', <><CircleX aria-hidden="true" />{t('未通过', 'Fail')}</>],
        ]}
        signature={t('通过', 'Pass')}
        selected={draft.outcome ?? ''} onChange={outcome => saveDraft({ ...draft, outcome: outcome as 'pass' | 'fail' })}
        label={t('人工结论', 'Human conclusion')} />
    </div>}
    <div className="quality-note-field">
      <label htmlFor="quality-review-reason">{reasonLabel}</label>
      <textarea id="quality-review-reason" rows={2} value={draft.reason} maxLength={2000} required disabled={busy}
        placeholder={t('写下支持结论的原文或规则…', 'Cite the source or rule behind your decision…')}
        onChange={event => saveDraft({ ...draft, reason: event.target.value })} />
    </div>
    <div className="quality-actions quality-form-foot">
      {action !== 'opinion' && <Button type="button" variant="outline" onClick={() => select('opinion')}>
        {t('返回裁定', 'Back to review')}</Button>}
      {canSkip && skip && action === 'opinion' && <button type="button" className="analysis-link quality-skip-btn" onClick={() => skip(1)}>
        {t('跳过', 'Skip')}
      </button>}
      <Button type="submit" className="quality-save-btn" disabled={busy || !draft.reason.trim() || action === 'opinion' && !draft.outcome}>
        {action === 'opinion' ? t('确认并下一题', 'Confirm and continue') : action === 'withdraw'
          ? t('确认撤回', 'Confirm withdrawal') : t('确认分流', 'Confirm routing')}<ArrowRight aria-hidden="true" /></Button>
    </div>
  </form>
  const hasEditorContent = Boolean(
    state.opinion ||
    active ||
    (item.can_continue && detail.actions_available && !current) ||
    (!detail.actions_available && item.can_continue) ||
    form ||
    error ||
    notice ||
    recover,
  )
  if (!hasEditorContent) {
    return <div className="quality-review-editor is-readonly" role="status">
      <p className="quality-readonly-note">
        <Info aria-hidden="true" />
        <span>
          {item.assignment === 'assigned'
            ? t('当前题目已指派给其他复核员，你当前可只读核对依据与记录。',
              'This item is assigned to another reviewer. You can inspect the evidence and history in read-only mode.')
            : t('当前账号仅可只读查看该复核项的依据与记录。',
              'Your current role can only inspect this review item in read-only mode.')}
        </span>
      </p>
    </div>
  }
  return <div className="quality-review-editor">
    {state.opinion && <p role="status">{state.opinion.outcome === 'pass' ? t('人工通过', 'Human review passed') : t('人工未通过', 'Human review failed')}
      {state.opinion.reason && ` · ${state.opinion.reason}`}</p>}
    {active ? <section className="quality-route-status"><strong>{t('已登记去向', 'Routing recorded')} · {active.destination && destinationText(active.destination, t)}</strong>
      {active.reason && <p>{active.reason}</p>}<p>{t('仍待复核。', 'Still pending review.')}</p>
      {active.mine && item.can_continue && action !== 'withdraw' && !current && <Button type="button" variant="outline"
        onClick={() => select('withdraw')}>{t('撤回分流', 'Withdraw routing')}</Button>}
    </section> : item.can_continue && detail.actions_available && !current && <div className="quality-destinations" role="group" aria-label={t('其他处理', 'More actions')}>
      {destinations.map(destination => {
        const Icon = destinationIcons[destination]
        return <Button key={destination} type="button" variant="outline" className="quality-dest-btn"
          aria-pressed={action === destination} disabled={!detail.destinations.includes(destination)}
          onClick={() => select(destination)}><Icon aria-hidden="true" />{destinationText(destination, t)}</Button>
      })}
    </div>}
    {!detail.actions_available && item.can_continue && <p role="status">{t('当前服务可读取复核记录，写入暂不可用。', 'Review records are readable. Saving is temporarily unavailable.')}</p>}
    {form}
    {error && <p role="alert" className="quality-warning">{error}</p>}
    {notice && <p role="status">{notice}</p>}
    {recover}
  </div>
}

function ReviewQuestion({ id, memory, queue, changed, skip }: {
  id: string; memory: ReviewMemory; queue: WorkspaceReviewPage; changed: (item: WorkspaceReviewItem) => Promise<void>; skip: (delta: number) => void
}) {
  const { params, update } = useQualityAddress()
  const { state, key } = useLocation()
  const { project, t } = useAnalysis()
  const [conflict, setConflict] = useState('')
  const conflictAnchor = useRef<WorkspaceReview['evidence']['anchor'] | undefined>(undefined)
  const focusedKey = useRef<string | undefined>(undefined)
  const expected = positive(params.get('revision'))
  const resultRef = params.get('result')
  const report = params.get('report_id')
  const reportSha = params.get('report_sha256')
  const caseId = params.get('case_id')
  const round = positive(params.get('round'))
  const criterion = params.get('criterion')
  const run = params.get('run_id')
  const result = useAnalysisRead(['workspace-review', id, expected, resultRef, report, reportSha, caseId, round, criterion, run], async signal => {
    const detail = await readWorkspaceReview(project, id, signal)
    const anchor = detail.evidence.anchor
    if ((resultRef && overviewReviewResultKey(anchor) !== resultRef) ||
      ((report || reportSha) && (detail.evidence.report_id !== report || detail.evidence.report_sha256 !== reportSha)) ||
      (caseId && anchor.case_id !== caseId) ||
      (round && anchor.round !== round) || (criterion && anchor.criterion !== criterion) || (run && anchor.run_id !== run)) {
      throw new AnalysisMismatch()
    }
    const changedRevision = !!expected && expected !== detail.item.revision
    const recovery = changedRevision && detail.item.can_continue &&
      JSON.stringify(conflictAnchor.current) === JSON.stringify(anchor)
    const pending = memory.pending.get(id)
    const awaitingReceipt = changedRevision && pending?.action === 'opinion' && pending.expected_revision === expected &&
      detail.item.state === 'closed' && detail.can_recover_action && detail.item.revision === pending.expected_revision + 1 &&
      detail.action_state.opinion?.mine === true && detail.action_state.opinion.close_revision === detail.item.revision &&
      JSON.stringify(pending.anchor) === JSON.stringify(anchor)
    if (changedRevision && !recovery && !awaitingReceipt) throw new AnalysisMismatch()
    return { detail, recovery, awaitingReceipt }
  })
  useLayoutEffect(() => {
    if (result.data?.recovery || result.error instanceof AnalysisDenied ||
      result.error instanceof AnalysisMismatch || isDenied(result.error)) {
      clearReviewDrafts(memory, id)
    }
  }, [id, memory, result.data?.recovery, result.error])
  return <article className="analysis-card quality-review-question kei-panel-enter">
    {conflict && <p role="alert" className="quality-warning">{conflict}</p>}
    <AnalysisResult result={result}>{({ detail, recovery, awaitingReceipt }) => {
    const index = queue.items.findIndex(item => item.id === id)
    const question = detail.evidence
    const editor = <ReviewEditor key={`${id}/${detail.item.revision}/${detail.action_state.position}`} detail={detail} memory={memory}
      awaitingReceipt={awaitingReceipt} reportConflict={(message, anchor) => { setConflict(message); conflictAnchor.current = anchor }}
      skip={skip} canSkip={queue.items.length > 1 && index >= 0 && index < queue.items.length - 1}
      changed={async (opinion, confirmedRevision) => {
        if (confirmedRevision !== undefined) {
          update({ item: id, revision: confirmedRevision, history: 'true', page: undefined, scope: undefined },
            false, { ...state, reviewFocus: { id, revision: confirmedRevision } })
        } else if (opinion) await changed(detail.item)
        else await result.refetch()
      }} />
    if (awaitingReceipt) return editor
    if (recovery) return <div className="analysis-notice">
      <p>{t(`已打开修订 ${expected}，当前为修订 ${detail.item.revision}。请核对后继续。`,
        `You opened revision ${expected}. Check current revision ${detail.item.revision} before continuing.`)}</p>
      <p>{reviewIdentity(detail.item, t)} · {question.question}</p>
      <Button type="button" onClick={() => {
        const revision = detail.item.revision
        conflictAnchor.current = undefined
        setConflict('')
        update({ revision }, false, { ...state, reviewFocus: { id, revision } })
      }}>{t(`核对当前修订 ${detail.item.revision}`, `Review current revision ${detail.item.revision}`)}</Button>
    </div>
    const origStatusIcon = question.check_status === 'passed'
      ? <CircleCheck aria-hidden="true" />
      : question.check_status === 'failed'
        ? <CircleX aria-hidden="true" />
        : <Clock3 aria-hidden="true" />
    const origStatusLabel = question.check_status === 'passed'
      ? t('原判通过', 'Originally passed')
      : question.check_status === 'failed'
        ? t('原判未通过', 'Originally failed')
        : t('原判待复核', 'Originally pending')
    const fullIdentity = reviewIdentity(detail.item, t) +
      (detail.comparison_side && detail.report_kind ? ' · ' + (detail.report_kind === 'import'
        ? t('原判', 'Original judgment') : t('重判', 'Rejudgment')) : '')
    return <>
      <header className="quality-question-header"><div className="quality-heading-line"><strong className="quality-case-id">{detail.item.case_id}</strong>
        <span className="quality-original" data-result={question.check_status} title={fullIdentity}>
          {origStatusIcon}{origStatusLabel}
        </span>
        <QualityDialog title={t('复核记录', 'Review history')} trigger={<Button type="button" variant="outline" className="quality-history-btn">
          <History aria-hidden="true" />{t('记录', 'History')}</Button>}>
          <p className="quality-history-origin">{fullIdentity}</p>
          <ReviewHistory detail={detail} />
        </QualityDialog></div>
        <div className="quality-question-pager">
          <Button variant="outline" type="button" className="quality-pager-btn" disabled={index <= 0} aria-label={t('上一题', 'Previous question')} onClick={() => skip(-1)}><ChevronLeft /></Button>
          {index >= 0 && <span>{index + 1} / {queue.items.length}</span>}
          <Button variant="outline" type="button" className="quality-pager-btn" disabled={index < 0 || index >= queue.items.length - 1}
            aria-label={t('下一题', 'Next question')} onClick={() => skip(1)}><ChevronRight /></Button>
        </div></header>
      <h2 id="review-question" tabIndex={-1} ref={heading => {
        if (heading && focusedKey.current !== key && state?.reviewFocus?.id === id &&
          (state.reviewFocus.revision === undefined || state.reviewFocus.revision === detail.item.revision)) {
          requestAnimationFrame(() => {
            if (!heading.isConnected || focusedKey.current === key) return
            heading.focus()
            if (document.activeElement === heading) focusedKey.current = key
          })
        }
      }}>{question.question}</h2>
      <ReviewEvidence detail={detail} />
      {editor}
      <div className="quality-actions quality-source-links">
        <AnalysisLink href={reviewSource(detail, project)} anchor="review-original-report">{t('评测报告', 'Evaluation report')}</AnalysisLink>
        <AnalysisLink href={reviewIssue(detail, project)} anchor="review-related-retest">{t('问题复测', 'Retest')}</AnalysisLink>
      </div>
    </>
  }}</AnalysisResult></article>
}

export function HumanReviewWorkspace({ memory }: { memory: ReviewMemory }) {
  const { t, project, access, language } = useAnalysis()
  const { params, update } = useQualityAddress()
  const location = useLocation()
  const narrow = useSyncExternalStore(subscribeQueue, () => narrowQueue.matches)
  const mode = params.get('view') === 'list' ? 'list' : 'question'
  const history = params.get('history') === 'true'
  const target = params.get('item') ?? undefined
  const [continuationNotice, setContinuationNotice] = useState('')
  const guardedRead = useQualityWrite()
  const filter = {
    history, search: (params.get('q') ?? '').slice(0, 64), result: params.get('result'),
    report_id: params.get('report_id'), report_sha256: params.get('report_sha256'),
    case_id: params.get('case_id'), round: positive(params.get('round')), criterion: params.get('criterion'),
    run_id: params.get('run_id'), page: positive(params.get('page')) ?? 1,
    page_size: mode === 'list' ? '10' as const : '6' as const, scope: params.get('scope'),
  }
  const result = useAnalysisRead(['workspace-reviews', filter], signal => listWorkspaceReviews(project, filter, signal))
  useLayoutEffect(() => {
    if (result.isSuccess && !result.data.write_role) {
      memory.drafts.clear()
      memory.pending.clear()
    }
  }, [memory, result.isSuccess, result.data])
  function choose(item: string) {
    setContinuationNotice('')
    update({ item, revision: undefined, view: undefined }, false, { ...location.state, reviewFocus: { id: item } })
  }
  async function continueReview(item: WorkspaceReviewItem) {
    try {
      const fresh = await guardedRead(signal => access.readAuthorizedProject(project, signal, () =>
        listWorkspaceReviews(project, { ...filter, scope: undefined, after_id: item.id, after_time: item.received_at }, signal)),
      async (page, signal) => {
        if (page.next_assigned) {
          const next = await readWorkspaceReview(project, page.next_assigned, signal)
          if (!next.item.can_continue) throw new AnalysisMismatch()
        }
      })
      if (fresh.next_assigned) {
        setContinuationNotice('')
        update({ item: fresh.next_assigned, revision: undefined, page: fresh.page, scope: fresh.scope ?? undefined },
          false, { ...location.state, reviewFocus: { id: fresh.next_assigned } })
        return
      }
      setContinuationNotice(t('意见已保存，后续没有可继续的本人复核。', 'Opinion saved. No later assigned review is available.'))
    } catch {
      setContinuationNotice(t('意见已保存，暂时无法核对下一题。', 'Opinion saved. Unable to verify the next review.'))
    }
    update({ item: item.id, revision: undefined, history: 'true', page: undefined, scope: undefined })
  }
  return <section className="quality-review">
    {location.state?.analysisReturn && <AnalysisBack fallback={reportsHref(project)} label={t('返回来源', 'Back to source')} />}
    <header className="analysis-title quality-title analysis-head-inline">
      <div className="analysis-title-lead">
        <h1 data-quality-heading tabIndex={-1}>{t('人工复核', 'Human review')}</h1>
        <RunSegments
          className="quality-mode-seg"
          items={[
            ['question', <><ClipboardCheck aria-hidden="true" />{t('逐题', 'Questions')}</>],
            ['list', <><List aria-hidden="true" />{t('列表', 'List')}</>],
          ]}
          signature={t('逐题', 'Questions')}
          selected={mode}
          label={t('复核视图', 'Review view')}
          onChange={view => update({ view, scope: undefined, page: undefined })}
        />
      </div>
      <div className="quality-head-actions">
        <Link className="analysis-btn-outline" to={workspaceHref(reportsHref(project), language)}>
          <ArrowLeft aria-hidden="true" />{t('评测报告', 'Report')}
        </Link>
        <Link className="quality-retest-pill" to={workspaceHref(problemRetestHref(project), language)}>
          <RotateCcw aria-hidden="true" />{t('问题复测', 'Retest')}
        </Link>
      </div>
    </header>
    {continuationNotice && <p role="status" className="analysis-notice">{continuationNotice}</p>}
    <AnalysisResult result={result}>{queue => {
      const selected = target ?? queue.items[0]?.id
      const index = queue.items.findIndex(item => item.id === selected)
      const first = (queue.page - 1) * Number(filter.page_size) + 1
      function page(number: number) { update({ page: number, scope: queue.scope ?? undefined, item: undefined, revision: undefined }, true) }
      const pager = <AnalysisPager total={queue.filtered_total} start={queue.filtered_total ? first : 0}
        end={queue.filtered_total ? first + queue.items.length - 1 : 0}
        previous={queue.page > 1 ? () => page(queue.page - 1) : undefined}
        next={queue.filtered_total >= first + queue.items.length ? () => page(queue.page + 1) : undefined} />
      const cards = queue.items.map(item => {
        const assignText = item.assignment === 'mine' ? t('本人', 'Mine') : item.assignment === 'assigned' ? t('已指派', 'Assigned') : t('未指派', 'Unassigned')
        return <button type="button" className="quality-queue-item" key={item.id}
          title={`${reviewIdentity(item, t)} · ${assignText}`}
          aria-current={selected === item.id ? 'true' : undefined} id={'quality-review-' + item.id} onClick={() => choose(item.id)}>
          <span><small>{item.case_id}</small><b>{item.case_title}</b></span>
          <ChevronRight aria-hidden="true" />
        </button>
      })
      return <>
        {queue.progress && <div className="quality-review-toolbar"><RunSegments items={[["open", `${t('待复核', 'Pending')} ${queue.progress.open}`],
          ['past', `${t('已结与撤销', 'Closed or revoked')} ${queue.progress.historical}`]]} selected={history ? 'past' : 'open'}
          label={t('队列状态', 'Queue status')} onChange={value => update({ history: value === 'past' ? 'true' : undefined,
            item: undefined, revision: undefined, page: undefined, scope: undefined })} />
          <label className="quality-progress"><progress max={Math.max(queue.progress.total, 1)} value={queue.progress.completed} />
            {t('已完成人审', 'Human reviews completed')} {queue.progress.completed} / {queue.progress.total}</label>
        </div>}
        {!queue.connected ? <p role="status" className="analysis-notice">{t('尚未确认本机人工复核来源。', 'The local review source has not been confirmed.')}</p>
          : <>
            {(filter.result || filter.case_id || filter.report_id) && <div className="quality-source-scope">
              {t('来源范围', 'Source scope')} · {filter.case_id ?? filter.report_id ?? filter.result?.split(':')[1]}
              <Button type="button" variant="outline" onClick={() => update({ item: undefined, revision: undefined,
                result: undefined, report_id: undefined, report_sha256: undefined,
                case_id: undefined, run_id: undefined, round: undefined, criterion: undefined,
                page: undefined, scope: undefined })}>{t('打开全部授权记录', 'Show all authorized records')}</Button>
            </div>}
            {queue.restart && <p role="status">{t('队列已更新，已回到第一页。', 'The queue changed. Showing the first page.')}</p>}
            {mode === 'list' ? <section key={'list:' + String(history)} className="analysis-card quality-list kei-panel-enter"><header><h2><List aria-hidden="true" />{t('复核列表', 'Review list')}</h2></header>
              <div className="analysis-filters"><AnalysisSearch search={filter.search} key={filter.search}
                label={t('查找题号', 'Find a question ID')} submit={q => update({ q: q || undefined, item: undefined, revision: undefined,
                  page: undefined, scope: undefined })} />
                <Choice
                  label={t('分类', 'Category')}
                  value={params.get('category') ?? ''}
                  items={[
                    ['', t('全部分类', 'All categories')],
                    ['unclassified', t('未分类', 'Unclassified')],
                  ]}
                  onChange={category => update({ category: category || undefined })}
                />
              </div>
              {cards.length ? <div className="quality-queue-items">{cards}</div> : <p role="status">{t('当前范围无匹配项。', 'No reviews match this scope.')}</p>}
              {pager}
            </section> : <div key={'question:' + String(history)} className="quality-review-grid kei-panel-enter">
              <details className="analysis-card quality-queue" open={!narrow || undefined}>
                <summary><List aria-hidden="true" />{t('复核队列', 'Review queue')}
                  {narrow && selected && <strong>{queue.items[index]?.case_id}</strong>}<span>{queue.filtered_total}</span></summary>
                {cards.length ? <div className="quality-queue-items">{cards}</div> : <p role="status">{t('当前范围无匹配项。', 'No reviews match this scope.')}</p>}
                {queue.filtered_total > Number(filter.page_size) && pager}
              </details>
              {selected && <ReviewQuestion id={selected} key={selected} memory={memory} queue={queue}
                skip={delta => { const item = queue.items[index + delta]; if (item) choose(item.id) }}
                changed={continueReview} />}
            </div>}
          </>}
      </>
    }}</AnalysisResult>
  </section>
}
