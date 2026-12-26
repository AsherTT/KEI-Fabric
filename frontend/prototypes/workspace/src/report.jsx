// P09 · combined report prototype
import { Diagnosis } from './diagnosis'
import { Visual } from './report-visual'
import React, { useState, useRef, useEffect } from 'react'
import { Button } from './button'
import { Input } from './input'
import { Table, TableHeader, TableRow, TableCell, TableHead, TableBody } from './table'
import {
  Pagination,
  PaginationContent,
  PaginationItem,
  PaginationNext,
  PaginationPrevious,
} from './pagination'
import { useLiquidSwitch } from './liquid-switch'
import {
  GitCompareArrows,
  RotateCcw,
  LayoutGrid,
  List,
  CircleCheck,
  CircleX,
  Clock3,
  ArrowDownRight,
  ChevronRight,
  ChevronLeft,
  ChevronDown,
  Search,
  BookOpen,
  ArrowRight,
  ScanSearch,
  ReceiptText,
  GitBranch,
  FileCheck2,
  Timer,
  TriangleAlert,
  Check,
  FileSearch,
} from 'lucide-react'

const param = new URLSearchParams(location.search)
// Filters 1–3 are outcomes, 4 selects regressions, 5 selects decided cases.
const matchesStatus = (r, i) => !i || (i === 5 && r.status !== 'wait') || (i === 4 && r.reg) || kinds[i - 1] === r.status
const kinds = ['pass', 'fail', 'wait']
const symbols = [CircleCheck, CircleX, Clock3]
const pct = (n, total = 120) => ((n * 100) / total).toFixed(1) + '%'
const pad = (n) => String(n).padStart(2, '0')
const tally = (rows) => kinds.map((k) => rows.filter((r) => r.status === k).length)
const number = (x) => +x.id.slice(4)
// Eight original questions, plus 28 synthetic statements with four checks each.
const facts = [
  ['营业收入', 'Revenue', 17246],
  ['营业成本', 'Cost of sales', 10400],
  ['销售费用', 'Selling expenses', 528],
  ['管理费用', 'Administrative expenses', 790],
  ['研发费用', 'R&D expenses', 820],
  ['财务费用', 'Finance expenses', 136],
  ['营业利润', 'Operating profit', 2950],
  ['净利润', 'Net profit', 2300],
  ['货币资金', 'Cash', 6400],
  ['应收账款', 'Receivables', 3140],
  ['其他应收款', 'Other receivables', 502],
  ['存货', 'Inventory', 3190],
  ['流动资产', 'Current assets', 14500],
  ['固定资产', 'Fixed assets', 6350],
  ['长期投资', 'Long-term investments', 1800],
  ['无形资产', 'Intangible assets', 950],
  ['资产总额', 'Total assets', 27600],
  ['短期借款', 'Short-term loans', 1080],
  ['应付账款', 'Payables', 2060],
  ['其他应付款', 'Other payables', 308],
  ['流动负债', 'Current liabilities', 7120],
  ['长期借款', 'Long-term loans', 2950],
  ['负债合计', 'Total liabilities', 11700],
  ['股本', 'Share capital', 4500],
  ['资本公积', 'Capital reserve', 5080],
  ['未分配利润', 'Retained earnings', 5410],
  ['投资收益', 'Investment income', 270],
  ['利息收入', 'Interest income', 168],
]
export function buildCases(t, pool, decisions, groups) {
  const out = []
  let seq = 0
  const originals = [0, 0, 1, 3, 2, 2, 1, 0]
  const repeat = [14, 22, 40, 57, 66, 77, 92, 115]
  for (let i = 1; i <= 120; i++) {
    const id = 'FIN-' + pad(i),
      at = pool.findIndex((x) => x.id === id)
    if (at !== -1) {
      const base = pool[at],
        reg = at >= 6,
        status = reg ? 'fail' : decisions[id] || 'wait'
      const notes = [
        t('回答只提到母公司，原文还包含子公司。', 'The answer leaves out subsidiaries.'),
        t('原文单位为百万元，回答用了万元。', 'The unit differs from the source.'),
        t('回答与原文期间一致，请核对。', 'Check the matched reporting period.'),
        t('核对页码与附注编号是否一致。', 'Check the page and note number.'),
        t('核对百分点的计算与表达。', 'Verify the percentage point change.'),
        t('原文净额为负，回答为正。', 'The sign differs from the source.'),
        t('原文按签收确认，回答按发货确认。', 'The policy requires receipt, not shipment.'),
        t('原文已抵销内部交易，回答称未抵销。', 'The answer misses the elimination of internal sales.'),
      ]
      out.push({
        ...base,
        status,
        reg,
        group: originals[at],
        note: decisions[id] ? t('本次人工复核已完成。', 'Reviewed in this session.') : notes[at],
        original: true,
      })
      continue
    }
    const g = seq % 4,
      idx = Math.floor(seq++ / 4),
      [zh, en, value] = facts[idx],
      label = t(zh, en),
      page = 62 + idx
    const bad = repeat.includes(i),
      status = bad ? 'fail' : 'pass'
    const expected = [
      t('集团合并口径', 'Consolidated group'),
      '2024',
      value.toLocaleString('en-US'),
      String(page),
    ]
    const other = [
      t('仅母公司', 'Parent only'),
      '2023',
      (value + 100).toLocaleString('en-US'),
      String(page + 1),
    ]
    const phrase = (a) =>
      [
        a[0],
        a[1] + t(' 年', ''),
        a[2] + t(' 百万元', ' million CNY'),
        t('第 ' + a[3] + ' 页', 'Page ' + a[3]),
      ][g]
    const q = t(
      [zh + '采用什么报表口径？', zh + '对应哪一年？', zh + '的金额是多少？', zh + '在哪一页列示？'][g],
      [
        'What is the reporting scope?',
        'Which year is shown?',
        'What amount is shown?',
        'Which page is the source?',
      ][g] +
        ' · ' +
        en,
    )
    out.push({
      id,
      status,
      group: g,
      title: label + ' · ' + groups[g],
      q,
      ans: phrase(bad ? other : expected),
      page,
      ev:
        t('集团合并报表 · 2024 年 · ', 'Group accounts · 2024 · ') +
        label +
        ' ' +
        value.toLocaleString('en-US') +
        t(' 百万元', ' million CNY'),
      rule: [
        t('核对合并口径。', 'Verify the scope.'),
        t('核对报告年度。', 'Verify the reporting year.'),
        t('核对金额和单位。', 'Verify amount and units.'),
        t('核对原文页码。', 'Verify the source page.'),
      ][g],
      note: bad
        ? t('原文为', 'Expected ') +
          phrase(expected) +
          t('，回答为', ', got ') +
          phrase(other) +
          t('。', '.')
        : t('回答与原文一致。', 'The answer matches the source.'),
    })
  }
  return out
}
function Seg({ items, value, set, label }) {
  const ref = useLiquidSwitch(value)
  return (
    <div className="nSeg liquidSwitch" role="group" ref={ref} aria-label={label}>
      {items.map((item, i) => (
        <button key={i} aria-pressed={value === i} onClick={() => set(i)}>
          {item}
        </button>
      ))}
    </div>
  )
}
function Badge({ d, r }) {
  const j = kinds.indexOf(r.status),
    I = symbols[j]
  return (
    <span className={'nBadge n' + r.status}>
      <I />
      {d.labels[j]}
    </span>
  )
}
function Summary({ d }) {
  const { t, groups, rows, count, inspect, list, basis } = d
  const cases=basis.decided?basis.done:rows
  const figure={...d,rows:cases,count:tally(cases),list:(i,g)=>list(!i&&basis.decided?5:i,g)}
  return (
    <div className="nOverview">
      <Visual d={figure} Seg={Seg} />
      <section className="glass nPanel nPriority">
        <div className="nRow">
          <h2>{t('优先核对', 'Priority checks')}</h2>
          <button className="nLink" onClick={() => list(2)}>
            {t('全部未通过', 'All failures')}
            <ChevronRight />
          </button>
        </div>
        <p>
          {t('有 2 题在基线版本通过，本次未通过。', 'Two cases passed on the baseline but failed here.')}
        </p>
        {rows
          .filter((r) => r.reg)
          .map((r) => (
            <button className="nRisk" key={r.id} onClick={() => inspect(r)}>
              <i>
                <ArrowDownRight />
              </i>
              <span>
                <b>
                  {r.title}
                  <small>{r.id}</small>
                </b>
                <span>{r.note}</span>
                {r.id==='FIN-32'&&<small className="gap9">{t('缺重排和生成回执 · 仍计未通过','Trace incomplete · Counted as failed')}</small>}
              </span>
              <ChevronRight />
            </button>
          ))}
        <div className="reportTasks"><button className="nQueue" onClick={() => list(3)}>
          <Clock3 />
          {t(count[2] + ' 题待人工复核', count[2] + ' awaiting review')}
          <ArrowRight />
        </button>
        <button className="reportRetest" onClick={()=>d.review('issues')}><RotateCcw/>{t('问题复测','Retest')}<ArrowRight/></button></div>
      </section>
      <section className="glass nPanel nBreakdown">
        <div className="nRow">
          <h2>{t('各类题目表现', 'Results by topic')}</h2>
          <button className="nLink allCases9" onClick={() => figure.list(0)}>
            {basis.decided?t('查看已判 '+cases.length+' 题',cases.length+' decided cases'):t('查看全部 120 题', 'All 120 cases')}
            <ArrowRight />
          </button>
        </div>
        <div className="nGroups">
          {groups.map((g, j) => {
            const set = cases.filter((r) => r.group === j),
              ct = tally(set)
            return (
              <button key={j} onClick={() => figure.list(0, j)}>
                <b>
                  {g}
                  <ChevronRight />
                </b>
                <strong>{pct(ct[0], set.length)}</strong>
                <div className="nStrip">
                  {ct.map((n, i) =>
                    n > 0 ? <i className={'n' + kinds[i]} key={i} style={{ flex: n }} /> : null,
                  )}
                </div>
                <small>
                  {ct[0]} / {set.length} {t('通过', 'passed')} · {ct[1]} {t('未通过', 'failed')}{!basis.decided&&<> · {ct[2]} {t('待复核','pending')}</>}
                </small>
              </button>
            )
          })}
        </div>
      </section>
    </div>
  )
}
function Action({ d, r }) {
  const { t } = d
  return (
    <Button
      className="caseOpen"
      variant={r.status === 'pass' ? 'outline' : 'primary'}
      onClick={() => d.inspect(r)}
    >
      {r.status === 'wait' ? <FileCheck2 /> : <ScanSearch />}
      {r.status === 'fail'
        ? t('定位问题', 'Inspect failure')
        : r.status === 'wait'
          ? t('核对依据', 'Check evidence')
          : t('查看证据', 'View evidence')}
      <ArrowRight />
    </Button>
  )
}
function CaseMap({ d }) {
  const { t, rows, labels, selected, pick, filter, apply, count } = d
  const cells = useRef(null)
  const match = (r) => d.matches.includes(r)
  function move(e, j) {
    const columns = getComputedStyle(cells.current).gridTemplateColumns.split(' ').length
    const delta = { ArrowLeft: -1, ArrowRight: 1, ArrowDown: columns, ArrowUp: -columns }[e.key]
    if (!delta) return
    e.preventDefault()
    let k = j + delta
    while (rows[k] && !match(rows[k])) k += delta
    if (!rows[k]) {
      const sorted = rows.filter(match)
      k = rows.indexOf(
        sorted[(sorted.indexOf(rows[j]) + (delta > 0 ? 1 : -1) + sorted.length) % sorted.length],
      )
    }
    pick(rows[k].id)
    cells.current.children[k].focus()
  }
  return (
    <div className="nMatrix">
      <section className="glass nPanel nBoard">
        <div className="nRow gridHeader9">
          <h2>{t('逐题分布', 'Case map')}</h2>
          <small>
            {t('当前', 'Showing')} {d.matches.length} / 120
          </small>
        </div>
        <div
          className="nGrid"
          ref={cells}
          role="group"
          aria-label={t('按题号查看', 'Browse by case number')}
        >
          {rows.map((r, i) => (
            <button
              disabled={!match(r)}
              key={r.id}
              title={r.id + ' · ' + r.title + ' · ' + labels[kinds.indexOf(r.status)]}
              aria-label={r.id + ' · ' + r.title + ' · ' + labels[kinds.indexOf(r.status)]}
              className={'nCell n' + r.status + (match(r) ? '' : ' dim') + (r.reg ? ' reg' : '')}
              aria-pressed={r.id === selected.id}
              tabIndex={r.id === selected.id ? 0 : -1}
              onKeyDown={(e) => move(e, i)}
              onClick={() => {
                pick(r.id)
                if (innerWidth <= 900)
                  document.querySelector('.nCaseSide').scrollIntoView({ block: 'nearest' })
              }}
            >
              {pad(i + 1)}
            </button>
          ))}
        </div>
        <div className="nLegend">
          {labels.map((x, j) => (
            <span key={j}>
              <i className={'n' + kinds[j]} />
              {x}
            </span>
          ))}
          <span>
            <i />
            {t('较基线退步', 'Regression')}
          </span>
        </div>
      </section>
      <section className="glass nPanel nCaseSide">
        <div className="nRow">
          <small>
            {selected.id}　/　{d.groups[selected.group]}
          </small>
          <Badge d={d} r={selected} />
        </div>
        <div className="nReveal" key={selected.id}>
          <h2>{selected.q}</h2>
          <div className="nReply">
            <small>{t('助手回答', 'Agent answer')}</small>
            <p>{selected.ans}</p>
          </div>
          <div className="nExcerpt">
            <small>
              <BookOpen />
              {t('原文', 'Source')} · {t('第 ' + selected.page + ' 页', 'p.' + selected.page)}
            </small>
            <p>{selected.ev}</p>
          </div>
          <div className="nCriterion">
            <small>
              <FileCheck2 />
              {t('判定规则', 'Rule')}
            </small>
            <p>{selected.rule}</p>
          </div>
          <div className={'nReason n' + selected.status}>
            <b>
              {selected.reg ? (
                <>
                  <ArrowDownRight />
                  {t('基线通过，本次未通过', 'Previously passed')}
                </>
              ) : (
                d.labels[kinds.indexOf(selected.status)]
              )}
            </b>
            <p>{selected.note}</p>
          </div>
        </div>
        <div className="nRow nStep">
          <div>
            <button aria-label={t('上一题', 'Previous case')} onClick={() => d.step(-1)}>
              <ChevronLeft />
            </button>
            <button aria-label={t('下一题', 'Next case')} onClick={() => d.step(1)}>
              <ChevronRight />
            </button>
          </div>
          <Action d={d} r={selected} />
        </div>
      </section>
    </div>
  )
}

