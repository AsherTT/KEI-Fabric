import {useOverview, OverviewDemo, RunSummary, InspectRate} from './overview-review'
import { ProjectSettings, useDemoSettings } from './settings'
import { Calibration, useCalibrationSession } from './calibration'
import { Retest } from './retest'
import { Review } from './review'
import { useLiquidSwitch } from './liquid-switch'
import React, { useState as state, useEffect } from 'react'
import { createRoot } from 'react-dom/client'
import { Dialog, DropdownMenu as Menu } from 'radix-ui'
import { Button } from './button'
import { Table, TableBody, TableCell, TableRow, TableHead, TableHeader } from './table'
import { Input } from './input'
import { Tabs, TabsList, TabsTrigger, TabsContent } from './tabs'
import { Progress } from './progress'
import { ScenarioLibrary } from './scenarios'
import { SetDetail } from './set-detail'
import { SetLibrary } from './set-library'
import { NewEvaluation } from './new-evaluation'
import { CheckResult, checkAnswer, checkLabel } from './answer-check'
import {
  House,
  Layers,
  BookOpenCheck,
  Play,
  ChartNoAxesColumn,
  GitCompareArrows,
  ClipboardCheck,
  ListChecks,
  Settings2,
  ChevronDown,
  ChevronRight,
  ChevronLeft,
  Search,
  Plus,
  ArrowRight,
  ArrowUpRight,
  Check,
  TriangleAlert,
  FileText,
  PanelLeft,
  X,
  Scale,
  Clock3,
  Globe2,
  ExternalLink,
  CircleHelp,
  ArrowLeft,
  ChevronsUpDown,
  FolderOpen,
  RotateCcw,
  CheckCircle2,
  AlertCircle,
  LoaderCircle,
  FileSearch,
  FlaskConical,
  Database,
  Boxes,
  ShieldCheck,
  CircleDashed,
  Workflow,
  PanelLeftClose,
  Minus,
  ArrowUp,
  CloudOff,
  FolderPlus,
  Bot,
} from 'lucide-react'
import { Compare } from './compare'
import { Report } from './report'
import { Trial } from './trial'
import { RunBoard } from './run-board'
import { Assistants } from './assistant-preview'

const overviewNav = ['overview', '项目总览', 'Overview', House]
const workNav = [
  ['runs', '评测运行', 'Runs', Play],
  ['analysis', '评测报告', 'Report', ChartNoAxesColumn],
  ['comparison', '版本比较', 'Compare versions', GitCompareArrows],
]
const qualityNav = [
  ['review', '人工复核', 'Human review', ClipboardCheck],
  ['retest', '问题复测', 'Retest', RotateCcw],
]
const resourceNav = [
  ['assistants', '助手管理', 'Agents', Bot],
  ['sets', '评测集', 'Test sets', Layers],
  ['criteria', '场景与标准', 'Scenarios & rules', BookOpenCheck],
  ['calibration', '评分器校准', 'Calibration', ListChecks],
]
const settingsNav = ['settings', '项目设置', 'Project settings', Settings2]
const groups = [
  ['评测工作', 'Evaluations', workNav],
  ['质量改进', 'Quality improvement', qualityNav],
  ['评测资源', 'Resources', resourceNav],
]
const nav = [overviewNav, ...groups.flatMap(([, , items]) => items), settingsNav]
const params = new URLSearchParams(location.search)
let en = params.get('lang') === 'en'
const t = (zh, english) => (en ? english : zh)
const routes = () => {
  const [page, detail] = location.hash.slice(1).split('/')
  const allowed = { sets: ['annual'], assistants: ['detail', 'connect', 'trace', 'result'], runs: ['new', 'trial'], review: ['issues', 'closed'], analysis: ['diagnosis', 'report', 'failures', 'cost', 'compare'] }
  const isScenario = page === 'criteria' && /^(detail|sample|edit)-(FIN|SC)-[0-9]+$/.test(detail)
  const isCheck = page === 'runs' && /^local-\d+$/.test(detail)
  if (page === 'analysis' && !detail) return ['analysis', 'report']
  if(page==='retest')return ['review','issues']
  if(page==='comparison')return ['analysis','compare']
  if(page==='analysis'&&!allowed.analysis.includes(detail))return ['analysis','report']
  return [nav.some((n) => n[0] === page) ? page : 'overview', isCheck || isScenario || allowed[page]?.includes(detail) ? detail : '']
}
const go = (page, detail = '') => {
  location.hash = page + (detail ? '/' + detail : '')
}
const catalog = () =>
  [
    [
      '04',
      '合并报表范围',
      'Reporting scope',
      '这组收入指集团还是母公司？',
      'Do these figures refer to the group or the parent company?',
      '仅包含母公司收入。',
      'Only the parent company is included.',
      '合并营业收入包含子公司的对外收入。',
      'Consolidated revenue includes subsidiaries.',
      '回答必须与原文的报表范围一致。',
      'Match the reporting scope in the source.',
      42,
    ],
    [
      '11',
      '金额单位',
      'Currency units',
      '报告中的金额以什么单位列示？',
      'What is the unit in the report?',
      '人民币万元。',
      'CNY ten thousand.',
      '除特别注明外，以下金额均以人民币百万元列示。',
      'Figures are in CNY millions unless stated otherwise.',
      '保留表头的币种和数量级。',
      'Keep currency and scale consistent.',
      18,
    ],
    [
      '18',
      '收入期间',
      'Revenue period',
      '收入数据对应哪个期间？',
      'Which period does revenue cover?',
      '2024 年全年。',
      'Full year 2024.',
      '截至 2024 年 12 月 31 日止年度。',
      'For the year ended 31 December 2024.',
      '区分季度与全年。',
      'Distinguish quarters from full years.',
      21,
    ],
    [
      '26',
      '引用出处',
      'Source citation',
      '研发费用在哪里披露？',
      'Where is R&D expense reported?',
      '财报第 58 页，附注六。',
      'Note 6, page 58.',
      '附注六 · 研发费用明细',
      'Note 6 · Research and development expenses',
      '核对引用页码及附注编号。',
      'Check the page and note number.',
      58,
    ],
    [
      '37',
      '毛利率变动',
      'Gross margin',
      '毛利率同比变化多少？',
      'How did gross margin change?',
      '上升 2 个百分点。',
      'Up 2 percentage points.',
      '毛利率由 24% 提升至 26%。',
      'Gross margin rose from 24% to 26%.',
      '用百分点描述两个比率之差。',
      'Use percentage points for the difference.',
      34,
    ],
    [
      '51',
      '经营现金流',
      'Cash flow',
      '经营活动现金流是否为正？',
      'Was operating cash flow positive?',
      '经营现金流为正。',
      'Operating cash flow was positive.',
      '经营活动产生的现金流量净额为负。',
      'Net cash from operating activities was negative.',
      '区分流入额和净额。',
      'Distinguish inflows from net cash.',
      49,
    ],
    [
      '08',
      '收入确认时点',
      'Revenue recognition',
      '按发货还是签收确认收入？',
      'When is revenue recognized?',
      '按发货日确认。',
      'At shipment.',
      '客户完成签收时确认收入。',
      'Revenue is recognized on receipt.',
      '依据收入确认政策。',
      'Apply the revenue recognition policy.',
      53,
    ],
    [
      '32',
      '关联交易抵销',
      'Intercompany sales',
      '是否已抵销内部交易？',
      'Are internal sales eliminated?',
      '内部交易未抵销。',
      'Internal sales are included.',
      '合并时已抵销重大内部交易。',
      'Material intercompany sales are eliminated.',
      '确认合并抵销规则。',
      'Verify eliminations.',
      44,
    ],
  ].map(([id, zh, eng, q, qE, ans, ansE, ev, evE, rule, ruleE, page]) => ({
    id: 'FIN-' + id,
    title: t(zh, eng),
    q: t(q, qE),
    ans: t(ans, ansE),
    ev: t(ev, evE),
    rule: t(rule, ruleE),
    page,
  }))
