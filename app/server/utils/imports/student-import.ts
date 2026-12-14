/**
 * Student CSV import policy (Phase 9) — pure validation and planning.
 *
 * The service layer only orchestrates: it parses the file, asks this
 * module which rows are valid, and persists the plan. Keeping the rules
 * here makes the error report deterministic and unit-testable without a
 * database.
 *
 * Supported columns (header names are normalised by the CSV reader):
 *   required: admission_number, first_name, last_name
 *   optional: other_names, gender, date_of_birth, status
 */
import type { CsvRecord } from './csv'

export const STUDENT_IMPORT_REQUIRED_COLUMNS = [
  'admission_number',
  'first_name',
  'last_name',
] as const

export const STUDENT_IMPORT_OPTIONAL_COLUMNS = [
  'other_names',
  'gender',
  'date_of_birth',
  'status',
] as const

export const STUDENT_IMPORT_COLUMNS = [
  ...STUDENT_IMPORT_REQUIRED_COLUMNS,
  ...STUDENT_IMPORT_OPTIONAL_COLUMNS,
] as const

/**
 * Duplicated from `studentStatusEnum` / `genderEnum` so this module stays
 * free of Drizzle imports; the Phase 9 gate test asserts they match the
 * schema enums exactly.
 */
export const STUDENT_IMPORT_STATUS_VALUES = [
  'applicant',
  'admitted',
  'enrolled',
  'active',
  'graduated',
  'transferred',
  'withdrawn',
  'archived',
] as const

export const STUDENT_IMPORT_GENDER_VALUES = [
  'male',
  'female',
  'other',
] as const

export type StudentImportStatus = (typeof STUDENT_IMPORT_STATUS_VALUES)[number]
export type StudentImportGender = (typeof STUDENT_IMPORT_GENDER_VALUES)[number]

export const STUDENT_IMPORT_MAX_ROWS = 500
export const STUDENT_IMPORT_MAX_BYTES = 1_000_000

export interface StudentImportPayload {
  admissionNumber: string
  firstName: string
  lastName: string
  otherNames: string | null
  gender: StudentImportGender | null
  dateOfBirth: string | null
  status: StudentImportStatus
}

export interface StudentImportRowPlan {
  rowNumber: number
  status: 'valid' | 'error'
  raw: Record<string, string>
  normalized: StudentImportPayload | null
  errors: string[]
}

export interface StudentImportPlan {
  rows: StudentImportRowPlan[]
  summary: { total: number; valid: number; errors: number }
}

/** Column-level check; returns human-readable problems. */
export function validateStudentImportColumns(headers: string[]): string[] {
  const errors: string[] = []
  const present = new Set(headers)
  for (const required of STUDENT_IMPORT_REQUIRED_COLUMNS) {
    if (!present.has(required)) {
      errors.push(`Missing required column "${required}".`)
    }
  }
  const known = new Set<string>(STUDENT_IMPORT_COLUMNS)
  for (const header of headers) {
    if (!known.has(header)) {
      errors.push(
        `Unknown column "${header}". Allowed columns: ${STUDENT_IMPORT_COLUMNS.join(', ')}.`,
      )
    }
  }
  return errors
}

function isRealDate(value: string): boolean {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value)
  if (!match) return false
  const year = Number(match[1])
  const month = Number(match[2])
  const day = Number(match[3])
  const date = new Date(Date.UTC(year, month - 1, day))
  return (
    date.getUTCFullYear() === year
    && date.getUTCMonth() === month - 1
    && date.getUTCDate() === day
  )
}

/**
 * Validates every record. `existingAdmissionNumbers` is the set already
 * in the database (the service loads it before calling).
 */
