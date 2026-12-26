import { useLayoutEffect, useRef, useState, type Dispatch, type SetStateAction } from 'react'
import { useSearchParams } from 'react-router'
import type { QueryClient } from '@tanstack/react-query'
import { getProject, ProjectRequestError, readVersionConnection, submitRun } from '@/api/client'
import { matchesRegisteredConnection } from './assistantCapabilities'
import type { Draft } from './shared'
import type { WorkspaceProjects } from './workspaceProjects'

type Selection = { draftId: string; project?: string; location: string }
type Outcome = { status: 'pending' } | { status: 'error'; error: Error } | { status: 'accepted'; runId: string }
type Submission = { project: string; origin: Selection; outcome: Outcome }

export function useDraftRuns(cache: QueryClient, access: WorkspaceProjects, location: string, saveDrafts: Dispatch<SetStateAction<Draft[]>>) {
  const [, setSearch] = useSearchParams()
  const [selection, select] = useState<Selection>()
  const entries = useRef(new Map<string, Submission>())
  const [submissions, setSubmissions] = useState(entries.current)
  const dismissed = useRef<Selection>(undefined)
  const active = selection?.location === location ? selection : undefined
  const activeRef = useRef(active)
  activeRef.current = active
  const mayView = (project: string) => access.ready && access.items.some(item => item.id === project)
  const publish = () => setSubmissions(new Map(entries.current))

  // This hook lives in the workbench keyed by the authenticated user.
  useLayoutEffect(() => () => entries.current.clear(), [])

  useLayoutEffect(() => {
    const permitted = new Set(access.items.map(item => item.id))
    const denied = (project: string) => access.rejected.has(project) || (access.ready && !permitted.has(project))
    if (selection && (!active || active.project && (denied(active.project) ||
      (!access.ready && (dismissed.current === active || entries.current.get(active.draftId)?.origin !== active))))) {
      select(undefined)
    }

    let changed = false
    for (const [id, entry] of entries.current) {
      if (denied(entry.project)) {
        entries.current.delete(id)
        changed = true
      } else if (entry.outcome.status === 'accepted' && access.ready) {
        entries.current.delete(id)
        changed = true
        void cache.invalidateQueries({ queryKey: ['run-history', entry.project] })
        if (entry.origin === active && dismissed.current !== active) {
          select(undefined)
          setSearch({ runProject: entry.project, run: entry.outcome.runId })
        }
      }
    }
    if (changed) setSubmissions(new Map(entries.current))
  }, [access, active, cache, selection, setSearch, submissions])

  function open(draft: Draft) {
    if (draft.target && !mayView(draft.target.projectId)) return
    if (entries.current.get(draft.id)?.outcome.status === 'error') {
      entries.current.delete(draft.id)
      publish()
    }
    select({ draftId: draft.id, project: draft.target?.projectId, location })
  }

  async function submit(draft: Draft) {
    const target = draft.target
    if (!active || active.draftId !== draft.id || dismissed.current === active || !target || !mayView(target.projectId)) return
    const existing = entries.current.get(draft.id)
    if (existing && existing.outcome.status !== 'error') return

    const attempt: Submission = { project: target.projectId, origin: active, outcome: { status: 'pending' } }
    entries.current.set(draft.id, attempt)
    publish()
    try {
      const signal = AbortSignal.timeout(8_000)
      const detail = await getProject(target.projectId, signal)
      if (detail.id === target.projectId && detail.member_role === 'readonly') {
        throw new ProjectRequestError(403, undefined, 'FORBIDDEN_READONLY_ROLE')
      }
      const version = detail.id === target.projectId && detail.versions.find(item =>
        item.agent_id === target.agentId && item.id === target.versionId)
      if (!version || !version.local_run_available ||
        target.buildSha256 && version.build_sha256 !== target.buildSha256 ||
        target.environmentId && version.environment_id !== target.environmentId) {
        throw new Error('Local smoke target or project role has changed')
      }
      const connection = await readVersionConnection(target.projectId, target.agentId, target.versionId, signal)
      if (matchesRegisteredConnection(connection, target.projectId, version) && connection.access.role === 'readonly') {
        throw new ProjectRequestError(403, undefined, 'FORBIDDEN_READONLY_ROLE')
      }
      if (!matchesRegisteredConnection(connection, target.projectId, version) ||
        !connection.access.can_run_local_smoke ||
        detail.member_role && detail.member_role !== connection.access.role) {
        throw new Error('Local smoke access could not be verified')
      }
      if (entries.current.get(draft.id) !== attempt || dismissed.current === active ||
        activeRef.current !== active || !access.canReadProjectNow(attempt.project, false)) {
        if (entries.current.get(draft.id) === attempt) {
          entries.current.delete(draft.id)
          publish()
        }
        return
      }
      const run = await submitRun(attempt.project, {
        agent_id: target.agentId, version_id: target.versionId, input_text: draft.input, submission_key: draft.id,
      })
      if (entries.current.get(draft.id) !== attempt) return
      if (run.project_id !== attempt.project) throw new Error('Unexpected project in run receipt')
      entries.current.set(draft.id, { ...attempt, outcome: { status: 'accepted', runId: run.id } })
      saveDrafts(previous => previous.filter(item => item.id !== draft.id))
      void cache.invalidateQueries({ queryKey: ['run-history', attempt.project], refetchType: 'none' })
    } catch (error) {
      if (entries.current.get(draft.id) !== attempt) return
      entries.current.set(draft.id, { ...attempt, outcome: { status: 'error', error: error instanceof Error ? error : new Error() } })
    }
    publish()
  }

  return {
    selectedId: active?.draftId,
    outcome: active ? submissions.get(active.draftId)?.outcome : undefined,
    waitingForAccess: Boolean(active?.project && submissions.get(active.draftId)?.origin === active && !access.ready),
    open,
    submit,
    dismiss: () => { dismissed.current = active },
    close: () => select(undefined),
  }
}

export type DraftRunActions = ReturnType<typeof useDraftRuns>
