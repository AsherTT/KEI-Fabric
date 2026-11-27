import { Link, useNavigate, useSearchParams } from 'react-router'
import { useState } from 'react'
import { PaperTurn } from './PaperTurn'
import { ArrowRight, ArrowUpRight, Braces, CheckCheck, ChevronRight, CircleDot, Clock3, Database, FileText, Layers3, Network, Search } from 'lucide-react'
import type { EvaluationRun } from '@/api/client'
import { LocalDraftSubmit, LocalRunStatus } from './LocalRuns'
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
      <span className="asset-count">{asset === 'finance' ? '4 条用例' : '暂无用例'}</span>
      <ArrowUpRight size={16} />
    </Link>) :
      <Empty title="没有匹配的评测集" action="清除搜索" onAction={() => setQuery('')} />}
  </div>
}
export function Schema({ openSource }: { openSource: (row: Row) => void }) {
  const [sample, setSample] = useState(false)
  const fields = [
    ['case_id', '用例编号', 'string', 'FIN-01'], ['input', '任务输入', 'string', cases[0].input],
    ['expected', '正确依据', 'string', cases[0].source], ['source_ref', '来源位置', 'reference', 'DOC-02 · 第 2 页'],
    ['rule', '判定规则', 'string', cases[0].rule]
  ]
  return <section className="schema">
    <div className="section-top">
      <h2>样本与字段</h2>
      <div className="segment" data-second={sample || undefined}>
        <button aria-pressed={!sample} onClick={() => setSample(false)}>字段定义</button>
        <button aria-pressed={sample} onClick={() => setSample(true)}>样本数据</button>
      </div>
    </div>
    <PaperTurn page={sample ? "sample" : "fields"} order={sample ? 1 : 0}>
      <div className="table-scroll" tabIndex={0} aria-label="样本字段表">
        <table>
          <thead>
            <tr>{(sample ? ['用例编号', '任务输入', '原文依据', '来源'] : ['字段名称', '中文名', '数据类型', '示例值']).map(h => <th key={h}>{h}</th>)}</tr>
          </thead>
          <tbody className="schema-rows" key={sample ? 'records' : 'fields'}>{sample ? cases.map(c => <tr key={c.id}>
            <td>
              <Link className="text-link" to={href('finance', 'quality', c.id)}>{c.id}</Link>
            </td>
            <td>{c.input}</td>
            <td>{c.source}</td>
            <td>
              <button className="text-link" onClick={() => openSource(c)}>{c.page}<ArrowUpRight size={14} />
              </button>
            </td>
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
  source: { title: '财务摘要', type: '来源快照', id: 'DOC-02', desc: '收入取自第 2 页，支出取自第 3 页。四条回归用例引用同一份固定资料。', Icon: FileText },
  rule: { title: '金额与单位等价', type: '评分规则', id: 'RULE-01', desc: '将回答和依据统一换算到同一单位，再检查数值。收入与支出两道题使用这条规则。', Icon: Braces },
  suite: { title: '财报问答评测集', type: '评测资产', id: 'FIN-SET-01', desc: '固定 4 条用例、资料快照和判定条件，用于比较财报问答 Agent 的两个版本。', Icon: Layers3 },
  base: { title: '基准版全量回归', type: '基准运行', id: 'RUN-1047', desc: 'Agent v1.3 通过 3 / 4 道题。支出题返回 3 万元，原文为 30 万元。', Icon: CircleDot },
  candidate: { title: '候选版全量回归', type: '候选运行', id: 'RUN-1048', desc: 'Agent v1.4 通过 3 / 4 道题。支出题已修复，收入题新增退化。', Icon: CircleDot },
}
type NodeId = keyof typeof nodes
export function Lineage({ detail, openSource }: { detail: string; openSource: (row: Row) => void }) {
  const selected = Object.hasOwn(nodes, detail) ? detail as NodeId : 'suite'
  const active = nodes[selected]
  function node(id: NodeId) {    
const x = nodes[id]; return <Link to={href('finance', 'lineage', id)} className={'node ' + (selected === id ? 'active' : '')} key={id} aria-current={selected === id ? 'true' : undefined}>
      <x.Icon size={16} />
      <span>
        <small>{x.type}</small>
        <b>{x.title}</b>
        <code>{x.id}</code>
      </span>
    </Link>  
}
  return <div className="lineage-wrap">
    <section className="lineage-main">
      <div className="section-top">
        <h2>数据血缘</h2>
        <span className="subtle">2 个上游 · 2 个下游</span>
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
          <Network size={15} />节点详情</span>
        <code>{active.id}</code>
      </div>
      <div className="inner node-copy" key={selected}>
        <small className="subtle">{active.type}</small>
        <h3>{active.title}</h3>
        <p>{active.desc}</p>
        {selected === 'source' ? <button className="text-link" onClick={() => openSource(cases[0])}>查看来源快照<ArrowRight size={14} /></button> : selected === 'base' || selected === 'candidate' ? <Link className="text-link" to={href('finance', 'runs', active.id)}>查看运行<ArrowRight size={14} /></Link> : <Link className="text-link" to={href('finance', selected === 'suite' ? 'quality' : 'schema')}>{selected === 'suite' ? '查看用例质量' : '查看规则字段'}<ArrowRight size={14} />
        </Link>}</div>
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
          <dt>版本</dt>
          <dd>{row.version}</dd>
        </div>
        <div>
          <dt>执行时间</dt>
          <dd>{row.date.slice(0, 16).replace('T', ' ')}</dd>
        </div>
        <div>
          <dt>调用费用</dt>
          <dd>¥ {(row.cost / 1000).toFixed(3)}</dd>
        </div>
      </dl>
      <p>{row.input}</p>{row.state === '连接失败' ? <>
        <p className="failure-msg">文档页检索超时。此次未生成回答，用例尚未判定。</p>
        <button className="btn" onClick={() => create(row)}>沿用输入重试</button>
      </> : <Link className="text-link" to={href('finance', 'quality', row.id === 'RUN-1048' ? 'FIN-01' : 'FIN-02')}>查看用例判定<ArrowRight size={14} /></Link>}</div>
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
              <th>Agent 版本</th>
              <th>通过用例</th>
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
  const [version, setVersion] = useState(target?.versionName || request.run?.version || (asset === 'finance' ? 'v1.4.1' : 'v0.1'))
  const [input, setInput] = useState(request.run?.input || (request.retest ? '复测 FIN-01 本期收入，并以 FIN-02 本期支出作修复对照。' : '')), [fail, setFail] = useState(false), [error, setError] = useState('')
  return <Modal title={request.retest ? '建立复测草稿' : '新建任务草稿'} close={close}>
    <form className="task" onSubmit={e => {
      e.preventDefault(); if (!title.trim() || !version.trim() || !input.trim()) { setError('请填写名称、版本和任务输入。'); return }
      if (fail) { setFail(false); setError('模拟保存失败，输入已保留。'); return }
      save({ id: crypto.randomUUID(), title: title.trim(), version: version.trim(), input: input.trim(), from: request.run?.id || (request.retest ? 'RUN-1048' : ''), project: asset, target })
    }}>
      <div className="context-line">
        <Database size={15} />{target?.projectName ?? titles[asset]}{request.run && ' / ' + request.run.id}</div>
      <label>任务名称<input required maxLength={80} data-focus value={title} onChange={e => setTitle(e.target.value)} placeholder="输入任务名称" /></label>
      <label>Agent 版本<input required maxLength={32} value={version} readOnly={Boolean(target)} onChange={e => setVersion(e.target.value)} /></label>
      <label>任务输入<textarea required rows={4} maxLength={1200} value={input} onChange={e => setInput(e.target.value)} placeholder="填写要验证的用例与条件" /></label>
      {target ? null : <details>
        <summary>原型演示选项</summary>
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
export function Drafts({ rows, asset, newTask }: { rows: Draft[]; asset: Asset; newTask: () => void }) {
  const [id, setId] = useState('')
  const [params, setParams] = useSearchParams()
  const drafts = rows.filter(draft => draft.project === asset)
  const row = drafts.find(draft => draft.id === id)
  const runProject = params.get('runProject')
  const runId = params.get('run')

  function openRun(run: EvaluationRun) {
    setId('')
    setParams({ runProject: run.project_id, run: run.id })
  }

  return <>
    <div className="section-top">
      <h2>任务草稿</h2>
      <button className="btn" onClick={newTask}>新建草稿</button>
    </div>
    {runProject && runId ? <LocalRunStatus key={runProject + '/' + runId} project={runProject} id={runId} /> : null}
    {drafts.length ? drafts.map(x => <button key={x.id} className="asset-result draft" onClick={() => setId(x.id)}>
      <CheckCheck size={18} />
      <span>
        <b>{x.title}</b>
        <small>{x.version} · {x.target?.projectName ?? titles[asset]}</small>
      </span>
      <ChevronRight size={16} />
    </button>) : <Empty title="本次会话暂无草稿" text="可以在用例证据旁建立复测草稿。" />}
    {row && <Modal title={row.title} close={() => setId('')}>
      <div className="inner">
        <dl className="details">
          <div>
            <dt>版本</dt>
            <dd>{row.version}</dd>
          </div>
          <div>
            <dt>任务输入</dt>
            <dd>{row.input}</dd>
          </div>{row.from && <div>
            <dt>关联运行</dt>
            <dd>
              <Link className="text-link" to={href(asset, 'runs', row.from)}>{row.from}<ArrowUpRight size={14} />
              </Link>
            </dd>
          </div>}</dl>
        {row.target ? <LocalDraftSubmit draft={row} target={row.target} onSubmitted={openRun} /> : null}
      </div>
    </Modal>}</>
}
