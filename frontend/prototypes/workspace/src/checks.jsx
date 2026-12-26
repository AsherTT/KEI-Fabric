import React,{useState} from 'react'
import {CircleCheck,Clock3,TriangleAlert,ChevronRight,ShieldCheck} from 'lucide-react'

export function useChecks({t,scene,risk,open,detail}){
 const [index,select]=useState(0)
 const local=scene===5,full=![1,2,5].includes(scene),controls=scene!==1&&scene!==2
 const covered=scene===9
 const grade=scene===6?1:scene===7?2:scene===8||scene===9?3:0
 const states=[t('尚未验证','Not validated'),t('证据不足','Insufficient data'),t('未达标','Below target'),t('达到用途要求','Meets target')]
 const examples=[
 t('专家结论 18 / 20，尚未运行独立留出验证。先完成盲评与仲裁，再验证本次用途。','18 of 20 expert labels are ready. Finish blind review and arbitration, then validate on the holdout.'),
 t('只有 8 份独立样本，低于事前约定的 18 份。请补充独立样本后再验证。','Only 8 independent samples against a minimum of 18. Add holdout samples and revalidate.'),
 t('19 份有效，17 份一致（89.5%）。误报 1、漏判 1、待判 1。高风险可判 5 份，漏判 1 份。检查判据并重新验证。','17 of 19 agree (89.5%). One false alarm, one high-risk miss in 5 and one pending. Check the rubric and revalidate.'),
 t('18 份有效，17 份一致（94.4%）。误报 1、漏判 0、待判 2。高风险可判 4 份，漏判 0 份。','17 of 18 agree (94.4%). One false alarm, no misses, two pending. No misses in 4 scorable high-risk cases.')]
 const rows=[
 [t('整批回归','Full run'),full?0:1,full?t('114 对可比','114 pairs'):local?t('未运行','Not run'):scene===1?t('条件不同','Mismatch'):t('缺回执','No receipt'),
 full?t('120 题中有 114 对可比。两版相同的 6 题待复核，不计入变化。','114 of 120 pairs are comparable. The same six pending cases are excluded from change counts.'):local?t('只复测了 4 道题。请用相同条件运行整批 120 题。','Only four cases ran. Run all 120 under the same conditions.'):scene===1?t('资料版本不同，请用原版资料重新复测。','Rerun with the original source version.'):t('补齐 FIN-01 的回执，再核对整批结果。','Recover the FIN-01 receipt and recheck the run.')],
 [t('正常对照','Controls'),!controls?1:risk?2:0,!controls?t('待核对','Check'):risk?t('1 道关键退步','1 regression'):t('2 道通过','2 passed'),
 !controls?t('先补齐同条件的回答和依据。','Recover matching responses and evidence.'):risk?t('FIN-01 将集团收入答成母公司收入。修正口径后重新复测。','FIN-01 gave parent revenue instead of group revenue. Correct the scope and rerun.'):t('FIN-01、FIN-02 保持通过。','FIN-01 and FIN-02 still pass.')],
 [t('关键题覆盖','Key coverage'),covered?0:1,covered?t('3 / 3 已核对','3 / 3 checked'):full?t('2 题待复核','2 pending'):t('待核对','Check'),
 !full?t('整批结果不完整，无法确认关键题覆盖。','Coverage requires comparable full results.'):covered?t('FIN-08 已修复。另有独立补核记录确认 FIN-04、FIN-11 无退步。原运行的 6 题待复核与配对数保持不变。','FIN-08 fixed. Separate reviews confirm no regression on FIN-04 and FIN-11. The original six pending cases and pair count are unchanged.'):t('FIN-08 已修复。FIN-04 和 FIN-11 仍待复核，请补核两题的原文与回答。','FIN-08 is fixed. Review source and answers for FIN-04 and FIN-11.')],
 [t('评分器 v3','Scorer v3'),grade===3?0:grade===2?2:1,states[grade],examples[grade]]
 ]
 const issues=rows.filter(row=>row[1])
 const allowed=!issues.length
 const label=allowed?t('可采用','Eligible'):t('建议暂缓','Hold advised')
 function show(i){select(i);open('proof')}
 return {t,rows,allowed,label,issues,index,show,open,detail,local,full,controls}
}
export function Checks({g,compact=false}){
 const {t,rows,show}=g
 return <div className={'checks13 '+(compact?'stack13':'strip13 glass')} aria-label={t('采用条件','Adoption checks')} role="group">
 {rows.map(([name,state,value],i)=>{const Icon=[CircleCheck,Clock3,TriangleAlert][state];return <button className={'tone13-'+state} key={i} onClick={()=>show(i)}><Icon/><span>{name}</span><b>{value}</b><ChevronRight/></button>})}
 </div>
}
export function Proof({g,Seg}){
 const {t,rows,index,show,open,detail}=g
 const [name,state,value,note]=rows[index]
 return <>
 <Seg cls="proof13" items={[t('整批','Run'),t('对照','Controls'),t('关键题','Keys'),t('评分器','Scorer')]} value={index} set={show} label={t('采用依据','Evidence')}/>
 <h3 className={'tone13-'+state}>{name} · {value}</h3><p>{note}</p>
 {index===2&&<small>{t('题本关键标注与正常对照的风险分开核对。','Set tags and control regressions are checked separately.')}</small>}
 {index===3&&<><b><ShieldCheck/> {t('已冻结 · 财报规则 v2 · 版本采用','Frozen · Finance v2 · Version adoption')}</b>
 <small>{t('独立留出样例。事前要求为有效样本至少 18 份、一致率至少 90%、高风险漏判为 0。仅适用于本次示例。','Demo holdout only. Preset minimums of 18 comparable cases and 90% agreement, with no high-risk misses.')}</small></>}
 <div className="rtFoot">
 {index===0?<button className="vLink" onClick={()=>open(g.full?'batch':'setup')}>{g.full?t('整批结果','Full results'):t('复测设置','Retest setup')}</button>:index===1?<button className="vLink" onClick={()=>detail(2)}>FIN-01 ↗</button>:<a className="vLink" target="_blank" rel="noreferrer" href={index===2?'./#review':'./#calibration'}>{index===2?t('人工复核 ↗','Review ↗'):t('评分器校准 ↗','Calibration ↗')}</a>}
 <button className="vLink" onClick={()=>open('decision')}>{t('版本决定','Decision')} <ChevronRight/></button></div>
 <small>{t('固定模拟样例，其他页面的操作不会回写这里。','Fixed demo. Other pages do not change this evidence.')}</small></>
}
