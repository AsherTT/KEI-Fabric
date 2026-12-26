import { useQuery } from '@tanstack/react-query'
import { ArrowLeft, ArrowRight, ChevronRight } from 'lucide-react'
import { useLayoutEffect, useRef } from 'react'
import { Link, useLocation } from 'react-router'
import {
  overviewReviewResultKey, readOverviewReview, readOverviewReviews,
  type OverviewResultRef, type OverviewReview, type OverviewReviewCursor,
} from '@/api/client'
import { Button } from '@/components/ui/button'
import { OverviewLoad, type Copy } from './OverviewDetails'
import { overviewDate } from './OverviewTrend'
import { humanReviewHref } from './analysisRoutes'
import { workspaceHref, type WorkspaceLanguage } from './workspaceNavigation'

type ReviewList = { kind: 'reviews'; result?: OverviewResultRef; closed?: boolean; pages?: OverviewReviewCursor[] }
export type ReviewPanel = ReviewList | { kind: 'review'; id: string; continuation?: number; list?: ReviewList }

export type ReviewOpen = (panel: ReviewPanel, focus: string) => void

export function useOverviewReviewQueue(project: string, user: string, enabled: boolean) {
  return useQuery({
    queryKey: ['overview-reviews', project, user],
    queryFn: ({ signal }) => readOverviewReviews(project, signal),
    enabled, refetchOnMount: 'always', refetchOnWindowFocus: 'always',
  })
}

function reviewState(state: OverviewReview['state'], t: Copy) {
  if (state === 'open') return t('待复核', 'Open')
  return state === 'closed' ? t('已结', 'Closed') : t('已撤销', 'Revoked')
}

export function ReviewRows({ items, prefix, open }: {
  items: OverviewReview[]; prefix: string; open: (item: OverviewReview, focus: string) => void
}) {
  return <div className="p01-review-list">{items.map(item => {
    const id = prefix + '-' + item.id
    return <button className="p01-review-row" type="button" key={item.id} id={id}
      onClick={() => open(item, id)}>
      <span>{item.case_id}</span><strong>{item.case_title}</strong><ChevronRight aria-hidden="true" />
    </button>
  })}</div>
}

function reviewScopeUnavailable(t: Copy) {
  return t('尚未确认本机人工复核来源。', 'The local review source has not been confirmed.')
}

export function ReviewQueue({ queue, retry, open, t }: {
  queue: ReturnType<typeof useOverviewReviewQueue>; retry: () => void; open: ReviewOpen; t: Copy
}) {
  const data = queue.isError || queue.isFetching ? undefined : queue.data
  return <>
    <div className="p01-row p01-review-title">
      <h2>{t('待人工复核', 'Pending reviews')}</h2>
      {data?.connected && <button className="p01-pill p01-review-all" id="p01-review-all" type="button"
        onClick={() => open({ kind: 'reviews' }, 'p01-review-all')}>
        {t(`全部 ${data.total} 项`, `All ${data.total}`)} <ChevronRight aria-hidden="true" />
      </button>}
    </div>
    <OverviewLoad pending={queue.isPending || queue.isFetching} error={queue.isFetching ? null : queue.error}
      retry={retry} t={t}>
      {data && (data.connected ? <>
        {data.items?.length ? <ReviewRows items={data.items.slice(0, 4)} prefix="p01-review"
          open={(item, focus) => open({ kind: 'review', id: item.id }, focus)} /> : <>
          <p className="p01-notice">{t('当前无可见的开放复核项。', 'No visible open reviews.')}</p>
          <button type="button" id="p01-review-history" className="p01-link"
            onClick={() => open({ kind: 'reviews', closed: true }, 'p01-review-history')}>
            {t('查看已结记录', 'View closed reviews')} <ArrowRight aria-hidden="true" />
          </button>
        </>}
        {data.resume ? <Button id="p01-review-resume" className="p01-review-resume" onClick={() => {
          const item = data.resume!
          open({ kind: 'review', id: item.id, continuation: item.revision }, 'p01-review-resume')
        }}><span>{t('继续复核 ', 'Resume review · ')}{data.resume.case_id}</span><ArrowRight aria-hidden="true" /></Button>
          : data.items?.[0] ? (() => {
            const firstItem = data.items![0]
            return <Button id="p01-review-continue" className="p01-review-resume" onClick={() => {
              open({ kind: 'review', id: firstItem.id }, 'p01-review-continue')
            }}><span>{t('继续复核', 'Continue review')}</span><ArrowRight aria-hidden="true" /></Button>
          })() : null}
      </> : <p className="p01-notice">{reviewScopeUnavailable(t)}</p>)}
    </OverviewLoad>
  </>
}

