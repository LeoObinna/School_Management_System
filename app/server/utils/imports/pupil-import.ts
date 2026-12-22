/**
 * Pupil records import (Phase 4): pure validation and planning.
 *
 * One spreadsheet row per pupil carries the pupil, the class they sit in,
 * up to two guardians, an optional family label and the balance the
 * family owed before the system. The service parses the file, loads what
 * already exists (admission numbers, classes, guardians) and asks this
 * module for the plan; nothing here touches the database, so the error
 * report is deterministic and unit-tested.
 *
 * Families are found, not typed: rows that share a guardian (same phone
 * or email) or the same `family` label become one family, and a guardian
 * already in the system brings their existing family with them.
 */
import type { CsvRecord } from './csv'
import { normalizePhone } from '../../../shared/utils/phone'
import { FAMILY_MIN_PUPILS, isRegisteredPupil } from '../../../shared/utils/family-policy'

export const GUARDIAN_FIELDS = [
  'title',
  'first_name',
  'last_name',
  'relationship',
  'phone',
  'whatsapp',
  'email',
  'occupation',
] as const
type GuardianField = (typeof GUARDIAN_FIELDS)[number]

export const PUPIL_IMPORT_REQUIRED_COLUMNS = ['first_name', 'last_name'] as const

export const PUPIL_IMPORT_COLUMNS = [
  'admission_number',
  'first_name',
  'last_name',
  'other_names',
  'gender',
  'date_of_birth',
  'class',
  'status',
  'address',
  'state_of_origin',
  'lga',
  'religion',
  'previous_school',
  'family',
  ...GUARDIAN_FIELDS.map((f) => `guardian1_${f}`),
  ...GUARDIAN_FIELDS.map((f) => `guardian2_${f}`),
  'opening_balance',
] as const

/** Other spellings people use for the same column (after normalisation). */
const HEADER_ALIASES: Record<string, string> = {
  surname: 'last_name',
  firstname: 'first_name',
  lastname: 'last_name',
  middle_name: 'other_names',
  sex: 'gender',
  dob: 'date_of_birth',
  birth_date: 'date_of_birth',
  current_class: 'class',
  class_name: 'class',
  admission_no: 'admission_number',
  adm_no: 'admission_number',
  reg_no: 'admission_number',
  balance: 'opening_balance',
  balance_owed: 'opening_balance',
  outstanding: 'opening_balance',
  outstanding_balance: 'opening_balance',
  arrears: 'opening_balance',
  family_name: 'family',
  state: 'state_of_origin',
}

/** Duplicated from the schema enums; the gate test keeps them in step. */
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
export const STUDENT_IMPORT_GENDER_VALUES = ['male', 'female', 'other'] as const

export type StudentImportStatus = (typeof STUDENT_IMPORT_STATUS_VALUES)[number]
export type StudentImportGender = (typeof STUDENT_IMPORT_GENDER_VALUES)[number]

export const PUPIL_IMPORT_MAX_ROWS = 500
export const PUPIL_IMPORT_MAX_BYTES = 1_000_000
/** ₦100m: anything larger is a typo, not an old balance. */
const MAX_OPENING_BALANCE_KOBO = 10_000_000_000

export interface ImportClass {
  id: string
  name: string
  slug: string
}

export interface ExistingGuardian {
  id: string
  firstName: string
  lastName: string
  phone: string | null
  whatsappPhone: string | null
  email: string | null
  familyId: string | null
}

export interface GuardianPayload {
  /** `p:+234…` or `e:name@example.com`: how rows find the same person. */
  key: string
  existingParentId: string | null
  existingFamilyId: string | null
  title: string | null
  firstName: string
  lastName: string
  relationship: string
  phone: string | null
  whatsappPhone: string | null
  email: string | null
  occupation: string | null
  isPrimary: boolean
}

export interface PupilImportPayload {
  /** Null means the system allocates one on commit. */
  admissionNumber: string | null
  firstName: string
  lastName: string
  otherNames: string | null
  gender: StudentImportGender | null
  dateOfBirth: string | null
  status: StudentImportStatus
  classId: string | null
  className: string | null
  address: string | null
  stateOfOrigin: string | null
  lga: string | null
  religion: string | null
  previousSchool: string | null
  guardians: GuardianPayload[]
  /** Rows with the same group form one family. */
  familyGroup: string | null
  familyName: string | null
  existingFamilyId: string | null
  /**
   * Two or more registered pupils in the household once imported (rows in
   * this file plus pupils already in its existing household). A one-child
   * household still gets a record but is not called a family.
   */
  isFamily: boolean
  openingBalanceKobo: number
}

