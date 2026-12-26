import {boardState,DemoState,Summary,Actions,Counts,Failure,ResultCell} from './outcomes'
import React,{useState} from 'react'
import {Search,ChevronDown,ChevronRight,Plus,ArrowRight,RefreshCw,CheckCircle2,CircleAlert,ArrowUpRight,Activity,Inbox} from 'lucide-react'
import {defaultTrial} from './assistant-preview'
import {Accordion} from 'radix-ui'
import {Pager} from './pager'
import {Table,TableBody,TableCell,TableHead,TableHeader,TableRow} from './table'
import {Progress} from './progress'
import {Input} from './input'
import {useLiquidSwitch} from './liquid-switch'

const names=[
 ['年度财报回归','Annual report regression'],['季度收入对比','Quarterly revenue'],['经营现金流核对','Operating cash flow'],['跨页表格取数','Multi-page tables'],['附注交叉引用','Footnote references'],['研发费用归集','R&D expenses'],['同比增速计算','Annual growth'],['分部收入核对','Segment revenue'],
 ['引用定位复测','Citation retest'],['费用与单位核验','Expenses and units'],['合并范围核验','Consolidation scope'],['关联交易抵销','Intercompany sales'],['收入确认时点','Revenue recognition'],['资产负债表问答','Balance sheet Q&A'],['表格跨行取数','Multi-row tables'],['金额精度检查','Rounding checks'],
 ['现金流量分类','Cash flow types'],['年度利润对比','Annual profit'],['披露日期核对','Disclosure dates'],['币种与汇率','Currency conversions'],
 ['年度财报问答','Annual report Q&A'],['金额与单位换算','Currency and units'],['引用页码与正文','Pages and citations'],['合并报表范围','Consolidation scope']]
