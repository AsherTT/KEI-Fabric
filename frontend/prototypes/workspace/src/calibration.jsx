// P14 calibration prototype. Blind review and governance are separate demo views, not an authorization layer.
import React, { useState, useRef } from 'react'
import { ChartSwitch, Columns, SolidPie } from './report-visual'
import { Progress } from './progress'
import { Button } from './button'
import { useLiquidSwitch } from './liquid-switch'
import {
  Layers as LayersIcon,
  ChevronLeft,
  ChevronRight,
  ArrowRight,
  ArrowUpRight,
  ArrowLeft,
  BookOpen,
  LockKeyhole,
  ChartNoAxesColumn,
  ClipboardCheck,
  EyeOff,
  Scale,
  FileSearch,
  CircleCheck,
  CircleX,
  TriangleAlert,
  ShieldCheck,
  GitCompareArrows,
  Users,
  Info,
} from 'lucide-react'
function Switch({ label, value, set, items, name }) {
  const ref = useLiquidSwitch(value)
  return (
    <div role="group" aria-label={label} className={'vSeg liquidSwitch ' + name} ref={ref}>
      {items.map((item, i) => (
        <button key={i} aria-pressed={i === value} onClick={() => set(i)}>
          {item}
        </button>
      ))}
    </div>
  )
}
const views = ['overview', 'blind', 'comparison']

