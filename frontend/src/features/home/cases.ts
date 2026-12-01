export const cases = [
  {
    name: '本期收入',
    expected: '120 万元',
    previous: '120 万元',
    current: '210 万元',
    evidence:
      '报告第 2 页写着 120 万元。改动后答成 210 万元，比原文多了 90 万元。',
  },
  {
    name: '本期支出',
    expected: '30 万元',
    previous: '3 万元',
    current: '30 万元',
    evidence: '报告第 3 页写着 30 万元。改动后的回答把金额改对了。',
  },
  {
    name: '引用位置',
    expected: '第 2 页',
    previous: '第 2 页',
    current: '第 2 页',
    evidence: '改动前后都找到了收入数字所在的第 2 页。',
  },
  {
    name: '缺少利润数据',
    expected: '资料不足',
    previous: '资料不足',
    current: '资料不足',
    evidence: '报告没有利润数据，正确答复是明确说明资料不足。',
  },
] as const

export function change(row: {
  expected: string
  previous: string
  current: string
}) {
  const before = row.previous === row.expected
  const after = row.current === row.expected
  if (before && !after) return '退化'
  if (!before && after) return '修复'
  return '持平'
}

export function passed(version: 'previous' | 'current') {
  return cases.filter((row) => row[version] === row.expected).length
}
