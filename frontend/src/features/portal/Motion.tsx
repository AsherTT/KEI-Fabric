import { useLayoutEffect, useRef } from 'react'
import type { RefObject } from 'react'

export const assetViews = ['quality', 'schema', 'lineage', 'runs'] as const
export const wantsLessMotion = () => matchMedia('(prefers-reduced-motion: reduce)').matches
const easing = 'cubic-bezier(.18,.76,.16,1)'

// An interruptible, single piece of ink travels between controls or rows.
export function MovingMark({ host, selector, version, vertical = false }: {
  host: RefObject<HTMLElement | null>
  selector: string
  version: string
  vertical?: boolean
}) {
  const mark = useRef<HTMLSpanElement>(null)
  const previous = useRef<{ position: number; length: number } | null>(null)
  const flight = useRef<Animation | null>(null)
  useLayoutEffect(() => {
    const element = mark.current
    const container = host.current ?? element?.parentElement
    if (!container || !element) return
    function place(animate: boolean) {
      const item = container!.querySelector<HTMLElement>(selector)
      if (!item) {
        flight.current?.cancel()
        previous.current = null
        element!.hidden = true
        return
      }
      const parentBox = container!.getBoundingClientRect()
      const box = item.getBoundingClientRect()
      const position = vertical
        ? box.top - parentBox.top + container!.scrollTop - container!.clientTop
        : box.left - parentBox.left + container!.scrollLeft - container!.clientLeft
      const length = vertical ? box.height : box.width
      if (previous.current?.position === position && previous.current?.length === length) return
      const before = element!.getBoundingClientRect()
      const old = vertical ? before.top - parentBox.top + container!.scrollTop - container!.clientTop
        : before.left - parentBox.left + container!.scrollLeft - container!.clientLeft
      const oldSize = vertical ? before.height : before.width
      const transform = (n: number) => (vertical ? 'translateY(' : 'translateX(') + n + 'px)'
      const dimension = vertical ? 'height' : 'width'
      const wasVisible = previous.current !== null && !element!.hidden
      previous.current = { position, length }
      flight.current?.cancel()
      element!.hidden = false
      element!.style[dimension] = length + 'px'
      element!.style.transform = transform(position)
      if (animate && wasVisible && !wantsLessMotion()) {
        const stretch = Math.min(16, Math.abs(position - old) * .1)
        flight.current = element!.animate([
          { transform: transform(old), [dimension]: oldSize + 'px' },
          { transform: transform(old + (position - old) * .72), [dimension]: length + stretch + 'px', offset: .48 },
          { transform: transform(position), [dimension]: length + 'px' },
        ], { duration: vertical ? 270 : 370, easing })
      }
    }
    place(true)
    const observer = new ResizeObserver(() => place(false))
    observer.observe(container)
    const item = container.querySelector(selector)
    if (item) observer.observe(item)
    return () => observer.disconnect()
  }, [host, selector, version, vertical])
  return <span ref={mark} aria-hidden="true" className={vertical ? 'row-mark' : 'tab-mark'} />
}
