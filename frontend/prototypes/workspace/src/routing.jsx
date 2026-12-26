import React,{useState,useEffect,useRef} from 'react'
import {FileQuestion,ClipboardPen,Scale,Code2,History,ArrowLeft,CheckCircle2,Clock3,Undo2} from 'lucide-react'

const icons=[FileQuestion,ClipboardPen,Scale,Code2]
export function useRouting(base){
 const {id,t,rec,large,done,missing,scene,simulate,update}=base
 const [opened,open]=useState(false)
 const [problem,warn]=useState('')
 const input=useRef(null),lock=useRef(false)
 const which=missing?0:rec.target??0
 const labels=[t('补充证据','Evidence'),t('题目有误','Bad case'),t('质疑评分','Scoring'),t('转交开发','Agent issue')]
 const targets=[t('证据补采','Evidence collection'),t('题本维护','Test set owner'),t('评分器校准','Evaluator calibration'),t('助手开发','Agent developer')]
 const help=[t('说明缺失的页码、引用或回执。','Identify the missing page, citation or receipt.'),t('说明题意或参考答案哪里有误。','Describe the problem with the question or reference.'),t('指出判据与原文或业务规则的冲突。','Explain the conflict between the scoring rule and the source.'),t('描述可复现的回答偏差和相关证据。','Describe the observed mismatch and supporting evidence.')]
 useEffect(()=>{open(false);warn('');lock.current=false},[id,large,done,scene])
 function start(i){if(missing&&i!==0)return;update({target:i});warn('');open(true)}
 function log(event,patch={}){update({...patch,history:[...(rec.history||[]),event]})}
 function send(){
  if(lock.current||rec.sent||done)return
  const note=rec.drafts?.[which]?.trim()
  if(!note){warn('empty');input.current?.focus();return}
  if(scene===2&&problem!=='retry'){warn('retry');return}
  lock.current=true
  const event={kind:'route',which,note}
  log(event,{sent:event});open(false);warn('')
  if(scene===2)simulate(0)
 }
 function undo(){if(rec.sent){log({kind:'undo',which:rec.sent.which},{sent:null});lock.current=false}}
 return {...base,opened,open,problem,warn,which,input,start,log,send,undo,labels,targets,help}
}
export function Flag({t}){return <small className="flag12"><Clock3/>{t('已分流','Routed')}</small>}
export function Trail({route:{t,id,large,rec,Popup,targets,reasons}}){
 const [show,set]=useState(false)
 return <><button className="history12" onClick={()=>set(true)}><History/>{t('记录','History')} {rec.history.length}</button>
 {show&&<Popup title={t('处理记录','Review history')} close={()=>set(false)}>
 <div className="trail12"><small>{large?t('大批量模拟','Bulk demo'):'FIN-024'} · {id} · {t('原判待复核','Originally pending')}</small>
 {rec.history.map(({kind,which,verdict,note,cause},i)=><section key={i}>
 <b>{i+1} · {kind==='route'?t('模拟分流至 ','Routed to ')+targets[which]:kind==='undo'?t('撤回分流','Routing withdrawn'):kind==='reopen'?t('重新复核','Reopened'):verdict==='pass'?t('人工通过','Human pass'):t('人工未通过','Human fail')}{cause?' · '+reasons[cause]:''}</b>{note&&<p>{note}</p>}</section>)}
 <small>{t('本地记录，刷新后清空。','Local only. Cleared on reload.')}</small></div></Popup>}</>
}
function Paths({route:r}){
 return <div className="paths12" role="group" aria-label={r.t('其他处理','More actions')}>
 {r.labels.map((name,i)=>{const Icon=icons[i];return <button key={i} disabled={r.missing&&i!==0} aria-pressed={r.opened&&r.which===i} onClick={()=>r.start(i)}><Icon/>{name}</button>})}
 </div>
}
function Editor({route:r}){
 const {t,id,which,targets,help,input,rec,update,warn,problem,open,send}=r
 return <div className="editor12">
  <div className="intro12"><b>{id} · {targets[which]}</b><small>{t('保留待复核，不计入完成数','Remains pending. Progress unchanged.')}</small></div>
  <label><span>{t('分流说明','Routing note')}</span>
   <textarea ref={input} rows="2" value={rec.drafts?.[which]||''} placeholder={help[which]} aria-invalid={problem==='empty'} onChange={e=>{update({drafts:{...rec.drafts,[which]:e.target.value}});warn('')}}/>
  </label>
  {problem&&<span className="error12" role="alert">{problem==='empty'?t('请填写分流说明。','Enter a routing note.'):t('模拟提交失败，说明已保留。','Save failed. Your note is preserved.')}</span>}
  <div className="foot12"><button onClick={()=>open(false)}><ArrowLeft/>{t('返回裁定','Back')}</button>
   <button className="send12" onClick={send}>{problem==='retry'?t('重试分流','Retry'):t('确认模拟分流','Route in demo')}</button></div>
 </div>
}
export function ResolveBox({route:r,children}){
 const {t,rec,opened,targets}=r
 if(rec.sent)return <section className="routed12" role="status">
  <b><CheckCircle2/>{t('已模拟分流至 ','Routed locally to ')}{targets[rec.sent.which]}</b>
  <p>{rec.sent.note}</p><small>{t('仍待复核，未改判、未计入完成数，也没有发送外部任务。','Still pending. No verdict change, progress update or external task.')}</small>
  <button className="vLink" onClick={()=>r.undo()}><Undo2/>{t('撤回分流，继续裁定','Withdraw and resume')}</button></section>
 return <div className="inline12"><Paths route={r}/>{opened?<Editor route={r}/>:children}</div>
}
