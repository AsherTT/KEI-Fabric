import { useLayoutEffect, useRef } from 'react'
import { useQuery } from '@tanstack/react-query'
import { ArrowLeft } from 'lucide-react'
import { Link, Navigate, useLocation } from 'react-router'
import {
  browserSessionRevision, getProject, ProjectRequestError, readProjectRunAttempt, readProjectRunBatch,
  readProjectRunEvidence, readRunRecord,
} from '@/api/client'
import { ProjectRunBoard, RunItemUnavailable, RunReadState, type RunBoardMemory, type RunRead } from './ProjectRunBoard'
import { QueueRunView, RunBatchView, RunEvidenceView } from './ProjectRunEvidence'
import { projectRunsHref, type ProjectRunRoute } from './projectRunRoutes'
import { workspaceHref, workspaceText, type WorkspaceLanguage } from './workspaceNavigation'
import { analysisRunHref } from './analysisRoutes'
import type { WorkspaceProjects } from './workspaceProjects'
import './project-runs.css'

export type RunReading = {
  board: RunBoardMemory
  attempt?: string
  view?: { address: string; mode: 'flow' | 'fees'; step?: string }
}

type DetailRoute = Exclude<ProjectRunRoute, { kind: 'board' }>

async function readDetail(route: DetailRoute, read: RunRead, signal: AbortSignal) {
  const { project, id } = route
  switch (route.kind) {
    case 'queue':
      return { kind: route.kind, data: await read(signal, () => readRunRecord(project, id, signal)) } as const
    case 'trial':
      return { kind: route.kind, data: await read(signal, () => readProjectRunBatch(project, route.assessment, id, signal)) } as const
    case 'record':
      return { kind: route.kind, data: await read(signal, () => readProjectRunEvidence(project, id, signal)) } as const
    case 'attempt':
      return { kind: route.kind, data: await read(signal, () => readProjectRunAttempt(
        project, route.assessment, id, route.round, route.attempt, signal,
      )) } as const
  }
}

function ProjectRunDetail({ route, language, read, visible, reading, accessProof }: {
  route: DetailRoute; language: WorkspaceLanguage; read: RunRead; visible: boolean; reading: RunReading; accessProof: number
}) {
  const address = projectRunsHref(route.project, route)
  const location = useLocation()
  const revision = browserSessionRevision() ?? ''
  const result = useQuery({
    queryKey: ['run-workspace', route.project, address, accessProof, revision],
    queryFn: async ({ signal }) => {
      try {
        return await readDetail(route, read, signal)
      } catch (failure) {
        if (failure instanceof ProjectRequestError && failure.status === 404) {
          // Distinguish a missing child from a project denial before the workspace recheck.
          await read(signal, () => getProject(route.project, signal))
          throw new RunItemUnavailable()
        }
        throw failure
      }
    },
    enabled: visible,
    retry: false,
    staleTime: 0,
    gcTime: 30_000,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
  })
  const frame = useRef<HTMLElement>(null)
  const t = (zh: string, en: string) => workspaceText(language, zh, en)
  useLayoutEffect(() => {
    if (!visible || !result.data) return
    const source = location.state?.analysisFocus
    if (source?.anchor === 'run-report-entry' && typeof source.top === 'number' && Number.isFinite(source.top)) {
      window.scrollTo(0, source.top)
      frame.current?.querySelector<HTMLElement>('#run-report-entry')?.focus({ preventScroll: true })
      return
    }
    if (route.kind === 'attempt') {
      reading.attempt = `${route.round}:${route.attempt}`
      window.scrollTo(0, 0)
    } else if (route.kind === 'trial' && reading.attempt) {
      const anchor = reading.attempt
      delete reading.attempt
      const target = Array.from(frame.current?.querySelectorAll<HTMLElement>('[data-run-attempt]') ?? [])
        .find(node => node.dataset.runAttempt === anchor)
      target?.focus()
    }
  }, [location.state, reading, result.data, route, visible])
  const back = route.kind === 'attempt' ? projectRunsHref(route.project, { ...route, kind: 'trial' })
    : projectRunsHref(route.project)
  if (visible && new URLSearchParams(location.search).get('report') === '1' && result.data?.kind === 'record' && !result.isError) {
    const source = result.data.data
    return <Navigate replace to={workspaceHref(analysisRunHref(route.project, 'run-report', source.id, source.run_sha256), language)}
      state={location.state} />
  }
  return <section className="project-runs project-run-detail" ref={frame} lang={language === 'en' ? 'en' : 'zh-CN'}>
    <Link className="project-run-link project-run-back" to={workspaceHref(back, language)}>
      <ArrowLeft aria-hidden="true" />{route.kind === 'attempt' ? t('返回批次', 'Back to batch') : t('返回评测运行', 'Back to evaluation runs')}
    </Link>
    {visible && (result.isPending || result.isError) && <RunReadState error={result.error} retry={() => void result.refetch()} t={t} />}
    {visible && !result.isError && result.data?.kind === 'trial' && route.kind === 'trial' &&
      <RunBatchView data={result.data.data} route={route} language={language} t={t} />}
    {visible && !result.isError && result.data?.kind === 'queue' && route.kind === 'queue' &&
      <><QueueRunView data={result.data.data} route={route} language={language} t={t} />
        <p>{t('此旧队列记录未关联评测报告。', 'No evaluation report is linked to this legacy queue record.')}</p></>}
    {visible && !result.isError && (result.data?.kind === 'record' || result.data?.kind === 'attempt') &&
      <RunEvidenceView key={address} evidence={result.data.data} route={route} language={language} t={t}
        initial={reading.view?.address === address ? reading.view : undefined}
        remember={(mode, step) => { reading.view = { address, mode, step } }} />}
  </section>
}

export function ProjectRunWorkspace({ route, language, access, visible, reading }: {
  route: ProjectRunRoute; language: WorkspaceLanguage; access: WorkspaceProjects; visible: boolean; reading: RunReading
}) {
  const { project } = route
  const t = (zh: string, en: string) => workspaceText(language, zh, en)
  const accessNow = useRef(access)
  useLayoutEffect(() => { accessNow.current = access }, [access])
  const read: RunRead = async (signal, request) => {
    const revision = browserSessionRevision()
    const result = await accessNow.current.readAuthorizedProject(project, signal, request)
    signal.throwIfAborted()
    if (revision !== browserSessionRevision() || !accessNow.current.canReadProjectNow(project)) {
      throw new RunItemUnavailable()
    }
    return result
  }
  return route.kind === 'board'
    ? <ProjectRunBoard project={project} language={language} read={read} memory={reading.board} accessProof={access.proof} t={t} />
    : <ProjectRunDetail route={route} language={language} read={read} reading={reading} visible={visible}
      accessProof={access.proof} />
}