export function ReviewListDetails({ project, user, panel, select, returnFocus, t }: {
  project: string; user: string; panel: ReviewList; select: (next: ReviewPanel) => void
  returnFocus: string | undefined; t: Copy
}) {
  const pages = panel.pages ?? []
  const cursor = pages.at(-1)
  const result = useQuery({
    queryKey: ['overview-review-list', project, user, panel.result, panel.closed, cursor],
    queryFn: ({ signal }) => readOverviewReviews(project, signal, { ...panel, after: cursor }),
    retryOnMount: false, refetchOnMount: 'always', refetchOnWindowFocus: 'always',
  })
  const page = result.isError || result.isFetching ? undefined : result.data
  const restored = useRef(false)
  useLayoutEffect(() => {
    if (!returnFocus || !page || restored.current) return
    restored.current = true
    document.getElementById(returnFocus)?.focus()
  }, [page, returnFocus])
  return <>
    <div className="p01-row p01-review-tabs">
      <button type="button" className="p01-link" aria-pressed={!panel.closed}
        onClick={() => select({ ...panel, closed: false, pages: [] })}>{t('待复核', 'Open')}</button>
      <button type="button" className="p01-link" aria-pressed={Boolean(panel.closed)}
        onClick={() => select({ ...panel, closed: true, pages: [] })}>{t('已结与撤销', 'Closed and revoked')}</button>
    </div>
    <div key={String(Boolean(panel.closed)) + ':' + (cursor?.id ?? '')} className="kei-panel-enter">
    <OverviewLoad pending={result.isPending || result.isFetching} error={result.error} retry={result.refetch} t={t}>
      {page && (page.restart ? <button type="button" className="p01-link"
        onClick={() => select({ ...panel, pages: [] })}>{t('复核范围已变化，重新读取', 'Reviews have changed. Reload')}</button>
        : page.connected ? <>
          {page.items?.length ? <ReviewRows items={page.items} prefix="p01-review-detail"
            open={item => select({ kind: 'review', id: item.id, list: panel })} />
            : <p className="p01-notice">{panel.closed ? t('暂无可见的已结或撤销记录。', 'No visible closed or revoked reviews.')
              : t('当前无可见的开放复核项。', 'No visible open reviews.')}</p>}
          <div className="p01-row">
            {cursor && <button type="button" className="p01-link"
              onClick={() => select({ ...panel, pages: pages.slice(0, -1) })}>{t('前一页', 'Previous page')}</button>}
            {page.next && <button type="button" className="p01-link"
              onClick={() => select({ ...panel, pages: [...pages, page.next!] })}>{t('后一页', 'Next page')}</button>}
          </div>
        </> : <p className="p01-notice">{reviewScopeUnavailable(t)}</p>)}
    </OverviewLoad>
    </div>
  </>
}

