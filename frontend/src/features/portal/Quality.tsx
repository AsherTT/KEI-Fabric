import { Link, useNavigate } from 'react-router'
import { useRef, useState, type ReactNode } from 'react'
import type { CaseJudgment, ExperimentComparison, FrozenSource } from '@/api/client'
import { ProjectRequestError } from '@/api/client'
import { LoginLink } from '../auth/SessionAccess'
import { MovingMark } from './Motion'
import { staggerRow } from './staggerRows'
import { ArrowDownRight, ArrowRight, ArrowUpRight, BookOpen, ChevronDown, ChevronLeft, ChevronRight, FileText, ListFilter, PanelRight, Search, X } from 'lucide-react'
import { findSource, sourceLabel, versionName } from './recordLabels'
import { cases, Empty, href, Modal, Status, useEscape, useNarrow, type Row } from './shared'

const filters = ['全部结果', '由对变错', '已修复', '仍然通过']
const criticalFilter = '关键题由对变错'
const reasons = {
  not_run: '还没运行', timeout: '超时', run_failed: '运行失败', evaluation_failed: '没能评分', no_rule: '没有可用的评分规则',
} as const
export const judgmentLabels = { passed: '通过', failed: '未通过', unjudged: '未判定' } as const

type QualityRow = {
  id: string; title: string; input: string; base: string; candidate: string; status: string
  basePass: boolean | null; candidatePass: boolean | null; critical?: boolean
}
type ScoreProps = {
  label: string; name?: string; marks: (boolean | null)[]
  counts?: ExperimentComparison['baseline_counts']
}

function Score({ label, name, marks, counts }: ScoreProps) {
  const score = counts?.passed ?? marks.filter(Boolean).length
  const planned = counts?.planned ?? marks.length
  return <div className="score" role="group" aria-label={`${label} ${score} / ${planned}`}>
    <div className="metric-label">{label}{name && <small>{name}</small>}</div>
    <p>
      <strong>{String(score).padStart(2, '0')}</strong>
      <span>/ {String(planned).padStart(2, '0')}</span>
    </p>
    {marks.length <= 16 && <div className="ticks" aria-hidden="true">{marks.map((pass, index) =>
      <i key={index} className={pass === null ? 'pending' : pass ? 'yes' : 'no'} />)}</div>}
    {counts && <small className="score-counts">已判定 {counts.judged} · 未通过 {counts.failed} · 未判定 {counts.unjudged}</small>}
  </div>
}
export function QualityAnswer({ value, label, name, result, details }: {
  value: string; label: string; name?: string; result: (typeof judgmentLabels)[keyof typeof judgmentLabels]
  details?: ReactNode
}) {
  const amount = value.match(/^([+-]?\d[\d,.]*)\s+(亿元|万元|元)$/)
  return <div className={'answer ' + (result === '未通过' ? 'miss' : '')}
    data-long={value.length > 160 || value.includes('\n') || undefined}>
    <span>{label}{name && <small>{name}</small>}</span>
    <strong className={amount ? 'answer-amount' : 'answer-text'}>{amount ? <>{amount[1]}<small>{amount[2]}</small>
    </> : value}</strong>
    <em>{result}</em>
    {details}
  </div>
}

export function answerText(result: CaseJudgment) {
  const output = result.attempt?.output
  return output?.kind === 'answer' ? output.text : result.reason ? reasons[result.reason] : '未判定'
}

export function JudgmentDetails({ result, sources }: { result: CaseJudgment; sources: readonly FrozenSource[] }) {
  const output = result.attempt?.output
  const citation = output?.kind === 'answer' ? output.citation : null
  if (!result.attempt) return null
  const source = findSource(sources, citation)
  return <div className="attempt-details">
    <span>尝试 {result.attempt.attempt}</span>
    {result.reason && output?.kind === 'answer' && <span>{reasons[result.reason]}</span>}
    {citation && <details>
      <summary>{source ? sourceLabel(source) : '引用了其他资料 · 第 ' + citation.page + ' 页'}</summary>
      <span>引用记录 <code>{citation.source_id} / {citation.version_id}</code></span>
    </details>}
  </div>
}

export function JudgedOutput({ label, name, result, sources }: {
  label: string; name?: string; result: CaseJudgment; sources: readonly FrozenSource[]
}) {
  return <QualityAnswer label={label} name={name} value={answerText(result)} result={judgmentLabels[result.status]}
    details={<JudgmentDetails result={result} sources={sources} />} />
}

