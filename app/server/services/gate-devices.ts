/**
 * Gate device registry and offline sync (requirements §5.5 / §6.3 /
 * Phase 6).
 *
 * Devices authenticate with an opaque token whose SHA-256 hash is the
 * only stored credential. Offline movements are replayed with a stable
 * `clientEventId`, evaluated by the pure conflict policy, and only
 * accepted events are written into the authoritative gate log tables.
 * Every non-duplicate attempt — accepted, conflict or rejected — leaves
 * a ledger row so a disputed release can be explained later.
 */
import { createError } from 'h3'
import {
  and,
  desc,
  eq,
  inArray,
  sql,
  type SQL,
} from 'drizzle-orm'
import { alias } from 'drizzle-orm/sqlite-core'
import {
  gateDevices,
  gateSyncEvents,
  staffGateLogs,
  staffProfiles,
  studentGateLogs,
  students,
  teachers,
  users,
} from '../../database/schema'
import type {
  GateDeviceCreate,
  GateDeviceListQuery,
  GateDeviceUpdate,
  GateSyncBatch,
  GateSyncEventInput,
  GateSyncEventListQuery,
} from '../../shared/schemas'
import type {
  GateDevice,
  GateDeviceRegistration,
  GateSyncEventRecord,
  GateSyncEventResult,
  GateSyncResult,
  Paginated,
} from '../../shared/types'
import type { ActorProfile } from '../utils/auth/actor'
import { utf8ToBytes } from '../utils/auth/encoding'
import { sha256Hex } from '../utils/documents/crypto'
import {
  isUniqueViolation,
  smsConflict,
  smsFieldError,
  smsNotFound,
} from '../utils/http-errors'
import {
  runBatch,
  type D1BatchItem,
  type SmsDb,
} from '../utils/pagination'
import { toJsonModel } from '../utils/serialize'
import { evaluateOfflineEvent } from './gate-sync-policy'

const TOKEN_PREFIX = 'gdk_'
const BATCH_STATEMENT_LIMIT = 80

async function db(): Promise<SmsDb> {
  return (await import('../utils/db')).db
}

/** Generates a 192-bit opaque device token. */
export function generateGateDeviceToken(): string {
  const bytes = new Uint8Array(24)
  crypto.getRandomValues(bytes)
  return (
    TOKEN_PREFIX +
    Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('')
  )
}

export async function hashGateDeviceToken(token: string): Promise<string> {
  return sha256Hex(utf8ToBytes(token))
}

function tokenPrefix(token: string): string {
  return token.slice(0, TOKEN_PREFIX.length + 8)
}

type DeviceRow = typeof gateDevices.$inferSelect

function mapDevice(
  row: DeviceRow,
  registeredByName: string | null,
): GateDevice {
  return toJsonModel<GateDevice>({
    id: row.id,
    name: row.name,
    location: row.location ?? null,
    serialNumber: row.serialNumber ?? null,
    status: row.status,
    tokenPrefix: row.tokenPrefix,
    lastSeenAt: row.lastSeenAt ?? null,
    registeredById: row.registeredById ?? null,
    registeredByName,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  })
}

function deviceSelect(client: SmsDb) {
  const registrar = alias(users, 'device_registrar')
  return client
    .select({
      device: gateDevices,
      registrarName: registrar.name,
    })
    .from(gateDevices)
    .leftJoin(registrar, eq(gateDevices.registeredById, registrar.id))
}

async function reloadDevice(id: string): Promise<GateDevice> {
  const client = await db()
  const [row] = await deviceSelect(client)
    .where(eq(gateDevices.id, id))
    .limit(1)
  if (!row) throw smsNotFound('Gate device not found.')
  return mapDevice(row.device, row.registrarName ?? null)
}

