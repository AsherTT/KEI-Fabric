import { Link, useNavigate, useSearchParams } from 'react-router'
import { useState, type ReactNode } from 'react'
import type { UseQueryResult } from '@tanstack/react-query'
import { PaperTurn } from './PaperTurn'
import { ArrowRight, ArrowUpRight, Braces, CheckCheck, ChevronRight, CircleDot, Clock3, Database, FileText, Layers3, Network, Search } from 'lucide-react'
import type { CurrentUser } from '@/api/client'
import { SessionAccess } from '../auth/SessionAccess'
import { LocalDraftSubmit, LocalRunStatus } from './LocalRuns'
import type { DraftRunActions } from './useDraftRuns'
import { cases, codes, Empty, exampleRuns, href, Modal, projectTitles, Status, titles, useNarrow, type Asset, type Draft, type LocalDraftTarget, type Row, type Run } from './shared'

export function Catalog({ search = '', close }: { search?: string; close?: () => void }) {
  const [query, setQuery] = useState(search)
  const choices = (['finance', 'service'] as const).filter(a => (titles[a] + codes[a]).toLowerCase().includes(query.trim().toLowerCase()))
  return <div className="catalog">
    <label className="catalog-search">
      <Search size={17} />
      <input aria-label="搜索评测集" data-focus placeholder="搜索评测集名称或编号" value={query} onChange={e => setQuery(e.target.value)} /></label>
    <div className="catalog-label">评测集 <span>{choices.length}</span>
    </div>
    {choices.length ? choices.map(asset => <Link className="asset-result" key={asset} to={href(asset, 'quality')} onClick={close}>
      <span className={'asset-glyph ' + asset}>
        <Layers3 size={21} /></span>
      <span>
        <b>{titles[asset]}</b>
        <small>{codes[asset]} · {projectTitles[asset]}</small>
      </span>
      <span className="asset-count">{asset === 'finance' ? '4 道题' : '暂无题目'}</span>
      <ArrowUpRight size={16} />
    </Link>) :
      <Empty title="没有匹配的评测集" action="清除搜索" onAction={() => setQuery('')} />}
  </div>
}
export function Schema({ openSource }: { openSource: (row: Row) => void }) {
  const fields = [
    ['case_id', '题目编号', 'string', 'FIN-01'], ['input', '任务输入', 'string', cases[0].input],
    ['expected', '正确依据', 'string', cases[0].source], ['source_ref', '来源位置', 'reference', 'DOC-02 · 第 2 页'],
    ['rule', '评分规则', 'string', cases[0].rule]
  ]
  const rows = cases.map(row => ({ ...row, expected: row.source }))
  return <SampleFields fields={fields} rows={rows} expectedLabel="原文依据"
    to={(id) => href('finance', 'quality', id)} openSource={openSource} />
}

