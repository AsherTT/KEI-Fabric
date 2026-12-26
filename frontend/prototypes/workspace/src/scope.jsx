import React, { useState } from 'react'
import { ChevronRight, ShieldCheck, LockKeyhole, ScanLine, MessageSquare, Clock3, PlugZap } from 'lucide-react'
const hasSteps = (x) => [1, 2].includes(x.level)
const historical = (x) => x.kind >= 2
const granted = (x, dev, read) => !historical(x) && !read && (x.allow || dev)
const describe = (t, x, dev, read) =>
  historical(x)
    ? t('复查已有回答', 'Review only')
    : granted(x, dev, read)
      ? t('可以试跑', 'Can run')
      : t('无试跑权限', 'No run access')
function facts(t, x, dev, read, sources) {
  const live = granted(x, dev, read)
  return [
    [PlugZap, t('接入方式', 'Connection'), sources[x.kind], t('示例回执 · FIN-04', 'Sample · FIN-04')],
    [
      live ? ShieldCheck : LockKeyhole,
      t('当前权限', 'Your access'),
      describe(t, x, dev, read),
      historical(x)
        ? t('历史记录不能发起新调用。', 'No new calls from history.')
        : read
          ? t('可看已有记录，不能发起试跑。', 'Review existing data only.')
          : x.allow
            ? t('已向项目成员开放试跑。', 'Shared with members.')
            : t('仅开发者可试跑。', 'Developer runs only.'),
    ],
    [
      MessageSquare,
      t('回答和引用', 'Answer and citation'),
      x.level ? t('可核对原文', 'Source available') : t('仅有回答', 'Answer only'),
      x.level
        ? t('已有回答引用第 17 页，参考资料在第 42 页。', 'Answer cites p.17. Reference is on p.42.')
        : t('可以核对回答内容，无法检查引用。', 'Check content only. No citation was captured.'),
    ],
    [
      ScanLine,
      t('执行过程', 'Execution'),
      x.level === 2
        ? t('5 / 5 步', '5 / 5 steps')
        : x.level === 1
          ? t('4 / 5 步', '4 / 5 steps')
          : t('未采集', 'Unavailable'),
      x.level === 2
        ? t('已记录检索、重排与生成等步骤。', 'Includes retrieval, reranking and generation.')
        : x.level === 1
          ? t('重排回执缺失，无法确定丢失发生在哪一步。', 'No rerank event. Exact cause unknown.')
          : t('缺少内部步骤，无法定位出错环节。', 'Cannot identify the failing step.'),
    ],
    [
      Clock3,
      t('耗时与费用', 'Time and cost'),
      !hasSteps(x)
        ? t('未知', 'Unknown')
        : x.meter
          ? t('2.55 秒 · 估算 ¥0.034', '2.55 s · Est. ¥0.034')
          : t('仅有耗时', 'Time only'),
      !hasSteps(x)
        ? t('没有计量记录，费用未知。', 'No timing or usage data.')
        : x.meter
          ? t('上次试跑的模型费用估算，不含评分费用。', 'Model estimate for the last trial, excluding grading.')
          : t('没有用量和单价，不能计算费用。', 'Usage and price unavailable.'),
    ],
  ]
}
function Detail({ ctx }) {
  const { t, x, dev, read, sources, Popup, close } = ctx
  return (
    <Popup title={x.v + ' · ' + t('接入与证据', 'Connection and evidence')} close={close}>
      <div className="facts6">
        {facts(t, x, dev, read, sources).map(([Icon, key, value, text], i) => (
          <div key={i}>
            <b>
              <Icon />
              {key}
            </b>
            <strong>{value}</strong>
            <small>{text}</small>
          </div>
        ))}
      </div>
      <small>
        {t(
          'FIN-04 是模拟记录。能试跑不代表回答正确。',
          'FIN-04 is a sample. Run access does not imply answer quality.',
        )}
      </small>
    </Popup>
  )
}
function Summary({ ctx }) {
  const { t, x, dev, read, sources } = ctx
  return (
    <div className="list6">
      {facts(t, x, dev, read, sources).map(([Icon, k, v], i) => (
        <div
          key={i}
          className={
            'line6 ' +
            ([false, !granted(x, dev, read), !x.level, x.level !== 2, !hasSteps(x) || !x.meter][i] ? 'weak6' : '')
          }
        >
          <span>
            <Icon />
            {k}
          </span>
          <b>{v}</b>
        </div>
      ))}
    </div>
  )
}
export function Scope({ ctx }) {
  const { t, x, openTrace, dev, read } = ctx
  const [showDetail, set] = useState(false)
  return (
    <section className="glass area scope6" aria-label={t('版本能力', 'Version capabilities')}>
      <div className="spread">
        <h2>{t('可以评测什么', 'Evaluation scope')}</h2>
        <button className="link" onClick={() => set(true)}>
          {t('查看依据', 'Evidence')}
          <ChevronRight />
        </button>
      </div>
      <Summary ctx={ctx} />
      <div className="end6">
        <small>
          {x.v} · {t('FIN-04 · 接入不代表答对', 'FIN-04 · Access only')}
        </small>
        {hasSteps(x) ? (
          <button className="link" onClick={() => openTrace()}>
            {t('查看执行过程', 'Trace')}
            <ChevronRight />
          </button>
        ) : (
          <small>{describe(t, x, dev, read)}</small>
        )}
      </div>
      {showDetail && <Detail ctx={{ ...ctx, close: () => set(false) }} />}
    </section>
  )
}