export async function listGateDevices(
  query: GateDeviceListQuery,
): Promise<Paginated<GateDevice>> {
  const client = await db()
  const filter = query.status
    ? eq(gateDevices.status, query.status)
    : undefined
  const totalRows = await client
    .select({ n: sql<number>`cast(count(*) as integer)` })
    .from(gateDevices)
    .where(filter)
  const total = Number(totalRows[0]?.n) || 0
  const rows = await deviceSelect(client)
    .where(filter)
    .orderBy(desc(gateDevices.createdAt))
    .limit(query.perPage)
    .offset((query.page - 1) * query.perPage)
  return {
    data: rows.map((row) => mapDevice(row.device, row.registrarName ?? null)),
    meta: {
      currentPage: query.page,
      perPage: query.perPage,
      total,
      lastPage: Math.max(1, Math.ceil(total / query.perPage)),
    },
  }
}

/**
 * Registers a device and returns its plaintext token exactly once. Only
 * the hash is stored; a lost token must be rotated.
 */
export async function registerGateDevice(
  input: GateDeviceCreate,
  actor: ActorProfile,
): Promise<GateDeviceRegistration> {
  const client = await db()
  const token = generateGateDeviceToken()
  const tokenHash = await hashGateDeviceToken(token)

  try {
    const [created] = await client
      .insert(gateDevices)
      .values({
        name: input.name,
        location: input.location ?? null,
        serialNumber: input.serialNumber ?? null,
        status: 'active',
        tokenHash,
        tokenPrefix: tokenPrefix(token),
        registeredById: actor.userId,
      })
      .returning({ id: gateDevices.id })
    if (!created) throw smsFieldError('form', 'Device could not be registered.')
    return {
      device: await reloadDevice(created.id),
      token,
    }
  } catch (error) {
    if (isUniqueViolation(error)) {
      throw smsConflict('A device with this serial number already exists.')
    }
    throw error
  }
}

export async function updateGateDevice(
  id: string,
  input: GateDeviceUpdate,
): Promise<GateDevice> {
  const client = await db()
  const [existing] = await client
    .select()
    .from(gateDevices)
    .where(eq(gateDevices.id, id))
    .limit(1)
  if (!existing) throw smsNotFound('Gate device not found.')

  try {
    await client
      .update(gateDevices)
      .set({
        name: input.name ?? existing.name,
        location:
          input.location === undefined ? existing.location : input.location,
        serialNumber:
          input.serialNumber === undefined
            ? existing.serialNumber
            : input.serialNumber,
        status: input.status ?? existing.status,
        updatedAt: new Date().toISOString(),
      })
      .where(eq(gateDevices.id, id))
  } catch (error) {
    if (isUniqueViolation(error)) {
      throw smsConflict('A device with this serial number already exists.')
    }
    throw error
  }
  return reloadDevice(id)
}

/** Issues a replacement token; the previous token stops working at once. */
export async function rotateGateDeviceToken(
  id: string,
): Promise<GateDeviceRegistration> {
  const client = await db()
  const [existing] = await client
    .select({ id: gateDevices.id })
    .from(gateDevices)
    .where(eq(gateDevices.id, id))
    .limit(1)
  if (!existing) throw smsNotFound('Gate device not found.')

  const token = generateGateDeviceToken()
  const tokenHash = await hashGateDeviceToken(token)
  await client
    .update(gateDevices)
    .set({
      tokenHash,
      tokenPrefix: tokenPrefix(token),
      updatedAt: new Date().toISOString(),
    })
    .where(eq(gateDevices.id, id))
  return { device: await reloadDevice(id), token }
}

/**
 * Authenticates a device token and stamps last-seen. A revoked device is
 * refused even with the correct token.
 */
