// P08. Only local fixtures are used.
import React,{useState} from 'react'
import {Check,ChevronRight,ArrowRight,ShieldCheck,FilePlus2,TriangleAlert,FileQuestion,FileText} from 'lucide-react'

export function useReceipts(){
 const [linked,set]=useState(false)
 const [expired,expire]=useState(false)
 return {linked,set,expired,expire,clear:()=>set(false)}
}
function Add({d}){
 return <button className="attach8" onClick={()=>d.show('link')}><FilePlus2/>{d.t('补充回执','Attach receipt')}</button>
}
export function Gap8({d}){
 const {t,rid}=d
 return <section className="gap8">
  <span>{t('未收到重排输入和输出','Missing reranking input and output')} · {rid}</span>
 </section>
}
export function Bridge8({d}){
 const {t,good,missing}=d
 const steps=[[1,t('检索返回','Retrieved'),good?'18':t('42、17','42, 17')],[2,t('重排保留','Kept'),missing?'':good?'18':'17'],[3,t('生成收到','Model input'),good?'18':'17']]
 return <section className="glass bridge8">
 {steps.map(([i,label,pages])=><React.Fragment key={i}>
 {i>1&&<ArrowRight/>}
 <button className={!pages?'absent8':''} aria-pressed={d.selected===i} onClick={()=>d.choose(i)}>
 <small>{label}</small><b>{pages?(t('第 ',i===1&&!good?'pp. ':'p. ')+pages+t(' 页','')):t('缺少回执','Unknown')}</b>
 </button></React.Fragment>)}
 {missing?<Add d={d}/>:<button className="p8link" onClick={()=>d.raw(2)}>{t('查看重排回执','Rerank receipt')}<ChevronRight/></button>}
 </section>
}
export function Link8({d}){
 const {t,rid,id,extra,show}=d
 const [bad,choose]=useState(false)
 const target={run:rid,question:id,attempt:1,step:'rerank'}
 const candidate={...target,run:bad?'TR-307':rid}
 const matched=Object.keys(target).every(key=>target[key]===candidate[key])
 return <div className="linkDialog8">
 <p>{t('选择本地模拟回执。仅补充同一次尝试的证据，不重新试跑。','Choose a local demo record. Only the same attempt can be linked. No rerun.')}</p>
 <b>{t('当前试跑','Current trial')} · {rid} / {id} / {t('尝试 1','Attempt 1')}</b>
 {[rid,'TR-307'].map((run,i)=><button key={run} aria-pressed={bad===!!i} onClick={()=>choose(!!i)}>
 <FileText/><span>{run} · {id} · {t('尝试 1','Attempt 1')}<small>{run}-01-03 · rerank</small></span>{bad===!!i&&<Check/>}</button>)}
 <div className={matched?'matched8':'absent8'} role="status">{matched?<ShieldCheck/>:<TriangleAlert/>}
 {matched?t('标识一致。回执显示输入第 42、17 页，输出第 17 页。','Same run. Input pages 42 and 17, output page 17.'):t('运行编号不同，不能用另一轮回执补证。','Run ID mismatch. This receipt cannot be attached.')}</div>
 <button className="attach8" disabled={!matched} onClick={()=>{if(matched){extra.set(true);d.select(2);show('')}}}>{t('确认补充','Attach to trial')}</button>
 </div>
}
export function Black8({d}){
 const {t,rid,id,answer}=d
 return <section className="glass black8">
 <h3><FileQuestion/>{t('仅收到回答和引用','Answer and citation only')}</h3>
 <p>{t('可以核对回答。未提供内部步骤、模型用量或计费记录，无法判断助手是否检索过第 42 页。','Check the answer against the source. Internal steps, usage and costs are unavailable. We cannot tell whether page 42 was retrieved.')}</p>
 <details><summary>{t('查看返回记录','View response')}</summary><pre className="p8raw">{JSON.stringify({run_id:rid,case_id:id,attempt:1,source:'response · demo',answer,cited_page:17},null,2)}</pre></details>
 </section>
}
export function Expired8({d}){
 const {t,extra,show}=d
 return <div className="config8"><p>{t('财报助手 v1.3 的调用授权已失效。现有试跑记录不变。','Access to the finance assistant v1.3 has expired. Existing records are unchanged.')}</p>
 <p>{t('模拟恢复授权后，返回当前题目和视图，不会自动发起试跑。','Simulate restoring access and return to the current view without running again.')}</p>
 <button className="attach8" onClick={()=>{extra.expire(false);show('')}}>{t('模拟恢复并返回','Restore and return')}</button></div>
}
