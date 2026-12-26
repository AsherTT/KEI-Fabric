// P05 round 2. Fixed examples illustrate the published rules; no live grading.
import React,{useState} from 'react'
import {useLiquidSwitch} from './liquid-switch'
import {Scan,FileText,CircleCheck,CircleX,FileQuestion,Minus,Route,ChevronRight} from 'lucide-react'
function Seg({items,value,set,label,cls=''}) {
 const ref=useLiquidSwitch(value)
 return <div role="group" aria-label={label} className={'segments5 liquidSwitch '+cls} ref={ref}>
  {items.map((v,i)=><button type="button" key={i} aria-pressed={value===i} onClick={()=>set(i)}>{v}</button>)}
 </div>
}
export function Options({t,sampleMode:mode,setSampleMode:state,Choice}){
 return <div className="tools5">
  <Choice modal={false} label={t('模拟状态','Demo')} value={mode} onChange={state} items={[['ready',t('正常示例','Ready')],['empty',t('暂无样例','Empty')],['error',t('读取失败','Error')]]}/>
 </div>
}
function RuleList({s,t}){
 const rows=[
  [Scan,t('适用范围','Scope'),s.base[0]],
  [CircleCheck,t('回答要求','Answer'),s.base[1],s.base[2]],
  [FileText,t('证据要求','Evidence'),s.base[3]],
  [FileQuestion,t('缺证待判','Missing evidence'),s.base[4]],
  [Route,t('执行效率','Efficiency'),s.base[5]]
 ]
 return <div className="stack5">
  {rows.map(([Icon,label,desc,more],i)=><div key={i} className="ruleItem5">
   <div className="title5"><Icon/>{label}{(i===1||i===2)&&<em>{t('必过','Required')}</em>}{i===4&&<em className="info5">{t('仅诊断','Diagnostic')}</em>}</div>
   <p>{desc}</p>{more&&<small>{more}</small>}
  </div>)}
 </div>
}
export function Rules({s,t,sampleMode:mode,setSampleMode:state,Stamp,next,open,suite,sample,evidence}){
 const [e,choose]=useState(0)
 const [repeat,change]=useState(false)
 const results=[t('通过','Pass'),t('不通过','Fail'),t('待判','Pending'),t('不适用','N/A')]
 const examples=[t('正例','Good'),t('反例','Bad'),t('缺证','Missing'),t('范围外','Other')]
 const why=[s.whyYes,s.whyNo,s.base[4],t('问题超出本场景范围，不计入该规则的通过率。','Outside this rule. Exclude it from the pass rate.')]
 const Icon=[CircleCheck,CircleX,FileQuestion,Minus][e]
 const outside=e===3
 const failed=mode!=='ready'
 return <div className="detailGrid rules5">
 <div className="pane4 standard">
   <div className="flex4"><Stamp item={s}/><h2>{t('判定标准','Decision rules')}</h2></div>
   <RuleList s={s} t={t}/>
 </div>
 <div className="pane4 examplePane" ref={sample}>
   <div className="between"><h2>{t('关联样例','Example')}</h2><small>{outside?'DEMO':s.id} · {suite}</small></div>
   {failed?<div className="blank5" role="status"><FileQuestion/><h3>{mode==='error'?t('样例读取失败','Could not load example'):t('暂无关联样例','No linked example')}</h3>
    <p>{t('已发布的标准仍可查看。','Published rules are still available.')}</p>
    <button className="ghost recovery5" onClick={()=>state('ready')}>{mode==='error'?t('重试','Retry'):t('恢复示例','Restore example')}</button></div>:<>
   <Seg label={t('样例选择','Examples')} cls="examples5" value={e} set={choose} items={examples}/>
   <h3>{outside?t('会议室可以容纳多少人？','How many people fit in the meeting room?'):s.q}</h3>
   {e<2?evidence(s):<div className="evidence missing5"><b className="flex4"><FileQuestion/>{outside?t('不属于财报问题','Outside financial Q&A'):t('缺少参考原文','Reference unavailable')}</b><p>{outside?s.base[0]:t('只有回答，无法核验是否与原文一致。','The answer alone cannot establish a match.')}</p></div>}
   <div className="response5"><small>{t('示例回答','Example answer')}</small><p>{outside?t('可以容纳 20 人。','It seats 20.'):e===1?s.no:s.yes}</p></div>
   <div className={'verdict5 t'+e} role="status"><b><Icon/>{results[e]}</b><p>{why[e]}</p></div>
   {!outside&&<label className="test5"><input type="checkbox" checked={repeat} onChange={ev=>change(ev.target.checked)}/>{t('模拟重复检索','Simulate repeated retrieval')}{repeat&&<strong>{t('仅提示，结论不变','Warning only. Verdict unchanged.')}</strong>}</label>}
   </>}
   <div className="between samplefoot"><small>{t('规则演示 · 不计成绩','Illustration only · Unscored')}</small><button className="go4" onClick={()=>open(next)}>{t('下一场景','Next')} · {next.title}<ChevronRight/></button></div>
 </div>
 </div>
}
