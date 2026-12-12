import type { ReportCard } from '../types'

export type ReportCardVersionState = Pick<
  ReportCard,
  'status' | 'archivedAt'
>

/** Families can only read the current published version of a linked card. */
export function canFamilyReadReportCardVersion(
  card: ReportCardVersionState,
  ownsStudent: boolean,
): boolean {
  return ownsStudent && card.status === 'published' && !card.archivedAt
}

/**
 * Teachers may only read cards for classes they are assigned to teach
 * (README §7), matching the exam/result scoping in the exams service.
 */
export function canTeacherReadReportCardRow(
  taughtClassIds: readonly string[],
  card: Pick<ReportCard, 'classId'>,
): boolean {
  return taughtClassIds.includes(card.classId)
}

/** Draft regeneration updates in place; published/archived cards need a new version. */
export function shouldUpdateUnpublishedReportCard(
  latest: ReportCardVersionState | null | undefined,
): boolean {
  return Boolean(
    latest && !latest.archivedAt && latest.status !== 'published',
  )
}
