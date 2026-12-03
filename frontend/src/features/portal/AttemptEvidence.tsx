import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { readAttemptEvidence, workspaceCacheTimes } from '@/api/client'
import { CopyValue } from '@/components/CopyButton'
import { dateLabel } from './recordLabels'

const kindLabel = { node: '处理', tool: '调用工具', model: '调用模型' } as const

export function AttemptEvidence({ project, experiment, version, caseId, attempt }: {
  project: string; experiment: string; version: string; caseId: string; attempt: number
}) {
  const [expanded, setExpanded] = useState(false)
  const query = useQuery({
    queryKey: ['attempt-evidence', project, experiment, version, caseId, attempt],
    queryFn: ({ signal }) => readAttemptEvidence(project, experiment, version, caseId, attempt, signal),
    enabled: expanded,
    ...workspaceCacheTimes,
  })
  const data = query.isSuccess ? query.data : undefined

  return <details className="run-evidence" onToggle={event => setExpanded(event.currentTarget.open)}>
    <summary>改动后的运行过程 · 第 {attempt} 次</summary>
    {expanded && <>
      {query.isPending && <p role="status">正在读取运行过程…</p>}
      {query.isError && <>
        <p role="status">暂时无法读取运行过程。</p>
        <button type="button" className="btn small" onClick={() => void query.refetch()}>重试读取运行过程</button>
      </>}
      {data?.status === 'missing' && <p role="status">这次运行没有留下过程记录。</p>}
      {data?.status === 'damaged' && <p role="status">运行记录校验失败，无法查看记录里的步骤。</p>}
      {data?.status === 'available' && <>
        <ol className="run-attempts" aria-label="运行步骤">
          {data.evidence.steps.map(step => <li key={step.id}>
            <strong>{step.name}</strong>
            <span>{kindLabel[step.kind]} · {step.status === 'completed' ? '已完成' : '运行失败'} · {step.duration_ms} 毫秒</span>
            <time dateTime={step.started_at}>{dateLabel(step.started_at)}</time>
            {step.error_code && <span>错误编号 <code>{step.error_code}</code></span>}
          </li>)}
        </ol>
        <details className="record-details">
          <summary>运行过程的技术记录</summary>
          <dl className="details">
            <div><dt>追踪编号</dt><dd><code>{data.evidence.trace_id}</code></dd></div>
            <div><dt>记录来源</dt><dd><code>{data.evidence.collector}</code></dd></div>
            <div><dt>记录校验值</dt><dd><CopyValue value={data.sha256} label="记录校验值" /></dd></div>
          </dl>
        </details>
      </>}
    </>}
  </details>
}
