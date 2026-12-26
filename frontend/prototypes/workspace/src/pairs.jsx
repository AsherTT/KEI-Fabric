import React,{useState,useEffect} from 'react'
import {ChevronRight,ChevronLeft,Info,Clock3,ShieldAlert,Repeat2} from 'lucide-react'
// Fixed examples only. A missing baseline ID does not mean the candidate failed.
export function auditPairs(all,scene){
 const gaps=scene===5
 const keys=new Set(['FIN-04','FIN-11','FIN-08'])
 const prior=new Map(all.map(r=>[gaps&&r.id==='FIN-01'?'unlinked':r.id,{status:r.base,rules:'v2',snapshot:'annual'}]))
 const groups={valid:[],wait:[],unmatched:[],different:[]}
 for(const r of all){
  const base=prior.get(r.id)
  const rules=scene===1?'v3':'v2'
  const snapshot=gaps&&r.id==='FIN-03'?'revised':'annual'
  const key=!base?'unmatched':base.rules!==rules||base.snapshot!==snapshot?'different':
    base.status==='wait'||r.result==='wait'?'wait':'valid'
  groups[key].push(r)
 }
 const rows=[...groups.valid,...groups.wait]
 return {...groups,rows,all,baseline:groups.valid.filter(r=>r.base==='pass').length,
   gross:all.filter(r=>r.result==='pass').length,grossBase:all.filter(r=>r.base==='pass').length,
   critical:groups.valid.filter(r=>keys.has(r.id)&&r.k===0),
   open:groups.wait.filter(r=>keys.has(r.id))}
}
function labels(t){
 return {valid:t('有效配对','Valid pairs'),wait:t('待复核','Pending'),unmatched:t('未配对','Unmatched'),different:t('条件不同','Different setup'),critical:t('关键退步','Key regressions'),open:t('关键题待复核','Key cases pending'),stability:t('稳定性未知','Stability unknown')}
}
function link(d,k){return ()=>d.show('audit:'+k)}
export function CompareNote({d}){
 const {t}=d
 return <button className="vLink stability11" onClick={link(d,'stability')}><Repeat2/>{t('每版仅 1 轮 · 稳定性未知','1 run per version · Stability unknown')}<ChevronRight/></button>
}
export function PairStrip({d}){
 const {t,audit}=d
 const names=labels(t)
 return <div className="glass strip11">{['valid','wait','unmatched','different'].map(k=>
  <button key={k} className={k} onClick={link(d,k)}><span>{names[k]}</span><b>{audit[k].length}{k==='valid'?' / '+audit.all.length:''}</b><ChevronRight/></button>)}</div>
}
export function Alerts({d}){
 const {t,audit}=d
 const names=labels(t)
 return <div className="alerts11">
  <button className="critical" onClick={link(d,'critical')}><ShieldAlert/>{names.critical} {audit.critical.length}</button>
  <button className="open" onClick={link(d,'open')}><Clock3/>{names.open} {audit.open.length}</button>
 </div>
}
export function PairDialog({d,Popup,active}){
 const {audit,t,blocked,show}=d
 const [page,turn]=useState(0)
 const names=labels(t)
 const [size,resize]=useState(()=>innerWidth<=680?3:6)
 useEffect(()=>{
  const update=()=>{resize(innerWidth<=680?3:6);turn(0)}
  window.addEventListener('resize',update);return()=>window.removeEventListener('resize',update)
 },[])
 const keys=blocked?['different']:['valid','wait','unmatched','different','critical','open','stability']
 const list=audit[active]||[],start=page*size
 const msg={
  valid:t('同题号、同规则、同初始状态，且两边都已判定。','Same case, rules and starting state, with verdicts on both sides.'),
  wait:t('两版均有记录，尚未完成判定。暂不计入配对通过率。','Both records exist, but verdicts are pending. Excluded from the paired rate.'),
  unmatched:t('候选有题目记录，找不到同题号的基线记录。','No matching baseline ID for this candidate case.'),
  different:blocked?t('评分规则 v2 和 v3 不同，整批暂不比较。','Rules v2 and v3 differ. Paired comparison is unavailable.'):t('同题号，但初始数据快照不同。','Same case ID, different initial data snapshots.'),
  critical:t('基线通过、候选未通过的关键题。总体通过率上升也需单独复查。','Key cases that passed on the baseline but failed on the candidate. Inspect separately.'),
  open:t('这些关键题仍待复核，不能据此确认风险已消除。','These key cases await review. Their risk is unresolved.'),
  stability:t('两个版本各只有一次独立运行。相同题目两版都通过，不能证明重复执行时仍稳定。','Only one independent run per version. Passing on both versions does not establish repeatability.')
 }
 return <Popup title={t('配对与风险核对','Pairs and risks')} wide close={()=>show('')}>
 <div className="audit11">
  <small>FIN-022 → {d.a?'FIN-023':'FIN-024'} · {t('固定配对示例','Frozen demo runs')}</small>
  <div className="auditTabs11">{keys.map(k=><button key={k} data-category={k} aria-pressed={active===k} disabled={blocked&&k!=='different'} onClick={()=>{turn(0);show('audit:'+k)}}>{names[k]}{k!=='stability'&&' '+audit[k].length}</button>)}</div>
  <p className="reason11"><Info/>{msg[active]}</p>
  {active==='valid'&&<div className="pairMath11"><b>{t('基线','Baseline')} {audit.baseline} / {d.den}</b><b>{d.id} {d.pass} / {d.den}</b></div>}
  {active==='stability'?<p>{t('需要按相同条件独立复跑，分别统计至少一次通过和每次都通过。重试次数不能替代独立轮次。','Repeat under the same conditions. Report at least one pass and all runs passed separately. Retries are not independent runs.')}</p>:list.length?<div className="auditList11">
  {list.slice(start,start+size).map(r=><button key={r.id} disabled={active==='unmatched'||active==='different'} onClick={()=>{show('');d.inspect(r)}}>
   <b>{r.id}</b><span>{r.title}</span><small>{active==='unmatched'?t('基线编号缺失','Missing baseline ID'):active==='different'?(blocked?'v2 ≠ v3':t('快照不同','Snapshot differs')):d.label[r.k]}</small><ChevronRight/>
  </button>)}
  </div>:<p>{t('当前样例没有此类题目。','No cases in this category.')}</p>}
  {list.length>size&&<div className="auditPager11"><button aria-label={t('上一页','Previous')} disabled={!page} onClick={()=>turn(page-1)}><ChevronLeft/></button><span>{start+1}–{Math.min(start+size,list.length)} / {list.length}</span><button aria-label={t('下一页','Next')} disabled={start+size>=list.length} onClick={()=>turn(page+1)}><ChevronRight/></button></div>}
  <small>{t('关键题沿用评测集的示例标注 FIN-04、FIN-11、FIN-08。风险标注可与配对状态重叠，不重复计入分母。','Demo key cases from the set: FIN-04, FIN-11 and FIN-08. Risk tags overlap pairing categories and do not add cases.')}</small>
 </div></Popup>
}
