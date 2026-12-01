import { useQuery } from '@tanstack/react-query'
import { Link, useSearchParams } from 'react-router'
import { ChevronRight, FolderOpen } from 'lucide-react'
import { listProjects, getProject, ProjectRequestError } from '@/api/client'
import { registeredVersionLabels, versionKey } from './recordLabels'
import { catalogLink, experimentHref, runHistoryHref, type LocalDraftTarget } from './shared'

export function RegistryFailure({ error, retry, unavailable = '暂时无法读取项目记录。',
  notFound = '项目不存在或无权访问。' }: {
  error: Error; retry: () => void; unavailable?: string; notFound?: string
}) {
  let message = unavailable
  if (error instanceof ProjectRequestError) {
    if (error.status === 401 || error.status === 403) {
      return (
        <div className="registry-alert">
          <p role="status">请先验证本地操作者身份。</p>
          <a className="btn" href="/registry-access">验证身份</a>
        </div>
      )
    }
    if (error.status === 404) message = notFound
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
  const versionLabels = detail && registeredVersionLabels(detail)
  const current = detail?.versions.find((item) => item.agent_id === agent && item.id === version)
  const environment = detail?.environments.find((item) => item.id === current?.environment_id)
  const agentInfo = detail?.agents.find((item) => item.id === current?.agent_id)

  return (
    <section className="registry" aria-labelledby="registered-projects-title">
      <h2 id="registered-projects-title" className="catalog-label">已登记项目</h2>
      {catalog.isPending && <p role="status">正在读取项目…</p>}
      {catalog.isError && <RegistryFailure error={catalog.error} retry={() => void catalog.refetch()} />}
      {catalog.data?.length === 0 && <p role="status">当前身份没有可查看的项目。</p>}
      {catalog.data?.map((item) => (
        <Link className="asset-result" key={item.id} to={catalogLink(item.id)}
          aria-current={item.id === project ? 'page' : undefined}>
          <span className="asset-glyph"><FolderOpen size={21} /></span>
          <span><b>{item.name}</b><small>{item.id}</small></span>
          <ChevronRight size={16} />
        </Link>
      ))}
      {project && catalog.isSuccess && selected.isPending && <p role="status">正在读取版本…</p>}
      {selected.isError && <RegistryFailure error={selected.error} retry={() => void selected.refetch()} />}
      {detail && (
        <div className="registry-detail" aria-label={detail.name + ' Agent 版本'}>
          <div className="section-top">
            <h3>{detail.name} · Agent 版本</h3>
            <div className="registry-links">
              <Link className="text-link" to={experimentHref(detail.id)}>改动对比</Link>
              <Link className="text-link" to={runHistoryHref(detail.id)}>运行历史</Link>
            </div>
          </div>
          {detail.versions.length === 0 && <p role="status">这个项目暂无登记版本。</p>}
          <ul>
            {detail.versions.map((item) => (
              <li key={item.agent_id + '/' + item.id}>
                <Link className="text-link" to={catalogLink(detail.id, item.agent_id, item.id)}
                  aria-current={item.id === current?.id && item.agent_id === current?.agent_id ? 'page' : undefined}>
                  {versionLabels?.get(versionKey(item.agent_id, item.id))}
                </Link>
              </li>
            ))}
          </ul>
          {version && !current && <p role="status">此项目下没有该 Agent 版本。</p>}
          {current && (
            <>
              <dl className="registry-version">
                <div><dt>Agent</dt><dd>{agentInfo?.name} · {agentInfo?.framework}</dd></div>
                <div><dt>使用环境</dt><dd>{environment?.name}</dd></div>
                <div><dt>可用状态</dt><dd>{
                  current.local_run_available ? '可在本地试跑' : current.mode === 'historical' ? '可查看历史结果' : '已登记，暂不能试跑'
                }</dd></div>
              </dl>
              <details className="record-details">
                <summary>技术记录</summary>
                <dl className="registry-version">
                  <div><dt>登记编号</dt><dd><code>{current.id}</code></dd></div>
                  <div><dt>代码提交</dt><dd><code>{current.source_commit}</code></dd></div>
                  <div><dt>构建校验值</dt><dd><code>{current.build_sha256}</code></dd></div>
                  <div><dt>使用的模型</dt><dd><code>{current.model_ref}</code></dd></div>
                  <div><dt>使用的提示词</dt><dd><code>{current.prompt_ref}</code></dd></div>
                  <div><dt>工具配置</dt><dd><code>{current.tool_ref}</code></dd></div>
                  <div><dt>资料来源</dt><dd><code>{current.source_ref}</code></dd></div>
                </dl>
              </details>
            </>
          )}
          {current?.local_run_available && (
            <button className="btn" type="button" onClick={() => onLocalDraft({
              projectId: detail.id, projectName: detail.name, agentId: current.agent_id,
              versionId: current.id, versionName: versionLabels?.get(versionKey(current.agent_id, current.id)) ?? '已登记版本',
            })}>建立本地试跑草稿</button>
          )}
        </div>
      )}
    </section>
  )
}
