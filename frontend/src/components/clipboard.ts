export async function copyText(value: string, trigger: Pick<HTMLElement, 'isConnected' | 'closest'>): Promise<boolean> {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(value)
      return true
    }
  } catch {
    // A browser may expose the Clipboard API but deny permission for this write.
  }

  if (!trigger.isConnected) return false
  const previous = document.activeElement
  const field = document.createElement('textarea')
  field.readOnly = true
  field.value = value
  field.style.cssText = 'position:fixed;inset:0 auto auto 0;opacity:0;pointer-events:none'
  try {
    // A modal dialog makes fields appended to the document body inert.
    const host = trigger.closest('dialog[open]') ?? document.body
    host.append(field)
    field.focus({ preventScroll: true })
    field.select()
    return document.execCommand('copy')
  } catch {
    return false
  } finally {
    field.remove()
    if (previous instanceof HTMLElement) previous.focus({ preventScroll: true })
  }
}
