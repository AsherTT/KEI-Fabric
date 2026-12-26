import { useQuery } from '@tanstack/react-query'
import { useId, useLayoutEffect, useRef, useState, type FormEvent } from 'react'
import {
  listSuiteVersions, ProjectRequestError, readSuiteVersion, updateScenarioDraft,
  type ScenarioDraft, type ScenarioUpdate, type SuiteVersionSummary,
} from '@/api/client'

type Fields = Omit<ScenarioUpdate, 'expected_revision'>
type Translate = (zh: string, en: string) => string
type Editor = { base: ScenarioDraft; fields: Fields; previousCases?: { basis: string; ids: string[] } }
type Feedback = 'ready' | 'saving' | 'saved' | 'conflict' | 'readonly' | 'unavailable' | 'error'
type ConflictBasis = 'idle' | 'checking' | 'ready' | 'failed'

function fieldsOf({ name, goal, suite_id, suite_version_id, case_ids }: ScenarioDraft): Fields {
  return { name, goal, suite_id, suite_version_id, case_ids }
}

const binding = (fields: Pick<Fields, 'suite_id' | 'suite_version_id'>) =>
  fields.suite_id + '/' + fields.suite_version_id
const suiteBinding = (suite: SuiteVersionSummary) => suite.suite_id + '/' + suite.version_id

function reapply(current: ScenarioDraft, { base, fields }: Editor): Editor {
  const changedCases = fields.case_ids.length !== base.case_ids.length ||
    fields.case_ids.some((id, index) => id !== base.case_ids[index])
  const changedBinding = binding(fields) !== binding(base)
  const needsCaseReview = changedCases && !changedBinding && binding(current) !== binding(base)
  return {
    base: current,
    fields: {
      ...(changedBinding || changedCases && !needsCaseReview ? fields : fieldsOf(current)),
      name: fields.name !== base.name ? fields.name : current.name,
      goal: fields.goal !== base.goal ? fields.goal : current.goal,
      ...(needsCaseReview ? { case_ids: [] } : {}),
    },
    previousCases: needsCaseReview ? { basis: binding(base), ids: fields.case_ids } : undefined,
  }
}

