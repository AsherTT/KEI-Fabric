import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import { Link } from 'react-router'
import { LoginLink } from '../auth/SessionAccess'
import { cancelRun, ProjectRequestError, readRun, runRecordQuery, submitRun, type EvaluationRun } from '@/api/client'
import { CopyValue } from '@/components/CopyButton'
import { runHistoryHref, type Draft, type LocalDraftTarget } from './shared'

export const runStatusLabels: Record<EvaluationRun['status'], string> = {
  queued: '已排队',
  running: '正在运行',
  succeeded: '已完成',
  failed: '已失败',
  cancelled: '已取消',
}

export function runIsActive(run: Pick<EvaluationRun, 'status'> | undefined) {
  return run?.status === 'queued' || run?.status === 'running'
}

export function RunError({ error }: { error: Error }) {
  let message = '运行服务暂不可用，请重试。'
  if (error instanceof ProjectRequestError) {
    if (error.status === 401 || error.status === 403) {
      return <p className="failure-msg" role="alert">
        请登录后继续操作。 <LoginLink className="text-link" />
      </p>
    }
    if (error.status === 404) message = '运行不存在或无权访问。'
    if (error.status === 409) message = '暂时无法提交，请确认所选版本可以在本地运行，并核对任务输入。'
    if (error.status === 422) message = '运行链接无效。'
  }
  return <p className="failure-msg" role="alert">{message}</p>
}

export function LocalDraftSubmit({ draft, target, onSubmitted }: {
  draft: Draft
  target: LocalDraftTarget
  onSubmitted: (run: EvaluationRun) => void
}) {
  const cache = useQueryClient()
  const submission = useMutation({
    mutationFn: () => submitRun(target.projectId, {
      agent_id: target.agentId, version_id: target.versionId,
      input_text: draft.input, submission_key: draft.id,
    }),
    onSuccess: () => cache.invalidateQueries({ queryKey: ['run-history', target.projectId] }),
  })

  return <div className="dialog-actions">
    {submission.error ? <RunError error={submission.error} /> : null}
    <button className="primary" type="button" disabled={submission.isPending}
      onClick={() => submission.mutate(undefined, { onSuccess: onSubmitted })}>
      {submission.isPending ? '正在提交…' : submission.isError ? '重试提交' : '提交本地运行'}
    </button>
  </div>
}

export function LocalRunStatus({ project, id }: { project: string; id: string }) {
  const cache = useQueryClient()
  const [showRecord, setShowRecord] = useState(false)
  const queryKey = ['local-run', project, id]
  const query = useQuery({
    queryKey,
    queryFn: ({ signal }) => readRun(project, id, signal),
    refetchInterval: (current) => current.state.status === 'success' && runIsActive(current.state.data)
      ? 1000 : false,
  })
  const record = useQuery({ ...runRecordQuery(project, id), enabled: showRecord })
  const cancellation = useMutation({
    mutationFn: () => cancelRun(project, id),
    onSuccess: async (run) => {
      await cache.cancelQueries({ queryKey, exact: true })
      cache.setQueriesData({ queryKey, exact: true }, run)
      await Promise.all([
        cache.invalidateQueries({ queryKey: ['run-history', project] }),
        cache.invalidateQueries({ queryKey: runRecordQuery(project, id).queryKey }),
      ])
    },
  })
  const run = query.isSuccess ? query.data : undefined

  return <section className="registry-detail" aria-label="本地运行">
    <h3>本地运行</h3>
    <p role="status">{run ? runStatusLabels[run.status] : query.isPending ? '正在读取运行…' : '运行读取失败'}</p>
    {query.error ? <>
      <RunError error={query.error} />
      <button className="btn" type="button" onClick={() => void query.refetch()}>重试读取</button>
    </> : null}
    {run ? <dl className="registry-version">
      <div><dt>运行编号</dt><dd><code>{run.id}</code></dd></div>
      <div><dt>运行次数</dt><dd>{run.attempt_count}</dd></div>
      {run.result ? <>
        <div><dt>输入字符数</dt><dd>{run.result.character_count}</dd></div>
        <div><dt>输入校验值</dt><dd><CopyValue value={run.result.input_sha256} label="输入校验值" /></dd></div>
      </> : null}
    </dl> : null}
    {run && <details className="record-details" onToggle={event => setShowRecord(event.currentTarget.open)}>
      <summary>技术记录</summary>
      {showRecord && (record.isSuccess ? <dl className="registry-version">
        <div><dt>代码提交</dt><dd><CopyValue value={record.data.source_commit} label="代码提交" /></dd></div>
        <div><dt>构建校验值</dt><dd><CopyValue value={record.data.build_sha256} label="构建校验值" /></dd></div>
      </dl> : record.isError ? <>
        <RunError error={record.error} /><button className="btn small" type="button" onClick={() => void record.refetch()}>重试读取详情</button>
      </> : <p role="status">正在读取运行记录…</p>)}
    </details>}
    {cancellation.error ? <RunError error={cancellation.error} /> : null}
    {runIsActive(run) ? <button className="btn" type="button" disabled={cancellation.isPending}
      onClick={() => cancellation.mutate()}>
      {cancellation.isPending ? '正在取消…' : '取消运行'}
    </button> : null}
    {run ? <p><Link className="text-link" to={runHistoryHref(project, run.id)}>查看运行记录</Link></p> : null}
  </section>
}
