import React from 'react'
import {ArrowUpRight,ChevronRight,AlertCircle,RefreshCw} from 'lucide-react'
// Run summaries use existing local records. Unknown verdicts are never counted as failed.
const params=new URLSearchParams(location.search)
export function boardState(base){
 const {hub,change,review}=base
 const mode=hub.demo7??(['missing','error'].includes(params.get('sample'))?params.get('sample'):'ready')
 function leave(r,fn){change({fromBoard:{id:r.id,y:window.scrollY}});fn()}
 const unknown=r=>mode==='missing'&&r.history===0
 const tone=r=>r.state!==3?'':unknown(r)?'neutral7':r.assistant||r.custom?.tone==='red'?'negative7':r.custom?.tone==='green'?'positive7':'neutral7'
 function pending(r){leave(r,()=>review())}
 return {...base,mode,leave,unknown,tone,pending}
}
export function DemoState({board}){
 const {t,Choice,mode,change}=board
 return <div className="options7">
  <Choice label={t('模拟状态','Preview')} value={mode} onChange={v=>change({demo7:v})} modal={false} items={[['ready',t('正常示例','Ready')],['missing',t('缺少判定','No verdicts')],['error',t('读取失败','Load error')]]}/>
 </div>
}
function numbers(r){
 if(r.history!==undefined)return [r.passed,r.total-r.waiting-r.passed,r.waiting]
 if(r.assistant||r.custom?.tone==='red')return [0,1,0]
 if(r.custom?.tone==='green')return [1,0,0]
 return null
}
function totals(r,t){return t('已执行 ','Run ')+r.done+' / '+r.total}
export function Counts({r,board}){
 const {t,unknown}=board
 if(unknown(r))return <p>{t('题目已执行完，未收到判定记录。','Execution finished. Results unavailable.')}</p>
 const [pass,fail]=numbers(r)
 return <p>{t('已判定 '+(pass+fail)+' / '+r.total+' 题，按全部题目计算通过率。',(pass+fail)+' of '+r.total+' decided. Rate uses all cases.')}</p>
}
export function Summary({r,board}){
 const {t,unknown}=board
 const counts=unknown(r)?null:numbers(r)
 if(counts){
  return <span className="bars7">
   <span className="outcomeTrack"><span>{totals(r,t)}</span><span className="outcomeBar" aria-hidden="true">{counts.map((n,i)=>n>0&&<i key={i} data-result={i} style={{flex:n}}/>)}</span></span>
   <span className="legend7">{[t('通过','Passed'),t('未通过','Failed'),t('待复核','Pending')].map((name,i)=><span key={i}>{name} {counts[i]}</span>)}</span>
  </span>
 }
 return <span className="split7"><span>{totals(r,t)}</span>
 <span className={unknown(r)?'wait7':'neutral7'}>{unknown(r)?t('缺少判定','No verdicts'):t('仅有汇总','Summary only')}</span></span>
}
export function Actions({r,board,view}){
 const {t,pending,unknown,change}=board
 const latest=r.history===0
 const missing=unknown(r)
 const canReview=latest&&!missing&&r.waiting>0
 const restore=()=>change({demo7:'ready'})
 return <div className="jump7">
  {missing?<button className="link" onClick={restore}><RefreshCw/>{t('恢复判定示例','Restore results')}</button>:<button className="link" onClick={()=>view(r)}>{latest?t('查看报告','Report'):t('打开记录','Open record')}<ArrowUpRight/></button>}
  {canReview&&<button className="link wait7" onClick={()=>pending(r)}>{t('复核 '+r.waiting+' 题','Review '+r.waiting)}<ChevronRight/></button>}
 </div>
}
export function ResultCell({board,r,summary}){
 const {t,unknown,pending,change,tone}=board
 if(unknown(r))return <button className="link wait7" onClick={e=>{e.stopPropagation();change({demo7:'ready'})}}>{t('判定未知 · 恢复','Unknown · Restore')}</button>
 return <div className="tableResult7">
  <span className={tone(r)}>{summary(r)}</span>
  {r.history===0&&r.waiting>0?<button className="link wait7" onClick={e=>{e.stopPropagation();pending(r)}}>{t('复核 '+r.waiting+' 题','Review '+r.waiting)}<ChevronRight/></button>:r.history!==undefined?<small>{r.waiting?t('待复核 '+r.waiting,r.waiting+' pending'):t('已判定','All decided')}</small>:null}
 </div>
}
export function Failure({board:{t,change}}){
 return <div className="glass empty7" role="status"><AlertCircle/><b>{t('运行记录读取失败','Could not load runs')}</b><button className="link" onClick={()=>change({demo7:'ready'})}><RefreshCw/>{t('保留筛选并重试','Retry with filters')}</button></div>
}
