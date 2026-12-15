// P10 · execution path, evidence and timing for the selected report case.
import React, { useState, useRef } from 'react'
import { Button } from './button'
import { useLiquidSwitch } from './liquid-switch'
import {
  ArrowLeft,
  ArrowRight,
  ArrowUpRight,
  ChevronRight,
  ChevronLeft,
  Check,
  BookOpen,
  CircleCheck,
  CircleX,
  Search,
  ScanLine,
  Database,
  Filter,
  Bot,
  MessageSquare,
  TriangleAlert,
  Info,
  Braces,
  Workflow,
  Timer,
  Coins,
  Sparkles,
  ClipboardCheck,
  CornerDownRight,
  ListTree,
  Route,
} from 'lucide-react'

const kinds = ['intent', 'vector', 'keyword', 'rerank', 'generation', 'response']
const icons = [ScanLine, Database, Search, Filter, Bot, MessageSquare]

const keys = ['FIN-08', 'FIN-32', 'FIN-01']
const readCase = () => location.hash.split('/')[2] || 'FIN-08'
const pad = (n) => String(n).padStart(2, '0')
function Seg({ items, value, set, label }) {
  const ref = useLiquidSwitch(value)
  return (
    <div className="dxSeg liquidSwitch" role="group" ref={ref} aria-label={label}>
      {items.map((x, i) => (
        <button key={i} aria-pressed={i === value} onClick={() => set(i)}>
          {x}
        </button>
      ))}
    </div>
  )
}
function facts(t, r) {
  const ok = r.status === 'pass',
    gap = r.id === 'FIN-32',
    known = ok || r.id === 'FIN-08',
    thin = !known && !gap
  const page = t('第 ' + r.page + ' 页', 'Page ' + r.page),
    doc = 'AR24-P' + r.page
  const ms = known
    ? ok
      ? [100, 360, 240, 180, 1100, 60]
      : [120, 460, 300, 220, 1540, 60]
    : [null, null, null, null, null, null]
  const starts = known ? (ok ? [0, 100, 100, 460, 640, 1740] : [0, 120, 120, 580, 800, 2340]) : []
  const total = known ? (ok ? 1800 : 2400) : null
  const names = [
    t('识别问题', 'Intent'),
    t('向量检索', 'Vector search'),
    t('关键词检索', 'Keyword search'),
    t('重排筛选', 'Rerank'),
    t('生成回答', 'Generate'),
    t('返回结果', 'Response'),
  ]
  const intent = ok
    ? t('合并报表范围', 'Reporting scope')
    : gap
      ? t('内部交易抵销', 'Eliminations')
      : t('收入确认时点', 'Recognition date')
  const reason = ok
    ? t('回答与合并口径一致', 'Reporting scope matches')
    : gap
      ? t('回答与原文相反', 'The answer contradicts the source')
      : thin
        ? t('回答未通过检查', 'Answer failed the check')
        : t('回答将签收日写成了发货日', 'Generation changed receipt to shipment')
  const finding = ok
    ? t('第 62 页的合并口径保留到了回答，符合判定规则。', 'The answer kept the group scope shown on p.62.')
    : gap
      ? t(
          '已检索到第 44 页。原文说明已抵销，回答却称未抵销。',
          'Retrieval found p.44. The answer contradicts the stated elimination.',
        )
      : thin
        ? r.note
        : t(
            '第 53 页已传入模型，回答却按发货日确认。',
            'The model received the receipt clause on p.53, but answered with the shipment date.',
          )
  const unknown = ok
    ? t('本题通过只说明当前样例符合规则。', 'This pass applies to this case only.')
    : gap
      ? t(
          '重排和生成回执缺失，无法确认模型是否看到了第 44 页。',
          'Without rerank and generation receipts, model access to p.44 is unknown.',
        )
      : thin
        ? t('只有回答和原文，无法还原内部步骤。', 'Only the answer and source are available.')
        : t('仅有输入节选，无法确认是否存在材料干扰。', 'An input excerpt cannot rule out other context.')
  const next = ok
    ? t(
        '保留为正常对照，调整助手后按相同条件复跑。',
        'Keep this control and rerun it under the same conditions.',
      )
    : !known
      ? t(
          '补采同一次尝试的步骤回执与模型输入，再核对材料去向。',
          'Recover the receipts and model input from this attempt before tracing the passage.',
        )
      : t(
          '固定版本和问题，仅用第 53 页复跑并核对答案。',
          'Keep the agent and question fixed. Rerun with p.53 alone and check for receipt.',
        )
  const missing = t('未采集', 'Missing')
  const source = page + ' · ' + r.ev
  const second = t('第 ' + (r.page - 1) + ' 页', 'p.' + (r.page - 1))
  const nodes = names.map((name, i) => {
    const absent = !known && (gap ? i === 3 || i === 4 : i !== 5)
    const ins = [
      r.q,
      intent,
      r.q,
      page + ' / ' + second,
      r.q + ' · ' + source,
      known ? r.ans : t('输入未采集', 'Input unavailable'),
    ]
    const outs = [intent, source, page + ' / ' + second, source, r.ans, r.ans]
    const labels = [
      t('已识别', 'Identified'),
      page,
      t('命中 2 页', '2 matches'),
      t('保留 1 页', '1 kept'),
      ok ? t('口径一致', 'Matched') : t('回答偏差', 'Mismatch'),
      ok ? t('通过', 'Passed') : t('未通过', 'Failed'),
    ]
    const tokens = i === 0 ? [200, 40] : i === 4 ? (ok ? [900, 60] : [1200, 80]) : null
    const deps = [[], [0], [0], [1, 2], [3], [4]][i]
    return {
      i,
      name,
      absent,
      ms: ms[i],
      start: starts[i],
      input: absent ? missing : ins[i],
      output: absent ? missing : outs[i],
      short: absent ? missing : labels[i],
      tokens: absent ? null : tokens,
      cost: tokens && !absent ? (tokens[0] * 8 + tokens[1] * 20) / 1e6 : null,
      ID: r.id + '-T1-' + pad(i + 1),
      deps,
      Icon: icons[i],
      tone: absent ? 'missing' : i === (known ? 4 : 5) && !ok ? 'bad' : ok && i === 4 ? 'ok' : 'base',
    }
  })
  const tokens = known ? nodes.reduce((s, n) => s + (n.tokens ? n.tokens[0] + n.tokens[1] : 0), 0) : null
  const amount = known ? nodes.reduce((s, n) => s + (n.cost || 0), 0) : null
  return {
    t,
    r,
    ok,
    gap,
    thin,
    known,
    doc,
    page,
    total,
    reason,
    finding,
    unknown,
    next,
    nodes,
    tokens,
    amount,
    missing,
  }
}
function Badge({ d }) {
  return (
    <span className={'dxBadge ' + (d.ok ? 'ok' : 'bad')}>
      {d.ok ? <CircleCheck /> : <CircleX />}
      {d.ok ? d.t('正常对照', 'Control') : d.t('回答未通过', 'Answer failed')}
    </span>
  )
}
function Meta({ d }) {
  const { t, Choice, r, caseTo, scene, changeScene } = d
  const choices = keys.map((id, i) => [
    id,
    id +
      ' · ' +
      [t('收入确认时点', 'Recognition date'), t('关联交易抵销', 'Eliminations'), t('正常对照', 'Control')][
        i
      ],
  ])
  if (!keys.includes(r.id)) choices.push([r.id, r.id + ' · ' + t('回答检查', 'Answer check')])
  return (
    <>
      <div className="dxRow dxTitle">
        <div>
          <h1>{t('问题诊断', 'Diagnosis')}</h1>
        </div>
        <div className="dxActions">
          <Choice
            label={t('样例状态', 'Demo state')}
            modal={false}
            items={[
              [0, t('本地模拟', 'Local demo')],
              [1, t('暂无记录', 'No records')],
              [2, t('加载失败', 'Load error')],
            ]}
            value={scene}
            onChange={changeScene}
          />
          <Button variant="outline" className="dxBack" onClick={() => d.go('analysis', 'report')}>
            <ArrowLeft />
            {location.hash.endsWith('/compare')?t('返回比较','Back to comparison'):t('返回报告', 'Back to report')}
          </Button>
        </div>
      </div>
      <div className="dxContext">
        <Choice modal={false} label={t('题目', 'Case')} value={r.id} items={choices} onChange={caseTo} />
        <b>FIN-024</b>
        <span>{t('财报助手 · 版本 B', 'Finance assistant · B')}</span>
        <span>{t('第 1 次尝试', 'Attempt 1')}</span>
        <button className="dxLink dxBasis" disabled={!!scene} onClick={() => d.open('overview')}>
          <ClipboardCheck />
          {t('判定依据', 'Evidence')}
        </button>
      </div>
    </>
  )
}
function StepName({ n }) {
  const I = n.Icon
  return (
    <span className="stepName">
      <I />
      {n.name}
    </span>
  )
}
function Answer({ d }) {
  const { r, t, page, ok } = d
  return (
    <div className="answerGrid">
      <div className={'dxAnswer ' + (ok ? 'ok' : 'bad')}>
        <small>
          <Bot />
          {t('助手回答', 'Agent answer')}
        </small>
        <strong>{r.ans}</strong>
      </div>
      <div className="dxAnswer ok">
        <small>
          <BookOpen />
          {t('年报原文', 'Report text')} · {page}
        </small>
        <strong>{r.ev}</strong>
      </div>
    </div>
  )
}
function Findings({ d, short = false }) {
  const { t, ok, known, finding, unknown, next } = d
  const intro = known ? t('已证实', 'Confirmed') : t('可确认', 'Observed')
  return (
    <div className={'dxFindings' + (short ? ' short' : '')}>
      {[
        [intro, finding, known ? 4 : 5],
        [
          known
            ? ok
              ? t('适用范围', 'Scope')
              : t('原因待验证', 'Cause unverified')
            : t('证据不足', 'Insufficient evidence'),
          unknown,
          ok ? 3 : 4,
        ],
        [
          ok
            ? t('下一步', 'Next step')
            : known
              ? t('复验建议', 'Verification')
              : t('需要补采', 'Collect next'),
          next,
          null,
        ],
      ].map(([name, text, step], i) => (
        <div
          key={i}
          className={'dxFinding ' + (i === 0 ? (ok ? 'ok' : 'bad') : i === 1 && !ok ? 'missing' : 'base')}
        >
          <div className="dxRow">
            <b>
              <i />
              {name}
            </b>
            {step !== null && (
              <button className="dxLink" onClick={() => d.open('io', step)}>
                {i === 1 && !ok ? t('核对输入', 'Check input') : d.nodes[step].name}
                <ChevronRight />
              </button>
            )}
          </div>
          <p>{text}</p>
        </div>
      ))}
    </div>
  )
}
function StepDetail({ d, inline = false }) {
  const { n, t, known, r, missing } = d
  return (
    <div key={n.i} className="dxDetail dxIn">
      {!inline && (
        <div className={'dxRow ' + n.tone}>
          <h3>
            <StepName n={n} />
          </h3>
          <small>{n.ms === null ? missing : n.ms + ' ms'}</small>
        </div>
      )}
      {n.absent ? (
        <div className="dxAbsent">
          <TriangleAlert />
          <b>{t('没有这一步的执行回执', 'No receipt for this step')}</b>
          <p>
            {t(
              '无法确认是否执行，输入、输出和耗时均未知。',
              'Execution, input, output and timing are unknown.',
            )}
          </p>
        </div>
      ) : (
        <div className="ioGrid">
          {[n.input, n.output].map((text, j) => (
            <div key={j} className={j === 1 ? n.tone : ''}>
              <small>
                {j ? t('输出', 'Output') : n.i === 4 ? t('输入节选', 'Input excerpt') : t('输入', 'Input')}
              </small>
              <p>{text}</p>
            </div>
          ))}
        </div>
      )}
      <div className="dxRow dxReceipt">
        <small>
          {n.absent
            ? t('缺少记录', 'Missing record')
            : n.ID + (inline && n.ms !== null ? '　·　' + n.ms + ' ms' : '')}
        </small>
        <button className="dxLink" onClick={() => d.open('raw')}>
          <Braces />
          {n.absent ? t('查看缺项', 'Missing data') : t('原始回执', 'Raw receipt')}
          <ChevronRight />
        </button>
      </div>
    </div>
  )
}
function Network({ d }) {
  const { t, selected, nodes, choose, known } = d
  const root = useRef(null)
  const [links, draw] = useState([])
  React.useLayoutEffect(() => {
    const el = root.current,
      items = [...el.querySelectorAll('.dxNode')]
    const update = () => {
      const b = items.map((x) => ({
          x: x.offsetLeft,
          y: x.offsetTop,
          w: x.offsetWidth,
          h: x.offsetHeight,
        })),
        vertical = innerWidth <= 660
      const pairs = known
        ? [
            [0, 1],
            [0, 2],
            [1, 3],
            [2, 3],
            [3, 4],
            [4, 5],
          ]
        : d.thin
          ? []
          : [
              [0, 1],
              [0, 2],
            ]
      draw(
        pairs.map(([i, j]) => {
          const a = b[i],
            z = b[j]
          let x = a.x + (vertical ? a.w / 2 : a.w),
            y = a.y + (vertical ? a.h : a.h / 2),
            u = z.x + (vertical ? z.w / 2 : 0),
            v = z.y + (vertical ? 0 : z.h / 2)
          if (vertical && i === 0) x = u
          if (vertical && j === 3) u = x
          const mid = (x + u) / 2
          const line = vertical
            ? 'M' + x + ' ' + y + 'V' + (v - 5)
            : 'M' +
              x +
              ' ' +
              y +
              'C' +
              (mid + 2) +
              ' ' +
              y +
              ' ' +
              (mid - 2) +
              ' ' +
              v +
              ' ' +
              (u - 6) +
              ' ' +
              v
          const head = vertical ? 'M' + u + ' ' + v + 'l-4 -7h8Z' : 'M' + u + ' ' + v + 'l-7 -4v8Z'
          return { x, y, line, head, color: i === 4 ? (d.ok ? '#428972' : '#b84f61') : '#7587b6' }
        }),
      )
    }
    update()
    const observer = new ResizeObserver(update)
    ;[el, ...items].forEach((x) => observer.observe(x))
    window.addEventListener('resize', update)
    return () => {
      observer.disconnect()
      window.removeEventListener('resize', update)
    }
  }, [d.r.id])
  return (
    <div ref={root} className={'dxNetwork' + (known ? '' : ' partial')}>
      <svg aria-hidden="true">
        {links.map(({ x, y, line, head, color }, i) => (
          <g key={i} stroke={color}>
            <path d={line} strokeWidth="1.8" />
            <circle cx={x} cy={y} r="3" fill={color} stroke="none" />
            <path d={head} fill={color} stroke="none" />
          </g>
        ))}
      </svg>
      {nodes.map((n) => (
        <button
          key={n.i}
          className={'dxNode node' + n.i + ' ' + n.tone}
          data-missing={n.absent}
          aria-pressed={selected === n.i}
          onClick={() => choose(n.i)}
        >
          <i>
            <n.Icon />
          </i>
          <span>
            <b>{n.name}</b>
            <small>{n.short}</small>
          </span>
        </button>
      ))}
    </div>
  )
}
function Timeline({ d, price = false }) {
  const { t, nodes, total, amount, tokens, known, selected, choose } = d
  const unit = t('未上报', 'Unknown'),
    na = t('非模型', 'Not a model')
  return (
    <div className={'dxTimeline dxIn' + (price ? ' costs' : '')} key={String(price)}>
      <div className="dxRow traceHeader">
        <b>
          <ListTree />
          {t('财报助手', 'Finance assistant')}
        </b>
        <small>
          {known
            ? price
              ? tokens.toLocaleString('en-US') + ' tokens · ¥' + amount.toFixed(4)
              : t('端到端 ', 'Total ') + (total / 1000).toFixed(2) + ' s'
            : t('记录不完整', 'Incomplete trace')}
        </small>
      </div>
      <div className="traceAxis">
        <small>{t('调用步骤', 'Step')}</small>
        {price ? (
          <>
            <small>Tokens</small>
            <small>{t('模型估费', 'Estimate')}</small>
          </>
        ) : (
          <>
            <div>
              {known ? (
                [0, 1, 2, 3, 4].map((i) => <small key={i}>{+((total * i) / 4000).toFixed(2)}</small>)
              ) : (
                <small>{t('时间未知', 'Timing unavailable')}</small>
              )}
            </div>
            <small>{t('耗时', 'Duration')}</small>
          </>
        )}
      </div>
      {nodes.map((n, i) => {
        const metric = n.absent || (n.tokens === null && [0, 4].includes(i)) ? unit : na
        return (
          <button
            key={i}
            className={'traceStep ' + n.tone + (i === 1 || i === 2 ? ' child' : '')}
            aria-pressed={selected === i}
            onClick={() => choose(i)}
          >
            <span>
              {(i === 1 || i === 2) && <CornerDownRight />}
              <StepName n={n} />
            </span>
            {price ? (
              <>
                <small>{n.tokens ? (n.tokens[0] + n.tokens[1]).toLocaleString('en-US') : metric}</small>
                <b>{n.cost ? '¥' + n.cost.toFixed(4) : n.absent ? '—' : t('不适用', 'N/A')}</b>
              </>
            ) : (
              <>
                <div className="traceTrack">
                  {known ? (
                    <i style={{ left: (100 * n.start) / total + '%', width: (100 * n.ms) / total + '%' }} />
                  ) : (
                    <span>—</span>
                  )}
                </div>
                <small>{known ? n.ms + ' ms' : n.absent ? d.missing : t('未知', 'Unknown')}</small>
              </>
            )}
          </button>
        )
      })}
      <div className="dxTimelineFoot">
        <Info />
        {price
          ? t(
              '按模拟回执和示例单价估算，仅统计模型调用。',
              'Model estimates use demo receipts and sample prices.',
            )
          : known
            ? t(
                '两路检索有重叠，端到端耗时按起止时间计算。',
                'Searches overlap. Total time uses start and end timestamps.',
              )
            : t(
                '缺少可比时间戳，不能推断调用先后或耗时。',
                'No comparable timestamps. Duration and order are unknown.',
              )}
      </div>
    </div>
  )
}
function Cost({ d }) {
  const { t, n } = d
  return (
    <div className="diagReason">
      <b>
        <Coins />
        {t('模型用量', 'Model usage')}
      </b>
      <p>
        {n.tokens
          ? t(
              '输入 ' +
                n.tokens[0] +
                '，输出 ' +
                n.tokens[1] +
                ' tokens，估算 ¥' +
                n.cost.toFixed(4) +
                '。',
              n.tokens[0] + ' in, ' + n.tokens[1] + ' out. Estimate ¥' + n.cost.toFixed(4) + '.',
            )
          : n.absent
            ? t('用量和费用未知。', 'Usage and cost are unknown.')
            : t('此节点没有模型调用。', 'No model call at this step.')}
      </p>
      <small>
        {t(
          '模拟计量回执 · 每百万 tokens 输入 ¥8、输出 ¥20。',
          'Demo meter · ¥8 input / ¥20 output per million tokens.',
        )}
      </small>
    </div>
  )
}
function Materials({ d }) {
  const { t, known, r, gap, doc, page } = d
  const data = [
    t('检索命中', 'Retrieved'),
    t('重排入选', 'Reranked'),
    t('模型可见', 'In context'),
    t('最终引用', 'Cited'),
  ]
  return (
    <div className="material10">
      <div className="dxRow">
        <h3>
          <BookOpen />
          {doc}
        </h3>
        <small>
          {page} · {t('模拟节选', 'Demo excerpt')}
        </small>
      </div>
      <p>
        <mark>{r.ev}</mark>
      </p>
      <div className="materialRail">
        {data.map((s, i) => {
          const got = i === 3 ? known && d.ok : known || (gap && i === 0)
          const state = got ? 'ok' : known && i === 3 ? 'bad' : 'missing'
          return (
            <button key={i} className={state} onClick={() => d.open('io', [1, 3, 4, 5][i])}>
              <b>{s}</b>
              <span>
                {got ? <Check /> : state === 'bad' ? <CircleX /> : <TriangleAlert />}
                {got ? page : state === 'bad' ? t('未引用', 'No citation') : d.missing}
              </span>
            </button>
          )
        })}
      </div>
      <p>{d.finding}</p>
    </div>
  )
}
function Raw({ d }) {
  const { n, t, known } = d
  const record = {
    run_id: 'FIN-024',
    case_id: d.r.id,
    attempt: 1,
    source: 'local_demo',
    step: kinds[n.i],
    receipt: n.absent
      ? null
      : {
          id: n.ID,
          parent: n.i === 1 || n.i === 2 ? 'search' : 'agent',
          depends_on: known || (d.gap && n.i < 3) ? n.deps.map((i) => d.nodes[i].ID) : null,
          start_ms: n.start,
          elapsed_ms: n.ms,
          input: n.input,
          input_excerpt: n.i === 4,
          output: n.output,
          material_id:
            (known && [1, 2, 3, 4].includes(n.i)) || (d.gap && [1, 2].includes(n.i)) ? d.doc : null,
          ...(n.i === 5 ? { citations: known ? (d.ok ? [d.doc] : []) : null } : {}),
          ...(n.tokens
            ? { input_tokens: n.tokens[0], output_tokens: n.tokens[1], estimated_cny: n.cost }
            : {}),
        },
  }
  return (
    <>
      <pre className="dxRaw">{JSON.stringify(record, null, 2)}</pre>
      <button className="dxLink" onClick={() => d.open('io')}>
        <ChevronLeft />
        {t('返回步骤详情', 'Step details')}
      </button>
    </>
  )
}
function Inspector({ d }) {
  const { t, dialog, Popup, close, n, choose, open } = d
  const tabs = ['flow', 'io', 'time', 'cost', 'ai', 'material']
  const pages = [
    t('路径', 'Path'),
    t('调用', 'Calls'),
    t('耗时', 'Timing'),
    t('用量', 'Usage'),
    t('诊断', 'Findings'),
    t('材料', 'Sources'),
  ]
  const i = tabs.indexOf(dialog)
  return (
    <Popup
      title={
        dialog === 'raw'
          ? t('模拟回执', 'Demo receipt')
          : dialog === 'overview'
            ? t('判定依据', 'Evidence')
            : t('诊断详情', 'Diagnosis details')
      }
      close={close}
      wide={dialog !== 'raw'}
    >
      <div className="dx dxModal">
        <div className="dxRow">
          <small>
            FIN-024　/　{d.r.id}　/　{t('第 1 次尝试', 'Attempt 1')}
          </small>
          <Badge d={d} />
        </div>
        {i >= 0 && (
          <Seg
            label={t('诊断视图', 'Diagnostic view')}
            items={pages}
            value={i}
            set={(j) => open(tabs[j])}
          />
        )}
        {dialog === 'raw' ? (
          <Raw d={d} />
        ) : dialog === 'overview' ? (
          <>
            <h2>{d.r.q}</h2>
            <Answer d={d} />
            <div className="dxRule">
              <ClipboardCheck />
              {d.r.rule}
            </div>
            <button className="dxLink" onClick={() => open('material')}>
              {t('追踪原文', 'Trace source')}
              <ArrowRight />
            </button>
          </>
        ) : (
          <div className="dxModalBody dxIn" key={dialog}>
            {i === 0 && <Network d={d} />}
            {i === 1 && (
              <div className="dxCallList">
                {d.nodes.map((x) => (
                  <button
                    key={x.i}
                    className={x.tone}
                    aria-pressed={n.i === x.i}
                    onClick={() => choose(x.i)}
                  >
                    <StepName n={x} />
                    <small>{x.absent ? d.missing : '0' + (x.i + 1)}</small>
                  </button>
                ))}
              </div>
            )}
            {(i === 2 || i === 3) && <Timeline d={d} price={i === 3} />}
            {i === 3 && <Cost d={d} />}
            {i === 4 && (
              <>
                <h2>{d.reason}</h2>
                <Findings d={d} />
                <small>
                  {t(
                    '模拟建议，未修改助手，未发起复跑。',
                    'Simulated guidance. No changes or reruns were made.',
                  )}
                </small>
              </>
            )}
            {i === 5 && <Materials d={d} />}
            {(i === 0 || i === 1) && <StepDetail d={d} />}
            {i === 1 && d.view === 2 && <Cost d={d} />}
            {(i === 2 || i === 3) && (
              <button className="dxLink" onClick={() => open('io')}>
                {n.name} · {t('查看步骤', 'Step details')}
                <ArrowRight />
              </button>
            )}
          </div>
        )}
      </div>
    </Popup>
  )
}
function Metrics({ d }) {
  const { t, known, total, tokens, amount } = d
  return (
    <div className="mixStats">
      {known ? (
        <>
          <span>
            <Timer />
            {(total / 1000).toFixed(2)} s
          </span>
          <span>{tokens.toLocaleString('en-US')} tokens</span>
          <span>
            {t('模型估费', 'Est.')} <b>¥{amount.toFixed(4)}</b>
          </span>
        </>
      ) : (
        <span className="mixGap">
          <TriangleAlert />
          {t('回执不完整，耗时和费用未知', 'Incomplete trace · Time and cost unknown')}
        </span>
      )}
    </div>
  )
}
function CheckPanel({ d }) {
  const { t, r, page, ok } = d
  return (
    <div className="mixEvidence dxIn">
      <Answer d={d} />
      <div className="dxRow mixRule">
        <span>
          <ClipboardCheck />
          {r.rule}
        </span>
        <button className="dxLink" onClick={() => d.open('material')}>
          {t('追踪原文', 'Trace source')}
          <ArrowUpRight />
        </button>
      </div>
    </div>
  )
}
function Details({ d }) {
  const { t, n, compare, setCompare } = d
  return (
    <section className="glass dxPanel mixDetails">
      <div className="dxRow">
        <h3 className={compare ? '' : n.tone}>
          {compare ? (
            <>
              <BookOpen />
              {t('判定依据', 'Evidence')}
            </>
          ) : (
            <StepName n={n} />
          )}
        </h3>
        <Seg
          label={t('查看详情', 'Inspect')}
          items={[t('节点详情', 'Step details'), t('答案对照', 'Answer check')]}
          value={compare}
          set={setCompare}
        />
      </div>
      {compare ? <CheckPanel d={d} /> : <StepDetail d={d} inline />}
    </section>
  )
}
function Brief({ d }) {
  const { t, known, ok } = d
  const items = [
    [known ? t('已证实', 'Confirmed') : t('可确认', 'Observed'), d.finding, ok ? 'ok' : 'bad'],
    [
      ok ? t('适用范围', 'Scope') : known ? t('待验证', 'Unverified') : t('缺少证据', 'Missing'),
      d.unknown,
      ok ? 'base' : 'missing',
    ],
    [
      ok ? t('下一步', 'Next step') : known ? t('复验建议', 'Verify') : t('需要补采', 'Collect'),
      d.next,
      'base',
    ],
  ]
  return (
    <section className="glass dxPanel mixBrief">
      <div className="dxRow">
        <h3>
          <Sparkles />
          {t('AI 辅助诊断', 'AI diagnosis')}
        </h3>
        <button className="dxLink" onClick={() => d.open('ai')}>
          {t('查看依据', 'Inspect')}
          <ChevronRight />
        </button>
      </div>
      <div className="mixNotes">
        {items.map(([name, text, tone], i) => (
          <div key={i} className={tone}>
            <b>{name}</b>
            <p>{text}</p>
          </div>
        ))}
      </div>
    </section>
  )
}
function Main({ d }) {
  const { t, view, switchView, known, open } = d
  const bars = [
    <>
      <Workflow />
      {t('执行路径', 'Path')}
    </>,
    <>
      <Timer />
      {t('耗时分布', 'Timing')}
    </>,
    <>
      <Coins />
      {t('用量与费用', 'Usage & cost')}
    </>,
  ]
  return (
    <>
      <div className="dxIntro">
        <h2>{d.r.q}</h2>
        <Badge d={d} />
        <button className="dxLink mixSource" onClick={() => open('material')}>
          <Route />
          {t('材料流转', 'Trace passage')} · {d.page}
          <ChevronRight />
        </button>
      </div>
      <section className={'glass dxPanel mixMain' + (view ? ' tableMode' : '')}>
        <div className="dxRow mixHead">
          <Seg label={t('诊断视图', 'Diagnostic view')} items={bars} value={view} set={switchView} />
          <Metrics d={d} />
        </div>
        {view === 0 ? (
          <div className="dxIn">
            <Network d={d} />
            <div className="dxRow mixLegend">
              <small>
                <Info />
                {known
                  ? t(
                      '两路检索并行，重排后交给模型。',
                      'Parallel searches feed reranking before generation.',
                    )
                  : t(
                      '虚线框代表未采集，缺失的依赖未连线。',
                      'Dashed boxes indicate missing records. Unknown links are omitted.',
                    )}
              </small>
              <button className="dxLink mixCall" onClick={() => open('io')}>
                <ListTree />
                {t('调用详情', 'Call details')}
                <ChevronRight />
              </button>
            </div>
          </div>
        ) : (
          <div className="dxIn mixTime" key={view}>
            <Timeline d={d} price={view === 2} />
            <div className="mixInspector">
              <Details d={d} />
              {view === 2 ? (
                <Cost d={d} />
              ) : (
                <div className="dxRow miniAi">
                  <button className="dxLink" onClick={() => open('ai')}>
                    <Sparkles />
                    {t('查看 AI 辅助诊断', 'AI diagnosis')}
                    <ArrowRight />
                  </button>
                  <button className="dxLink" onClick={() => open('io')}>
                    <ListTree />
                    {t('调用详情', 'Calls')}
                  </button>
                </div>
              )}
            </div>
          </div>
        )}
      </section>
      {view === 0 && (
        <div className="dxGrid mixUnder dxIn">
          <Details d={d} />
          <Brief d={d} />
        </div>
      )}
    </>
  )
}
function Session({ r, t, Choice, Popup, go, Empty }) {
  const data = facts(t, r)
  const [view, viewTo] = useState(0),
    [compare, setCompare] = useState(0),
    [selected, select] = useState(data.known ? 4 : 5),
    [dialog, show] = useState(''),
    [scene, changeScene] = useState(0)
  const close = () => show('')
  const open = (kind, i) => {
    if (i !== undefined) {
      select(i)
      setCompare(0)
    }
    show(kind)
  }
  const choose = (i) => {
    select(i)
    setCompare(0)
    if (!dialog && innerWidth <= 900) show('io')
  }
  const switchView = (i) => {
    viewTo(i)
    if (i !== view) setCompare(0)
  }
  const caseTo = (id) => {
    if (id !== r.id) go('analysis', 'diagnosis/' + id)
  }
  const d = {
    ...data,
    view,
    switchView,
    compare,
    setCompare,
    caseTo,
    Choice,
    Popup,
    go,
    selected,
    n: data.nodes[selected],
    choose,
    dialog,
    show,
    close,
    open,
    scene,
    changeScene,
  }
  return (
    <div className="dx mix10">
      <Meta d={d} />
      {scene ? (
        <section className="glass blank">
          <Empty
            title={scene === 1 ? t('暂无执行记录', 'No records') : t('加载失败', 'Load failed')}
            hint={
              scene === 1
                ? t('没有可用的回执，无法定位执行步骤。', 'No trace is available for this attempt.')
                : t('本次记录未能加载，请重试。', 'Could not load this record.')
            }
            cta={scene === 1 ? t('查看示例', 'Show example') : t('重新加载', 'Retry')}
            onClick={() => changeScene(0)}
          />
        </section>
      ) : (
        <Main d={d} />
      )}
      {dialog && <Inspector d={d} />}
    </div>
  )
}
export function Diagnosis(props) {
  const r =
    props.rows.find((x) => x.id === readCase() && (x.status === 'fail' || keys.includes(x.id))) ||
    props.rows.find((x) => x.id === 'FIN-08')
  return <Session key={r.id} r={r} {...props} />
}