export interface PupilImportRowPlan {
  rowNumber: number
  status: 'valid' | 'error'
  raw: Record<string, string>
  normalized: PupilImportPayload | null
  errors: string[]
}

export interface PupilImportSummary {
  total: number
  valid: number
  errors: number
  /** Households that are families after this import and were not before. */
  newFamilies: number
  /** Families already in the system that gain pupils. */
  existingFamilies: number
  /** Households with one registered pupil: kept, but not families. */
  oneChildHouseholds: number
  newGuardians: number
  existingGuardians: number
  placed: number
  openingBalanceKobo: number
  withBalance: number
}

export interface PupilImportPlan {
  rows: PupilImportRowPlan[]
  summary: PupilImportSummary
}

export interface PupilImportContext {
  existingAdmissionNumbers?: ReadonlySet<string>
  classes?: readonly ImportClass[]
  guardians?: readonly ExistingGuardian[]
  /** Registered pupils already in each existing household, by its id. */
  householdPupilCounts?: ReadonlyMap<string, number>
  /** YYYY-MM-DD; defaults to the real date (tests pin it). */
  today?: string
}

// ---------------------------------------------------------------------------
// Columns
// ---------------------------------------------------------------------------

export function canonicalColumn(header: string): string {
  const alias = HEADER_ALIASES[header]
  if (alias) return alias
  // "parent1_phone", "guardian_1_phone" and "father_phone"-free forms.
  const m = /^(?:guardian|parent)_?([12])_(.+)$/.exec(header)
  if (m) {
    const field = HEADER_ALIASES[m[2]!] ?? m[2]!
    const fixed = field === 'whatsapp_phone' || field === 'whatsapp_number' ? 'whatsapp' : field
    return `guardian${m[1]}_${fixed}`
  }
  return header
}

export interface ColumnCheck {
  errors: string[]
  /** Columns that are not part of the template; their values are ignored. */
  ignored: string[]
}

export function checkPupilImportColumns(headers: string[]): ColumnCheck {
  const present = new Set(headers.map(canonicalColumn))
  const errors: string[] = []
  for (const required of PUPIL_IMPORT_REQUIRED_COLUMNS) {
    if (!present.has(required)) errors.push(`Missing required column "${required}".`)
  }
  const known = new Set<string>(PUPIL_IMPORT_COLUMNS)
  const ignored = headers.filter((h) => !known.has(canonicalColumn(h)))
  return { errors, ignored }
}

/** Re-keys a parsed record onto the template's column names. */
export function canonicalValues(values: Record<string, string>): Record<string, string> {
  const out: Record<string, string> = {}
  for (const [key, value] of Object.entries(values)) {
    const canonical = canonicalColumn(key)
    // A blank alias must not hide a filled canonical column.
    if (out[canonical] && !value) continue
    out[canonical] = value
  }
  return out
}

// ---------------------------------------------------------------------------
// Value parsers
// ---------------------------------------------------------------------------

function realDate(year: number, month: number, day: number): string | null {
  const date = new Date(Date.UTC(year, month - 1, day))
  if (
    date.getUTCFullYear() !== year
    || date.getUTCMonth() !== month - 1
    || date.getUTCDate() !== day
  ) {
    return null
  }
  return `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`
}

/**
 * YYYY-MM-DD, or day-first DD/MM/YYYY as Nigerian records are written.
 * Returns null when the value is not a real calendar date.
 */
export function parseImportDate(value: string): string | null {
  const iso = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(value)
  if (iso) return realDate(Number(iso[1]), Number(iso[2]), Number(iso[3]))
  const dmy = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/.exec(value)
  if (dmy) return realDate(Number(dmy[3]), Number(dmy[2]), Number(dmy[1]))
  return null
}

