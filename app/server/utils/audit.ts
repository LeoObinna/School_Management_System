/**
 * Audit logging helper (README §26 / Phase 27).
 *
 * Records security and business mutations in `audit_logs`. Auditing is
 * mandatory: a failed audit insert now fails the request instead of
 * being silently swallowed. Mutations that must be atomic with their
 * audit row use {@link auditInsert} inside the same D1 batch as the
 * domain change.
 *
 * Passwords, tokens and secrets are never logged: callers pass only safe
 * fields, and {@link sanitizeAuditPayload} deep-redacts sensitive keys as
 * defence in depth.
 */
import type { H3Event } from 'h3'
import { getRequestHeader, getRequestIP } from 'h3'
import { auditLogs } from '../../database/schema'
import type { D1BatchItem, SmsDb } from './pagination'

const SENSITIVE_KEYS =
  /password|token|secret|authorization|cookie|api[_-]?key|totp|recovery/i

const MAX_DEPTH = 6

/**
 * Recursively redacts sensitive keys and returns a JSON string (or null).
 * Arrays and plain objects are walked; other values are returned as-is.
 */
export function sanitizeAuditPayload(
  value: unknown,
  depth = 0,
): string | null {
  if (value === undefined || value === null) {
    return null
  }
  if (depth > MAX_DEPTH) {
    return JSON.stringify('[truncated]')
  }
  const walk = (input: unknown, level: number): unknown => {
    if (level > MAX_DEPTH) return '[truncated]'
    if (Array.isArray(input)) {
      return input.slice(0, 100).map((item) => walk(item, level + 1))
    }
    if (input && typeof input === 'object') {
      const output: Record<string, unknown> = {}
      for (const [key, entry] of Object.entries(input)) {
        output[key] = SENSITIVE_KEYS.test(key)
          ? '[redacted]'
          : walk(entry, level + 1)
      }
      return output
    }
    return input
  }
  return JSON.stringify(walk(value, depth))
}

export interface AuditEntry {
  userId?: string | null
  campusId?: string | null
  requestId?: string | null
  action: string
  resource: string
  resourceId?: string | null
  description?: string | null
  metadata?: Record<string, unknown>
  /** Optional redacted snapshots for change auditing. */
  before?: Record<string, unknown> | null
  after?: Record<string, unknown> | null
  sensitivity?: 'internal' | 'restricted' | 'confidential'
}

/** Values object shared by both the standalone insert and batch insert. */
export function auditValues(event: H3Event, entry: AuditEntry) {
  const requestId =
    entry.requestId ?? getRequestHeader(event, 'x-request-id') ?? null
  return {
    userId: entry.userId ?? null,
    campusId: entry.campusId ?? null,
    requestId,
    action: entry.action,
    resource: entry.resource,
    resourceId: entry.resourceId ?? null,
    description: entry.description ?? null,
    ipAddress: getRequestIP(event, { xForwardedFor: true }) ?? null,
    userAgent: getRequestHeader(event, 'user-agent') ?? null,
    metadata: entry.metadata ? sanitizeAuditPayload(entry.metadata) : null,
    beforeJson: entry.before ? sanitizeAuditPayload(entry.before) : null,
    afterJson: entry.after ? sanitizeAuditPayload(entry.after) : null,
    sensitivity: entry.sensitivity ?? 'internal',
  }
}

/**
 * Builds an audit insert for use inside a `db.batch()` alongside the
 * mutation it records. The audit row and the business change then commit
 * or roll back together.
 */
export function auditInsert(
  client: SmsDb,
  event: H3Event,
  entry: AuditEntry,
): D1BatchItem {
  return client.insert(auditLogs).values(auditValues(event, entry))
}

/**
 * Writes an audit row in its own statement. Failures propagate: callers
 * must not report success when the audit trail could not be recorded.
 */
export async function writeAudit(
  event: H3Event,
  entry: AuditEntry,
): Promise<void> {
  const { db } = await import('./db')
  await db.insert(auditLogs).values(auditValues(event, entry))
}
