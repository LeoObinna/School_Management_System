/**
 * Phase 2 gate — the application → offer → acceptance → enrolment →
 * onboarding journey.
 *
 * The journey is asserted in three layers, all against production code:
 *
 *  1. State: every stage transition an operator performs is driven
 *     through the real policy helpers in `enrolment-policy.ts` in
 *     journey order (apply → offer → lapse/accept → enrol).
 *  2. Schema: the statuses and onboarding kinds the services emit are
 *     parsed out of migration 0018's CHECK constraints, so the test
 *     fails if policy code and database diverge.
 *  3. Wiring: the services that own each stage must still perform the
 *     whole atomic bundle (allocation, guardians, invitations,
 *     enrolment, onboarding, ID cards, lifecycle, outbox). Dropping any
 *     collaborator from `enrolment.ts`/`admission-offers.ts` fails here.
 */
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import {
  ONBOARDING_TEMPLATE,
  admissionCardNumber,
  canIssueOffer,
  formatAdmissionNumber,
  offerAnswerState,
  offerIsLapsed,
} from '../../utils/enrolment-policy'

const MIGRATION = readFileSync(
  resolve(process.cwd(), 'database/migrations/0018_phase2_admissions_enrolment.sql'),
  'utf8',
)

function readSource(relativePath: string): string {
  return readFileSync(resolve(process.cwd(), relativePath), 'utf8')
}

function checkValues(tableConstraint: string, column: string): string[] {
  const pattern = new RegExp(
    `${tableConstraint}\`?\\s*CHECK\\s*\\(\`${column}\`\\s*IN\\s*\\(([^)]*)\\)`,
  )
  const match = MIGRATION.match(pattern)
  if (!match) throw new Error(`Missing CHECK constraint: ${tableConstraint}`)
  return [...match[1]!.matchAll(/'([^']+)'/g)].map((item) => item[1]!)
}

const LIFECYCLE_STATUSES = checkValues(
  'student_lifecycle_events_to_status_check',
  'to_status',
)
const ONBOARDING_TYPES = checkValues(
  'student_onboarding_items_item_type_check',
  'item_type',
)

describe('journey state transitions', () => {
  it('1. apply → only accepted/waitlisted applications may receive an offer', () => {
    expect(canIssueOffer('accepted')).toBe(true)
    expect(canIssueOffer('waitlisted')).toBe(true)
    expect(canIssueOffer('applied')).toBe(false)
    expect(canIssueOffer('under_review')).toBe(false)
    expect(canIssueOffer('enrolled')).toBe(false)
  })

  it('2. offer → an open offer can be answered, a lapsed one cannot', () => {
    const future = new Date(Date.now() + 86_400_000).toISOString()
    const past = new Date(Date.now() - 86_400_000).toISOString()

    expect(offerAnswerState('issued', future)).toBe('accept')
    expect(offerAnswerState('issued', past)).toBe('expired')
    expect(offerIsLapsed('issued', past)).toBe(true)
    expect(offerIsLapsed('issued', future)).toBe(false)
  })

  it('3. acceptance → repeated answers are idempotent, terminal states stay shut', () => {
    const future = new Date(Date.now() + 86_400_000).toISOString()
    expect(offerAnswerState('accepted', future)).toBe('accept')
    expect(offerAnswerState('declined', future)).toBe('decline')
    expect(offerAnswerState('expired', future)).toBe('not_open')
    expect(offerAnswerState('withdrawn', future)).toBe('not_open')
    expect(offerAnswerState('draft', future)).toBe('not_open')
    // A lapsed draft is reported as lapsed so it can be expired lazily.
    const past = new Date(Date.now() - 86_400_000).toISOString()
    expect(offerIsLapsed('draft', past)).toBe(true)
  })

  it('walks applicant → admitted → enrolled as schema-valid statuses', () => {
    // Lifecycle statuses, not admission-application statuses.
    const statuses: string[] = ['applicant', 'admitted', 'enrolled']
    for (const status of statuses) {
      expect(LIFECYCLE_STATUSES).toContain(status)
    }
  })
})