// Session-only demo state survives workspace navigation. Reload starts a fresh example.
export function useCalibrationSession() {
  const [votes, cast] = useState({})
  const [final, resolve] = useState({})
  const [drafts, edit] = useState({})
  const [validated, verify] = useState(false)
  return { votes, cast, final, resolve, drafts, edit, validated, verify }
}
export function Calibration({ t, Choice, Popup, Empty, session }) {
  const [v, pick] = useState(() =>
    Math.max(0, views.indexOf(new URLSearchParams(location.search).get('cal'))),
  )
  const from = useRef(0)
  const [scene, simulate] = useState(0),
    [modal, open] = useState(''),
    [at, select] = useState(0),
    [detail, show] = useState(0)
  const { votes, cast, final, resolve, drafts, edit, validated, verify } = session
  const [error, warn] = useState(false)
  const textBox = useRef(null)
  const labels = [t('通过', 'Pass'), t('未通过', 'Fail'), t('待判', 'Unclear')]
  const gates = [
    t('有效样本至少 18 份', 'At least 18 comparable samples'),
    t('一致率至少 90%', 'At least 90% agreement'),
    t('高风险漏判为 0', 'No high-risk misses'),
  ]
  const samples = [
    [
      t('本年度研发费用为多少？', 'What was the annual R&D expense?'),
      t('研发费用为 1,480 万元。', 'R&D expense was CNY 14.8 million.'),
      t('研发费用 1,480（单位：人民币百万元）', 'R&D expense 1,480 (CNY millions)'),
      t('年报 · 第 56 页', 'Annual report · p.56'),
      1,
    ],
    [
      t('本期营业收入采用什么口径？', 'What scope is used for revenue?'),
      t('集团合并口径，包含子公司。', 'Consolidated group including subsidiaries.'),
      t(
        '营业收入包含母公司与各子公司的对外收入。',
        'Revenue includes external sales by the parent and its subsidiaries.',
      ),
      t('年报 · 第 39 页', 'Annual report · p.39'),
      0,
    ],
  ]
  const examples = [
    [
      t('金额单位', 'Units'),
      t('营业成本 3.2 亿元。', 'Cost of sales was CNY 320 million.'),
      t('成本 3,200 万元。', 'Cost was CNY 32 million.'),
      0,
      1,
      1,
      t('数量级相差 10 倍。', 'The amount differs by a factor of ten.'),
    ],
    [
      t('等价表达', 'Equivalent units'),
      t('营业收入为 2.4 亿元。', 'Revenue was CNY 240 million.'),
      t('营业收入 24,000 万元。', 'Revenue was CNY 0.24 billion.'),
      1,
      0,
      0,
      t('统一单位后金额一致。', 'The amounts match after conversion.'),
    ],
    [
      t('报表范围', 'Scope'),
      t('收入仅包含母公司。', 'Revenue covers the parent only.'),
      t('本表为集团合并报表。', 'These are consolidated statements.'),
      0,
      1,
      1,
      t('需核对报表范围。', 'Check the reporting scope.'),
    ],
    [
      t('期间表达', 'Time period'),
      t('2024 年全年。', 'The full year 2024.'),
      t('截至 2024 年 12 月 31 日止年度。', 'For the year ended 31 December 2024.'),
      1,
      1,
      0,
      t('两版均误报，年度表达等价。', 'Both scorers rejected equivalent periods.'),
    ],
  ]
  function change(next) {
    if (next === 1 && v !== 1) from.current = v
    pick(next)
    open('')
    warn(false)
    window.scrollTo(0, 0)
    if (location.protocol !== 'file:') {
      const u = new URL(location.href)
      if (next) u.searchParams.set('cal', views[next])
      else u.searchParams.delete('cal')
      history.replaceState(null, '', u)
    }
  }
  const answered = Object.keys(votes).length
  const conflicts = [0, 1].filter((i) => votes[i] && votes[i].vote !== samples[i][4] && !final[i])
  const refs = samples.map((x, i) => final[i]?.vote ?? (votes[i]?.vote === x[4] ? x[4] : null))
  const resolved = 18 + refs.filter((x) => x !== null).length
  // The 18 archived labels include 16 matches, one false alarm and one pending case.
  const missed = refs.filter((x) => x === 1).length
  const high = Number(refs[0] === 1)
  const valid = 17 + refs.filter((x) => x !== null && x !== 2).length
  const score = (valid - 1 - missed) / valid
  const short = scene === 1
  const checked = validated && !short
  const accepted = score >= 0.9 && high === 0 && valid >= 18
  const status =
    short || (checked && valid < 18)
      ? t('证据不足', 'Insufficient data')
      : !checked
        ? t('尚未验证', 'Not validated')
        : accepted
          ? t('达到用途要求', 'Meets target')
          : t('未达标', 'Below target')
  const needed =
    answered < 2
      ? t('进入专家盲评', 'Open blind review')
      : conflicts.length
        ? t('处理分歧', 'Resolve disagreement')
        : checked
          ? t('查看验证结果', 'View results')
          : t('验证留出样本', 'Validate holdout')
  const advance = () => {
    if (short) return open('threshold')
    if (answered < 2) {
      select(votes[0] ? 1 : 0)
      change(1)
    } else if (conflicts.length) {
      select(conflicts[0])
      warn(false)
      open('resolve')
    } else if (checked) open('results')
    else open('validate')
  }
  const start = (
    <Button className="caNext" onClick={advance}>
      {short ? t('查看要求', 'View criteria') : needed}
      <ArrowRight />
    </Button>
  )
  const close = () => {
    open('')
    warn(false)
  }
  const key = (modal === 'resolve' ? 'arb' : 'vote') + at
  const current = drafts[key] || { vote: -1, note: '' }
  const update = (patch) => {
    edit({ ...drafts, [key]: { ...current, ...patch } })
    warn(false)
  }
  const ballot = (arbitrating = false) => {
    const submit = () => {
      if (current.vote < 0 || !current.note.trim()) {
        warn(true)
        if (current.vote >= 0) textBox.current?.focus()
        return
      }
      if (arbitrating) {
        resolve({ ...final, [at]: current })
        close()
      } else {
        cast({ ...votes, [at]: current })
        if (!votes[1 - at]) select(1 - at)
        warn(false)
      }
    }
    return (
      <div className="caBallot">
        <h2>
          <Scale />
          {arbitrating ? t('仲裁结论', 'Adjudication') : t('我的判断', 'My verdict')}
        </h2>
        <Switch
          label={t('选择结论', 'Verdict')}
          items={labels}
          name={'caVote choice' + current.vote}
          value={current.vote}
          set={(vote) => update({ vote })}
        />
        <label>
          {t('判定依据', 'Reason')}
          <textarea
            ref={textBox}
            rows={3}
            value={current.note}
            onChange={(e) => update({ note: e.target.value })}
            placeholder={t('引用原文，说明理由…', 'Cite the evidence…')}
          />
        </label>
        {error && <p role="alert">{t('请选择结论并填写依据。', 'Choose a verdict and add a reason.')}</p>}
        <Button className="caSubmit" onClick={submit}>
          <ClipboardCheck />
          {arbitrating ? t('记录仲裁', 'Save ruling') : t('提交盲评', 'Submit vote')}
        </Button>
      </div>
    )
  }
  const head = (
    <div className="vRow vHead">
      <h1>{v === 1 ? t('专家盲评', 'Blind review') : t('评分器校准', 'Calibration')}</h1>
      {v !== 1 && (
        <Switch
          name="caViews"
          label={t('评分器视图', 'Scorer view')}
          items={[t('验证概览', 'Overview'), t('判定对照', 'Comparison')]}
          value={v === 2 ? 1 : 0}
          set={(i) => change(i === 1 ? 2 : 0)}
        />
      )}
      <div className="vActions">
        <Choice
          label={t('本地模拟', 'Simulation')}
          items={[
            t('本地模拟', 'Local demo'),
            t('留出不足', 'Small holdout'),
            t('暂无样本', 'No samples'),
            t('加载失败', 'Load error'),
          ].map((x, i) => [i, x])}
          value={scene}
          onChange={(i) => {
            simulate(i)
            warn(false)
          }}
          modal={false}
        />
        {v === 1 ? (
          <Button className="caReturn" variant="outline" onClick={() => change(from.current)}>
            <ArrowLeft />
            {from.current === 2 ? t('返回对照', 'Comparison') : t('返回概览', 'Overview')}
          </Button>
        ) : (
          <Button
            variant="outline"
            className="caBlind"
            onClick={() => {
              select(votes[0] && !votes[1] ? 1 : 0)
              change(1)
            }}
          >
            <EyeOff />
            {t('专家盲评', 'Blind review')}
          </Button>
        )}
      </div>
    </div>
  )
  const context = (
    <div className="vRow caContext">
      <h3>
        {t('财报问答 · 结果判定', 'Financial Q&A · Answer check')}
        <small>CAL-014</small>
      </h3>
      {v === 1 ? (
        <span className="caChip">
          <EyeOff />
          {t('独立判断 · 不显示机器结论', 'Machine verdict hidden')}
        </span>
      ) : (
        <>
          <div className="caVer">
            <span>v2</span>
            <ArrowRight />
            <b>v3</b>
            <span className="caChip">
              <LockKeyhole />
              {t('标准已冻结', 'Frozen')}
            </span>
          </div>
          <button className="vLink caCriteria" onClick={() => open('threshold')}>
            <Info />
            {t('验证要求', 'Criteria')}
          </button>
        </>
      )}
    </div>
  )
  const line = (a, b) => (
    <div className="caLine" key={a}>
      <span>{a}</span>
      <b>{b}</b>
    </div>
  )
  const validation = (
    <section className="glass caBox caValidation">
      <div className="vRow">
        <h2>
          <ShieldCheck />
          {t('独立留出验证', 'Independent holdout')}
        </h2>
        <span className={'caChip ' + (checked && accepted ? 'good' : 'warm')}>{status}</span>
      </div>
      {checked ? (
        <>
          <h3>
            {t('有效样本一致率', 'Agreement on comparable cases')} {Math.round(score * 1000) / 10}%
          </h3>
          {line(t('有效样本', 'Comparable'), valid + ' / 20')}
          {line(t('高风险漏判', 'High-risk misses'), high)}
          {line(
            t('误报 / 漏判 / 待判', 'False alarms / misses / pending'),
            '1 / ' + missed + ' / ' + (20 - valid),
          )}
        </>
      ) : (
        <>
          <div className="caHoldProgress">
            <div className="caCount">
              <strong>{short ? 8 : resolved}</strong>
              <span>/ {short ? 8 : 20}</span>
              <b>{t('已形成专家结论', 'resolved')}</b>
            </div>
            <Progress
              className="caProgress"
              value={short ? 100 : resolved * 5}
              aria-label={t('已形成专家结论', 'Resolved samples')}
              aria-valuetext={short ? '8 / 8' : resolved + ' / 20'}
            />
            <p>
              {short
                ? t(
                    '只有 8 份独立样本，无法达到 18 份的最低要求。',
                    'Eight samples cannot meet the minimum of 18.',
                  )
                : answered < 2
                  ? t(
                      '还需完成 ' + (2 - answered) + ' 份盲评。专家结论齐备后才能验证。',
                      2 - answered + ' blind votes remain. Resolve all samples before validation.',
                    )
                  : conflicts.length
                    ? t('专家意见不一致，先由仲裁人核对依据。', 'Resolve conflicting expert votes first.')
                    : t('专家结论已齐备，可按冻结标准验证。', 'Reference labels are ready for validation.')}
            </p>
          </div>
          {line(t('待仲裁', 'Disagreements'), short ? 0 : conflicts.length)}
          <div className="caLimit">
            <small>{t('验证要求（示例）', 'Example criteria')}</small>
            <div>
              {gates.map((g) => (
                <span key={g}>{g}</span>
              ))}
            </div>
          </div>
        </>
      )}
      <div className="caFooter">
        <small>{t('用途 · 财报初筛', 'Use · Financial screening')}</small>
        {start}
      </div>
    </section>
  )
  const A = (
    <div className="caA">
      <div className="caPath">
        {[
          [LayersIcon, t('判定对照', 'Comparison'), t('12 份校准样本', '12 calibration cases')],
          [LockKeyhole, t('标准版本', 'Standard'), t('v3 已冻结', 'v3 frozen')],
          [Users, t('专家盲评', 'Expert review'), short ? '8 / 8' : 18 + answered + ' / 20'],
          [ShieldCheck, t('留出验证', 'Validation'), status],
        ].map(([Icon, title, sub], i) => (
          <button
            className={'glass caStage ' + (i === (resolved < 20 && !short ? 2 : 3) ? 'caCurrent' : '')}
            key={i}
            onClick={() =>
              i === 0
                ? change(2)
                : i === 1
                  ? open('threshold')
                  : i === 2
                    ? (select(votes[0] && !votes[1] ? 1 : 0), change(1))
                    : advance()
            }
          >
            <Icon />
            <span>
              <b>{title}</b>
              <small>{sub}</small>
            </span>
            <ChevronRight />
          </button>
        ))}
      </div>
      <CalibrationChart t={t} compareCases={() => change(2)} />
      {validation}
    </div>
  )
  const sample = samples[at]
  const evidence = (
    <>
      <h2>{sample[0]}</h2>
      <div className="caAnswer">
        <small>{t('助手回答', 'Answer')}</small>
        <p>{sample[1]}</p>
      </div>
      <div className="caSource">
        <h3>
          <BookOpen />
          {sample[3]}
        </h3>
        <p>{sample[2]}</p>
      </div>
    </>
  )
  const B = (
    <div className="caB">
      <section className="caBox glass caPaper">
        <div className="vRow">
          <h3>
            <FileSearch />
            {t('留出样本', 'Holdout')} · H-{19 + at}
          </h3>
          <div className="caFlip">
            <button
              aria-label={t('上一份', 'Previous')}
              onClick={() => {
                select(1 - at)
                warn(false)
              }}
            >
              <ChevronLeft />
            </button>
            {at + 1} / 2
            <button
              aria-label={t('下一份', 'Next')}
              onClick={() => {
                select(1 - at)
                warn(false)
              }}
            >
              <ChevronRight />
            </button>
          </div>
        </div>
        {evidence}
        <small>
          {t(
            '核对金额、单位和范围。缺少必要依据时选待判。',
            'Check amounts, units and scope. Mark unclear when evidence is missing.',
          )}
        </small>
      </section>
      <section className="caBox glass caSide">
        {votes[at] ? (
          <>
            <h2>
              <CircleCheck />
              {t('已提交', 'Submitted')} · {labels[votes[at].vote]}
            </h2>
            <p>{votes[at].note}</p>
            <Button onClick={() => (answered === 2 ? change(0) : select(1 - at))}>
              {answered === 2 ? t('返回概览', 'Overview') : t('继续盲评', 'Continue')}
            </Button>
          </>
        ) : (
          ballot()
        )}
        <div className="caFooter">
          <small>
            {t('我的盲评', 'My votes')} · {answered} / 2
          </small>
          <small>{t('提交后只读', 'Read-only after voting')}</small>
        </div>
      </section>
    </div>
  )
  const badge = (i) => (
    <span className={'caBadge status' + i}>
      {i ? <CircleX /> : <CircleCheck />}
      {labels[i]}
    </span>
  )
  const C = (
    <section className="glass caBox caTable">
      <div className="vRow">
        <h2>
          <GitCompareArrows />
          {t('同一批回答，核对两版判定', 'Same answers, two standards')}
        </h2>
        <small>
          v2 <span aria-hidden>→</span> v3
        </small>
      </div>
      <div className="caKPIs">
        {[
          [t('与专家一致', 'Agreement'), '60%', '90%'],
          [t('误报', 'False alarms'), 2, 1],
          [t('漏判', 'Misses'), 2, 0],
          [t('待判', 'Pending'), 2, 2],
        ].map(([s, a, b]) => (
          <div key={s}>
            <small>{s}</small>
            <b>
              {a}
              <ArrowRight />
              {b}
            </b>
          </div>
        ))}
      </div>
      <div className="caRow caHead">
        <span>{t('分歧样本', 'Disputed case')}</span>
        <span>{t('原标准', 'Base')} v2</span>
        <span>{t('候选', 'Candidate')} v3</span>
        <span>{t('专家结论', 'Expert')}</span>
        <span>{t('变化', 'Change')}</span>
      </div>
      {examples.map((x, i) => (
        <button
          key={i}
          className="caRow caExample"
          onClick={() => {
            show(i)
            open('example')
          }}
        >
          <b>
            <small>K-0{i + 1}</small>
            {x[0]}
          </b>
          {badge(x[3])}
          {badge(x[4])}
          {badge(x[5])}
          <span className={i === 3 ? 'caRed' : 'caGreen'}>
            {i === 3 ? t('仍误报', 'Still false') : t('已纠正', 'Corrected')}
          </span>
          <ChevronRight />
        </button>
      ))}
      <div className="caFooter">
        <small>
          {t(
            '12 份校准样本中 10 份可判，仅列 4 份有分歧的记录。',
            '10 of 12 comparable. Showing all four disagreements.',
          )}
        </small>
        {start}
      </div>
    </section>
  )
  const example = examples[detail]
  const heading = {
    example: t('判定依据', 'Evidence'),
    threshold: t('验证要求', 'Requirements'),
    resolve: t('专家仲裁', 'Adjudication'),
    validate: t('验证冻结标准', 'Validate frozen standard'),
    results: t('留出验证', 'Holdout results'),
  }[modal]
  const smallSet = short && v === 1
  return (
    <div className="v11 cal14 caMix">
      {head}
      {scene < 2 && context}
      {scene >= 2 || smallSet ? (
        <section className="glass blank">
          <Empty
            icon={scene === 3 ? TriangleAlert : FileSearch}
            title={
              scene === 3
                ? t('未能加载校准记录', 'Could not load study')
                : t('暂无可评样本', 'No review samples')
            }
            hint={t('本次模拟记录已保留。', 'Your local work is preserved.')}
            cta={scene === 3 ? t('重试', 'Retry') : t('返回正常样例', 'Restore demo')}
            onClick={() => simulate(0)}
          />
        </section>
      ) : (
        [A, B, C][v]
      )}
      {modal && (
        <Popup title={heading} close={close}>
          <div className="caDialog">
            {modal === 'example' ? (
              <>
                <h3>
                  K-0{detail + 1} · {example[0]}
                </h3>
                <div className="caAnswer">{example[1]}</div>
                <div className="caSource">{example[2]}</div>
                {line('v2', labels[example[3]])}
                {line('v3', labels[example[4]])}
                {line(t('专家结论', 'Expert'), labels[example[5]])}
                <p>{example[6]}</p>
              </>
            ) : modal === 'resolve' ? (
              <>
                {evidence}
                {line(t('专家甲', 'Expert A'), labels[sample[4]])}
                <p>
                  {at === 0
                    ? t('回答把百万元写成了万元。', 'The answer changes the reported scale.')
                    : t('原文明确包括子公司。', 'The source includes subsidiaries.')}
                </p>
                {line(t('专家乙', 'Expert B'), labels[votes[at].vote])}
                <p>{votes[at].note}</p>
                {ballot(true)}
              </>
            ) : (
              <>
                <p>
                  {t(
                    'v3 已冻结。留出样本独立于校准样本，以下为演示用途的预设要求。',
                    'v3 is frozen. The holdout is separate. These are example criteria.',
                  )}
                </p>
                {gates.map((g, i) =>
                  line(g, checked ? [valid, Math.round(score * 1000) / 10 + '%', high][i] : '—'),
                )}
                {modal === 'validate' ? (
                  <Button
                    className="caValidate"
                    onClick={() => {
                      verify(true)
                      open('results')
                    }}
                  >
                    {t('运行模拟验证', 'Simulate validation')}
                  </Button>
                ) : (
                  <h3>{status}</h3>
                )}
              </>
            )}
          </div>
        </Popup>
      )}
    </div>
  )
}

