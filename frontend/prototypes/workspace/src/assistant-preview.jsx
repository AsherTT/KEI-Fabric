import {Scope} from './scope'
import React,{useEffect,useState,useRef} from 'react'
import {Bot, Pencil, GitBranch, History, Check, ChevronRight, ArrowLeft, ArrowRight, Plus, Play, FileText, CircleCheck, Database, ScanLine, Route, MessageSquare, Activity, Info, RefreshCw, Cable, Minus, Upload, Code2, Filter} from 'lucide-react'

const versions=[
 {v:'v1.3',label:['引用定位优化版','Citation update'],kind:1,level:2,meter:true,allow:true},
 {v:'v1.2',label:['检索优化版','Retrieval update'],kind:0,level:0,meter:false,allow:true},
 {v:'v1.0',label:['年报问答初版','First report assistant'],kind:3,level:3,meter:false,allow:true}]
export const defaultTrial = versions[0]
const blank=()=>({v:'v1.4',label:['重排策略调整','Reranking update'],kind:1,level:2,meter:true,allow:false,plan:false,invalid:false})
const selectData=t=>[t('仅回答','Answer only'),t('缺少重排记录','Missing rerank'),t('完整步骤','All steps'),t('回答和引用','Cited answer')]
const sourceData=t=>[t('助手 API','Agent API'),t('SDK 采集','SDK capture'),t('已有 Trace','Existing trace'),t('导入记录','Import records')]
function Tab({items,value,set,label}){
 const last=useRef(value)
 const dir=useRef(true)
 if(last.current!==value){dir.current=value>last.current;last.current=value}
 return <div className="method pickTabs" role="group" aria-label={label} style={{'--selected':value,'--count':items.length}} data-forward={dir.current}>{items.map((s,j)=><button key={j} data-state={value===j?'checked':'unchecked'} aria-pressed={value===j} onClick={()=>set(j)}>{s}</button>)}</div>
}
const Btn=({children,onClick,cls='',disabled=false})=><button className={'act '+cls} disabled={disabled} onClick={onClick}>{children}</button>
const Link=({children,click})=><button className="link" onClick={click}>{children}<ChevronRight/></button>
const Tag=({children,tone=''})=><span className={'tag '+tone}>{children}</span>
const Note=({children})=><div className="explain"><Info/>{children}</div>
const Facts=({rows})=><div className="facts">{rows.map(([a,b],j)=><div className="spread" key={j}><small>{a}</small><b>{b}</b></div>)}</div>
const Title=({name,desc,children})=><div className="spread pageTitle"><div><h1>{name}</h1><p>{desc}</p></div><div className="inline">{children}</div></div>
const Sim=({t})=><small className="inline sim"><span/>{t('本地模拟 · 刷新后重置','Local demo · Resets on reload')}</small>
const Back=({children,click})=><button className="link back" onClick={click}><ArrowLeft/>{children}</button>
function steps(t){
 return [
  [ScanLine,t('识别问题','Intent'),120,t('识别为合并报表口径问题。','The question asks about consolidation.'),160,'0.002'],
  [Database,t('检索财报','Retrieval'),420,t('命中第 42 页合并收入和第 17 页母公司报表。','Found consolidated revenue on p.42 and parent figures on p.17.')],
  [Filter,t('重排筛选','Reranking'),310,t('输入第 42、17 页，输出只保留第 17 页。','Pages 42 and 17 entered. Only page 17 remained.')],
  [Bot,t('生成回答','Generation'),1620,t('模型仅收到第 17 页，按母公司口径作答。','Only page 17 reached the model. It answered for the parent.'),2460,'0.032'],
  [MessageSquare,t('返回结果','Response'),80,t('引用第 17 页，无法支持集团合并收入的判断。','Page 17 does not support the consolidated revenue claim.')]]
}
function Flow({t,level,open}){
 return <div className="flow">{steps(t).map(([Icon,title,ms],j)=>{
  const gap=j===2&&level===1
  return <button key={j} className={gap?'unknown':j===2?'lost':''} onClick={()=>open(j)}><span><Icon/></span><b>{title}</b><small>{gap?t('未采集','Missing'):ms+' ms'}</small></button>
 })}</div>
}
function Evidence({t,x}){
 const tracked=[1,2].includes(x.level)
 const list=[
  [t('回答内容','Answer'),true,t('可与参考答案对照','Reference available')],
  [t('引用依据','Citations'),x.level!==0,x.level?t('可核对页码与原文','Source available'):t('未返回引用','Missing')],
  [t('执行过程','Execution'),x.level===2,x.level===2?t('已采集 5 个步骤','5 steps'):tracked?t('缺少重排记录','Rerank missing'):t('没有步骤记录','No steps')],
  [t('时间与费用','Time and cost'),tracked&&x.meter,tracked?(x.meter?t('分步耗时与模型估算','Time and model estimates'):t('有耗时，费用未知','Time only')):t('未提供用量','Usage unavailable')]]
 return <div className="proofs">{list.map(([a,ok,b])=><div className="spread" key={a}><span className="inline">{ok?<CircleCheck className="green"/>:<Minus/>}{a}</span><small>{b}</small></div>)}</div>
}
export function Assistants({t,go,detail,hub,setHub,Choice,Popup,notify}){
 const [scenario,setScene]=useState('ok')
 const read=scenario==='read'
 const all=(hub.versions||versions).map(v=>scenario==='gap'&&v.level===2?{...v,level:1}:v),dev=hub.dev
 const update=delta=>setHub(v=>({...v,...delta}))
 const x=(detail==='result'||detail==='trace')&&hub.fromRun&&hub.trial?hub.trial:all[hub.idx],show=all.map((v,j)=>({v,j})).filter(({v})=>dev||v.allow)
 const [popup,dialog]=useState('')
 const [step,setStep]=useState(0)
 const [draft,setDraft]=useState(blank)
 const [editing,edit]=useState(false)
 const [verified,verify]=useState(null)
 const [busy,wait]=useState(false)

 const label=v=>v.v+' · '+t(...v.label)
 const title=t('财报助手','Finance assistant')
 const sources=sourceData(t),levels=selectData(t)
 const tracked=x.level===2||x.level===1,partial=x.level===1
 const goTo=s=>go('assistants',s)
 const home=()=>goTo('')
 const role=n=>{update({dev:!!n,fromRun:null,idx:n||all[hub.idx].allow?hub.idx:all.findIndex(v=>v.allow)});dialog('');wait(false);home()}
 const choose=j=>{update({idx:j});if(innerWidth<=950)requestAnimationFrame(()=>document.querySelector('.hubInfo')?.scrollIntoView())}
 const start=(old=false)=>{
  edit(old);setDraft(old?{...(hub.versions||versions)[hub.idx]}:{...blank(),v:'v1.'+(all.length+1)});verify(null);setStep(old?1:0);goTo('connect')
 }
 const openTrace=(n=2)=>{update({focus:n,previousDetail:detail,...(detail==='result'?{}:{fromRun:null})});goTo('trace')}
 const run=()=>{if(read&&x.kind<2)return;update({trial:{...x},fromRun:null,runQuery:'',runStatus:0,runVersion:'all',runPages:{},runExpanded:{}});goTo('result')}
 const accessible=read&&x.kind<2?t('无试跑权限','No run access'):x.kind>=2?t('仅可复查','Review only'):x.allow?t('可试跑','Ready'):t('仅开发者','Private')
 const launch=read&&x.kind<2?<Btn cls="trial" disabled={true}>{t("无试跑权限","No run access")}</Btn>:<Btn cls="dark trial" onClick={run}>{x.kind>=2?<History/>:<Play/>}{x.kind>=2?t('复查已有回答','Review answer'):t('先试一道题','Try one case')}</Btn>
 const controls=<div className="inline"><Sim t={t}/><Choice label={t('模拟状态','Preview')} items={[['ok',t('正常示例','Ready')],['gap',t('缺少重排记录','Rerank missing')],['read',t('无试跑权限','No run access')],['empty',t('暂无版本','No versions')],['error',t('读取失败','Load failure')]]} value={scenario} onChange={setScene} modal={false}/></div>
 const renderTop=<div className="spread rolebar"><div className="inline"><small>{t('预览视角','Preview as')}</small><Tab label={t('预览视角','Role')} items={[t('业务人员','Business'),t('开发者','Developer')]} value={+dev} set={role}/></div>{!detail?controls:<Sim t={t}/>}</div>
 const q=t('这组收入指集团还是母公司？','Is this revenue for the group or the parent company?')
 const bad=t('这组收入仅包含母公司收入。','The figures cover only the parent company.')
 const ref=t('合并营业收入包含子公司的对外收入。','Consolidated revenue includes external sales by subsidiaries.')
 const from=t('年度财报问答 · v3','Annual report Q&A · v3')
 const note=tracked?(partial?t('第 42 页在检索和生成之间丢失。缺少重排记录，无法判定具体步骤。','Page 42 disappeared between retrieval and generation. The exact step is unknown.'):t('第 42 页已被检索到，重排后未保留。具体原因仍需验证。','Retrieval found p.42. Reranking dropped it. The cause still needs verification.')):t('未提供执行记录，不能推断内部出错环节。','The internal cause cannot be inferred without execution records.')
 const versionStatus=v=><Tag tone={v.kind>=2||read?'warm':v.allow?'ok':''}>{v.kind>=2?t('仅可复查','Review only'):read?t('无试跑权限','No run access'):v.allow?t('可试跑','Ready'):t('仅开发者','Private')}</Tag>
 function cards(){
 if(scenario==='empty'||scenario==='error')return <div className="glass area none6">
  <Bot/><h2>{scenario==='empty'?t('暂无助手版本','No versions yet'):t('版本读取失败','Unable to load versions')}</h2>
  <p>{scenario==='empty'?t('可先检查已有回答，或恢复本地示例。','Check a saved answer or restore the sample.'):t('已保留当前选择，请重试。','Your selection is preserved. Try again.')}</p>
  <div className="inline">{scenario==='empty'&&<Btn onClick={()=>dialog('offline')}>{t('检查已有回答','Check an answer')}</Btn>}<Btn cls="dark recover6" onClick={()=>setScene('ok')}>{scenario==='empty'?t('恢复示例','Restore sample'):t('重试','Retry')}</Btn></div>
 </div>
 return <>
  <Title name={dev?t('助手管理','Manage agents'):t('评测助手','Evaluate an agent')} desc={dev?t('核对每个版本能返回的证据，再决定是否开放试跑。','Verify returned evidence before sharing a version.'):t('选择助手版本，先用一道题检查回答和依据。','Choose a version and check one answer against its source.')}>
  {dev?<Btn cls="dark add" onClick={()=>start()}><Plus/>{t('接入助手','Connect agent')}</Btn>:<><Btn onClick={()=>dialog('access')}><Plus/>{t('申请接入','Request access')}</Btn><Btn cls="dark" onClick={()=>dialog('offline')}><FileText/>{t('检查已有回答','Check an answer')}</Btn></>}
  </Title>
  {read&&<div className="read6" role="status"><Info/>{t('当前只能复查已有记录。试跑需项目管理员授权。','Review existing records only. An admin must grant run access.')}</div>}
  <div className="spread group"><div className="inline"><Bot/><h2>{title}</h2><Tag>{show.length} {t('个版本','versions')}</Tag></div>
  {dev?<small>{t('接入验证不代表回答正确','A verified connection does not imply quality.')}</small>:<Link click={()=>go('sets','annual')}>{from}</Link>}</div>
  <div className="deck">{show.map(({v,j})=><button key={v.v} aria-pressed={hub.idx===j} className="glass version" onClick={()=>choose(j)}>
   <span className="spread"><span className="inline"><span className="stamp">{v.kind>=2?<History/>:<GitBranch/>}</span><b>{v.v}</b></span>{versionStatus(v)}</span>
   <strong>{t(...v.label)}</strong>
   <small>{dev?sources[v.kind]+' · '+levels[v.level]:([t('优先引用支持答案的段落。','Prioritises supporting passages.'),t('用于比较新版的参考版本。','Reference version for comparisons.'),t('可重新评判历史回答，不发起调用。','Review previous answers without a new call.')][j]||t('本次模拟接入的助手版本。','Version added in this demo.'))}</small>
   <span className="spread vfoot"><small>{j===1?t('当前使用版','Current'):j===2?t('历史记录','Historical'):t('待验证新版','Candidate')}</small><span className="inline">{hub.idx===j?<><Check/>{t('当前查看','Selected')}</>:t('查看版本','Select')}</span></span>
  </button>)}</div>
  <div className="panels hubInfo pickInfo6" key={x.v}>
   <section className="glass area"><div className="spread"><h2>{label(x)}</h2><Link click={()=>goTo('detail')}>{dev?t('接入详情','Connection'):t('查看详情','Details')}</Link></div>
   {tracked?<><Flow t={t} level={x.level} open={openTrace}/><Note>{note}</Note></>:<><Facts rows={[[t('来源','Source'),sources[x.kind]],[t('可用材料','Available'),levels[x.level]]]}/><Note>{note}</Note></>}
   <div className="spread foot"><small>{tracked?t('最近试跑 · FIN-04 · 模拟','Last trial · FIN-04 · Demo'):q}</small>{dev?<Btn cls="dark edit" onClick={()=>start(true)}><Pencil/>{t('编辑接入','Edit connection')}</Btn>:launch}</div></section>
   <Scope ctx={{t,x,dev,read,sources,openTrace,Popup}}/>
  </div>
 </>
 }

 function info(){
 const result=detail==='result'
 return <>
  <Back click={()=>result&&hub.fromRun?go('runs'):home()}>{result&&hub.fromRun?t('返回评测运行','Back to runs'):t('返回助手总览','Back to agents')}</Back>
  <Title name={result?(x.kind>=2?t('历史回答复查','Historical answer'):t('单题试跑结果','Trial result')):title+' · '+x.v} desc={label(x)+'　/　'+sources[x.kind]}>
   {result?<Btn onClick={()=>go('runs')}><Activity/>{t('查看评测运行','View runs')}</Btn>:<>{dev&&<Btn onClick={()=>start(true)}><Pencil/>{t('编辑接入','Edit connection')}</Btn>}{launch}</>}
  </Title>
  <div className="panels">
   <section className="glass area">
   {result?<><div className="spread"><h2>FIN-04</h2><Tag tone="bad">{t('回答未通过','Answer failed')}</Tag></div>
    <h3>{q}</h3>
    <div className="well"><small>{t('助手回答','Answer')}</small><p>{bad}</p><small>{x.level?t('引用 · 第 17 页','Cites p.17'):t('未返回引用','No citation')}</small></div>
    <div className="well"><small>{t('参考证据 · 第 42 页','Reference · p.42')}</small><p>{ref}</p></div>
    <p>{t('回答遗漏了子公司的对外收入。','The answer omits external sales by subsidiaries.')}</p></>:<>
    <div className="spread"><h2>{dev?t('接入详情','Connection details'):t('版本说明','Version details')}</h2>{versionStatus(x)}</div>
    <Facts rows={dev?[[t('接入方式','Method'),sources[x.kind]],...(x.kind===0?[[t('测试入口','Test endpoint'),'POST /agent/test/run'],[t('字段映射','Mapping'),'input.question → output.answer']]:[[t('来源','Source'),['API','SDK · local','Trace · demo','JSON · demo'][x.kind]]]),[t('可见范围','Visible to'),accessible],[t('数据覆盖','Coverage'),levels[x.level]],[t('用量与价格','Usage and price'),tracked&&x.meter?t('已提供','Provided'):t('未提供','Unavailable')]]:[[t('评测集','Set'),from],[t('判定标准','Rule'),t('合并报表范围 · v2','Consolidation · v2')],[t('样例问题','Example'),q],[t('最近一次评测','Last evaluation'),t('FIN-04 · 未通过','FIN-04 · Failed')]]}/>
    <Note>{dev?t('验证只确认实际收到的字段。敏感信息在助手侧脱敏。','Only verified fields are available. Redact at the source.'):t('历史结果与新试跑分别留存。此处仅使用固定样例。','Historical results and new trials are separate. Demo data only.')}</Note></>}
   </section>
   <section className="glass area"><h2>{result?t('问题定位','Diagnosis'):t('证据覆盖','Evidence coverage')}</h2>
   {result&&tracked?<Flow t={t} level={x.level} open={openTrace}/>:<Evidence t={t} x={x}/>}
   <Note>{note}</Note>
   {tracked&&<div className="foot"><Link click={()=>openTrace()}>{t('查看执行过程','View trace')}</Link></div>}</section>
  </div>
 </>
 }
 function trace(){
 const seq=steps(t),n=hub.focus,[Icon,name,ms,desc,tokens,fee]=seq[n],lost=partial&&n===2
 const value=(v)=>v??t('未知','Unknown')
 const items=[[t('端到端耗时','End-to-end'),'2.55 s'],[t('模型用量','Usage'),x.meter?'2,620 tokens':value()],[t('模型费用估算','Model estimate'),x.meter?'¥0.034':value()],[t('记录覆盖','Coverage'),partial?'4 / 5':'5 / 5']]
 return <>
  <Back click={()=>goTo(hub.previousDetail||'')}>{hub.previousDetail==='result'?t('返回单题结果','Back to result'):t('返回助手','Back to agent')}</Back>
  <Title name={t('执行过程','Execution trace')} desc={x.v+'　/　FIN-04　/　'+t('合成串行样例','Synthetic serial run')}><Tag tone={partial?'warm':''}>{partial?t('记录不完整','Partial'):t('完整示例','Complete sample')}</Tag></Title>
  <div className="stats">{items.map(([a,b])=><div key={a} className="glass"><small>{a}</small><b>{b}</b></div>)}</div>
  <div className="panels">
   <section className="glass area"><div className="spread"><h2>{t('步骤耗时','Step timing')}</h2><small>{t('按实际起止时间排列','By elapsed time')}</small></div>
   <div className="water">{seq.map(([I,s,d],j)=>{
    const missing=partial&&j===2
    return <button key={s} aria-pressed={n===j} className={j===2?'issue':''} onClick={()=>{update({focus:j});if(innerWidth<920)document.querySelector('.nodeBox').scrollIntoView()}}>
     <span className="inline"><I/>{s}</span>
     <span className="rail">{!missing&&<i style={{left:seq.slice(0,j).reduce((a,b)=>a+b[2],0)/25.5+'%',width:d/25.5+'%'}}/>}</span>
     <small>{missing?t('未采集','Missing'):d+' ms'}</small></button>})}</div>
     <Note>{note}</Note>
   </section>
   <section className="glass area nodeBox" key={n}>
    <h2 className="inline"><Icon/>{name}</h2>
    <small>{t('尝试 1','Attempt 1')}　/　{lost?t('缺少步骤事件','No step event'):'S0'+(n+1)+' · '+['node','retrieval','rerank','model','node'][n]}</small>
    {x.plan&&<Note>{lost?t('定义中有此节点，但未采集到事件，不能判定是否执行。','Defined, but no execution event was observed.'):t('已与同版本工作流定义匹配。','Matched to the same workflow version.')}</Note>}
    <div className="well">{lost?t('仅知道模型没有收到第 42 页。需补采排序前后的材料编号。','Page 42 did not reach the model. Collect the ranked material IDs.'):desc}</div>
    <Facts rows={[[t('节点耗时','Duration'),lost?value():ms+' ms'],[t('模型用量','Usage'),lost?value():tokens?(x.meter?tokens+' tokens':value()):'—'],[t('模型费用估算','Model estimate'),lost?value():fee?(x.meter?'¥'+fee:value()):'—']]}/>
    <small>{n===2?t('建议核对排序分数和保留条数，再用原题与正常题复测。','Inspect rank scores and the cutoff, then retest with a control case.'):t('费用仅计模型调用，不含评分与基础设施。','Excludes grading and infrastructure costs.')}</small>
   </section>
  </div></>
 }
 function wizard(){
 const patch=p=>{setDraft(v=>({...v,...p}));verify(null)}
 const offline=draft.kind>=2,canTrace=draft.level===2||draft.level===1
 const methods=[[Cable,t('直接发送题目，核对返回的回答和引用。','Send cases to a deployed assistant.')],[Code2,t('由助手侧采集模型、工具和检索事件，支持内网回传。','Collect model, tool and retrieval events inside your network.')],[Route,t('用已有观测系统中的事件还原同一次运行。','Link existing events to the same execution.')],[Upload,t('读取已完成的会话，保留原版本与时间。','Review recorded sessions without a new call.')]]
 const guide=[t('选择来源','Source'),t('配置数据','Data'),t('验证与开放','Verify')]
 const validation=()=>{
 wait(true);setTimeout(()=>{wait(false);verify(!draft.invalid)},500)}
 const next=()=>{
  if(step<2){setStep(step+1);window.scrollTo(0,0);return}
  if(!verified)return
  const list=[...(hub.versions||versions)],j=editing?hub.idx:list.length
  list[j]={...draft,v:draft.v.trim()};update({idx:j,versions:list});home()
  notify(t('已保存模拟配置，刷新后清空。','Demo saved until reload.'))
 }
 return <>
 <Title name={editing?t('编辑接入','Edit connection'):t('接入被测助手','Connect an agent')} desc={title+'　/　'+draft.v+'　·　'+t('仅测试脱敏样例','Sanitised examples only')}><Btn onClick={home}>{t('退出','Exit')}</Btn></Title>
 <div className="stages">{guide.map((g,j)=><button key={g} className={step>=j?'done':''} disabled={busy||j>=step} onClick={()=>{setStep(j);verify(null)}}><span>{step>j?<Check/>:j+1}</span>{g}</button>)}</div>
 <div className="wizard">
  <section className="glass area">
   {step===0?<><h2>{t('怎样获取助手的回答？','How will you get answers?')}</h2>
    <div className="sources">{methods.map(([I,s],j)=><button key={j} className="spread" aria-pressed={draft.kind===j} onClick={()=>patch({kind:j,level:[0,2,1,3][j],meter:j===1,invalid:false})}><span className="inline"><I/><span><b>{sources[j]}</b><small>{s}</small></span></span>{draft.kind===j?<CircleCheck/>:<ChevronRight/>}</button>)}</div>
    <label className="inline"><input type="checkbox" checked={!!draft.plan} onChange={e=>patch({plan:e.target.checked})}/>{t('附带工作流定义样例（仅用于对照）','Include a workflow definition for comparison')}</label></>:
    step===1?<><h2>{sources[draft.kind]}</h2>
     <div className="pair"><label>{t('版本号','Version')}<input maxLength="20" value={draft.v} disabled={editing} onChange={e=>patch({v:e.target.value})}/></label>
     <label>{t('版本说明','Version label')}<input maxLength="36" value={t(...draft.label)} onChange={e=>patch({label:[e.target.value,e.target.value]})}/></label></div>
     <Facts rows={[[t('示例入口','Sample source'),['POST /agent/test/run','SDK · finance-worker','trace_id · FIN-04','FIN-04.json'][draft.kind]],[t('关联依据','Correlation'),offline?t('题号、原会话和版本','Case, session and version'):t('运行、题号、尝试与步骤编号','Run, case, attempt and step IDs')]]}/>
     <div className="spread"><b>{t('验证样本','Test sample')}</b><Choice modal={false} label={t('验证样本','Test sample')} value={draft.invalid?'err':'ok'} items={[[ 'ok',t('字段齐全','Valid fields')],['err',t('缺少回答字段','Missing answer')]]} onChange={v=>patch({invalid:v==='err'})}/></div>
     <b>{t('模拟返回的数据','Returned data · demo')}</b>
     <Tab items={levels} value={draft.level} label={t('数据范围','Coverage')} set={level=>patch({level})}/>
     {canTrace&&<label className="inline"><input type="checkbox" checked={!!draft.meter} onChange={e=>patch({meter:e.target.checked})}/>{t('包含用量及价格来源','Includes usage and price source')}</label>}
     {all.some(v=>!editing&&v.v===draft.v.trim())&&<small className="red">{t('版本号已存在','Version already exists')}</small>}</>:
     <><h2>{offline?t('验证一条历史记录','Validate one record'):t('用一道题验证接入','Verify one example')}</h2>
      <div className="well"><small>FIN-04 · {from}</small><p>{q}</p></div>
      {verified===true?<><Evidence t={t} x={draft}/><Note>{t('已收到示例回答。连接可用不代表回答正确。','Received a sample answer. Quality is assessed separately.')}</Note>
      <label className="inline"><input className="permit" type="checkbox" checked={draft.allow} onChange={e=>setDraft({...draft,allow:e.target.checked})}/>{offline?t('允许项目成员复查','Share for review'):t('允许项目成员试跑','Share for trial runs')}</label></>:<>
       {verified===false&&<p className="red" role="alert">{t('缺少回答字段。回到上一步，将验证样本改为“字段齐全”。','Missing answer. Go back and choose Valid fields.')}</p>}
       <Btn cls="verify" disabled={busy} onClick={validation}><RefreshCw/>{busy?t('核对中…','Checking…'):t('模拟验证','Run demo check')}</Btn></>}</>}
   <div className="foot spread"><Btn disabled={busy} onClick={()=>{if(!step)return home();setStep(step-1);verify(null);window.scrollTo(0,0)}}>{step?t('上一步','Previous'):t('取消','Cancel')}</Btn>
   <Btn cls="dark continue" disabled={busy||(step===2&&(!verified||(!draft.allow&&!all.some((v,j)=>j!==hub.idx&&v.allow)&&editing)))||(step===1&&(!draft.v.trim()||!draft.label[0].trim()||(!editing&&all.some(v=>v.v===draft.v.trim()))))} onClick={next}>{step===2?t('保存模拟配置','Save demo'):t('下一步','Next')}<ArrowRight/></Btn></div>
  </section>
  <section className="glass area recap"><h2 className="inline"><Bot/>{title}</h2><Facts rows={[[t('来源','Source'),sources[draft.kind]],[t('数据样例','Data sample'),levels[draft.level]],[t('静态定义','Definition'),draft.plan?t('已附样例','Attached'):t('未提供','None')],[t('开放范围','Access'),draft.allow?t('项目成员','Members'):t('仅开发者','Private')]]}/>
  <Note>{draft.plan?t('定义图只表示可能路径。实际执行步骤以同次运行事件为准。','A definition shows possible paths. Only events prove execution.'):canTrace?t('已有步骤才能分析过程。只有 Trace 编号时仍需读取事件。','A trace ID alone cannot show what ran. Actual events are required.'):t('回答可以评质量，缺少执行记录时无法定位内部原因。','Answers can be evaluated, but missing events prevent internal diagnosis.')}</Note>
  <small>{t('不连接外部服务，不填写真实密钥。','No network requests or real credentials.')}</small></section>
 </div></>
 }
 useEffect(()=>{if(detail==='connect'&&!dev)home()},[detail])
 return <section className="reviewHub">{detail!=='connect'&&renderTop}
 <div key={detail} className="showHub">{detail==='connect'?wizard():detail==='trace'&&tracked?trace():['detail','result'].includes(detail)?info():cards()}</div>
 {popup&&<Popup close={()=>dialog('')} title={popup==='offline'?t('检查已有回答','Check an existing answer'):t('申请接入助手','Request access')}>
  {popup==='offline'?<><p>{t('在新建评测里粘贴回答或导入记录。只检查已有内容，不会调用助手。','Paste an answer or import a record in New evaluation. No live calls.')}</p><Btn cls="dark" onClick={()=>go('runs','new')}>{t('打开新建评测','New evaluation')}</Btn></>:<><p>{t('请提供助手名称、所在平台和要核对的问题。不要填写密钥。','Provide the assistant, platform and task. Never include credentials.')}</p><strong>{t('财报助手 · 核对回答和引用页码','Finance assistant · Check citations')}</strong><small>{t('仅演示，未发送申请。','Demo only. Nothing sent.')}</small><Btn onClick={()=>role(1)}>{t('查看开发者视角','Preview developer view')}</Btn></>}
 </Popup>}
 </section>
}