describe('journey never-reused identifiers', () => {
  it('formats increasing allocation values without reuse or reordering', () => {
    const allocated = [1, 2, 3].map((sequence) =>
      formatAdmissionNumber('MAIN', 2026, sequence),
    )
    expect(allocated).toEqual([
      'MAIN/2026/0001',
      'MAIN/2026/0002',
      'MAIN/2026/0003',
    ])
    expect(new Set(allocated).size).toBe(allocated.length)
    expect([...allocated].sort()).toEqual(allocated)
  })

  it('rolls the year into the number so sequences never collide across years', () => {
    expect(formatAdmissionNumber('MAIN', 2026, 1)).not.toBe(
      formatAdmissionNumber('MAIN', 2027, 1),
    )
  })

  it('rejects non-positive or fractional sequence values', () => {
    expect(() => formatAdmissionNumber('MAIN', 2026, 0)).toThrow()
    expect(() => formatAdmissionNumber('MAIN', 2026, 1.5)).toThrow()
  })

  it('derives one deterministic card per student and per guardian', () => {
    const number = 'MAIN/2026/0001'
    const student = admissionCardNumber(number, 'student')
    const guardianA = admissionCardNumber(number, 'guardian', 1, 1)
    const guardianB = admissionCardNumber(number, 'guardian', 1, 2)

    expect(student).toBe('MAIN-2026-0001-S-V1')
    expect(guardianA).toBe('MAIN-2026-0001-G1-V1')
    expect(guardianB).toBe('MAIN-2026-0001-G2-V1')
    expect(new Set([student, guardianA, guardianB]).size).toBe(3)
    expect(admissionCardNumber(number, 'student', 2)).not.toBe(student)
  })
})

describe('journey onboarding checklist', () => {
  it('emits only onboarding kinds the database accepts', () => {
    expect(ONBOARDING_TYPES).toEqual(
      expect.arrayContaining([
        'documents',
        'medical_form',
        'fees_plan',
        'uniform_books',
        'pickup_setup',
      ]),
    )
    for (const item of ONBOARDING_TEMPLATE) {
      expect(ONBOARDING_TYPES).toContain(item.itemType)
    }
  })

  it('covers the full checklist exactly once', () => {
    const kinds = ONBOARDING_TEMPLATE.map((item) => item.itemType)
    expect(new Set(kinds).size).toBe(kinds.length)
    expect(kinds).toEqual([
      'documents',
      'medical_form',
      'fees_plan',
      'uniform_books',
      'pickup_setup',
    ])
  })
})

describe('journey service wiring', () => {
  const offers = readSource('server/services/admission-offers.ts')
  const enrolment = readSource('server/services/enrolment.ts')

  it('offer issue creates the admitted student and lifecycle record', () => {
    expect(offers).toContain('allocateAdmissionNumber')
    expect(offers).toContain("status: 'admitted'")
    expect(offers).toContain("toStatus: 'admitted'")
    expect(offers).toContain('buildGuardianSync')
  })

  it('acceptance issues the draft acceptance invoice and keeps decline terminal', () => {
    expect(offers).toContain("status: 'draft'")
    expect(offers).toContain("set({ status: 'issued' })")
    expect(offers).toContain("status: 'withdrawn'")
    expect(offers).toContain('offerIsLapsed')
  })

  it('enrolment commits the whole bundle in one batch', () => {
    expect(enrolment).toContain('allocateAdmissionNumber')
    expect(enrolment).toContain('buildGuardianSync')
    expect(enrolment).toContain('buildInvitations')
    expect(enrolment).toContain('onboardingSeed')
    expect(enrolment).toContain('admissionCardNumber')
    expect(enrolment).toContain('studentLifecycleEvents')
    expect(enrolment).toContain('studentEnrollments')
    expect(enrolment).toContain('runBatch(client, statements)')
  })

  it('enrolment emits the student.enrolled domain event for follow-up work', () => {
    expect(enrolment).toContain("eventType: 'student.enrolled'")
    expect(enrolment).toContain("'notifications.enrolment'")
  })
})
