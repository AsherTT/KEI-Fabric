import { createContext, useContext, useEffect, useRef, type ReactNode } from 'react'
import { useQuery, useQueryClient, type QueryClient, type UseQueryResult } from '@tanstack/react-query'
import { Link, useLocation } from 'react-router'
import { authQuery, type CurrentUser } from '@/api/client'

const SessionNotification = createContext<() => void>(() => {})

export function recheckBrowserSession(cache: QueryClient) {
  // Drop the previous identity before fetching /me so its workspace cannot stay visible.
  return cache.resetQueries({ queryKey: authQuery.queryKey })
}

export function SessionNotifications({ children }: { children: ReactNode }) {
  const cache = useQueryClient()
  const channel = useRef<BroadcastChannel | null>(null)
  useEffect(() => {
    const updates = new BroadcastChannel('kei-session')
    channel.current = updates
    updates.onmessage = () => { void recheckBrowserSession(cache) }
    return () => { updates.close(); channel.current = null }
  }, [cache])
  return <SessionNotification.Provider value={() => channel.current?.postMessage('changed')}>
    {children}
  </SessionNotification.Provider>
}

export function useBrowserSession() {
  return { session: useQuery(authQuery), notifySessionChange: useContext(SessionNotification) }
}

export function LoginLink({ children = '前往登录工作台', className = 'btn' }: { children?: ReactNode; className?: string }) {
  const { pathname, search, hash } = useLocation()
  return <Link className={className} to={'/login?' + new URLSearchParams({ next: pathname + search + hash })}>{children}</Link>
}

export function SessionAccess({ session, children }: { session: UseQueryResult<CurrentUser>; children: ReactNode }) {
  if (session.isPending) return <p role="status">正在确认登录状态…</p>
  if (session.isError) return <div className="registry-alert"><p role="status">暂时无法确认登录状态。</p>
    <button type="button" className="btn" onClick={() => void session.refetch()}>重试读取</button></div>
  if (!session.data.authenticated) return <div className="registry-alert">
    <p role="status">登录后可查看已获授权的项目。</p><LoginLink /></div>
  return children
}
