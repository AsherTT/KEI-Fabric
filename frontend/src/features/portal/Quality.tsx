import { Link, useNavigate } from 'react-router'
import { useRef, useState } from 'react'
import { MovingMark } from './Motion'
import { ArrowDownRight, ArrowRight, ArrowUpRight, BookOpen, ChevronDown, ChevronLeft, ChevronRight, FileText, ListFilter, PanelRight, Search, X } from 'lucide-react'
import { cases, Empty, href, Modal, Status, useEscape, useNarrow, type Row } from './shared'

const filters = ['全部变化', '新增退化', '已修复', '保持通过']

function Score({ candidate = false }: { candidate?: boolean }) {
  const score = cases.filter(x => candidate ? x.candidatePass : x.basePass).length
  return <div className="score">
    <div className="metric-label">{candidate ? '候选通过' : '基准通过'}<span className="mono">{candidate ? 'v1.4' : 'v1.3'}</span>
    </div>
    <p>
      <strong>{String(score).padStart(2, '0')}</strong>
      <span>/ {String(cases.length).padStart(2, '0')}</span>
    </p>
    <div className="ticks" aria-label={score + ' 题通过'}>{cases.map(x => <i key={x.id} className={(candidate ? x.candidatePass : x.basePass) ? 'yes' : 'no'} />)}</div>
  </div>
}
function Answer({ value, version, pass }: { value: string; version: string; pass: boolean }) {
  const amount = value.match(/^(\d+) (万元)$/)
  return <div className={'answer ' + (pass ? 'pass' : 'miss')}>
    <span>{version} <small className="mono">{version === '基准回答' ? 'v1.3' : 'v1.4'}</small>
    </span>
    <strong>{amount ? <>{amount[1]}<small>{amount[2]}</small>
    </> : value}</strong>
    <em>{pass ? '通过' : '未通过'}</em>
  </div>
}
function CaseEvidence({ row, retest, source }: { row: Row; retest: () => void; source: () => void }) {
  return <div className="evidence-body" key={row.id}>
    <div className="case-title">
      <h3>{row.title}</h3>
      <Status value={row.status} />
    </div>
    <p className="question">{row.input}</p>
    <div className="answers">
      <Answer version="基准回答" value={row.base} pass={row.basePass} />
      <Answer version="候选回答" value={row.candidate} pass={row.candidatePass} /></div>
    <button className="quote" onClick={source}>
      <span>
        <BookOpen size={14} />财务摘要 · {row.page}<ArrowUpRight size={14} />
      </span>
      <q>{row.source}</q>
    </button>
    <p className="judgement">{({ 'FIN-01': '换算到同一单位后，候选金额比原文高出 90 万元。', 'FIN-02': '候选版修正了基准回答中的十倍金额误差。' } as Record<string, string>)[row.id] || row.reason}</p>
    <div className="case-actions">
      <Link className="text-link" to={href('finance', 'runs', 'RUN-1048')}>关联运行<ArrowRight size={14} /></Link>
      {row.status === '新增退化' && <button className="btn small" onClick={retest}>建立复测草稿</button>}</div>
  </div>
}
export function Source({ row, close }: { row: Row; close: () => void }) {
  return <Modal title="来源快照" close={close}>
    <div className="source-paper">
      <div className="document-meta">
        <FileText size={17} />财务摘要 v1<span>{row.page}</span>
      </div>
      <h3>财务摘要</h3>
      <p className="document-line">{row.source}</p>
      <hr />
      <dl>
        <div>
          <dt>使用用例</dt>
          <dd>{row.id} · {row.title}</dd>
        </div>
        <div>
          <dt>判定规则</dt>
          <dd>{row.rule}</dd>
        </div>
      </dl>
      <Link className="text-link" to={href('finance', 'lineage', 'source')} onClick={close}>在血缘中查看<ArrowRight size={15} /></Link>
    </div>
  </Modal>
}
export function Quality({ detail, retest, openSource }: { detail: string; retest: () => void; openSource: (row: Row) => void }) {
  const navigate = useNavigate()
  const [filter, setFilter] = useState(filters[0]), [query, setQuery] = useState('')
  const narrow = useNarrow()
  const tableHost = useRef<HTMLDivElement>(null)
  const lastTrigger = useRef<HTMLElement | null>(null)
  const rows = cases.filter(row => (filter === filters[0] || row.status === filter) && (row.title + row.id + row.input).toLowerCase().includes(query.trim().toLowerCase()))
  const selected = detail ? rows.find((row) => row.id === detail) : narrow ? undefined : rows[0]
  const change = (id: string) => void navigate(href('finance', 'quality', id))
  function close() { void navigate(href('finance', 'quality', 'closed'), { replace: true }); if (lastTrigger.current?.isConnected) lastTrigger.current.focus({ preventScroll: true }) }
  useEscape(() => { if (!narrow && selected) close() })
  const index = selected ? rows.indexOf(selected) : -1
  const paging = <div className="sheet-controls">
    <button className="icon" aria-label="上一条用例" disabled={index <= 0} onClick={() => change(rows[index - 1].id)}>
      <ChevronLeft size={15} /></button>
    <button className="icon" aria-label="下一条用例" disabled={index < 0 || index >= rows.length - 1} onClick={() => change(rows[index + 1].id)}>
      <ChevronRight size={15} /></button>
    {!narrow && <button className="icon" aria-label="关闭证据" onClick={close}>
      <X size={14} /></button>}</div>
  const evidence = selected && <CaseEvidence row={selected} retest={retest} source={() => openSource(selected)} />
  return <div className={'quality-grid ' + (!selected ? 'without-sheet' : '')}>
    <div className="quality-list">
      <div className="scoreline">
        <Score />
        <Score candidate />
        <div className="change-metric">
          <div className="metric-label">判定变化</div>
          <div>
            <span>
              <ArrowDownRight size={14} />退化</span>
            <strong>{cases.filter(c => c.status === '新增退化').length}</strong>
          </div>
          <div>
            <span>
              <ArrowUpRight size={14} />修复</span>
            <strong>{cases.filter(c => c.status === '已修复').length}</strong>
          </div>
        </div>
      </div>
      <div className="list-head">
        <h2>回归用例 <small>{rows.length}</small>
        </h2>
        <div className="list-tools">
          <label className="search-inline">
            <Search size={14} />
            <input aria-label="搜索用例" placeholder="搜索用例" type="search" value={query} onChange={e => setQuery(e.target.value)} /></label>
          <label className="select">
            <ListFilter size={14} />
            <span>{filter}</span>
            <ChevronDown size={12} />
            <select aria-label="筛选判定变化" value={filter} onChange={e => setFilter(e.target.value)}>{filters.map(f => <option key={f}>{f}</option>)}</select>
          </label>
        </div>
      </div>
      {rows.length ? <div ref={tableHost} className="table-scroll quality-scroll">
        <table className="case-table">
          <thead>
            <tr>
              <th>用例名称</th>
              <th>基准回答</th>
              <th>候选回答</th>
              <th>判定变化</th>
              <th aria-label="核对" />
            </tr>
          </thead>
          <tbody>{rows.map(row => <tr key={row.id} className={selected?.id === row.id ? 'selected' : ''} onClick={e => { if (!(e.target as HTMLElement).closest('a')) e.currentTarget.querySelector('a')?.click() }}>
            <td>
              <Link to={href('finance', 'quality', row.id)} aria-current={selected?.id === row.id ? 'true' : undefined} onClick={e => { lastTrigger.current = e.currentTarget }}>
                <b>{row.title}</b>
                <small>{row.id}</small>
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
        <Empty title="没有符合条件的用例" action="清除筛选" onAction={() => { setFilter(filters[0]); setQuery('') }} />}
    </div>
    {selected && (narrow ? <Modal panel title="单题证据" controls={<>
      <code>{selected.id}</code>{paging}</>} close={close}>{evidence}</Modal> : <aside className="evidence-sheet" aria-label="单题证据">
      <div className="sheet-meta">
        <span>
          <PanelRight size={15} />单题证据</span>
        <code>{selected.id}</code>{paging}</div>{evidence}</aside>)}
  </div>
}
