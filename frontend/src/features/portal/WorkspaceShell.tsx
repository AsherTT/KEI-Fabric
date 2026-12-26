import { ArrowUpRight, Boxes, Check, ChevronsUpDown, Globe2, PanelLeft, PanelLeftClose, Search, X } from 'lucide-react'
import { Dialog, DropdownMenu } from 'radix-ui'
import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore, type ReactNode, type RefObject } from 'react'
import { Link, useLocation, useNavigate } from 'react-router'
import { authLocaleKey } from '@/app/authEntry'
import type { AuthUser } from '@/api/client'
import { LoginLink } from '../auth/SessionAccess'
import { projectOverviewHref } from './shared'
import { WorkspaceSearch } from './WorkspaceSearch'
import { workspaceHref, workspaceNavigation, workspaceText, type WorkspaceLanguage } from './workspaceNavigation'
import type { WorkspaceProjects } from './workspaceProjects'
import { prefetchLazyWorkspaceModules, prefetchWorkspaceModule } from './workspacePrefetch'
import { useOverviewReviewQueue } from './OverviewReviews'

const medium = matchMedia('(max-width: 1150px)')
function subscribeMedium(change: () => void) {
  medium.addEventListener('change', change)
  return () => medium.removeEventListener('change', change)
}

function Branch() {
  const leaves = [[35, 227, -25], [52, 200, 67], [88, 155, -15], [105, 132, 65], [138, 103, 2],
    [161, 86, 72], [184, 69, 8], [199, 57, 72], [234, 36, 36]]
  return <svg viewBox="0 0 250 300">
    <path d="M0 300Q95 90 243 32" fill="none" stroke="currentColor" strokeWidth="3" />
    {leaves.map(([x, y, angle], i) => <ellipse key={x} cx={x} cy={y - 32} rx={i < 4 ? 26 : 19}
      ry="35" transform={`rotate(${angle} ${x} ${y})`} fill="currentColor" />)}
  </svg>
}

type ProjectItem = WorkspaceProjects['items'][number]
type ShellProps = {
  active: string; title: string; language: WorkspaceLanguage
  project?: ProjectItem; projects: ProjectItem[]; user?: AuthUser
  projectRunPage?: boolean
  overviewPanelScope?: string
  testSetReturn?: string
  onRefreshLocale?: (language: WorkspaceLanguage) => void
  checking: boolean; logout: () => void; logoutFailed: boolean
  content: RefObject<HTMLElement | null>; children: ReactNode; footer?: ReactNode; resourceReturn?: string
}

