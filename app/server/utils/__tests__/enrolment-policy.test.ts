import { describe, expect, it } from 'vitest'
import {
  ONBOARDING_TEMPLATE,
  admissionCardNumber,
  canIssueOffer,
  formatAdmissionNumber,
  offerAnswerState,
  offerIsLapsed,
} from '../enrolment-policy'

describe('formatAdmissionNumber', () => {
  it('pads the sequence and upper-cases the campus code', () => {
    expect(formatAdmissionNumber('vcs', 2026, 7)).toBe('VCS/2026/0007')
    expect(formatAdmissionNumber('MAIN', 2026, 1234)).toBe('MAIN/2026/1234')
  })

  it('strips punctuation from the campus code', () => {
    expect(formatAdmissionNumber('vc-s 1', 2026, 1)).toBe('VCS1/2026/0001')
  })

  it('falls back to SCH for an unusable code', () => {
    expect(formatAdmissionNumber('   ', 2026, 1)).toBe('SCH/2026/0001')
  })

  it('rejects sequence values below one', () => {
    expect(() => formatAdmissionNumber('VCS', 2026, 0)).toThrow()
    expect(() => formatAdmissionNumber('VCS', 2026, 1.5)).toThrow()
  })
})

describe('admissionCardNumber', () => {
  it('gives the student and each guardian distinct numbers', () => {
    expect(admissionCardNumber('VCS/2026/0001', 'student')).toBe(
      'VCS-2026-0001-S-V1',
    )
    expect(admissionCardNumber('VCS/2026/0001', 'guardian', 1, 2)).toBe(
      'VCS-2026-0001-G2-V1',
    )
  })

  it('changes when a card is re-issued', () => {
    expect(admissionCardNumber('VCS/2026/0001', 'student', 2)).toBe(
      'VCS-2026-0001-S-V2',
    )
  })
})

describe('offer policy', () => {
  it('only offers from accepted or waitlisted applications', () => {
    expect(canIssueOffer('accepted')).toBe(true)
    expect(canIssueOffer('waitlisted')).toBe(true)
    expect(canIssueOffer('applied')).toBe(false)
    expect(canIssueOffer('enrolled')).toBe(false)
    expect(canIssueOffer('withdrawn')).toBe(false)
  })

  it('reports an issued offer as answerable until it expires', () => {
    const now = new Date('2026-12-13T00:00:00.000Z')
    expect(
      offerAnswerState('issued', '2026-12-20T00:00:00.000Z', now),
    ).toBe('accept')
    expect(
      offerAnswerState('issued', '2026-12-12T23:59:59.000Z', now),
    ).toBe('expired')
  })

  it('keeps repeated answers idempotent and closes terminal offers', () => {
    const now = new Date('2026-12-13T00:00:00.000Z')
    expect(offerAnswerState('accepted', '2026-12-20T00:00:00.000Z', now)).toBe(
      'accept',
    )
    expect(offerAnswerState('declined', '2026-12-20T00:00:00.000Z', now)).toBe(
      'decline',
    )
    expect(offerAnswerState('withdrawn', '2026-12-20T00:00:00.000Z', now)).toBe(
      'not_open',
    )
  })

  it('detects an offer that lapsed but is still marked issued', () => {
    const now = new Date('2026-12-13T00:00:00.000Z')
    expect(offerIsLapsed('issued', '2026-12-12T00:00:00.000Z', now)).toBe(true)
    expect(offerIsLapsed('issued', '2026-12-14T00:00:00.000Z', now)).toBe(false)
    expect(offerIsLapsed('accepted', '2026-12-12T00:00:00.000Z', now)).toBe(
      false,
    )
  })
})

describe('onboarding template', () => {
  it('covers the five required Phase 2 checks in order', () => {
    expect(ONBOARDING_TEMPLATE.map((item) => item.itemType)).toEqual([
      'documents',
      'medical_form',
      'fees_plan',
      'uniform_books',
      'pickup_setup',
    ])
    expect(ONBOARDING_TEMPLATE.every((item) => item.label.length > 0)).toBe(
      true,
    )
  })
})
