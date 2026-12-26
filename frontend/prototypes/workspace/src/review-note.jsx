import React from 'react'
import {Sparkles,ChevronRight,ClipboardCheck,BookOpen,FileSearch,TestTubeDiagonal,Scale,MessagesSquare,FileQuestion} from 'lucide-react'

// Read-only diagnosis fixtures. Previewing a plan never changes a run.
function steps(d){
 const {t,ok,known,inspect}=d
 return [
  {title:t('已证实','Observed'),text:d.finding,link:known?t('生成回执','Receipt'):t('回答对照','Answer'),on:()=>inspect(known?'raw':'overview',known?4:undefined),tone:ok?'ok':'bad'},
  {title:ok?t('适用范围','Scope'):known?t('待验证','Hypothesis'):t('缺少证据','Missing'),text:known&&!ok?t('其他材料可能干扰回答，现有节选不足以确认。','Other text may have interfered. The excerpt alone cannot confirm this.'):d.unknown,link:known?(ok?t('判定规则','Rule'):t('输入节选','Input')):t('查看缺项','Gaps'),on:()=>ok?inspect('overview'):inspect('io',4),tone:ok?'base':'missing'},
  {title:ok?t('正常对照','Control'):known?t('复验建议','Verify'):t('先补采','Collect'),text:d.next,link:d.page,on:()=>inspect('material'),tone:'base'}
 ]
}
function Rows({d}){
 const items=steps(d)
 return <div className="rows10">{items.map(({title,text,link,on,tone},i)=>
  <button key={i} className={'line10 '+tone} onClick={on}>
   <b>{title}</b><span>{text}</span><em>{link}<ChevronRight/></em>
  </button>)}</div>
}
function Triage({d}){
 const {t,known,ok,preview}=d
 const items=[
  [known?TestTubeDiagonal:FileQuestion,known?(ok?t('保留对照','Control'):t('准备复验','Plan a test')):t('补采证据','Collect')],
  [MessagesSquare,t('判定有争议','Dispute')],
  [Scale,t('检查判据','Check rule')]]
 return <div className="triage10">
  <div>{items.map(([Icon,label],i)=><button key={i} onClick={()=>preview(i)}><Icon/>{label}</button>)}</div>
 </div>
}
export function ReviewNote({d}){
 const {t}=d
 return <section className="glass dxPanel mixBrief note10 combined10">
  <div className="dxRow"><h3><Sparkles/>{t('AI 辅助诊断','AI diagnosis')}</h3>
   <button className="dxLink basis10" onClick={()=>d.inspect('ai')}>{t('查看依据','Inspect')}<ChevronRight/></button>
  </div>
  <Rows d={d}/><Triage d={d}/>
 </section>
}
export function Plan({d,Seg}){
 const {t,r,ok,known,gap,plan,preview,Popup,inspect}=d
 const labels=[known?(ok?t('正常对照','Control'):t('复验','Retest')):t('补采','Collect'),t('人工复核','Review'),t('规则校准','Calibration')]
 const tasks=[
  [known?(ok?t('保留本题作为正常对照','Keep this control'):t('只改变输入材料','Change only the input material')):t('先补齐同次证据','Collect this attempt’s evidence'),
   known?d.next:gap?t('查找本次重排和生成回执，核对第 44 页是否进入模型输入。','Recover rerank and generation receipts. Check if p.44 reached the model.'):d.next,
   ok?t('对照原题和参考答案，检查是否出现新的退步。','Check this case for new regressions.'):known?t('对照原回答，检查是否改为按签收确认。一次变化不足以证明原因。','Check whether the answer changes to customer receipt. One change does not establish cause.'):t('找不到同次回执时，原因保持未知。新试跑只能作对照。','Keep the cause unknown if records are missing. A new trial is separate evidence.')],
  [t('核对原判与证据','Check the original verdict'),t('保留原题、助手回答、参考原文和当前判据，供复核人逐项对读。','Compare the question, answer, source and rule. Preserve the original verdict.'),r.ev],
  [t('检查判据是否适用','Verify rule applicability'),r.rule,t('先用原记录和正常对照检验判据。规则变化单独记录，不计作助手改进。','Check against original records and controls. Track scoring changes separately from agent improvements.')]]
 const [heading,body,outcome]=tasks[plan]
 return <Popup title={t('下一步预览','Next step preview')} close={()=>preview(null)}>
  <div className="dx plan10">
   <small>FIN-024 · {r.id} · {t('第 1 次尝试','Attempt 1')} · {ok?t('原判通过','Passed'):t('原判未通过','Failed')}</small>
   <Seg items={labels} label={t('处理方式','Next step')} value={plan} set={preview}/>
   <h3><ClipboardCheck/>{heading}</h3><p>{body}</p>
   <div className="expected10"><b>{plan===1?t('参考原文','Source'):t('核对重点','What to check')}</b><p>{outcome}</p></div>
   <div className="dxRow">
    <button className="dxLink" onClick={()=>inspect('overview')}><BookOpen/>{t('判定依据','Evidence')}</button>
    <button className="dxLink" onClick={()=>inspect('material')}><FileSearch/>{d.doc}<ChevronRight/></button>
   </div>
   <small>{t('本地模拟，未提交任务、改判或重跑。','Preview only. No submission, score change or rerun.')}</small>
  </div>
 </Popup>
}