export function WorkspaceShell({ active, title, language, project, projects, user, checking,
  logout, logoutFailed, content, children, footer, overviewPanelScope, testSetReturn, resourceReturn,
  onRefreshLocale, projectRunPage }: ShellProps) {
  const t = (zh: string, en: string) => workspaceText(language, zh, en)
  const location = useLocation()
  const navigate = useNavigate()
  const sticky = projectRunPage || active === 'criteria' || active === 'assistants' || active === 'new' || active === 'local-result'
  const header = useRef<HTMLElement>(null)
  const [scrolled, setScrolled] = useState(false)
  const [collapsedByUser, setCollapsedByUser] = useState<boolean>()
  const narrow = useSyncExternalStore(subscribeMedium, () => medium.matches)
  const collapsed = collapsedByUser ?? narrow
  const [overlay, setOverlay] = useState<{ key: string; kind: 'menu' | 'search' } | null>(null)
  const opener = useRef<HTMLElement | null>(null)
  const selected = useRef(false)
  const focusPending = useRef(false)
  const open = !checking && overlay?.key === location.key ? overlay.kind : null
  const searchButton = useRef<HTMLButtonElement>(null)
  const moduleKey = `${project?.id ?? ''}:${active}`
  const prevModuleKey = useRef(moduleKey)
  const moduleAnim = useRef<Animation | null>(null)
  const overviewReview = active === 'overview' && !checking && Boolean(project && user)
  const review = useOverviewReviewQueue(project?.id ?? '', user?.id ?? '', overviewReview)
  const reviewCount = !review.isFetching && !review.isError && review.data?.connected ? (review.data.total ?? 0) : 0

  useEffect(() => {
    if (checking || !project || !user) return
    const win = window as Window & {
      requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number
      cancelIdleCallback?: (id: number) => void
    }
    if (typeof win.requestIdleCallback === 'function') {
      const id = win.requestIdleCallback(() => prefetchLazyWorkspaceModules(), { timeout: 1500 })
      return () => win.cancelIdleCallback?.(id)
    }
    const timer = window.setTimeout(() => prefetchLazyWorkspaceModules(), 500)
    return () => window.clearTimeout(timer)
  }, [checking, project, user])

  useLayoutEffect(() => {
    const previous = prevModuleKey.current
    prevModuleKey.current = moduleKey
    if (previous === moduleKey || checking) return
    const mainEl = content.current
    moduleAnim.current?.cancel()
    moduleAnim.current = null
    if (!mainEl || typeof mainEl.animate !== 'function') return
    if (typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches) return
    // If the incoming view is still on an initial delayed loading notice, let its ready panel animate itself.
    if (mainEl.querySelector('.kei-delayed-status') && !mainEl.querySelector('h1')) return
    const anim = mainEl.animate(
      [
        { opacity: 0, transform: 'translateY(8px)', filter: 'blur(2.5px)' },
        { opacity: 1, transform: 'translateY(0)', filter: 'blur(0px)' },
      ],
      { duration: 260, easing: 'cubic-bezier(.16,.84,.28,1)' },
    )
    moduleAnim.current = anim
    void anim.finished.then(() => {
      if (moduleAnim.current === anim) moduleAnim.current = null
    }, () => {})
    return () => {
      if (moduleAnim.current === anim) {
        anim.cancel()
        moduleAnim.current = null
      }
    }
  }, [checking, content, moduleKey])

  useLayoutEffect(() => {
    if (!sticky) return
    const sync = () => setScrolled(window.scrollY > 8)
    sync()
    window.addEventListener('scroll', sync, { passive: true })
    return () => window.removeEventListener('scroll', sync)
  }, [sticky])

  useLayoutEffect(() => {
    if (checking) setOverlay(null)
  }, [checking])

  const localePending = Boolean(onRefreshLocale)
  useLayoutEffect(() => {
    if (localePending) return
    try { localStorage.setItem(authLocaleKey, language) } catch { /* The current URL still selects the language. */ }
  }, [language, localePending])

  useLayoutEffect(() => {
    if (!focusPending.current) return
    focusPending.current = false
    content.current?.focus({ preventScroll: true })
  }, [content, location.key])

  useEffect(() => {
    function shortcut(event: KeyboardEvent) {
      if (checking || event.isComposing || !(event.ctrlKey || event.metaKey) ||
        event.key.toLowerCase() !== 'k' || document.querySelector('dialog[open], [role="dialog"]')) return
      event.preventDefault()
      opener.current = document.activeElement instanceof HTMLElement && document.activeElement !== document.body
        ? document.activeElement : searchButton.current
      selected.current = false
      setOverlay({ key: location.key, kind: 'search' })
    }
    window.addEventListener('keydown', shortcut)
    return () => window.removeEventListener('keydown', shortcut)
  }, [checking, location.key])

  function show(kind: 'menu' | 'search', trigger: HTMLElement) {
    opener.current = trigger
    selected.current = false
    setOverlay({ key: location.key, kind })
  }

  function follow() {
    selected.current = true
    focusPending.current = true
    setOverlay(null)
  }

  function switchLocale() {
    const next = language === 'en' ? 'zh' : 'en'
    if (onRefreshLocale) {
      onRefreshLocale(next)
      return
    }
    const state = resourceReturn ? { ...location.state, resourceReturn }
      : ['new', 'criteria', 'assistants', 'report', 'comparison'].includes(active) ? location.state
        : testSetReturn ? { testSetReturn } : undefined
    void navigate(workspaceHref(location.pathname + location.search + location.hash, next), {
      replace: true, state,
    })
  }

  function picker() {
    const label = t('切换项目', 'Switch project')
    if (!projects.length) return null
    return <DropdownMenu.Root modal={false}>
      <DropdownMenu.Trigger className="workspace-pick" aria-label={label + (project ? ' · ' + project.name : '')}>
        <Boxes aria-hidden="true" /><span>{project?.name ?? t('选择项目', 'Select project')}</span>
        <ChevronsUpDown aria-hidden="true" />
      </DropdownMenu.Trigger>
      <DropdownMenu.Portal>
        <DropdownMenu.Content className="workspace-options" sideOffset={8} collisionPadding={12} align="start">
          <DropdownMenu.Group>
            {projects.map(item => <DropdownMenu.Item key={item.id} className="workspace-option" textValue={item.name}
              onSelect={() => {
                follow()
                void navigate(workspaceHref(projectOverviewHref(item.id), language))
              }}>
              <span><strong>{item.name}</strong><small>{item.id}</small></span>
              {item.id === project?.id && <Check aria-label={t('当前项目', 'Current project')} />}
            </DropdownMenu.Item>)}
          </DropdownMenu.Group>
        </DropdownMenu.Content>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>
  }

  function navigation(surface: 'sidebar' | 'menu') {
    return <nav className="workspace-nav" aria-label={t('工作空间', 'Workspace')}>
      {workspaceNavigation.map(group => <div className={'workspace-group workspace-group-' + group.id} key={group.id}
        role={group.zh ? 'group' : undefined} aria-label={group.zh ? t(group.zh, group.en) : undefined}>
        {group.zh && <span className="workspace-caption" aria-hidden="true">{t(group.zh, group.en)}</span>}
        {group.items.map(item => {
          const Icon = item.icon
          const label = t(item.zh, item.en)
          const current = active === item.id || item.id === 'runs' && (active === 'new' || active === 'local-result') ? 'page' : undefined
          const target = project && 'href' in item ? workspaceHref(item.href(project.id), language) : null
          if (item.id === 'review' && overviewReview && project && overviewPanelScope) {
            const id = 'workspace-review-' + surface
            return <button className="workspace-nav-item" type="button" id={id} key={item.id}
              title={label} onClick={() => {
                setOverlay(null)
                void navigate(location.pathname + location.search + location.hash, {
                  preventScrollReset: true, state: { p01: {
                    scope: overviewPanelScope, panel: { kind: 'reviews' },
                    focus: surface === 'menu' ? 'workspace-mobile-menu' : id, scroll: window.scrollY,
                  } },
                })
              }}>
              <Icon aria-hidden="true" /><span>{label}</span>
              {reviewCount > 0 && <small className="workspace-review-count">{reviewCount}</small>}
            </button>
          }
          if (!target) {
            const reason = 'href' in item ? t('请先选择项目', 'Select a project first') : t('暂未接入', 'Not available yet')
            return <span className="workspace-nav-item" key={item.id} role="link" aria-disabled="true" tabIndex={0}
              aria-label={label + ' · ' + reason} aria-current={current} title={label + ' · ' + reason}>
              <Icon aria-hidden="true" /><span>{label}</span>{!('href' in item) && <small>{reason}</small>}
            </span>
          }
          return <Link className="workspace-nav-item" key={item.id} to={target} title={label} aria-label={label}
            aria-current={current} onMouseEnter={() => prefetchWorkspaceModule(item.id)}
            onFocus={() => prefetchWorkspaceModule(item.id)} onClick={follow}><Icon aria-hidden="true" /><span>{label}</span></Link>
        })}
      </div>)}
    </nav>
  }

  const home = '/?lang=' + language
  return <div className="workspace-shell portal-page" data-collapsed={collapsed} data-view={active}>
    <div className="workspace-landscape" aria-hidden="true"><Branch /><Branch /></div>
    <a className="workspace-skip" href="#content" onClick={event => {
      event.preventDefault()
      content.current?.focus()
    }}>{t('跳到工作区', 'Skip to workspace')}</a>
    <aside className="workspace-sidebar">
      <Link className="workspace-brand" to={home} reloadDocument aria-label="KEI Fabric"
        title={t('返回首页', 'Home')}><i aria-hidden="true" /><span><b>KEI</b> Fabric</span></Link>
      {picker()}
      {navigation('sidebar')}
    </aside>
    <div className="workspace-frame">
      <header ref={header} className="workspace-top" data-scrolled={sticky ? scrolled : undefined}
        lang={sticky ? language === 'en' ? 'en' : 'zh-CN' : undefined}>
        <button className="workspace-icon workspace-mobile" type="button" id="workspace-mobile-menu"
          aria-label={t('菜单', 'Menu')} aria-expanded={open === 'menu'} disabled={checking}
          onClick={event => show('menu', event.currentTarget)}><PanelLeft aria-hidden="true" /></button>
        <button className="workspace-icon workspace-collapse" type="button" aria-pressed={collapsed}
          aria-label={t('切换侧栏', 'Toggle sidebar')} onClick={() => setCollapsedByUser(!collapsed)}>
          {collapsed ? <PanelLeft /> : <PanelLeftClose />}
        </button>
        <div className="workspace-crumbs">
          <span>{(active !== 'overview' && project?.name) || t('工作空间', 'Workspace')}</span>
          <i aria-hidden="true">/</i><b>{title}</b>
        </div>
        <div className="workspace-tools">
          <button className="workspace-icon" type="button" ref={searchButton} disabled={checking}
            aria-label={t('搜索', 'Search')} title={t('搜索 Ctrl + K', 'Search Ctrl + K')}
            onClick={event => show('search', event.currentTarget)}><Search aria-hidden="true" /></button>
          <button className="workspace-locale" type="button" aria-label={t('Switch to English', '切换中文')}
            onClick={switchLocale}><Globe2 aria-hidden="true" />{language === 'en' ? '中文' : 'EN'}</button>
          {user ? <DropdownMenu.Root modal={false}>
            <DropdownMenu.Trigger className="workspace-avatar" aria-label={t('账号菜单', 'Account menu') + ' · ' + user.display_name}
              title={user.display_name}>{Array.from(user.display_name.trim())[0]?.toUpperCase() ?? '?'}</DropdownMenu.Trigger>
            <DropdownMenu.Portal>
              <DropdownMenu.Content className="workspace-options" sideOffset={8} collisionPadding={12} align="end">
                <DropdownMenu.Label className="workspace-account-name">{user.display_name}</DropdownMenu.Label>
                <DropdownMenu.Group>
                  <DropdownMenu.Item className="workspace-option" onSelect={logout}>{t('退出登录', 'Sign out')}</DropdownMenu.Item>
                </DropdownMenu.Group>
              </DropdownMenu.Content>
            </DropdownMenu.Portal>
          </DropdownMenu.Root> : !checking && <LoginLink className="workspace-login" language={language}>
            {t('登录', 'Sign in')}
          </LoginLink>}
        </div>
      </header>
      <main id="content" className="workspace-body-frame" ref={content} tabIndex={-1}
        onFocus={projectRunPage ? event => {
          if (!(event.target instanceof HTMLElement) || !header.current || window.scrollY <= 8) return
          const top = event.target.getBoundingClientRect().top
          const bottom = header.current.getBoundingClientRect().bottom
          if (top < bottom) window.scrollBy({ top: top - bottom - 8, behavior: 'instant' })
        } : undefined}>{children}</main>
      {footer && <footer className="workspace-footer">
        {footer}
        <div className="workspace-footer-links">
          {active !== 'catalog' &&
            <Link to={workspaceHref('/portal/catalog', language)}>{t('资产目录', 'Asset registry')}</Link>}
          <Link to={home} reloadDocument>KEI Fabric <ArrowUpRight size={14} /></Link>
        </div>
      </footer>}
    </div>
    {open && <Dialog.Root open onOpenChange={value => { if (!value) setOverlay(null) }}>
      <Dialog.Portal>
        <Dialog.Overlay className="workspace-overlay" />
        <Dialog.Content className="workspace-popup" aria-describedby={undefined}
          onCloseAutoFocus={event => {
            event.preventDefault()
            const element = opener.current
            if (selected.current) {
              content.current?.focus({ preventScroll: true })
            } else if (!checking && element?.isConnected && element.getClientRects().length &&
              !element.matches(':disabled') && !element.closest('[inert], [hidden]')) {
              element.focus({ preventScroll: true })
            } else {
              content.current?.focus({ preventScroll: true })
            }
          }}>
          <header><Dialog.Title>{open === 'menu' ? t('工作空间', 'Workspace') : t('搜索工作空间', 'Search workspace')}</Dialog.Title>
            <Dialog.Close className="workspace-icon" aria-label={t('关闭', 'Close')}><X aria-hidden="true" /></Dialog.Close>
          </header>
          {open === 'menu' ? <div className="workspace-menu">{picker()}{navigation('menu')}</div>
            : <WorkspaceSearch project={project?.id} language={language} select={follow} />}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>}
    {logoutFailed && <div className="toast" role="alert">{t('退出失败，请检查连接后重试。', 'Sign-out failed. Check your connection and try again.')}</div>}
  </div>
}