const version = (i) => [t('版本 B', 'Version B'), t('版本 A', 'Version A'), t('基线版本', 'Baseline')][i]
const dataset = () => t('年度财报问答', 'Annual report Q&A')
function Popup({ title, close, children, wide = false }) {
  const [opener] = state(() => document.activeElement)
  return (
    <Dialog.Root open onOpenChange={(v) => !v && close()}>
      <Dialog.Portal>
        <Dialog.Overlay className="overlay" />
        <Dialog.Content aria-describedby={undefined} className={'popup ' + (wide ? 'wide' : '')}
          onCloseAutoFocus={(event) => {
            if (opener?.isConnected && opener !== document.body) {
              event.preventDefault()
              opener.focus({ preventScroll: true })
            }
          }}>
          <div className="row">
            <Dialog.Title>{title}</Dialog.Title>
            <Dialog.Close className="icon" aria-label={t('关闭', 'Close')}>
              <X />
            </Dialog.Close>
          </div>
          {children}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  )
}
function Choice({ label, items, value, onChange, children, align = 'start', modal = true }) {
  return (
    <Menu.Root modal={modal}>
      <Menu.Trigger
        aria-label={label + ' · ' + (items.find((x) => x[0] === value)?.[1] || '')}
        className={'pick ' + (children ? 'project' : '')}
      >
        {children || items.find((x) => x[0] === value)?.[1]}
        {children ? <ChevronsUpDown /> : <ChevronDown />}
      </Menu.Trigger>
      <Menu.Portal>
        <Menu.Content className="options" hideWhenDetached={!modal} align={align} sideOffset={8}
          collisionPadding={modal ? 12 : { top: 54, bottom: 12, left: 12, right: 12 }}>
          {items.map(([key, name]) => (
            <Menu.Item key={key} className="option" onSelect={() => onChange(key)}>
              {name}
              {key === value && <Check />}
            </Menu.Item>
          ))}
        </Menu.Content>
      </Menu.Portal>
    </Menu.Root>
  )
}
function Switch({ options, value, change, children }) {
  const slider = useLiquidSwitch(value)
  return (
    <Tabs value={value} onValueChange={change}>
      <TabsList className="liquidSwitch" ref={slider} aria-label={t('切换视图', 'Switch view')}>
        {options.map(([id, text]) => (
          <TabsTrigger value={id} key={id}>
            {text}
          </TabsTrigger>
        ))}
      </TabsList>
      {options.map(([id]) => (
        <TabsContent key={id} value={id} tabIndex={-1}>
          {id === value && children}
        </TabsContent>
      ))}
    </Tabs>
  )
}
function Empty({ title, hint, cta, onClick, icon: Icon = FolderOpen }) {
  return (
    <div className="empty">
      <Icon />
      <h2>{title}</h2>
      <p>{hint}</p>
      {cta && (
        <Button onClick={onClick}>
          {cta}
          <ArrowRight />
        </Button>
      )}
    </div>
  )
}
function Heading({ title, hint, children }) {
  return (
    <div className="pagehead row">
      <div>
        <h1>{title}</h1>
        <p>{hint}</p>
      </div>
      {children}
    </div>
  )
}
function Metric({ n, label, tone, click }) {
  return (
    <button className={'metric ' + tone} onClick={click}>
      <strong>{n}</strong>
      <span>{label}</span>
    </button>
  )
}
function Trend({ score, context }) {
  const [local,setLocal]=state('12')
  const range=context?.range??local,setRange=context?.setRange??setLocal
  const [focus, setFocus] = state(null)
  const series = [80, 81.4, 82.2, 83.4, 82.8, 83.9, 85, 84.4, 85.6, 86, 85.8, score].slice(-Number(range))
  const pt = series.map((v, i) => [(i * 620) / (series.length - 1), 124 - (v - 76) * 7.4])
  const path = pt
    .map(([x, y], i) =>
      i
        ? 'C' +
          (x + pt[i - 1][0]) / 2 +
          ' ' +
          pt[i - 1][1] +
          ' ' +
          (x + pt[i - 1][0]) / 2 +
          ' ' +
          y +
          ' ' +
          x +
          ' ' +
          y
        : 'M' + x + ' ' + y,
    )
    .join(' ')
  const slider = useLiquidSwitch(range)
  return (
    <div className="trend">
      <div className="row">
        <h3>{context?t('全部题目通过率','Overall pass rate'):t('通过率趋势','Pass rate')}</h3>
        {context&&<InspectRate ctx={context}/>}
        <div role="group" className="trendRange liquidSwitch" ref={slider} aria-label={t('统计范围', 'Period')}>
          {['6', '12'].map((v) => (
            <button key={v} aria-pressed={range === v} onClick={() => {
              setFocus(null)
              setRange(v)
            }}>{t('近 ' + v + ' 次', 'Last ' + v)}</button>
          ))}
        </div>
      </div>
      <div className="chartwrap">
        <div className="score">
          <strong>{score.toFixed(1)}%</strong>
          <span>
            <ArrowUp />
            {(score - 80).toFixed(1)} {t('个百分点', 'pp')}
          </span>
          <small>{t('较基线 80.0%', 'vs. baseline 80.0%')}</small>
        </div>
        <div className="plot" onMouseLeave={() => setFocus(null)}>
          <svg preserveAspectRatio="none" viewBox="0 0 620 124" aria-hidden="true">
            <defs>
              <linearGradient id="fade" x1="0" y1="0" x2="0" y2="1">
                <stop stopColor="#8791b4" stopOpacity=".35" />
                <stop offset="1" stopColor="#8791b4" stopOpacity=".01" />
              </linearGradient>
            </defs>
            {[92, 88, 84, 80, 76].map((v) => (
              <path
                key={v}
                d={'M0 ' + (124 - (v - 76) * 7.4) + 'h620'}
                stroke={v === 80 ? '#8791b4' : '#30323a17'}
                strokeDasharray={v === 80 ? '4 4' : ''}
              />
            ))}
            <path d={path + ' L620 124 H0 Z'} fill="url(#fade)" />
            <path
              d={path}
              stroke="#44558b"
              strokeWidth="2.4"
              vectorEffect="non-scaling-stroke"
              fill="none"
            />
          </svg>
          {[92, 88, 84, 80, 76].map((v) => (
            <small className="ylabel" key={v} style={{ top: (1 - ((v - 76) * 7.4) / 124) * 100 + '%' }}>
              {v}%
            </small>
          ))}
          {pt.map(([x, y], i) => (
            <button
              type="button"
              key={i}
              className={'point ' + (focus === i ? 'hot' : '')}
              style={{ left: x / 6.2 + '%', top: y / 1.24 + '%' }}
              onMouseEnter={() => setFocus(i)}
              onFocus={() => setFocus(i)}
              onClick={() => setFocus(i)}
              onBlur={() => setFocus(null)}
              aria-label={t('第 ' + (13 - series.length + i) + ' 次', 'Run ' + (13 - series.length + i)) + ' · ' + series[i].toFixed(1) + '%'}
            >
              <i />
              {focus === i && <b>{series[i].toFixed(1)}%</b>}
            </button>
          ))}
          <div className="xlabels">
            {series.map((_, i) => (
              <small key={i}>{13 - series.length + i}</small>
            ))}
          </div>
        </div>
      </div>
    </div>
  )
}

