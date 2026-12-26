import type { CalibrationCounts, SampleReview } from '../../api/client.ts'

export type AgreementMetrics = {
  agreed: number
  missed: number
  falsePositive: number
  pending: number
  compared: number
  total: number
  ratePercent: number | null
}

/** Compute exact agreement statistics from backend CalibrationCounts without guessing a zero denominator. */
export function calibrationAgreementMetrics(counts: CalibrationCounts | null | undefined): AgreementMetrics {
  if (!counts) {
    return { agreed: 0, missed: 0, falsePositive: 0, pending: 0, compared: 0, total: 0, ratePercent: null }
  }
  const agreed = counts.detected + counts.correct_pass
  const missed = counts.false_negative
  const falsePositive = counts.false_positive
  const pending = counts.scorer_pending + counts.reference_pending
  const compared = counts.compared
  const ratePercent = compared > 0 ? (agreed / compared) * 100 : null
  return {
    agreed,
    missed,
    falsePositive,
    pending,
    compared,
    total: counts.total,
    ratePercent,
  }
}

export function formatAgreementPercent(ratePercent: number | null, noDataLabel: string): string {
  if (ratePercent === null) return noDataLabel
  return `${ratePercent.toFixed(1)}%`
}

export function calibrationAgreementDeltaPp(
  before: CalibrationCounts | null | undefined,
  after: CalibrationCounts | null | undefined,
): number | null {
  const b = calibrationAgreementMetrics(before)
  const a = calibrationAgreementMetrics(after)
  if (b.ratePercent === null || a.ratePercent === null) return null
  return Math.round((a.ratePercent - b.ratePercent) * 10) / 10
}

/** Return samples that have all reviewer votes submitted, split verdicts, and no adjudication yet. */
export function pendingDisagreements(samples: SampleReview[], reviewerCount: number): SampleReview[] {
  return samples.filter(item => {
    if (item.adjudication || item.resolution) return false
    if (item.votes.length < reviewerCount) return false
    const verdicts = new Set(item.votes.map(vote => vote.ballot.verdict))
    return verdicts.size > 1
  })
}

export function calibrationPieStops(metrics: AgreementMetrics): string | null {
  if (metrics.compared <= 0) return null
  const segments: [string, number][] = [
    ['#317b6a', metrics.agreed],
    ['#b94d5a', metrics.missed],
    ['#b47a2a', metrics.falsePositive],
  ]
  let current = 0
  const stops: string[] = []
  for (const [color, count] of segments) {
    if (count <= 0) continue
    const deg = (count / metrics.compared) * 360
    const next = current + deg
    stops.push(`${color} ${current.toFixed(2)}deg ${next.toFixed(2)}deg`)
    current = next
  }
  return stops.length ? `conic-gradient(${stops.join(', ')})` : null
}

export function shortCalibrationCode(id: string): string {
  return 'CAL-' + id.slice(0, 6).toUpperCase()
}
