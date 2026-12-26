import type { ComponentProps, ComponentType } from 'react'
import { browserSessionRevision, type listProjects } from '@/api/client'

type ProjectList = Awaited<ReturnType<typeof listProjects>>
type CalibrationComponent = ComponentType<ComponentProps<typeof import('./CalibrationWorkspace').CalibrationWorkspace>>
type SettingsComponent = ComponentType<ComponentProps<typeof import('./ProjectSettingsWorkspace').ProjectSettingsWorkspace>>
type ReviewComponent = ComponentType<ComponentProps<typeof import('./HumanReviewWorkspace').HumanReviewWorkspace>>
type RetestComponent = ComponentType<ComponentProps<typeof import('./RetestWorkspace').RetestWorkspace>>

let portalModule: Promise<typeof import('./Portal')> | undefined
let resolvedPortal: ComponentType | undefined
let calibrationModule: Promise<typeof import('./CalibrationWorkspace')> | undefined
let resolvedCalibration: CalibrationComponent | undefined
let settingsModule: Promise<typeof import('./ProjectSettingsWorkspace')> | undefined
let resolvedSettings: SettingsComponent | undefined
let reviewModule: Promise<typeof import('./HumanReviewWorkspace')> | undefined
let resolvedReview: ReviewComponent | undefined
let retestModule: Promise<typeof import('./RetestWorkspace')> | undefined
let resolvedRetest: RetestComponent | undefined

export function loadPortal() {
  return (portalModule ??= import('./Portal').then(mod => {
    resolvedPortal = mod.default
    return mod
  }))
}

export function getLoadedPortal() {
  return resolvedPortal
}

export function preloadPortal() {
  void loadPortal()
}

export function loadCalibrationWorkspace() {
  return (calibrationModule ??= import('./CalibrationWorkspace').then(mod => {
    resolvedCalibration = mod.CalibrationWorkspace
    return mod
  }))
}

export function getLoadedCalibrationWorkspace() {
  return resolvedCalibration
}

export function loadProjectSettingsWorkspace() {
  return (settingsModule ??= import('./ProjectSettingsWorkspace').then(mod => {
    resolvedSettings = mod.ProjectSettingsWorkspace
    return mod
  }))
}

export function getLoadedProjectSettingsWorkspace() {
  return resolvedSettings
}

export function loadHumanReviewWorkspace() {
  return (reviewModule ??= import('./HumanReviewWorkspace').then(mod => {
    resolvedReview = mod.HumanReviewWorkspace
    return mod
  }))
}

export function getLoadedHumanReviewWorkspace() {
  return resolvedReview
}

export function loadRetestWorkspace() {
  return (retestModule ??= import('./RetestWorkspace').then(mod => {
    resolvedRetest = mod.RetestWorkspace
    return mod
  }))
}

export function getLoadedRetestWorkspace() {
  return resolvedRetest
}

export function prefetchForPortalPath(pathname: string) {
  const tasks: Promise<unknown>[] = [loadPortal()]
  if (/\/calibrations?(?:\/|$)/.test(pathname)) tasks.push(loadCalibrationWorkspace())
  else if (/\/settings(?:\/|$)/.test(pathname)) tasks.push(loadProjectSettingsWorkspace())
  else if (/\/review(?:\/|$)/.test(pathname)) tasks.push(loadHumanReviewWorkspace())
  else if (/\/retests?(?:\/|$)/.test(pathname)) tasks.push(loadRetestWorkspace())
  return Promise.all(tasks)
}

export function prefetchWorkspaceModule(id: string) {
  if (id === 'calibration') void loadCalibrationWorkspace()
  else if (id === 'settings') void loadProjectSettingsWorkspace()
  else if (id === 'review') void loadHumanReviewWorkspace()
  else if (id === 'retest') void loadRetestWorkspace()
}

export function prefetchLazyWorkspaceModules() {
  void loadCalibrationWorkspace()
  void loadProjectSettingsWorkspace()
  void loadHumanReviewWorkspace()
  void loadRetestWorkspace()
}

type PrefetchedProjects = {
  userId: string
  revision: string | null | undefined
  fetchedAt: number
  items: ProjectList
}

const PREFETCH_TTL_MS = 5_000
let prefetchedProjects: PrefetchedProjects | undefined

export function storeInitialProjects(userId: string, items: ProjectList) {
  prefetchedProjects = {
    userId,
    revision: browserSessionRevision(),
    fetchedAt: Date.now(),
    items,
  }
}

export function peekInitialProjects(userId: string | undefined): { items: ProjectList; fetchedAt: number } | undefined {
  if (!userId || !prefetchedProjects) return undefined
  const currentRevision = browserSessionRevision()
  if (
    prefetchedProjects.userId !== userId ||
    prefetchedProjects.revision !== currentRevision ||
    Date.now() - prefetchedProjects.fetchedAt > PREFETCH_TTL_MS
  ) {
    prefetchedProjects = undefined
    return undefined
  }
  return { items: prefetchedProjects.items, fetchedAt: prefetchedProjects.fetchedAt }
}

export function clearInitialProjects() {
  prefetchedProjects = undefined
}