export function SampleFields<T extends { id: string; input: string; expected: string; page?: string }>({
  fields, rows, expectedLabel, to, openSource,
}: {
  fields: string[][]; rows: readonly T[]; expectedLabel: string; to: (id: string) => string
  openSource: (row: T) => void
}) {
  const [sample, setSample] = useState(false)
  return <section className="schema">
    <div className="section-top">
      <h2>题目与字段</h2>
      <div className="segment" data-second={sample || undefined}>
        <button aria-pressed={!sample} onClick={() => setSample(false)}>查看字段</button>
        <button aria-pressed={sample} onClick={() => setSample(true)}>查看题目</button>
      </div>
    </div>
    <PaperTurn page={sample ? "sample" : "fields"} order={sample ? 1 : 0}>
      <div className="table-scroll" tabIndex={0} aria-label="题目与字段表">
        <table>
          <thead>
            <tr>{(sample ? ['题目编号', '任务输入', expectedLabel, '来源'] : ['字段名称', '含义', '数据类型', '示例值']).map(h => <th key={h}>{h}</th>)}</tr>
          </thead>
          <tbody className="schema-rows" key={sample ? 'records' : 'fields'}>{sample ? rows.map(c => <tr key={c.id}>
            <td>
              <Link className="text-link" to={to(c.id)}>{c.id}</Link>
            </td>
            <td>{c.input}</td>
            <td>{c.expected}</td>
            <td>{c.page ? (
              <button className="text-link" onClick={() => openSource(c)}>{c.page}<ArrowUpRight size={14} />
              </button>
            ) : '无来源'}</td>
          </tr>) : fields.map(([field, label, type, example]) => <tr key={field}>
            <td>
              <code>{field}</code>
            </td>
            <td>{label}</td>
            <td>
              <span className="datatype">{type}</span>
            </td>
            <td>{example}</td>
          </tr>)}</tbody>
        </table>
      </div>
    </PaperTurn>
  </section>
}
const nodes = {
  source: { title: '财务摘要', type: '原文摘录', id: 'DOC-02', desc: '收入取自第 2 页，支出取自第 3 页。四道题使用同一份财务摘要。', Icon: FileText },
  rule: { title: '金额与单位等价', type: '评分规则', id: 'RULE-01', desc: '将回答和依据统一换算到同一单位，再检查数值。收入与支出两道题使用这条规则。', Icon: Braces },
  suite: { title: '财报问答评测集', type: '评测集', id: 'FIN-SET-01', desc: '用同样的四道题、资料和评分规则，比较改动前后的回答。', Icon: Layers3 },
  base: { title: '改动前答完四道题', type: '运行记录', id: 'RUN-1047', desc: '改动前通过了 3 / 4 道题。支出题回答 3 万元，原文是 30 万元。', Icon: CircleDot },
  candidate: { title: '改动后答完四道题', type: '运行记录', id: 'RUN-1048', desc: '改动后通过了 3 / 4 道题。支出题答对了，收入题由对变错。', Icon: CircleDot },
}
export type LineageNodeId = keyof typeof nodes
export type LineageNode = Omit<(typeof nodes)[LineageNodeId], 'desc'>

export function Lineage({ detail, openSource }: { detail: string; openSource: (row: Row) => void }) {
  return <LineageGraph detail={detail} entries={nodes} to={(id) => href('finance', 'lineage', id)}
    renderDetail={(selected) => <>
      <p>{nodes[selected].desc}</p>
      {selected === 'source' ? <button className="text-link" onClick={() => openSource(cases[0])}>查看原文摘录<ArrowRight size={14} /></button> : selected === 'base' || selected === 'candidate' ? <Link className="text-link" to={href('finance', 'runs', nodes[selected].id)}>查看这次运行<ArrowRight size={14} /></Link> : <Link className="text-link" to={href('finance', selected === 'suite' ? 'quality' : 'schema')}>{selected === 'suite' ? '查看答题结果' : '查看题目与字段'}<ArrowRight size={14} /></Link>}
    </>} />
}

