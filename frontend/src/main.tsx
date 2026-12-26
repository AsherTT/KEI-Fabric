import { authEntryPath, defaultAuthLocale, registerPath } from './app/authEntry'

function showEntryLoadError(kind: 'login' | 'register' | 'portal') {
  const language = new URLSearchParams(location.search).get('lang')
  const english = (language === 'en' || language === 'zh' ? language : defaultAuthLocale()) === 'en'
  const title = kind === 'portal'
    ? (english ? 'Unable to load the workspace page' : '工作区页面未能加载')
    : english
      ? (kind === 'register' ? 'Unable to load the registration page' : 'Unable to load the sign-in page')
      : (kind === 'register' ? '注册页面未能加载' : '登录页面未能加载')

  const main = document.createElement('main')
  main.style.cssText = 'min-height:100vh;display:grid;place-content:center;gap:1rem;padding:1.5rem;text-align:center;background:#f6f4f1;color:#30323a;font:1rem Manrope,HearHan,"Microsoft YaHei",sans-serif'
  main.setAttribute('aria-labelledby', 'entry-load-error')
  const heading = document.createElement('h1')
  heading.id = 'entry-load-error'
  heading.style.cssText = 'font-size:1.375rem;font-weight:600;margin:0'
  heading.textContent = title
  const retry = document.createElement('button')
  retry.type = 'button'
  retry.textContent = english ? 'Reload' : '重新加载'
  retry.style.cssText = 'justify-self:center;padding:.65rem 1.2rem;border:0;border-radius:.5rem;background:#404d82;color:white;font:inherit;cursor:pointer'
  retry.addEventListener('click', () => location.reload())
  document.documentElement.lang = english ? 'en' : 'zh-CN'
  document.title = title + ' | KEI Fabric'
  main.append(heading, retry)
  document.getElementById('root')!.replaceChildren(main)
}

const authPath = authEntryPath(location.pathname)
const portalPath = location.pathname === '/portal' || location.pathname.startsWith('/portal/')
if (location.pathname === '/') {
  void import('./features/home/Home').then(({ mountHome }) => mountHome())
} else if (authPath) {
  if (location.pathname !== authPath) {
    history.replaceState(history.state, '', authPath + location.search + location.hash)
  }
  void Promise.all([import('./app/startApp'), import('./app/App')])
    .then(([{ startApp }, { AuthPage }]) => startApp(AuthPage), () => showEntryLoadError(authPath === registerPath ? 'register' : 'login'))
} else if (portalPath) {
  void Promise.all([
    import('./app/startApp'),
    import('./features/portal/workspacePrefetch')
      .then(m => m.prefetchForPortalPath(location.pathname))
      .catch(() => undefined),
  ]).then(([{ startApp }]) => startApp(), () => showEntryLoadError('portal'))
} else {
  void import('./app/startApp').then(({ startApp }) => startApp(), () => showEntryLoadError('portal'))
}
