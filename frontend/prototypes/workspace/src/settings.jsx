// Local project settings. Run checks on the left, the active category on the right.
import React,{useState as state,useEffect,useRef} from 'react'
import {Users,PlugZap,Database,Wallet,ScanLine,Workflow,ChevronRight,ArrowLeft,Check,History,ShieldCheck,LockKeyhole,Info,TriangleAlert,CheckCircle2,Play,Eye,CloudOff,ClipboardCheck,FolderOpen} from 'lucide-react'
import {Button} from './button'
import {Input} from './input'
import {useLiquidSwitch} from './liquid-switch'
const initial={people:1,model:0,data:0,limit:20,monthly:500,trace:1,days:30,verify:1}
const cats=['people','model','data','limit','trace','verify']
const icons=[Users,PlugZap,Database,Wallet,ScanLine,Workflow]
const names=t=>[t('成员与权限','Members & roles'),t('模型与连接','Model connections'),t('工具与资料','Tools & sources'),t('费用与预算','Spend limits'),t('过程记录','Trace capture'),t('辅助诊断','Diagnostics')]
const labels=t=>[t('成员权限','Member role'),t('评测连接','Connection'),t('资料范围','Data scope'),t('单次上限','Run limit'),t('记录范围','Capture'),t('规则复查','Rule replay')]
function opts(t,i){
return [
 [t('仅查看','Viewer'),t('可运行','Operator'),t('可复核','Reviewer')],
 [t('评测环境','Test environment'),t('隔离沙箱','Sandbox'),t('暂停连接','Paused')],
 [t('年报 2024','Annual report 2024'),t('年报 2023','Annual report 2023'),t('暂停检索','Disabled')],
 [],[t('仅回答','Answers only'),t('脱敏步骤','Redacted steps')],
 [t('不复查','No replay'),t('最多 1 次','Once at most')]
][i]}
const money=n=>'¥'+Number(n||0).toLocaleString('en-US',{maximumFractionDigits:2})
const val=(t,i,s)=>i===3?money(s.limit):opts(t,i)[s[cats[i]]]
const profile=(t,i,s)=>[t('林然','Lin Ran')+' · '+val(t,0,s),val(t,1,s)+' · '+t('财报助手 B','Finance B'),val(t,2,s)+' · '+t('只读','Read only'),val(t,3,s)+' / '+t('次','run')+' · '+money(s.monthly)+' / '+t('月','mo'),val(t,4,s)+' · '+s.days+t(' 天',' days'), 'KEI Verifier · '+val(t,5,s)][i]
const changeText=(t,i,s)=>i===3||i===4?profile(t,i,s):val(t,i,s)
export function useDemoSettings(){
 const [saved,save]=state(initial),[log,record]=state([]),[task,chooseTask]=state(1)
 const [mode,modeTo]=state('ok')
 const [cat,select]=state(3),[draft,edit]=state(initial)
 return {saved,save,log,record,task,chooseTask,mode,modeTo,cat,select,draft,edit}
}
function Seg({value,set,items,label,cls=''}){const ref=useLiquidSwitch(value)
 return <div role="group" ref={ref} aria-label={label} className={'vSeg liquidSwitch '+cls}>{items.map((x,i)=><button type="button" key={i} aria-pressed={i===value} onClick={()=>set(i)}>{x}</button>)}</div>}