export function LineageGraph({ detail, entries, to, renderDetail }: {
  detail: string; entries: Record<LineageNodeId, LineageNode>; to: (id: LineageNodeId) => string
  renderDetail: (id: LineageNodeId) => ReactNode
}) {
  const selected = Object.hasOwn(entries, detail) ? detail as LineageNodeId : 'suite'
  const active = entries[selected]
  function node(id: LineageNodeId) {
    const x = entries[id]
    return <Link to={to(id)} className={'node ' + (selected === id ? 'active' : '')} key={id} aria-current={selected === id ? 'true' : undefined}>
      <x.Icon size={16} />
      <span>
        <small>{x.type}</small>
        <b>{x.title}</b>
        {x.id && <small>{x.id}</small>}
      </span>
    </Link>
  }
  return <div className="lineage-wrap">
    <section className="lineage-main">
      <div className="section-top">
        <h2>资料与记录</h2>
      </div>
      <div className="graph" data-node={selected}>
        <div className="node-col">{node('source')}{node('rule')}</div>
        <svg className="flow-edge" viewBox="0 0 40 112" preserveAspectRatio="none" aria-hidden="true">
          <path pathLength="1" d="M0 1h11q8 0 8 8v39q0 8 8 8h12 M0 111h11q8 0 8-8V64q0-8 8-8 M33 52l6 4-6 4" /></svg>
        <div className="node-col center">{node('suite')}</div>
        <svg className="flow-edge" viewBox="0 0 40 112" preserveAspectRatio="none" aria-hidden="true">
          <path pathLength="1" d="M0 56h10q8 0 8-8V9q0-8 8-8h13 M10 56q8 0 8 8v39q0 8 8 8h13 M34 0l4 1-4 3 M34 108l4 3-4 1" /></svg>
        <div className="node-col">{node('base')}{node('candidate')}</div>
      </div>
    </section>
    <aside className="node-detail">
      <div className="sheet-meta">
        <span>
          <Network size={15} />所选记录</span>
        {active.id && <span>{active.id}</span>}
      </div>
      <div className="inner node-copy" key={selected}>
        <small className="subtle">{active.type}</small>
        <h3>{active.title}</h3>
        {renderDetail(selected)}
      </div>
    </aside>
  </div>
}
export function Runs({ detail, create }: { detail: string; create: (task: Run) => void }) {
  const navigate = useNavigate()
  const runs = exampleRuns.slice(0, 3)
  const row = runs.find(x => x.id === detail)
  const narrow = useNarrow()
  const panel = row && <>
    <div className="sheet-meta">
      <span>
        <Clock3 size={15} />运行记录</span>
      <code>{row.id}</code>
    </div>
    <div className="inner run-copy" key={row.id}>
      <h3>{row.title}</h3>
      <Status value={row.state} />
      <dl className="details">
        <div>
          <dt>使用的版本</dt>
          <dd>{row.version}</dd>
        </div>
        <div>
          <dt>运行时间</dt>
          <dd>{row.date.slice(0, 16).replace('T', ' ')}</dd>
        </div>
        <div>
          <dt>调用费用</dt>
          <dd>¥ {(row.cost / 1000).toFixed(3)}</dd>
        </div>
      </dl>
      <p>{row.input}</p>{row.state === '连接失败' ? <>
        <p className="failure-msg">读取文档时超时。这次没有生成回答，也没有评分。</p>
        <button className="btn" onClick={() => create(row)}>沿用输入重试</button>
      </> : <Link className="text-link" to={href('finance', 'quality', row.id === 'RUN-1048' ? 'FIN-01' : 'FIN-02')}>查看答题结果<ArrowRight size={14} /></Link>}</div>
  </>
  return <div className={'runs-layout ' + (row ? 'with-record' : '')}>
    <section>
      <div className="section-top">
        <h2>运行历史</h2>
        <small className="subtle">最近三次示例运行</small>
      </div>
      <div className="table-scroll">
        <table>
          <thead>
            <tr>
              <th>运行名称</th>
              <th>使用的版本</th>
              <th>通过题数</th>
              <th>状态</th>
            </tr>
          </thead>
          <tbody>{runs.map(x => <tr key={x.id} className={row === x ? 'selected' : ''}>
            <td>
              <Link className="row-name" to={href('finance', 'runs', x.id)}>{x.title}<small>{x.id}</small>
              </Link>
            </td>
            <td>{x.version}</td>
            <td>{x.total ? x.passed + ' / ' + x.total : '—'}</td>
            <td>
              <Status value={x.state} /></td>
          </tr>)}</tbody>
        </table>
      </div>
    </section>
    {row && (narrow ? <Modal title="运行详情" panel close={() => void navigate(href('finance', 'runs'), { replace: true })}>{panel}</Modal> : <aside className="node-detail">{panel}</aside>)}</div>
}
export function TaskForm({ asset, request, save, close }: { asset: Asset; request: { run?: Run; retest: boolean; target?: LocalDraftTarget }; save: (draft: Draft) => void; close: () => void }) {
  const target = request.target
  const [title, setTitle] = useState(request.run?.title || (request.retest ? '收入题修复复测' : ''))
  const [version, setVersion] = useState(target?.versionName || request.run?.version ||
    (request.retest ? '修复后' : asset === 'finance' ? '改动后' : '客服质检示例'))
  const [input, setInput] = useState(request.run?.input ||
    (request.retest ? '重新回答本期收入题，再答一遍原本正确的本期支出题。' : '')), [fail, setFail] = useState(false), [error, setError] = useState('')
  return <Modal title={request.retest ? '建立复测草稿' : '新建任务草稿'} close={close} resumeOnAccess={Boolean(target)}>
    <form className="task" onSubmit={e => {
      e.preventDefault(); if (!title.trim() || !version.trim() || !input.trim()) { setError('请填写任务名称、使用的版本和任务输入。'); return }
      if (fail) { setFail(false); setError('模拟保存失败，输入已保留。'); return }
      save({ id: crypto.randomUUID(), title: title.trim(), version: version.trim(), input: input.trim(), from: request.run?.id || (request.retest ? 'RUN-1048' : ''), project: asset, target })
    }}>
      <div className="context-line">
        <Database size={15} />{target?.projectName ?? titles[asset]}{request.run && ' / ' + request.run.title}</div>
      <label>任务名称<input required maxLength={80} data-focus value={title} onChange={e => setTitle(e.target.value)} placeholder="输入任务名称" /></label>
      <label>使用的版本<input required maxLength={32} value={version} readOnly={Boolean(target)} onChange={e => setVersion(e.target.value)} /></label>
      <label>任务输入<textarea required rows={4} maxLength={1200} value={input} onChange={e => setInput(e.target.value)} placeholder="填写要检查的题目和条件" /></label>
      {target ? null : <details>
        <summary>演示选项</summary>
        <label className="check">
          <input type="checkbox" checked={fail} onChange={e => setFail(e.target.checked)} />模拟一次保存失败</label>
      </details>}
      {error && <p role="alert" className="failure-msg">{error}</p>}<div className="dialog-actions">
        <small>草稿仅在本次页面中保留</small>
        <button type="submit" className="primary">{error ? '重试保存' : '保存草稿'}<ArrowRight size={15} />
        </button>
      </div>
    </form>
  </Modal>
}
export function Drafts({ rows, asset, newTask, session, runs }: {
  rows: Draft[]; asset: Asset; newTask: () => void; session: UseQueryResult<CurrentUser>; runs: DraftRunActions
}) {
  const [params] = useSearchParams()
  const drafts = rows.filter(draft => draft.project === asset)
  const row = drafts.find(draft => draft.id === runs.selectedId)
  const runProject = params.get('runProject')
  const runId = params.get('run')

  return <>
    <div className="section-top">
      <h2>任务草稿</h2>
      <button className="btn" onClick={newTask}>新建草稿</button>
    </div>
    {runProject && runId && <SessionAccess session={session}>
      <LocalRunStatus key={runProject + '/' + runId} project={runProject} id={runId} />
    </SessionAccess>}
    {drafts.length ? drafts.map(x => <button key={x.id} className="asset-result draft" onClick={() => runs.open(x)}>
      <CheckCheck size={18} />
      <span>
        <b>{x.title}</b>
        <small>{x.version} · {x.target?.projectName ?? titles[asset]}</small>
      </span>
      <ChevronRight size={16} />
    </button>) : <Empty title="当前没有草稿" text="可以从单题详情里建立复测草稿。" />}
    {row && <Modal title={row.title} close={runs.close} startDismiss={runs.dismiss}>
      <div className="inner">
        <dl className="details">
          <div>
            <dt>使用的版本</dt>
            <dd>{row.version}</dd>
          </div>
          <div>
            <dt>任务输入</dt>
            <dd>{row.input}</dd>
          </div>{row.from && <div>
            <dt>草稿来自</dt>
            <dd>
              <Link className="text-link" to={href(asset, 'runs', row.from)}>
                {exampleRuns.find(run => run.id === row.from)?.title ?? '查看原运行'}<ArrowUpRight size={14} />
              </Link>
            </dd>
          </div>}</dl>
        {row.target && <LocalDraftSubmit pending={runs.outcome?.status === 'pending'}
          error={runs.outcome?.status === 'error' ? runs.outcome.error : undefined} submit={() => void runs.submit(row)} />}
      </div>
    </Modal>}</>
}
