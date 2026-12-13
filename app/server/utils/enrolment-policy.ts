/**
 * Pure admissions/enrolment policy helpers (Phase 2).
 *
 * These functions contain no database access so they can be unit-tested:
 * offer state transitions, never-reused number formatting, ID-card
 * numbering and the onboarding checklist template.
 */
import type { AdmissionOfferStatus, AdmissionStatus } from '../../shared/types'

/** Item kinds created for every newly enrolled student, in checklist order. */
export const ONBOARDING_TEMPLATE = [
  { itemType: 'documents', label: 'Verify admission documents' },
  { itemType: 'medical_form', label: 'Collect medical form' },
  { itemType: 'fees_plan', label: 'Confirm fees / payment plan' },
  { itemType: 'uniform_books', label: 'Issue uniform and books' },
  { itemType: 'pickup_setup', label: 'Register pick-up authorisations' },
] as const

/**
 * Formats a student/admission number as `<CAMPUS>/<YEAR>/<0000>`.
 *
 * Sequence values only ever increase (see the allocator), so the same
 * formatted number can never be allocated twice.
 */
export function formatAdmissionNumber(
  campusCode: string,
  year: number,
  sequence: number,
): string {
  const code = campusCode.trim().toUpperCase().replace(/[^A-Z0-9]/g, '') || 'SCH'
  if (!Number.isInteger(sequence) || sequence < 1) {
    throw new Error('Sequence values start at 1.')
  }
  return `${code}/${year}/${String(sequence).padStart(4, '0')}`
}

/**
 * Deterministic, unique ID-card number. `index` distinguishes multiple
 * guardians; versions distinguish re-issues.
 */
export function admissionCardNumber(
  admissionNumber: string,
  owner: 'student' | 'guardian',
  version = 1,
  index = 1,
): string {
  const base = admissionNumber.replace(/\s+/g, '').replace(/\//g, '-')
  const suffix = owner === 'student' ? 'S' : `G${index}`
  return `${base}-${suffix}-V${version}`
}

/** Application statuses from which an offer may be issued. */
const OFFERABLE_STATUSES: AdmissionStatus[] = ['accepted', 'waitlisted']

export function canIssueOffer(status: AdmissionStatus): boolean {
  return OFFERABLE_STATUSES.includes(status)
}

export type OfferAnswer = 'accept' | 'decline' | 'expired' | 'not_open'

/**
 * What a staff member may record against the current offer. Repeated
 * answers are idempotent at the service layer (accepting an already
 * accepted offer succeeds without another transition).
 */
export function offerAnswerState(
  status: AdmissionOfferStatus,
  expiresAt: string,
  now: Date = new Date(),
): OfferAnswer {
  if (status === 'accepted') return 'accept'
  if (status === 'declined') return 'decline'
  if (status === 'expired' || status === 'withdrawn' || status === 'draft') {
    return 'not_open'
  }
  if (new Date(expiresAt).getTime() <= now.getTime()) return 'expired'
  return 'accept'
}

/** True when the offer has lapsed but has not yet been marked expired. */
export function offerIsLapsed(
  status: AdmissionOfferStatus,
  expiresAt: string,
  now: Date = new Date(),
): boolean {
  return (
    (status === 'issued' || status === 'draft') &&
    new Date(expiresAt).getTime() <= now.getTime()
  )
}
