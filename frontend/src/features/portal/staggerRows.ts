import type { CSSProperties } from 'react'

export function staggerRow(index: number) {
  if (index >= 8) return
  return {
    'data-stagger-index': index,
    style: { '--row-delay': `${index * 26}ms` } as CSSProperties,
  }
}
