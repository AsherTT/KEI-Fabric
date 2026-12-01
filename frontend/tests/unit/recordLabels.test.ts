import test from 'node:test'
import assert from 'node:assert/strict'
import { distinctRecordLabels, normalizeDisplayLabel } from '../../src/features/portal/recordLabels.ts'

test('显示标签按 HTML 空白折叠规则规范化并消歧同名与空白差异项', () => {
  assert.equal(normalizeDisplayLabel('  本期\t\r\n  支出  '), '本期 支出')
  assert.deepEqual(
    distinctRecordLabels(['核对 支出', '核对 支出', '核对  支出', '核对\n支出']),
    [
      '核对 支出（第 1 条）',
      '核对 支出（第 2 条）',
      '核对 支出（第 3 条）',
      '核对 支出（第 4 条）',
    ],
  )
  assert.deepEqual(
    distinctRecordLabels(['核对 支出', '核对  支出', '核对  支出（第 1 条）']),
    [
      '核对 支出（第 2 条）',
      '核对 支出（第 3 条）',
      '核对 支出（第 1 条）',
    ],
  )
})