/** "₦42,000", "N 42000.50", "42000" → kobo; "" / "-" / "nil" → 0. */
export function parseNaira(value: string): number | null | 'negative' {
  if (/^\s*(nil|none|-)?\s*$/i.test(value)) return 0
  const cleaned = value
    .trim()
    .replace(/^(₦|ngn|n)\s*/i, '')
    .replace(/[,\s]/g, '')
  if (!cleaned || cleaned === '-' || /^nil$/i.test(cleaned)) return 0
  if (/^-/.test(cleaned) || /^\(.*\)$/.test(cleaned)) return 'negative'
  if (!/^\d+(\.\d{1,2})?$/.test(cleaned)) return null
  const [whole, fraction = ''] = cleaned.split('.')
  return Number(whole) * 100 + Number(fraction.padEnd(2, '0'))
}

export function parseGender(value: string): StudentImportGender | null | 'invalid' {
  const v = value.trim().toLowerCase()
  if (!v) return null
  if (['m', 'male', 'boy'].includes(v)) return 'male'
  if (['f', 'female', 'girl'].includes(v)) return 'female'
  if (v === 'other') return 'other'
  return 'invalid'
}

/**
 * Loose class key: "Primary 1", "PRY 1", "P1" and "primary-1" all become
 * "primary1"; "JS1" → "jss1", "SS 2" → "sss2", "Nur 1" → "nursery1".
 */
export function classKey(value: string): string {
  const compact = value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '')
  return compact
    .replace(/^(primary|pry|pri|p)(\d)/, 'primary$2')
    .replace(/^(nursery|nur|n)(\d)/, 'nursery$2')
    .replace(/^(jss|js)(\d)/, 'jss$2')
    .replace(/^(sss|ss|sec)(\d)/, 'sss$2')
}

function matchClass(value: string, classes: readonly ImportClass[]): ImportClass[] {
  const key = classKey(value)
  if (!key) return []
  return classes.filter((c) => classKey(c.name) === key || classKey(c.slug) === key)
}

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

function nameKey(first: string, last: string): string {
  return `${first} ${last}`.trim().toLowerCase().replace(/\s+/g, ' ')
}

/** "Mensah" → "The Mensah family"; a full label is kept as typed. */
export function familyDisplayName(label: string): string {
  const trimmed = label.trim().replace(/\s+/g, ' ')
  if (/^the\s/i.test(trimmed) || /\sfamily$/i.test(trimmed)) return trimmed
  return `The ${trimmed} family`
}

// ---------------------------------------------------------------------------
// Planner
// ---------------------------------------------------------------------------

function text(v: Record<string, string>, key: string): string {
  return (v[key] ?? '').trim()
}

function lengthCheck(errors: string[], column: string, value: string, max: number) {
  if (value.length > max) errors.push(`${column} must be ${max} characters or fewer.`)
}

interface ExistingIndex {
  byKey: Map<string, ExistingGuardian>
}

function indexGuardians(guardians: readonly ExistingGuardian[]): ExistingIndex {
  const byKey = new Map<string, ExistingGuardian>()
  for (const g of guardians) {
    const phone = normalizePhone(g.phone)
    const whatsapp = normalizePhone(g.whatsappPhone)
    if (phone && !byKey.has(`p:${phone}`)) byKey.set(`p:${phone}`, g)
    if (whatsapp && !byKey.has(`p:${whatsapp}`)) byKey.set(`p:${whatsapp}`, g)
    if (g.email && !g.email.endsWith('.invalid')) {
      const key = `e:${g.email.toLowerCase()}`
      if (!byKey.has(key)) byKey.set(key, g)
    }
  }
  return { byKey }
}