const conflictMessages: Record<string, string> = {
  '请选择当前退化的候选尝试': '这次回答已更新，请刷新后查看还能否查找原因。',
  '该编号已固定其他内容，请使用新编号': '这条记录已有其他内容，请刷新后再试。',
  '请等待原诊断完成': '正在检查出错原因，请等结果出来后再登记。',
  '请选择不同于原基准和候选的修复版本': '请选择改动前后都没有用过的修复版本。',
  '对照题须不同于原错题': '请选择另一道题来检查修复有没有影响原来的正确答案。',
  '对照题须在原候选中判为通过': '请选择改动后答对的另一道题。',
  '原错题和对照题在修复版通过后方可记录采纳': '两道题在修复后都通过，才能记录为可采纳。',
}

export function QualityActionError({ error, action }: { error: Error; action: string }) {
  let message = `${action}失败，请重试。`
  if (error instanceof ProjectRequestError) {
    if (error.status === 401 || error.status === 403) {
      return <p className="failure-msg" role="alert">
        请登录后继续操作。 <LoginLink className="text-link" />
      </p>
    }
    if (error.status === 404) message = '所选记录不存在或无权访问，请刷新后核对。'
    if (error.status === 409) {
      const detail = error.detail ?? ''
      message = Object.hasOwn(conflictMessages, detail) ? conflictMessages[detail] : '当前记录无法完成这项操作，请刷新后核对。'
    }
    if (error.status === 422) message = '请核对填写的内容，再试一次。'
  }
  return <p className="failure-msg" role="alert">{message}</p>
}

function CaseEvidence({ row, retest, source }: { row: Row; retest: () => void; source: () => void }) {
  return <div className="evidence-body" key={row.id}>
    <div className="case-title">
      <h3>{row.title}</h3>
      <Status value={row.status} />
    </div>
    <p className="question">{row.input}</p>
    <div className="answers">
      <QualityAnswer label="改动前回答" value={row.base} result={row.basePass ? '通过' : '未通过'} />
      <QualityAnswer label="改动后回答" value={row.candidate} result={row.candidatePass ? '通过' : '未通过'} /></div>
    <button className="quote" onClick={source}>
      <span>
        <BookOpen size={14} />财务摘要 · {row.page}<ArrowUpRight size={14} />
      </span>
      <q>{row.source}</q>
    </button>
    <p className="judgement">{row.reason}</p>
    <div className="case-actions">
      <Link className="text-link" to={href('finance', 'runs', 'RUN-1048')}>查看这次运行<ArrowRight size={14} /></Link>
      {row.status === '由对变错' && <button className="btn small" onClick={retest}>建立复测草稿</button>}</div>
  </div>
}
export function Source({ row, close }: { row: Row; close: () => void }) {
  return <Modal title="原文摘录" close={close}>
    <div className="source-paper">
      <div className="document-meta">
        <FileText size={17} />财务摘要<span>{row.page}</span>
      </div>
      <h3>财务摘要</h3>
      <p className="document-line">{row.source}</p>
      <hr />
      <dl>
        <div>
          <dt>对应题目</dt>
          <dd>{row.id} · {row.title}</dd>
        </div>
        <div>
          <dt>评分规则</dt>
          <dd>{row.rule}</dd>
        </div>
      </dl>
      <Link className="text-link" to={href('finance', 'lineage', 'source')} onClick={close}>查看资料与记录<ArrowRight size={15} /></Link>
    </div>
  </Modal>
}
export function Quality({ detail, retest, openSource }: { detail: string; retest: () => void; openSource: (row: Row) => void }) {
  return <QualityTable rows={cases} detail={detail} to={(id) => href('finance', 'quality', id)}
    renderEvidence={(row) => <CaseEvidence row={row} retest={retest} source={() => openSource(row)} />} />
}

