import { useLayoutEffect, useRef, type ReactNode } from 'react'
import { X } from 'lucide-react'
import { Dialog } from 'radix-ui'
import { useLocation, useSearchParams } from 'react-router'
import { browserSessionRevision, ProjectRequestError, type AnalysisCursor } from '@/api/client'
import { Button } from '@/components/ui/button'
import { useAnalysis } from './AnalysisUI'

export function useQualityAddress() {
  const [params, setParams] = useSearchParams()
  const { state } = useLocation()
  function update(changes: Record<string, string | number | undefined>, push = false, nextState = state) {
    const next = new URLSearchParams(params)
    for (const [name, value] of Object.entries(changes)) {
      if (value !== undefined) next.set(name, String(value))
      else next.delete(name)
    }
    setParams(next, { replace: !push, preventScrollReset: true, state: nextState })
  }
  return { params, update }
}

export function positive(value: string | null) {
  return value && /^[1-9][0-9]{0,8}$/.test(value) ? Number(value) : undefined
}

export function directoryCursor(value: string | null): AnalysisCursor | undefined {
  if (!value) return
  const [recorded_at, id, extra] = value.split('|')
  if (!extra && /^[\da-f-]{36}$/i.test(id ?? '') && Number.isFinite(Date.parse(recorded_at))) return { recorded_at, id }
}

export function directoryKey(position: AnalysisCursor) { return `${position.recorded_at}|${position.id}` }

export function isDenied(error: unknown) {
  return error instanceof ProjectRequestError && [401, 403, 404].includes(error.status)
}

export function isDefinitive(error: unknown) {
  return error instanceof ProjectRequestError && error.status >= 400 && error.status < 500
}

export function useQualityWrite() {
  const { project, access } = useAnalysis()
  const latest = useRef(access)
  const pending = useRef<AbortController | undefined>(undefined)
  useLayoutEffect(() => { latest.current = access }, [access])
  useLayoutEffect(() => () => pending.current?.abort(), [project])
  return async function write<T>(send: (signal: AbortSignal) => Promise<T>, verify: (value: T, signal: AbortSignal) => Promise<void>) {
    if (pending.current) throw new Error('A request is in flight')
    const controller = new AbortController()
    pending.current = controller
    try {
      const proof = latest.current.proof
      const revision = browserSessionRevision()
      const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(15_000)])
      const authorized = () => {
        signal.throwIfAborted()
        if (proof !== latest.current.proof || revision !== browserSessionRevision() || !latest.current.canReadProjectNow(project)) {
          throw new ProjectRequestError(403)
        }
      }
      authorized()
      const result = await send(signal)
      authorized()
      await verify(result, signal)
      authorized()
      return result
    } finally {
      pending.current = undefined
    }
  }
}

export function QualityDialog({ title, trigger, children }: { title: string; trigger: ReactNode; children: ReactNode }) {
  const { t } = useAnalysis()
  return <Dialog.Root>
    <Dialog.Trigger asChild>{trigger}</Dialog.Trigger>
    <Dialog.Overlay className="workspace-overlay quality-overlay" />
    <Dialog.Content className="workspace-popup quality-dialog" aria-describedby={undefined}>
      <header><Dialog.Title>{title}</Dialog.Title><Dialog.Close asChild>
        <Button type="button" variant="outline" aria-label={t('关闭', 'Close')}><X aria-hidden="true" /></Button>
      </Dialog.Close></header>
      {children}
    </Dialog.Content>
  </Dialog.Root>
}