function parseGuardian(
  v: Record<string, string>,
  slot: 1 | 2,
  errors: string[],
  existing: ExistingIndex,
): GuardianPayload | null {
  const col = (f: GuardianField) => `guardian${slot}_${f}`
  const get = (f: GuardianField) => text(v, col(f))
  if (GUARDIAN_FIELDS.every((f) => !get(f))) return null

  const before = errors.length
  const firstName = get('first_name')
  const lastName = get('last_name')
  if (!firstName) errors.push(`${col('first_name')} is required when guardian ${slot} is given.`)
  if (!lastName) errors.push(`${col('last_name')} is required when guardian ${slot} is given.`)
  lengthCheck(errors, col('first_name'), firstName, 100)
  lengthCheck(errors, col('last_name'), lastName, 100)
  lengthCheck(errors, col('title'), get('title'), 20)
  lengthCheck(errors, col('occupation'), get('occupation'), 120)
  lengthCheck(errors, col('relationship'), get('relationship'), 30)

  const rawPhone = get('phone')
  const phone = rawPhone ? normalizePhone(rawPhone) : null
  if (rawPhone && !phone) errors.push(`${col('phone')} "${rawPhone}" is not a valid phone number.`)
  const rawWhatsapp = get('whatsapp')
  const whatsappPhone = rawWhatsapp ? normalizePhone(rawWhatsapp) : null
  if (rawWhatsapp && !whatsappPhone) {
    errors.push(`${col('whatsapp')} "${rawWhatsapp}" is not a valid phone number.`)
  }
  const email = get('email').toLowerCase() || null
  if (email && (!EMAIL_RE.test(email) || email.length > 255)) {
    errors.push(`${col('email')} "${email}" is not a valid email address.`)
  }
  if (!rawPhone && !email) {
    errors.push(`Guardian ${slot} needs a phone number or an email, so brothers and sisters can be matched to them.`)
  }
  if (errors.length > before) return null

  // Phone first: most parents have no email. Both must agree on who it is.
  const keys = [phone ? `p:${phone}` : null, email ? `e:${email}` : null].filter(
    (k): k is string => Boolean(k),
  )
  const matches = [...new Set(keys.map((k) => existing.byKey.get(k)).filter(Boolean))] as ExistingGuardian[]
  if (matches.length > 1) {
    errors.push(
      `Guardian ${slot}'s phone and email belong to two different guardians already in the system (${matches
        .map((m) => `${m.firstName} ${m.lastName}`)
        .join(' and ')}).`,
    )
    return null
  }
  const match = matches[0] ?? null
  if (match && nameKey(match.firstName, match.lastName) !== nameKey(firstName, lastName)) {
    errors.push(
      `Guardian ${slot}'s ${phone ? 'phone' : 'email'} already belongs to ${match.firstName} ${match.lastName} in the system, not ${firstName} ${lastName}. Correct the name or the number.`,
    )
    return null
  }

  return {
    key: keys[0]!,
    existingParentId: match?.id ?? null,
    existingFamilyId: match?.familyId ?? null,
    title: get('title') || null,
    firstName,
    lastName,
    relationship: get('relationship').toLowerCase() || 'guardian',
    phone,
    whatsappPhone,
    email,
    occupation: get('occupation') || null,
    isPrimary: slot === 1,
  }
}

/** All keys a guardian answers to, for matching across rows. */
function guardianKeys(g: GuardianPayload): string[] {
  return [g.phone ? `p:${g.phone}` : null, g.email ? `e:${g.email}` : null].filter(
    (k): k is string => Boolean(k),
  )
}

