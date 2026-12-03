import { useQuery, type UseQueryResult } from '@tanstack/react-query'
import { Link, Navigate, useLocation, useNavigate } from 'react-router'
import { ChevronRight, FolderOpen } from 'lucide-react'
import { projectListQuery, projectQuery, ProjectRequestError, type CurrentUser } from '@/api/client'
import { CopyValue } from '@/components/CopyButton'
import { LoginLink, SessionAccess } from '../auth/SessionAccess'
import { distinctRecordLabels, registeredVersionLabels, versionKey } from './recordLabels'
import { catalogLink, experimentHref, runHistoryHref, type LocalDraftTarget } from './shared'
import { staggerRow } from './staggerRows'

export function ProjectSwitcher({ project }: { project: string | null }) {
  const catalog = useQuery(projectListQuery)
  const navigate = useNavigate()
  if (!catalog.isSuccess || !catalog.data.length) return null
  const selected = catalog.data.find(item => item.id === project)
  const labels = distinctRecordLabels(catalog.data.map(item => item.name))
  return <label className="project-switcher">
    <FolderOpen size={14} aria-hidden="true" />
    <select aria-label="切换项目" value={selected?.id ?? ''}
      onChange={event => void navigate(catalogLink(event.currentTarget.value))}>
      <option value="" disabled>切换项目</option>
      {catalog.data.map((item, index) => <option key={item.id} value={item.id}>{labels[index]}</option>)}
    </select>
  </label>
}

export function RegistryFailure({ error, retry, unavailable = '暂时无法读取项目记录。',
  notFound = '项目不存在或无权访问。' }: {
  error: Error; retry: () => void; unavailable?: string; notFound?: string
}) {
  let message = unavailable
  if (error instanceof ProjectRequestError) {
    if (error.status === 401 || error.status === 403) {
      return (
        <div className="registry-alert">
          <p role="status">请登录后查看项目记录。</p>
          <LoginLink />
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

type RegistryActions = { onLocalDraft: (target: LocalDraftTarget) => void }

export function ProjectRegistry({ session, onLocalDraft }: RegistryActions & { session: UseQueryResult<CurrentUser> }) {
  return <section className="registry" aria-labelledby="registered-projects-title">
    <header><p className="catalog-access">已授权项目工作区</p><h2 id="registered-projects-title">已登记项目</h2></header>
    <SessionAccess session={session}><RegisteredProjects onLocalDraft={onLocalDraft} /></SessionAccess>
  </section>
}

function RegisteredProjects({ onLocalDraft }: RegistryActions) {
  const { pathname, search, hash } = useLocation()
  const params = new URLSearchParams(search)
  const project = params.get('project')
  const agent = params.get('agent')
  const version = params.get('version')
  const catalog = useQuery(projectListQuery)
  const emptyCatalog = catalog.isSuccess && catalog.data.length === 0
  const selected = useQuery({
    ...projectQuery(project ?? ''),
    enabled: catalog.isSuccess && !emptyCatalog && Boolean(project),
  })

  if (emptyCatalog) {
    params.delete('project')
    return <>
      <p role="status">当前身份没有可查看的项目。</p>
      {project !== null && <Navigate replace to={{ pathname, search: params.toString(), hash }} />}
    </>
  }

  const detail = catalog.isSuccess && selected.isSuccess ? selected.data : undefined
  const versionLabels = detail && registeredVersionLabels(detail)
  const current = detail?.versions.find((item) => item.agent_id === agent && item.id === version)
  const environment = detail?.environments.find((item) => item.id === current?.environment_id)
  const agentInfo = detail?.agents.find((item) => item.id === current?.agent_id)

  return (
    <>
      {catalog.isPending && <p role="status">正在读取项目…</p>}
      {catalog.isError && <RegistryFailure error={catalog.error} retry={() => void catalog.refetch()} />}
      {catalog.isSuccess && catalog.data.map((item, index) => (
        <Link className="asset-result" key={item.id} to={catalogLink(item.id)} {...staggerRow(index)}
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
          <ul key={detail.id}>
            {detail.versions.map((item, index) => (
              <li key={item.agent_id + '/' + item.id} {...staggerRow(index)}>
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
                  <div><dt>代码提交</dt><dd><CopyValue value={current.source_commit} label="代码提交" /></dd></div>
                  <div><dt>构建校验值</dt><dd><CopyValue value={current.build_sha256} label="构建校验值" /></dd></div>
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
    </>
  )
}
