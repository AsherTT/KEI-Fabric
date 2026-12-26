import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from 'react'
import { flushSync } from 'react-dom'
import { useQuery, useQueryClient, type QueryClient, type UseQueryResult } from '@tanstack/react-query'
import { Link, useLocation } from 'react-router'
import { authQuery, type CurrentUser } from '@/api/client'
import { clearInitialProjects } from '../portal/workspacePrefetch'

type SessionContextValue = {
  notify: (_pending?: boolean) => void
  rechecking: boolean
  session?: UseQueryResult<CurrentUser>
}

const SessionNotification = createContext<SessionContextValue>({ notify: (_pending?: boolean) => {}, rechecking: false })
const sessionEventKey = 'kei:session-event'

export function recheckBrowserSession(cache: QueryClient) {
  // Drop the previous identity before fetching /me so its workspace cannot stay visible.
  clearInitialProjects()
  return cache.resetQueries({ queryKey: authQuery.queryKey })
}

export function SessionNotifications({ children }: { children: ReactNode }) {
  const cache = useQueryClient()
  const session = useQuery(authQuery)
  const channel = useRef<BroadcastChannel | null>(null)
  const [rechecking, setRechecking] = useState(false)
  useEffect(() => {
    let revision = 0
    let deadline: number | undefined
    function confirm() {
      window.clearTimeout(deadline)
      const requested = ++revision
      flushSync(() => setRechecking(true))
      void recheckBrowserSession(cache).finally(() => {
        if (revision === requested) setRechecking(false)
      })
    }
    function receive(kind: string) {
      if (kind !== 'pending') {
        confirm()
        return
      }
      revision++
      flushSync(() => setRechecking(true))
      window.clearTimeout(deadline)
      deadline = window.setTimeout(confirm, 10_000)
    }
    function restore(event: PageTransitionEvent) {
      if (event.persisted) confirm()
      document.documentElement.removeAttribute('data-kei-suspended')
    }
    function suspend(event: PageTransitionEvent) {
      if (event.persisted) document.documentElement.setAttribute('data-kei-suspended', '')
    }
    function onStorage(event: StorageEvent) {
      if (event.key === sessionEventKey && event.newValue) receive(event.newValue.split(':')[0])
    }
    const updates = typeof BroadcastChannel === 'undefined' ? null : new BroadcastChannel('kei-session')
    channel.current = updates
    if (updates) updates.onmessage = event => receive(event.data)
    else window.addEventListener('storage', onStorage)
    window.addEventListener('pageshow', restore)
    window.addEventListener('pagehide', suspend)
    return () => {
      revision++
      window.clearTimeout(deadline)
      updates?.close()
      channel.current = null
      window.removeEventListener('storage', onStorage)
      window.removeEventListener('pageshow', restore)
      window.removeEventListener('pagehide', suspend)
    }
  }, [cache])
  return <SessionNotification.Provider value={{ rechecking, session, notify: pending => {
    const kind = pending ? 'pending' : 'changed'
    if (channel.current) channel.current.postMessage(kind)
    else {
      try { localStorage.setItem(sessionEventKey, kind + ':' + crypto.randomUUID()) } catch { /* Storage may be disabled. */ }
    }
  } }}>
    {children}
  </SessionNotification.Provider>
}

export function useBrowserSession() {
  const { notify, rechecking, session } = useContext(SessionNotification)
  const fallback = useQuery({ ...authQuery, enabled: !session })
  return { session: session ?? fallback, notifySessionChange: notify, rechecking }
}

export function LoginLink({ children = '前往登录工作台', className = 'btn', language }: {
  children?: ReactNode; className?: string; language?: 'zh' | 'en'
}) {
  const { pathname, search, hash } = useLocation()
  const params = new URLSearchParams({ next: pathname + search + hash })
  const lang = language ?? new URLSearchParams(search).get('lang')
  if (lang === 'en' || lang === 'zh') params.set('lang', lang)
  return <Link className={className} to={'/login?' + params}>{children}</Link>
}

export function SessionAccess({ session, children, language }: {
  session: UseQueryResult<CurrentUser>; children: ReactNode; language?: 'zh' | 'en'
}) {
  const en = language === 'en'
  if (session.isPending) return <p role="status" className="kei-delayed-status">{en ? 'Checking your session…' : '正在确认登录状态…'}</p>
  if (session.isError) return <div className="registry-alert"><p role="status">{en ? 'Unable to check your session.' : '暂时无法确认登录状态。'}</p>
    <button type="button" className="btn" onClick={() => void session.refetch()}>{en ? 'Retry' : '重试读取'}</button></div>
  if (!session.data.authenticated) return <div className="registry-alert">
    <p role="status">{en ? 'Sign in to view your accessible projects.' : '登录后可查看已获授权的项目。'}</p>
    <LoginLink language={language}>{en ? 'Sign in to workspace' : '前往登录工作台'}</LoginLink></div>
  return children
}