function Glyph({i}){const I=icons[i]; return <span className={'psGlyph psG'+i}><I/></span>}
function Editor({ctx}){
 const {t,cat:i,draft:d,saved:s,edit,Choice,readonly,error,submit,dirty,reset}=ctx
 const [tested,test]=state(false)
 const change=(k,v)=>{edit({...d,[k]:v});test(false);ctx.clear()}
 const pick=(n=i)=> <Choice label={labels(t)[n]} value={d[cats[n]]} onChange={v=>change(cats[n],v)} items={opts(t,n).map((v,j)=>[j,v])} modal={false}/>
 const toggle=()=> <Seg label={labels(t)[i]} value={d[cats[i]]} items={opts(t,i)} set={v=>change(cats[i],v)}/>
 const field=(label,body,hint)=> <div className="psField"><div><b>{label}</b>{hint&&<small>{hint}</small>}</div>{body}</div>
 const number=(key,label,tip)=> <label className="psField"><span><b>{label}</b><small>{tip}</small></span><span className="psMoney"><span>¥</span><Input aria-label={label} inputMode="numeric" autoComplete="off" value={d[key]} aria-invalid={error?.key===key} onChange={e=>change(key,e.target.value)} data-money={key}/></span></label>
 const intro=[t('查看项目分工，调整成员在财报问答中的权限。','Review access for this project.'),t('选择财报助手 B 的测试连接。','Choose a connection for Finance B.'),t('固定年报版本，使用只读检索。','Pin an annual report for read-only search.'),t('每次评测开始前检查额度，达到上限后停止新调用。','Check funds before every run. New calls stop at the limit.'),t('只保留定位问题所需的记录。','Keep only the evidence needed for diagnosis.'),t('KEI Verifier 在问题诊断中读取当前题的执行证据。','KEI Verifier inspects evidence for the current case in Diagnosis.')][i]
 return <div className="psEditor">
  {i!==3&&<p className="psIntro">{intro}</p>}
  <fieldset disabled={readonly} className="psForm">
   {i===0&&<>
    {field(t('方宁','Fang Ning'),<span className="psValue">{readonly?t('管理员','Admin'):t('管理员 · 我','Admin · You')}</span>)}
    {field(t('林然','Lin Ran'),pick(),t('协作成员','Collaborator'))}
    {field(t('陈安、周云、陆青、江河','Chen, Zhou, Lu, Jiang'),<span>{t('仅查看','View only')}</span>)}
    </>}
   {i===1&&<>
    {field(t('评测连接','Connection'),pick())}
    {field(t('接入方式','Endpoint'),<b>{d.model===2?t('已暂停','Paused'):t('模拟接口','Mock API')}</b>)}
    {field(t('连接检查','Connection check'),<Button variant="outline" onClick={()=>test(true)} disabled={d.model===2}><PlugZap/>{t('模拟检查','Simulate')}</Button>)}
    {tested&&<div className="psInline psGreen" role="status"><Check/>{t('示例连接可用，未发送请求。','Sample ready. No request sent.')}</div>}</>}
   {i===2&&<>
    {field(t('文档检索','Search source'),pick())}
    {field(t('可用工具','Allowed tools'),<span>{t('检索与页码定位','Search and page lookup')}</span>)}
    {field(t('外部写入','External writes'),<span className="psInline"><LockKeyhole/>{t('禁止','Disabled')}</span>)}
   </>}
   {i===3&&<>
    {number('limit',t('单次评测上限','Per-run cap'),t('包含重试和评分费用','Includes retries and grading'))}
    {number('monthly',t('项目月度上限','Monthly cap'),t('所有成员共用','Shared by all members'))}
   </>}
   {i===4&&<>
    {field(t('记录范围','Capture'),toggle())}
    {field(t('保留时间','Retention'),<Choice label={t('保留时间','Retention')} value={d.days} onChange={v=>change('days',v)} items={[7,30,90].map(v=>[v,v+t(' 天',' days')])} modal={false}/>)}
    {field(t('原始请求与密钥','Raw requests and secrets'),<span>{t('不保留','Excluded')}</span>)}
   </>}
   {i===5&&<>
    {field(t('诊断来源','Evidence source'),<span>{val(t,4,s)}</span>)}
    {field(t('原规则复查','Rule replay'),toggle())}
    {field(t('已保存的失败样例','Saved failure'),<Button variant="outline" onClick={()=>test(!tested)}><Play/>{tested?t('收起','Hide'):t('模拟诊断','Try diagnosis')}</Button>)}
    {tested&&<div className="psResult" role="status"><b>FIN-08 · {s.trace?t('发现生成结果偏差','Output mismatch'):t('缺少步骤记录','Step evidence missing')}</b><p>{s.trace?t('模型已收到第 53 页，回答引用了错误的确认时点。具体原因待验证。','Page 53 reached the model. The date is wrong. Cause unconfirmed.'):t('仅凭回答无法确认内部原因。','An answer alone cannot establish the cause.')}</p><small>{d.verify?t('复查 1 次，原判未变。','One replay. Verdict unchanged.'):t('未复查原规则。','No rule replay.')}</small></div>}
   </>}
   {i===3&&field(t('额度可覆盖','Estimated coverage'),<b>{Math.min(ctx.task?120:1,Math.max(0,Math.floor(Math.min(s.limit,s.monthly-186)/0.25)))} / {ctx.task?120:1} {t('题','cases')}</b>,t('按已保存的额度估算','Based on saved limits'))}
  </fieldset>
  <div className={'psHint '+(i===3&&ctx.blocked(3)?'psWarn':'')}><Info/><span>{[
    t('成员权限只影响该成员，不改变项目管理员。','Changing a role does not change the admin.'),
    t('无需输入密钥。示例只检查所选连接状态。','No key required. This is a simulated check.'),
    t('变更资料后，历史结果按原版本保留。','Existing reports retain their original source version.'),
    ctx.blocked(3)?t('超出预算 ','Over budget by ')+money(ctx.estimate-Math.min(s.limit,s.monthly-186))+t('。可调整上限或减少题量。',' · Raise the cap or reduce the batch.'):t('当前额度充足。估算包含重试和评分。','Within budget, including retries and grading.'),
    t('仅保存回答时，内部步骤和耗时无法核对。','Answer-only capture excludes step details and timing.'),
    t('不重跑助手，不改原判。判定标准在评分器校准中验证。','No rerun or verdict edits. Validate criteria in Calibration.')
  ][i]}</span></div>
  {error&&<div className="psInline psRed" role="alert"><TriangleAlert/>{error.msg(t)}</div>}
  {readonly?<div className="psInline"><Eye/>{t('仅查看，无法修改项目设置。','View only. Settings are locked.')}</div>:
   <div className="psBetween psFoot"><small>{dirty?t('有未保存的修改','Unsaved changes'):t('仅本地模拟','Local demo')}</small><div className="psInline">
   <Button variant="outline" onClick={reset} disabled={!dirty}>{t('撤销','Revert')}</Button>
   <Button disabled={!dirty} onClick={submit} className="psSave">{ctx.notice&&!dirty?t('已保存','Saved'):t('保存设置','Save changes')}</Button></div></div>}
 </div>
}