export async function authorizeGateDevice(
  id: string,
  token: string,
): Promise<{ id: string; name: string }> {
  if (!token) {
    throw createError({
      statusCode: 401,
      statusMessage: 'Unauthorized',
      message: 'A device token is required (x-device-token header).',
    })
  }
  const client = await db()
  const [row] = await client
    .select()
    .from(gateDevices)
    .where(eq(gateDevices.id, id))
    .limit(1)
  if (!row) {
    throw createError({
      statusCode: 401,
      statusMessage: 'Unauthorized',
      message: 'Unknown device.',
    })
  }
  if (row.status !== 'active') {
    throw createError({
      statusCode: 401,
      statusMessage: 'Unauthorized',
      message: 'This device has been revoked.',
    })
  }
  const hash = await hashGateDeviceToken(token)
  if (hash !== row.tokenHash) {
    throw createError({
      statusCode: 401,
      statusMessage: 'Unauthorized',
      message: 'Invalid device token.',
    })
  }
  await client
    .update(gateDevices)
    .set({ lastSeenAt: new Date().toISOString() })
    .where(eq(gateDevices.id, id))
  return { id: row.id, name: row.name }
}

async function loadReferencePresence(
  client: SmsDb,
  events: GateSyncEventInput[],
): Promise<Map<string, boolean>> {
  const studentIds = [
    ...new Set(events.map((e) => e.studentId).filter(Boolean)),
  ] as string[]
  const teacherIds = [
    ...new Set(events.map((e) => e.teacherId).filter(Boolean)),
  ] as string[]
  const staffIds = [
    ...new Set(events.map((e) => e.staffProfileId).filter(Boolean)),
  ] as string[]

  const references = new Map<string, boolean>()
  if (studentIds.length > 0) {
    const rows = await client
      .select({ id: students.id })
      .from(students)
      .where(inArray(students.id, studentIds))
    for (const row of rows) references.set(row.id, true)
  }
  if (teacherIds.length > 0) {
    const rows = await client
      .select({ id: teachers.id })
      .from(teachers)
      .where(inArray(teachers.id, teacherIds))
    for (const row of rows) references.set(row.id, true)
  }
  if (staffIds.length > 0) {
    const rows = await client
      .select({ id: staffProfiles.id })
      .from(staffProfiles)
      .where(inArray(staffProfiles.id, staffIds))
    for (const row of rows) references.set(row.id, true)
  }
  return references
}

async function loadKnownEventIds(
  client: SmsDb,
  deviceId: string,
  events: GateSyncEventInput[],
): Promise<Set<string>> {
  const ids = [...new Set(events.map((e) => e.clientEventId))]
  if (ids.length === 0) return new Set()
  const rows = await client
    .select({ clientEventId: gateSyncEvents.clientEventId })
    .from(gateSyncEvents)
    .where(
      and(
        eq(gateSyncEvents.deviceId, deviceId),
        inArray(gateSyncEvents.clientEventId, ids),
      ),
    )
  return new Set(rows.map((row) => row.clientEventId))
}

function normalizedMethod(value: string | null | undefined): 'scan' | 'manual' {
  return value === 'manual' ? 'manual' : 'scan'
}

function chunkStatements(items: D1BatchItem[]): D1BatchItem[][] {
  const chunks: D1BatchItem[][] = []
  for (let i = 0; i < items.length; i += BATCH_STATEMENT_LIMIT) {
    chunks.push(items.slice(i, i + BATCH_STATEMENT_LIMIT))
  }
  return chunks
}

/**
 * Applies a device's queued movements. The response reports every event
 * so the device can delete accepted/duplicate rows and surface conflicts
 * to the gate operator.
 */
