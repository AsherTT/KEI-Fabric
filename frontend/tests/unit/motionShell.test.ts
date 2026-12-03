import assert from 'node:assert/strict'
import test from 'node:test'
import { copyText } from '../../src/components/clipboard.ts'
import { staggerRow } from '../../src/features/portal/staggerRows.ts'

test('错峰索引只分配给前八行，最后一行在 182 毫秒开始', () => {
  for (let index = 0; index < 8; index++) {
    assert.deepEqual(staggerRow(index), {
      'data-stagger-index': index, style: { '--row-delay': `${26 * index}ms` },
    })
  }
  assert.equal(staggerRow(8), undefined)
  assert.equal(staggerRow(49), undefined)
})

test('复制保留完整工程值，异步拒绝后已卸载的按钮不会触发降级写入', async () => {
  const digest = '0123456789abcdef'.repeat(4)
  const writes: string[] = []
  const original = Object.getOwnPropertyDescriptor(navigator, 'clipboard')
  let denied = false
  Object.defineProperty(navigator, 'clipboard', { configurable: true, value: {
    async writeText(value: string) {
      if (denied) throw new Error('denied')
      writes.push(value)
    },
  } })
  try {
    const trigger = { isConnected: true, closest: () => null }
    assert.equal(await copyText(digest, trigger), true)
    denied = true
    trigger.isConnected = false
    assert.equal(await copyText('another value', trigger), false)
    assert.deepEqual(writes, [digest])
  } finally {
    if (original) Object.defineProperty(navigator, 'clipboard', original)
    else Reflect.deleteProperty(navigator, 'clipboard')
  }
})
