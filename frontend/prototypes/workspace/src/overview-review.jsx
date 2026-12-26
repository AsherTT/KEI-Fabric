// Local preview only. Counts come from the same mock review decisions as the report.
import React,{useState,useRef,useEffect} from 'react'
import {ArrowRight,Calculator,FileQuestion,RotateCcw} from 'lucide-react'
const params=new URLSearchParams(location.search)
export function useOverview(base){
 const {t,pid,page,counts:[passed,failed,pending],review,go}=base
 const [range,setRange]=useState('12')
 const [mode,scene]=useState(['error','empty'].includes(params.get('source'))?params.get('source'):'ready')
 const [open,show]=useState(false)
 const previous=useRef(null)
 const away=previous.current!==null&&['analysis','review'].includes(page)&&pid==='fin'
 const decided=passed+failed, total=decided+pending
 const ratio=(num,den)=>den?(100*num/den).toFixed(1)+'%':'—'
 const names=[t('评测题数','Cases'),t('已通过','Passed'),t('未通过','Failed'),t('待复核','In review')]
 function leave(i,fn){
  previous.current={y:window.scrollY,idx:i}
  fn()
 }
 function visit(i){
  show(false)
  leave(i,()=>i===3 ? review(pending?'':'closed') : go('analysis',['report/all','report/pass','failures'][i]))
 }
 useEffect(()=>{
  if(pid!=='fin'){setRange('12');show(false);scene('ready')}
  if(page==='overview'&&previous.current&&pid==='fin'){
   const pos=previous.current;previous.current=null
   const frame=requestAnimationFrame(()=>{
    const el=document.querySelectorAll('.overview1 .metric')[pos.idx]
    el?.focus({preventScroll:true});window.scrollTo(0,pos.y)
   })
   return()=>cancelAnimationFrame(frame)
  }
  if(!['overview','analysis','review'].includes(page)||pid!=='fin')previous.current=null
 },[page,pid])
 return {...base,range,setRange,show,open,mode,scene,away,leave,visit,passed,failed,pending,decided,total,names,ratio}
}
export function OverviewDemo({ctx}){
 const {t,Choice,mode,scene}=ctx
 return <div className="try1">
   <Choice label={t('明细模拟','Preview')} value={mode} onChange={scene} align="end" modal={false} items={[['ready',t('正常示例','Ready')],['empty',t('缺少明细','No details')],['error',t('读取失败','Load error')]]}/>
 </div>
}
export function RunSummary({ctx,Metric}){
 const {t,names,mode,scene,passed,failed,pending,total,visit}=ctx
 const error=mode==='error'
 const fields=[total,passed,failed,pending]
 if(mode!=='ready')return <div className="issue1" role="status"><FileQuestion/><div><b>{error?t('题目明细读取失败','Failed to load cases'):t('未关联题目明细','No linked cases')}</b>
 <small>{t('仅保留汇总快照，无法逐题核对。','Summary snapshot only. Case details unavailable.')}</small></div>
 <button onClick={()=>scene('ready')}><RotateCcw/>{error?t('重试','Retry'):t('恢复示例','Restore')}</button></div>
 return <div className="metrics" role="group" aria-label={t('本次评测','Current run')}>
  {fields.map((n,i)=><Metric key={i} n={n} label={names[i]} tone={['','green','red','amber'][i]} click={()=>visit(i)}/>)}
 </div>
}
export function InspectRate({ctx}){
 const {t,Popup,open,show,passed,decided,total,pending,ratio,visit,mode}=ctx
 return <>
 <button className="explain1" onClick={()=>show(true)}><Calculator/>{t('核对口径','Rate details')}</button>
 {open&&<Popup title={t('通过率怎么算？','How is the rate calculated?')} close={()=>show(false)}>
  <div className="explanation1">
   <small>FIN-024 · {t('版本 B · 年度财报问答 v3','Version B · Annual report Q&A v3')}</small>
   {[total,decided].map((den,i)=><div key={i}>
    <b>{i?t('仅看已判题目','Decided cases only'):t('全部题目 · 总览采用','All cases · Overview')}</b>
    <span>{passed} / {den}</span><strong>{ratio(passed,den)}</strong>
   </div>)}
   <p>{t('两种算法都用 '+passed+' 道通过题。总览将 '+pending+' 道待复核题计入分母，已判口径暂时排除这些题。','Both use '+passed+' passes. The overview includes '+pending+' pending cases in the denominator. The decided rate excludes them.')}</p>
   {mode==='ready'&&<button onClick={()=>visit(0)}>{t('查看本次全部题目','View all cases')}<ArrowRight/></button>}
  </div>
 </Popup>}
 </>
}