export function QualityTable<T extends QualityRow>({ rows: allRows, detail, to, renderEvidence, comparison }: {
  rows: readonly T[]; detail: string; to: (id: string) => string; renderEvidence: (row: T) => ReactNode
  comparison?: ExperimentComparison
}) {
  const navigate = useNavigate()
  const [filter, setFilter] = useState(filters[0]), [query, setQuery] = useState('')
  const narrow = useNarrow()
  const tableHost = useRef<HTMLDivElement>(null)
  const lastTrigger = useRef<HTMLElement | null>(null)
  const options = comparison ? [filters[0], criticalFilter, ...filters.slice(1), '仍未通过', '未判定'] : filters
  const rows = allRows.filter(row => {
    const matches = filter === filters[0] || row.status === filter ||
      (filter === criticalFilter && row.critical && row.status === '由对变错')
    return matches && (row.title + row.id + row.input).toLowerCase().includes(query.trim().toLowerCase())
  })
  const selected = detail ? rows.find((row) => row.id === detail) : narrow ? undefined : rows[0]
  const change = (id: string) => void navigate(to(id))
  function close() {
    void navigate(to(comparison ? '_closed' : 'closed'), { replace: true })
    if (lastTrigger.current?.isConnected) lastTrigger.current.focus({ preventScroll: true })
  }
  useEscape(() => { if (!narrow && selected) close() })
  const index = selected ? rows.indexOf(selected) : -1
  const paging = <div className="sheet-controls">
    <button className="icon" aria-label="上一题" disabled={index <= 0} onClick={() => change(rows[index - 1].id)}>
      <ChevronLeft size={15} /></button>
    <button className="icon" aria-label="下一题" disabled={index < 0 || index >= rows.length - 1} onClick={() => change(rows[index + 1].id)}>
      <ChevronRight size={15} /></button>
    {!narrow && <button className="icon" aria-label="关闭单题详情" onClick={close}>
      <X size={14} /></button>}</div>
  const evidence = selected && renderEvidence(selected)
  return <div className={'quality-grid ' + (!selected ? 'without-sheet' : '')}>
    <div className="scoreline">
      <Score label="改动前通过" name={comparison && versionName(comparison.manifest.baseline)}
        marks={allRows.map(row => row.basePass)} counts={comparison?.baseline_counts} />
      <Score label="改动后通过" name={comparison && versionName(comparison.manifest.candidate)}
        marks={allRows.map(row => row.candidatePass)} counts={comparison?.candidate_counts} />
      <div className="change-metric">
        <div className="metric-label">答题变化</div>
        <div>
          <span><ArrowDownRight size={14} />由对变错</span>
          <strong>{comparison?.regressions ?? allRows.filter(c => c.status === '由对变错').length}</strong>
        </div>
        <div>
          <span><ArrowUpRight size={14} />由错变对</span>
          <strong>{comparison?.fixes ?? allRows.filter(c => c.status === '已修复').length}</strong>
        </div>
        {comparison && <small className="score-counts">关键题由对变错 {comparison.critical_regressions}</small>}
      </div>
    </div>
    <div className="quality-list">
      <div className="list-head">
        <h2>逐题对比 <small>{rows.length}</small>
        </h2>
        <div className="list-tools">
          <label className="search-inline">
            <Search size={14} />
            <input aria-label="搜索题目" placeholder="搜索题目" type="search" value={query} onChange={e => setQuery(e.target.value)} /></label>
          <label className="select">
            <ListFilter size={14} />
            <span>{filter}</span>
            <ChevronDown size={12} />
            <select aria-label="筛选答题变化" value={filter} onChange={e => setFilter(e.target.value)}>{options.map(f => <option key={f}>{f}</option>)}</select>
          </label>
        </div>
      </div>
      {rows.length ? <div ref={tableHost} className="table-scroll quality-scroll">
        <table className="case-table">
          <thead>
            <tr>
              <th scope="col">题目</th>
              <th scope="col">改动前回答</th>
              <th scope="col">改动后回答</th>
              <th scope="col">答题变化</th>
              <th scope="col" aria-label="查看详情" />
            </tr>
          </thead>
          <tbody key={comparison ? JSON.stringify([filter, query]) : undefined}>{rows.map((row, index) => <tr
            key={row.id} {...(comparison && staggerRow(index))} className={selected?.id === row.id ? 'selected' : ''}
            onClick={e => { if (!(e.target as HTMLElement).closest('a')) e.currentTarget.querySelector('a')?.click() }}>
            <td>
              <Link to={to(row.id)} aria-current={selected?.id === row.id ? 'true' : undefined} onClick={e => { lastTrigger.current = e.currentTarget }}>
                <b>{row.title}</b>
                <small>{row.id}{row.critical ? ' · 关键题' : ''}</small>
              </Link>
            </td>
            <td>{row.base}</td>
            <td>{row.candidate}</td>
            <td>
              <Status value={row.status} /></td>
            <td>
              <ChevronRight size={14} /></td>
          </tr>)}</tbody>
        </table>
        <MovingMark host={tableHost} selector="tr.selected" version={(selected?.id ?? '') + query + filter} vertical />
      </div> :
        <Empty title="没有符合条件的题目" action="清除筛选" onAction={() => { setFilter(filters[0]); setQuery('') }} />}
    </div>
    {selected && (narrow ? <Modal panel title="单题详情" controls={<>
      <code>{selected.id}</code>{paging}</>} close={close}>{evidence}</Modal> : <aside className="evidence-sheet" aria-label="单题详情" tabIndex={0}>
      <div className="sheet-meta">
        <span>
          <PanelRight size={15} />单题详情</span>
        <code>{selected.id}</code>{paging}</div>{evidence}</aside>)}
  </div>
}