export function ScenarioDraftEditor({ current, visible, readable, checking, canWriteNow, reload, recheckAccess, t }: {
  current: ScenarioDraft
  visible: boolean
  readable: boolean
  checking: boolean
  canWriteNow: () => boolean
  reload: () => Promise<{ isSuccess: boolean; data?: ScenarioDraft }>
  recheckAccess: () => void
  t: Translate
}) {
  const [editor, setEditor] = useState<Editor | null>(null)
  const [status, setStatus] = useState<Feedback>('ready')
  const [conflictBasis, setConflictBasis] = useState<ConflictBasis>('idle')
  const mounted = useRef(false)
  const savingRound = useRef(0)
  const authorize = useRef(canWriteNow)
  authorize.current = canWriteNow
  const first = useRef<HTMLInputElement>(null)
  const openButton = useRef<HTMLButtonElement>(null)
  const wasOpen = useRef(false)
  const goalId = useId()
  const open = editor !== null
  const fields = editor?.fields
  const { id, project_id: project } = current
  useLayoutEffect(() => {
    mounted.current = true
    return () => { mounted.current = false; savingRound.current += 1 }
  }, [])
  useLayoutEffect(() => {
    if (visible && readable) return
    savingRound.current += 1
    setStatus(previous => previous === 'saving' ? 'error' : previous)
  }, [visible, readable])
  useLayoutEffect(() => {
    if (!visible || wasOpen.current === open) return
    wasOpen.current = open
    if (open) first.current?.focus()
    else openButton.current?.focus()
  }, [open, visible])

  const suiteList = useQuery({
    queryKey: ['scenario-suite-versions', project],
    queryFn: ({ signal }) => listSuiteVersions(project, signal),
    enabled: query => visible && open && query.state.status !== 'error', staleTime: 0, retry: false, retryOnMount: false,
  })
  const suiteId = fields?.suite_id ?? ''
  const suiteVersion = fields?.suite_version_id ?? ''
  const knownBinding = suiteList.isSuccess && suiteList.data.some(item => suiteBinding(item) === suiteId + '/' + suiteVersion)
  const suite = useQuery({
    queryKey: ['scenario-suite', project, suiteId, suiteVersion],
    queryFn: async ({ signal }) => {
      const value = await readSuiteVersion(project, suiteId, suiteVersion, signal)
      if (value.suite_id !== suiteId || value.version_id !== suiteVersion) throw new Error('Suite version binding mismatch')
      return value
    },
    enabled: query => visible && open && knownBinding && query.state.status !== 'error', staleTime: 0, retry: false, retryOnMount: false,
  })
  const missingCase = suite.isSuccess && fields?.case_ids.some(id => !suite.data.cases.some(item => item.id === id))
  const validCases = knownBinding && suite.isSuccess && fields && fields.case_ids.length > 0 && !missingCase
  const fetchingBasis = suiteList.isFetching || suite.isFetching || checking
  const mustReview = editor && (status === 'conflict' || current.revision !== editor.base.revision)
  const locked = status === 'readonly' || status === 'saving'

  async function refreshConflict() {
    setConflictBasis('checking')
    const [draft, initialList] = await Promise.all([reload(), suiteList.refetch()])
    if (!mounted.current) return
    let list = initialList
    // The list may have been read before the draft changed to a newly published basis.
    if (draft.isSuccess && draft.data && list.isSuccess &&
      !list.data.some(item => suiteBinding(item) === binding(draft.data!))) {
      list = await suiteList.refetch()
    }
    if (mounted.current) setConflictBasis(draft.isSuccess && list.isSuccess ? 'ready' : 'failed')
  }

  function change(values: Partial<Fields>) {
    setEditor(value => value && { ...value, fields: { ...value.fields, ...values } })
  }

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!visible || !readable || !canWriteNow() || !editor || !validCases || fetchingBasis || mustReview || locked || status === 'error') return
    const submitted = ++savingRound.current
    const currentSubmission = () => mounted.current && savingRound.current === submitted && authorize.current()
    setStatus('saving')
    try {
      const saved = await updateScenarioDraft(project, id, { ...editor.fields, expected_revision: editor.base.revision })
      if (!currentSubmission()) return
      if (saved.project_id !== project || saved.id !== id || saved.revision !== editor.base.revision + 1) {
        throw new Error('Scenario draft binding mismatch')
      }
      // Reopen from the server. A delayed write reply never repopulates a retired query cache.
      await reload()
      if (!currentSubmission()) return
      setEditor(null)
      setStatus('saved')
    } catch (error) {
      if (!currentSubmission()) return
      if (error instanceof ProjectRequestError && error.code === 'SCENARIO_REVISION_CONFLICT') {
        setStatus('conflict')
        void refreshConflict()
      } else if (error instanceof ProjectRequestError && error.code === 'FORBIDDEN_READONLY_ROLE') {
        setStatus('readonly')
        recheckAccess()
      } else if (error instanceof ProjectRequestError && [401, 403, 404].includes(error.status)) {
        setStatus('unavailable')
        void suiteList.refetch()
        recheckAccess()
      } else {
        setStatus('error')
      }
    }
  }

  if (!editor || !fields) return <>
    {status === 'saved' && <p role="status">{t('草稿已保存。', 'Draft saved.')}</p>}
    {readable && status !== 'readonly' && <button ref={openButton} type="button" className="btn" onClick={() => {
      if (!canWriteNow()) return
      setStatus('ready')
      setConflictBasis('idle')
      setEditor({ base: current, fields: fieldsOf(current) })
    }}>{t('编辑草稿', 'Edit draft')}</button>}
    {status === 'readonly' && <p role="status">{t('当前项目为只读。', 'Your project access is read-only.')}</p>}
  </>

  if (!readable) return null
  return <form className="scenario-draft-form" onSubmit={event => void save(event)}>
    {mustReview && <div className="registry-alert">
      <p role="alert">{t('草稿修订已变化，核对最新修订后可继续保存。', 'The draft revision has changed. Review it before saving again.')}</p>
      {conflictBasis === 'checking' && <p role="status">{t('正在刷新草稿和题本版本…', 'Refreshing the draft and test set versions…')}</p>}
      {conflictBasis === 'failed' && <p>{t('无法刷新完整依据，原输入已保留。', 'The full basis could not be refreshed. Your input is preserved.')}</p>}
      {conflictBasis === 'ready' && current.revision !== editor.base.revision && readable ? <>
        <dl className="scenario-basis">
          <div><dt>{t('最新名称与目标', 'Latest name and scope')} · r{current.revision}</dt><dd>{current.name}</dd><dd>{current.goal}</dd></div>
          <div><dt>{t('最新题本与选题', 'Latest test set and cases')}</dt><dd>{binding(current)} · {current.case_ids.join(', ')}</dd></div>
        </dl>
        <button className="btn" type="button" disabled={fetchingBasis || locked} onClick={() => {
          setEditor(reapply(current, editor))
          setStatus('ready')
          setConflictBasis('idle')
        }}>{t('保留改动并采用最新修订', 'Keep my changes and use the latest revision')}</button>
      </> : conflictBasis !== 'checking' && <button className="btn" type="button" disabled={fetchingBasis} onClick={() => void refreshConflict()}>
        {t('重试冲突依据', 'Retry conflict basis')}
      </button>}
    </div>}
    {status === 'readonly' && <p role="alert">{t('当前项目为只读，草稿未写入。', 'Your project access is read-only. The draft was not saved.')}</p>}
    {status === 'unavailable' && <p role="alert">{t('权限或选题依据已变化。已保留输入，请核对题本和题目。', 'Access or the case binding changed. Your input is preserved. Check the test set and cases.')}</p>}
    {status === 'error' && <p role="alert">{t('暂时无法确认保存结果。刷新草稿后可重试。', 'Could not confirm the save. Refresh the draft before trying again.')}</p>}
    <fieldset disabled={locked}>
      <legend>{t('仅编辑草稿', 'Draft changes')}</legend>
      <label>{t('场景名称', 'Scenario name')} <input ref={first} required maxLength={120} value={fields.name} onChange={e => change({ name: e.currentTarget.value })} /></label>
      <div className="scenario-input">
        <label htmlFor={goalId}>{t('适用目标', 'Scope and goal')}</label>
        <textarea id={goalId} required maxLength={4000} rows={3} value={fields.goal} onChange={e => change({ goal: e.currentTarget.value })} />
      </div>
      {suiteList.isError ? <p role="status">{t('题本版本读取失败。', 'Test set versions could not be loaded.')}</p>
        : <label>{t('评测集版本', 'Test set version')}
          <select value={knownBinding ? binding(fields) : ''} onChange={event => {
            const next = suiteList.data?.find(item => suiteBinding(item) === event.currentTarget.value)
            if (next) change({ suite_id: next.suite_id, suite_version_id: next.version_id, case_ids: [] })
          }}>
            <option value="" disabled>{t('请选择确切的已发布题本版本', 'Select the exact published test set version')}</option>
            {suiteList.data?.map(item => <option key={suiteBinding(item)} value={suiteBinding(item)}>{item.title} · {suiteBinding(item)}</option>)}
          </select>
        </label>}
      {fetchingBasis && <p role="status">{t('正在核对题本与修订…', 'Checking the test set and revision…')}</p>}
      {suiteList.isSuccess && !knownBinding && <p role="alert">{t('草稿绑定的题本版本不可用，请重选。', 'The bound test set version is unavailable. Select it again.')}</p>}
      {suite.isError && knownBinding && <p role="alert">{t('无法核对所选题本版本，请刷新或重选。', 'Unable to verify this test set version. Refresh or select it again.')}</p>}
      {knownBinding && suite.isSuccess && <>
        <p>{t('规则来自所选题本版本', 'Rules come from this test set version')} · <code>{suite.data.rule.id} / {suite.data.rule.version_id}</code></p>
        {editor.previousCases && <p role="status">
          {t('题本版本已变化，请在当前版本重新选题。原选题', 'The test set version changed. Select cases again. Previous selection')}
          {' '}{editor.previousCases.basis} · {editor.previousCases.ids.join(', ') || t('未选题', 'No cases')}
        </p>}
        {missingCase && <div>
          <p role="alert">{t('部分选题不在所选题本版本内。', 'Some selected cases are missing from this test set version.')}</p>
          <button className="btn" type="button" onClick={() => change({ case_ids: [] })}>{t('重新选择题目', 'Select cases again')}</button>
        </div>}
        <fieldset className="scenario-case-options">
          <legend>{t('选题', 'Cases')}</legend>
          {suite.data.cases.map(item => <label key={item.id}>
            <input type="checkbox" checked={fields.case_ids.includes(item.id)} onChange={event => change({
              case_ids: event.currentTarget.checked ? [...fields.case_ids, item.id] : fields.case_ids.filter(id => id !== item.id),
            })} />
            {item.id} · {item.input_text}
          </label>)}
        </fieldset>
      </>}
    </fieldset>
    <div className="scenario-actions">
      <button className="btn" type="submit" disabled={!readable || !validCases || fetchingBasis || Boolean(mustReview) || locked || status === 'error' ||
        !fields.name.trim() || !fields.goal.trim()}>{status === 'saving' ? t('正在保存…', 'Saving…') : t('保存草稿', 'Save draft')}</button>
      <button className="btn" type="button" disabled={status === 'saving'} onClick={() => {
        setEditor(null)
        setConflictBasis('idle')
        if (status !== 'readonly') setStatus('ready')
      }}>{t('关闭编辑', 'Close editor')}</button>
      <button className="btn" type="button" disabled={fetchingBasis || status === 'saving'} onClick={() => {
        if (mustReview) {
          void refreshConflict()
          return
        }
        void suiteList.refetch()
        if (knownBinding) void suite.refetch()
        void reload()
        if (status === 'error' || status === 'unavailable') setStatus('ready')
      }}>{t('刷新依据', 'Refresh basis')}</button>
    </div>
  </form>
}
