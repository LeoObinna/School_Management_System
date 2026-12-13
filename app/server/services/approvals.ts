/**
 * Shared approval service (Phase 27).
 *
 * Creates immutable approval requests, applies the pure policy in
 * `utils/approvals/policy`, and persists decisions atomically. Domain
 * services call {@link assertApprovedPayload} immediately before
 * executing the approved action so a changed payload cannot ride on an
 * older approval.
 */
import { and, asc, desc, eq, type SQL } from 'drizzle-orm'
import {
  approvalRequests,
  approvalSteps,
  users,
} from '../../database/schema'
import {
  evaluateApprovalDecision,
  payloadMatches,
  type ApprovalDecision,
  type ApprovalRequestState,
  type ApprovalStepState,
} from '../utils/approvals/policy'
import { runBatch, type SmsDb } from '../utils/pagination'
import { smsConflict, smsNotFound } from '../utils/http-errors'

async function db(): Promise<SmsDb> {
  return (await import('../utils/db')).db
}

/** Deterministic JSON so equivalent payloads hash identically. */
export function stableStringify(value: unknown): string {
  if (value === null || typeof value !== 'object') {
    return JSON.stringify(value)
  }
  if (Array.isArray(value)) {
    return `[${value.map((item) => stableStringify(item)).join(',')}]`
  }
  const entries = Object.entries(value as Record<string, unknown>)
    .filter(([, entry]) => entry !== undefined)
    .sort(([a], [b]) => a.localeCompare(b))
  return `{${entries
    .map(([key, entry]) => `${JSON.stringify(key)}:${stableStringify(entry)}`)
    .join(',')}}`
}

export async function hashApprovalPayload(payload: unknown): Promise<string> {
  const digest = await globalThis.crypto.subtle.digest(
    'SHA-256',
    new TextEncoder().encode(stableStringify(payload)),
  )
  return [...new Uint8Array(digest)]
    .map((byte) => byte.toString(16).padStart(2, '0'))
    .join('')
}

export interface CreateApprovalInput {
  campusId?: string | null
  resourceType: string
  resourceId: string
  requestKind: string
  payload: unknown
  /** Approver role slugs in execution order. */
  approverRoleSlugs: string[]
}

export async function createApprovalRequest(
  input: CreateApprovalInput,
  requestedBy: string,
): Promise<{ id: string; payloadHash: string }> {
  if (input.approverRoleSlugs.length === 0) {
    throw smsConflict('An approval request needs at least one approver role.')
  }
  const client = await db()
  const now = new Date().toISOString()
  const id = crypto.randomUUID()
  const payloadHash = await hashApprovalPayload(input.payload)

  await runBatch(client, [
    client.insert(approvalRequests).values({
      id,
      campusId: input.campusId ?? null,
      resourceType: input.resourceType,
      resourceId: input.resourceId,
      requestKind: input.requestKind,
      status: 'pending',
      payloadHash,
      requestedBy,
      requestedAt: now,
      createdAt: now,
      updatedAt: now,
    }),
    ...input.approverRoleSlugs.map((roleSlug, index) =>
      client.insert(approvalSteps).values({
        requestId: id,
        sequence: index + 1,
        requiredRoleSlug: roleSlug,
        status: 'pending',
        createdAt: now,
        updatedAt: now,
      }),
    ),
  ])

  return { id, payloadHash }
}

export interface ApprovalDetail {
  request: ApprovalRequestState & {
    resourceType: string
    resourceId: string
    requestKind: string
    payloadHash: string
    requestedAt: string
    completedAt: string | null
  }
  steps: (ApprovalStepState & {
    decidedBy: string | null
    decidedAt: string | null
    notes: string | null
  })[]
}

export async function getApprovalDetail(
  requestId: string,
): Promise<ApprovalDetail> {
  const client = await db()
  const [request] = await client
    .select()
    .from(approvalRequests)
    .where(eq(approvalRequests.id, requestId))
    .limit(1)
  if (!request) {
    throw smsNotFound('Approval request not found.')
  }
  const steps = await client
    .select()
    .from(approvalSteps)
    .where(eq(approvalSteps.requestId, requestId))
    .orderBy(asc(approvalSteps.sequence))

  return {
    request: {
      id: request.id,
      status: request.status as ApprovalRequestState['status'],
      requestedBy: request.requestedBy,
      resourceType: request.resourceType,
      resourceId: request.resourceId,
      requestKind: request.requestKind,
      payloadHash: request.payloadHash,
      requestedAt: request.requestedAt,
      completedAt: request.completedAt,
    },
    steps: steps.map((step) => ({
      id: step.id,
      sequence: step.sequence,
      requiredRoleSlug: step.requiredRoleSlug,
      status: step.status as ApprovalStepState['status'],
      decidedBy: step.decidedBy,
      decidedAt: step.decidedAt,
      notes: step.notes,
    })),
  }
}

export interface DesiredDecision {
  actorUserId: string
  actorRoleSlugs: readonly string[]
  decision: ApprovalDecision
  notes?: string | null
}

export interface ApprovalListQuery {
  status?: ApprovalRequestStatus
  resourceType?: string
  resourceId?: string
}

