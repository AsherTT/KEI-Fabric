import { useEffect, useRef, useState, type FormEvent } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Link } from 'react-router'
import { ProjectRequestError, readComparison, recordRetestDecision, saveAttempt, workspaceCacheTimes,
  type AttemptOutput, type CaseJudgment, type ExperimentComparison, type FrozenSource, type Retest, type RetestDecision,
} from '@/api/client'
import { RegistryFailure } from './ProjectRegistry'
import { answerText, JudgmentDetails, judgmentLabels, QualityActionError } from './Quality'
import { dateLabel, distinctRecordLabels, sourceLabel, versionName } from './recordLabels'
import { experimentHref, Status } from './shared'

const assessmentLabels = { pending: '待判断', hold: '暂缓', eligible: '可采纳' } as const
const outputKinds = { answer: '回答', not_run: '还没运行', timeout: '超时', run_failed: '运行失败', evaluation_failed: '没能评分' } as const
const decisionLabels = { hold: '暂缓', adoptable: '可采纳' } as const
type RetestCase = Retest['results']['wrong_case']
type OutputKind = keyof typeof outputKinds
type Refresh = () => Promise<unknown>
const manualReference = 'manual'

function CaseScore({ score, sources }: { score: CaseJudgment; sources: readonly FrozenSource[] }) {
  return <>
    <span className="repair-answer-text">{answerText(score)}</span>
    <Status value={judgmentLabels[score.status]} />
    <JudgmentDetails result={score} sources={sources} />
  </>
}

function ScoreTable({ rows, comparison, label }: {
  rows: RetestCase[]; comparison: ExperimentComparison; label: string;
}) {
  const { suite } = comparison.manifest
  return <table className="repair-results">
    <caption>{label}</caption>
    <thead><tr><th scope="col">题目</th><th scope="col">修复前</th><th scope="col">修复后</th></tr></thead>
    <tbody>{rows.map((row, index) => <tr key={row.case_id}>
      <th scope="row"><span>{index === 0 ? '原错题' : '对照题'} · <code>{row.case_id}</code></span>
        {suite.cases.find(item => item.id === row.case_id)?.input_text}</th>
      <td><CaseScore score={row.original} sources={suite.sources} /></td>
      <td><CaseScore score={row.repaired} sources={suite.sources} /></td>
    </tr>)}</tbody>
  </table>
}

