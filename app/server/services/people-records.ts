/**
 * Sensitive one-to-one people records (Phase 2).
 *
 * Pupil health profiles, pupil emergency contacts and staff HR records
 * live outside the directory tables so ordinary list and detail queries
 * never return them. Each has its own permission (students.health.*,
 * staff.hr_records.*); routes enforce those before calling in here.
 */
import { and, asc, eq, isNull } from 'drizzle-orm'
import {
  staffHrRecords,
  staffProfiles,
  studentEmergencyContacts,
  studentHealthProfiles,
  students,
} from '../../database/schema'
import type {
  EmergencyContactCreate,
  EmergencyContactUpdate,
  StaffHrRecordUpdate,
  StudentHealthUpdate,
} from '../../shared/schemas'
import type {
  StaffHrRecord,
  StudentEmergencyContact,
  StudentHealthProfile,
} from '../../shared/types'
import { smsNotFound } from '../utils/http-errors'
import type { SmsDb } from '../utils/pagination'
import { toJsonList, toJsonModel } from '../utils/serialize'

async function db(): Promise<SmsDb> {
  return (await import('../utils/db')).db
}

async function assertStudent(client: SmsDb, studentId: string): Promise<void> {
  const [row] = await client
    .select({ id: students.id })
    .from(students)
    .where(and(eq(students.id, studentId), isNull(students.deletedAt)))
    .limit(1)
  if (!row) throw smsNotFound('Student not found.')
}

async function assertStaff(client: SmsDb, staffProfileId: string): Promise<void> {
  const [row] = await client
    .select({ id: staffProfiles.id })
    .from(staffProfiles)
    .where(and(eq(staffProfiles.id, staffProfileId), isNull(staffProfiles.deletedAt)))
    .limit(1)
  if (!row) throw smsNotFound('Staff member not found.')
}

/** Pure: names of the fields an update touched, for the audit trail. */
export function changedFieldNames(input: object): string[] {
  return Object.entries(input)
    .filter(([, value]) => value !== undefined)
    .map(([key]) => key)
    .sort()
}

// ---------------------------------------------------------------------------
// Pupil health
// ---------------------------------------------------------------------------

function emptyHealth(studentId: string): StudentHealthProfile {
  return {
    studentId,
    genotype: null,
    allergies: null,
    medicalConditions: null,
    medication: null,
    specialNeeds: null,
    immunisationsUpToDate: null,
    doctorName: null,
    doctorPhone: null,
    notes: null,
    updatedById: null,
    createdAt: null,
    updatedAt: null,
  }
}

export async function getStudentHealth(
  studentId: string,
): Promise<StudentHealthProfile> {
  const client = await db()
  await assertStudent(client, studentId)
  const [row] = await client
    .select()
    .from(studentHealthProfiles)
    .where(eq(studentHealthProfiles.studentId, studentId))
    .limit(1)
  return row ? toJsonModel<StudentHealthProfile>(row) : emptyHealth(studentId)
}

export async function saveStudentHealth(
  studentId: string,
  input: StudentHealthUpdate,
  userId: string,
): Promise<StudentHealthProfile> {
  const client = await db()
  await assertStudent(client, studentId)
  const now = new Date().toISOString()
  const [row] = await client
    .insert(studentHealthProfiles)
    .values({ ...input, studentId, updatedById: userId, createdAt: now, updatedAt: now })
    .onConflictDoUpdate({
      target: studentHealthProfiles.studentId,
      set: { ...input, updatedById: userId, updatedAt: now },
    })
    .returning()
  return toJsonModel<StudentHealthProfile>(row)
}

// ---------------------------------------------------------------------------
// Pupil emergency contacts
// ---------------------------------------------------------------------------

export async function listEmergencyContacts(
  studentId: string,
): Promise<StudentEmergencyContact[]> {
  const client = await db()
  await assertStudent(client, studentId)
  const rows = await client
    .select()
    .from(studentEmergencyContacts)
    .where(eq(studentEmergencyContacts.studentId, studentId))
    .orderBy(asc(studentEmergencyContacts.sortOrder), asc(studentEmergencyContacts.createdAt))
  return toJsonList<StudentEmergencyContact>(rows)
}

export async function createEmergencyContact(
  studentId: string,
  input: EmergencyContactCreate,
): Promise<StudentEmergencyContact> {
  const client = await db()
  await assertStudent(client, studentId)
  const [row] = await client
    .insert(studentEmergencyContacts)
    .values({ ...input, studentId })
    .returning()
  return toJsonModel<StudentEmergencyContact>(row)
}

export async function updateEmergencyContact(
  studentId: string,
  contactId: string,
  input: EmergencyContactUpdate,
): Promise<StudentEmergencyContact> {
  const client = await db()
  const [row] = await client
    .update(studentEmergencyContacts)
    .set({ ...input, updatedAt: new Date().toISOString() })
    .where(
      and(
        eq(studentEmergencyContacts.id, contactId),
        eq(studentEmergencyContacts.studentId, studentId),
      ),
    )
    .returning()
  if (!row) throw smsNotFound('Emergency contact not found.')
  return toJsonModel<StudentEmergencyContact>(row)
}

export async function deleteEmergencyContact(
  studentId: string,
  contactId: string,
): Promise<void> {
  const client = await db()
  const [row] = await client
    .delete(studentEmergencyContacts)
    .where(
      and(
        eq(studentEmergencyContacts.id, contactId),
        eq(studentEmergencyContacts.studentId, studentId),
      ),
    )
    .returning({ id: studentEmergencyContacts.id })
  if (!row) throw smsNotFound('Emergency contact not found.')
}

// ---------------------------------------------------------------------------
// Staff HR record
// ---------------------------------------------------------------------------

function emptyHrRecord(staffProfileId: string): StaffHrRecord {
  return {
    staffProfileId,
    dateOfBirth: null,
    maritalStatus: null,
    stateOfOrigin: null,
    lga: null,
    nin: null,
    bankName: null,
    bankAccountName: null,
    bankAccountNumber: null,
    tin: null,
    pensionPfa: null,
    pensionRsaPin: null,
    nextOfKinName: null,
    nextOfKinRelationship: null,
    nextOfKinPhone: null,
    nextOfKinAddress: null,
    guarantorName: null,
    guarantorPhone: null,
    guarantorAddress: null,
    bloodGroup: null,
    genotype: null,
    medicalNotes: null,
    updatedById: null,
    createdAt: null,
    updatedAt: null,
  }
}

export async function getStaffHrRecord(
  staffProfileId: string,
): Promise<StaffHrRecord> {
  const client = await db()
  await assertStaff(client, staffProfileId)
  const [row] = await client
    .select()
    .from(staffHrRecords)
    .where(eq(staffHrRecords.staffProfileId, staffProfileId))
    .limit(1)
  return row ? toJsonModel<StaffHrRecord>(row) : emptyHrRecord(staffProfileId)
}

export async function saveStaffHrRecord(
  staffProfileId: string,
  input: StaffHrRecordUpdate,
  userId: string,
): Promise<StaffHrRecord> {
  const client = await db()
  await assertStaff(client, staffProfileId)
  const now = new Date().toISOString()
  const [row] = await client
    .insert(staffHrRecords)
    .values({ ...input, staffProfileId, updatedById: userId, createdAt: now, updatedAt: now })
    .onConflictDoUpdate({
      target: staffHrRecords.staffProfileId,
      set: { ...input, updatedById: userId, updatedAt: now },
    })
    .returning()
  return toJsonModel<StaffHrRecord>(row)
}
