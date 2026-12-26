import {useReceipts, Gap8, Bridge8, Link8, Black8, Expired8} from './receipts'
// P08: shared run and selected step across evidence, flow and timing.
import React, { useState, useEffect } from 'react'
import { Button } from './button'
import { useLiquidSwitch } from './liquid-switch'
import {
  Play,
  ChevronRight,
  ChevronLeft,
  FileText,
  ScanLine,
  Database,
  Filter,
  Bot,
  MessageSquare,
  Clock3,
  CircleCheck,
  CircleX,
  Info,
  FileSearch,
  ArrowRight,
  TriangleAlert,
  Braces,
  RotateCw,
  Route,
  Timer,
  ArrowUpRight,
  ReceiptText,
  BookOpen,
} from 'lucide-react'

const icons = [ScanLine, Database, Filter, Bot, MessageSquare]
const ms = [120, 420, 310, 1620, 80]
const starts = [0, 120, 540, 850, 2470]
function Seg({ items, value, change, label }) {
  const ref = useLiquidSwitch(value)
  return (
    <div className="p8seg liquidSwitch" role="group" aria-label={label} ref={ref}>
      {items.map((x, j) => (
        <button key={j} onClick={() => change(j)} aria-pressed={value === j}>
          {x}
        </button>
      ))}
    </div>
  )
}
function Report({ data: d }) {
  const { t, good, refText, source, setSource } = d
  const parent = !good && source === 0
  const rows = parent
    ? [[t('母公司收入', 'Parent company'), '12,840', '11,978']]
    : [
        [t('母公司收入', 'Parent company'), '12,840', '11,978'],
        [t('子公司收入', 'Subsidiaries'), '4,732', '4,361'],
        [t('内部抵销', 'Eliminations'), '(326)', '(297)'],
        [t('合并营业收入', 'Consolidated revenue'), '17,246', '16,042'],
      ]
  return (
    <section className="glass p8pad p8doc">
      <div className="p8row">
        <h3>
          <BookOpen />
          {t('年报原文', 'Annual report')}
        </h3>
        {good ? (
          <small>{t('引用与参考 · 第 18 页', 'Cited & expected · p.18')}</small>
        ) : (
          <Seg
            label={t('查看原文', 'View source')}
            value={source}
            change={setSource}
            items={[t('引用 17 页', 'Cited · 17'), t('参考 42 页', 'Expected · 42')]}
          />
        )}
      </div>
      <article key={source} className="p8sheet p8enter">
        <div className="p8row">
          <small>{t('2024 年度报告', 'Annual report 2024')}</small>
          <small>— {good ? 18 : parent ? 17 : 42} —</small>
        </div>
        <h3>
          {good
            ? t('报表说明', 'Accounting notes')
            : parent
              ? t('母公司利润表', 'Parent income statement')
              : t('合并营业收入', 'Consolidated revenue')}
        </h3>
        <p>
          <mark>
            {parent ? t('本表仅列示母公司收入。', 'This table covers only the parent company.') : refText}
          </mark>
        </p>
        <table>
          <thead>
            <tr>
              <th>{t('单位：百万元', 'CNY millions')}</th>
              <th>2024</th>
              <th>2023</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row[0]}>
                {row.map((x) => (
                  <td key={x}>{x}</td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </article>
    </section>
  )
}
function Evidence({ data: d }) {
  const { t, answer, question, good, setSource, why } = d
  return (
    <>
      <div className="p8pair checkPaper">
        <section className="glass p8pad p8answer">
          <div className="p8row">
            <h3 className="resultHeading">
              <MessageSquare />
              {t('试跑结果', 'Trial result')}
            </h3>
            {d.badge}
          </div>
          <h3 className="paperQuestion">{question}</h3>
          <div className="p8reply">
            <div className="p8row">
              <b>
                <Bot />
                {t('财报助手', 'Finance assistant')}
              </b>
              <button
                className="p8link"
                onClick={() => {
                  setSource(0)
                  document.querySelector('.checkPaper .p8doc')?.scrollIntoView({ block: 'nearest' })
                }}
              >
                <FileText />
                {good ? t('第 18 页', 'p.18') : t('第 17 页', 'p.17')}
                <ArrowUpRight />
              </button>
            </div>
            <p>{answer}</p>
          </div>
          <div className="p8judge">
            <b>{d.rule}</b>
            <p>{why}</p>
          </div>
        </section>
        <Report data={d} />
      </div>
    </>
  )
}
function Detail({ data: d, index: i }) {
  const I = icons[i],
    { t, names, io, missing, time } = d
  return (
    <div key={i} className="p8detail p8enter">
      <div className="p8row">
        <h3>
          <I />
          {names[i]}
        </h3>
        <small>{time(i)}</small>
      </div>
      {missing && i === 2 ? (
        <Gap8 d={d}/>
      ) : (
        <>
          <div>
            <small>{t('输入', 'Input')}</small>
            <p>{io[i][0]}</p>
          </div>
          <div>
            <small>{t('输出', 'Output')}</small>
            <p>{io[i][1]}</p>
          </div>
        </>
      )}
      {d.timing === 1 && (
        <small className="stepCost">
          {i === 0
            ? '160 tokens · ¥0.002'
            : i === 3
              ? '2,460 tokens · ¥0.032'
              : missing && i === 2
                ? t('缺少回执，费用未知', 'No receipt. Cost unknown.')
                : t('此步没有模型用量记录', 'No model usage recorded for this step.')}
        </small>
      )}
      <button className="p8link" onClick={() => d.raw(i)}>
        <Braces />
        {missing && i === 2 ? t('查看缺项', 'Missing data') : t('原始回执', 'Raw receipt')}
        <ChevronRight />
      </button>
    </div>
  )
}

function Combined({ data: d }) {
  const { t, good, missing, selected, choose, names, timing, setTiming, review } = d
  return (
    <>
      <section className="caseAnswer">
        <div className="casePrompt">
          <h2>{d.question}</h2>
          {d.badge}
        </div>
        <div className="caseReply">
          <Bot />
          <span>{d.answer}</span>
          <button className="p8link citation" onClick={() => review(0)}>
            <FileText />
            {good ? t('引用第 18 页', 'Cites p.18') : t('引用第 17 页', 'Cites p.17')}
          </button>
        </div>
        <Button variant="outline" className="reviewBtn" onClick={() => review(1)}>
          <BookOpen />
          {t('核对原文', 'Check source')}
          <ChevronRight />
        </Button>
      </section>
      {d.black?<Black8 d={d}/>:<>
      <Bridge8 d={d}/>
      {d.extra.linked&&<div className="linked8" role="status"><CircleCheck/>{t('已补同次模拟回执 · 未重新试跑','Demo receipt attached · No new run')}<button onClick={()=>d.raw(2)}>{t('查看回执','View receipt')}</button><button onClick={d.extra.clear}>{t('撤销补证','Undo')}</button></div>}
      <section className={'glass p8pad p8flow ' + (timing ? 'timing' : 'path')}>
        <div className="p8row comboBar">
          <Seg
            label={t('执行过程', 'Execution')}
            value={timing}
            change={setTiming}
            items={[
              <>
                <Route />
                {t('资料流向', 'Evidence path')}
              </>,
              <>
                <Timer />
                {t('耗时与费用', 'Time & cost')}
              </>,
            ]}
          />
          <div className="runFacts">
            <span>
              <Clock3 />
              {d.duration}
            </span>
            <span>{missing&&t('已记录 ','Recorded ')}2,620 tokens</span>
            <span>
              {missing?t('已记录估费','Known estimate'):t('模型估费', 'Model estimate')} <b>¥0.034</b>
            </span>
          </div>
        </div>
        {timing ? (
          <div className="timeGrid p8enter">
            <div className="p8chart">
              <div className="p8ticks">
                <span />
                <div>
                  {['0', '0.64', '1.28', '1.91', '2.55 s'].map((x) => (
                    <small key={x}>{x}</small>
                  ))}
                </div>
                <span />
              </div>
              {names.map((name, i) => {
                let I = icons[i]
                return (
                  <button
                    key={i}
                    onClick={() => choose(i)}
                    aria-pressed={selected === i}
                    className={i === 2 && !good ? (missing ? 'p8unknown' : 'p8alert') : ''}
                  >
                    <b>
                      <I />
                      {name}
                    </b>
                    <div>
                      <i
                        style={{ left: starts[i] / 25.5 + '%', width: ms[i] / 25.5 + '%' }}
                        hidden={missing && i === 2}
                      />
                    </div>
                    <small>{d.time(i)}</small>
                  </button>
                )
              })}
            </div>

            <div className="timeDetail">
              <Detail data={d} index={selected} />
            </div>
          </div>
        ) : (
          <div className={'p8map' + (missing ? ' p8partial' : '')}>
            <svg className="p8lines" viewBox="0 0 1000 144" preserveAspectRatio="none" aria-hidden="true">
              <path d="M100 72H300" />
              <path d="M300 72 C385 72 410 93 500 72 S630 72 700 72" />
              <path d="M700 72 H900" />
              {!good && <path className={missing ? 'unknown' : 'drop'} d="M500 72 C500 44 500 34 500 16" />}
            </svg>
            {names.map((name, i) => {
              let I = icons[i]
              return (
                <button
                  key={i}
                  aria-pressed={i === selected}
                  className={i === 2 && !good ? (missing ? 'p8unknown' : 'p8alert') : ''}
                  onClick={() => choose(i)}
                >
                  <i>
                    <I />
                  </i>
                  <span>
                    <b>{name}</b>
                    <small>
                      {
                        [
                          good ? t('金额单位', 'Units') : t('合并报表范围', 'Reporting scope'),
                          good ? t('命中 1 页', '1 match') : t('命中 2 页', '2 matches'),
                          missing ? t('未采集', 'Missing') : t('保留 1 页', '1 kept'),
                          good ? t('使用第 18 页', 'Used p.18') : t('使用第 17 页', 'Used p.17'),
                          good ? t('金额单位', 'Units') : t('母公司', 'Parent only'),
                        ][i]
                      }
                    </small>
                  </span>
                </button>
              )
            })}
            {!good && (
              <button
                className={'p8lost' + (missing ? ' p8unknown' : '')}
                onClick={() => d.review(1)}
                aria-label={t('核对第 42 页', 'Review page 42')}
              >
                {missing ? <TriangleAlert /> : <CircleX />}
                {missing ? t('第 42 页去向未知', 'p.42 · Unknown') : t('第 42 页未保留', 'p.42 dropped')}
              </button>
            )}
          </div>
        )}
      </section>
      {timing ? (
        <div className="p8note">
          <Info />
          {d.finding}
        </div>
      ) : (
        <div className="p8pair p8bottom">
          <section className="glass p8pad">
            <Detail data={d} index={selected} />
          </section>
          <section className="glass p8pad p8impact">
            <h3>
              <FileSearch />
              {t('对回答的影响', 'Impact on answer')}
            </h3>
            <p>{d.finding}</p>
            <button className="p8link" onClick={() => review(1)}>
              {good ? t('查看第 18 页', 'See page 18') : t('查看第 42 页', 'See page 42')}
              <ArrowRight />
            </button>
          </section>
        </div>
      )}
      </>}
    </>
  )
}
export function Trial({ t, Choice, Popup }) {
  const [timing, setTiming] = useState(0)
  const sequence = React.useRef(0)
  const extra=useReceipts()
  const [mode, setMode] = useState(0),
    [count, setCount] = useState(0),
    [busy, run] = useState(false),
    [selected, select] = useState(2),
    [source, setSource] = useState(1),
    [dialog, show] = useState('')
  const review = (page) => {
    setSource(page)
    show('paper')
  }
  useEffect(() => {
    if (!busy) return
    const timer = setTimeout(() => {
      extra.clear()
      setCount(++sequence.current)
      setMode((m) => (m === 3 || m === 4 ? 0 : m))
      run(false)
      select(2)
      setSource(1)
    }, 1350)
    return () => clearTimeout(timer)
  }, [busy])
  const good = mode === 1,
    missing = mode === 2 && !extra.linked,
    black = mode === 5,
    empty = mode === 3,
    timeout = mode === 4
  const id = good ? 'FIN-11' : 'FIN-04',
    rid = 'TR-' + (count ? 311 + count : 307 + [0, 1, 2, 0, 3, 4][mode]),
    question = good
      ? t('报告中的金额以什么单位列示？', 'What unit is used in the report?')
      : t('这组收入指集团还是母公司？', 'Is this revenue for the group or the parent company?')
  const answer = good
    ? t('以人民币百万元列示。', 'Amounts are in CNY millions.')
    : t('这组收入仅包含母公司收入。', 'The figures cover only the parent company.')
  const refText = good
    ? t('除特别注明外，以下金额均以人民币百万元列示。', 'Unless noted, amounts are in CNY millions.')
    : t(
        '合并营业收入包含子公司的对外收入。',
        'Consolidated revenue includes external sales by subsidiaries.',
      )
  const rule = good
    ? t('金额单位 · v2', 'Currency units · v2')
    : t('合并报表范围 · v2', 'Reporting scope · v2')
  const why = good
    ? t('币种和单位与第 18 页一致。', 'The currency and scale match page 18.')
    : t(
        '合并收入包含子公司的对外收入，回答只提到了母公司。',
        'Page 42 includes external sales by subsidiaries. The answer covers only the parent.',
      )
  const finding = missing
    ? t(
        '检索找到了第 42 页，生成时只收到第 17 页。缺少重排回执，无法确定在哪一步丢失。',
        'Retrieval found p.42 but only p.17 reached generation. Missing rerank data prevents attribution.',
      )
    : good
      ? t(
          '第 18 页从检索保留到生成，回答与原文单位一致。',
          'Page 18 reached generation. The answer uses the correct units.',
        )
      : t(
          '重排时筛掉了第 42 页，助手只看到第 17 页的母公司报表。筛选原因待核实。',
          'Reranking dropped p.42. The model saw only the parent statement on p.17. The reason is unknown.',
        )
  const names = [
    t('识别问题', 'Intent'),
    t('检索财报', 'Retrieval'),
    extra.linked?t('重排已补证','Rerank linked'):missing ? t('重排缺证', 'Unverified') : t('重排筛选', 'Reranking'),
    t('生成回答', 'Generation'),
    t('返回结果', 'Response'),
  ]
  const intent = good ? t('金额单位', 'Currency units') : t('合并报表范围', 'Consolidation scope'),
    docs = good
      ? t('第 18 页 · 报表说明', 'p.18 · Notes')
      : t(
          '第 42 页 · 合并营业收入\n第 17 页 · 母公司利润表',
          'p.42 · Consolidated revenue\np.17 · Parent income statement',
        )
  const kept = good ? docs : t('第 17 页 · 母公司利润表', 'p.17 · Parent income statement')
  const io = [
    [question, intent],
    [intent, docs],
    [docs, kept],
    [question + ' · ' + kept, answer],
    [answer, answer + t(good ? '（第 18 页）' : '（第 17 页）', good ? ' (p.18)' : ' (p.17)')],
  ]
  const badge = good ? (
    <span className="p8pass">
      <CircleCheck />
      {t('回答通过', 'Passed')}
    </span>
  ) : (
    <span className="p8fail">
      <CircleX />
      {t('回答未通过', 'Answer failed')}
    </span>
  )
  const choose = (i) => {
    select(i)
    if (matchMedia('(max-width:900px)').matches) show('detail')
  }
  const time = (i) => (missing && i === 2 ? t('未采集', 'Missing') : ms[i] + ' ms')
  const data = {
    extra, rid, id, black, select, show, busy,
    timing,
    setTiming,
    review,
    t,
    good,
    missing,
    question,
    answer,
    why,
    rule,
    refText,
    badge,
    finding,
    names,
    io,
    selected,
    choose,
    source,
    setSource,
    time,
    duration: '2.55 s',
    raw: (i) => {
      select(i)
      show('raw')
    },
  }

  const options = [
    t('FIN-04 · 合并报表范围', 'FIN-04 · Reporting scope'),
    t('FIN-11 · 金额单位', 'FIN-11 · Currency units'),
    extra.linked?t('FIN-04 · 已补回执','FIN-04 · Linked trace'):t('FIN-04 · 缺少回执', 'FIN-04 · Missing trace'),
    t('FIN-04 · 未试跑', 'FIN-04 · No trial'),
    t('FIN-04 · 请求超时', 'FIN-04 · Timeout'),
    t('FIN-04 · 黑盒回答与引用','FIN-04 · Answer & citation'),
    t('模拟配置失效','Simulate expired setup'),
  ]
  const reset = (m) => {
    if(m===6){extra.expire(true);show('config');return}
    extra.clear()
    setMode(m)
    select(2)
    setSource(1)
    setCount(0)
    run(false)
  }
  const receipt = {
    run_id: rid,
    case_id: id,
    attempt: 1,
    source: 'SDK · demo',
    step: ['intent', 'retrieve', 'rerank', 'generate', 'respond'][selected],
    ...(extra.linked && selected===2?{supplement:'local fixture', original_record:null}:{}),
    record:
      missing && selected === 2
        ? null
        : {
            call_id: rid + '-01-0' + (selected + 1),
            elapsed_ms: ms[selected],
            input: io[selected][0],
            output: io[selected][1],
            ...([0, 3].includes(selected)
              ? { tokens: selected ? 2460 : 160, estimated_cny: selected ? 0.032 : 0.002 }
              : {}),
          },
  }
  return (
    <div className="p8">
      <div className="p8row p8head">
        <h1>{t('单题试跑', 'Single trial')}</h1>
        <div className="p8actions">
          <small>{t('本地模拟', 'Local demo')}</small>
          <Button variant="outline" onClick={() => show('info')}>
            <ReceiptText />
            {t('试跑条件', 'Conditions')}
          </Button>
          <Button disabled={busy} onClick={() => extra.expired?show('config'):run(true)}>
            {busy ? <RotateCw className="p8spin" /> : <Play />}
            {busy
              ? t('试跑中', 'Running')
              : timeout
                ? t('重试', 'Retry')
                : empty
                  ? t('开始试跑', 'Run trial')
                  : t('再跑一次', 'Run again')}
          </Button>
        </div>
      </div>
      <div className="p8row p8config">
        <Choice
          modal={false}
          label={t('试跑样例', 'Example')}
          items={options.map((s, i) => [i, s])}
          value={mode}
          onChange={m=>{if(!busy)reset(m)}}
        />
        <b>
          <Bot />
          {t('财报助手', 'Finance assistant')} v1.3
        </b>
        <span>{t('年度财报问答', 'Annual report Q&A')} · v3</span>
        <small>
          {empty ? '' : busy ? t('等待结果', 'In progress') : rid + '  /  ' + t('第 1 次尝试', 'Attempt 1')}
        </small>
      </div>
      {extra.expired&&<div className="notice8"><TriangleAlert/>{t('配置失效，原记录仍可查看。','Setup expired. Existing results remain available.')}<button onClick={()=>show('config')}>{t('检查配置','Check setup')}</button></div>}
      <div aria-live="polite" className="p8content p8enter" key={mode + '-' + count + '-' + busy}>
        {busy || timeout || empty ? (
          <section className="glass p8empty">
            {busy ? <RotateCw className="p8spin" /> : timeout ? <TriangleAlert /> : <Play />}
            <h2>
              {busy
                ? t('正在试跑', 'Running trial')
                : timeout
                  ? t('请求超时，未收到回答', 'Request timed out')
                  : question}
            </h2>
            <p>
              {busy
                ? question
                : timeout
                  ? t(
                      '尚未确认助手是否执行。重试将创建一条新的模拟记录。',
                      'Execution is unconfirmed. Retry creates a new demo run.',
                    )
                  : t(
                      '还没有试跑记录，开始试跑后可查看回答与执行过程。',
                      'No trials yet. Run once to see the answer and trace.',
                    )}
            </p>
            <Button variant="outline" onClick={() => !busy&&extra.expired?show('config'):run(!busy)}>
              {busy
                ? t('取消', 'Cancel')
                : timeout
                  ? t('重新试跑', 'Retry trial')
                  : t('试跑这一题', 'Try this case')}
            </Button>
          </section>
        ) : (
          <Combined data={data} />
        )}
      </div>

      {dialog && (
        <Popup
          wide={dialog === 'paper'}
          close={() => show('')}
          title={
            {
              link: t('补充重排回执','Attach reranking receipt'),
              config: t('检查试跑配置','Check trial setup'),
              detail: t('步骤详情', 'Step details'),
              raw: t('模拟回执', 'Demo receipt'),
              info: t('试跑条件', 'Conditions'),
              paper: t('核对原文', 'Review evidence'),
            }[dialog]
          }
        >
          {dialog==='link'&&<Link8 d={data}/>}
          {dialog==='config'&&<Expired8 d={data}/>}
          {dialog === 'detail' && (
            <>
              <Detail data={data} index={selected} />
              <p>{finding}</p>
            </>
          )}
          {dialog === 'raw' && (
            <>
              <pre className="p8raw">{JSON.stringify(receipt, null, 2)}</pre>
              <button
                className="p8link"
                onClick={() => show(matchMedia('(max-width:900px)').matches ? 'detail' : '')}
              >
                <ChevronLeft />
                {t('步骤详情', 'Step details')}
              </button>
            </>
          )}
          {dialog === 'paper' && <Evidence data={data} />}
          {dialog === 'info' && (
            <div className="p8detail">
              <h3>
                {id} · {question}
              </h3>
              {[
                t('年度财报问答 · v3', 'Annual report Q&A · v3'),
                rule,
                black?t('财报助手 v1.3 · 仅返回回答和引用','Finance assistant v1.3 · Answer and citation only'):t('财报助手 v1.3 · SDK 采集', 'Finance assistant v1.3 · SDK capture'),
                t('仅检索 2024 年度报告', 'Retrieval limited to the 2024 annual report'),
                t(
                  '模拟数据，不调用助手，不计费。刷新后重置。',
                  'Local demo only. No agent calls or charges. Reload to reset.',
                ),
              ].map((x) => (
                <p key={x}>{x}</p>
              ))}
            </div>
          )}
        </Popup>
      )}
    </div>
  )
}
