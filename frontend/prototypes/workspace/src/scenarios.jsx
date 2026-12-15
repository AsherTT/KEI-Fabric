import { useLiquidSwitch } from './liquid-switch'
import React, { useEffect, useRef, useState } from 'react'
import { ArrowLeft, ArrowUpRight, BookOpen, BookOpenCheck, CalendarDays, ChevronDown, ChevronRight,
  CircleCheck, CircleX, Coins, FileQuestion, FileText, History, Layers, Pencil, Plus, Save, Scale, Scan, Search } from 'lucide-react'
import { Input } from './input'

function scenarios(cases, extra, t) {
  const definitions = {
    'FIN-04': [Layers, t('报表口径','Reporting scope'),
      t('核对收入、支出等指标属于集团合并报表还是母公司单体报表。','Identify whether figures refer to the group or the parent.'),
      t('区分集团与母公司，回答中的统计范围必须与原文一致。','The reporting entity must match the source.'),
      t('原文包含子公司，回答却仅指母公司时，判为不通过。','Fail a parent-only answer when subsidiaries are included.'),
      t('引用页须包含合并范围说明，或能确认收入归属的原句。','Cite a statement identifying the scope of consolidation.'),
      t('只有收入金额时，先补充报表范围附注或表头。','If only a number is given, request the heading or scope note.'),
      t('集团合并收入，包含子公司的对外收入。','Group revenue, including external sales by subsidiaries.'),
      t('与原文中的合并口径一致。','Matches the consolidated figures.'),
      t('这组收入仅包含母公司收入。','Only the parent company is included.'),
      t('漏掉了子公司的对外收入。','Excludes external sales by subsidiaries.'),
      t('区分集团与母公司。','Distinguish the group from the parent.')],
    'FIN-11': [Coins,t('数值核验','Numbers'),
      t('核对财报中的币种、金额单位和数字换算。','Check currency, scale and conversion.'),
      t('保留表头中的币种和数量级，换算后金额应与原值相等。','Keep the currency and scale. Conversions must preserve value.'),
      t('未经换算把百万元写成万元，或误用币种，均不通过。','Fail incorrect currencies or unconverted changes of scale.'),
      t('引用页应展示表头中的币种与金额单位。','Cite the table heading with currency and units.'),
      t('仅见数字时不能推测单位，需补充表头或附注。','Request the heading or note before deciding.'),
      t('人民币百万元。','CNY millions.'),t('保留了原表的币种和数量级。','Matches the currency and scale.'),
      t('人民币万元。','Tens of thousands of CNY.'),t('与表头的数量级相差一百倍。','Off by a factor of 100.'),
      t('按财报单位作答。','Use the unit in the report.')],
    'FIN-18': [CalendarDays,t('时间范围','Reporting period'),
      t('核对指标所属的月份、季度或完整会计年度。','Identify the month, quarter or fiscal year.'),
      t('报告期必须一致，不能将全年数据说成单季数据。','Match the period and distinguish annual and quarterly data.'),
      t('把全年收入当作单季收入，或引用其他年份的数据，均不通过。','Fail mismatched years or quarters.'),
      t('引用报告期表头或完整的起止时间。','Cite the period heading or date range.'),
      t('只有发布日期时不能据此推断统计期间。','A publication date alone is insufficient.'),
      t('2024 年全年。','Full year 2024.'),t('与截至 2024 年 12 月 31 日的年度一致。','Matches the year ending on 31 December 2024.'),
      t('2024 年第四季度。','Q4 2024.'),t('将全年收入误当作单季收入。','Confuses annual and quarterly revenue.'),
      t('回答应包含正确年份。','Use the correct year.')],
    'FIN-26': [BookOpenCheck,t('证据核验','Citations'),
      t('核对财报页码、附注编号与回答引用的内容。','Verify page, note number and supporting text.'),
      t('页码和附注编号都要准确，引用内容必须能支持回答。','Cite the correct page and note with supporting text.'),
      t('页码、附注编号错误或原文无关，均不通过。','Fail incorrect or unrelated citations.'),
      t('引用页须展示附注编号及研发费用标题或内容。','Show the note number and R&D expense heading or text.'),
      t('缺少原文页面时，先补齐对应页再作判断。','Request the missing page before deciding.'),
      t('财报第 58 页，附注六。','Note 6, page 58.'),t('页码和附注编号均与原文吻合。','Both page and note match.'),
      t('财报第 58 页，附注五。','Note 5, page 58.'),t('页码正确，附注编号错误。','Correct page, wrong note.'),
      t('页码应与原文一致。','Match the page number.')],
  }
  return cases.filter(c=>definitions[c.id]).map(c=>{
    const [Icon,category,scope,pass,fail,proof,missing,yes,whyYes,no,whyNo,old] = definitions[c.id]
    return {...c, Icon, category, base:[scope,pass,fail,proof,missing], yes,whyYes,no,whyNo,old, published:true}
  }).concat(extra.map(c=>({...c, Icon:BookOpen, category:t('未分类','Unclassified'), base:[c.q,c.rule,'','','']})))
}