const pad=n=>String(n).padStart(2,'0')
function sample(i){
 const state=i<8?1:i<20?2:3
 const offset=i-20
 const day=offset<12?0:offset<28?1:offset<68?2:3
 const daysAgo=day<2?day:day===2?2+Math.floor((offset-28)/8):7+Math.floor((offset-68)/4)
 const minutes=i<20?650-i*4:(day===0?624:1160)-((offset-[0,12,28,68][day])%[12,16,8,4][day])*34
 const total=[120,48,36,24,32,22,16,30,24,36,32,16,28,60,12,24,28,48,16,24,120,36,24,32][i%24]
 const done=i<3?[72,36,9][i]:i===8?18:i===9?28:state===3?total:Math.ceil(total*(.22+(i*13%64)/100))
 const passed=i===20?104:Math.round(done*(.74+((i*7)%25)/100))
 const issue=(i-8)%3
 return {i,state,day,id:({0:'FIN-025',8:'FIN-026',9:'FIN-027'})[i]||'FIN-'+String(228-i).padStart(3,'0'),title:names[i%24],version:['v1.3','v1.2','v1.0'][i%3],total,done,passed,issue,daysAgo,time:pad(Math.floor(minutes/60))+':'+pad(minutes%60),duration:55+i*11%244,fee:(done*(.016+(i%5)*.003)).toFixed(2)}
}
const seed=Array.from({length:128},(_,i)=>sample(i))
function Seg({items,value,set,label}){
 const indicator=useLiquidSwitch(value)
 return <div className="seg7 liquidSwitch" ref={indicator} role="group" aria-label={label}>{items.map((x,n)=><button key={n} aria-pressed={value===n} onClick={()=>set(n)}>{x}</button>)}</div>
}
export function RunBoard({t,review,go,Popup,Choice,create,checks,trials,busy,openHistory,hub,setHub,runs,version:versionLabel,checkLabel}) {
 const {runQuery:query='',runStatus:status=0,runVersion:version='all',runPages:pages={},runExpanded:expanded={},runExtra:extra=0,runPending:pending=false}=hub
 const change=fields=>setHub(h=>({...h,...fields}))
 const filters=fields=>change({runPages:{},runExpanded:{},...fields})
 const [selected,show]=useState(null)
 const labels=[t('全部','All'),t('运行中','Running'),t('待处理','Attention'),t('已结束','Finished')]
 const dates=[t('今天','Today'),t('昨天','Yesterday'),t('2–6 天前','2–6 days ago'),t('7 天前及更早','Older')]
 const reasons=[t('请求超时','Request timed out'),t('预算不足','Budget reached'),t('缺少证据','Missing evidence')]
 const advice=[t('先核对原请求的回执，确认是否已执行，再决定是否重试。','Verify the original receipt before retrying.'),t('剩余预算不足以完成下一题，已暂停后续调用。','Insufficient budget for the next case. Further calls paused.'),t('缺少引用原文，补齐证据后再核对结果。','Restore the cited passage before reviewing the result.')]
 const phases=[t('检索财报','Retrieving'),t('生成回答','Generating'),t('核对引用','Checking citations')]
 // Use the same history and trial identities as the overview and the agent preview.
 const active=hub.trial||defaultTrial
 const currentTrial=hub.dev||active.allow
 const rows=[
   ...Array.from({length:extra},(_,j)=>({...sample(0),id:'FIN-'+(228+extra-j),time:'11:'+pad(extra-j),done:0,passed:0,fee:'0.00',duration:0,title:['新增回归任务','New regression run']})),
   ...trials.map((x,n)=>({...sample(1),id:x.id,title:[x.goal,x.goal],version:versionLabel(x.v),done:busy&&!n?0:1,total:1,state:busy&&!n?1:3,custom:x,trial:n})),
   ...checks.map(x=>({...sample(20),id:x.id,title:[x.goal,x.goal],version:t('本地检查','Local check'),done:1,total:1,custom:x})),
   ...seed.slice(0,20),
   ...(currentTrial?[{...sample(20),id:'FIN-04',title:active.kind===3?['历史回答复查','Historical review']:['合并报表范围 · 单题试跑','Reporting scope · Trial'],version:active.v,done:1,total:1,passed:0,assistant:true}]:[]),
   ...runs.map(([passed,failed,waiting],i)=>({...sample(20+i),id:'FIN-0'+(24-i),title:names[20],total:120,done:120,passed,waiting,version:versionLabel(i),history:i})),
   ...seed.slice(24)
 ]
 const board=boardState({t,Choice,hub,change,review})
 const term=query.trim().toLowerCase()
 const matches=rows.filter(r=>(version==='all'||r.version===version)&&[r.id,...r.title,r.version,r.state===2?reasons[r.issue]:''].join(' ').toLowerCase().includes(term))
 const buckets=labels.map((_,n)=>n?matches.filter(r=>r.state===n):matches)

 const title=r=>t(...r.title)
 const when=r=>r.custom||r.assistant?t('本次预览','This session'):(r.daysAgo<2?dates[r.daysAgo]:new Intl.DateTimeFormat(t('zh-CN','en'),{month:'short',day:'numeric'}).format(new Date(2026,11,15-r.daysAgo)))+' '+r.time
 const rate=r=>r.assistant?t('回答未通过','Answer failed'):r.custom&&r.trial===undefined?checkLabel(r.custom,t):r.custom?t('查看记录','See record'):t('通过率 ','Pass ')+(100*r.passed/r.total).toFixed(1)+'%'
 const duration=r=>pad(Math.floor(r.duration/60))+':'+pad(r.duration%60)
 const progress=r=><span className="progress7"><Progress value={r.done*100/r.total} aria-label={title(r)}/><small>{r.done} / {r.total}</small></span>
 const summary=r=>r.state===1?(r.done?phases[r.i%3]:t('排队中','Queued')):r.state===2?reasons[r.issue]:rate(r)
 const view=r=>{
   if(board.unknown(r)){show(r);return}
   if(r.assistant){change({fromRun:true,trial:active});go('assistants','result')}
   else if(r.history===0)board.leave(r,()=>go('analysis','report'))
   else if(r.history!==undefined)openHistory('run',r.history)
   else if(r.trial!==undefined)openHistory('trial',r.trial)
   else if(r.custom)go('runs',r.custom.key)
   else show(r)
 }
 const clear=()=>filters({runQuery:'',runStatus:0,runVersion:'all'})
 const update=(key,n)=>change({runPages:{...pages,[key]:n},runExpanded:{...expanded,[key]:null}})
 const details=r=><div className="more7">{r.state===2?<p>{advice[r.issue]}</p>:r.history!==undefined?<Counts r={r} board={board}/>:r.assistant?<p>{t('回答遗漏了子公司收入。','The answer omitted subsidiary revenue.')}</p>:r.custom?<p>{r.custom.goal}</p>:<div className="between7"><small>{t('耗时','Time')} {duration(r)}</small><small>{t('估算','Est.')} ¥{r.fee}</small><small>{r.passed} {t('题通过','passed')}</small></div>}<Actions r={r} board={board} view={view}/></div>
 const empty=(text=t('未找到匹配任务','No matching runs'))=><div className="empty7" role="status"><Inbox/><b>{text}</b><button className="link" onClick={clear}>{t('清除筛选','Reset filters')}</button></div>
 const strip=(r)=><div className="runTitle7"><b>{title(r)}</b><small>{r.id}　·　{r.version}</small></div>
 const card=r=><Accordion.Item key={r.id} data-run={r.id} value={r.id} className={'glass tile7 state'+r.state}>
  <Accordion.Header><Accordion.Trigger className="tileTrigger7">
   <span className="between7"><span className="runTitle7"><b>{title(r)}</b><small>{r.id}　·　{r.version}</small></span><ChevronDown/></span>
   {r.state!==3?progress(r):<Summary r={r} board={board}/>}
   <span className="between7"><small className={'signal7 '+board.tone(r)}>{board.unknown(r)?t('判定结果未知','Result unknown'):summary(r)}</small><small>{when(r)}</small></span>
  </Accordion.Trigger></Accordion.Header>
  <Accordion.Content className="opened7">{details(r)}</Accordion.Content></Accordion.Item>
 const lane=n=>{
   const list=buckets[n],page=Math.min(pages[n]||1,Math.max(1,Math.ceil(list.length/3)))
   const Icon=[null,Activity,CircleAlert,CheckCircle2][n]
   return <section className={'lane7 state'+n} key={n}>
    <div className="between7 laneHead7"><h2><Icon/>{labels[n]} <small>{list.length}</small></h2><button className="link" onClick={()=>{change({runStatus:n,runPages:{...pages,list:1}})}}>{t('查看全部','View all')}<ArrowRight/></button></div>
    <Accordion.Root className="stack7" type="single" collapsible value={expanded[n]||''} onValueChange={id=>change({runExpanded:{...expanded,[n]:id}})}>
     {list.slice((page-1)*3,page*3).map(card)}
     {!list.length&&<small className="empty7">{t('此栏暂无匹配任务','No matches in this column')}</small>}
    </Accordion.Root>
    <div className="laneFoot7"><small>{list.length?((page-1)*3+1)+'–'+Math.min(page*3,list.length)+' / '+list.length:'0'}</small>
    <Pager t={t} number={page} size={3} count={list.length} onPage={n2=>update(n,n2)} short label={labels[n]}/></div>
   </section>
 }
 const fullList=()=>{
  const list=buckets[status],page=Math.min(pages.list||1,Math.ceil(list.length/8))
  return <section className="glass full7">
   <Table aria-label={labels[status]}>
    <TableHeader><TableRow>{[t('任务','Run'),t('已执行','Executed'),t('状态与判定','Status & result'),t('耗时','Time'),t('费用估算','Est. cost'),t('更新','Updated'),t('详情','Details')].map(s=><TableHead key={s}>{s}</TableHead>)}</TableRow></TableHeader>
    <TableBody>{list.slice((page-1)*8,page*8).map(r=><TableRow key={r.id} data-run={r.id} onClick={()=>view(r)}><TableCell>{strip(r)}</TableCell><TableCell>{r.done} / {r.total}</TableCell><TableCell><ResultCell r={r} board={board} summary={summary}/></TableCell><TableCell>{r.custom||r.assistant||r.history!==undefined?'—':duration(r)}</TableCell><TableCell>{r.custom||r.assistant||r.history!==undefined?'—':'¥'+r.fee}</TableCell><TableCell>{when(r)}</TableCell><TableCell><button className="link" aria-label={title(r)}><ChevronRight/></button></TableCell></TableRow>)}</TableBody>
   </Table>
   <div className="between7 tableFoot7"><small>{(page-1)*8+1}–{Math.min(page*8,list.length)} / {list.length}</small>
   <Pager t={t} number={page} size={8} count={list.length} onPage={n=>update('list',n)} label={labels[status]}/></div>
  </section>
 }
 return <section className="runs7 boardResults">
  <div className="between7 title7">
   <div><div className="boardHeading"><h1>{t('评测运行','Evaluation runs')}</h1><DemoState board={board}/></div><p>{t('已结束表示执行完成，部分题目仍需复核。','Finished runs can still have cases awaiting review.')}</p></div>
   <div className="sim7"><small>{t('本地模拟','Demo')} · {rows.length} {t('条任务','runs')}</small>
    <button className="link" disabled={pending||extra>=20} onClick={()=>change({runPending:true})}><RefreshCw/>{t('模拟新增','Simulate arrival')}</button>
    <button className="button button-outline" onClick={()=>board.leave({id:'trial'},()=>go('runs','trial'))}>{t('单题试跑','Single trial')}</button>
    <button className="button button-primary" onClick={create}><Plus/>{t('新建评测','New evaluation')}</button>
   </div>
  </div>
  <div className="between7 tools7">
   <Seg label={t('运行状态','Status')} items={labels.map((s,n)=>s+' '+buckets[n].length)} value={status} set={n=>change({runStatus:n,runPages:{...pages,list:1}})}/>
   <div className="filter7"><label><Search/><Input type="search" placeholder={t('搜索任务名称或编号','Search by name or ID')} aria-label={t('搜索任务','Search runs')} value={query} onChange={e=>filters({runQuery:e.target.value})}/></label>
    <Choice label={t('助手版本','Agent version')} modal={false} align="end" value={version} onChange={v=>filters({runVersion:v})} items={[[ 'all',t('全部版本','All versions')],...[...new Set(rows.map(r=>r.version))].map(v=>[v,v])]}/>
   </div>
  </div>
  {pending&&<div className="new7" role="status"><b>{t('有 1 条新任务，当前位置已保留。','One new run. Your position is unchanged.')}</b>
   <button className="link" onClick={()=>{filters({runExtra:extra+1,runPending:false,runQuery:'',runVersion:'all',runStatus:0});window.scrollTo(0,0)}}>{t('刷新查看','Show it')}<ArrowRight/></button>
  </div>}
  <div key={status} className="body7">
   {board.mode==='error'?<Failure board={board}/>:!buckets[status].length?empty():status?fullList():<div className="three7">{[1,2,3].map(lane)}</div>}
  </div>
  {selected&&<Popup title={title(selected)} close={()=>show(null)}>
   {board.unknown(selected)?<><Counts board={board} r={selected}/><button className="link" onClick={()=>{change({demo7:'ready'});show(null)}}>{t('恢复示例','Restore')}</button></>:<>
   <small>{selected.id}　·　{selected.version}　·　{labels[selected.state]}</small><h3>{summary(selected)}</h3>
   {progress(selected)}
   {selected.state===2&&<p>{advice[selected.issue]}</p>}
   <div className="between7"><span>{t('已通过','Passed')} {selected.passed} / {selected.done}</span><span>{t('耗时','Time')} {duration(selected)}</span><span>{t('估算','Est.')} ¥{selected.fee}</span></div>
   <small>{t('本地示例，没有发送请求或产生实际费用。','Local example. No request or charge.')}</small>
  </>}
  </Popup>}
 </section>
}
