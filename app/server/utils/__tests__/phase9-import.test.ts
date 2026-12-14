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
  findCommitConflicts,
  partitionRollback,
  planStudentImport,
  validateStudentImportColumns,
} from '../imports/student-import'
import { genderEnum, studentStatusEnum } from '../../../database/schema/enums'

function record(rowNumber: number, values: Record<string, string>) {
  return { rowNumber, values }
}

const BASE = {
  admission_number: 'ADM-1',
  first_name: 'Ada',
  last_name: 'Okafor',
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

describe('student import policy', () => {
  it('accepts the canonical header set only', () => {
    expect(
      validateStudentImportColumns(['admission_number', 'first_name', 'last_name']),
    ).toEqual([])
    expect(
      validateStudentImportColumns(['admission_number', 'first_name']),
    ).toContain('Missing required column "last_name".')
    expect(
      validateStudentImportColumns([
        'admission_number',
        'first_name',
        'last_name',
        'email',
      ]),
    ).toContain(
      'Unknown column "email". Allowed columns: admission_number, first_name, last_name, other_names, gender, date_of_birth, status.',
    )
  })

  it('defaults optional values when they are blank', () => {
    const plan = planStudentImport([record(2, { ...BASE })])
    expect(plan.summary).toEqual({ total: 1, valid: 1, errors: 0 })
    expect(plan.rows[0]!.normalized).toEqual({
      admissionNumber: 'ADM-1',
      firstName: 'Ada',
      lastName: 'Okafor',
      otherNames: null,
      gender: null,
      dateOfBirth: null,
      status: 'applicant',
    })
  })

  it('reports missing required fields', () => {
    const plan = planStudentImport([
      record(2, { admission_number: '', first_name: '', last_name: '' }),
    ])
    expect(plan.rows[0]!.status).toBe('error')
    expect(plan.rows[0]!.errors).toEqual([
      'admission_number is required.',
      'first_name is required.',
      'last_name is required.',
    ])
    expect(plan.rows[0]!.normalized).toBeNull()
  })

  it('validates gender, date and status values', () => {
    const plan = planStudentImport([
      record(2, {
        ...BASE,
        gender: 'M',
        date_of_birth: '2026-02-30',
        status: 'pending',
      }),
      record(3, {
        ...BASE,
        admission_number: 'ADM-2',
        date_of_birth: '2999-01-01',
      }),
    ])
    expect(plan.rows[0]!.errors).toEqual([
      'gender must be one of male, female, other.',
      'date_of_birth must be a real date in YYYY-MM-DD format.',
      'status must be one of applicant, admitted, enrolled, active, graduated, transferred, withdrawn, archived.',
    ])
    expect(plan.rows[1]!.errors).toEqual([
      'date_of_birth cannot be in the future.',
    ])
  })

  it('flags duplicates within the file and existing records', () => {
    const plan = planStudentImport(
      [
        record(2, { ...BASE }),
        record(3, { ...BASE }),
        record(4, { ...BASE, admission_number: 'ADM-9' }),
      ],
      { existingAdmissionNumbers: new Set(['ADM-9']) },
    )
    expect(plan.rows[0]!.status).toBe('valid')
    expect(plan.rows[1]!.errors).toEqual([
      'Duplicate admission_number in this file (first seen on line 2).',
    ])
    expect(plan.rows[2]!.errors).toEqual(['Admission number already exists.'])
    expect(plan.summary).toEqual({ total: 3, valid: 1, errors: 2 })
  })

  it('detects admission numbers taken after validation', () => {
    const payload = {
      admissionNumber: 'ADM-1',
      firstName: 'Ada',
      lastName: 'Okafor',
      otherNames: null,
      gender: null,
      dateOfBirth: null,
      status: 'applicant' as const,
    }
    expect(
      findCommitConflicts(
        [{ rowNumber: 2, normalized: payload }],
        new Set(['ADM-1']),
      ),
    ).toEqual([{ rowNumber: 2, admissionNumber: 'ADM-1' }])
  })

  it('partitions rollback around enrolled students', () => {
    expect(
      partitionRollback(['a', 'b', 'c'], new Set(['b'])),
    ).toEqual({ deletable: ['a', 'c'], blocked: ['b'] })
  })

  it('keeps policy enums identical to the schema enums', () => {
    expect([...STUDENT_IMPORT_STATUS_VALUES]).toEqual([
      ...studentStatusEnum.enumValues,
    ])
    expect([...STUDENT_IMPORT_GENDER_VALUES]).toEqual([
      ...genderEnum.enumValues,
    ])
  })
})