export function planPupilImport(
  records: readonly CsvRecord[],
  context: PupilImportContext = {},
): PupilImportPlan {
  const existingAdmissions = context.existingAdmissionNumbers ?? new Set<string>()
  const classes = context.classes ?? []
  const existing = indexGuardians(context.guardians ?? [])
  const today = context.today ?? new Date().toISOString().slice(0, 10)
  const admissionFirstSeen = new Map<string, number>()
  /** Guardian key → the first row's name for that person. */
  const guardianFirstSeen = new Map<string, { rowNumber: number; name: string }>()

  const rows: PupilImportRowPlan[] = records.map((record) => {
    const errors: string[] = []
    const v = canonicalValues(record.values)

    const admissionNumber = text(v, 'admission_number')
    const firstName = text(v, 'first_name')
    const lastName = text(v, 'last_name')
    const otherNames = text(v, 'other_names')
    if (!firstName) errors.push('first_name is required.')
    if (!lastName) errors.push('last_name is required.')
    lengthCheck(errors, 'admission_number', admissionNumber, 40)
    lengthCheck(errors, 'first_name', firstName, 100)
    lengthCheck(errors, 'last_name', lastName, 100)
    lengthCheck(errors, 'other_names', otherNames, 100)
    for (const [column, max] of [
      ['address', 500],
      ['state_of_origin', 60],
      ['lga', 80],
      ['religion', 60],
      ['previous_school', 200],
      ['family', 120],
    ] as const) {
      lengthCheck(errors, column, text(v, column), max)
    }

    const gender = parseGender(text(v, 'gender'))
    if (gender === 'invalid') errors.push('gender must be male or female (M/F also work).')

    const rawDob = text(v, 'date_of_birth')
    let dateOfBirth: string | null = null
    if (rawDob) {
      dateOfBirth = parseImportDate(rawDob)
      if (!dateOfBirth) {
        errors.push(`date_of_birth "${rawDob}" is not a real date. Use YYYY-MM-DD or DD/MM/YYYY.`)
      } else if (dateOfBirth > today) {
        errors.push('date_of_birth cannot be in the future.')
      }
    }

    const rawClass = text(v, 'class')
    let klass: ImportClass | null = null
    if (rawClass) {
      const found = matchClass(rawClass, classes)
      if (found.length === 1) klass = found[0]!
      else if (found.length === 0) {
        errors.push(
          `class "${rawClass}" was not found. Classes: ${classes.map((c) => c.name).join(', ') || 'none set up yet'}.`,
        )
      } else {
        errors.push(`class "${rawClass}" matches more than one class: ${found.map((c) => c.name).join(', ')}.`)
      }
    }

    const rawStatus = text(v, 'status').toLowerCase()
    let status: StudentImportStatus = rawClass ? 'active' : 'admitted'
    if (rawStatus) {
      if ((STUDENT_IMPORT_STATUS_VALUES as readonly string[]).includes(rawStatus)) {
        status = rawStatus as StudentImportStatus
      } else {
        errors.push(`status must be one of ${STUDENT_IMPORT_STATUS_VALUES.join(', ')}.`)
      }
    }

    if (admissionNumber) {
      const first = admissionFirstSeen.get(admissionNumber)
      if (first !== undefined) {
        errors.push(`Duplicate admission_number in this file (first seen on line ${first}).`)
      } else {
        admissionFirstSeen.set(admissionNumber, record.rowNumber)
      }
      if (existingAdmissions.has(admissionNumber)) errors.push('Admission number already exists.')
    }

    const guardians: GuardianPayload[] = []
    for (const slot of [1, 2] as const) {
      const g = parseGuardian(v, slot, errors, existing)
      if (g) guardians.push(g)
    }
    if (guardians.length === 2) {
      const [a, b] = guardians
      if (guardianKeys(a!).some((k) => guardianKeys(b!).includes(k))) {
        errors.push('Guardian 1 and guardian 2 have the same phone or email.')
      }
    }
    // The same phone on two rows must be the same person.
    for (const g of guardians) {
      for (const key of guardianKeys(g)) {
        const seen = guardianFirstSeen.get(key)
        const name = nameKey(g.firstName, g.lastName)
        if (seen && seen.name !== name && seen.rowNumber !== record.rowNumber) {
          errors.push(
            `${key.startsWith('p:') ? 'Phone' : 'Email'} ${key.slice(2)} is given for a different guardian on line ${seen.rowNumber}.`,
          )
        }
      }
    }
    if (errors.length === 0) {
      for (const g of guardians) {
        for (const key of guardianKeys(g)) {
          if (!guardianFirstSeen.has(key)) {
            guardianFirstSeen.set(key, { rowNumber: record.rowNumber, name: nameKey(g.firstName, g.lastName) })
          }
        }
      }
    }

    const balance = parseNaira(text(v, 'opening_balance'))
    let openingBalanceKobo = 0
    if (balance === 'negative') {
      errors.push('opening_balance cannot be negative. Record money paid in advance as a payment after the import.')
    } else if (balance === null) {
      errors.push(`opening_balance "${text(v, 'opening_balance')}" is not an amount. Write it like 42000 or 42,000.50.`)
    } else if (balance > MAX_OPENING_BALANCE_KOBO) {
      errors.push('opening_balance is too large. Check the amount.')
    } else {
      openingBalanceKobo = balance
    }

    const valid = errors.length === 0
    return {
      rowNumber: record.rowNumber,
      status: valid ? 'valid' : 'error',
      raw: { ...record.values },
      normalized: valid
        ? {
            admissionNumber: admissionNumber || null,
            firstName,
            lastName,
            otherNames: otherNames || null,
            gender: gender as StudentImportGender | null,
            dateOfBirth,
            status,
            classId: klass?.id ?? null,
            className: klass?.name ?? null,
            address: text(v, 'address') || null,
            stateOfOrigin: text(v, 'state_of_origin') || null,
            lga: text(v, 'lga') || null,
            religion: text(v, 'religion') || null,
            previousSchool: text(v, 'previous_school') || null,
            guardians,
            familyGroup: null,
            familyName: null,
            existingFamilyId: null,
            isFamily: false,
            openingBalanceKobo,
          }
        : null,
      errors,
    }
  })

  unifyGuardianKeys(rows)
  assignFamilies(rows)

  const valid = rows.filter((r) => r.status === 'valid')
  const payloads = valid.map((r) => r.normalized!)
  const guardianKeysAll = new Map<string, boolean>()
  for (const p of payloads) {
    for (const g of p.guardians) {
      if (!guardianKeysAll.has(g.key)) guardianKeysAll.set(g.key, Boolean(g.existingParentId))
    }
  }
  // A household is a family once it has two or more registered pupils:
  // those in this file plus those already in its existing household.
  const groups = new Map<string, { existingId: string | null; already: number; inFile: number }>()
  for (const p of payloads) {
    if (!p.familyGroup) continue
    const g = groups.get(p.familyGroup) ?? {
      existingId: p.existingFamilyId,
      already: p.existingFamilyId ? (context.householdPupilCounts?.get(p.existingFamilyId) ?? 0) : 0,
      inFile: 0,
    }
    if (isRegisteredPupil(p.status)) g.inFile += 1
    groups.set(p.familyGroup, g)
  }
  for (const p of payloads) {
    const g = p.familyGroup ? groups.get(p.familyGroup) : undefined
    p.isFamily = g ? g.already + g.inFile >= FAMILY_MIN_PUPILS : false
  }
  const groupList = [...groups.values()]
  const isFam = (g: { already: number; inFile: number }) => g.already + g.inFile >= FAMILY_MIN_PUPILS
  return {
    rows,
    summary: {
      total: rows.length,
      valid: valid.length,
      errors: rows.length - valid.length,
      newFamilies: groupList.filter((g) => isFam(g) && g.already < FAMILY_MIN_PUPILS).length,
      existingFamilies: new Set(
        groupList.filter((g) => g.already >= FAMILY_MIN_PUPILS).map((g) => g.existingId),
      ).size,
      oneChildHouseholds: groupList.filter((g) => !isFam(g)).length,
      newGuardians: [...guardianKeysAll.values()].filter((e) => !e).length,
      existingGuardians: [...guardianKeysAll.values()].filter(Boolean).length,
      placed: payloads.filter((p) => p.classId).length,
      openingBalanceKobo: payloads.reduce((s, p) => s + p.openingBalanceKobo, 0),
      withBalance: payloads.filter((p) => p.openingBalanceKobo > 0).length,
    },
  }
}