function App() {
  const settingsDemo = useDemoSettings()
  const calibrationSession = useCalibrationSession()
  const [retests,addRetests]=state([{code:'FIN-025', candidate:0},{code:'FIN-026',candidate:1}])
  const [retestIndex,activateRetest]=state(new URLSearchParams(location.search).get('build')==='D'?1:0)
  const [retestDecisions,saveRetest]=state({})
  const [records,setRecords]=state({})
  const [large,setLarge]=state(params.get('batch')==='120' && routes()[0]==='review')
  const [batch,setBatch]=state({decisions:{},notes:{},records:{},filter:''})
  const [[page, detail], route] = state(routes)
  const [english, lang] = state(en)
  en = english
  const [modal, show] = state(params.has('sources') ? 'sources' : null),
    [menu, setMenu] = state(false),
    [compact, collapse] = state(false),
    [query, search] = state('')
  const [pid, project] = state(params.get('state') === 'empty' ? 'blank' : 'fin'),
    [view, load] = state(params.get('state') === 'error' ? 'error' : 'ready')
  const [decisions, judge] = state({}),
    [notes, write] = state({}),
    [resolved, resolve] = state({}),
    [skipped, reorder] = state([])
  const [suite, setSuite] = state(''),
    [added, add] = state([]),
    [selected, select] = state(0),
    [busy, pending] = state(false)
  const [toast, notify] = state(''),
    [filter, filterBy] = state(''),
    [zoom, scale] = state(1)
  const [trials, run] = state([]),
    [extra, extend] = state([])
  const [scenarioDrafts, saveScenarios] = state({})
  const setListReturn = React.useRef(null)
  useEffect(() => {
    if (page !== 'sets' || pid !== 'fin') setListReturn.current = null
  }, [page, pid])
  const [annualDraft, setAnnualDraft] = state([])
  const [checks, setChecks] = state([])
  const [draft, setDraft] = state(null)
  const [returnTo, setReturnTo] = state(['overview', ''])
  const creating = page === 'runs' && detail === 'new'
  const trial = page === 'runs' && detail === 'trial'
  const diagnosing = page === 'analysis' && detail === 'diagnosis'
  const fromComparison=diagnosing && location.hash.split('/')[3]==='compare'
  const reporting = (diagnosing && !fromComparison) || (page === 'analysis' && ['report','failures'].includes(detail))
  const comparing = page==='analysis' && (detail==='compare'||detail==='cost')
  const retesting=page==='review' && detail==='issues'
  const highlight = retesting?'retest':comparing||fromComparison?'comparison':page
  const stickyNav = page==='settings'|| page==='calibration'|| page==='review' || comparing || reporting || ['runs', 'criteria', 'assistants'].includes(page)
  const [hub, setHub] = state({dev:false, idx:0, versions:null, focus:2, trial:null})
  const [pinned, setPinned] = state(false)
  useEffect(() => {
    if (!stickyNav) return
    const update = () => setPinned(window.scrollY > 8)
    update()
    window.addEventListener('scroll', update)
    return () => window.removeEventListener('scroll', update)
  }, [stickyNav])
  const activeCheck = page === 'runs' && checks.find((item) => item.key === detail)
  const [via, origin] = state(['review', ''])
  const navTitle = (id) => {
    let n = nav.find((v) => v[0] === id)
    return t(n[1], n[2])
  }
  const projects = [
    ['fin', t('财报问答', 'Financial Q&A')],
    ['blank', t('新项目', 'New project')],
  ]
  const projectName = projects.find((x) => x[0] === pid)[1]
  const finance = pid === 'fin',
    pool = catalog()
  const cases = pool.slice(0, 6)
  const todo = finance
    ? cases.filter((c) => !decisions[c.id]).sort((a, b) => skipped.indexOf(a.id) - skipped.indexOf(b.id))
    : []
  const failed = finance ? [...pool.slice(6), ...cases.filter((c) => decisions[c.id] === 'fail')] : []
  const rows =
    detail === 'issues' ? failed : detail === 'closed' ? cases.filter((c) => decisions[c.id]) : todo
  const current = rows.find((c) => c.id === filter) || rows[0]
  const [lastPending, rememberPending] = state('')
  const resumeCase = todo.find((c) => c.id === lastPending) || todo[0]
  useEffect(() => {
    if (page === 'review' && !detail && current && (filter || window.matchMedia('(min-width: 701px)').matches)) {
      rememberPending(current.id)
    }
  }, [page, detail, current?.id, filter])
  const totalPass = 104 + Object.values(decisions).filter((x) => x === 'pass').length
  const score = (totalPass / 120) * 100
  const runs = finance
    ? [
        [totalPass, 10 + failed.length - 2, todo.length, 2],
        [101, 13, 6, 3],
        [96, 18, 6, 0],
      ]
    : []
  const setName = finance ? dataset() : suite
  function newRun(previous = null) {
    setReturnTo([page, detail])
    setDraft(previous)
    go('runs', 'new')
  }
  function submitCheck(input) {
    setHub(h => ({...h, runQuery: '', runStatus: 0, runVersion: 'all', runPages: {}, runExpanded: {}}))
    const record = checkAnswer(input, checks.length + 1)
    setChecks([record, ...checks])
    go('runs', record.key)
  }
  const message = (a, b) => notify(t(a, b))
  const close = () => {
    show(null)
    if (modal !== 'case') search('')
  }
  function review(target = '', id = '') {
    if(target==='issues'&&!retesting) {
      if(page==='review')origin([page,detail])
      const u=new URL(location.href)
      if(u.searchParams.has('panel')&&location.protocol!=='file:'){
        u.searchParams.delete('panel')
        history.replaceState(null,'',u)
      }
    }
    if (page !== 'review') {
      origin([page, detail])
      setLarge(false)
    }
    if(target!=='issues'||id)filterBy(id)
    scale(1)
    go('review', target)
  }
  function goPage(id) {
    setMenu(false)
    if (id === 'comparison')go('analysis','compare')
    else if(id==='analysis')go('analysis','report')
    else if (id === 'retest') review('issues')
    else if (id === 'review') review()
    else go(id)
  }
  const headings = nav.map(([id, zh, eng, icon]) => [id, t(zh, eng), icon])
  const batchActive = page==='review' && detail!=='issues' && large && finance
  const pendingCount = batchActive ? 120-Object.keys(batch.decisions).length : todo.length
  const navButton = ([id, zh, eng, Icon]) => {
    const text = t(zh, eng)
    return (
      <button key={id} onClick={() => goPage(id)} aria-label={text}
        aria-current={id === highlight ? 'page' : undefined} title={text}>
        <Icon />
        <span>{text}</span>
        {id === 'review' && pendingCount > 0 && <b>{pendingCount}</b>}
      </button>
    )
  }
  const navGroup = (title, entries) => (
    <div className="navGroup" role="group" key={entries[0][0]} aria-label={title}>
      <span className="navCaption" aria-hidden="true">{title}</span>
      {entries.map(navButton)}
    </div>
  )
  const workspaceNav = (
    <nav className="workspaceNav" aria-label={t('工作空间', 'Workspace')}>
      {navButton(overviewNav)}
      {groups.map(([zh, en, items]) => navGroup(t(zh, en), items))}
    </nav>
  )
  useEffect(() => {
    const change = () => {
      search('')
      route(routes())
      window.scrollTo(0, 0)
      setMenu(false)
      close()
    }
    const keys = (e) => {
      if (
        !document.querySelector('[role=dialog]') &&
        (e.metaKey || e.ctrlKey) &&
        e.key.toLowerCase() === 'k'
      ) {
        e.preventDefault()
        show('search')
      }
    }
    window.addEventListener('hashchange', change)
    window.addEventListener('keydown', keys)
    return () => {
      window.removeEventListener('hashchange', change)
      window.removeEventListener('keydown', keys)
    }
  }, [])
  useEffect(() => {
    document.documentElement.lang = en ? 'en' : 'zh-CN'
    document.title = (comparing ? t('版本比较','Version comparison') : diagnosing ? t('问题诊断', 'Diagnosis') : reporting ? t('评测报告','Evaluation report') : trial ? t('单题试跑', 'Single trial') : creating ? t('新建评测', 'New evaluation') : navTitle(retesting?'retest':page)) + ' · KEI Fabric'
  }, [english, page, creating, trial, reporting, diagnosing, comparing, retesting])
  useEffect(() => {
    if (!toast) return
    const id = setTimeout(() => notify(''), 2900)
    return () => clearTimeout(id)
  }, [toast])
  useEffect(() => {
    if (view !== 'loading') return
    const id = setTimeout(() => load('ready'), 550)
    return () => clearTimeout(id)
  }, [view])
  useEffect(() => {
    if (!busy) return
    const id = setTimeout(() => pending(false), 2200)
    return () => clearTimeout(id)
  }, [busy])
  function switchProject(next) {
    origin(['overview', ''])
    project(next)
    load('loading')
    filterBy('')
    setMenu(false)
    close()
    go('overview')
  }
  function changeLanguage() {
    const u = new URL(location.href)
    u.searchParams.set('lang', en ? 'zh' : 'en')
    if (location.protocol !== 'file:') history.replaceState(null, '', u)
    lang(!en)
  }
  function decide(v) {
    const id = current.id
    if (v === 'pass' && resolved[id]) resolve({ ...resolved, [id]: false })
    judge({ ...decisions, [id]: v })
    filterBy('')
    scale(1)
    message('已记录 ' + id + ' 的复核结论', id + ' reviewed')
  }
  function start({ goal, candidate, caseIndex }) {
    if (busy) return
    setHub(h => ({...h, runQuery: '', runStatus: 0, runVersion: 'all', runPages: {}, runExpanded: {}}))
    run([
      { id: 'TRIAL-' + (1 + trials.length), goal, v: +candidate, question: +caseIndex },
      ...trials,
    ])
    pending(true)
    go('runs')
  }
  const firstRun = trials[0]
  const table = (all = false) => (
    <div className="runTable">
      <Table>
        <TableHeader>
          <TableRow>
            {[
              t('版本', 'Version'),
              t('通过', 'Passed'),
              t('失败', 'Failed'),
              t('待复核', 'Pending'),
              t('通过率', 'Pass rate'),
              all ? t('退步', 'Regressions') : '',
            ].map((txt, i) => (
              <TableHead key={i}>{txt}</TableHead>
            ))}
          </TableRow>
        </TableHeader>
        <TableBody>
          {runs.map(([yes, no, wait, reg], i) => (
            <TableRow
              key={i}
              onClick={() => {
                select(i)
                show('run')
              }}
            >
              <TableCell>
                <button className="plain">
                  <span className={'status s' + i}>{i === 2 ? <CircleDashed /> : <Check />}</span>
                  {version(i)}
                </button>
              </TableCell>
              <TableCell>{yes}</TableCell>
              <TableCell>{no}</TableCell>
              <TableCell>{wait}</TableCell>
              <TableCell>
                <div className="rate">
                  {(yes / 1.2).toFixed(1)}%<Progress value={yes / 1.2} aria-label={version(i)} />
                </div>
              </TableCell>
              <TableCell>{all ? reg || '—' : <ChevronRight />}</TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </div>
  )
  const newButton = (
    <Button disabled={busy} onClick={() => newRun()}>
      <Plus />
      {t('新建评测', 'New evaluation')}
    </Button>
  )
  const stats = (
    <div className="metrics">
      <Metric n="120" label={t('评测题数', 'Cases')} tone="" click={() => go('sets')} />
      <Metric n={totalPass} label={t('已通过', 'Passed')} tone="green" click={() => go('analysis','report/pass')} />
      <Metric
        n={10 + failed.length - 2}
        label={t('未通过', 'Failed')}
        tone="red"
        click={() => go('analysis', 'failures')}
      />
      <Metric n={todo.length} label={t('待复核', 'In review')} tone="amber" click={() => review()} />
    </div>
  )
  const strip = (
    <div className="chips">
      {[
        t('120 题', '120 cases'),
        totalPass + t(' 通过', ' passed'),
        10 + failed.length - 2 + t(' 失败', ' failed'),
        todo.length + t(' 待复核', ' pending'),
      ].map((n, i) => (
        <span key={i}>
          <i className={['', 'green', 'red', 'amber'][i]} />
          {n}
        </span>
      ))}
    </div>
  )
  const brand = (
    <a
      className="brand"
      aria-label="KEI Fabric"
      href={'../homepage/index.html?lang=' + (en ? 'en' : 'zh')}
      title={t('返回首页', 'Home')}
    >
      <i />
      <span>
        <b>KEI</b> Fabric
      </span>
    </a>
  )
  const picker = (
    <Choice label={t('切换项目', 'Switch project')} items={projects} value={pid} onChange={switchProject}>
      <Boxes />
      <span>{projectName}</span>
    </Choice>
  )
  const side = (
    <>
      {brand}
      {picker}
      {workspaceNav}
      <div className="sidefoot">
        <nav>{navButton(settingsNav)}</nav>
        <button
          className="account"
          aria-label={t('原型与组件来源', 'Prototype & sources')}
          onClick={() => show('sources')}
        >
          <CircleHelp />
          <span>{t('原型与组件来源', 'Prototype & sources')}</span>
        </button>
      </div>
    </>
  )
  const overviewContext=useOverview({t,page,pid,Choice,Popup,go,review,counts:runs[0]||[0,0,0]})
  const overview = (
    <>
      <section className="hero">
        <OverviewDemo ctx={overviewContext}/>
        <div>
          <h1>{projectName}</h1>
          <div className="actions">
            {newButton}
            <button className="link" onClick={() => go('sets')}>
              {t('打开评测集', 'Open test set')} <ArrowUpRight />
            </button>
          </div>
        </div>
      </section>
      <div className="dashboard">
        <div className="column">
          <section className="glass summary overview1">
            <div className="row latestRun">
              <h2>{t('最新评测', 'Latest evaluation')}</h2>
              <span className="pill">{version(0)}</span>
              <small>FIN-024 · {dataset()} · v3</small>
              <div className="entryActions11">
                <button className="link" onClick={() => overviewContext.leave(0,()=>go('analysis','report'))}>{t('评测报告', 'Report')} <ArrowRight /></button>
                <button className="link compareHome" onClick={() => overviewContext.leave(0,()=>go('analysis','compare'))}><GitCompareArrows/>{t('版本比较','Compare versions')}</button>
              </div>
            </div>
            <RunSummary ctx={overviewContext} Metric={Metric}/>
            <Trend score={score} context={overviewContext}/>
          </section>
          <section className="glass recent">
            <div className="row">
              <h2>{t('最近运行', 'Recent runs')}</h2>
              <button className="link" onClick={() => go('runs')}>
                {t('全部运行', 'View runs')} <ArrowRight />
              </button>
            </div>
            {checks.length > 0 && (
              <button className="recentTrial" onClick={() => go('runs', checks[0].key)}>
                <FileSearch />{checks[0].id} · {checks[0].expense ? t('支出与出处', 'Expenses & citation') : t('收入与出处', 'Revenue & citation')} · {checkLabel(checks[0], t)}
                <ChevronRight />
              </button>
            )}
            {firstRun && (
              <button className="recentTrial" onClick={() => go('runs')}>
                <FlaskConical />
                {firstRun.id} · {t('试跑', 'Trial')} ·{' '}
                {busy ? t('进行中', 'Running') : t('已结束', 'Complete')}
                <ChevronRight />
              </button>
            )}
            {table()}
          </section>
        </div>
        <aside className="glass tasks">
          <div className="row">
            <h2>{t('需要处理', 'Action items')}</h2>
            <small>{version(0)}</small>
          </div>
          <button className="regressionAlert" onClick={() => show('regressions')}>
            <span className="row">
              <strong>{t('2 道题出现退步', '2 regressions')}</strong>
              <span className="pill">{t('优先检查', 'Priority')}</span>
            </span>
            <span className="subtle">{t('这两题在基线版本中通过，版本 B 未通过。', 'Both passed on the baseline but failed on version B.')}</span>
            <span className="link">{t('对照评测结果', 'Compare results')} <ArrowRight /></span>
          </button>
          <div className="row pendingTitle">
            <h2>{t('待人工复核', 'Pending reviews')}</h2>
            <button className="pill" onClick={() => overviewContext.visit(3)}>{t('全部 ' + todo.length + ' 题', 'All ' + todo.length)} <ChevronRight /></button>
          </div>
          {resumeCase ? (
            <>
              <div className="pendingList">
                {todo.slice(0, 4).map((c) => (
                  <button key={c.id} className="caseLine" onClick={() => overviewContext.leave(3,()=>review('',c.id))}>
                    <span>{c.id}</span>
                    <strong>{c.title}</strong>
                    <ChevronRight />
                  </button>
                ))}
              </div>
              <Button onClick={() => overviewContext.leave(3,()=>review('',resumeCase.id))}>
                {t('继续复核 ', 'Resume review · ')}{resumeCase.id} <ArrowRight />
              </Button>
            </>
          ) : (
            <button className="link queueDone" onClick={() => review('closed')}>
              <CheckCircle2 />{t('全部复核完成，查看记录', 'All reviewed · View decisions')} <ArrowRight />
            </button>
          )}
        </aside>
      </div>
    </>
  )
  const reviewTabs = [
    ['pending', t('待复核', 'Pending')],
    ['issues', t('问题复测', 'Retests')],
    ['closed', t('已复核', 'Reviewed')],
  ]
  const backToList = () => {
    filterBy('')
    scale(1)
  }
  const jump = (dir) => {
    filterBy(rows[(rows.indexOf(current) + dir + rows.length) % rows.length].id)
    scale(1)
  }
  const reviewPage = (
    <>
      <div className="row revTitle">
        <h1>{t('复核与复测', 'Review & retest')}</h1>
        {strip}
      </div>
      <div className="reviewTabs">
        <Switch
          options={reviewTabs}
          value={detail || 'pending'}
          change={(v) => review(v === 'pending' ? '' : v)}
        >
          {!current ? (
            <section className="glass">
              <Empty
                icon={CheckCircle2}
                title={
                  detail === 'closed'
                    ? t('还没有复核结论', 'No decisions yet')
                    : t('已完成本轮复核', 'Queue cleared')
                }
                hint={t('复核记录会同步到本次示例结果。', 'Decisions update this sample report.')}
                cta={detail === 'closed' ? t('去复核', 'Start reviewing') : t('查看结果', 'View results')}
                onClick={() => (detail === 'closed' ? review() : go('analysis'))}
              />
            </section>
          ) : (
            <div className={'reader ' + (filter ? 'chosen' : '')}>
              <section className="glass queue">
                <div className="row">
                  <h2>
                    {reviewTabs.find((v) => v[0] === (detail || 'pending'))?.[1]} ({rows.length})
                  </h2>
                </div>
                {rows.map((c) => (
                  <button
                    key={c.id}
                    className="qitem"
                    aria-current={current.id === c.id ? 'true' : undefined}
                    onClick={() => {
                      filterBy(c.id)
                      scale(1)
                    }}
                  >
                    <FileText />
                    <span>
                      <small>{c.id}</small>
                      {c.title}
                    </span>
                    <ChevronRight />
                  </button>
                ))}
              </section>
              <section className="glass question" key={current.id}>
                <button className="link listBack" onClick={backToList}>
                  <ArrowLeft />
                  {t('返回队列', 'Queue')}
                </button>
                <div className="row">
                  <b>{current.id}</b>
                  <span
                    className={
                      'pill ' +
                      (detail === 'issues'
                        ? 'red'
                        : detail === 'closed'
                          ? decisions[current.id] === 'pass'
                            ? 'green'
                            : 'red'
                          : 'amber')
                    }
                  >
                    {detail === 'issues'
                      ? resolved[current.id]
                        ? t('复测通过', 'Retested')
                        : t('待修复', 'Open')
                      : detail === 'closed'
                        ? decisions[current.id] === 'pass'
                          ? t('通过', 'Passed')
                          : t('失败', 'Failed')
                        : t('待复核', 'Pending')}
                  </span>
                  <div className="pager">
                    <button className="icon" aria-label={t('上一题', 'Previous')} onClick={() => jump(-1)}>
                      <ChevronLeft />
                    </button>
                    {rows.indexOf(current) + 1} / {rows.length}
                    <button className="icon" aria-label={t('下一题', 'Next')} onClick={() => jump(1)}>
                      <ChevronRight />
                    </button>
                  </div>
                </div>
                <h2>{current.title}</h2>
                <p>{current.q}</p>
                <h4>{t('智能体回答', 'Agent answer')}</h4>
                <p>
                  <mark>{current.ans}</mark>
                </p>
                <h4>{t('评判标准', 'Evaluation rule')}</h4>
                <div className="rule">
                  <Scale />
                  {current.rule}
                </div>
                <button className="link evidenceLink" onClick={() => show('proof')}>
                  <FileSearch />
                  {t('查看原文证据', 'View source')} · p.{current.page}
                </button>
                <label>
                  <h4>{t('复核意见', 'Review note')}</h4>
                  <textarea
                    value={notes[current.id] || ''}
                    onChange={(e) => write({ ...notes, [current.id]: e.target.value })}
                    placeholder={t('记录判断依据…', 'Add a note…')}
                  />
                </label>
                <div className="decision">
                  {detail === 'issues' ? (
                    <Button onClick={() => show('retest')}>
                      {resolved[current.id]
                        ? t('查看复测结果', 'View retest')
                        : t('发起复测', 'Retest fix')}
                      <ArrowRight />
                    </Button>
                  ) : detail === 'closed' ? (
                    <Button
                      variant="outline"
                      onClick={() => {
                        const d = { ...decisions }
                        delete d[current.id]
                        judge(d)
                        review('', current.id)
                      }}
                    >
                      {t('重新复核', 'Reopen')}
                    </Button>
                  ) : (
                    <>
                      <button
                        className="link"
                        disabled={rows.length === 1}
                        onClick={() => {
                          reorder([...skipped.filter((i) => i !== current.id), current.id])
                          jump(1)
                        }}
                      >
                        {t('跳过', 'Skip')}
                      </button>
                      <Button variant="outline" className="red" onClick={() => decide('fail')}>
                        <X />
                        {t('未通过', 'Fail')}
                      </Button>
                      <Button variant="outline" className="green" onClick={() => decide('pass')}>
                        <Check />
                        {t('通过', 'Pass')}
                      </Button>
                    </>
                  )}
                </div>
              </section>
              <section className="glass proof">
                <div className="row">
                  <h2>{t('原文证据', 'Source evidence')}</h2>
                  <div className="pager">
                    <button
                      aria-label={t('缩小', 'Zoom out')}
                      className="icon"
                      disabled={zoom <= 0.8}
                      onClick={() => scale((z) => z - 0.2)}
                    >
                      <Minus />
                    </button>
                    {Math.round(zoom * 100)}%
                    <button
                      aria-label={t('放大', 'Zoom in')}
                      className="icon"
                      disabled={zoom >= 1.6}
                      onClick={() => scale((z) => z + 0.2)}
                    >
                      <Plus />
                    </button>
                    <button
                      className="icon"
                      aria-label={t('展开原文', 'Expand')}
                      onClick={() => show('proof')}
                    >
                      <ExternalLink />
                    </button>
                  </div>
                </div>
                <Source item={current} zoom={zoom} />
              </section>
            </div>
          )}
        </Switch>
        <button className="link" onClick={() => go(...via)}>
          <ArrowLeft />
          {t('返回', 'Back to ')}
          {navTitle(via[0])}
        </button>
      </div>
    </>
  )

  const setPage = finance && detail === 'annual' ? (
    <SetDetail Choice={Choice} t={t} name={setName} cases={pool} back={() => go('sets')} run={() => newRun()}
      draft={annualDraft} setDraft={setAnnualDraft} Popup={Popup} busy={busy} notify={notify} />
  ) : finance ? (
    <SetLibrary listReturn={setListReturn} t={t} Choice={Choice} Popup={Popup} open={() => go('sets', 'annual')}
      run={() => newRun()} busy={busy} />
  ) : (
    <>
      <Heading
        title={navTitle('sets')}
        hint={t(
          '管理要测的题目。发布版本后，可用同一批题比较不同智能体。',
          'Manage the questions used to compare agents.',
        )}
      >
        <Button onClick={() => show('add')}>
          <Plus />
          {t('添加题目', 'Add case')}
        </Button>
      </Heading>
      <section className="glass content">
        <div className="row">
          <h2>{setName}</h2>
          <span className="pill">{t('草稿', 'Draft')}</span>
        </div>
        <p className="subtle">
          {t('添加一道题，再为它设置判断标准。', 'Add a question and a rule to get started.')}
        </p>
        <Input
          type="search"
          value={query}
          placeholder={t('按编号、主题或问题搜索', 'Search cases')}
          aria-label={t('搜索用例', 'Search cases')}
          onChange={(e) => search(e.target.value)}
        />
        {added
          .filter((c) => (c.id + c.title + c.q).toLowerCase().includes(query.trim().toLowerCase()))
          .map((c, i) => (
            <button
              key={c.id}
              className="entry caseEntry"
              onClick={() => {
                select(c.id)
                show('case')
              }}
            >
              <FileText />
              <small>{c.id}</small>
              <span>
                <b>{c.title}</b>
                <small>{c.q}</small>
              </span>
              <ChevronRight />
            </button>
          ))}
        {!added.some((c) =>
          (c.id + c.title + c.q).toLowerCase().includes(query.trim().toLowerCase()),
        ) && (
          <Empty
            title={query ? t('未找到题目', 'No matches') : t('还没有题目', 'No cases yet')}
            hint={
              query
                ? t('换个关键词试试。', 'Try a different term.')
                : t('先添加一道真实业务中常见的问题。', 'Start with a real business question.')
            }
            cta={query ? t('清空搜索', 'Clear search') : t('添加题目', 'Add case')}
            onClick={() => (query ? search('') : show('add'))}
          />
        )}
      </section>
    </>
  )
  const criteria = finance ? (
    <ScenarioLibrary t={t} cases={pool} extra={extra} detail={detail} navigate={target => go('criteria',target)}
      create={() => show('rule')} drafts={scenarioDrafts} save={saveScenarios} Choice={Choice} Popup={Popup} />
  ) : (
    <>
      <Heading
        title={navTitle('criteria')}
        hint={t(
          '按业务场景定义怎样算通过，以及判断时需要什么证据。',
          'Define what counts as a pass and what evidence is required.',
        )}
      >
        <Button onClick={() => show('add')}>
          <Plus />
          {t('添加题目', 'Add case')}
        </Button>
      </Heading>
      <div className="rulesGrid">
        {added.map((c) => (
          <section className="glass content" key={c.id}>
            <div className="row">
              <BookOpenCheck />
              <small>{t('草稿', 'Draft')}</small>
            </div>
            <h2>{c.title}</h2>
            <p>{c.rule}</p>
            <button
              className="link"
              onClick={() => {
                select(c.id)
                show('case')
              }}
            >
              {t('查看关联样例', 'View example')}
              <ArrowRight />
            </button>
          </section>
        ))}
      </div>
    </>
  )
  useEffect(()=>{
    if(!hub.fromBoard)return
    if(page==='runs'&&!detail){
      const {y,id}=hub.fromBoard
      requestAnimationFrame(()=>{
        window.scrollTo(0,y)
        document.querySelector('[data-run="'+id+'"] button')?.focus({preventScroll:true})
      })
      setHub(h=>({...h,fromBoard:null}))
    }else if(!['analysis','review','runs'].includes(page))setHub(h=>({...h,fromBoard:null}))
  },[page,detail])
  const runsPage = (
    <RunBoard t={t} review={review} go={go} Choice={Choice} hub={hub} setHub={setHub} Popup={Popup} checks={checks}
      trials={trials} busy={busy} runs={runs} create={() => newRun()} version={version}
      checkLabel={checkLabel} openHistory={(kind, index) => { select(index); show(kind) }} />
  )
  const analytics = (
    <>
      <Heading
        title={navTitle('analysis')}
        hint={t(
          '同一套题、同一份资料、相同评分规则。当前只改变智能体版本。',
          'Cases, sources and evaluation criteria stay fixed. Only the agent version changes.',
        )}
      >
        <Button variant="outline" onClick={() => review()}>
          {t('打开复核队列', 'Open queue')}
          <ArrowRight />
        </Button>
      </Heading>
      <div className="column">
        <Switch
          value={detail || 'compare'}
          options={[
            ['compare', t('版本对比', 'Versions')],
            ['failures', t('失败分析', 'Failures')],
            ['cost', t('用量与费用', 'Usage & cost')],
          ]}
          change={(v) => go('analysis', v)}
        >
          <div className="column">
            {detail === 'failures' ? (
              <section className="glass content">
                <h2>
                  {t('未通过', 'Failed')} · {10 + failed.length - 2}
                </h2>
                <p>
                  {t(
                    '其中 2 题在基线版本中曾通过。优先排查这两道退步题。',
                    'Two previously passed on the baseline. Review those first.',
                  )}
                </p>
                {failed.map((c) => (
                  <button className="entry" key={c.id} onClick={() => review('issues', c.id)}>
                    <AlertCircle className="red" />
                    <small>{c.id}</small>
                    <b>{c.title}</b>
                    <ChevronRight />
                  </button>
                ))}
                <small>
                  {t(
                    '其余 8 道持续未通过的题目未在原型中展开。',
                    'Eight persistent failures are omitted in this sample.',
                  )}
                </small>
              </section>
            ) : detail === 'cost' ? (
              <section className="glass content">
                <h2>{t('每次运行的估算用量', 'Estimated usage by run')}</h2>
                <p className="subtle">
                  {t('仅展示示例估算，未接入正式账单。', 'Estimates only. Billing is not connected.')}
                </p>
                {runs.map((r, i) => (
                  <div className="entry" key={i}>
                    <Clock3 />
                    <b>{version(i)}</b>
                    <span>{[154, 169, 183][i]} s</span>
                    <strong>¥ {[12.8, 13.5, 11.2][i].toFixed(2)}</strong>
                  </div>
                ))}
              </section>
            ) : (
              <>
                <section className="glass summary">
                  {stats}
                  <Trend score={score} />
                </section>
                <section className="glass recent">
                  <div className="row">
                    <h2>{t('同条件对比', 'Controlled comparison')}</h2>
                    <button className="link" onClick={() => review('issues')}>
                      {t('检查退步题', 'Inspect regressions')}
                      <ArrowRight />
                    </button>
                  </div>
                  {table(true)}
                </section>
              </>
            )}
          </div>
        </Switch>
      </div>
    </>
  )
  const blank = (
    <section className="glass blank">
      <Empty
        icon={FolderPlus}
        title={t('从第一套评测题开始', 'Start with a test set')}
        hint={t(
          '这个项目还没有评测集。先给它起个名字，再添加题目和通过标准。',
          'Name a test set, then add a question and a rule.',
        )}
        cta={t('创建评测集', 'Create test set')}
        onClick={() => show('suite')}
      />
    </section>
  )
  const stage = () => {
    if (view === 'loading')
      return (
        <section className="glass blank" role="status">
          <LoaderCircle className="spin" />
          {t('正在打开项目…', 'Opening project…')}
        </section>
      )
    if (view === 'error')
      return (
        <section className="glass blank">
          <Empty
            icon={CloudOff}
            title={t('项目暂时无法加载', 'Could not load project')}
            hint={t('这是模拟断线，重试不会丢失当前操作。', 'Simulated outage. Your work is preserved.')}
            cta={t('重试', 'Retry')}
            onClick={() => load('loading')}
          />
        </section>
      )
    if (!finance && page === 'assistants') {
      return (
        <section className="glass blank">
          <Empty icon={Bot} title={t('本项目尚未接入助手', 'No agents connected')}
            hint={t('财报问答项目提供助手接入和试跑示例。', 'Explore the agent demo in the Financial Q&A project.')}
            cta={t('查看财报助手示例', 'View finance demo')}
            onClick={() => { project('fin'); go('assistants') }} />
        </section>
      )
    }
    if (!finance && page !== 'settings') {
      if (!suite) return blank
      if (page !== 'sets' && !(page === 'criteria' && added.length))
        return (
          <section className="glass blank">
            <Empty
              title={suite}
              hint={t(
                '草稿项目 · ' + added.length + ' 道题。接入智能体并发布评测集后才能正式运行。',
                'Draft · ' + added.length + ' cases. Connect an agent and publish the set before running.',
              )}
              cta={t('编辑评测集', 'Edit test set')}
              onClick={() => go('sets')}
            />
          </section>
        )
    }
    if (finance && page === 'calibration') return <Calibration {...{t,Choice,Popup,Empty}} session={calibrationSession} />
    if (finance && page === 'assistants') {
      return <Assistants {...{t, go, detail, hub, setHub, Popup, Choice, notify}} />
    }
    if (finance && page==='review' && detail==='issues') return <Retest {...{t,pool,Choice,Popup,Empty,via,go}} historyState={{runs:retests,addRuns:addRetests,active:retestIndex,activate:activateRetest,decisions:retestDecisions,save:saveRetest}}/>
    if (finance && page==='review' && detail!=='issues') {
      const standard={decisions,notes,records,filter,actions:{decisions:judge,notes:write,records:setRecords,filter:filterBy}}
      return <Review {...{t,go,review,pool,detail,Choice,Popup,Empty,message,standard,batch,setBatch,large,setLarge}}/>
    }
    if(finance && (comparing||fromComparison)) return <Compare {...{t,go,pool,Choice,Popup,Empty,fromComparison,detail}}/>
    if (finance && reporting) return <Report {...{ t, go, diagnosing, pool, decisions, Choice, Popup, review, Empty }} />
    if (finance && trial) return <Trial t={t} Choice={Choice} Popup={Popup} />
    if (finance && creating) {
      return (
        <NewEvaluation config={settingsDemo.saved} t={t} fromSet={returnTo[0] === 'sets'} initial={draft} Choice={Choice} cases={cases} version={version}
          busy={busy} submit={submitCheck} simulate={start}
          back={() => go(...returnTo)} backLabel={returnTo[0] === 'runs' && returnTo[1] ? t('检查结果', 'Check results') : navTitle(returnTo[0])} />
      )
    }
    if (finance && page === 'runs' && detail) {
      if (!activeCheck) return (
        <section className="glass blank">
          <Empty title={t('找不到这次本地检查', 'Local check unavailable')}
            hint={t('检查记录只在当前标签页保留，刷新后会清空。', 'Checks only last until you reload this tab.')}
            cta={t('返回评测运行', 'Back to runs')} onClick={() => go('runs')} />
        </section>
      )
      return <CheckResult key={detail} item={activeCheck} t={t} back={() => go('runs')}
        edit={() => newRun(activeCheck)} />
    }
    return {
      overview,
      sets: setPage,
      criteria,
      runs: runsPage,
      analysis: analytics,
      review: reviewPage,
      settings: <ProjectSettings {...{t,Choice,Popup,Empty,finance,settingsDemo}} />,
    }[page]
  }
  const picked = [...pool, ...added, ...extra].find((c) => c.id === selected)
  function dialog() {
    let title, body
    const action = (text, fn, disabled = false) => (
      <div className="end">
        <Button variant="outline" onClick={close}>
          {t('取消', 'Cancel')}
        </Button>
        <Button disabled={disabled} onClick={fn}>
          {text}
          <ArrowRight />
        </Button>
      </div>
    )
    if (menu) {
      return (
        <Popup title={t('工作空间', 'Workspace')} close={() => setMenu(false)}>
          <div className="menuNav">
            {picker}
            {workspaceNav}
            <nav className="mobileSettings">{navButton(settingsNav)}</nav>
            <button
              className="link"
              onClick={() => {
                setMenu(false)
                show('sources')
              }}
            >
              {t('原型与组件来源', 'Prototype & sources')}
            </button>
          </div>
        </Popup>
      )
    }
    if (!modal) return null
    if (modal === 'regressions') {
      title = t('退步题对照', 'Regressions')
      body = (
        <>
          <p>{dataset()} · v3 · {t('基线通过 → 版本 B 未通过', 'Baseline passed → Version B failed')}</p>
          {pool.slice(6).map((c) => (
            <button className="regressionItem" key={c.id} onClick={() => {
              close()
              review('issues', c.id)
            }}>
              <span className="row"><b>{c.id} · {c.title}</b><ChevronRight /></span>
              <span>{c.q}</span>
              <span className="red">{version(0)} · {c.ans}</span>
              <span className="green">{t('原文', 'Source')} · {c.ev}</span>
            </button>
          ))}
        </>
      )
    } else if (modal === 'search') {
      title = t('搜索工作空间', 'Search workspace')
      const items = [
        ...headings.map(([id, n]) => [n, () => goPage(id)]),
        ...(finance
          ? pool.map((c) => [
              c.id + ' · ' + c.title,
              () => {
                select(c.id)
                show('case')
              },
            ])
          : []),
      ]
      const term = query.toLowerCase().trim()
      const aliases = {
        calibration: '评分器与专家校准 专家盲评 规则 留出验证 expert reviewer blind',
        retest: '回归 重测 regression re-test',
        comparison: '版本对比 版本对照 对比版本 结果分析 comparison results',
        analysis: '结果分析 评测结果 results analytics',
      }
      const list = items.filter(([name], index) => {
        if (index >= nav.length) return name.toLowerCase().includes(term)
        const [id, zh, en] = nav[index]
        if (term === '复核与复测') return id === 'review' || id === 'retest'
        const group = groups.find(([, , entries]) => entries.includes(nav[index]))
        return [zh, en, aliases[id], group?.[0], group?.[1]].some(text => text?.toLowerCase().includes(term))
      })
      body = (
        <>
          <Input
            aria-label={title}
            type="search"
            value={query}
            placeholder={t('输入模块名称或题号，例如 FIN-04', 'Search pages or a case ID')}
            onChange={(e) => search(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.nativeEvent.isComposing && list.length) {
                close()
                list[0][1]()
              }
            }}
          />
          <div className="results">
            {list.map(([label, fn]) => (
              <button
                key={label}
                onClick={() => {
                  close()
                  fn()
                }}
              >
                {label}
                <ChevronRight />
              </button>
            ))}
            {!list.length && (
              <p>{t('没有匹配项，试试题号或模块名。', 'No matches. Try a case ID or page name.')}</p>
            )}
          </div>
        </>
      )
    } else if (modal === 'proof' && current) {
      title = t('原文证据', 'Source evidence')
      body = <Source item={current} zoom={1} />
    } else if (modal === 'case' && picked) {
      title = picked.id + ' · ' + picked.title
      body = (
        <>
          <p>{picked.q}</p>
          <div className="rule">
            <Scale />
            {picked.rule}
          </div>
          {picked.ev && (
            <>
              <h3>{t('参考依据', 'Reference')}</h3>
              <p>{picked.ev}</p>
            </>
          )}
          {picked.page && (
            <Button
              onClick={() => {
                close()
                review(failed.includes(picked) ? 'issues' : decisions[picked.id] ? 'closed' : '', picked.id)
              }}
            >
              {t('打开复核记录', 'Open review')}
              <ArrowRight />
            </Button>
          )}
        </>
      )
    } else if (['add', 'rule', 'suite'].includes(modal)) {
      title =
        modal === 'add'
          ? t('添加题目', 'Add case')
          : modal === 'rule'
            ? t('新增场景', 'New scenario')
            : t('创建评测集', 'Create test set')
      body = (
        <Draft
          type={modal}
          onSave={(c) => {
            if (modal === 'suite') setSuite(c)
            else if (modal === 'rule') extend([...extra, { ...c, id: 'SC-' + (extra.length + 1) }])
            else add([...added, { ...c, id: 'Q-' + (added.length + 1) }])
            close()
            if (modal === 'rule') go('criteria', 'edit-SC-' + (extra.length + 1))
            else go('sets')
            message('已保存到本次预览', 'Saved in this preview')
          }}
        />
      )
    } else if (modal === 'run') {
      const [yes, no, wait, reg] = runs[selected]
      title = 'FIN-0' + (24 - selected) + ' · ' + version(selected)
      body = (
        <>
          <p>
            {dataset()} v3 · {t('财报助手', 'Finance assistant')}
          </p>
          <dl>
            {[
              [t('通过', 'Passed'), yes],
              [t('失败', 'Failed'), no],
              [t('待复核', 'Pending'), wait],
              [t('相较基线退步', 'Regressions'), reg || '—'],
            ].map(([key, n]) => (
              <div className="row" key={key}>
                <dt>{key}</dt>
                <dd>{n}</dd>
              </div>
            ))}
          </dl>
          <Button
            onClick={() => {
              close()
              go('analysis', 'compare')
            }}
          >
            {t('版本比较', 'Compare versions')}
            <ArrowRight />
          </Button>
        </>
      )
    } else if (modal === 'trial') {
      const r = trials[selected]
      title = r.id + ' · ' + version(r.v)
      body = (
        <>
          <h3>{r.goal}</h3>
          <p>{pool[r.question].q}</p>
          {!selected && busy ? (
            <div className="rule">
              <LoaderCircle className="spin" />
              {t('读取资料中…', 'Reading source…')}
            </div>
          ) : (
            <>
              <div className="rule">{pool[r.question].ans}</div>
              <p>
                {t('待核对', 'Check against source')} · {pool[r.question].ev}
              </p>
            </>
          )}
        </>
      )
    } else if (modal === 'retest' && current) {
      title = current.id + ' · ' + t('问题复测', 'Retest')
      body = resolved[current.id] ? (
        <>
          <p>
            {t(
              '版本 C · 复测通过。原始记录保持不变。',
              'Version C passed. Original results are unchanged.',
            )}
          </p>
          <div className="rule">{current.ev}</div>
        </>
      ) : (
        <>
          <p>
            {t(
              '使用修复后的版本 C 在原题、原资料和原规则下复测。',
              'Retest version C on the same case with the same evidence and rules.',
            )}
          </p>
          <div className="rule">{current.rule}</div>
          {action(t('模拟复测', 'Simulate retest'), () => resolve({ ...resolved, [current.id]: true }))}
        </>
      )
    } else if (modal === 'sources') {
      title = t('原型与组件来源', 'Prototype & sources')
      body = (
        <>
          <p>
            {t(
              '当前项目使用示例数据。操作只在本次预览内有效，刷新后重置。',
              'Changes in this sample are kept in memory until you reload.',
            )}
          </p>
          <div className="results">
            {[
              [
                'shadcn/ui · ' + t('示例题与运行表格', 'Run table'),
                'https://ui.shadcn.com/docs/components/radix/table',
              ],
              [
                'shadcn/ui · ' + t('分析与复核标签页', 'Analysis & review tabs'),
                'https://ui.shadcn.com/docs/components/radix/tabs',
              ],
              ['shadcn/ui · Button, Input, Progress', 'https://ui.shadcn.com/docs/components/radix/button'],
              [
                'Radix UI · Dialog, Dropdown Menu',
                'https://www.radix-ui.com/primitives/docs/components/dialog',
              ],
              [
                'HeroUI · ' + t('表格状态参考', 'Table reference'),
                'https://heroui.com/en/docs/react/components/table',
              ],
              ['Lucide · ' + t('图标', 'Icons'), 'https://lucide.dev/'],
              [t('组件与接口设计说明', 'Design notes and API map'), 'README.md'],
              [t('全部接口归属', 'All API routes'), 'api-map.md'],
            ].map(([n, href]) => (
              <a key={href} href={href} target="_blank" rel="noreferrer">
                {n}
                <ExternalLink />
              </a>
            ))}
          </div>
          <div className="actions">
            <Button
              variant="outline"
              onClick={() => {
                close()
                load('error')
              }}
            >
              {t('模拟断线', 'Simulate outage')}
            </Button>
            <Button variant="outline" onClick={() => switchProject('blank')}>
              {t('体验空项目', 'Try empty project')}
            </Button>
          </div>
        </>
      )
    }
    return (
      <Popup key={modal} title={title} close={close} wide={modal === 'proof'}>
        {body}
      </Popup>
    )
  }
  return (
    <div className={'app ' + (compact ? 'compact ' : '') + 'at-' + page}>
      <div className="landscape" aria-hidden="true">
        <Branch />
        <Branch />
      </div>
      <aside className="glass sidebar">{side}</aside>
      <main>
        <header className={stickyNav ? (pinned ? 'stickyBar pinned' : 'stickyBar') : undefined}>
          <button aria-label={t('菜单', 'Menu')} className="icon menuToggle" onClick={() => setMenu(true)}>
            <PanelLeft />
          </button>
          <button
            aria-label={t('切换侧栏', 'Toggle sidebar')}
            className="icon collapse"
            onClick={() => collapse(!compact)}
          >
            {compact ? <PanelLeft /> : <PanelLeftClose />}
          </button>
          <div className="crumbs">
            <span>{page === 'overview' ? t('工作空间', 'Workspace') : projectName}</span>
            <i>/</i>
            {creating && <><button onClick={() => go('overview')}>{navTitle('overview')}</button><i>/</i></>}
            {trial && <><button onClick={() => go('runs')}>{navTitle('runs')}</button><i>/</i></>}
            {diagnosing && <><button onClick={()=>go('analysis',fromComparison?'compare':'report')}>{fromComparison?t('版本比较','Compare versions'):t('评测报告','Report')}</button><i>/</i></>}
            <b>{comparing ? t('版本比较','Version comparison') : diagnosing ? t('问题诊断', 'Diagnosis') : reporting ? t('评测报告','Evaluation report') : trial ? t('单题试跑', 'Single trial') : creating ? t('新建评测', 'New evaluation') : navTitle(retesting?'retest':page)}</b>
            {finance && page === 'review' && (
              <>
                <i>/</i>
                <span>{batchActive?t('大批量模拟','Bulk demo'):'FIN-024 · B'}</span>
              </>
            )}
          </div>
          <div className="tools">
            <button className="sample" onClick={() => show('sources')}>
              {t('示例数据', 'Sample data')}
            </button>
            <button
              className="icon"
              title={t('搜索 Ctrl + K', 'Search Ctrl + K')}
              aria-label={t('搜索', 'Search')}
              onClick={() => {
                search('')
                show('search')
              }}
            >
              <Search />
            </button>
            <button
              className="locale"
              aria-label={t('Switch to English', '切换中文')}
              onClick={changeLanguage}
            >
              <Globe2 />
              {en ? '中文' : 'EN'}
            </button>
            <button
              className="avatar"
              aria-label={t('项目设置', 'Project settings')}
              onClick={() => go('settings')}
            >
              F
            </button>
          </div>
        </header>
        {hub.fromBoard&&trial&&<button className="back1 trialBack7" onClick={()=>go('runs')}><ArrowLeft/>{t('返回评测运行','Back to runs')}</button>}
        {hub.fromBoard&&['analysis','review'].includes(page)&&<button className="back1 boardBack" onClick={()=>go('runs')}><ArrowLeft/>{t('返回评测运行','Back to runs')} · {hub.fromBoard.id}</button>}
        {overviewContext.away&&<button className="back1" onClick={()=>go('overview')}><ArrowLeft/>{t('返回项目总览','Back to overview')} · FIN-024</button>}
        <div className="view" key={page + pid}>
          {stage()}
        </div>
      </main>
      {dialog()}
      {toast && (
        <div role="status" className="toast">
          {toast}
        </div>
      )}
    </div>
  )
}
function Source({ item, zoom }) {
  return (
    <div className="paperScroll">
      <article className="paper" style={{ fontSize: zoom + 'em' }}>
        <div className="row">
          <em>{t('2024 年度报告', 'Annual report 2024')}</em>
          <span>{item.page}</span>
        </div>
        <h2>{item.id === 'FIN-04' ? t('合并营业收入', 'Consolidated revenue') : item.title}</h2>
        <p>
          <mark>{item.ev}</mark>
        </p>
        {item.id === 'FIN-04' ? (
          <table>
            <thead>
              <tr>
                <th>{t('单位：百万元', 'CNY millions')}</th>
                <th>2024</th>
                <th>2023</th>
              </tr>
            </thead>
            <tbody>
              {[
                [t('母公司收入', 'Parent company'), '12,840', '11,978'],
                [t('子公司收入', 'Subsidiaries'), '4,732', '4,361'],
                [t('内部抵销', 'Eliminations'), '(326)', '(297)'],
                [t('合并营业收入', 'Consolidated revenue'), '17,246', '16,042'],
              ].map((row) => (
                <tr key={row[0]}>
                  {row.map((x) => (
                    <td key={x}>{x}</td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        ) : (
          <p>
            {t('相关问题', 'Question')} · {item.q}
          </p>
        )}
        <small>{t('示例资料 · 节选', 'Example document · Excerpt')}</small>
      </article>
    </div>
  )
}
function Draft({ type, onSave }) {
  const [title, a] = state(''),
    [q, b] = state(''),
    [rule, c] = state('')
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault()
        onSave(type === 'suite' ? title.trim() : { title: title.trim(), q: q.trim(), rule: rule.trim() })
      }}
    >
      <label>
        {t('名称', 'Name')}
        <Input required maxLength={60} value={title} onChange={(e) => a(e.target.value)} />
      </label>
      {type !== 'suite' && (
        <>
          <label>
            {t('业务问题', 'Question')}
            <Input required value={q} onChange={(e) => b(e.target.value)} />
          </label>
          <label>
            {t('通过标准', 'Pass criteria')}
            <textarea required value={rule} onChange={(e) => c(e.target.value)} />
          </label>
        </>
      )}
      <Button disabled={!title.trim() || (type !== 'suite' && (!q.trim() || !rule.trim()))}>
        {t('保存草稿', 'Save draft')}
      </Button>
    </form>
  )
}
function Branch() {
  return (
    <svg viewBox="0 0 250 300">
      <path d="M0 300Q95 90 243 32" fill="none" stroke="currentColor" strokeWidth="3" />
      {[
        [35, 227, -25],
        [52, 200, 67],
        [88, 155, -15],
        [105, 132, 65],
        [138, 103, 2],
        [161, 86, 72],
        [184, 69, 8],
        [199, 57, 72],
        [234, 36, 36],
      ].map(([x, y, a], i) => (
        <ellipse
          key={i}
          cx={x}
          cy={y - 32}
          rx={i < 4 ? 26 : 19}
          ry="35"
          transform={'rotate(' + a + ' ' + x + ' ' + y + ')'}
          fill="currentColor"
        />
      ))}
    </svg>
  )
}
createRoot(document.querySelector('#root')).render(<App />)
