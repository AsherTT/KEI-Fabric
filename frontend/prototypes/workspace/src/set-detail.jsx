import {useReview, Review, Demo, Note} from './sample-review'
import React, { useEffect, useRef, useState } from 'react'
import { ArrowLeft, BookOpenCheck, Check, ChevronLeft, ChevronRight, Columns2, Copy, FileText,
  Play, Scale, Search, Table2 } from 'lucide-react'
import { Table, TableBody, TableCell, TableRow, TableHead, TableHeader } from './table'
import { Input } from './input'

// Reference answers are independent of the assistant outputs used in review.
function references(t) {
  const scope = t('报表口径', 'Reporting scope')
  const metrics = t('财务指标', 'Metrics')
  const period = t('期间与确认', 'Timing')
  return {
    'FIN-04': [scope, t('集团合并口径，包含子公司的对外收入。', 'Group revenue, including external sales by subsidiaries.')],
    'FIN-11': [scope, t('人民币百万元。', 'CNY millions.')],
    'FIN-18': [period, t('截至 2024 年 12 月 31 日止年度。', 'The year ended 31 December 2024.')],
    'FIN-26': [t('引用与出处', 'Citations'), t('第 58 页，附注六。', 'Note 6, page 58.')],
    'FIN-37': [metrics, t('上升 2 个百分点。', 'Up 2 percentage points.')],
    'FIN-51': [metrics, t('否，经营现金流量净额为负。', 'No, net operating cash flow was negative.')],
    'FIN-08': [period, t('客户完成签收时确认。', 'On receipt by the customer.')],
    'FIN-32': [scope, t('已抵销重大内部交易。', 'Material intercompany sales were eliminated.')],
  }
}