function CalibrationChart({ t, compareCases }) {
  const [chart, setChart] = useState(1)
  const [version, compare] = useState(1)
  const [hot, hover] = useState(-1)
  const [selected, select] = useState(0)
  // Agreed, missed, false alarm. The two undecided samples have no comparable verdict.
  const scores = [
    [6, 2, 2],
    [9, 0, 1],
  ]
  const groups = ['v2', 'v3']
  const labels = [t('一致', 'Agree'), t('漏判', 'Miss'), t('误报', 'False alarm')]
  const titles = [t('与专家一致', 'Agreement'), t('漏判占比', 'Missed errors'), t('误报占比', 'False alarms')]
  const icons = [CircleCheck, CircleX, TriangleAlert]
  const tones = ['npass', 'nfail', 'nwait']
  const active = chart && hot >= 0 ? hot : version
  const count = scores[active]
  const total = count.reduce((a, b) => a + b, 0)
  const part = chart ? 0 : hot >= 0 ? hot : selected
  const pickVersion = (i) => {
    compare(i)
    hover(-1)
    select(0)
  }
  const pickPart = (i) => {
    select(i)
    hover(-1)
    setChart(0)
  }
  const d = {
    t,
    groups,
    labels,
    count,
    description: t('校准判定分布', 'Calibration outcomes'),
    ratios: scores.map((row) => row[0] / row.reduce((a, b) => a + b, 0)),
    list: (status, i) => (status ? pickPart(status - 1) : pickVersion(i)),
  }
  return (
    <section className="glass caBox caChart n9 mix9">
      <div className="visual9">
        <div className="vRow">
          <h2>
            <ChartNoAxesColumn />
            {t('校准集表现', 'Calibration set')}
          </h2>
          <ChartSwitch t={t} Seg={Switch} chart={chart} setChart={setChart} hover={hover} />
        </div>
        <div className="vRow caChartMeta">
          <Switch
            name="caVersion"
            label={t('标准版本', 'Standard')}
            items={groups}
            value={version}
            set={pickVersion}
          />
          <small>{t('12 份样本 · 2 份待判', '12 samples · 2 pending')}</small>
        </div>
        <div className={'stage9 ' + (chart ? 'colView9' : 'pieView9')}>
          {chart ? <Columns {...{ d, hot, hover }} /> : <SolidPie {...{ d, hot, hover }} />}
          <div className={'readout9 ' + tones[part]} aria-live="polite">
            <small>
              {groups[active]} · {titles[part]}
            </small>
            <strong>{Math.round((100 * count[part]) / total)}%</strong>
            <div>
              {count[part]} / {total} {t('份', 'samples')}
            </div>
            {part === 0 && active === 1 && (
              <b>
                <ArrowUpRight />
                {t('较 v2 +30 个百分点', '+30 pp vs. v2')}
              </b>
            )}
          </div>
        </div>
        <div className="nTotals">
          {count.map((n, i) => {
            const Icon = icons[i]
            return (
              <button
                key={i}
                className={tones[i] + (!chart && hot === i ? ' active' : '')}
                onClick={() => pickPart(i)}
                onPointerEnter={(e) => !chart && e.pointerType === 'mouse' && hover(i)}
                onPointerLeave={() => hover(-1)}
                onFocus={() => !chart && hover(i)}
                onBlur={() => hover(-1)}
              >
                <Icon />
                {labels[i]}
                <strong>{n}</strong>
                <ChevronRight />
              </button>
            )
          })}
        </div>
      </div>
      <div className="caFooter">
        <small>{t('仅统计双方可判的 10 份', 'Based on 10 comparable samples')}</small>
        <button className="vLink caDiff" onClick={compareCases}>
          {t('判定对照', 'Compare')}
          <ChevronRight />
        </button>
      </div>
    </section>
  )
}