/**
 * One person can appear with only an email on one row and with phone and
 * email on another. Every key that ever appears together on one guardian
 * maps to a single canonical key, so commit creates one guardian record.
 */
function unifyGuardianKeys(rows: PupilImportRowPlan[]): void {
  const parent = new Map<string, string>()
  const find = (k: string): string => {
    let root = k
    while (parent.get(root) !== root) root = parent.get(root)!
    parent.set(k, root)
    return root
  }
  const guardians = rows.flatMap((r) => r.normalized?.guardians ?? [])
  for (const g of guardians) {
    const keys = guardianKeys(g)
    for (const k of keys) if (!parent.has(k)) parent.set(k, k)
    for (const k of keys.slice(1)) {
      const a = find(keys[0]!)
      const b = find(k)
      if (a !== b) parent.set(b < a ? a : b, b < a ? b : a)
    }
  }
  for (const g of guardians) g.key = find(g.key)
}

/**
 * Groups valid rows into families (union–find over shared guardians and
 * family labels) and names each group. A group that reaches two families
 * already in the system cannot be placed, so its rows become errors.
 */
function assignFamilies(rows: PupilImportRowPlan[]): void {
  const valid = rows.filter((r) => r.status === 'valid')
  const parent = valid.map((_, i) => i)
  const find = (i: number): number => {
    while (parent[i] !== i) {
      parent[i] = parent[parent[i]!]!
      i = parent[i]!
    }
    return i
  }
  const union = (a: number, b: number) => {
    const ra = find(a)
    const rb = find(b)
    if (ra !== rb) parent[Math.max(ra, rb)] = Math.min(ra, rb)
  }
  const owner = new Map<string, number>()
  valid.forEach((row, i) => {
    const p = row.normalized!
    const keys = p.guardians.flatMap(guardianKeys)
    const label = (canonicalValues(row.raw).family ?? '').trim().toLowerCase()
    if (label) keys.push(`f:${label}`)
    for (const k of keys) {
      const first = owner.get(k)
      if (first === undefined) owner.set(k, i)
      else union(first, i)
    }
  })

  const members = new Map<number, number[]>()
  valid.forEach((_, i) => {
    const root = find(i)
    members.set(root, [...(members.get(root) ?? []), i])
  })

  let groupNumber = 0
  for (const indexes of members.values()) {
    const groupRows = indexes.map((i) => valid[i]!)
    const payloads = groupRows.map((r) => r.normalized!)
    const label = groupRows
      .map((r) => (canonicalValues(r.raw).family ?? '').trim())
      .find(Boolean)
    const hasGuardian = payloads.some((p) => p.guardians.length > 0)
    if (!label && !hasGuardian) continue // a pupil with no guardian on record

    const existingFamilies = [
      ...new Set(payloads.flatMap((p) => p.guardians.map((g) => g.existingFamilyId)).filter(Boolean)),
    ] as string[]
    if (existingFamilies.length > 1) {
      for (const row of groupRows) {
        row.status = 'error'
        row.errors.push(
          'These guardians already belong to two different families in the system. Import this pupil after merging the families, or fix the phone numbers.',
        )
        row.normalized = null
      }
      continue
    }

    groupNumber += 1
    const primary = payloads.flatMap((p) => p.guardians).find((g) => g.isPrimary)
    const name = familyDisplayName(label || primary?.lastName || payloads[0]!.lastName)
    for (const p of payloads) {
      p.familyGroup = `G${groupNumber}`
      p.familyName = name
      p.existingFamilyId = existingFamilies[0] ?? null
    }
  }
}

