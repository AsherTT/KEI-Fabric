import { useQuery, type UseQueryResult } from '@tanstack/react-query'
import { useEffect } from 'react'
import { Link, Navigate, useLocation, useNavigate } from 'react-router'
import { ChevronRight, FolderOpen } from 'lucide-react'
import { projectQuery, ProjectRequestError, type CurrentUser } from '@/api/client'
import { CopyValue } from '@/components/CopyButton'
import { LoginLink, SessionAccess } from '../auth/SessionAccess'
import { distinctRecordLabels, registeredVersionLabels, versionKey } from './recordLabels'
import { assistantHref, catalogLink, experimentHref, newEvaluationHref, runHistoryHref, scenarioHref, type LocalDraftTarget } from './shared'
import { staggerRow } from './staggerRows'
import { lastProject, type WorkspaceProjects } from './workspaceProjects'

export function ProjectSwitcher({ project, user, access }: { project: string | null; user: string; access: WorkspaceProjects }) {
  const navigate = useNavigate()
  const selected = access.ready ? access.items.find(item => item.id === project)?.id : undefined
  useEffect(() => {
    if (selected) lastProject(user, selected)
  }, [selected, user])
  if (!access.items.length) return null
  const labels = distinctRecordLabels(access.items.map(item => item.name))
  return <label className="project-switcher" inert={!access.ready} style={{ visibility: access.ready ? undefined : 'hidden' }}>
    <FolderOpen size={14} aria-hidden="true" />
    <select aria-label="切换项目" value={selected ?? ''}
      onChange={event => void navigate(catalogLink(event.currentTarget.value))}>
      <option value="" disabled>切换项目</option>
      {access.items.map((item, index) => <option key={item.id} value={item.id}>{labels[index]}</option>)}
    </select>
  </label>
}

export function RegistryFailure({ error, retry, unavailable, notFound, language = 'zh' }: {
  error: Error; retry: () => void; unavailable?: string; notFound?: string; language?: 'zh' | 'en'
}) {
  const en = language === 'en'
  let message = unavailable ?? (en ? 'Unable to load project records.' : '暂时无法读取项目记录。')
  if (error instanceof ProjectRequestError) {
    if (error.status === 401 || error.status === 403) {
      return (
        <div className="registry-alert">
          <p role="status">{en ? 'Sign in to read project records.' : '请登录后查看项目记录。'}</p>
          <LoginLink language={language}>{en ? 'Sign in to workspace' : '前往登录工作台'}</LoginLink>
        </div>
      )
    }
    if (error.status === 404) message = notFound ?? (en ? 'Project not found or access denied.' : '项目不存在或无权访问。')
  }
  return (
    <div className="registry-alert">
      <p role="status">{message}</p>
      <button className="btn" type="button" onClick={retry}>{en ? 'Retry' : '重试读取'}</button>
    </div>
  )
}

type RegistryActions = { onLocalDraft: (target: LocalDraftTarget) => void; access: WorkspaceProjects }

export function ProjectRegistry({ session, onLocalDraft, access }: RegistryActions & { session: UseQueryResult<CurrentUser> }) {
  return <section className="registry" aria-labelledby="registered-projects-title">
    <header><p className="catalog-access">已授权项目工作区</p><h2 id="registered-projects-title">已登记项目</h2></header>
    <SessionAccess session={session}>{session.data?.user &&
      <RegisteredProjects onLocalDraft={onLocalDraft} access={access} />}</SessionAccess>
  </section>
}

