/**
 * Offline gate-device conflict policy (requirements §5.5 / §6.3 /
 * Phase 6, assumption 11).
 *
 * A device may replay queued movements, but the server keeps the safety
 * authority:
 *  - student release (`out`) is never accepted offline — releasing a
 *    child requires the live pick-up-authorization check;
 *  - staff in/out movements are accepted while offline;
 *  - future-dated or stale events are rejected rather than guessed;
 *  - a repeated `clientEventId` is an idempotent duplicate, not a new
 *    movement.
 *
 * This module is pure so every branch is covered by tests without D1.
 */
import type {
  GateSyncEventStatus,
  GateSyncEventType,
} from '../../shared/types'

export const OFFLINE_MAX_FUTURE_SKEW_MINUTES = 5
export const OFFLINE_MAX_AGE_DAYS = 7

export interface OfflineEventInput {
  clientEventId: string
  eventType: string
  direction: string
  occurredAt: string
  studentId?: string | null
  personType?: string | null
  teacherId?: string | null
  staffProfileId?: string | null
}

export interface OfflinePolicyContext {
  /** Server "now" as an ISO-8601 timestamp. */
  now: string
  /** clientEventIds already recorded for this device. */
  knownClientEventIds?: Iterable<string>
  /**
   * Identifier -> exists map. The service loads these from the roster
   * before evaluating the batch, so an unknown person is rejected.
   */
  references?: Map<string, boolean>
  maxFutureSkewMinutes?: number
  maxAgeDays?: number
}

export interface OfflineDecision {
  outcome: GateSyncEventStatus
  /** Stable machine code (null for accepted/duplicate). */
  code: string | null
  /** Human-readable explanation stored with the sync event. */
  reason: string | null
}

function decision(
  outcome: GateSyncEventStatus,
  code: string | null,
  reason: string | null,
): OfflineDecision {
  return { outcome, code, reason }
}

function referenceExists(
  value: string | null | undefined,
  references: Map<string, boolean> | undefined,
): boolean {
  if (!value) return false
  if (!references) return true
  return references.get(value) === true
}

function isKnownEventType(value: string): value is GateSyncEventType {
  return value === 'student_gate' || value === 'staff_gate'
}

export function evaluateOfflineEvent(
  event: OfflineEventInput,
  context: OfflinePolicyContext,
): OfflineDecision {
  const known = context.knownClientEventIds
  if (known) {
    for (const id of known) {
      if (id === event.clientEventId) {
        return decision(
          'duplicate',
          'duplicate_event',
          'This client event id was already processed.',
        )
      }
    }
  }

  if (event.direction !== 'in' && event.direction !== 'out') {
    return decision(
      'rejected',
      'invalid_direction',
      'Direction must be "in" or "out".',
    )
  }

  const occurred = Date.parse(event.occurredAt)
  if (Number.isNaN(occurred)) {
    return decision(
      'rejected',
      'invalid_occurred_at',
      'occurredAt is not a valid timestamp.',
    )
  }

  const now = Date.parse(context.now)
  const skewMinutes = context.maxFutureSkewMinutes ?? OFFLINE_MAX_FUTURE_SKEW_MINUTES
  if (occurred > now + skewMinutes * 60_000) {
    return decision(
      'rejected',
      'event_in_future',
      'The event timestamp is in the future.',
    )
  }

  const maxAgeDays = context.maxAgeDays ?? OFFLINE_MAX_AGE_DAYS
  if (occurred < now - maxAgeDays * 24 * 60 * 60_000) {
    return decision(
      'rejected',
      'event_too_old',
      `The event is older than the ${maxAgeDays}-day offline window.`,
    )
  }

  if (!isKnownEventType(event.eventType)) {
    return decision(
      'rejected',
      'unknown_event_type',
      `Unsupported event type "${event.eventType}".`,
    )
  }

  if (event.eventType === 'student_gate') {
    if (!event.studentId) {
      return decision(
        'rejected',
        'missing_student',
        'A student gate event requires studentId.',
      )
    }
    if (!referenceExists(event.studentId, context.references)) {
      return decision(
        'rejected',
        'unknown_student',
        'The student does not exist.',
      )
    }
    if (event.direction === 'out') {
      return decision(
        'conflict',
        'student_release_requires_online',
        'Student release must be verified online against the pick-up authorization.',
      )
    }
    return decision('accepted', null, null)
  }

  // staff_gate
  const hasTeacher = !!event.teacherId
  const hasStaffProfile = !!event.staffProfileId
  if (
    (event.personType !== 'teacher' && event.personType !== 'staff') ||
    hasTeacher === hasStaffProfile
  ) {
    return decision(
      'rejected',
      'invalid_person',
      'Specify exactly one staff person and a matching personType.',
    )
  }
  const personId = event.personType === 'teacher' ? event.teacherId : event.staffProfileId
  if (!referenceExists(personId, context.references)) {
    return decision(
      'rejected',
      'unknown_person',
      'The staff member does not exist.',
    )
  }
  return decision('accepted', null, null)
}
