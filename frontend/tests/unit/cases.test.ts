import test from 'node:test'
import assert from 'node:assert/strict'
import { cases, change, passed } from '../../src/features/home/cases.ts'

test('相同总分仍识别新增错误及修复', () => {
  assert.equal(passed('previous'), 3)
  assert.equal(passed('current'), 3)
  assert.deepEqual(
    cases.map((row) => change(row)),
    ['退化', '修复', '持平', '持平'],
  )
})