function CheckSettings({ctx}){
 const {t,cat,task,chooseTask,saved:s,open,blocked,estimate,readonly}=ctx
 const order=[3,1,2,4,5,0], gaps=order.filter(blocked)
 const pos=order.indexOf(cat),last=useRef(pos),list=useRef(null)
 React.useLayoutEffect(()=>{list.current.dataset.forward=String(pos>last.current);last.current=pos},[pos])
 const details=[
  [t('项目成员','Project members'),t('6 人','6 people'),t('管理员 1 人','1 administrator')],
  [t('当前连接','Connection'),val(t,1,s),t('财报助手 · B','Finance assistant · B')],
  [t('参考资料','Source'),val(t,2,s),t('仅允许读取','Read only')],
  [t('费用预估','Estimate'),money(estimate),t('每题 ¥0.25','¥0.25 per case')],
  [t('过程记录','Capture'),val(t,4,s),s.days+t(' 天',' days')],
  [t('辅助诊断','Diagnostics'),'KEI Verifier',val(t,5,s)]
 ][cat]
 const Icon=cat===3?ClipboardCheck:icons[cat]
 return <div className="psRun">
  <section className="glass psChecklist">
   <div className="psBetween">
    <h2>{t('运行前检查','Preflight checks')}</h2>
    <Seg label={t('检查范围','Scope')} value={task} set={chooseTask} items={[t('试一题','One case'),t('批量评测','Batch')]}/>
   </div>
   <div className="psRows" ref={list} style={{'--idx':pos}} role="group" aria-label={t('检查项目','Check settings')}>
    {order.map(i=><button key={i} className={'psLine '+(blocked(i)?'psLineRisk':'')} aria-pressed={i===cat} aria-controls="psDetail" data-cat={i} onClick={()=>open(i)}>
      <Glyph i={i}/><span className="psLineText"><b>{names(t)[i]}</b>
      <small>{i===0?(readonly?t('仅查看 · 不可运行','Viewer · No run access'):t('管理员 · 可运行','Admin · Can run')):profile(t,i,s)}</small></span>
      <span className={'psStatus '+(blocked(i)?'psWarn':'psGreen')}>{blocked(i)?<TriangleAlert/>:<CheckCircle2/>}{blocked(i)?t('需调整','Check'):t('就绪','Ready')}</span><ChevronRight/>
     </button>)}
   </div>
   <div className="psBetween psCount" role="status"><b>{t('已就绪','Ready')} {6-gaps.length} / 6</b>
    {gaps.length?<button onClick={()=>open(gaps[0])} className="vLink">{t('查看','Review ')+names(t)[gaps[0]]}<ChevronRight/></button>:<span className="psGreen">{t('项目检查通过','Checks passed')}</span>}
   </div>
  </section>
  <section className="glass psReceipt" id="psDetail" tabIndex={-1} aria-label={names(t)[cat]}>
   <div className="psTicket">
     <div className="psBetween">
      <span className="psInline"><Icon/>{details[0]}</span>
      <span className="psDesktop">FIN · B</span>
      <button className="psBack" onClick={()=>{const row=list.current.children[pos];row.focus({preventScroll:true});row.scrollIntoView({block:'center'})}}><ArrowLeft/>{t('回到清单','Checks')}</button>
     </div>
     <div className="psEstimate">{details[1]}{cat===3&&<small> / {task?120:1} {t('题',task?'cases':'case')}</small>}</div>
     {cat===3&&<div className="psScale"><i style={{width:Math.min(100,Math.min(s.limit,s.monthly-186)/estimate*100)+'%'}}/></div>}
     <div className="psBetween"><span>{details[2]}</span><b>{cat===3?t('单次上限 ','Cap ')+money(s.limit):t('当前设置','Saved')}</b></div>
   </div>
   <div className="psSlip">
     {cat===3&&<div className="psBetween psBalance"><span>{t('本月已用','Spent')} ¥186</span><b>{t('可用 ','Left ')}{money(s.monthly-186)}</b></div>}
     <Editor key={cat} ctx={ctx}/>
   </div>
  </section>
 </div>
}

