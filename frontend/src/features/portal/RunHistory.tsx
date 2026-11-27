import { useQuery } from '@tanstack/react-query'
import { Clock3 } from 'lucide-react'
import { Link, useNavigate } from 'react-router'
import { listRuns, readRunRecord, type RunRecord } from '@/api/client'
import { RunError, runIsActive, runStatusLabels } from './LocalRuns'
import { catalogLink, Empty, Modal, runHistoryHref, Status, useNarrow } from './shared'

const dateTime = new Intl.DateTimeFormat('zh-CN', { dateStyle: 'short', timeStyle: 'medium' })

function dateLabel(value: string) {
  return dateTime.format(new Date(value))
}

function Attempt({ attempt }: { attempt: RunRecord['attempts'][number] }) {
  const { started_at: started, finished_at: finished } = attempt
  return (
    <li>
      <h4>尝试 {attempt.number} <Status value={attempt.status === 'expired' ? '已过期' : runStatusLabels[attempt.status]} /></h4>
      <dl className="details">
        <div><dt>开始时间</dt><dd>{dateLabel(started)}</dd></div>
        <div><dt>结束时间</dt><dd>{finished ? dateLabel(finished) : '待结束'}</dd></div>
        <div><dt>耗时</dt><dd>{finished ? `${Date.parse(finished) - Date.parse(started)} 毫秒` : '结束后可查'}</dd></div>
      </dl>
    </li>
  )
}

function RecordPanel({ record }: { record: RunRecord }) {
  return <>
    <div className="sheet-meta run-record-meta">
      <span><Clock3 size={15} />运行记录</span><code>{record.id}</code>
    </div>
    <div className="inner run-copy run-record-body">
      <Status value={runStatusLabels[record.status]} />
      <dl className="details">
        <div><dt>Agent 版本</dt><dd>
          <Link className="text-link" to={catalogLink(record.project_id, record.agent_id, record.version_id)}>
            {record.agent_id} · {record.version_id}
          </Link>
        </dd></div>
        <div><dt>源码版本</dt><dd><code>{record.source_commit}</code></dd></div>
        <div><dt>版本摘要</dt><dd><code>{record.build_sha256}</code></dd></div>
        <div><dt>提交时间</dt><dd>{dateLabel(record.created_at)}</dd></div>
        <div><dt>任务输入</dt><dd className="run-record-input">{record.input_text}</dd></div>
      </dl>
      <h3>执行时间线</h3>
      {record.attempts.length ? <ol className="run-attempts">
        {record.attempts.map(attempt => <Attempt key={attempt.number} attempt={attempt} />)}
      </ol> : <p>暂无执行尝试。</p>}
      <h3>本地执行回执</h3>
      {record.result ? <dl className="details">
        <div><dt>输入字符数</dt><dd>{record.result.character_count}</dd></div>
        <div><dt>输入摘要</dt><dd><code>{record.result.input_sha256}</code></dd></div>
      </dl> : <p>暂无执行结果。</p>}
      <p>本地执行器未采集详细日志、模型用量和调用费用。</p>
    </div>
  </>
}

export function ProjectRunHistory({ project, detail }: { project: string; detail: string }) {
  const navigate = useNavigate()
  const narrow = useNarrow()
  const history = useQuery({
    queryKey: ['run-history', project],
    queryFn: ({ signal }) => listRuns(project, signal),
    gcTime: 0,
  })
  const record = useQuery({
    queryKey: ['run-record', project, detail],
    queryFn: ({ signal }) => readRunRecord(project, detail, signal),
    enabled: Boolean(detail),
    refetchInterval: (current) => current.state.status === 'success' && runIsActive(current.state.data)
      ? 1000 : false,
    gcTime: 0,
  })
  const selected = record.isSuccess ? record.data : undefined
  const panel = selected ? <RecordPanel record={selected} /> : (
    <div className="inner">
      {record.isError ? <>
        <RunError error={record.error} />
        <button className="btn" type="button" onClick={() => void record.refetch()}>重试读取详情</button>
      </> : <p role="status">正在读取运行记录…</p>}
    </div>
  )
  const close = () => void navigate(runHistoryHref(project), { replace: true })

  return <div className={'runs-layout' + (detail ? ' with-record' : '')}>
    <section aria-label="运行历史列表">
      <div className="section-top"><h2>最近运行</h2><small className="subtle">最多 50 条</small></div>
      {history.isPending && <p role="status">正在读取运行历史…</p>}
      {history.isError && <>
        <RunError error={history.error} />
        <button className="btn" type="button" onClick={() => void history.refetch()}>重试读取历史</button>
      </>}
      {history.isSuccess && (history.data.length === 0 ? <Empty title="这个项目暂无运行" /> : <div className="table-scroll">
        <table>
          <thead><tr><th>运行编号</th><th>Agent 版本</th><th>提交时间</th><th>状态</th></tr></thead>
          <tbody>{history.data.map(run => (
            <tr key={run.id}>
              <td><Link className="row-name" to={runHistoryHref(project, run.id)}
                aria-current={run.id === detail ? 'page' : undefined} aria-label={'运行 ' + run.id}>
                <code>{run.id.slice(0, 8)}</code>
              </Link></td>
              <td>{run.agent_id} · {run.version_id}</td>
              <td>{dateLabel(run.created_at)}</td>
              <td><Status value={runStatusLabels[selected?.id === run.id ? selected.status : run.status]} /></td>
            </tr>
          ))}</tbody>
        </table>
      </div>)}
    </section>
    {detail && (narrow
      ? <Modal title="运行详情" panel close={close}>{panel}</Modal>
      : <aside className="node-detail" aria-label="运行详情">{panel}</aside>)}
  </div>
}
