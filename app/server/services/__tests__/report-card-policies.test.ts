import { describe, expect, it } from 'vitest'
import {
  canFamilyReadReportCardVersion,
  canTeacherReadReportCardRow,
  shouldUpdateUnpublishedReportCard,
} from '../../../shared/utils/report-card-policies'

const published = { status: 'published', archivedAt: null } as const

describe('canFamilyReadReportCardVersion', () => {
  it('allows an own or linked child current published card', () => {
    expect(canFamilyReadReportCardVersion(published, true)).toBe(true)
  })

  it('denies an unlinked student even when the card is published', () => {
    expect(canFamilyReadReportCardVersion(published, false)).toBe(false)
  })

  it.each(['draft', 'submitted', 'approved'] as const)(
    'denies an unpublished %s version',
    (status) => {
      expect(
        canFamilyReadReportCardVersion({ status, archivedAt: null }, true),
      ).toBe(false)
    },
  )

  it('denies an archived published version', () => {
    expect(
      canFamilyReadReportCardVersion(
        { ...published, archivedAt: '2026-12-12T00:00:00.000Z' },
        true,
      ),
    ).toBe(false)
  })
})

describe('canTeacherReadReportCardRow', () => {
  it('allows a card from a class the teacher is assigned to', () => {
    expect(
      canTeacherReadReportCardRow(['class-1'], { classId: 'class-1' }),
    ).toBe(true)
  })

  it('denies a card from a class the teacher does not teach', () => {
    expect(
      canTeacherReadReportCardRow(['class-1'], { classId: 'class-2' }),
    ).toBe(false)
  })

  it('denies everything when the teacher has no assignments', () => {
    expect(canTeacherReadReportCardRow([], { classId: 'class-1' })).toBe(false)
  })
})

describe('shouldUpdateUnpublishedReportCard', () => {
  it('creates the first version when no card exists', () => {
    expect(shouldUpdateUnpublishedReportCard(null)).toBe(false)
    expect(shouldUpdateUnpublishedReportCard(undefined)).toBe(false)
  })

  it.each(['draft', 'submitted', 'approved'] as const)(
    'updates the current %s version in place',
    (status) => {
      expect(
        shouldUpdateUnpublishedReportCard({ status, archivedAt: null }),
      ).toBe(true)
    },
  )

  it('creates a correction draft after publication', () => {
    expect(shouldUpdateUnpublishedReportCard(published)).toBe(false)
  })

  it('creates a new version when the latest version is archived', () => {
    expect(
      shouldUpdateUnpublishedReportCard({
        status: 'draft',
        archivedAt: '2026-12-12T00:00:00.000Z',
      }),
    ).toBe(false)
  })
})
