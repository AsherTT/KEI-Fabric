import React from 'react'
import {
  Pagination,
  PaginationContent,
  PaginationItem,
  PaginationLink,
  PaginationNext,
  PaginationPrevious,
} from './pagination'

// Run board and review share compact and numbered layouts. Review can skip cleared pages.
export function Pager({ t, number, size, count, onPage, label, short = false, available, Choice }) {
  const total = Math.ceil(count / size)
  const pages = available ?? Array.from({ length: total }, (_, i) => i + 1)
  if (pages.length < 2) return null
  const current = Math.min(number, total)
  const index = pages.indexOf(current)
  const prev = t('上一页', 'Previous')
  const next = t('下一页', 'Next')
  const numbers = pages.filter((_, i) =>
    pages.length <= 5 || i === 0 || i === pages.length - 1 || Math.abs(i - index) <= 1
  )
  const jump = (compact) => {
    if (!Choice) return compact
      ? <span className="pages7" aria-live="polite">{current} / {total}</span>
      : <span aria-hidden>…</span>
    const title = t('跳页', 'Jump to page')
    return (
      <div className={compact ? 'pageCount' : 'pageGap'} title={title}>
        <Choice label={title} items={pages.map(n => [n, n + ' / ' + total])}
          value={current} onChange={onPage} align="center" modal={false}>
          {compact ? null : '…'}
        </Choice>
      </div>
    )
  }
  return (
    <Pagination className="paging7" aria-label={label}>
      <PaginationContent>
        <PaginationItem>
          <PaginationPrevious aria-label={label + ' · ' + prev} title={prev} disabled={index === 0}
            onClick={() => onPage(pages[index - 1])} />
        </PaginationItem>
        {short ? <PaginationItem>{jump(true)}</PaginationItem> : numbers.map((n, i) => (
          <React.Fragment key={n}>
            {i > 0 && pages.indexOf(numbers[i - 1]) + 1 < pages.indexOf(n) &&
              <PaginationItem>{jump(false)}</PaginationItem>}
            <PaginationItem>
              <PaginationLink isActive={n === current} aria-label={t('第 ' + n + ' 页', 'Page ' + n)}
                onClick={() => onPage(n)}>{n}</PaginationLink>
            </PaginationItem>
          </React.Fragment>
        ))}
        <PaginationItem>
          <PaginationNext aria-label={label + ' · ' + next} title={next} disabled={index === pages.length - 1}
            onClick={() => onPage(pages[index + 1])} />
        </PaginationItem>
      </PaginationContent>
    </Pagination>
  )
}