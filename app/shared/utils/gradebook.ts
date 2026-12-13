/**
 * Gradebook policy (Phase 3).
 *
 * Totals, averages and class positions are derived here — never taken
 * from a client payload. The service layer feeds these helpers with the
 * authoritative fixed-point score rows so the same rules are testable
 * without a database.
 */

export interface ScoreLine {
  /** Score ×100 (e.g. 8550 for 85.50). */
  score: number
  /** Maximum ×100 (e.g. 10000 for 100.00). */
  maxScore: number
}

/**
 * Weighted percentage across score lines: total score ÷ total maximum.
 * Returns 0 when nothing has been marked.
 */
export function percentageFromScoreLines(lines: readonly ScoreLine[]): number {
  let total = 0
  let max = 0
  for (const line of lines) {
    total += line.score
    max += line.maxScore
  }
  return max > 0 ? (total / max) * 100 : 0
}

/** Rounds to `decimals` places (half-up on positive values). */
export function roundTo(value: number, decimals = 2): number {
  const factor = 10 ** decimals
  return Math.round(value * factor) / factor
}

export interface RankedEntry {
  id: string
  percentage: number
}

/**
 * Competition ranking: equal percentages share a position and the next
 * distinct percentage skips the tied places (1, 2, 2, 4). Percentages
 * are compared at two decimals so fixed-point rounding cannot split a
 * genuine tie.
 */
export function rankByPercentage(
  entries: readonly RankedEntry[],
): Map<string, number> {
  const sorted = [...entries].sort(
    (a, b) => roundTo(b.percentage) - roundTo(a.percentage),
  )
  const positions = new Map<string, number>()
  let lastPercentage: number | null = null
  let lastPosition = 0
  sorted.forEach((entry, index) => {
    const percentage = roundTo(entry.percentage)
    if (lastPercentage !== null && percentage === lastPercentage) {
      positions.set(entry.id, lastPosition)
      return
    }
    lastPercentage = percentage
    lastPosition = index + 1
    positions.set(entry.id, lastPosition)
  })
  return positions
}

export interface StudentPosition {
  position: number
  outOf: number
}

/**
 * The student's competition position within the ranked cohort, or null
 * when they have no marked scores.
 */
export function positionFor(
  entries: readonly RankedEntry[],
  studentId: string,
): StudentPosition | null {
  const ranked = entries.filter((entry) => entry.percentage > 0)
  if (ranked.length === 0) {
    return null
  }
  const positions = rankByPercentage(ranked)
  const position = positions.get(studentId)
  if (position === undefined) {
    return null
  }
  return { position, outOf: ranked.length }
}
