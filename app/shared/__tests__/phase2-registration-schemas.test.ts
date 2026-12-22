import { describe, expect, it } from 'vitest'
import {
  emergencyContactCreateSchema,
  familyCreateSchema,
  familyMemberBodySchema,
  parentUpdateSchema,
  staffHrRecordSchema,
  staffListQuerySchema,
  studentHealthSchema,
  studentUpdateSchema,
} from '../schemas'

describe('Phase 2 registration schemas', () => {
  it('turns blank optional pupil fields into null so an edit can clear them', () => {
    const parsed = studentUpdateSchema.parse({ stateOfOrigin: '  ', lga: 'Ikeja' })
    expect(parsed).toEqual({ stateOfOrigin: null, lga: 'Ikeja' })
  })

  it('accepts an 11-digit NIN and rejects anything else', () => {
    expect(studentUpdateSchema.safeParse({ nin: '12345678901' }).success).toBe(true)
    expect(studentUpdateSchema.safeParse({ nin: '1234' }).success).toBe(false)
    expect(studentUpdateSchema.parse({ nin: '' })).toEqual({ nin: null })
  })

  it('requires a 10-digit NUBAN account number on the staff HR record', () => {
    expect(staffHrRecordSchema.safeParse({ bankAccountNumber: '0123456789' }).success).toBe(true)
    expect(staffHrRecordSchema.safeParse({ bankAccountNumber: '12345' }).success).toBe(false)
  })

  it('rejects an empty health update', () => {
    expect(studentHealthSchema.safeParse({}).success).toBe(false)
    expect(studentHealthSchema.parse({ allergies: 'None' })).toEqual({ allergies: 'None' })
  })

  it('validates emergency contact phone numbers', () => {
    const base = { name: 'Aunty Ngozi', relationship: 'Aunt' }
    expect(emergencyContactCreateSchema.safeParse({ ...base, phone: '0803 555 0101' }).success).toBe(true)
    expect(emergencyContactCreateSchema.safeParse({ ...base, phone: 'call me' }).success).toBe(false)
  })

  it('accepts guardian title, WhatsApp and staff link', () => {
    const parsed = parentUpdateSchema.parse({
      title: 'Mrs',
      whatsappPhone: '+2348035550101',
      staffProfileId: null,
    })
    expect(parsed).toEqual({ title: 'Mrs', whatsappPhone: '+2348035550101', staffProfileId: null })
  })

  it('limits family contact channels to the supported list', () => {
    expect(familyCreateSchema.safeParse({ name: 'The Okafor family', preferredChannel: 'whatsapp' }).success).toBe(true)
    expect(familyCreateSchema.safeParse({ name: 'The Okafor family', preferredChannel: 'fax' }).success).toBe(false)
  })

  it('only adds pupils or guardians to a family', () => {
    const id = '7b0c6d0e-7f2a-4c1e-9a52-3e1d2f4b5a6c'
    expect(familyMemberBodySchema.safeParse({ kind: 'student', id }).success).toBe(true)
    expect(familyMemberBodySchema.safeParse({ kind: 'teacher', id }).success).toBe(false)
  })

  it('filters the staff register by category', () => {
    expect(staffListQuerySchema.parse({ staffCategory: 'teaching' }).staffCategory).toBe('teaching')
    expect(staffListQuerySchema.safeParse({ staffCategory: 'cleaner' }).success).toBe(false)
  })
})