const ruleIcons=[Scan,CircleCheck,CircleX,FileText,FileQuestion]
function Stamp({item}) {
  return <span className="stamp4"><item.Icon /></span>
}

export function ScenarioLibrary({t,cases,extra,detail,navigate,create,drafts,save,Choice,Popup}) {
  const [query,search]=useState('')
  const [tab,filter]=useState(0)
  const slider = useLiquidSwitch(tab)
  const [category,choose]=useState('all')
  const [edits,change]=useState({})
  const [popup,show]=useState(null)
  const [notice,report]=useState('')
  const scroll=useRef(0)
  const sample=useRef(null)
  const items=scenarios(cases,extra,t)
  const fields=[t('适用范围','Scope'),t('通过条件','Pass criteria'),t('不通过条件','Fail criteria'),t('证据要求','Evidence required'),t('证据不足时','Missing evidence')]
  const [mode,...parts]=detail.split('-')
  const item=items.find(s=>s.id===parts.join('-'))
  const live=items.filter(s=>s.published)
  const hasDraft=s=>!s.published||!!drafts[s.id]
  const groups=[items,live,items.filter(hasDraft)]
  const suite=t('年度财报问答 · v3','Annual report Q&A · v3')
  const draftLabel=t('本地草稿','Local draft')
  const page=s=>t('第 '+s.page+' 页','Page '+s.page)
  const categoryList=[...new Set(items.map(s=>s.category))]
  const values=s=>s.base.map((v,n)=>drafts[s.id]?.[n]??v)
  const current=item && values(item).map((v,n)=>edits[item.id]?.[n]??v)
  const open=(s,where='detail')=>{
    if(!detail)scroll.current=window.scrollY
    navigate(where+'-'+s.id)
  }
  useEffect(()=>{
    show(null)
    report('')
    if(!detail)window.scrollTo(0,scroll.current)
    if(mode==='sample')sample.current?.scrollIntoView({block:'center'})
  },[detail])
  const back=(label,action)=><button className="go4 back4" onClick={action}><ArrowLeft/>{label}</button>
  const home=()=>navigate('')
  const reset=()=>{search('');choose('all');filter(0)}
  const status=draft=><span className={draft?'draft5':'badge'}>{draft?draftLabel:t('已发布','Published')}</span>
  const heading=(text,icon)=><div className="caption4">{icon}{text}</div>
  const evidence=s=><div className="evidence">
    <div className="between"><b className="flex4"><FileText/>{t('原文证据','Evidence')}</b><small>{page(s)}</small></div>
    <p>“{s.ev}”</p>
  </div>
  function library() {
    const term=query.trim().toLowerCase()
    const matches=groups[tab].filter(s=>(category==='all'||s.category===categoryList[category])&&
      [s.title,s.id,s.category,s.q,...(tab===2?values(s):s.base)].join(' ').toLowerCase().includes(term))
    const placeholder=t('搜索场景或判断标准','Search scenarios or criteria')
    return <>
      <div className="between head4">
        <div><h1>{t('场景与标准','Scenarios & rules')}</h1><p>{t('按业务场景定义通过条件，明确判断回答时需要的证据。','Define what counts as a pass and what evidence is required.')}</p></div>
        <button className="action" onClick={()=>{scroll.current=window.scrollY;create()}}><Plus/>{t('新增场景','New scenario')}</button>
      </div>
      <div className="between tools4">
        <div className="seg5 liquidSwitch" ref={slider}>{[t('全部场景','All'),t('已发布','Published'),t('草稿','Drafts')].map((name,n)=>
          <button key={n} className={tab===n?'on5':''} aria-pressed={tab===n} onClick={()=>filter(n)}>{name}　{groups[n].length}</button>)}</div>
        <div className="flex4">
          <label className="query"><Search/><Input type="search" aria-label={placeholder} placeholder={placeholder} value={query} onChange={e=>search(e.target.value)}/></label>
          <Choice modal={false} align="end" label={t('场景分类','Category')} value={category} onChange={choose}
            items={[['all',t('全部分类','All categories')],...categoryList.map((c,n)=>[n,c])]}/>
        </div>
      </div>
      <div className="cards5">
        {matches.map(s=>{
          const draft=tab===2||!s.published
          const view=()=>open(s,draft?'edit':'detail')
          return <article className="pane4 card5" key={s.id} onClick={view}>
            <div className="between">
              <div className="flex4"><Stamp item={s}/><div><small>{s.category}</small><h2>{s.title}</h2></div></div>
              <div className="flex4">{s.published&&<small>{t('场景 v2','Rule v2')}</small>}{status(draft)}</div>
            </div>
            <div className="rule5">{heading(fields[1],<Scale/>)}{draft?values(s)[1]:s.base[1]}</div>
            <div className="quote5">
              {s.published?<><div className="between"><b className="flex4"><FileText/>{suite}</b><small>{s.id}　·　{page(s)}</small></div><p>“{s.ev}”</p></>:
                <><b>{t('业务问题','Business question')}</b><p>{s.q}</p></>}
            </div>
            <div className="between tail5" onClick={e=>e.stopPropagation()}>
              {s.published?<button className="go4" onClick={()=>open(s,'sample')}>{t('查看样例','Example')}<ArrowUpRight/></button>:<small>{t('尚未关联评测集','No linked test set')}</small>}
              <div className="flex4">
                {s.published&&<button className="quiet" onClick={()=>open(s,'edit')}><Pencil/>{hasDraft(s)?t('继续编辑','Resume'):t('编辑','Edit')}</button>}
                <button className="tiny" onClick={()=>open(s,s.published?'detail':'edit')}>{!s.published?t('编辑草稿','Edit draft'):draft?t('查看发布版','Published'):t('查看详情','Details')}<ChevronRight/></button>
              </div>
            </div>
          </article>
        })}
        {!matches.length&&<div role="status" className="pane4 empty"><h2>{tab===2&&!groups[2].length?t('还没有本地草稿','No drafts yet'):t('未找到匹配场景','No matching scenarios')}</h2>
          <button className="go4" onClick={reset}>{t('查看全部场景','Show all scenarios')}</button></div>}
      </div>
    </>
  }
  function detailView(s) {
    const next=live[(live.indexOf(s)+1)%live.length]
    return <div className="detailGrid">
      <div className="pane4 standard">
        <div className="flex4"><Stamp item={s}/><h2>{t('判定标准','Decision rules')}</h2></div>
        {fields.map((name,n)=>{
          const Icon=ruleIcons[n]
          return <div className="ruleline" key={n}>{heading(name,<Icon/>)}<div className="ruletext">{s.base[n]}</div></div>
        })}
      </div>
      <div ref={sample} className="pane4 examplePane">
        <div className="between"><h2>{t('关联样例','Example')}</h2><small>{s.id}　·　{suite}</small></div>
        <h3>{s.q}</h3>
        {evidence(s)}
        {[true,false].map(ok=><details key={String(ok)} open className={'answer '+(ok?'yes':'no')}>
          <summary><b className="flex4">{ok?<CircleCheck/>:<CircleX/>}{ok?t('通过示例','Pass example'):t('不通过示例','Fail example')}</b><ChevronDown/></summary>
          <p>{ok?s.yes:s.no}</p><small>{ok?s.whyYes:s.whyNo}</small>
        </details>)}
        <div className="between samplefoot">
          <small>{t('示例回答仅用于解释规则','Illustrative answers only')}</small>
          <button className="go4" onClick={()=>open(next)}>{t('下一场景','Next')} · {next.title}<ChevronRight/></button>
        </div>
      </div>
    </div>
  }
  function persist(e) {
    e.preventDefault()
    const blank=current.findIndex(v=>!v.trim())
    if(blank>=0){
      report(t('请补全判定标准','Complete every rule'))
      e.currentTarget.querySelectorAll('textarea')[blank].focus()
      return
    }
    const patch={...drafts[item.id]}
    current.forEach((v,n)=>{
      if(v.trim()===item.base[n])delete patch[n]
      else patch[n]=v.trim()
    })
    save({...drafts,[item.id]:patch})
    change({...edits,[item.id]:undefined})
    report(t('本地草稿已保存','Local draft saved'))
  }
  function editor(s) {
    return <div className="editor5">
      <div className="pane4 list5">
        <h2>{t('场景目录','Scenarios')}</h2>
        {items.map(x=><button key={x.id} className={'entry5'+(x===s?' current5':'')} aria-pressed={x===s} onClick={()=>open(x,'edit')}>
          <span className="flex4"><Stamp item={x}/><span><b>{x.title}</b><br/><small>{x.category} · {edits[x.id]?t('未保存','Unsaved'):hasDraft(x)?t('草稿','Draft'):'v2'}</small></span></span><ChevronRight/>
        </button>)}
        <div className="bottom5">{heading(t('关联评测集','Linked set'),<BookOpen/>)}<b>{s.published?suite:t('尚未关联','None')}</b></div>
      </div>
      <form className="pane4 form5" onSubmit={persist}>
        <div className="between"><h2>{t('编辑判定标准','Edit decision rules')}</h2>
          {s.published&&<button type="button" className="go4" onClick={()=>show('example')}><BookOpen/>{t('查看样例','Example')} {s.id}</button>}</div>
        <p className="legend5">{t('刷新后草稿清空，已发布版本与历史评测保持不变。','Drafts clear on reload. Published rules and previous evaluations are unchanged.')}</p>
        {!s.published&&<p className="legend5">{s.q} · {t('尚未关联样例和证据','No example or evidence linked')}</p>}
        {fields.map((name,n)=><label className="field5" key={n}><b>{name}</b>
          <textarea rows="1" maxLength={300} required value={current[n]} onChange={e=>{
            change({...edits,[s.id]:{...edits[s.id],[n]:e.target.value}})
            report('')
          }}/>
        </label>)}
        <div className="between tail5">
          <small role="status">{notice||(edits[s.id]?t('有未保存的修改','Unsaved edits'):hasDraft(s)?draftLabel:t('基于场景 v2','Based on v2'))}</small>
          <div className="flex4">
            <button type="button" className="ghost" onClick={()=>show('preview')}><Scan/>{t('预览变更','Preview edits')}</button>
            <button className="action"><Save/>{t('保存草稿','Save draft')}</button>
          </div>
        </div>
      </form>
    </div>
  }
  const editing=mode==='edit'||(item&&!item.published)
  const history=t('版本记录','Version history')
  const toLibrary=back(t('返回场景与标准','Back to scenarios'),home)
  function screen(){
    if(!detail)return library()
    if(!item)return <div className="pane4 empty">{toLibrary}<h2>{t('此草稿或场景已不可用','Draft or scenario unavailable')}</h2><p>{t('刷新后本地草稿会清空。','Local drafts clear on reload.')}</p></div>
    return <>
      {editing&&item.published?back(t('返回场景详情','Back to details'),()=>open(item)):toLibrary}
      <div className="between head4">
        <div><div className="flex4"><h1>{item.title}</h1>{status(editing)}</div>
          <div className="meta">{item.category}{item.published&&<>　/　{editing?t('基于场景 v2','Based on v2'):t('场景 v2','Rule v2')}　/　{suite}</>}</div>
        </div>
        {item.published&&<div className="flex4">
          <button className="ghost" onClick={()=>show('history')}><History/>{history}</button>
          {!editing&&<button className="action" onClick={()=>open(item,'edit')}><Pencil/>{hasDraft(item)||edits[item.id]?t('继续编辑草稿','Resume draft'):t('基于此版编辑','Edit as draft')}</button>}
        </div>}
      </div>
      {editing?editor(item):detailView(item)}
    </>
  }
  const original=item?.published?item.base:item&&values(item)
  return <section id="p5" className="enter" key={detail}>
    {screen()}
    {popup&&item&&<Popup title={popup==='history'?history:popup==='example'?item.title:t('预览变更','Preview edits')} close={()=>show(null)}>
      {popup==='history'?<>
        <p>{item.title} · {t('示例版本','Sample versions')}</p>
        <h3>{t('场景 v2 · 当前发布版','Rule v2 · Published')}</h3><p>{item.base[1]}</p>
        <h3>{t('场景 v1 · 历史示例','Rule v1 · Previous')}</h3><p>{item.old}</p>
      </>:popup==='example'?<>
        <h3>{item.q}</h3><p>{item.id} · {page(item)}　{item.ev}</p>
        <b className="green">{t('通过示例','Pass example')}</b><p>{item.yes}</p>
        <b className="red">{t('不通过示例','Fail example')}</b><p>{item.no}</p>
      </>:current.every((v,n)=>v===original[n])?<p>{t('暂无变更','No changes')}</p>:
        current.map((v,n)=>v!==original[n]&&<div className="scenarioDiff" key={n}>
          <h3>{fields[n]}</h3><small>{item.published?t('已发布 v2','Published v2'):t('原草稿','Previous draft')}</small>
          <p>{original[n]||'—'}</p><small>{draftLabel}</small><p>{v||t('待填写','Missing')}</p>
        </div>)}
    </Popup>}
  </section>
}