function RegisteredProjects({ onLocalDraft, access }: RegistryActions) {
  const { pathname, search, hash, state } = useLocation()
  const params = new URLSearchParams(search)
  const project = params.get('project')
  const agent = params.get('agent')
  const version = params.get('version')
  const langParam = params.get('lang')
  const english = langParam === 'en'
  const emptyCatalog = access.ready && access.items.length === 0
  const permitted = access.items.some(item => item.id === project)
  const selected = useQuery({
    ...projectQuery(project ?? ''),
    staleTime: 0,
    enabled: access.ready && permitted,
  })

  const clearedSelection = project && (emptyCatalog || access.rejected.has(project))
  if (clearedSelection) {
    for (const parameter of ['project', 'agent', 'version']) params.delete(parameter)
    return <Navigate replace to={{ pathname, search: params.toString(), hash }} state={{ rejectedProject: !emptyCatalog }} />
  }

  if (emptyCatalog) {
    return <>
      <p role="status">{english ? 'Your account has no accessible projects yet.' : '当前身份没有可查看的项目。'}</p>
      <Link className="text-link" to={'/portal/finance/quality' + (english ? '?lang=en' : '')}>
        {english ? 'Open the no-setup sample' : '打开免配置样例'}
      </Link>
      <p>{english ? 'Ask your project maintainer to grant this account access.' : '需要接入自有项目时，请联系项目维护人向当前账号授权。'}</p>
    </>
  }

  const detail = permitted && selected.isSuccess && !selected.isFetching ? selected.data : undefined
  const versionLabels = detail && registeredVersionLabels(detail)
  const current = detail?.versions.find((item) => item.agent_id === agent && item.id === version)
  const environment = detail?.environments.find((item) => item.id === current?.environment_id)
  const agentInfo = detail?.agents.find((item) => item.id === current?.agent_id)

  return (
    <>
      {access.checking && !access.items.length && <p role="status">正在读取项目…</p>}
      {access.error && <RegistryFailure error={access.error} retry={access.retry} />}
      <div inert={!access.ready} style={{ display: 'contents', visibility: access.ready ? undefined : 'hidden' }}>
      {access.items.map((item, index) => (
        <Link className="asset-result" key={item.id} to={catalogLink(item.id)} {...staggerRow(index)}
          aria-current={item.id === project ? 'page' : undefined}>
          <span className="asset-glyph"><FolderOpen size={21} /></span>
          <span><b>{item.name}</b><small>{item.id}</small></span>
          <ChevronRight size={16} />
        </Link>
      ))}
      {(state?.rejectedProject || project && !permitted) && <div className="registry-alert">
        <p role="status">项目不存在或无权访问。</p>
        <button type="button" className="btn" onClick={access.retry}>重试读取</button>
      </div>}
      {permitted && (selected.isPending || selected.isFetching) && <p role="status">正在读取版本…</p>}
      {permitted && selected.isError && <RegistryFailure error={selected.error} retry={() => {
        access.retry()
        void selected.refetch()
      }} />}
      {detail && (
        <div className="registry-detail" aria-label={detail.name + ' Agent 版本'}>
          <div className="section-top">
            <h3>{detail.name} · Agent 版本</h3>
            <div className="registry-links">
              <Link className="text-link" to={newEvaluationHref({ project: detail.id, mode: 'trial' }, langParam)}>
                {english ? 'New evaluation' : '新建评测'}
              </Link>
              <Link className="text-link" to={scenarioHref({ project: detail.id, id: '' }, langParam)}>
                {english ? 'Choose a published plan' : '选择已发布方案'}
              </Link>
              <Link className="text-link" to={assistantHref(detail.id, '', '', langParam)}>
                {english ? 'Manage agents' : '助手管理'}
              </Link>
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
              <div className="registry-version-actions">
                <Link className="text-link" to={assistantHref(detail.id, current.agent_id, current.id, langParam)}>
                  {english ? 'View capabilities & evidence' : '查看能力与依据'}
                </Link>
                {current.local_run_available && (
                  <button className="btn" type="button" onClick={() => onLocalDraft({
                    projectId: detail.id, projectName: detail.name, agentId: current.agent_id,
                    versionId: current.id, versionName: versionLabels?.get(versionKey(current.agent_id, current.id)) ?? '已登记版本',
                  })}>建立本地试跑草稿</button>
                )}
              </div>
            </>
          )}
        </div>
      )}
      </div>
    </>
  )
}
