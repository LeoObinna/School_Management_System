import { describe, expect, it } from 'vitest'
import {
  admissionGuardianSchema,
  admissionGuardianUpdateSchema,
  admissionOfferSchema,
  applicationEnrollSchema,
  documentCheckSchema,
  idCardUpdateSchema,
  onboardingUpdateSchema,
} from '../schemas/admissions'

const uuid = '00000000-0000-4000-8000-000000000001'

describe('admissionGuardianSchema', () => {
  it('accepts a guardian with names only', () => {
    expect(
      admissionGuardianSchema.safeParse({
        firstName: 'Ann',
        lastName: 'Byron',
      }).success,
    ).toBe(true)
  })

  it('defaults the relationship and normalises email', () => {
    const result = admissionGuardianSchema.safeParse({
      firstName: 'Ann',
      lastName: 'Byron',
      email: 'Ann@Example.COM',
    })
    expect(result.success).toBe(true)
    if (result.success) {
      expect(result.data.relationship).toBe('guardian')
      expect(result.data.email).toBe('ann@example.com')
    }
  })

  it('rejects an empty update', () => {
    expect(admissionGuardianUpdateSchema.safeParse({}).success).toBe(false)
    expect(
      admissionGuardianUpdateSchema.safeParse({ canPickup: true }).success,
    ).toBe(true)
  })
})

describe('admissionOfferSchema', () => {
  const expiresAt = '2026-12-20T17:00:00.000Z'

  it('accepts an offer with a future ISO expiry', () => {
    expect(
      admissionOfferSchema.safeParse({ expiresAt, acceptanceFeeKobo: 5000000 })
        .success,
    ).toBe(true)
  })

  it('defaults the acceptance fee to zero', () => {
    const result = admissionOfferSchema.safeParse({ expiresAt })
    expect(result.success).toBe(true)
    if (result.success) expect(result.data.acceptanceFeeKobo).toBe(0)
  })

  it('rejects negative fees and non-ISO expiries', () => {
    expect(
      admissionOfferSchema.safeParse({ expiresAt, acceptanceFeeKobo: -1 })
        .success,
    ).toBe(false)
    expect(
      admissionOfferSchema.safeParse({ expiresAt: 'next week' }).success,
    ).toBe(false)
    expect(
      admissionOfferSchema.safeParse({
        expiresAt,
        acceptanceFeeKobo: 100.5,
      }).success,
    ).toBe(false)
  })
})

describe('documentCheckSchema', () => {
  it('accepts only verified or rejected decisions', () => {
    expect(documentCheckSchema.safeParse({ status: 'verified' }).success).toBe(
      true,
    )
    expect(documentCheckSchema.safeParse({ status: 'rejected' }).success).toBe(
      true,
    )
    expect(documentCheckSchema.safeParse({ status: 'pending' }).success).toBe(
      false,
    )
  })
})

describe('onboardingUpdateSchema', () => {
  it('accepts the four checklist states', () => {
    for (const status of ['pending', 'in_progress', 'completed', 'waived']) {
      expect(onboardingUpdateSchema.safeParse({ status }).success).toBe(true)
    }
    expect(onboardingUpdateSchema.safeParse({ status: 'done' }).success).toBe(
      false,
    )
  })

  it('accepts optional evidence and notes', () => {
    expect(
      onboardingUpdateSchema.safeParse({
        status: 'completed',
        notes: 'Collected at the bursary',
        evidenceDocumentId: uuid,
      }).success,
    ).toBe(true)
  })
})

describe('idCardUpdateSchema', () => {
  it('validates the card lifecycle status', () => {
    expect(idCardUpdateSchema.safeParse({ status: 'issued' }).success).toBe(true)
    expect(idCardUpdateSchema.safeParse({ status: 'lost' }).success).toBe(false)
  })
})

describe('applicationEnrollSchema Phase 2 bundle', () => {
  const base = {
    sessionId: uuid,
    classId: uuid,
    enrollmentDate: '2026-09-14',
  }

  it('accepts enrolment without an admission number (allocated server-side)', () => {
    expect(applicationEnrollSchema.safeParse(base).success).toBe(true)
  })

  it('accepts an explicit number and account-provisioning flag', () => {
    expect(
      applicationEnrollSchema.safeParse({
        ...base,
        admissionNumber: 'VCS/2026/0001',
        provisionGuardianAccounts: true,
      }).success,
    ).toBe(true)
  })

  it('rejects a blank explicit number', () => {
    expect(
      applicationEnrollSchema.safeParse({ ...base, admissionNumber: '' })
        .success,
    ).toBe(false)
  })
})
