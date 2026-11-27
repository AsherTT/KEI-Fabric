import { cases as homeCases, change, passed } from '../home/cases'

const caseDetails = {
  本期收入: {
    id: 'FIN-01', title: '本期收入', input: '本期收入是多少？',
    page: '第 2 页', source: '本期收入为 120 万元。', rule: 'RULE-01 · 金额与单位等价',
  },
  本期支出: {
    id: 'FIN-02', title: '本期支出', input: '本期支出是多少？',
    page: '第 3 页', source: '本期支出为 30 万元。', rule: 'RULE-01 · 金额与单位等价',
  },
  引用位置: {
    id: 'FIN-03', title: '引用位置', input: '收入数字来自报告哪一页？',
    page: '第 2 页', source: '收入披露位于财务摘要第 2 页。', rule: '引用页码一致',
  },
  缺少利润数据: {
    id: 'FIN-04', title: '资料不足', input: '能否从给定材料确定本期利润？',
    page: '材料范围', source: '材料列出收入和支出，未提供直接计算利润所需的口径。', rule: '资料范围与拒答',
  },
} satisfies Record<(typeof homeCases)[number]['name'], {
  id: string; title: string; input: string; page: string; source: string; rule: string
}>

const caseStatus = { 退化: '新增退化', 修复: '已修复', 持平: '保持通过' } as const

export const cases = homeCases.map((row) => ({
  ...caseDetails[row.name],
  base: row.previous,
  candidate: row.current,
  basePass: row.previous === row.expected,
  candidatePass: row.current === row.expected,
  status: caseStatus[change(row)],
  reason: row.evidence,
}))

type CompletedRun = {
  id: string
  title: string
  version: string
  state: '已完成' | '连接失败'
  passed: number
  total: number
  cost: number
  date: string
  input: string
}

const history: [number, string, string, number, number, number, string][] = [
  [1048, '候选版全量回归', 'v1.4', passed('current'), cases.length, 86, '2026-11-24T16:42:00+08:00'],
  [1047, '基准版全量回归', 'v1.3', passed('previous'), cases.length, 74, '2026-11-24T16:38:00+08:00'],
  [1046, '候选版连接检查', 'v1.4', 0, 0, 0, '2026-11-24T16:31:00+08:00'],
]

const inputById: Partial<Record<number, string>> = {
  1048: '按固定四题核对候选版本。',
  1047: '以同一套题和规则运行基准版本。',
  1046: '检查文档页检索连接。示例中连接超时，未生成模型回答。',
}

export const exampleRuns: CompletedRun[] = history.map(([id, title, version, count, total, cost, date]) => ({
  id: 'RUN-' + id,
  title,
  version,
  state: total ? '已完成' : '连接失败',
  passed: count,
  total,
  cost,
  date,
  input: inputById[id] ?? '根据固定财务摘要执行「' + title + '」，记录用例判定和费用。',
}))
