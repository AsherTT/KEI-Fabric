import { useEffect, useLayoutEffect, useRef } from 'react'

// Measure unequal segmented controls after layout and maintain a single liquid indicator
// across selection, language, count, and viewport changes without an initial fly-in flash.
export function useLiquidSwitch<T extends HTMLElement = HTMLDivElement>(value: string | number, signature?: string) {
  const ref = useRef<T>(null)
  const previousLeft = useRef<number | null>(null)

  useEffect(() => {
    if (!ref.current || ref.current.dataset.animated === 'true') return
    let raf2 = 0
    const raf1 = requestAnimationFrame(() => {
      raf2 = requestAnimationFrame(() => {
        if (ref.current) ref.current.dataset.animated = 'true'
      })
    })
    return () => {
      cancelAnimationFrame(raf1)
      cancelAnimationFrame(raf2)
    }
  }, [value, signature])

  useLayoutEffect(() => {
    const group = ref.current
    if (!group) return

    const measure = () => {
      const item = group.querySelector<HTMLElement>(
        'button[aria-pressed="true"], button[data-state="active"], button[data-state="on"], button[data-state="checked"], a[aria-current="page"]',
      )
      if (!item || !item.offsetWidth) {
        group.dataset.unselected = 'true'
        return
      }
      delete group.dataset.unselected
      const left = item.offsetLeft
      const right = Math.max(0, group.clientWidth - left - item.offsetWidth)
      if (previousLeft.current !== null && Math.abs(left - previousLeft.current) > 0.5) {
        group.dataset.forward = String(left > previousLeft.current)
      }
      previousLeft.current = left
      group.style.setProperty('--start', left + 'px')
      group.style.setProperty('--end', right + 'px')
      group.dataset.ready = 'true'
    }

    measure()
    if (typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver(measure)
    observer.observe(group)
    group.querySelectorAll<HTMLElement>('button, a').forEach(node => observer.observe(node))
    return () => observer.disconnect()
  }, [value, signature])

  return ref
}
