/**
 * Phase 9 gate — CSV parsing and staging policy.
 *
 * Covers the import contract the admin UI depends on: RFC 4180 parsing
 * (quotes, embedded newlines, BOM/CRLF, line numbers) plus every row
 * validation rule that feeds the downloadable error report.
 */
import { describe, expect, it } from 'vitest'
import {
  CsvParseError,
  normalizeHeader,
  parseCsvRecords,
  parseCsvRows,
} from '../imports/csv'
import {
  STUDENT_IMPORT_GENDER_VALUES,
  STUDENT_IMPORT_STATUS_VALUES,
  checkPupilImportColumns,
  classKey,
  familyDisplayName,
  newlyInvalidRows,
  parseImportDate,
  parseNaira,
  planPupilImport,
  type ExistingGuardian,
  type PupilImportPayload,
} from '../imports/pupil-import'
import { genderEnum, studentStatusEnum } from '../../../database/schema/enums'

function record(rowNumber: number, values: Record<string, string>) {
  return { rowNumber, values }
}

const BASE = {
  admission_number: 'ADM-1',
  first_name: 'Ada',
  last_name: 'Okafor',
}

const CLASSES = [
  { id: 'c-p1', name: 'Primary 1', slug: 'primary-1' },
  { id: 'c-n2', name: 'Nursery 2', slug: 'nursery-2' },
  { id: 'c-jss1', name: 'JSS 1', slug: 'jss-1' },
]
const TODAY = '2026-12-21'

function g1(phone: string, first = 'Tunde', last = 'Adeyemi') {
  return { guardian1_first_name: first, guardian1_last_name: last, guardian1_phone: phone }
}

describe('CSV reader', () => {
  it('parses quotes, escaped quotes and embedded newlines', () => {
    const csv = [
      'admission_number,first_name,last_name',
      'ADM-1,"Love, lace",Okafor',
      'ADM-2,"O""Brien",Grace',
    ].join('\n')
    const { records } = parseCsvRecords(csv)
    expect(records[0]!.values.first_name).toBe('Love, lace')
    expect(records[1]!.values.last_name).toBe('Grace')
    expect(records[1]!.values.first_name).toBe('O"Brien')
  })

  it('handles BOM, CRLF, blank lines and keeps file line numbers', () => {
    const csv = '\uFEFFfirst_name,last_name\r\nAda,Okafor\r\n\r\n"Multi\nLine",Eze\r\n'
    const rows = parseCsvRows(csv)
    expect(rows.map((row) => row.line)).toEqual([1, 2, 4])
    expect(rows[2]!.cells[0]).toBe('Multi\nLine')
  })

  it('normalises header labels', () => {
    expect(normalizeHeader(' First Name ')).toBe('first_name')
    expect(normalizeHeader('Date-of-Birth')).toBe('date_of_birth')
  })

  it('rejects ambiguous structures', () => {
    expect(() => parseCsvRecords('')).toThrow(CsvParseError)
    expect(() =>
      parseCsvRecords('a,b,a\n1,2,3'),
    ).toThrow(/Duplicate column/)
    expect(() =>
      parseCsvRecords('a,"b\n1,2'),
    ).toThrow(/Unterminated quoted field/)
    expect(() =>
      parseCsvRecords('a,b\n1,2,3'),
    ).toThrow(/has 3 columns/)
  })

  it('skips wholly empty rows', () => {
    const { records } = parseCsvRecords('a,b\n,\n1,2\n')
    expect(records).toHaveLength(1)
    expect(records[0]!.rowNumber).toBe(3)
  })
})

