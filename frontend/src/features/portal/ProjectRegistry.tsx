import { useQuery } from '@tanstack/react-query'
import { Link, useSearchParams } from 'react-router'
import { ChevronRight, FolderOpen } from 'lucide-react'
import { listProjects, getProject, ProjectRequestError } from '@/api/client'
import { catalogLink, runHistoryHref, type LocalDraftTarget } from './shared'

function Failure({ error, retry }: { error: Error; retry: () => void }) {
  let message = '项目登记服务暂不可用。'
  if (error instanceof ProjectRequestError) {
    if (error.status === 401 || error.status === 403) {
      return (
        <div className="registry-alert">
          <p role="status">请先验证本地操作者身份。</p>
          <a className="btn" href="/registry-access">验证身份</a>
        </div>
      )
    }
    if (error.status === 404) message = '项目不存在或无权访问。'
  }
  return (
    <div className="registry-alert">
      <p role="status">{message}</p>
      <button className="btn" type="button" onClick={retry}>重试读取</button>
    </div>
  )
}

export function ProjectRegistry({ onLocalDraft }: { onLocalDraft: (target: LocalDraftTarget) => void }) {
  const [params] = useSearchParams()
  const project = params.get('project') ?? ''
  const agent = params.get('agent')
  const version = params.get('version')
  const catalog = useQuery({
    queryKey: ['registered-projects'],
    queryFn: ({ signal }) => listProjects(signal),
    gcTime: 0,
  })
  const selected = useQuery({
    queryKey: ['registered-project', project],
    queryFn: ({ signal }) => getProject(project, signal),
    enabled: catalog.isSuccess && Boolean(project),
    gcTime: 0,
  })

  const detail = selected.data
  const current = detail?.versions.find((item) => item.agent_id === agent && item.id === version)
  const environment = detail?.environments.find((item) => item.id === current?.environment_id)
  const agentInfo = detail?.agents.find((item) => item.id === current?.agent_id)

  return (
    <section className="registry" aria-labelledby="registered-projects-title">
      <h2 id="registered-projects-title" className="catalog-label">已登记项目</h2>
      {catalog.isPending && <p role="status">正在读取项目…</p>}
      {catalog.isError && <Failure error={catalog.error} retry={() => void catalog.refetch()} />}
      {catalog.data?.length === 0 && <p role="status">当前操作者暂无可访问的登记项目。</p>}
      {catalog.data?.map((item) => (
        <Link className="asset-result" key={item.id} to={catalogLink(item.id)}
          aria-current={item.id === project ? 'page' : undefined}>
          <span className="asset-glyph"><FolderOpen size={21} /></span>
          <span><b>{item.name}</b><small>{item.id}</small></span>
          <ChevronRight size={16} />
        </Link>
      ))}
      {project && catalog.isSuccess && selected.isPending && <p role="status">正在读取版本…</p>}
      {selected.isError && <Failure error={selected.error} retry={() => void selected.refetch()} />}
      {detail && (
        <div className="registry-detail" aria-label={detail.name + ' Agent 版本'}>
          <div className="section-top">
            <h3>{detail.name} · Agent 版本</h3>
            <Link className="text-link" to={runHistoryHref(detail.id)}>运行历史</Link>
          </div>
          {detail.versions.length === 0 && <p role="status">这个项目暂无登记版本。</p>}
          <ul>
            {detail.versions.map((item) => (
              <li key={item.agent_id + '/' + item.id}>
                <Link className="text-link" to={catalogLink(detail.id, item.agent_id, item.id)}
                  aria-current={item.id === current?.id && item.agent_id === current?.agent_id ? 'page' : undefined}>
                  {detail.agents.find((value) => value.id === item.agent_id)?.name} · {item.name}
                </Link>
              </li>
            ))}
          </ul>
          {version && !current && <p role="status">此项目下没有该 Agent 版本。</p>}
          {current && (
            <dl className="registry-version">
              <div><dt>Agent</dt><dd>{agentInfo?.name} · {agentInfo?.framework}</dd></div>
              <div><dt>环境</dt><dd>{environment?.name}</dd></div>
              <div><dt>源码版本</dt><dd><code>{current.source_commit}</code></dd></div>
              <div><dt>版本摘要</dt><dd><code>{current.build_sha256}</code></dd></div>
              <div><dt>模型引用</dt><dd><code>{current.model_ref}</code></dd></div>
              <div><dt>提示词引用</dt><dd><code>{current.prompt_ref}</code></dd></div>
              <div><dt>工具契约</dt><dd><code>{current.tool_ref}</code></dd></div>
              <div><dt>资料来源</dt><dd><code>{current.source_ref}</code></dd></div>
              <div><dt>接入状态</dt><dd>{
                current.local_run_available ? '可本地试跑' : current.mode === 'historical' ? '历史输出' : '已登记 · 待授权试跑'
              }</dd></div>
            </dl>
          )}
          {current?.local_run_available && (
            <button className="btn" type="button" onClick={() => onLocalDraft({
              projectId: detail.id, projectName: detail.name, agentId: current.agent_id,
              versionId: current.id, versionName: current.name,
            })}>建立本地试跑草稿</button>
          )}
        </div>
      )}
    </section>
  )
}
