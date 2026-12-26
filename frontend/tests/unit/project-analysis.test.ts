import assert from 'node:assert/strict'
import test from 'node:test'
import { clockSpan, pairStats, pieAngles, rate, reportStats, type Pair, type Question } from '../../src/features/portal/analysisStats.ts'

test('R3 uses one ordinary frozen question per sample and keeps the judged denominator independent', () => {
  const rows: Question[] = [
    { id: 'F1', category: 'basis', status: 'passed' }, { id: 'F2', category: 'basis', status: 'failed' },
    { id: 'F3', category: 'basis', status: 'pending' }, { id: 'F4', category: 'basis', status: 'missing' },
    { id: 'T1', category: 'time', status: 'passed' }, { id: 'T2', category: 'time', status: 'passed' },
    { id: 'T3', category: 'time', status: 'failed' }, { id: 'C1', category: 'citation', status: 'pending' },
    { id: 'F1', category: 'basis', status: 'passed' }, { id: 'F1', category: 'basis', status: 'passed', controlled: true },
  ]
  const all = reportStats(rows, false)
  const decided = reportStats(rows, true)
  assert.deepEqual(all.all.map(item => item.id), ['F1', 'F2', 'F3', 'F4', 'T1', 'T2', 'T3', 'C1'])
  assert.deepEqual(decided.decided.map(item => item.id), ['F1', 'F2', 'T1', 'T2', 'T3'])
  assert.deepEqual(decided.categories.get('time')?.map(item => item.id), ['T1', 'T2', 'T3'])
  assert.equal(decided.categories.has('citation'), false)
  assert.equal(rate(all.counts.passed, all.scoped.length), 37.5)
  assert.equal(rate(decided.counts.passed, decided.scoped.length), 60)
  assert.deepEqual(pieAngles(all.distribution).map(item => item.degrees), [135, 90, 90, 45])
  assert.deepEqual(pieAngles(decided.distribution).map(item => item.degrees), [216, 144])
  assert.deepEqual(all.controlled.map(item => item.id), ['F1'])
  assert.equal(rate(0, 1), 0)
  assert.equal(rate(0, 0), null)
  assert.deepEqual(pieAngles(reportStats([], false).distribution), [])
})

test('C2 question-level flows conserve seven participating identities and exclude the other three', () => {
  const rows: [string, Pair['state'], Pair['baseline_result'], Pair['candidate_result']][] = [
    ['A', 'effective', 'passed', 'passed'], ['B', 'effective', 'failed', 'passed'],
    ['C', 'effective', 'passed', 'failed'], ['D', 'effective', 'failed', 'failed'],
    ['E', 'pending', 'passed', 'pending'], ['F', 'pending', 'pending', 'failed'],
    ['G', 'pending', 'pending', 'pending'], ['H', 'unpaired', 'passed', null],
    ['J', 'different', 'passed', 'passed'], ['K', 'missing', 'passed', null],
  ]
  const pairs = rows.map(([case_id, state, baseline_result, candidate_result]) => ({ case_id, state, baseline_result,
    candidate_result, critical: ['C', 'H', 'K'].includes(case_id) }))
  const stats = pairStats([...pairs, pairs[1]])
  assert.deepEqual([stats.pairs.length, stats.effective.length, stats.groups.get('pending')?.length], [10, 4, 3])
  assert.deepEqual([...stats.groups.get('unpaired')!, ...stats.groups.get('different')!, ...stats.groups.get('missing')!]
    .map(pair => pair.case_id), ['H', 'J', 'K'])
  assert.deepEqual(stats.left, [3, 2, 2])
  assert.deepEqual(stats.right, [2, 3, 2])
  assert.deepEqual(stats.flows.flatMap(flow => flow.cases.map(item => item.case_id)).sort(), ['A', 'B', 'C', 'D', 'E', 'F', 'G'])
  assert.deepEqual([stats.baseline, stats.candidate, stats.difference, stats.net], [2, 2, 0, 0])
  assert.deepEqual(stats.improvement.map(pair => pair.case_id), ['B'])
  assert.deepEqual(stats.regressions.filter(pair => pair.critical).map(pair => pair.case_id), ['C'])
  const noDecidedPair = pairStats([pairs[4], pairs[9]])
  assert.equal(noDecidedPair.difference, null)
  assert.equal(noDecidedPair.net, null)
  assert.deepEqual(noDecidedPair.flows.flatMap(flow => flow.cases.map(item => item.case_id)), ['E'])
})

test('D3 overlapping steps use the observed wall-clock window', () => {
  assert.equal(clockSpan([{ from: 2000, to: 2300 }, { from: 2000, to: 2500 }]), 500)
  assert.equal(clockSpan([{ from: 2000, to: 2000 }]), 0)
  assert.equal(clockSpan([]), undefined)
})
