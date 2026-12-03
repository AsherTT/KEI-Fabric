import { useQuery } from '@tanstack/react-query'
import { Clock3 } from 'lucide-react'
import { Link, useNavigate } from 'react-router'
import { listRuns, projectQuery, runRecordQuery, workspaceCacheTimes, type RunRecord } from '@/api/client'
import { CopyValue } from '@/components/CopyButton'
import { RunError, runIsActive, runStatusLabels } from './LocalRuns'
import { dateLabel, registeredVersionLabels, versionKey } from './recordLabels'
import { catalogLink, Empty, Modal, runHistoryHref, Status, useNarrow } from './shared'
import { staggerRow } from './staggerRows'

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

function RecordPanel({ record, name }: { record: RunRecord; name?: string }) {
  return <>
    <div className="sheet-meta run-record-meta">
      <span><Clock3 size={15} />运行记录</span><code>{record.id}</code>
    </div>
    <div className="inner run-copy run-record-body">
      <Status value={runStatusLabels[record.status]} />
      <dl className="details">
        <div><dt>当时用的版本</dt><dd>
          <Link className="text-link" to={catalogLink(record.project_id, record.agent_id, record.version_id)}>
            {name ?? '查看登记记录'}
          </Link>
        </dd></div>
        <div><dt>提交时间</dt><dd>{dateLabel(record.created_at)}</dd></div>
        <div><dt>任务输入</dt><dd className="run-record-input">{record.input_text}</dd></div>
      </dl>
      <h3>运行时间线</h3>
      {record.attempts.length ? <ol className="run-attempts">
        {record.attempts.map(attempt => <Attempt key={attempt.number} attempt={attempt} />)}
      </ol> : <p>还没有运行过。</p>}
      <h3>本地运行结果</h3>
      {record.result ? <dl className="details">
        <div><dt>输入字符数</dt><dd>{record.result.character_count}</dd></div>
        <div><dt>输入校验值</dt><dd><CopyValue value={record.result.input_sha256} label="输入校验值" /></dd></div>
      </dl> : <p>还没有结果。</p>}
      <p>本地试跑仅记录任务输入和运行状态。</p>
      <details className="record-details">
        <summary>技术记录</summary>
        <dl className="details">
          <div><dt>登记编号</dt><dd><code>{record.agent_id} / {record.version_id}</code></dd></div>
          <div><dt>代码提交</dt><dd><CopyValue value={record.source_commit} label="代码提交" /></dd></div>
          <div><dt>构建校验值</dt><dd><CopyValue value={record.build_sha256} label="构建校验值" /></dd></div>
        </dl>
      </details>
    </div>
  </>
}

export function ProjectRunHistory({ project, detail }: { project: string; detail: string }) {
  const navigate = useNavigate()
  const narrow = useNarrow()
  const history = useQuery({
    queryKey: ['run-history', project],
    queryFn: ({ signal }) => listRuns(project, signal),
    ...workspaceCacheTimes,
  })
  const record = useQuery({
    ...runRecordQuery(project, detail),
    enabled: Boolean(detail),
    refetchInterval: (current) => current.state.status === 'success' && runIsActive(current.state.data)
      ? 1000 : false,
  })
  const registry = useQuery(projectQuery(project))
  const names = registry.data && registeredVersionLabels(registry.data)
  const selected = record.isSuccess ? record.data : undefined
  const panel = selected ? <RecordPanel record={selected} name={names?.get(versionKey(selected.agent_id, selected.version_id))} /> : (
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
          <thead><tr><th>运行编号</th><th>当时用的版本</th><th>提交时间</th><th>状态</th></tr></thead>
          <tbody>{history.data.map((run, index) => (
            <tr key={run.id} {...staggerRow(index)}>
              <td><Link className="row-name" to={runHistoryHref(project, run.id)}
                aria-current={run.id === detail ? 'page' : undefined} aria-label={'运行 ' + run.id}>
                <code>{run.id.slice(0, 8)}</code>
              </Link></td>
              <td>{names?.get(versionKey(run.agent_id, run.version_id)) ?? '见运行详情'}</td>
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
