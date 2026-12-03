import { useEffect, useRef, useState } from 'react'
import { Check, Copy } from 'lucide-react'
import { copyText } from './clipboard'

type CopyProps = { value: string; label: string }

export function CopyButton({ value, label }: CopyProps) {
  const [feedback, setFeedback] = useState('')
  const timeout = useRef<number | undefined>(undefined)
  const sequence = useRef(0)
  useEffect(() => () => {
    sequence.current++
    window.clearTimeout(timeout.current)
  }, [])

  async function copy(trigger: HTMLButtonElement) {
    const request = ++sequence.current
    const copied = await copyText(value, trigger)
    if (request !== sequence.current) return
    window.clearTimeout(timeout.current)
    setFeedback(copied ? '已复制' : '复制失败，请手动复制')
    timeout.current = window.setTimeout(() => setFeedback(''), 1600)
  }

  return <span className="copy-control" data-copied={feedback === '已复制' || undefined}>
    <button type="button" aria-label={'复制' + label} title={'复制' + label}
      onClick={event => void copy(event.currentTarget)}>
      <Copy size={14} aria-hidden="true" /><Check size={14} aria-hidden="true" />
    </button>
    <span className="copy-feedback" aria-live="polite" aria-atomic="true">{feedback}</span>
  </span>
}

export function CopyValue({ value, label }: CopyProps) {
  return <span className="copy-value"><code>{value}</code><CopyButton key={value} value={value} label={label} /></span>
}
