import React,{useState,useRef} from 'react'
import {ShieldAlert,ScanSearch,GitBranch,ArrowLeft,ChevronRight,FileQuestion,BookOpenCheck} from 'lucide-react'

// Tags and checklist are illustrative, never inferred from the assistant's answers.
const params=new URLSearchParams(location.search)
export function useReview(base){
 const {t,cases,refs,select,current,table,setTable,query,search}=base
 const [mode,setMode]=useState(['empty','missing','error'].includes(params.get('demo'))?params.get('demo'):'normal')
 const [filter,set]=useState('')
 const [modal,show]=useState(false)
 const saved=useRef()
 const risk={'FIN-04':t('易混淆集团与母公司口径','Group vs. parent revenue'),'FIN-11':t('金额数量级错读','Wrong scale'),'FIN-08':t('收入确认过早','Early recognition')}
 const sources=[t('人工编写','Manual'),t('历史错题','Past errors'),t('用户反馈','Feedback'),t('来源未知','Unknown')]
 const from=c=>({'FIN-04':1,'FIN-11':1,'FIN-26':2,'FIN-08':2,'FIN-32':3}[c.id]??0)
 const source=c=>sources[from(c)]
 const related=['FIN-04','FIN-18'].map(id=>refs[id][0])
 const gaps=[t('母公司单独列报','Parent-only statement'),t('跨年退货','Returns after year-end')]
 const labels={risk:t('关键风险','Key risks'),gap:t('覆盖空缺','Sample gaps'),source:t('候选来源','Origins')}
 const groups=sources.map((v,i)=>['s'+i,v])
 const ready=mode==='normal'
 function accept(c,k=filter){
  if(!k)return true
  if(k==='risk')return !!risk[c.id]
  if(k==='gap')return related.includes(refs[c.id][0])
  return from(c)===Number(k[1])
 }
 const count=k=>cases.filter(c=>accept(c,k)).length
 const label=k=>labels[k]||groups.find(g=>g[0]===k)?.[1]
 function clear(restore=true){
  if(saved.current&&restore){
   const s=saved.current
   select(s.current);setTable(s.table);search(s.query)
   requestAnimationFrame(()=>window.scrollTo(0,s.y))
  }
  saved.current=null;set('');show(false)
 }
 function apply(k){
  if(!k||k===filter)return clear()
  if(!saved.current)saved.current={current,table,query,y:window.scrollY}
  set(k);show(false)
 }
 function scene(v){clear();setMode(v)}
 return {...base,filter,apply,mode,scene,clear,labels,groups,gaps,risk,source,ready,accept,count,label,show,modal}
}
export function Demo({r}){
 const {t,Choice,mode,scene}=r
 return <div className="demoR">
  <Choice label={t('模拟状态','Demo')} modal={false} align="end" value={mode} onChange={scene} items={[['normal',t('正常示例','Sample')],['empty',t('暂无标注','No tags')],['missing',t('缺场景清单','No checklist')],['error',t('读取失败','Load error')]]}/>
 </div>
}
function Summary({r}){
 const {t,labels,apply,count,show,ready,filter}=r
 return <div className="stripR">
 {[ [ShieldAlert,labels.risk,count('risk'),t('口径、单位、确认时点','Scope, units, timing'),'risk'],
    [ScanSearch,labels.gap,ready?2:'—',ready?t('母公司单独列报、跨年退货','Parent only, returns'):t('缺场景清单，无法判断','Checklist unavailable'),'gap'],
    [GitBranch,labels.source,t('3 类','3 known'),t('另有 1 题来源未知','1 unknown origin'),'source'] ].map(([Icon,name,n,text,k])=>
    <button key={k} className={'cellR '+k} aria-pressed={filter===k||k==='source'&&filter.startsWith('s')} disabled={k==='gap'&&!ready} onClick={()=>k==='source'?show('source'):apply(k)}>
     <Icon/><span><b>{name} <strong>{n}</strong></b><small>{text}</small></span><ChevronRight/>
    </button>)}
 </div>
}
export function Review({r}){
 const {t,filter,apply,clear,mode,scene,ready,groups,count,modal,show,Popup,labels,gaps,label}=r
 const gap=filter==='gap'
 const error=mode==='error'
 return <section className="reviewR">
 <div className="pane4">
 {error||mode==='empty'?<div role="status" className="issueR"><FileQuestion/>{error?t('标注读取失败，仍可核对原题。','Could not load tags. Cases are available.'):t('尚无标注，暂时无法筛选。','No tags available for filtering.')}<button onClick={()=>scene('normal')}>{error?t('重试','Retry'):t('恢复示例','Restore')}</button></div>:<>
 <Summary r={r}/>
 {!ready&&<div className="hintR"><small>{t('没有场景清单，无法判断覆盖空缺','Cannot determine gaps without a checklist')}</small><button onClick={()=>scene('normal')}>{t('恢复清单','Restore checklist')}</button></div>}
 {filter&&<div className="activeR" role="status"><b>{label(filter)}</b>
 {gap&&<span>{gaps.join(' / ')}{t(' 未出现在示例中，下方仅列同主题题目。',' absent from sample. Related cases below.')}</span>}
 <button onClick={()=>clear()}><ArrowLeft/>{t('返回原列表','Return to list')}</button></div>}</>}
 </div>
 {modal&&<Popup title={labels.source} close={()=>show(false)}>
 <div className="optionsR">{groups.map(([key,name])=>
 <button key={key} aria-pressed={filter===key} onClick={()=>apply(key)}>{name}<b>{count(key)} <ChevronRight/></b></button>)}</div>
 <p>{t('按 8 道示例题统计。筛选后保留搜索词和已勾选的题目。','Based on 8 samples. Search and selections are retained.')}</p></Popup>}
 </section>
}
export function Note({r}){
 const {t,item,risk,source,mode}=r
 if(mode==='empty'||mode==='error')return null
 return <div className="noteR">{risk[item.id]?<strong><ShieldAlert/>{risk[item.id]}</strong>:<span><BookOpenCheck/>{t('常规核对','Standard review')}</span>}<span><GitBranch/>{t('候选来源','Origin')} · {source(item)}</span></div>
}