function OutputEditor({ project, retest, row, label, sources, refresh, close }: {
  project: string; retest: Retest; row: RetestCase; label: string; sources: readonly FrozenSource[];
  refresh: Refresh; close: () => void;
}) {
  const [kind, setKind] = useState<OutputKind>('answer')
  const [citing, setCiting] = useState(false)
  const [reference, setReference] = useState(sources.length ? '' : manualReference)
  const sourceNames = distinctRecordLabels(sources.map(sourceLabel))
  const heading = useRef<HTMLHeadingElement>(null)
  const nextAttempt = (row.repaired.attempt?.attempt ?? 0) + 1
  useEffect(() => { heading.current?.focus() }, [])
  const save = useMutation({
    mutationFn: ({ output, attempt }: { output: AttemptOutput; attempt: number }) =>
      saveAttempt(project, retest.experiment_id, retest.repair_version_id, row.case_id, attempt, output),
    onSuccess: async () => { await refresh(); close() },
    onError: async (error) => {
      if (error instanceof ProjectRequestError && error.status === 409) await refresh()
    },
  })
  const conflict = save.error instanceof ProjectRequestError && save.error.status === 409
  const attempt = save.isError && !conflict ? (save.variables?.attempt ?? nextAttempt) : nextAttempt

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (save.isPending) return
    const fields = new FormData(event.currentTarget)
    const selectedSource = sources[Number(reference) - 1]
    const citation = !citing ? null : selectedSource ? {
      source_id: selectedSource.source_id, version_id: selectedSource.version_id, page: selectedSource.page,
    } : {
      source_id: String(fields.get('source')), version_id: String(fields.get('sourceVersion')), page: Number(fields.get('page')),
    }
    const output: AttemptOutput = kind === 'answer' ? {
      kind, text: String(fields.get('answer')), citation,
    } : { kind: 'missing', reason: kind }
    save.mutate({ output, attempt })
  }

  return <form className="repair-form repair-editor" onSubmit={submit}>
    <h3 tabIndex={-1} ref={heading}>填写{label}结果 · 第 {attempt} 次</h3>
    <label>结果类型<select value={kind} onChange={event => setKind(event.target.value as OutputKind)} disabled={save.isPending}>
      {Object.entries(outputKinds).map(([key, caption]) => <option value={key} key={key}>{caption}</option>)}
    </select></label>
    {kind === 'answer' && <>
      <label>实际回答<textarea name="answer" required maxLength={4000} rows={3} disabled={save.isPending} /></label>
      <label className="repair-checkbox"><input type="checkbox" checked={citing} disabled={save.isPending}
        onChange={event => setCiting(event.target.checked)} />回答引用了原文</label>
      {citing && <>
        <label>引用的资料和页码<select required value={reference} disabled={save.isPending}
          onChange={event => setReference(event.target.value)}>
          <option value="">选择资料和页码</option>
          {sourceNames.map((name, index) => <option key={name} value={index + 1}>{name}</option>)}
          <option value={manualReference}>手动填写其他引用</option>
        </select></label>
        {reference === manualReference && <div className="repair-citation">
          <label>资料编号<input name="source" required pattern="[a-z0-9][a-z0-9\-]{0,63}" disabled={save.isPending} /></label>
          <label>该资料的版本编号<input name="sourceVersion" required pattern="[a-z0-9][a-z0-9\-]{0,63}" disabled={save.isPending} /></label>
          <label>页码<input name="page" type="number" min={1} max={2147483647} required disabled={save.isPending} /></label>
        </div>}
      </>}
    </>}
    {save.error && <QualityActionError error={save.error} action="保存结果" />}
    <div className="repair-actions">
      <button className="primary" type="submit" disabled={save.isPending || attempt > 2147483647}>
        {save.isPending ? '正在保存…' : save.isError ? '重试保存' : '保存结果'}
      </button>
      <button className="btn" type="button" disabled={save.isPending} onClick={close}>取消录入</button>
    </div>
  </form>
}

function DecisionForm({ project, retest, refresh }: { project: string; retest: Retest; refresh: Refresh }) {
  const eligible = retest.results.assessment === 'eligible'
  const submit = useMutation({
    mutationFn: (body: RetestDecision) => recordRetestDecision(project, retest.issue_id, retest.id, body),
    onSuccess: refresh,
  })
  function decide(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (submit.isPending) return
    const fields = new FormData(event.currentTarget)
    const choice = fields.get('choice')
    if (choice === 'hold' || (choice === 'adoptable' && eligible)) {
      submit.mutate({ choice, reason: String(fields.get('reason')) })
    }
  }

  return <form className="repair-form repair-editor" onSubmit={decide}>
    <label>发布判断<select name="choice" required defaultValue="" disabled={submit.isPending}>
      <option value="">选择判断</option>
      <option value="adoptable" disabled={!eligible}>可采纳</option>
      <option value="hold">暂缓</option>
    </select></label>
    <label>判断依据<textarea name="reason" required maxLength={120} rows={2} disabled={submit.isPending} /></label>
    {submit.error && <QualityActionError error={submit.error} action="记录判断" />}
    <button className="primary" type="submit" disabled={submit.isPending}>
      {submit.isPending ? '正在记录…' : submit.isError ? '重试记录' : '记录判断'}
    </button>
  </form>
}

