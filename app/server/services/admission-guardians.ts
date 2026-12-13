/**
 * Admission guardian service (Phase 2).
 *
 * Applications carry many guardians with proposed portal permissions.
 * At offer/enrolment the guardians are synchronised into `parents` and
 * `student_parents` (per-link permissions preserved) so one parent
 * account can hold different visibility for different children.
 *
 * Guardians are never hard-deleted: `isActive` retires one.
 */
import { and, asc, desc, eq, isNull, sql } from 'drizzle-orm'
import {
  admissionApplications,
  admissionGuardians,
  parents,
  studentParents,
} from '../../database/schema'
import {
  smsConflict,
  smsNotFound,
} from '../utils/http-errors'
import { toJsonList } from '../utils/serialize'
import {
  runBatch,
  type D1BatchItem,
  type SmsDb,
} from '../utils/pagination'
import type {
  AdmissionGuardianInput,
  AdmissionGuardianUpdate,
} from '../../shared/schemas/admissions'
import type { AdmissionGuardian } from '../../shared/types'

async function db(): Promise<SmsDb> {
  return (await import('../utils/db')).db
}

type ApplicationRow = typeof admissionApplications.$inferSelect
type GuardianRow = typeof admissionGuardians.$inferSelect

const LOADABLE_STATUSES = ['rejected', 'withdrawn']

async function applicationOrThrow(
  client: SmsDb,
  applicationId: string,
): Promise<ApplicationRow> {
  const [row] = await client
    .select()
    .from(admissionApplications)
    .where(eq(admissionApplications.id, applicationId))
    .limit(1)
  if (!row) throw smsNotFound('Application not found.')
  return row
}

function assertEditable(row: ApplicationRow): void {
  if (LOADABLE_STATUSES.includes(row.status)) {
    throw smsConflict(
      'Guardians cannot be changed on a rejected or withdrawn application.',
    )
  }
}

export async function listGuardians(
  client: SmsDb,
  applicationId: string,
): Promise<AdmissionGuardian[]> {
  const rows = await client
    .select()
    .from(admissionGuardians)
    .where(eq(admissionGuardians.applicationId, applicationId))
    .orderBy(
      desc(admissionGuardians.isPrimary),
      asc(admissionGuardians.createdAt),
    )
  return toJsonList<AdmissionGuardian>(rows)
}

export async function addGuardian(
  applicationId: string,
  input: AdmissionGuardianInput,
): Promise<AdmissionGuardian[]> {
  const client = await db()
  const app = await applicationOrThrow(client, applicationId)
  assertEditable(app)

  const existing = await listGuardians(client, applicationId)
  const isPrimary = input.isPrimary ?? existing.length === 0
  const now = new Date().toISOString()

  const statements: D1BatchItem[] = []
  if (isPrimary) {
    statements.push(
      client
        .update(admissionGuardians)
        .set({ isPrimary: false, updatedAt: now })
        .where(eq(admissionGuardians.applicationId, applicationId)),
    )
  }
  statements.push(
    client.insert(admissionGuardians).values({
      applicationId,
      firstName: input.firstName,
      lastName: input.lastName,
      otherNames: input.otherNames ?? null,
      relationship: input.relationship,
      phone: input.phone ?? null,
      email: input.email ?? null,
      address: input.address ?? null,
      occupation: input.occupation ?? null,
      isPrimary,
      isEmergencyContact: input.isEmergencyContact ?? isPrimary,
      canViewAcademic: input.canViewAcademic ?? true,
      canViewFinance: input.canViewFinance ?? true,
      canViewMedical: input.canViewMedical ?? false,
      canPickup: input.canPickup ?? isPrimary,
      canReceiveNotifications: input.canReceiveNotifications ?? true,
      createdAt: now,
      updatedAt: now,
    }),
  )
  await runBatch(client, statements)
  return listGuardians(client, applicationId)
}

export async function updateGuardian(
  applicationId: string,
  guardianId: string,
  input: AdmissionGuardianUpdate,
): Promise<AdmissionGuardian[]> {
  const client = await db()
  const app = await applicationOrThrow(client, applicationId)
  assertEditable(app)

  const [guardian] = await client
    .select()
    .from(admissionGuardians)
    .where(
      and(
        eq(admissionGuardians.id, guardianId),
        eq(admissionGuardians.applicationId, applicationId),
      ),
    )
    .limit(1)
  if (!guardian) throw smsNotFound('Guardian not found.')

  const now = new Date().toISOString()
  const statements: D1BatchItem[] = []
  if (input.isPrimary === true) {
    statements.push(
      client
        .update(admissionGuardians)
        .set({ isPrimary: false, updatedAt: now })
        .where(eq(admissionGuardians.applicationId, applicationId)),
    )
  }
  statements.push(
    client
      .update(admissionGuardians)
      .set({ ...input, updatedAt: now })
      .where(eq(admissionGuardians.id, guardianId)),
  )
  await runBatch(client, statements)
  return listGuardians(client, applicationId)
}

/** Retires a guardian; the row and its history are retained. */
export async function deactivateGuardian(
  applicationId: string,
  guardianId: string,
): Promise<AdmissionGuardian[]> {
  const client = await db()
  await applicationOrThrow(client, applicationId)
  const [row] = await client
    .update(admissionGuardians)
    .set({ isActive: false, isPrimary: false, updatedAt: new Date().toISOString() })
    .where(
      and(
        eq(admissionGuardians.id, guardianId),
        eq(admissionGuardians.applicationId, applicationId),
      ),
    )
    .returning({ id: admissionGuardians.id })
  if (!row) throw smsNotFound('Guardian not found.')
  return listGuardians(client, applicationId)
}