export function SetDetail({ t, name, cases, back, run, draft, setDraft, Popup, busy, notify, Choice }) {
  const [table, setTable] = useState(false)
  const [query, search] = useState('')
  const [current, select] = useState(cases[0].id)
  const [checked, check] = useState([])
  const [showDraft, inspect] = useState(false)
  const active = useRef(null)
  const toolbar = useRef(null)
  const refs = references(t)
  const review=useReview({t,cases,refs,Choice,Popup,current,select,query,search,table,setTable})
  const matches = cases.filter(c => review.accept(c) &&
    [c.id, c.q, c.title, ...refs[c.id]].join(' ').toLowerCase().includes(query.trim().toLowerCase()))
  const item = matches.find(c => c.id === current) || matches[0]
  const index = matches.indexOf(item)
  const info={...review,item}
  const origin=useRef(null)
  function manage(){
    setTable(true)
    if(origin.current!==null){
      const y=origin.current
      requestAnimationFrame(()=>{window.scrollTo(0,y);document.querySelector('.tr4.now .go4')?.focus({preventScroll:true})})
      origin.current=null
    }
  }
  const hidden = checked.filter(id=>!matches.some(c=>c.id===id)).length
  const all = matches.length > 0 && matches.every(c => checked.includes(c.id))
  const some = matches.some(c => checked.includes(c.id))
  const copied = draft.includes(item?.id)
  const page = n => t('第 ' + n + ' 页', 'Page ' + n)
  const copyLabel = t('复制到草稿', 'Copy to draft')
  const draftLabel = t('本地草稿', 'Local draft')
  const placeholder = t('搜索题目、编号或参考答案', 'Search cases, IDs or answers')
  useEffect(() => {
    const row = active.current
    if (!row) return
    const list = row.parentElement
    if (list.scrollWidth > list.clientWidth) list.scrollLeft = row.offsetLeft - 8
  }, [item?.id, table, query])
  function copy(ids) {
    const next = [...new Set([...draft, ...ids])]
    setDraft(next)
    if (table) check([])
    notify(t('本地草稿共 ' + next.length + ' 题，刷新后清空', next.length + ' cases in local draft. Cleared on reload.'))
  }
  function toggle(ids, on) {
    check(on ? [...new Set([...checked, ...ids])] : checked.filter(id => !ids.includes(id)))
  }
  function open(id) {
    origin.current=window.scrollY
    select(id)
    setTable(false)
    if (toolbar.current.getBoundingClientRect().top < 0) toolbar.current.scrollIntoView()
    requestAnimationFrame(() => active.current?.focus({preventScroll:true}))
  }
  return <section id="p4" data-table={table}>
    <div className="topR"><button className="go4 back4" onClick={back}><ArrowLeft />{t('返回评测集','Back to test sets')}</button><Demo r={info}/></div>
    <div className="between head4">
      <div>
        <div className="flex4"><h1>{name}</h1><span className="tag4">v3</span><span className="badge">{t('已发布','Published')}</span><span className="scopeR">{t('仅统计 8 道示例题 · 模拟标注','8 samples only · Demo tags')}</span></div>
        <div className="flex4 meta">{t('120 道题','120 cases')}<i/>{t('今天 10:24 更新','Updated today 10:24')}<i/>{t('最近运行','Last run')} FIN-024</div>
      </div>
      <div className="flex4 spaced4">
        <button className="ghost" onClick={() => inspect(true)}><Copy />{draftLabel}{draft.length ? ' · '+draft.length : ''}</button>
        <button className="action" onClick={run} disabled={busy}><Play />{t('新建评测','New evaluation')}</button>
      </div>
    </div>
    <Review r={info}/>
    <div className="between tools4" ref={toolbar}>
      <div className="method switch4" role="group" aria-label={t('切换视图','View')}
        data-forward={table} style={{'--selected': Number(table)}}>
        <button aria-pressed={!table} onClick={() => setTable(false)}><Columns2 />{t('逐题核对','Inspect cases')}</button>
        <button aria-pressed={table} onClick={manage}><Table2 />{t('表格管理','Manage cases')}</button>
      </div>
      <div className="flex4 right4">
        <label className="query"><Search /><Input type="search" value={query} aria-label={placeholder}
          placeholder={placeholder} onChange={e=>search(e.target.value)} /></label>
        <div className="flex4" id="bulk4">
          {table ? <>
            <small>{t('已选 '+checked.length+' 题',checked.length+' selected')}{hidden>0&&<span className="hiddenR">{t('含 '+hidden+' 题未显示',hidden+' hidden')}</span>}</small>
            <button className="ghost copy4" disabled={!checked.length} onClick={()=>copy(checked)}><Copy />{copyLabel}</button>
          </> : <small>{t('示例题 ','Sample ')}{matches.length} / {cases.length}</small>}
        </div>
      </div>
    </div>
    {!item ? <div className="pane4 empty4" role="status">
      <h2>{t('没有找到匹配的题目','No matching cases')}</h2>
      <button className="go4" onClick={()=>{search('');review.clear(false)}}>{t('清空搜索与筛选','Reset search and filters')}</button>
    </div> : table ? <section className="pane4 sheet4 show4" key="table">
      <Table aria-label={name}>
        <TableHeader><TableRow className="tr4 th4">
          <TableHead><label><input type="checkbox" checked={all} aria-label={t('全选搜索结果','Select all matches')}
            ref={el=>{if (el) el.indeterminate = some && !all}} onChange={e=>toggle(matches.map(c=>c.id),e.target.checked)} />
            <span className="small4">{t('全选搜索结果','Select all matches')}</span></label></TableHead>
          {[t('编号','ID'),t('题目','Question'),t('参考答案','Reference answer'),t('主题','Topic'),t('原文证据','Source'),t('操作','Action')].map(h=><TableHead key={h}>{h}</TableHead>)}
        </TableRow></TableHeader>
        <TableBody>{matches.map(c => <TableRow key={c.id} aria-current={c.id===item.id}
          className={'tr4'+(checked.includes(c.id)?' hit':'')+(c.id===item.id?' now':'')} onClick={()=>open(c.id)}>
          <TableCell onClick={e=>e.stopPropagation()}><input type="checkbox" aria-label={t('选择 ','Select ')+c.id} checked={checked.includes(c.id)}
            onChange={e=>toggle([c.id],e.target.checked)} /></TableCell>
          <TableCell><small>{c.id}</small></TableCell>
          <TableCell className="subject">{c.q}{!['empty','error'].includes(review.mode)&&<span className="caseR">{review.risk[c.id]&&<strong>{t('关键风险','Key risk')} · </strong>}{review.source(c)}</span>}</TableCell>
          <TableCell className="muted4">{refs[c.id][1]}</TableCell>
          <TableCell><span className="tag4">{refs[c.id][0]}</span></TableCell>
          <TableCell><span className="source4"><FileText />{page(c.page)}</span></TableCell>
          <TableCell><button className="go4" aria-label={t('核对 ','Inspect ')+c.id}>{t('核对','Inspect')}<ChevronRight /></button></TableCell>
        </TableRow>)}</TableBody>
      </Table>
      <div className="between foot4"><small>{t('展示 '+matches.length+' 道示例题',matches.length+' sample cases')}</small>
        <small>{t('当前核对','Inspecting')}　{item.id}</small></div>
    </section> : <div className="split4 show4" key="reader">
      <section className="pane4 list4">
        <div className="between listTitle"><h3>{t('题目目录','Cases')}</h3><small>{matches.length}{t(' 题',' cases')}</small></div>
        {matches.map(c=><button key={c.id} ref={c===item?active:null} className={'item4'+(c===item?' active4':'')}
          aria-pressed={c===item} onClick={()=>select(c.id)}>
          <span className="between"><small>{c.id}　·　{c.title}</small><small>{page(c.page)}</small></span>
          <b>{c.q}</b>
        </button>)}
      </section>
      <section className="pane4 detail4">
        <div className="between">
          <div className="flex4"><b className="go4">{item.id}</b><span className="tag4">{item.title}</span></div>
          <button className="tiny" disabled={copied} onClick={()=>copy([item.id])}>{copied?<><Check />{t('已复制到草稿','In draft')}</>:<><Copy />{copyLabel}</>}</button>
        </div>
        <h2>{item.q}</h2>
        <Note r={info}/>
        <div className="answer4">
          <div><div className="caption4"><BookOpenCheck />{t('参考答案','Reference answer')}</div><b>{refs[item.id][1]}</b></div>
          <div><div className="caption4"><Scale />{t('判断标准','Criterion')}</div>{item.rule}</div>
        </div>
        <div className="doc4">
          <div className="between"><b className="flex4"><FileText />{t('年度财报节选','Report excerpt')}</b><small>{page(item.page)}</small></div>
          <div className="paper4 show4" key={item.id}>
            <div className="between running4"><small>{t('年度报告　/　财务报表附注','Annual report / Notes')}</small><small>{t('2024 年度','FY 2024')}</small></div>
            <h3>{item.title}</h3>
            <p>{item.id==='FIN-04' && <>{t('本集团合并财务报表以母公司及其子公司的财务报表为基础编制。','The group consolidates the accounts of the parent and its subsidiaries.')}<br/></>}
              <mark>{item.ev}</mark>
              {item.id==='FIN-04' && <><br/>{t('集团内部重大交易已在合并时抵销。','Material intragroup transactions have been eliminated.')}</>}</p>
            <div className="between docFoot"><span>{t('示例财报 · 排版示意','Sample report · Illustrative layout')}</span>{item.page}</div>
          </div>
        </div>
        <div className="between next4">
          <button className="go4" disabled={!index} onClick={()=>select(matches[index-1].id)}><ChevronLeft/>{t('上一题','Previous')}</button>
          <small aria-live="polite">{index+1} / {matches.length}</small>
          <button className="go4" disabled={index===matches.length-1} onClick={()=>select(matches[index+1].id)}>{t('下一题','Next')}<ChevronRight/></button>
        </div>
      </section>
    </div>}
    {showDraft && <Popup title={draftLabel} close={()=>inspect(false)}>
      <p>{draft.length?t('仅本标签页保留，刷新后清空。','Only in this tab. Cleared on reload.'):t('还没有题目。可从表格中勾选后复制。','No cases yet. Select cases in the table to copy them.')}</p>
      {cases.filter(c=>draft.includes(c.id)).map(c=><p key={c.id}><b>{c.id}</b>　{c.q}</p>)}
    </Popup>}
  </section>
}