export function RetestResults({ project, retest, issue, comparison, refresh }: {
  project: string; retest: Retest; issue: { id: string; assignee: string };
  comparison: ExperimentComparison; refresh: Refresh;
}) {
  const { decision, experiment_id: experiment, results } = retest
  const cache = useQueryClient()
  const { suite } = comparison.manifest
  const savedRows = [results.wrong_case, results.control_case]
  const latest = useQuery({
    queryKey: ['experiment-comparison', project, experiment],
    queryFn: ({ signal }) => readComparison(project, experiment, signal), enabled: Boolean(decision), ...workspaceCacheTimes,
  })
  const liveRows = latest.isSuccess ? savedRows.map(row => ({
    ...row, repaired: latest.data.cases.find(item => item.case_id === row.case_id)?.candidate ?? row.repaired,
  })) : savedRows
  const hasNewAttempt = liveRows.some((row, index) => row.repaired.attempt?.attempt !== savedRows[index].repaired.attempt?.attempt)
  const [editing, setEditing] = useState<number | null>(null)
  const editTrigger = useRef<HTMLButtonElement>(null)
  const labels = ['原错题', '对照题'] as const
  useEffect(() => {
    if (editing === null) editTrigger.current?.focus()
  }, [editing])
  async function refreshResults() {
    await Promise.all([refresh(), decision ? latest.refetch()
      : cache.invalidateQueries({ queryKey: ['experiment-comparison', project, experiment] })])
  }
  function closeEditor() {
    setEditing(null)
  }

  return <>
    <div className="repair-actions" role="status">
      <Status value={decision ? decisionLabels[decision.choice] : assessmentLabels[results.assessment]} />
      {!decision && results.assessment === 'pending' && <span>还没有两道题的完整结果。</span>}
    </div>
    <dl className="registry-version repair-meta">
      <div><dt>问题单</dt><dd><code>{issue.id}</code></dd></div>
      <div><dt>负责人</dt><dd>{issue.assignee}</dd></div>
      <div><dt>复测详情</dt><dd><Link className="text-link" to={experimentHref(project, experiment)}>查看这次复测的对比</Link></dd></div>
      <div><dt>修复后的版本</dt><dd>{versionName(retest.repair_version, '已登记的修复版本')}</dd></div>
      <div><dt>评测集</dt><dd>{suite.title}</dd></div>
    </dl>
    <details className="record-details">
      <summary>复测技术记录</summary>
      <dl className="registry-version">
        <div><dt>复测编号</dt><dd><code>{retest.id}</code></dd></div>
        <div><dt>对比记录编号</dt><dd><code>{experiment}</code></dd></div>
        <div><dt>修复版本编号</dt><dd><code>{retest.repair_version_id}</code></dd></div>
      </dl>
    </details>
    <ScoreTable rows={savedRows} comparison={comparison}
      label={decision ? '作出判断时的两题结果' : '两题复测结果'} />
    {decision && <dl className="registry-version repair-meta repair-record">
      <div><dt>判断依据</dt><dd>{decision.reason}</dd></div>
      <div><dt>操作者</dt><dd>{decision.operator}</dd></div>
      <div><dt>记录时间</dt><dd><time dateTime={decision.decided_at} title={decision.decided_at}>
        {dateLabel(decision.decided_at)}
      </time></dd></div>
    </dl>}
    {latest.isError && <RegistryFailure error={latest.error} retry={() => void refreshResults()} unavailable="暂时无法读取最新的答题结果。" />}
    {hasNewAttempt && <ScoreTable rows={liveRows} comparison={comparison} label="最新尝试" />}
    <div className="repair-actions">
      <button className="btn" type="button" onClick={() => void refreshResults()}>刷新复测结果</button>
      {labels.map((label, index) => <button className="btn" type="button" key={label}
        disabled={editing !== null || !!decision && !latest.isSuccess} onClick={event => {
          editTrigger.current = event.currentTarget
          setEditing(index)
        }}>{decision ? `为${label}追加结果` : `填写${label}结果`}</button>)}
    </div>
    {editing !== null && <OutputEditor project={project} retest={retest} row={liveRows[editing]}
      label={labels[editing]} sources={suite.sources} refresh={refreshResults} close={closeEditor} />}
    {!decision && <div hidden={editing !== null}>
      <DecisionForm project={project} retest={retest} refresh={refresh} />
    </div>}
  </>
}
