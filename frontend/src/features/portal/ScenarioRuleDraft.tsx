import { useId, useRef, useState, type FormEvent } from 'react'
import { BookOpenCheck, Save, ScanLine } from 'lucide-react'
import { Link } from 'react-router'
import type { ScenarioVersion } from '@/api/client'
import { Modal } from './shared'

export type ScenarioText = (zh: string, en: string) => string
export type DirectoryReading = { search: string; filter: number; page: number; top: number; focus: string }
type RuleDraft = { name: string; fields: string[] }
export type ScenarioReading = {
  directory: DirectoryReading
  drafts: Map<string, RuleDraft>
  edits: Map<string, RuleDraft>
  cases: Map<string, { search: string; table: boolean }>
}

export function createScenarioReading(): ScenarioReading {
  return {
    directory: { search: '', filter: 0, page: 0, top: 0, focus: '' },
    drafts: new Map(),
    edits: new Map(),
    cases: new Map(),
  }
}

export function ruleDraftKey(id: string, version: number) {
  return id + '/' + version
}

export function ScenarioRuleDraft({ draftKey, record, memory, t, onSave, example, initiallySaved = false }: {
  draftKey: string; record?: ScenarioVersion; memory: ScenarioReading; t: ScenarioText; onSave?: (id: string) => void
  initiallySaved?: boolean; example?: string
}) {
  const id = draftKey
  const original: RuleDraft = {
    name: record?.snapshot.name ?? '',
    fields: [
      record?.snapshot.goal ?? '',
      record ? [...new Set(record.snapshot.rule.criteria.map(item => item.condition))].join('\n') : '',
      '', '', '',
      ...(record ? [''] : []),
    ],
  }
  const [value, change] = useState(() => memory.edits.get(id) ?? memory.drafts.get(id) ?? original)
  const [showPreview, preview] = useState(false)
  const [problem, setProblem] = useState<number>()
  const [saved, setSaved] = useState(initiallySaved)
  const fieldId = useId()
  const name = useRef<HTMLInputElement>(null)
  const inputs = useRef<Array<HTMLTextAreaElement | null>>([])
  const labels = [
    t('适用范围', 'Scope'), t('通过条件', 'Pass criteria'), t('不通过条件', 'Fail criteria'),
    t('证据要求', 'Evidence required'), t('证据不足时', 'Missing evidence'),
    t('仅诊断 · 执行效率', 'Diagnostic · efficiency'),
  ]

  function update(next: RuleDraft) {
    memory.edits.set(id, next)
    change(next)
    setSaved(false)
    setProblem(undefined)
  }

  function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const missing = !value.name.trim() ? -1 : value.fields.findIndex(field => !field.trim())
    if (!value.name.trim() || missing >= 0) {
      setProblem(missing)
      if (missing === -1) name.current?.focus()
      else inputs.current[missing]?.focus()
      return
    }
    const draft = { name: value.name.trim(), fields: value.fields.map(field => field.trim()) }
    const savedId = id === 'new' ? 'local-' + crypto.randomUUID() : id
    memory.drafts.set(savedId, draft)
    memory.edits.delete(id)
    change(draft)
    setSaved(true)
    onSave?.(savedId)
  }

  return <form className="scenario-pane scenario-draft-form scenario-rule-form" noValidate onSubmit={save}>
    <div className="scenario-selection-main">
      <h2>{record ? t('编辑判定标准', 'Edit decision rules') : t('本地规则草稿', 'Local rule draft')}</h2>
      {example && <Link className="scenario-text-action" to={example}><BookOpenCheck aria-hidden="true" />
        {t('查看样例', 'Examples')}</Link>}
    </div>
    <p className="scenario-caption">{t('草稿保存在本次访问，刷新或离开项目后清空。', 'The draft is kept for this visit and clears when you reload or leave the project.')}</p>
    {!record && <label>{t('场景名称', 'Scenario name')}
        <input ref={name} required maxLength={120} value={value.name} aria-invalid={problem === -1}
          onChange={event => update({ ...value, name: event.currentTarget.value })} />
      </label>}
    {value.fields.map((field, index) => <div className="scenario-input" key={index}>
      <label htmlFor={fieldId + index}><strong>{labels[index]}</strong></label>
      <textarea id={fieldId + index} ref={node => { inputs.current[index] = node }} rows={1} required maxLength={4000}
        value={field} aria-invalid={problem === index}
        onChange={event => update({ ...value, fields: value.fields.map((old, i) => i === index ? event.currentTarget.value : old) })} />
    </div>)}
    <footer className="scenario-editor-footer">
      <span className="scenario-caption">
        {saved ? <span role="status">{t('本地草稿已保存', 'Local draft saved')}</span>
          : record && t('基于场景发布版本', 'Based on scenario publication') + ' v' + record.version}
      </span>
      <div className="scenario-actions">
        <button type="button" className="scenario-action" onClick={() => preview(true)}><ScanLine aria-hidden="true" />
          {t('预览变更', 'Preview edits')}</button>
        <button type="submit" className="scenario-action scenario-primary"><Save aria-hidden="true" />{t('保存本地草稿', 'Save local draft')}</button>
      </div>
    </footer>
    {problem !== undefined && <p role="alert">{t('请补全判定标准', 'Complete all required fields')}</p>}
    {showPreview && <Modal title={t('预览变更', 'Preview edits')} close={() => preview(false)}>
      <div className="p05-dialog-body" tabIndex={0}>
        {(original.name === value.name && original.fields.every((field, index) => field === value.fields[index]))
          ? <p>{t('暂无变更', 'No changes')}</p>
          : <dl className="scenario-basis">
            {original.name !== value.name && <div><dt>{t('场景名称', 'Scenario name')}</dt><dd>{value.name}</dd></div>}
            {value.fields.map((field, index) => field !== original.fields[index] && <div key={index}>
              <dt>{labels[index]}</dt><dd>{original.fields[index] && <del>{original.fields[index]}</del>} <ins>{field}</ins></dd>
            </div>)}
          </dl>}
      </div>
    </Modal>}
  </form>
}