export async function syncGateDeviceEvents(
  deviceId: string,
  batch: GateSyncBatch,
): Promise<GateSyncResult> {
  const client = await db()
  const now = new Date().toISOString()
  const [references, knownIds] = await Promise.all([
    loadReferencePresence(client, batch.events),
    loadKnownEventIds(client, deviceId, batch.events),
  ])

  const statements: D1BatchItem[] = []
  const results: GateSyncEventResult[] = []
  let accepted = 0
  let conflicts = 0
  let rejected = 0
  let duplicates = 0

  for (const event of batch.events) {
    const decision = evaluateOfflineEvent(event, {
      now,
      knownClientEventIds: knownIds,
      references,
    })
    results.push({
      clientEventId: event.clientEventId,
      status: decision.outcome,
      reason: decision.reason,
    })

    if (decision.outcome === 'duplicate') {
      duplicates += 1
      continue
    }

    if (decision.outcome === 'accepted') {
      accepted += 1
      const method = normalizedMethod(event.method)
      if (event.eventType === 'student_gate') {
        statements.push(
          client.insert(studentGateLogs).values({
            studentId: event.studentId!,
            direction: event.direction as 'in' | 'out',
            method,
            occurredAt: event.occurredAt,
            recordedById: null,
            notes: event.notes ?? null,
          }),
        )
      } else {
        statements.push(
          client.insert(staffGateLogs).values({
            personType: event.personType as 'teacher' | 'staff',
            teacherId:
              event.personType === 'teacher' ? event.teacherId! : null,
            staffProfileId:
              event.personType === 'staff' ? event.staffProfileId! : null,
            direction: event.direction as 'in' | 'out',
            method,
            occurredAt: event.occurredAt,
            recordedById: null,
            notes: event.notes ?? null,
          }),
        )
      }
    } else if (decision.outcome === 'conflict') {
      conflicts += 1
    } else {
      rejected += 1
    }

    const isStudent = event.eventType === 'student_gate'
    statements.push(
      client.insert(gateSyncEvents).values({
        deviceId,
        clientEventId: event.clientEventId,
        eventType: isStudent ? 'student_gate' : 'staff_gate',
        status: decision.outcome,
        direction: (event.direction === 'out' ? 'out' : 'in') as 'in' | 'out',
        method: normalizedMethod(event.method),
        staffPersonType: !isStudent
          ? (event.personType as 'teacher' | 'staff')
          : null,
        studentId: isStudent ? (event.studentId ?? null) : null,
        teacherId:
          !isStudent && event.personType === 'teacher'
            ? (event.teacherId ?? null)
            : null,
        staffProfileId:
          !isStudent && event.personType === 'staff'
            ? (event.staffProfileId ?? null)
            : null,
        occurredAt: event.occurredAt,
        reason: decision.reason,
        payloadJson: JSON.stringify(event),
        processedAt: now,
      }),
    )
  }

  for (const chunk of chunkStatements(statements)) {
    if (chunk.length > 0) await runBatch(client, chunk)
  }

  return {
    deviceId,
    received: batch.events.length,
    accepted,
    conflicts,
    rejected,
    duplicates,
    processedAt: now,
    events: results,
  }
}

export async function listDeviceSyncEvents(
  deviceId: string,
  query: GateSyncEventListQuery,
): Promise<Paginated<GateSyncEventRecord>> {
  const client = await db()
  const [device] = await client
    .select({ id: gateDevices.id })
    .from(gateDevices)
    .where(eq(gateDevices.id, deviceId))
    .limit(1)
  if (!device) throw smsNotFound('Gate device not found.')

  const filters: Array<SQL | undefined> = [
    eq(gateSyncEvents.deviceId, deviceId),
    query.status ? eq(gateSyncEvents.status, query.status) : undefined,
  ]
  const filter = and(...filters)
  const totalRows = await client
    .select({ n: sql<number>`cast(count(*) as integer)` })
    .from(gateSyncEvents)
    .where(filter)
  const total = Number(totalRows[0]?.n) || 0
  const rows = await client
    .select()
    .from(gateSyncEvents)
    .where(filter)
    .orderBy(desc(gateSyncEvents.processedAt))
    .limit(query.perPage)
    .offset((query.page - 1) * query.perPage)
  return {
    data: rows.map((row) =>
      toJsonModel<GateSyncEventRecord>({
        ...row,
        reason: row.reason ?? null,
      }),
    ),
    meta: {
      currentPage: query.page,
      perPage: query.perPage,
      total,
      lastPage: Math.max(1, Math.ceil(total / query.perPage)),
    },
  }
}