/** Rows that were valid when staged but fail a fresh plan at commit time. */
export function newlyInvalidRows(
  stagedValidRowNumbers: ReadonlySet<number>,
  fresh: PupilImportPlan,
): PupilImportRowPlan[] {
  return fresh.rows.filter((r) => r.status === 'error' && stagedValidRowNumbers.has(r.rowNumber))
}

// ---------------------------------------------------------------------------
// Template
// ---------------------------------------------------------------------------

export const PUPIL_IMPORT_TEMPLATE_HEADERS = [
  'admission_number',
  'first_name',
  'last_name',
  'other_names',
  'gender',
  'date_of_birth',
  'class',
  'family',
  'guardian1_title',
  'guardian1_first_name',
  'guardian1_last_name',
  'guardian1_relationship',
  'guardian1_phone',
  'guardian1_whatsapp',
  'guardian1_email',
  'guardian1_occupation',
  'guardian2_title',
  'guardian2_first_name',
  'guardian2_last_name',
  'guardian2_relationship',
  'guardian2_phone',
  'guardian2_whatsapp',
  'guardian2_email',
  'guardian2_occupation',
  'address',
  'state_of_origin',
  'lga',
  'religion',
  'previous_school',
  'opening_balance',
] as const

/** Two example rows (siblings sharing parents) shown in the template. */
export const PUPIL_IMPORT_TEMPLATE_EXAMPLE: string[][] = [
  [
    '', 'Chidera', 'Adeyemi', 'Grace', 'F', '14/03/2018', 'Primary 2', '',
    'Mr', 'Tunde', 'Adeyemi', 'father', '08031234567', '', '', 'Engineer',
    'Mrs', 'Bola', 'Adeyemi', 'mother', '08029876543', '08029876543', '', 'Trader',
    '12 Ogunnusi Road, Ojodu', 'Ogun', 'Abeokuta South', 'Christianity', '', '42000',
  ],
  [
    '', 'Tobi', 'Adeyemi', '', 'M', '02/09/2020', 'Nursery 2', '',
    'Mr', 'Tunde', 'Adeyemi', 'father', '08031234567', '', '', 'Engineer',
    '', '', '', '', '', '', '', '',
    '12 Ogunnusi Road, Ojodu', 'Ogun', 'Abeokuta South', 'Christianity', '', '0',
  ],
]