export function planStudentImport(
  records: readonly CsvRecord[],
  options: { existingAdmissionNumbers?: ReadonlySet<string> } = {},
): StudentImportPlan {
  const existing = options.existingAdmissionNumbers ?? new Set<string>()
  const firstSeen = new Map<string, number>()

  const rows = records.map<StudentImportRowPlan>((record) => {
    const errors: string[] = []
    const v = record.values

    const admissionNumber = v.admission_number ?? ''
    const firstName = v.first_name ?? ''
    const lastName = v.last_name ?? ''

    if (!admissionNumber) {
      errors.push('admission_number is required.')
    } else if (admissionNumber.length > 40) {
      errors.push('admission_number must be 40 characters or fewer.')
    }
    if (!firstName) {
      errors.push('first_name is required.')
    } else if (firstName.length > 100) {
      errors.push('first_name must be 100 characters or fewer.')
    }
    if (!lastName) {
      errors.push('last_name is required.')
    } else if (lastName.length > 100) {
      errors.push('last_name must be 100 characters or fewer.')
    }

    const otherNames = v.other_names ?? ''
    if (otherNames.length > 100) {
      errors.push('other_names must be 100 characters or fewer.')
    }

    const rawGender = (v.gender ?? '').toLowerCase()
    let gender: StudentImportGender | null = null
    if (rawGender) {
      if ((STUDENT_IMPORT_GENDER_VALUES as readonly string[]).includes(rawGender)) {
        gender = rawGender as StudentImportGender
      } else {
        errors.push(
          `gender must be one of ${STUDENT_IMPORT_GENDER_VALUES.join(', ')}.`,
        )
      }
    }

    const dateOfBirth = v.date_of_birth ?? ''
    if (dateOfBirth) {
      if (!isRealDate(dateOfBirth)) {
        errors.push('date_of_birth must be a real date in YYYY-MM-DD format.')
      } else if (Date.parse(`${dateOfBirth}T00:00:00.000Z`) > Date.now()) {
        errors.push('date_of_birth cannot be in the future.')
      }
    }

    const rawStatus = (v.status ?? '').toLowerCase()
    let status: StudentImportStatus = 'applicant'
    if (rawStatus) {
      if ((STUDENT_IMPORT_STATUS_VALUES as readonly string[]).includes(rawStatus)) {
        status = rawStatus as StudentImportStatus
      } else {
        errors.push(
          `status must be one of ${STUDENT_IMPORT_STATUS_VALUES.join(', ')}.`,
        )
      }
    }

    if (admissionNumber) {
      const first = firstSeen.get(admissionNumber)
      if (first !== undefined) {
        errors.push(
          `Duplicate admission_number in this file (first seen on line ${first}).`,
        )
      } else {
        firstSeen.set(admissionNumber, record.rowNumber)
      }
      if (existing.has(admissionNumber)) {
        errors.push('Admission number already exists.')
      }
    }

    const valid = errors.length === 0
    return {
      rowNumber: record.rowNumber,
      status: valid ? 'valid' : 'error',
      raw: { ...v },
      normalized: valid
        ? {
            admissionNumber,
            firstName,
            lastName,
            otherNames: otherNames || null,
            gender,
            dateOfBirth: dateOfBirth || null,
            status,
          }
        : null,
      errors,
    }
  })

  const valid = rows.filter((row) => row.status === 'valid').length
  return {
    rows,
    summary: { total: rows.length, valid, errors: rows.length - valid },
  }
}

export interface CommitConflict {
  rowNumber: number
  admissionNumber: string
}

/**
 * Commit-time re-check: another batch (or a manual create) may have taken
 * an admission number after validation. Conflicting rows are re-marked
 * as errors and the job returns to review instead of writing duplicates.
 */
export function findCommitConflicts(
  rows: readonly { rowNumber: number; normalized: StudentImportPayload | null }[],
  existingAdmissionNumbers: ReadonlySet<string>,
): CommitConflict[] {
  const conflicts: CommitConflict[] = []
  for (const row of rows) {
    if (!row.normalized) continue
    if (existingAdmissionNumbers.has(row.normalized.admissionNumber)) {
      conflicts.push({
        rowNumber: row.rowNumber,
        admissionNumber: row.normalized.admissionNumber,
      })
    }
  }
  return conflicts
}

/**
 * Splits committed record ids into deletable / blocked. A student with an
 * enrolment cannot be deleted (historical placement must survive), so the
 * rollback refuses the whole batch and lists the blocked ids.
 */
export function partitionRollback(
  recordIds: readonly string[],
  blockedRecordIds: ReadonlySet<string>,
): { deletable: string[]; blocked: string[] } {
  const deletable: string[] = []
  const blocked: string[] = []
  for (const id of recordIds) {
    if (blockedRecordIds.has(id)) blocked.push(id)
    else deletable.push(id)
  }
  return { deletable, blocked }
}
