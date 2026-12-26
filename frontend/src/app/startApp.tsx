import { lazy, StrictMode, Suspense, type ComponentType } from 'react'
import { createRoot } from 'react-dom/client'
import { BrowserRouter, Link, Route, Routes, useLocation } from 'react-router'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { authEntryPath, loginPath, registerPath } from './authEntry'
import { SessionNotifications } from '../features/auth/SessionAccess'
import { SmokeTransitionProvider } from '../features/auth/SmokeTransition'
import { getLoadedPortal, loadPortal } from '../features/portal/workspacePrefetch'
import '../styles.css'

const Portal = lazy(loadPortal)
const LazyAuthPage = lazy(async () => ({ default: (await import('./App')).AuthPage }))

function PortalRoute() {
  const Loaded = getLoadedPortal()
  if (Loaded) return <Loaded />
  return (
    <Suspense fallback={<main className="loading" role="status">正在打开页面…</main>}>
      <Portal />
    </Suspense>
  )
}

function MissingPage() {
  return <main className="loading">
    <h1>页面不存在</h1>
    <Link to="/portal">返回工作台</Link>
  </main>
}

function AuthRoute({ AuthPage }: { AuthPage?: ComponentType }) {
  const { pathname } = useLocation()
  if (!authEntryPath(pathname)) return <MissingPage />
  if (AuthPage) return <AuthPage />
  return (
    <Suspense fallback={<main className="loading" role="status">正在打开页面…</main>}>
      <LazyAuthPage />
    </Suspense>
  )
}

export function startApp(AuthPage?: ComponentType) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  })
  const authEntry = <AuthRoute AuthPage={AuthPage} />
  const workspace = <PortalRoute />

  createRoot(document.getElementById('root')!).render(
    <StrictMode>
      <QueryClientProvider client={client}>
        <BrowserRouter useTransitions={false}>
          <SessionNotifications>
            <SmokeTransitionProvider>
              <Routes>
                <Route path={loginPath} element={authEntry} />
                <Route path={registerPath} element={authEntry} />
                <Route path="/portal/*" element={workspace} />
                <Route path="*" element={<MissingPage />} />
              </Routes>
            </SmokeTransitionProvider>
          </SessionNotifications>
        </BrowserRouter>
      </QueryClientProvider>
    </StrictMode>,
  )
}
