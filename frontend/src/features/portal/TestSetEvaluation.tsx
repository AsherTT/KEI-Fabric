import { useQuery } from '@tanstack/react-query'
import { useCallback, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { Link, useLocation } from 'react-router'
import { readSuiteVersion } from '@/api/client'
import { Button } from '@/components/ui/button'
import { readPublishedScenario } from './publishedScenarios'
import { newEvaluationHref } from './shared'
import { testSetHref, transferIssue, type TestSetReturn, type TestSetTransfer } from './testSets'
import { workspaceHref, workspaceText, type WorkspaceLanguage } from './workspaceNavigation'
import type { WorkspaceProjects } from './workspaceProjects'

function selectionOf(value: TestSetTransfer | undefined, project: string, user: string) {
  if (!value || value.project !== project || value.user !== user ||
    typeof value.suite !== 'string' || !value.suite || typeof value.version !== 'string' || !value.version ||
    typeof value.scenario !== 'string' || !value.scenario || !['whole', 'selected', 'scenario'].includes(value.scope) ||
    typeof value.returnKey !== 'string' || !value.returnKey ||
    typeof value.snapshot !== 'string' || !/^[a-f0-9]{64}$/.test(value.snapshot) ||
    !Array.isArray(value.ids) || !value.ids.length || value.ids.length > 100 ||
    !value.ids.every(id => typeof id === 'string' && id) ||
    !Number.isSafeInteger(value.revision) || value.revision < 1 || value.revision > 2_147_483_647) return
  return value
}

export function TestSetEvaluation({ project, user, access, visible, language, carry, children }: {
  project: string; user: string; access: WorkspaceProjects; visible: boolean; language: WorkspaceLanguage
  carry?: TestSetReturn['transfer']
  children: (locked: boolean, authorized: boolean, onPreviewReady?: (ready: boolean) => void) => ReactNode
}) {
  const { search } = useLocation()
  const params = new URLSearchParams(search)
  const fromSet = params.get('fromSet') === '1'
  const selection = fromSet ? selectionOf(carry?.selection, project, user) : undefined
  const t = (zh: string, en: string) => workspaceText(language, zh, en)
  const check = useQuery({
    queryKey: ['test-set-verify-transfer', project, carry?.key, selection],
    queryFn: ({ signal }) => access.readAuthorizedProject(project, signal, async () => {
      const item = selection!
      const suite = await readSuiteVersion(project, item.suite, item.version, signal)
      const scenario = await readPublishedScenario(project, item.scenario, item.revision, signal)
      return transferIssue(item, suite, scenario)
    }),
    enabled: Boolean(selection), staleTime: 0, gcTime: 0,
  })

  const back = workspaceHref(testSetHref(project, selection?.suite, selection?.version), language)
  const matchesLink = selection && params.get('mode') === 'trial' && params.get('scenario') === selection.scenario &&
    params.get('version') === String(selection.revision) && params.get('case') === selection.ids[0]
  const verified = visible && check.isSuccess && !check.isFetching && check.data === null && matchesLink
  const lastVerified = useRef<typeof carry>(undefined)
  const [readyPreview, setReadyPreview] = useState<typeof carry>()
  const onPreviewReady = useCallback((ready: boolean) => {
    setReadyPreview(previous => ready ? carry : previous === carry ? undefined : previous)
  }, [carry])
  const waiting = Boolean(selection && !access.error && !access.rejected.has(project) && !check.isError &&
    (access.checking || check.isFetching || check.isPending))
  const retained = waiting && matchesLink && lastVerified.current === carry
  const previewWaiting = verified && readyPreview !== carry
  const showSelection = selection && visible && !waiting && !previewWaiting && check.isSuccess
  useLayoutEffect(() => {
    if (verified) lastVerified.current = carry
    else if (!retained) lastVerified.current = undefined
  }, [carry, retained, verified])

  if (!fromSet) return children(false, visible)
  const scope = selection?.scope === 'whole' ? t('整组题本', 'Whole test set')
    : selection?.scope === 'scenario' ? t('发布场景子集', 'Published scenario subset') : t('勾选题目', 'Selected cases')
  return <>
    <section className="test-sets-notice test-sets-transfer-status" aria-labelledby="set-evaluation-title">
      <h2 id="set-evaluation-title">{t('从评测集带入', 'Selection from test set')}</h2>
      {showSelection && <p>{scope} · <code>{selection.suite} / {selection.version}</code> · {t('题目', 'Cases')} {selection.ids.length}
        {selection.scope !== 'whole' && <small> · {selection.ids.join('、')}</small>}</p>}
      {showSelection && <p>{t('场景版本', 'Scenario version')}{' '}
        <code>{selection.scenario} / {selection.revision}</code></p>}
      {!selection ? <p role="status">{t('此选择已不可用，请返回评测集重新选择。', 'This selection is no longer available. Return to Test sets to choose again.')}</p>
        : !visible || check.isFetching || check.isPending ? <p role="status">{t('正在核对题本及场景版本…', 'Checking test set and scenario versions…')}</p>
        : check.isError ? <p role="alert">{t('无法核对选定版本。请重试或返回重新选择。', 'Unable to verify the selected versions. Retry or go back.')}</p>
        : check.data === 'no-match' ? <p role="status">{t('没有适用于此选题范围的已选发布场景版本。请返回选择匹配的版本。',
          'The selected published scenario does not cover this selection. Return and choose a matching version.')}</p>
        : check.data === 'unsupported' ? <p role="status">{t('当前入口仅支持单题，整组或多题仍按原选择保留。请返回并只勾选一道题。',
          'This entry supports one case. The original whole-set or multi-case selection is kept. Return and choose one case.')}</p>
        : !verified ? <p role="status">{t('选题与有效版本或地址不一致。请返回重新选择。',
          'The selection no longer matches the published version or link. Return and choose again.')}</p> : null}
      <div className="test-sets-row">
        {!waiting && !previewWaiting && <Link className="test-sets-link" to={back} state={selection && carry && { testSetReturn: carry.key }}>
          {t('返回评测集', 'Back to test set')}
        </Link>}
        {check.isError && <Button type="button" variant="outline" onClick={() => { void check.refetch() }}>{t('重试读取', 'Retry')}</Button>}
        {verified && !previewWaiting && <Link className="test-sets-link" to={newEvaluationHref({ project }, language)}>
          {t('清除带入范围，重新选择', 'Clear selection and choose again')}</Link>}
      </div>
    </section>
    {(verified || retained) && <div key={carry?.key} hidden={!verified} inert={!verified}>
      {children(true, Boolean(verified), onPreviewReady)}
    </div>}
  </>
}