function rank(x) {
  return x.reg ? 0 : x.status === 'fail' ? 1 : x.status === 'wait' ? 2 : 3
}
function ordered(rows) {
  return [...rows].sort((a, b) => rank(a) - rank(b) || number(a) - number(b))
}

function Results({ d }) {
  const {
    t,
    query,
    search,
    filter,
    apply,
    group,
    setGroup,
    page,
    setPage,
    expand,
    groups,
    labels,
    count,
    Choice,
    mode,
    setMode,
    matches,
  } = d
  const flip = () => {
    setPage(0)
    expand('')
  }
  return (
    <div className="nLedger">
      {filter===5&&<div className="basisFilter9">
       <b>{t('仅已判题目','Decided cases only')} · {d.basis.done.length} / {d.rows.length}</b>
       <button className="nLink" onClick={()=>{apply(0);flip()}}>{t('包括待复核','Include pending')}<ChevronRight/></button>
      </div>}
      <div className="nRow tools9">
        <div className="nList nTool9">
          <div className="nListTools">
            <Seg
              label={t('题目结果', 'Status')}
              items={[
                filter===5?t('已判 ','Decided ')+d.basis.done.length:t('全部', 'All') + ' 120',
                ...labels.map((x, i) => x + ' ' + count[i]),
                t('退步 2', 'Regressed 2'),
              ].map((text, i) => (
                <>
                  <span className="full9">{text}</span>
                  <span className="mini9">{[filter===5?t('已判','Decided'):t('全部', 'All'), ...labels, t('退步', 'Regressed')][i]}</span>
                </>
              ))}
              value={filter===5?0:filter}
              set={(i) => {
                if (filter === 5 && i === 0) return
                apply(i)
                flip(0)
              }}
            />
            <div className="nFilters">
              <label>
                <Search />
                <Input
                  type="search"
                  aria-label={t('搜索题目', 'Search cases')}
                  placeholder={t('题号或关键词', 'ID or keyword')}
                  value={query}
                  onChange={(e) => {
                    search(e.target.value)
                    setPage(0)
                    expand('')
                  }}
                />
              </label>
              <Choice
                label={t('题目分类', 'Topic')}
                value={group}
                modal={false}
                onChange={(i) => {
                  setGroup(i)
                  flip(0)
                }}
                items={[[-1, t('全部分类', 'All topics')], ...groups.map((x, i) => [i, x])]}
                align="end"
              />
            </div>
          </div>
        </div>
        <div className="mode9">
          <Seg
            label={t('逐题视图', 'View')}
            items={[
              <>
                <LayoutGrid />
                {t('分布', 'Map')}
              </>,
              <>
                <List />
                {t('列表', 'List')}
              </>,
            ]}
            value={mode}
            set={setMode}
          />
        </div>
      </div>
      <div className="nReveal" key={mode}>
        {!matches.length ? (
          <section className="glass nNone">
            <FileSearch />
            <b>{t('没有匹配的题目', 'No matching cases')}</b>
            <Button variant="outline" onClick={() => d.reset(0)}>
              {t('清除筛选', 'Reset filters')}
            </Button>
          </section>
        ) : mode === 0 ? (
          <CaseMap d={d} />
        ) : (
          <CaseList d={d} />
        )}
      </div>
    </div>
  )
}
function CaseList({ d }) {
  const { t, groups, page, setPage, expanded, expand, pick, matches } = d
  const per = 6,
    pages = Math.ceil(matches.length / per),
    at = Math.max(0, Math.min(page, pages - 1)),
    start = per * at
  const flip = (i) => {
    setPage(i)
    pick(matches[i * per].id)
    expand('')
    if (innerWidth < 700) document.querySelector('.tools9')?.scrollIntoView({ block: 'start' })
  }
  return (
    <section className="nPanel nList glass">
      <Table className="nTable">
        <TableHeader>
          <TableRow>
            {[
              t('题号', 'ID'),
              t('题目', 'Question'),
              t('分类', 'Topic'),
              t('结果', 'Result'),
              t('基线对照', 'Baseline'),
              t('详情', 'Detail'),
            ].map((x) => (
              <TableHead key={x}>{x}</TableHead>
            ))}
          </TableRow>
        </TableHeader>
        <TableBody>
          {matches.slice(start, start + per).map((r) => {
            const open = expanded === r.id
            const toggle = () => {
              pick(r.id)
              expand(open ? '' : r.id)
            }
            return (
              <React.Fragment key={r.id}>
                <TableRow className={'nTr' + (open ? ' open' : '')} onClick={toggle}>
                  <TableCell>{r.id}</TableCell>
                  <TableCell>
                    <button aria-expanded={open}>{r.q}</button>
                  </TableCell>
                  <TableCell>{groups[r.group]}</TableCell>
                  <TableCell>
                    <Badge d={d} r={r} />
                  </TableCell>
                  <TableCell>
                    {r.reg ? (
                      <b className="nReg">
                        <ArrowDownRight />
                        {t('退步', 'Regressed')}
                      </b>
                    ) : r.status === 'wait' ? (
                      t('待确认', 'Pending')
                    ) : r.status === 'fail' && !r.original ? (
                      t('持续未通过', 'Still failing')
                    ) : (
                      '—'
                    )}
                  </TableCell>
                  <TableCell>{open ? <ChevronDown /> : <ChevronRight />}</TableCell>
                </TableRow>
                {open && (
                  <TableRow className="nExpanded">
                    <TableCell colSpan={6}>
                      <div className="nReveal nCompare">
                        <div>
                          <small>{t('助手回答', 'Answer')}</small>
                          <p>{r.ans}</p>
                        </div>
                        <div>
                          <small>{t('原文 · 第 ' + r.page + ' 页', 'Source · p.' + r.page)}</small>
                          <p>{r.ev}</p>
                        </div>
                        <Action d={d} r={r} />
                      </div>
                    </TableCell>
                  </TableRow>
                )}
              </React.Fragment>
            )
          })}
        </TableBody>
      </Table>
      <div className="nRow nPager">
        <small>
          {start + 1}–{Math.min(start + per, matches.length)} / {matches.length} {t('题', 'cases')}
        </small>
        <Pagination aria-label={t('翻页', 'Pagination')}>
          <PaginationContent>
            <PaginationItem>
              <PaginationPrevious
                aria-label={t('上一页', 'Previous page')}
                disabled={!at}
                onClick={() => flip(at - 1)}
              />
            </PaginationItem>
            <PaginationItem>
              {at + 1} / {pages}
            </PaginationItem>
            <PaginationItem>
              <PaginationNext
                aria-label={t('下一页', 'Next page')}
                disabled={at === pages - 1}
                onClick={() => flip(at + 1)}
              />
            </PaginationItem>
          </PaginationContent>
        </Pagination>
      </div>
    </section>
  )
}
function Evidence({ d }) {
  const { selected: r, t, groups } = d
  const missing = r.id === 'FIN-32',
    withTrace = r.id === 'FIN-08'
  const fail = r.status === 'fail'
  return (
    <div className="nEvidence">
      <div className="nRow">
        <small>
          FIN-024　/　{r.id}　/　{t('第 1 次尝试', 'Attempt 1')}
        </small>
        <Badge d={d} r={r} />
      </div>
      <h2>{r.q}</h2>
      <div className="nCompare">
        <div>
          <small>{t('财报助手 · 版本 B', 'Finance assistant · B')}</small>
          <p>{r.ans}</p>
        </div>
        <div>
          <small>{t('年度报告 · 第 ' + r.page + ' 页', 'Annual report · p.' + r.page)}</small>
          <p>{r.ev}</p>
        </div>
      </div>
      <section>
        <h3>
          {groups[r.group]} · {r.rule}
        </h3>
        <p>{r.note}</p>
      </section>
      {fail && (
        <section className="nTrace">
          <h3>
            <GitBranch />
            {t('执行证据', 'Execution evidence')}
          </h3>
          {withTrace ? (
            <>
              <div className="nNodes">
                {[t('检索', 'Retrieval'), t('重排', 'Reranking'), t('生成回答', 'Generation')].map(
                  (s, i) => (
                    <React.Fragment key={i}>
                      {i > 0 && <ArrowRight />}
                      <div className={i === 2 ? 'flag' : ''}>
                        <b>{s}</b>
                        <small>
                          {i === 2 ? t('输出“发货日”', 'Output: shipment') : t('第 53 页', 'p.53')}
                        </small>
                      </div>
                    </React.Fragment>
                  ),
                )}
              </div>
              <p>
                {t(
                  '生成时已收到第 53 页，回答却采用发货日。还需核对完整输入，确认原因。',
                  'The model received p.53 but used the shipment date. Inspect the full input before attributing cause.',
                )}
              </p>
            </>
          ) : (
            <p className="nWarn">
              <TriangleAlert />
              {missing
                ? t(
                    '缺少重排和生成回执。可确认回答和原文不一致，无法确定出错步骤。',
                    'Rerank and generation receipts are missing. The mismatch is clear, but its cause is unknown.',
                  )
                : t(
                    '仅有回答与原文，无法确定出错步骤。',
                    'Only the answer and source are available. The failing step is unknown.',
                  )}
            </p>
          )}
        </section>
      )}
      <div className="nRow">
        <small>
          {t('本地模拟', 'Local demo')} ·{' '}
          {r.original ? t('工作区样例', 'Workspace case') : t('补充样例', 'Added example')}
        </small>
        {r.status === 'wait' ? (
          <Button onClick={() => d.review('', r.id)}>
            {t('进入人工复核', 'Open review')}
            <ArrowRight />
          </Button>
        ) : (
          <Button variant="outline" onClick={d.close}>
            {t('返回报告', 'Back to report')}
          </Button>
        )}
      </div>
    </div>
  )
}
function InfoPanel({ d }) {
  const { t, count } = d
  return (
    <div className="nEvidence">
      <h3>{t('财报助手 · 版本 B', 'Finance assistant · Version B')}</h3>
      <dl>
        {[
          [t('评测集', 'Test set'), t('年度财报问答 v3', 'Annual report Q&A v3')],
          [t('资料', 'Source'), t('2024 年度报告', 'Annual report 2024')],
          [t('全部题通过率', 'All cases'), count[0] + ' / 120 = ' + pct(count[0])],
          [t('已判题通过率','Decided cases'),count[0]+' / '+d.basis.done.length+' = '+pct(count[0],d.basis.done.length)],
          [t('基线', 'Baseline'), 'FIN-022 · 96 / 120'],
          [t('运行耗时', 'Run time'), '154 s'],
          [t('估算费用', 'Estimated cost'), '¥12.80'],
        ].map((row) => (
          <div className="nRow" key={row[0]}>
            <dt>{row[0]}</dt>
            <dd>{row[1]}</dd>
          </div>
        ))}
      </dl>
      <p>
        {t(
          '默认统计全部 120 题。仅看已判时排除待复核题，未通过题仍计入分母。2 道退步题已包含在未通过题中。',
          'Default: all 120 cases. Decided cases exclude pending reviews but include failures. The two regressions are included in failures.',
        )}
      </p>
      <p>
        {t(
          '本地模拟。沿用 8 道工作区样例，补充 112 道示例题和执行记录。未提供的逐题基线用“—”表示。',
          'Local demo with 8 workspace cases and 112 additional examples. Execution records are simulated. A dash means no case baseline is shown.',
        )}
      </p>
    </div>
  )
}
export function Report({ t, go, diagnosing, pool, decisions, Choice, Popup, review, Empty }) {
  const [v, setV] = useState(0),
    [chart, setChart] = useState(param.get('chart') === 'pie' ? 0 : 1),
    [mode, modeTo] = useState(0),
    [dialog, show] = useState(''),
    [active, pick] = useState('FIN-08')
  const [filter, apply] = useState(0),
    [group, setGroup] = useState(-1),
    [query, search] = useState(''),
    [page, setPage] = useState(0),
    [expanded, expand] = useState('FIN-08')
  const [state, change] = useState(
    ['empty', 'error'].includes(param.get('demo')) ? param.get('demo') : 'ready',
  )
  const labels = [t('已通过', 'Passed'), t('未通过', 'Failed'), t('待复核', 'Pending')]
  const groups = [
    t('报表口径', 'Scope'),
    t('期间与确认', 'Timing'),
    t('财务指标', 'Financials'),
    t('引用与出处', 'Citations'),
  ]
  const rows = buildCases(t, pool, decisions, groups),
    count = tally(rows)

  const [decided, setDecided] = useState(false)
  const basis = { decided, setDecided, done: rows.filter(r => r.status !== 'wait'), all: rows.length, count }
  const matches = ordered(rows).filter(
    (r) =>
      matchesStatus(r, filter) &&
      (group < 0 || r.group === group) &&
      [r.id, r.title, r.q, r.ans, r.ev].join(' ').toLowerCase().includes(query.trim().toLowerCase()),
  )
  const selected =
    dialog === 'evidence'
      ? rows.find((r) => r.id === active)
      : matches.find((r) => r.id === active) || matches[0] || rows[0]
  const reset = (i, g = -1) => {
    apply(i)
    setGroup(g)
    search('')
    setPage(0)
    expand('')
  }
  const list = (i, g = -1) => {
    reset(i, g)
    const r = ordered(rows).find(
      (x) => (!i || (i===5 && x.status!=='wait') || (i === 4 && x.reg) || x.status === kinds[i - 1]) && (g < 0 || x.group === g),
    )
    if (r) {
      pick(r.id)
      expand(r.id)
    }
    setV(1)
    scrollTo(0, 0)
  }
  const preset = location.hash === '#analysis/failures' ? 2 : location.hash === '#analysis/report/pass' ? 1 : 0
  useEffect(()=>{if (preset || location.hash === '#analysis/report/all') list(preset)},[preset])
  const inspect = (r) => {
    pick(r.id)
    if (r.status === 'fail' || r.id === 'FIN-01') go('analysis', 'diagnosis/' + r.id)
    else show('evidence')
  }
  const close = () => show('')
  const step = (n) => {
    const filtered = rows.filter((r) => matches.includes(r))
    const j = filtered.indexOf(selected)
    pick(filtered[(j + n + filtered.length) % filtered.length].id)
  }
  const setMode = (i) => {
    if (mode === i) return
    modeTo(i)
    if (i === 1) {
      setPage(Math.max(0, Math.floor(matches.indexOf(selected) / 6)))
      expand(selected.id)
    }
  }
  const d = {
    basis,dialog,
    t,
    labels,
    rows,
    groups,
    count,
    selected,
    pick,
    step,
    query,
    search,
    group,
    setGroup,
    filter,
    apply,
    page,
    setPage,
    expanded,
    expand,
    reset,
    inspect,
    close,
    list,
    Choice,
    show,
    review,
    go,
    matches,
    mode,
    setMode,
    chart,
    setChart,
  }
  if (diagnosing) return <Diagnosis {...{ t, rows, Choice, Popup, go, Empty }} />
  const Layout = v === 0 ? Summary : Results
  const title =
    dialog === 'info'
      ? t('报告信息', 'Report details')
      : selected.status === 'fail'
        ? t('问题定位 · 模拟', 'Failure evidence · Demo')
        : t('题目依据', 'Case evidence')
  return (
    <div className="n9 mix9">
      <div className="nRow nHead">
        <h1>{t('评测报告', 'Evaluation report')}</h1>
        <div className="nav9">
          <Seg
            label={t('报告视图', 'Report view')}
            items={[t('报告概览', 'Overview'), t('逐题结果', 'Case results')]}
            value={v}
            set={(i) => {
              setV(i)
              scrollTo(0, 0)
            }}
          />
        </div>
        <div className="nActions">
          <Choice
            label={t('模拟状态', 'Demo state')}
            items={[
              [0, t('本地模拟', 'Local demo')],
              [1, t('暂无报告', 'No report')],
              [2, t('加载失败', 'Load error')],
            ]}
            value={['ready', 'empty', 'error'].indexOf(state)}
            onChange={(i) => change(['ready', 'empty', 'error'][i])}
            modal={false}
          />
          {state==='ready' && <Button className="goCompare11" onClick={()=>go('analysis','compare')}><GitCompareArrows/>{t('版本比较','Compare versions')}</Button>}
          {state === 'ready' && (
            <Button variant="outline" onClick={() => show('info')}>
              <ReceiptText />
              {t('报告信息', 'Details')}
            </Button>
          )}
        </div>
      </div>
      <div className="nMeta">
        <b>FIN-024</b>
        <span>{t('财报助手 · 版本 B', 'Finance assistant · B')}</span>
        <span>{t('年度财报问答 v3', 'Annual report Q&A v3')}</span>
        <div className="nRunStats">
          <span>
            <Timer />
            154 s
          </span>
          <span>{t('估算', 'Est.')} ¥12.80</span>
        </div>
      </div>
      <div className="nReveal" key={v + state}>
        {state === 'ready' ? (
          <Layout d={d} />
        ) : (
          <section className="glass blank">
            <Empty
              title={
                state === 'empty'
                  ? t('暂无评测报告', 'No report yet')
                  : t('报告加载失败', 'Report unavailable')
              }
              hint={
                state === 'empty'
                  ? t('完成一次评测后，可以在这里查看结果。', 'Finish an evaluation to see its results.')
                  : t('未能读取本次评测结果，请重试。', 'Retry to load this run.')
              }
              cta={state === 'empty' ? t('查看示例报告', 'Open example') : t('重新加载', 'Retry')}
              onClick={() => change('ready')}
            />
          </section>
        )}
      </div>
      {dialog && (
        <Popup key={dialog} title={title} wide={dialog !== 'info'} close={close}>
          <div className="n9 nModal">{dialog === 'info' ? <InfoPanel d={d} /> : <Evidence d={d} />}</div>
        </Popup>
      )}
    </div>
  )
}