export function ProjectSettings({t,Choice,Popup,Empty,finance,settingsDemo:m}){
 const {saved,save,log,record,task,chooseTask,mode,modeTo,cat,select,draft,edit}=m
 const [dialog,show]=state(''),[error,fail]=state(null),[pending,ask]=state(null),[notice,say]=state(false)
 const dirty=Object.keys(draft).some(k=>String(draft[k])!==String(saved[k]))
 const readonly=mode==='readonly', estimate=task?30:.25
 const risk=(i,cost)=>i===3?(cost>saved.limit||cost>saved.monthly-186):i===1?saved.model===2:i===2?saved.data===2:false
 const blocked=i=>(readonly&&i===0)||risk(i,estimate)
 const guard=fn=>{if(dirty){ask(()=>fn)}else fn()}
 const clear=()=>fail(null)
 const discard=()=>{edit(saved);show('');clear()}
 const open=i=>{
  const focusDetail=()=>requestAnimationFrame(()=>{
    if(matchMedia('(max-width:960px)').matches){
      const panel=document.getElementById('psDetail')
      panel?.focus({preventScroll:true});panel?.scrollIntoView({block:'start'})
    }
  })
  if(i===cat){focusDetail();return}
  guard(()=>{discard();say(false);select(i);focusDetail()})
 }
 useEffect(()=>{if(!notice)return;let id=setTimeout(()=>say(false),2200);return()=>clearTimeout(id)},[notice])
 function submit(){
   if(!dirty||readonly)return
   const err=(key,msg)=>{fail({key,msg});document.querySelector('[data-money="'+key+'"]')?.focus()}
   const next={...draft}
   if(cat===3){
    for(const k of ['limit','monthly'])if(!/^[1-9]\d{0,5}$/.test(draft[k]))return err(k,t=>t('请输入 1 至 999999 的整数。','Enter a whole number from 1 to 999999.'))
    if(+draft.monthly<186)return err('monthly',t=>t('月度上限不能低于已用的 ¥186。','Monthly cap must cover the ¥186 spent.'))
    if(+draft.limit>+draft.monthly)return err('limit',t=>t('单次上限不能超过月度上限。','Per-run cap exceeds the monthly cap.'))
    next.monthly=+draft.monthly;next.limit=+draft.limit
   }
   if(mode==='fail'){modeTo('ok');return fail({msg:t=>t('模拟保存失败，修改已保留。请重试。','Simulated failure. Draft kept. Retry to save.')})}
   if(JSON.stringify(saved)!==JSON.stringify(next))record([{i:cat,before:saved,after:next},...log])
   save(next);edit(next);clear();show('');say(Date.now())
 }
 const ctx={...m,t,notice,Choice,readonly,error,submit,dirty,reset:discard,open,clear,estimate,blocked}
 const states=[['ok',t('本地模拟','Local demo')],['readonly',t('只读权限','View only')],['empty',t('暂无设置','Empty')],['error',t('加载失败','Load error')],['fail',t('保存失败','Save error')]]
 const modeChange=x=>guard(()=>{discard();say(false);modeTo(x);select(x==='readonly'?0:3)})
 const blank=mode==='empty'||!finance
 const prompt=mode==='error'
 return <div className="ps15 v11">
  <div className="vRow vHead psHead">
   <div className="psInline"><h1>{t('项目设置','Project settings')}</h1>
   </div>
   <div className="vActions"><Choice label={t('模拟状态','Preview')} value={mode} items={states} onChange={modeChange} modal={false}/>
    <Button variant="outline" disabled={blank||prompt||readonly} onClick={()=>show('history')} className="psHistory">{notice?<Check/>:<History/>}{t('变更记录','Changes')}{log.length>0&&' · '+log.length}</Button>
   </div>
  </div>
  {blank||prompt?<section className="glass blank"><Empty icon={prompt?CloudOff:FolderOpen} title={prompt?t('设置加载失败','Settings unavailable'):t('暂无项目设置','No settings yet')} hint={prompt?t('重试不会覆盖已保存的本地设置。','Retry preserves your saved changes.'):finance?t('可恢复财报问答项目的示例配置。','Restore the finance project example.'):t('请从项目菜单切换到财报问答。','Choose Financial Q&A from the project menu.')} cta={finance?(prompt?t('重试','Retry'):t('查看示例','View example')):null} onClick={()=>modeTo('ok')}/></section>:<>
   <div className="psMeta psBetween"><div className="psInline"><b>{t('财报问答','Financial Q&A')}</b><span>FIN</span><span className="psBadge">{readonly?<Eye/>:<ShieldCheck/>}{readonly?t('仅查看','View only'):t('项目管理员','Project admin')}</span></div>
     <div className="psInline psOp"><small aria-live="polite" className={notice?'psSaved':''}>{notice?t('已保存到本次预览','Saved to preview'):t('刷新后重置','Resets on reload')}</small>{!readonly&&<button className="vLink" onClick={()=>show('ops')}><ShieldCheck/>{t('运行保障','Operations')}<ChevronRight/></button>}</div></div>
   <CheckSettings ctx={ctx}/>
   </>}
   {dialog==='ops'&&<Popup title={t('运行保障','Operations')} close={()=>show('')}>
     <div className="psLog">
      <div><b>{t('项目巡检','Project checks')}</b><p>{t('财报助手 B · 年报问答 v3','Finance B · Report Q&A v3')}</p><p>{t('模型与检索','Model and search')} · {saved.model===2||saved.data===2?t('部分停用','Partly disabled'):t('示例连接可用','Sample connections ready')}</p></div>
      <div><b>{t('评测预算','Budget')}</b><p>{t('本月已用','Spent')} ¥186 / {money(saved.monthly)} · {t('剩余','Left')} {money(saved.monthly-186)}</p></div>
      <div><b>{t('切换记录','Cutover history')}</b><p>{t('暂无切换记录。此处仅供查看。','No cutovers recorded. Read only.')}</p></div>
     </div><div className="psHint"><Info/>{t('模拟巡检不会启动任务或切换线上版本。','This preview starts no jobs or deployments.')}</div></Popup>}
   {dialog==='history'&&<Popup title={t('变更记录','Changes')} close={()=>show('')}>
    <div className="psLog">{log.length===0?<p>{t('本次预览还没有保存任何修改。','No changes saved in this preview.')}</p>:log.map(({i,before,after},j)=><div key={j}><b>{names(t)[i]}</b><p>{changeText(t,i,before)} → {changeText(t,i,after)}</p></div>)}</div></Popup>}
   {pending&&<Popup title={t('放弃未保存的修改？','Discard unsaved changes?')} close={()=>ask(null)}><div className="psBetween"><Button variant="outline" onClick={()=>ask(null)}>{t('继续编辑','Keep editing')}</Button><Button onClick={()=>{ask(null);pending()}}>{t('放弃修改','Discard')}</Button></div></Popup>}

  </div>
}