export interface ApprovalRequestSummary {
  id: string
  status: ApprovalRequestStatus
  resourceType: string
  resourceId: string
  requestKind: string
  requestedBy: string
  requestedByName: string | null
  requestedAt: string
  completedAt: string | null
  /** Role required by the first pending step, when still pending. */
  currentRoleSlug: string | null
}

/**
 * Approval inbox for `approvals.view` holders. The route decides whether
 * to filter by the caller's roles; the service returns every matching
 * request with its current step role so the UI can explain why an item
 * is not actionable.
 */
export async function listApprovalRequests(
  query: ApprovalListQuery = {},
): Promise<{ data: ApprovalRequestSummary[] }> {
  const client = await db()
  const where: SQL[] = []
  if (query.status) where.push(eq(approvalRequests.status, query.status))
  if (query.resourceType) {
    where.push(eq(approvalRequests.resourceType, query.resourceType))
  }
  if (query.resourceId) {
    where.push(eq(approvalRequests.resourceId, query.resourceId))
  }
  const rows = await client
    .select({
      request: approvalRequests,
      requestedByName: users.name,
    })
    .from(approvalRequests)
    .leftJoin(users, eq(approvalRequests.requestedBy, users.id))
    .where(where.length ? and(...where) : undefined)
    .orderBy(desc(approvalRequests.requestedAt))
    .limit(200)

  const steps = rows.length
    ? await client
        .select({
          requestId: approvalSteps.requestId,
          requiredRoleSlug: approvalSteps.requiredRoleSlug,
          status: approvalSteps.status,
          sequence: approvalSteps.sequence,
        })
        .from(approvalSteps)
        .orderBy(asc(approvalSteps.sequence))
    : []
  const currentRoleByRequest = new Map<string, string>()
  for (const step of steps) {
    if (step.status !== 'pending') continue
    if (!currentRoleByRequest.has(step.requestId)) {
      currentRoleByRequest.set(step.requestId, step.requiredRoleSlug)
    }
  }

  return {
    data: rows.map(({ request, requestedByName }) => ({
      id: request.id,
      status: request.status as ApprovalRequestStatus,
      resourceType: request.resourceType,
      resourceId: request.resourceId,
      requestKind: request.requestKind,
      requestedBy: request.requestedBy,
      requestedByName: requestedByName ?? null,
      requestedAt: request.requestedAt,
      completedAt: request.completedAt,
      currentRoleSlug: currentRoleByRequest.get(request.id) ?? null,
    })),
  }
}

/**
 * Latest request attached to a domain resource. Domain services use this
 * instead of trusting a client-supplied request id.
 */
export async function findApprovalRequestFor(
  resourceType: string,
  resourceId: string,
): Promise<ApprovalDetail | null> {
  const client = await db()
  const [row] = await client
    .select({ id: approvalRequests.id })
    .from(approvalRequests)
    .where(
      and(
        eq(approvalRequests.resourceType, resourceType),
        eq(approvalRequests.resourceId, resourceId),
      ),
    )
    .orderBy(desc(approvalRequests.requestedAt))
    .limit(1)
  if (!row) return null
  return getApprovalDetail(row.id)
}

export async function decideApproval(
  requestId: string,
  input: DesiredDecision,
): Promise<ApprovalDetail> {
  const client = await db()
  const detail = await getApprovalDetail(requestId)
  const outcome = evaluateApprovalDecision(
    detail.request,
    detail.steps,
    input,
  )
  if (!outcome.ok) {
    throw smsConflict(outcome.message)
  }

  const now = new Date().toISOString()
  const statements = [
    client
      .update(approvalSteps)
      .set({
        status: outcome.stepStatus,
        decidedBy: input.actorUserId,
        decidedAt: now,
        notes: input.notes ?? null,
        updatedAt: now,
      })
      .where(eq(approvalSteps.id, outcome.stepId)),
    ...outcome.skippedStepIds.map((stepId) =>
      client
        .update(approvalSteps)
        .set({ status: 'skipped', updatedAt: now })
        .where(and(eq(approvalSteps.id, stepId), eq(approvalSteps.status, 'pending'))),
    ),
    client
      .update(approvalRequests)
      .set({
        status: outcome.requestStatus,
        completedAt:
          outcome.requestStatus === 'pending' ? null : now,
        updatedAt: now,
      })
      .where(eq(approvalRequests.id, requestId)),
  ]
  await runBatch(client, statements)

  const updated = await getApprovalDetail(requestId)
  if (updated.request.status !== 'pending') {
    // Domain state follows the shared decision in the same request (e.g.
    // result publication approved, exam paper released). Imported lazily
    // so the exams service can depend on this module without a cycle.
    const { finalizeApprovalRequest } = await import('./approval-finalizers')
    await finalizeApprovalRequest(updated)
  }
  return updated
}

/**
 * Guards execution of an approved action: the request must be approved
 * and its stored hash must still match the payload about to be applied.
 */
export async function assertApprovedPayload(
  requestId: string,
  payload: unknown,
): Promise<ApprovalDetail> {
  const detail = await getApprovalDetail(requestId)
  if (detail.request.status !== 'approved') {
    throw smsConflict('This action has not been approved.')
  }
  const currentHash = await hashApprovalPayload(payload)
  if (!payloadMatches(detail.request.payloadHash, currentHash)) {
    throw smsConflict(
      'The approved payload has changed. Submit a new approval request.',
    )
  }
  return detail
}
