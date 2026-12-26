import React,{useState} from 'react'
import {CircleCheck,CircleX,Clock3} from 'lucide-react'
import {useLiquidSwitch} from './liquid-switch'

export const demos=['normal','short','empty','error','failed','passed','uncovered','screen']
export function useEvidence({t,scene,checkedUses,refs}){
 const query=new URLSearchParams(location.search)
 const [use,setUse]=useState(()=>query.get('use')==='screen'?0:1)
 const purposes=[t('财报初筛','Screening'),t('版本采用','Adoption')]
 const short=scene===1,archive=scene>=4
 const missing=scene===6
 // 17 archived comparable labels, including four high-risk ones. Only H-19 adds a high-risk case.
 const valid=archive?(scene===4?19:18):17+refs.filter(x=>x!==null&&x!==2).length
 const missed=archive?Number(scene===4):refs.filter(x=>x===1).length
 const high=archive?Number(scene===4):Number(refs[0]===1)
 const atRisk=missing?0:4+(archive?Number(scene===4):Number(refs[0]!==null&&refs[0]!==2))
 const agreed=valid-1-missed,score=agreed/valid
 const accepted=score>=.9&&high===0&&valid>=18&&atRisk>0
 const verified=i=>!short&&(archive?(scene===7?i===0:i===1):!!checkedUses[i])
 const state=i=>short?1:!verified(i)?0:valid<18||!atRisk?1:accepted?3:2
 const labels=[t('尚未验证','Not validated'),t('证据不足','Insufficient data'),t('未达标','Below target'),t('达到用途要求','Meets target')]
 const states=[state(0),state(1)],code=state(use),checked=verified(use),status=labels[code]
 const percent=(score*100).toFixed(1)+'%'
 const checks=[
 [t('有效样本','Comparable'),t('至少 18 份','At least 18'),checked?valid+' / 20':short?t('仅 8 份留出','8 held out'):'—',valid>=18],
 [t('一致率','Agreement'),'≥ 90%',checked?percent:'—',score>=.9],
 [t('高风险漏判','High-risk misses'),t('须覆盖且零漏判','Coverage, zero misses'),checked?(atRisk?high+' / '+atRisk:t('未覆盖','No coverage')):'—',high===0&&atRisk>0]]
 const next=short?t('仅有 8 份留出样本，请先补充独立样本。','Only 8 holdout cases. Add independent samples.'):
 code===0?(scene===7?t('初筛达标不能用于版本采用，需单独验证。','Screening passed. Validate adoption separately.'):t('冻结只锁定标准，当前用途仍需独立验证。','The standard is locked. This use still needs validation.')):
 code===1?(missing?t('没有可判的高风险样本，请补齐后重新验证。','Add scorable high-risk samples and revalidate.'):t('有效样本不足，请补充后重新验证。','Add comparable cases and revalidate.')):
 code===2?t('检查漏判与误报，修订标准后用独立样本复验。','Review errors, revise the rubric and revalidate on independent data.'):
 use===1?t('评分器满足采用用途，仍需核对整批回归和关键题。','The scorer qualifies. Check full regression and key cases next.'):t('仅适用于财报初筛，不代表可以采用新版。','Screening only. This does not approve a new version.')
 return {t,use,setUse,purposes,short,archive,checked,accepted,labels,states,code,status,checks,next,valid,agreed,percent,missed,high,atRisk}
}
export function Purposes({g}){
 const ref=useLiquidSwitch(g.use)
 return <div ref={ref} role="group" className="uses14 liquidSwitch" aria-label={g.t('验证用途','Use')}>
 {g.purposes.map((x,i)=><button key={i} aria-pressed={i===g.use} onClick={()=>g.setUse(i)}><b>{x}</b><span className={'grade14-'+g.states[i]}>{g.labels[g.states[i]]}</span></button>)}</div>
}
export function Criteria({g}){
 const {checks,checked}=g
 return <div className="rules14">
 {checks.map(([title,target,value,pass],i)=>{
 const mark=checked?(i===2&&!g.atRisk?0:pass?1:2):0
 const Icon=[Clock3,CircleCheck,CircleX][mark]
 return <div className={'mark14-'+mark} key={i}><Icon/><b>{title}</b><span>{target}</span><strong>{value}</strong></div>})}
 </div>
}
export function Proof({g}){
 const {t,checked,valid,agreed,missed,atRisk,high}=g
 return <div className="proof14">
 <div className="vRow"><b>v3 · {g.purposes[g.use]}</b><b className={'grade14-'+g.code}>{g.status}</b></div>
 <small>{t('财报规则 v2 · 评分器 v3 已冻结 · 本次示例要求','Finance v2 · Scorer v3 frozen · Example targets')}</small>
 <Criteria g={g}/>
 {checked&&<><div className="caLine"><span>{t('一致 / 有效','Agree / comparable')}</span><b>{agreed} / {valid}</b></div>
 <div className="caLine"><span>{t('误报 / 漏判 / 待判','False alarms / misses / pending')}</span><b>1 / {missed} / {20-valid}</b></div>
 <small>{atRisk?t('高风险可判 '+atRisk+' 份，其中漏判 '+high+' 份。','Misses in scorable high-risk cases: '+high+' of '+atRisk+'.'):t('高风险可判 0 份，无法判断漏判率。','No scorable high-risk cases. Miss rate unknown.')}</small></>}
 <p>{g.next}</p>
 <small>{t('独立留出样本与 12 份校准样本分开统计。各用途分别验证，要求仅用于本地演示。','The holdout excludes the 12 calibration cases. Each use is verified separately. Demo thresholds only.')}</small>
 </div>
}
