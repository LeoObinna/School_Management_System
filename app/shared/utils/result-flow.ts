/**
 * Result workflow policy (§6 / §18).
 *
 * draft -> submitted -> approved -> published, one step at a time. The
 * shared approval trail decides who may approve; this module only
 * defines the legal status sequence.
 */
import type { ResultStatus } from '../types'

const RESULT_ORDER: readonly ResultStatus[] = [
  'draft',
  'submitted',
  'approved',
  'published',
]

export function canTransitionResult(
  from: ResultStatus,
  to: ResultStatus,
): boolean {
  const fromIndex = RESULT_ORDER.indexOf(from)
  const toIndex = RESULT_ORDER.indexOf(to)
  if (fromIndex === -1 || toIndex === -1) return false
  return toIndex === fromIndex + 1
}
