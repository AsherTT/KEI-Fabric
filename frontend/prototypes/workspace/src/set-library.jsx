import { useLiquidSwitch } from './liquid-switch'
import React, { useState, useRef } from 'react'
import { BookOpenCheck, ChartNoAxesColumn, ClipboardCheck, Layers, Boxes, FilePenLine,
  Search, Plus, ChevronRight, Ellipsis } from 'lucide-react'
import { Button } from './button'
import { Pagination, PaginationContent, PaginationItem, PaginationLink, PaginationPrevious, PaginationNext } from './pagination'

const pageSize = 6

export function SetLibrary({ listReturn, t, Choice, Popup, open, run, busy }) {
  const [previousList, remember] = useState(listReturn.current)
  const [page, setPage] = useState(previousList?.page ?? 1)
  const [query, search] = useState(previousList?.query ?? '')
  const [status, setStatus] = useState(previousList?.status ?? 0)
  const slider = useLiquidSwitch(status)
  const [topic, setTopic] = useState(previousList?.topic ?? 'all')
  const [order, sort] = useState(previousList?.order ?? 'recent')
  const [preview, show] = useState(null)
  const grid = useRef(null)
  function visit() {
    listReturn.current = {page, query, status, topic, order, y: window.scrollY}
    open()
  }
  function forget() {
    listReturn.current = null
    remember(null)
  }
  React.useEffect(() => {
    if (!previousList) return
    const id = requestAnimationFrame(() => {
      const card = grid.current?.querySelector('.last3')?.closest('article')
      if (!card) return
      window.scrollTo(0, previousList.y)
      card.querySelector('h2 button')?.focus({preventScroll: true})
      const rect = card.getBoundingClientRect()
      if (rect.bottom < 0 || rect.top > innerHeight) card.scrollIntoView({block:'nearest'})
    })
    return () => cancelAnimationFrame(id)
  }, [previousList])
  const themes = [t('财务问答','Financial Q&A'), t('数值核验','Numbers'), t('证据核验','Evidence'), t('表格理解','Tables')]
  const tones = [
    [BookOpenCheck, '#dce5f8', '#4b6096'],
    [ChartNoAxesColumn, '#d9eee5', '#377561'],
    [ClipboardCheck, '#ebe3f5', '#795992'],
    [Layers, '#f6e7d6', '#976039'],
    [Boxes, '#dae9f2', '#48768b'],
    [FilePenLine, '#efe1de', '#925957'],
  ]
  const sets = [
    [t('年度财报问答','Annual report Q&A'),0,'v3',120,t('今天 10:24','Today 10:24'),'FIN-024',t('覆盖收入、支出、合并范围和财报引用等核心问题。','Revenue, expenses, consolidation and citations.')],
    [t('金额与单位换算','Currency and units'),1,'v2',36,t('昨天 17:40','Yesterday 17:40'),'FIN-021',t('验证元、万元与亿元换算，以及不同精度的金额表达。','Check monetary units and rounding precision.')],
    [t('引用页码与正文','Pages and citations'),2,'v1',24,t('昨天 14:18','Yesterday 14:18'),'FIN-020',t('核对引用是否来自正确页面，原文是否支持回答。','Check the cited page and supporting text.')],
    [t('季度收入对比','Quarterly revenue'),0,null,18,t('12 月 11 日','Dec 11'),null,t('待补充跨季度、跨年份和口径变化的参考答案。','Add reference answers for changes across periods.')],
    [t('合并报表范围','Consolidation scope'),0,'v1',32,t('12 月 09 日','Dec 9'),'FIN-016',t('检查集团、母公司及子公司之间的统计范围。','Distinguish group, parent and subsidiary figures.')],
    [t('表格跨行取数','Multi-row tables'),3,null,12,t('12 月 08 日','Dec 8'),null,t('整理跨行表头、合计项和多列对应关系的测试题。','Match headers, totals and columns across rows.')],
    [t('现金流量分类','Cash flows'),0,'v2',28,t('12 月 07 日','Dec 7'),'FIN-015',t('区分经营、投资和筹资活动产生的现金流。','Identify operating, investing and financing flows.')],
    [t('同比增速计算','Annual growth'),1,'v1',16,t('12 月 06 日','Dec 6'),'FIN-014',t('核对增长率的基期、方向和百分比精度。','Check the base period, sign and rounding.')],
    [t('附注交叉引用','Footnote references'),2,null,20,t('12 月 05 日','Dec 5'),null,t('追踪主表数字对应的附注与明细。','Trace reported values to their supporting notes.')],
    [t('研发费用归集','R&D expenses'),0,'v1',22,t('12 月 04 日','Dec 4'),'FIN-012',t('区分研发投入中的费用化和资本化金额。','Separate expensed and capitalised R&D costs.')],
    [t('分部收入核对','Segment revenue'),1,'v1',30,t('12 月 03 日','Dec 3'),'FIN-011',t('核对各业务分部收入及内部交易抵销。','Reconcile segment sales and eliminations.')],
    [t('跨页表格衔接','Tables across pages'),3,null,14,t('12 月 02 日','Dec 2'),null,t('检查续表的表头、币种与列顺序。','Verify column order and currency across pages.')],
  ].map(([name,category,version,count,date,last,description],id) =>
    ({name, category, version, count, date, last, description, id}))
  const matches = sets.filter(s => (topic === 'all' || s.category === topic) &&
    (s.name + themes[s.category]).toLowerCase().includes(query.trim().toLowerCase()))
  const groups = [matches, matches.filter(s => s.version), matches.filter(s => !s.version)]
  const rows = groups[status]
  if (order === 'size') rows.sort((a,b) => b.count - a.count)
  const pages = Math.ceil(rows.length / pageSize)
  const start = (page - 1) * pageSize
  const change = setter => value => { forget(); setter(value); setPage(1) }
  function turn(next) {
    if (next === page) return
    forget()
    setPage(next)
    grid.current.focus({ preventScroll: true })
    if (grid.current.getBoundingClientRect().top < 0) grid.current.scrollIntoView({ block: 'start' })
  }
  const labels = [t('全部','All'), t('已发布','Published'), t('草稿','Draft')]
  const placeholder = t('搜索评测集名称或主题','Search sets or topics')
  const more = t('当前原型仅演示评测集浏览，暂未开放此操作。','This action is unavailable in the browsing prototype.')
  const previous = t('上一页','Previous')
  const next = t('下一页','Next')
  return <section className="setLibrary">
    <div className="pagehead row">
      <div><h1>{t('评测集','Test sets')}</h1><p>{t('管理项目里的题目和版本，选择一套题开始评测。','Manage questions and versions. Choose a set to evaluate.')}</p></div>
      <div className="setActions">
        <Button variant="outline" onClick={() => show({name:t('导入题目','Import cases')})}>{t('导入题目','Import cases')}</Button>
        <Button onClick={() => show({name:t('新建评测集','New set')})}><Plus />{t('新建评测集','New set')}</Button>
      </div>
    </div>
    <div className="setTools">
      <div className="setStates liquidSwitch" ref={slider}>{labels.map((name,i) =>
        <button key={i} aria-pressed={status === i} onClick={() => change(setStatus)(i)}>{name} {groups[i].length}</button>)}</div>
      <label className="setSearch"><Search /><input type="search" value={query} aria-label={placeholder}
        placeholder={placeholder} onChange={e => change(search)(e.target.value)} /></label>
      <Choice modal={false} label={t('主题','Topic')} value={topic} onChange={change(setTopic)}
        items={[['all',t('全部主题','All topics')], ...themes.map((name,i) => [i,name])]} />
      <Choice modal={false} label={t('排序','Sort')} value={order} onChange={change(sort)}
        items={[['recent',t('最近更新','Last updated')],['size',t('题目最多','Most cases')]]} />
    </div>
    <div className="setGrid" role="group" tabIndex={-1} ref={grid} aria-label={t('评测集列表','Test sets')}>
      {rows.slice(start,start + pageSize).map(s => {
        const [Icon, tint, hue] = tones[s.id % tones.length]
        const detail = () => s.id === 0 ? visit() : show(s)
        return <article key={s.id} className="glass setCard" style={{ '--tint': tint, '--hue': hue }}>
          <div className="setTop">
            <span className="setStamp"><Icon /></span>{themes[s.category]}
            <span className={s.version ? 'published' : 'draft'}>{labels[s.version ? 1 : 2]}</span>
            <button aria-label={s.name + t('详情',' details')} onClick={() => show(s)}><Ellipsis /></button>
          </div>
          <div><h2><button onClick={detail}>{s.name}</button></h2><p>{s.description}</p></div>
          <div className="setCounts"><span><b>{s.count}</b> {t('题','cases')}</span>
            <span>{s.version || t('未发布','Unpublished')}</span>
            <span>{s.last ? t('最近运行 ','Last run ') + s.last : t('尚未运行','No runs')}</span></div>
          <div className="setBottom"><small>{previousList && s.id === 0 && <strong className="last3">{t('刚刚查看','Just viewed')}</strong>}{s.date}{t(' 更新','')}</small>
            <button className="link" disabled={s.id === 0 && busy} onClick={() => s.id === 0 ? run() : show(s)}>
              {s.version ? t('用于评测','Evaluate') : t('继续编辑','Edit draft')}<ChevronRight /></button>
          </div>
        </article>
      })}
    </div>
    {!rows.length ? <div className="glass blank"><h2>{t('未找到评测集','No matching sets')}</h2>
      <Button onClick={() => { forget(); search(''); setTopic('all'); setStatus(0); setPage(1) }}>{t('清除筛选','Clear filters')}</Button></div> :
      <div className="setFooter">
        <small role="status">{start+1}–{Math.min(start+pageSize,rows.length)} / {rows.length} {t('个评测集','sets')}</small>
        {pages > 1 && <Pagination aria-label={t('评测集分页','Test set pages')}>
          <PaginationContent>
            <PaginationItem><PaginationPrevious aria-label={previous} disabled={page===1} onClick={() => turn(page-1)}>{previous}</PaginationPrevious></PaginationItem>
            {Array.from({length:pages},(_,i) => <PaginationItem key={i}>
              <PaginationLink isActive={page===i+1} onClick={() => turn(i+1)}>{i+1}</PaginationLink>
            </PaginationItem>)}
            <PaginationItem><PaginationNext aria-label={next} disabled={page===pages} onClick={() => turn(page+1)}>{next}</PaginationNext></PaginationItem>
          </PaginationContent>
        </Pagination>}
      </div>}
    {preview && <Popup title={preview.name} close={() => show(null)}>
      {preview.description && <p>{preview.description}</p>}
      {preview.id === 0 ? <Button onClick={visit}>{t('查看题目','View cases')}</Button> : <p>{more}</p>}
    </Popup>}
  </section>
}