export function ReviewEvidenceDetails({ project, user, panel, language, t }: {
  project: string; user: string; panel: Extract<ReviewPanel, { kind: 'review' }>; language: WorkspaceLanguage; t: Copy
}) {
  const location = useLocation()
  const result = useQuery({
    queryKey: ['overview-review-detail', project, user, panel.id, panel.continuation],
    queryFn: ({ signal }) => readOverviewReview(project, panel.id, panel.continuation, signal),
    retryOnMount: false, refetchOnMount: 'always', refetchOnWindowFocus: 'always',
  })
  const detail = result.isError || result.isFetching ? undefined : result.data
  const returnFocus = location.state?.analysisFocus?.anchor === 'p01-formal-review'
  useLayoutEffect(() => {
    if (detail && returnFocus) document.getElementById('p01-formal-review')?.focus({ preventScroll: true })
  }, [detail, returnFocus])
  return <OverviewLoad pending={result.isPending || result.isFetching} error={result.error} retry={result.refetch} t={t}>
    {detail && <div className="p01-review-evidence">
      <div className="p01-row"><strong>{detail.item.case_id} · {reviewState(detail.item.state, t)}</strong>
        <span>{detail.item.assignment === 'mine' ? t('由我复核', 'Assigned to me')
          : detail.item.assignment === 'assigned' ? t('已指派', 'Assigned') : t('未指派', 'Unassigned')}</span>
      </div>
      <p>{detail.evidence.question}</p>
      <Link className="p01-link" id="p01-formal-review" to={workspaceHref(humanReviewHref(project, {
        result: overviewReviewResultKey(detail.evidence.anchor), item: panel.id,
        revision: detail.item.revision, case_id: detail.item.case_id,
      }), language)} state={{ analysisReturn: { href: location.pathname + location.search,
        anchor: 'p01-formal-review', top: window.scrollY, p01: location.state?.p01 } }}>
        {t('打开人工复核', 'Open human review')} <ArrowRight aria-hidden="true" />
      </Link>
      <h3>{t('原始答复', 'Original answer')}</h3>
      <p className="p01-answer">{detail.evidence.answer.text}</p>
      <h3>{t('原始依据', 'Recorded evidence')}</h3>
      <dl className="p01-source">
        <dt>{t('评测结果', 'Evaluation result')}</dt><dd>{detail.evidence.anchor.id}{detail.evidence.anchor.variant && ' · ' + detail.evidence.anchor.variant}</dd>
        {detail.evidence.report_id && <><dt>{t('原始报告', 'Original report')}</dt><dd>{detail.evidence.report_id}</dd></>}
        <dt>{t('评测集与规则', 'Test set and rule')}</dt><dd>{detail.evidence.suite_id} · {detail.evidence.suite_version_id} / {detail.evidence.rule_id} · {detail.evidence.rule_version_id}</dd>
        <dt>{t('运行与答复步骤', 'Run and answer step')}</dt><dd>{detail.evidence.anchor.run_id} · {detail.evidence.anchor.answer_step}</dd>
        <dt>{t('检查项', 'Check')}</dt><dd>{detail.evidence.anchor.criterion} · {detail.evidence.check_reason}</dd>
        <dt>{t('判定条件', 'Criterion')}</dt><dd>{detail.evidence.condition}</dd>
        {detail.evidence.expected && <><dt>{t('标准答案', 'Expected answer')}</dt><dd>{detail.evidence.expected}</dd></>}
        {detail.evidence.source && <><dt>{t('标准出处', 'Source material')}</dt>
          <dd>{detail.evidence.source.title} · {detail.evidence.source.page}<br />{detail.evidence.source.text}</dd></>}
        {detail.evidence.answer.citation && <><dt>{t('答复引用', 'Answer citation')}</dt>
          <dd>{detail.evidence.answer.citation.source_id} · {detail.evidence.answer.citation.page}</dd></>}
      </dl>
      <h3>{t('复核记录', 'Review history')}</h3>
      <ul className="p01-review-history">{detail.history.map(event => <li key={event.revision}>
        {event.action === 'assign' ? t('归属更新', 'Assignment updated')
          : event.action === 'reopen' ? t('已复开', 'Reopened') : reviewState(event.state, t)}
        {' · '}{overviewDate(event.received_at, language)}
      </li>)}</ul>
    </div>}
  </OverviewLoad>
}

export function BackToReviews({ back, t }: { back: () => void; t: Copy }) {
  return <button type="button" className="p01-link" onClick={back}><ArrowLeft aria-hidden="true" />
    {t('返回复核列表', 'Back to reviews')}</button>
}