describe('pupil import policy', () => {
  it('needs only names; ignores columns outside the template', () => {
    expect(checkPupilImportColumns(['first_name', 'surname', 'S/N'.toLowerCase()])).toEqual({
      errors: [],
      ignored: ['s/n'],
    })
    expect(checkPupilImportColumns(['first_name']).errors).toEqual([
      'Missing required column "last_name".',
    ])
  })

  it('places a pupil with defaults and no family when no guardian is given', () => {
    const plan = planPupilImport([record(2, { ...BASE, class: 'Pry 1' })], {
      classes: CLASSES,
      today: TODAY,
    })
    expect(plan.summary).toMatchObject({ total: 1, valid: 1, errors: 0, placed: 1, newFamilies: 0 })
    expect(plan.rows[0]!.normalized).toMatchObject({
      admissionNumber: 'ADM-1',
      classId: 'c-p1',
      status: 'active',
      guardians: [],
      familyGroup: null,
      openingBalanceKobo: 0,
    })
  })

  it('leaves admission number blank for the system and defaults unplaced pupils to admitted', () => {
    const plan = planPupilImport([record(2, { first_name: 'Ada', last_name: 'Okafor' })], { today: TODAY })
    expect(plan.rows[0]!.normalized).toMatchObject({ admissionNumber: null, status: 'admitted', classId: null })
  })

  it('reports bad values in plain words', () => {
    const plan = planPupilImport(
      [
        record(2, {
          first_name: '',
          last_name: 'Okafor',
          gender: 'X',
          date_of_birth: '30/02/2018',
          class: 'Primary 9',
          status: 'pending',
          opening_balance: 'abc',
        }),
        record(3, { ...BASE, admission_number: 'A2', date_of_birth: '2999-01-01', opening_balance: '-500' }),
      ],
      { classes: CLASSES, today: TODAY },
    )
    expect(plan.rows[0]!.errors).toEqual([
      'first_name is required.',
      'gender must be male or female (M/F also work).',
      'date_of_birth "30/02/2018" is not a real date. Use YYYY-MM-DD or DD/MM/YYYY.',
      'class "Primary 9" was not found. Classes: Primary 1, Nursery 2, JSS 1.',
      'status must be one of applicant, admitted, enrolled, active, graduated, transferred, withdrawn, archived.',
      'opening_balance "abc" is not an amount. Write it like 42000 or 42,000.50.',
    ])
    expect(plan.rows[1]!.errors).toEqual([
      'date_of_birth cannot be in the future.',
      'opening_balance cannot be negative. Record money paid in advance as a payment after the import.',
    ])
  })

  it('flags duplicate admission numbers in the file and in the system', () => {
    const plan = planPupilImport(
      [record(2, { ...BASE }), record(3, { ...BASE }), record(4, { ...BASE, admission_number: 'ADM-9' })],
      { existingAdmissionNumbers: new Set(['ADM-9']), today: TODAY },
    )
    expect(plan.rows[1]!.errors).toEqual(['Duplicate admission_number in this file (first seen on line 2).'])
    expect(plan.rows[2]!.errors).toEqual(['Admission number already exists.'])
  })

  it('groups brothers and sisters who share a guardian phone into one family', () => {
    const plan = planPupilImport(
      [
        record(2, { first_name: 'Chidera', last_name: 'Adeyemi', ...g1('0803 123 4567'), opening_balance: '₦42,000' }),
        record(3, { first_name: 'Tobi', last_name: 'Adeyemi', ...g1('+2348031234567') }),
        record(4, { first_name: 'Ada', last_name: 'Okafor', ...g1('08051112222', 'Ngozi', 'Okafor') }),
      ],
      { today: TODAY },
    )
    const [a, b, c] = plan.rows.map((r) => r.normalized!) as [PupilImportPayload, PupilImportPayload, PupilImportPayload]
    expect(a.familyGroup).toBe(b.familyGroup)
    expect(a.familyGroup).not.toBe(c.familyGroup)
    expect(a.familyName).toBe('The Adeyemi family')
    expect(a.guardians[0]).toMatchObject({ phone: '+2348031234567', relationship: 'guardian', isPrimary: true })
    // Only the Adeyemis have two children: Ada's household is kept but is
    // not a family.
    expect(a.isFamily).toBe(true)
    expect(c.isFamily).toBe(false)
    expect(plan.summary).toMatchObject({
      newFamilies: 1,
      oneChildHouseholds: 1,
      newGuardians: 2,
      openingBalanceKobo: 4_200_000,
      withBalance: 1,
    })
  })

  it('groups by family label and merges a guardian known by email on one row and phone on another', () => {
    const plan = planPupilImport(
      [
        record(2, { first_name: 'A', last_name: 'Bello', family: 'Bello', guardian1_first_name: 'Fatima', guardian1_last_name: 'Bello', guardian1_email: 'F@x.ng' }),
        record(3, { first_name: 'B', last_name: 'Bello', guardian1_first_name: 'Fatima', guardian1_last_name: 'Bello', guardian1_phone: '08030000001', guardian1_email: 'f@x.ng' }),
        record(4, { first_name: 'C', last_name: 'Musa', family: 'bello' }),
      ],
      { today: TODAY },
    )
    const ps = plan.rows.map((r) => r.normalized!)
    expect(new Set(ps.map((p) => p.familyGroup)).size).toBe(1)
    expect(ps[0]!.guardians[0]!.key).toBe(ps[1]!.guardians[0]!.key)
    expect(ps[0]!.familyName).toBe('The Bello family')
    expect(plan.summary.newGuardians).toBe(1)
  })

  it('links a guardian already in the system and brings their family', () => {
    const existing: ExistingGuardian[] = [
      { id: 'p1', firstName: 'Emeka', lastName: 'Mensah', phone: '+2348010000002', whatsappPhone: null, email: null, familyId: 'fam-1' },
    ]
    const plan = planPupilImport(
      [
        record(2, { first_name: 'Kofi', last_name: 'Mensah', ...g1('08010000002', 'Emeka', 'Mensah') }),
        record(3, { first_name: 'Ama', last_name: 'Mensah', ...g1('08010000002', 'Emeka', 'Mensa') }),
      ],
      { guardians: existing, householdPupilCounts: new Map([['fam-1', 2]]), today: TODAY },
    )
    expect(plan.rows[0]!.normalized).toMatchObject({ existingFamilyId: 'fam-1', isFamily: true })
    expect(plan.rows[0]!.normalized!.guardians[0]!.existingParentId).toBe('p1')
    expect(plan.rows[1]!.errors[0]).toMatch(/already belongs to Emeka Mensah in the system, not Emeka Mensa/)
    expect(plan.summary).toMatchObject({ existingFamilies: 1, newFamilies: 0, existingGuardians: 1, newGuardians: 0 })
  })

  it('makes a one-child household a family when a sibling is imported', () => {
    const existing: ExistingGuardian[] = [
      { id: 'p1', firstName: 'Emeka', lastName: 'Mensah', phone: '+2348010000002', whatsappPhone: null, email: null, familyId: 'fam-1' },
    ]
    const row = record(2, { first_name: 'Ama', last_name: 'Mensah', ...g1('08010000002', 'Emeka', 'Mensah') })
    const becomes = planPupilImport([row], {
      guardians: existing,
      householdPupilCounts: new Map([['fam-1', 1]]),
      today: TODAY,
    })
    expect(becomes.rows[0]!.normalized!.isFamily).toBe(true)
    expect(becomes.summary).toMatchObject({ newFamilies: 1, existingFamilies: 0, oneChildHouseholds: 0 })

    // A graduated pupil does not count as registered at the school.
    const graduated = planPupilImport([record(2, { ...row.values, status: 'graduated' })], {
      guardians: existing,
      householdPupilCounts: new Map([['fam-1', 1]]),
      today: TODAY,
    })
    expect(graduated.rows[0]!.normalized!.isFamily).toBe(false)
    expect(graduated.summary).toMatchObject({ newFamilies: 0, oneChildHouseholds: 1 })
  })

  it('refuses one phone for two different people, and guardians without a contact', () => {
    const plan = planPupilImport(
      [
        record(2, { first_name: 'A', last_name: 'B', ...g1('08031234567') }),
        record(3, { first_name: 'C', last_name: 'D', ...g1('08031234567', 'Sade', 'Ola') }),
        record(4, { first_name: 'E', last_name: 'F', guardian1_first_name: 'Joy', guardian1_last_name: 'F' }),
      ],
      { today: TODAY },
    )
    expect(plan.rows[1]!.errors).toEqual(['Phone +2348031234567 is given for a different guardian on line 2.'])
    expect(plan.rows[2]!.errors).toEqual([
      'Guardian 1 needs a phone number or an email, so brothers and sisters can be matched to them.',
    ])
  })

  it('rejects a group that reaches two existing families', () => {
    const existing: ExistingGuardian[] = [
      { id: 'p1', firstName: 'A', lastName: 'One', phone: '+2348010000001', whatsappPhone: null, email: null, familyId: 'fam-1' },
      { id: 'p2', firstName: 'B', lastName: 'Two', phone: '+2348010000002', whatsappPhone: null, email: null, familyId: 'fam-2' },
    ]
    const plan = planPupilImport(
      [
        record(2, {
          first_name: 'X',
          last_name: 'Y',
          ...g1('08010000001', 'A', 'One'),
          guardian2_first_name: 'B',
          guardian2_last_name: 'Two',
          guardian2_phone: '08010000002',
        }),
      ],
      { guardians: existing, today: TODAY },
    )
    expect(plan.rows[0]!.status).toBe('error')
    expect(plan.rows[0]!.errors[0]).toMatch(/two different families/)
  })

  it('finds rows that broke between staging and commit', () => {
    const fresh = planPupilImport([record(2, { ...BASE }), record(3, { ...BASE, admission_number: 'X' })], {
      existingAdmissionNumbers: new Set(['ADM-1']),
      today: TODAY,
    })
    expect(newlyInvalidRows(new Set([2, 3]), fresh).map((r) => r.rowNumber)).toEqual([2])
  })

  it('parses Nigerian amounts, dates and class names', () => {
    expect(parseNaira('₦42,000.5')).toBe(4_200_050)
    expect(parseNaira('N 1,500')).toBe(150_000)
    expect(parseNaira('')).toBe(0)
    expect(parseNaira('nil')).toBe(0)
    expect(parseNaira('(200)')).toBe('negative')
    expect(parseNaira('1.234')).toBeNull()
    expect(parseImportDate('4/9/2019')).toBe('2019-09-04')
    expect(parseImportDate('2019-09-04')).toBe('2019-09-04')
    expect(parseImportDate('2019-02-29')).toBeNull()
    expect(classKey('P1')).toBe(classKey('Primary 1'))
    expect(classKey('JS 1')).toBe(classKey('jss-1'))
    expect(classKey('SS2')).toBe(classKey('SSS 2'))
    expect(classKey('Crèche')).toBe('creche')
    expect(familyDisplayName('Mensah')).toBe('The Mensah family')
    expect(familyDisplayName('The Okafors')).toBe('The Okafors')
  })

  it('keeps policy enums identical to the schema enums', () => {
    expect([...STUDENT_IMPORT_STATUS_VALUES]).toEqual([...studentStatusEnum.enumValues])
    expect([...STUDENT_IMPORT_GENDER_VALUES]).toEqual([...genderEnum.enumValues])
  })
})
