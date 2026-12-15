import { useLayoutEffect, useRef } from 'react'

// Measure unequal segments after layout. Keep the same indicator across changes.
export function useLiquidSwitch(value) {
  const ref = useRef(null)
  useLayoutEffect(() => {
    const group = ref.current
    if (!group) return
    const measure = () => {
      const item = group.querySelector('button[aria-pressed=true],button[data-state=active]')
      if (!item || !item.offsetWidth) return
      const left = item.offsetLeft
      const previous = parseFloat(group.style.getPropertyValue('--start'))
      if (previous !== left) group.dataset.forward = String(left > previous)
      group.style.setProperty('--start', left + 'px')
      group.style.setProperty('--end', (group.clientWidth - left - item.offsetWidth) + 'px')
    }
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(group)
    group.querySelectorAll('button').forEach(button => observer.observe(button))
    return () => observer.disconnect()
  }, [value])
  return ref
}
