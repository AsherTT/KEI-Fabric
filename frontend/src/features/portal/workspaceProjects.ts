import { useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query'
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import {
  authQuery, browserSessionRevision, listProjects, projectListQuery, projectQuery, ProjectRequestError,
  type CurrentUser,
} from '@/api/client'
import { clearInitialProjects, peekInitialProjects } from './workspacePrefetch'

const routeAllowance = 5_000
const visibleRecheck = 30_000
const preferenceKey = (user: string) => 'kei:last-project:' + user

export function lastProject(user: string, selected?: string) {
  try {
    const key = preferenceKey(user)
    if (selected) localStorage.setItem(key, selected)
    return localStorage.getItem(key)
  } catch { return null }
}

function forgetProject(user: string, project: string) {
  try {
    if (lastProject(user) === project) localStorage.removeItem(preferenceKey(user))
  } catch { /* A disabled store has no preference to clear. */ }
}

type Rejection = 'missing' | 'detail'
type RejectedProject = { reason: Rejection }

export function isProjectQuery(key: readonly unknown[], project: string) {
  return key[0] !== projectListQuery.queryKey[0] && key[1] === project
}

export function useWorkspaceProjects(cache: QueryClient, user: string | undefined, route: string, project: string | null,
  confirmedSession: CurrentUser | undefined) {
  const identityCache = useQueryClient()
  const [visit, setVisit] = useState({ project, number: 0 })
  const number = visit.project === project ? visit.number : visit.number + 1
  if (visit.project !== project) setVisit({ project, number })
  const listKey = useMemo(() => [...projectListQuery.queryKey, user ?? '', String(number)], [number, user])
  const initialPrefetch = useMemo(() => (number === 0 ? peekInitialProjects(user) : undefined), [number, user])
  const [blockingRecheck, setBlockingRecheck] = useState(false)
  const [focusCount, setFocusCount] = useState(0)
  const blockingRef = useRef(false)
  const blockingToken = useRef(0)
  const catalog = useQuery({
    ...projectListQuery,
    queryKey: listKey,
    queryFn: ({ signal }) => listProjects(AbortSignal.any([signal, AbortSignal.timeout(8_000)])),
    initialData: initialPrefetch?.items,
    initialDataUpdatedAt: initialPrefetch?.fetchedAt,
    staleTime: initialPrefetch ? routeAllowance : 0,
    enabled: Boolean(user),
    networkMode: 'always',
    refetchOnWindowFocus: false,
    refetchOnReconnect: 'always',
    refetchInterval: user ? visibleRecheck : false,
    refetchIntervalInBackground: false,
  }, cache)
  const { refetch } = catalog
  const checkedAt = catalog.dataUpdatedAt
  const lastReturn = useRef(0)
  const lastRevision = useRef(browserSessionRevision())
  const catalogRef = useRef({ isSuccess: catalog.isSuccess, data: catalog.data })
  catalogRef.current = { isSuccess: catalog.isSuccess, data: catalog.data }
  const foregroundCheck = useRef<{ key: typeof listKey; identityReads: number; projectReads: number } | undefined>(undefined)
  const previous = useRef(new Set<string>())
  const rejections = useRef(new Map<string, RejectedProject>())
  const [rejected, setRejected] = useState(new Map<string, RejectedProject>())

  const currentRevision = browserSessionRevision() ?? ''
  const authorizedIds = catalog.data
    ? catalog.data
      .filter(item => !rejected.has(item.id))
      .map(item => item.id)
      .sort()
      .join('|')
    : ''
  const authSignature = `${user ?? ''}|${currentRevision}|${authorizedIds}`
  const [authState, setAuthState] = useState({ signature: authSignature, epoch: 1 })
  const authEpoch = authState.signature === authSignature ? authState.epoch : authState.epoch + 1
  if (authState.signature !== authSignature) {
    setAuthState({ signature: authSignature, epoch: authEpoch })
  }

  const runBlockingRefetch = useCallback((cancelRefetch: boolean, notifyFocus = false) => {
    const token = ++blockingToken.current
    blockingRef.current = true
    setBlockingRecheck(true)
    void refetch({ cancelRefetch }).finally(() => {
      if (blockingToken.current === token) {
        blockingRef.current = false
        setBlockingRecheck(false)
        if (notifyFocus) setFocusCount(count => count + 1)
      }
    })
  }, [refetch])

  const runSilentRefetch = useCallback((cancelRefetch: boolean) => {
    const token = ++blockingToken.current
    void refetch({ cancelRefetch }).finally(() => {
      if (blockingToken.current === token) {
        blockingRef.current = false
        setBlockingRecheck(false)
        setFocusCount(count => count + 1)
      }
    })
  }, [refetch])

  const retry = useCallback(() => {
    runBlockingRefetch(false)
  }, [runBlockingRefetch])

  const rejectProject = useCallback((project: string, reason: Rejection) => {
    if (!user || rejections.current.get(project)?.reason === reason) return
    clearInitialProjects()
    rejections.current.set(project, { reason })
    forgetProject(user, project)
    // A later denial also retires any recovery request started by the earlier one.
    const filters = { predicate: (query: { queryKey: readonly unknown[] }) => isProjectQuery(query.queryKey, project) }
    void cache.cancelQueries(filters, { revert: false })
    cache.removeQueries(filters)
    setRejected(new Map(rejections.current))
    setAuthState(current => ({ ...current, epoch: current.epoch + 1 }))
  }, [cache, user])

  useLayoutEffect(() => {
    if (!user) return
    if (Date.now() - checkedAt >= routeAllowance) {
      // Silent background refresh when the current project is already authorized for this user.
      const alreadyAllowed = Boolean(project && catalog.isSuccess && catalog.data.some(item => item.id === project) && !rejections.current.has(project))
      if (alreadyAllowed) {
        void refetch({ cancelRefetch: false })
      } else {
        retry()
      }
    }
    // Check on navigation when this permission snapshot has aged.
    // An initial request and a navigation check share the observer for this visit.
  }, [catalog.data, catalog.isSuccess, checkedAt, project, refetch, retry, route, user])

  useLayoutEffect(() => {
    if (!project) return
    return () => {
      const filters = { predicate: (query: { queryKey: readonly unknown[] }) => isProjectQuery(query.queryKey, project) }
      void cache.cancelQueries(filters)
      cache.removeQueries({ predicate: query => isProjectQuery(query.queryKey, project) &&
        query.queryKey[0] !== 'experiment-comparison' && query.queryKey[0] !== 'attempt-evidence' })
    }
  }, [cache, project])

  useEffect(() => {
    if (!user) return
    function isAlreadyAllowed(target: string | null) {
      return Boolean(
        target &&
        catalogRef.current.isSuccess &&
        catalogRef.current.data?.some(item => item.id === target) &&
        !rejections.current.has(target),
      )
    }
    function onReturn() {
      const now = Date.now()
      if (document.visibilityState !== 'visible' || now - lastReturn.current < 200) return
      lastReturn.current = now
      const revisionNow = browserSessionRevision()
      const revisionChanged = !revisionNow || revisionNow !== lastRevision.current
      lastRevision.current = revisionNow
      if (!revisionChanged && isAlreadyAllowed(project)) {
        runSilentRefetch(true)
      } else {
        runBlockingRefetch(true, true)
      }
    }
    function onVisibility() {
      if (!project || document.visibilityState !== 'visible') {
        onReturn()
        return
      }
      const revisionNow = browserSessionRevision()
      const revisionChanged = !revisionNow || revisionNow !== lastRevision.current
      lastRevision.current = revisionNow
      lastReturn.current = Date.now()
      if (!revisionChanged && isAlreadyAllowed(project)) {
        runSilentRefetch(true)
        return
      }
      // Set the boundary before the window-focus observers can reuse cached access.
      foregroundCheck.current = {
        key: listKey,
        identityReads: identityCache.getQueryState(authQuery.queryKey)?.dataUpdateCount ?? 0,
        projectReads: cache.getQueryState(listKey)?.dataUpdateCount ?? 0,
      }
      void identityCache.refetchQueries({ queryKey: authQuery.queryKey, exact: true })
      runBlockingRefetch(true, true)
    }
    document.addEventListener('visibilitychange', onVisibility, true)
    window.addEventListener('focus', onReturn)
    window.addEventListener('pageshow', onReturn)
    return () => {
      document.removeEventListener('visibilitychange', onVisibility, true)
      window.removeEventListener('focus', onReturn)
      window.removeEventListener('pageshow', onReturn)
    }
  }, [cache, identityCache, listKey, project, runBlockingRefetch, runSilentRefetch, user])

  useEffect(() => {
    if (!user) return
    return cache.getQueryCache().subscribe(event => {
      if (event.type !== 'updated' || event.action.type !== 'error') return
      const error = event.query.state.error
      const [kind, project] = event.query.queryKey
      if (typeof project !== 'string' || !project || !(error instanceof ProjectRequestError)) return
      if (kind === 'registered-project' && (error.status === 403 || error.status === 404)) {
        if (rejections.current.has(project)) return
        rejectProject(project, 'detail')
        // A list already in flight might have been read before the denial.
        void cache.cancelQueries({
          queryKey: [...projectListQuery.queryKey, user, String(number)], exact: true,
        }).then(retry)
      } else if (error.status === 401 || error.status === 403 || error.status === 404) {
        // A child resource can be missing even when its project is still readable.
        retry()
      }
    })
  }, [cache, number, rejectProject, retry, user])

  // The project observer can render before the foreground identity observer updates.
  const foreground = foregroundCheck.current
  const identity = identityCache.getQueryState<CurrentUser>(authQuery.queryKey)
  const identityConfirmed = confirmedSession !== undefined && (foreground?.key !== listKey ||
    (identity?.status === 'success' && identity.fetchStatus === 'idle' &&
      identity.data === confirmedSession && identity.dataUpdateCount > foreground.identityReads))

  useLayoutEffect(() => {
    if (!user || !identityConfirmed || !catalog.isSuccess || catalog.isFetching) return
    const projectsState = cache.getQueryState(listKey)
    if (
      foregroundCheck.current?.key === listKey &&
      identity?.status === 'success' &&
      identity.fetchStatus === 'idle' &&
      identity.dataUpdateCount > foregroundCheck.current.identityReads &&
      projectsState?.status === 'success' &&
      projectsState.fetchStatus === 'idle' &&
      projectsState.dataUpdateCount > foregroundCheck.current.projectReads
    ) {
      foregroundCheck.current = undefined
    }
    const allowed = new Set(catalog.data.map(item => item.id))
    const remembered = lastProject(user)
    for (const project of previous.current) {
      if (!allowed.has(project)) rejectProject(project, 'missing')
    }
    if (remembered && !allowed.has(remembered)) forgetProject(user, remembered)
    previous.current = allowed

    for (const [project, rejection] of rejections.current) {
      if (!allowed.has(project)) {
        rejectProject(project, 'missing')
      } else if (rejection.reason === 'missing') {
        rejections.current.delete(project)
        setRejected(new Map(rejections.current))
      } else {
        void cache.fetchQuery({ ...projectQuery(project), staleTime: 0 }).then(() => {
          if (rejections.current.get(project) !== rejection) return
          rejections.current.delete(project)
          setRejected(new Map(rejections.current))
        }, () => { /* Quarantine continues until the detail itself confirms read access. */ })
      }
    }
  }, [cache, catalog.data, catalog.dataUpdatedAt, catalog.isFetching, catalog.isSuccess, identity?.dataUpdateCount, identity?.fetchStatus, identity?.status, identityConfirmed, listKey, rejectProject, user])

  function canReadProjectNow(target: string, requireSelectedProject = true) {
    if (!user || requireSelectedProject && target !== project ||
      document.visibilityState !== 'visible' || rejections.current.has(target)) return false
    const identity = identityCache.getQueryState<CurrentUser>(authQuery.queryKey)
    const projects = cache.getQueryState<Awaited<ReturnType<typeof listProjects>>>(listKey)
    if (identity?.status !== 'success' || identity.fetchStatus !== 'idle' || !identity.data?.authenticated ||
        identity.data.user?.id !== user ||
        projects?.status !== 'success' || (blockingRef.current && projects.fetchStatus !== 'idle') ||
        !projects.data?.some(item => item.id === target)) {
      return false
    }
    const check = foregroundCheck.current
    return check?.key !== listKey ||
      (identity.dataUpdateCount > check.identityReads && projects.dataUpdateCount > check.projectReads)
  }

  function readAuthorizedProject<T>(target: string, signal: AbortSignal, read: () => Promise<T>): Promise<T> {
    signal.throwIfAborted()
    if (canReadProjectNow(target)) return read()
    // A focus-triggered read joins the existing identity and project rechecks.
    return new Promise((resolve, reject) => {
      function cleanup() {
        unsubscribeIdentity()
        unsubscribeProjects()
        document.removeEventListener('visibilitychange', resume)
        signal.removeEventListener('abort', abort)
      }
      function abort() {
        cleanup()
        reject(signal.reason)
      }
      function resume() {
        if (signal.aborted || !canReadProjectNow(target)) return
        cleanup()
        try {
          resolve(read())
        } catch (error) {
          reject(error)
        }
      }
      const unsubscribeIdentity = identityCache.getQueryCache().subscribe(resume)
      const unsubscribeProjects = cache.getQueryCache().subscribe(resume)
      document.addEventListener('visibilitychange', resume)
      signal.addEventListener('abort', abort, { once: true })
      resume()
    })
  }

  const blockingFetch = blockingRecheck || (!catalog.isSuccess && catalog.isFetching)
  return {
    items: catalog.data?.filter(item => !rejected.has(item.id)) ?? [],
    proof: authEpoch,
    focusCount,
    identityConfirmed,
    checking: Boolean(user) && (!identityConfirmed || catalog.isPending || blockingFetch),
    ready: identityConfirmed && catalog.isSuccess && !blockingFetch,
    error: catalog.error,
    retry,
    rejected,
    canReadProjectNow,
    readAuthorizedProject,
  }
}

export type WorkspaceProjects = ReturnType<typeof useWorkspaceProjects>