// ---------------------------------------------------------------------------
// Enrolment synchronisation
// ---------------------------------------------------------------------------

export interface GuardianLink {
  guardianId: string
  parentId: string
  relationship: string
  isPrimary: boolean
  isEmergencyContact: boolean
  canViewAcademic: boolean
  canViewFinance: boolean
  canViewMedical: boolean
  canPickup: boolean
  canReceiveNotifications: boolean
}

interface ResolvedParent {
  parentId: string
  statements: D1BatchItem[]
}

/**
 * Finds an existing parent by email (case-insensitive) or phone, or
 * prepares an insert. All ids are generated up front because a D1 batch
 * cannot read earlier statements' results.
 */
async function resolveParent(
  client: SmsDb,
  guardian: GuardianRow,
  campusId: string,
  now: string,
): Promise<ResolvedParent> {
  const statements: D1BatchItem[] = []
  if (guardian.email) {
    const [existing] = await client
      .select()
      .from(parents)
      .where(sql`lower(${parents.email}) = ${guardian.email.toLowerCase()}`)
      .limit(1)
    if (existing) {
      if (existing.deletedAt) {
        statements.push(
          client
            .update(parents)
            .set({ deletedAt: null, isActive: true, updatedAt: now })
            .where(eq(parents.id, existing.id)),
        )
      }
      return { parentId: existing.id, statements }
    }
  }
  if (guardian.phone) {
    const [existing] = await client
      .select()
      .from(parents)
      .where(and(eq(parents.phone, guardian.phone), isNull(parents.deletedAt)))
      .limit(1)
    if (existing) return { parentId: existing.id, statements }
  }

  const parentId = crypto.randomUUID()
  statements.push(
    client.insert(parents).values({
      id: parentId,
      campusId,
      firstName: guardian.firstName,
      lastName: guardian.lastName,
      otherNames: guardian.otherNames,
      email: guardian.email,
      phone: guardian.phone,
      address: guardian.address,
      occupation: guardian.occupation,
      isActive: true,
      createdAt: now,
      updatedAt: now,
    }),
  )
  return { parentId, statements }
}

/**
 * Builds the parent/student-parent statements for every active guardian
 * of an application. When an application has no guardian rows but still
 * carries the legacy single-guardian fields, one primary guardian is
 * created so no pupil is enrolled guardian-less.
 */
export async function buildGuardianSync(
  client: SmsDb,
  app: ApplicationRow,
  studentId: string,
  campusId: string,
): Promise<{ statements: D1BatchItem[]; links: GuardianLink[] }> {
  const now = new Date().toISOString()
  const statements: D1BatchItem[] = []

  const allGuardians = await client
    .select()
    .from(admissionGuardians)
    .where(eq(admissionGuardians.applicationId, app.id))
    .orderBy(asc(admissionGuardians.createdAt))
  let guardians = allGuardians.filter((guardian) => guardian.isActive)

  // The legacy single-guardian fields are a fallback only when no guardian
  // row was ever captured — explicitly deactivating every guardian must
  // not silently resurrect the legacy record.
  if (allGuardians.length === 0 && app.guardianName) {
    const legacyId = crypto.randomUUID()
    const parts = app.guardianName.trim().split(/\s+/)
    const legacy = {
      id: legacyId,
      applicationId: app.id,
      firstName: parts[0]!,
      lastName: parts.slice(1).join(' ') || parts[0]!,
      otherNames: null,
      relationship: 'guardian',
      phone: app.guardianPhone,
      email: app.guardianEmail,
      address: app.address,
      occupation: null,
      isPrimary: true,
      isEmergencyContact: true,
      canViewAcademic: true,
      canViewFinance: true,
      canViewMedical: false,
      canPickup: true,
      canReceiveNotifications: true,
      isActive: true,
      createdAt: now,
      updatedAt: now,
    } satisfies GuardianRow
    guardians = [legacy]
    statements.push(
      client.insert(admissionGuardians).values(legacy),
    )
  }

  const links: GuardianLink[] = []
  for (const guardian of guardians) {
    const resolved = await resolveParent(client, guardian, campusId, now)
    statements.push(...resolved.statements)
    statements.push(
      client
        .insert(studentParents)
        .values({
          studentId,
          parentId: resolved.parentId,
          relationship: guardian.relationship,
          isPrimary: guardian.isPrimary,
          isEmergencyContact: guardian.isEmergencyContact,
          canViewAcademic: guardian.canViewAcademic,
          canViewFinance: guardian.canViewFinance,
          canViewMedical: guardian.canViewMedical,
          canPickup: guardian.canPickup,
          canReceiveNotifications: guardian.canReceiveNotifications,
          activeFrom: now.slice(0, 10),
          createdAt: now,
        })
        .onConflictDoUpdate({
          target: [studentParents.studentId, studentParents.parentId],
          set: {
            relationship: guardian.relationship,
            isPrimary: guardian.isPrimary,
            isEmergencyContact: guardian.isEmergencyContact,
            canViewAcademic: guardian.canViewAcademic,
            canViewFinance: guardian.canViewFinance,
            canViewMedical: guardian.canViewMedical,
            canPickup: guardian.canPickup,
            canReceiveNotifications: guardian.canReceiveNotifications,
          },
        }),
    )
    links.push({
      guardianId: guardian.id,
      parentId: resolved.parentId,
      relationship: guardian.relationship,
      isPrimary: guardian.isPrimary,
      isEmergencyContact: guardian.isEmergencyContact,
      canViewAcademic: guardian.canViewAcademic,
      canViewFinance: guardian.canViewFinance,
      canViewMedical: guardian.canViewMedical,
      canPickup: guardian.canPickup,
      canReceiveNotifications: guardian.canReceiveNotifications,
    })
  }

  return { statements, links }
}
