import { ArrowUpRight, FolderOpen } from 'lucide-react'
import { Link, Navigate, useLocation } from 'react-router'
import { href, projectOverviewHref } from './shared'
import { lastProject, type WorkspaceProjects } from './workspaceProjects'
import { workspaceHref, workspaceText, type WorkspaceLanguage } from './workspaceNavigation'

export function WorkspaceEntry({ user, access, language }: {
  user: string; access: WorkspaceProjects; language: WorkspaceLanguage
}) {
  const { pathname, search, hash, state } = useLocation()
  const t = (zh: string, en: string) => workspaceText(language, zh, en)
  const remembered = lastProject(user)
  const choosing = state?.workspaceChooser === user
  const next = access.ready && (access.items.length === 1 ? access.items[0]
    : !choosing && access.items.find(item => item.id === remembered))
  if (next) return <Navigate replace to={{ pathname: projectOverviewHref(next.id), search, hash }} />
  if (access.ready && access.items.length > 1 && !choosing) {
    return <Navigate replace to={{ pathname, search, hash }} state={{ workspaceChooser: user }} />
  }
  return <section className="workspace-entry">
    {access.error ? <>
      <h1>{t('无法读取项目', 'Unable to load projects')}</h1>
      <p role="alert">{t('暂时无法确认可访问的项目。', 'Your accessible projects could not be confirmed.')}</p>
      <button className="btn" type="button" onClick={access.retry}>{t('重试读取', 'Retry')}</button>
    </> : !access.ready ? <>
      <h1>{t('项目工作区', 'Project workspace')}</h1>
      <p role="status" className="kei-delayed-status">{t('正在读取项目…', 'Loading projects…')}</p>
    </> : !access.items.length ? <>
      <h1>{t('当前账号没有可访问的项目', 'Your account has no accessible projects')}</h1>
      <p>{t('需要使用自有项目时，请联系项目维护人为当前账号授权。', 'Ask your project maintainer to grant this account access.')}</p>
      <Link className="btn" to={workspaceHref(href('finance', 'quality'), language)}>
        {t('打开免配置只读样例', 'Open the no-setup read-only sample')}
      </Link>
    </> : <>
      <h1>{t('选择项目', 'Select a project')}</h1>
      <p>{t('请选择要打开的项目。', 'Choose the project you want to open.')}</p>
      {access.items.map(item => <Link key={item.id} className="asset-result"
        to={workspaceHref(projectOverviewHref(item.id), language)}>
        <span className="asset-glyph"><FolderOpen size={21} aria-hidden="true" /></span>
        <span><b>{item.name}</b><small>{item.id}</small></span>
        <ArrowUpRight size={16} aria-hidden="true" />
      </Link>)}
    </>}
  </section>
}

