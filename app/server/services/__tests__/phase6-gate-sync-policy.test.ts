/**
 * Phase 6 gate — offline gate-device conflict policy (assumption 11).
 *
 * Student release is never accepted offline; staff movements are
 * accepted; future/stale events are rejected; a replayed client event
 * id is an idempotent duplicate.
 */
import { describe, expect, it } from 'vitest'
import {
  OFFLINE_MAX_AGE_DAYS,
  evaluateOfflineEvent,
  type OfflinePolicyContext,
} from '../gate-sync-policy'

const NOW = '2026-12-14T10:00:00.000Z'

function context(overrides: Partial<OfflinePolicyContext> = {}): OfflinePolicyContext {
  return {
    now: NOW,
    references: new Map([
      ['student-1', true],
      ['teacher-1', true],
      ['staff-1', true],
    ]),
    ...overrides,
  }
}

describe('offline event policy', () => {
  it('accepts staff in and out movements', () => {
    for (const direction of ['in', 'out'] as const) {
      const decision = evaluateOfflineEvent(
        {
          clientEventId: `s-${direction}`,
          eventType: 'staff_gate',
          direction,
          occurredAt: '2026-12-14T07:45:00.000Z',
          personType: 'teacher',
          teacherId: 'teacher-1',
        },
        context(),
      )
      expect(decision).toEqual({ outcome: 'accepted', code: null, reason: null })
    }
  })

  it('accepts a student drop-off but never an offline release', () => {
    const dropOff = evaluateOfflineEvent(
      {
        clientEventId: 'drop-1',
        eventType: 'student_gate',
        direction: 'in',
        occurredAt: '2026-12-14T07:40:00.000Z',
        studentId: 'student-1',
      },
      context(),
    )
    expect(dropOff.outcome).toBe('accepted')

    const release = evaluateOfflineEvent(
      {
        clientEventId: 'release-1',
        eventType: 'student_gate',
        direction: 'out',
        occurredAt: '2026-12-14T09:30:00.000Z',
        studentId: 'student-1',
      },
      context(),
    )
    expect(release.outcome).toBe('conflict')
    expect(release.code).toBe('student_release_requires_online')
  })

  it('treats a replayed client event id as an idempotent duplicate', () => {
    const decision = evaluateOfflineEvent(
      {
        clientEventId: 'dup-1',
        eventType: 'staff_gate',
        direction: 'in',
        occurredAt: '2026-12-14T07:45:00.000Z',
        personType: 'teacher',
        teacherId: 'teacher-1',
      },
      context({ knownClientEventIds: ['dup-1'] }),
    )
    expect(decision.outcome).toBe('duplicate')
    expect(decision.code).toBe('duplicate_event')
  })

  it('rejects future-dated and stale events', () => {
    const future = evaluateOfflineEvent(
      {
        clientEventId: 'future-1',
        eventType: 'staff_gate',
        direction: 'in',
        occurredAt: '2026-12-14T10:30:00.000Z',
        personType: 'teacher',
        teacherId: 'teacher-1',
      },
      context(),
    )
    expect(future.outcome).toBe('rejected')
    expect(future.code).toBe('event_in_future')

    const stale = evaluateOfflineEvent(
      {
        clientEventId: 'stale-1',
        eventType: 'staff_gate',
        direction: 'in',
        occurredAt: '2026-12-01T07:45:00.000Z',
        personType: 'teacher',
        teacherId: 'teacher-1',
      },
      context(),
    )
    expect(stale.outcome).toBe('rejected')
    expect(stale.code).toBe('event_too_old')
    expect(OFFLINE_MAX_AGE_DAYS).toBe(7)
  })

  it('rejects malformed directions, timestamps and event types', () => {
    const badDirection = evaluateOfflineEvent(
      {
        clientEventId: 'bad-direction',
        eventType: 'staff_gate',
        direction: 'sideways',
        occurredAt: '2026-12-14T07:45:00.000Z',
        personType: 'teacher',
        teacherId: 'teacher-1',
      },
      context(),
    )
    expect(badDirection.code).toBe('invalid_direction')

    const badTime = evaluateOfflineEvent(
      {
        clientEventId: 'bad-time',
        eventType: 'staff_gate',
        direction: 'in',
        occurredAt: 'not-a-date',
        personType: 'teacher',
        teacherId: 'teacher-1',
      },
      context(),
    )
    expect(badTime.code).toBe('invalid_occurred_at')

    const badType = evaluateOfflineEvent(
      {
        clientEventId: 'bad-type',
        eventType: 'visitor_gate',
        direction: 'in',
        occurredAt: '2026-12-14T07:45:00.000Z',
      },
      context(),
    )
    expect(badType.code).toBe('unknown_event_type')
  })

  it('rejects unknown people and invalid person selections', () => {
    const unknownStudent = evaluateOfflineEvent(
      {
        clientEventId: 'unknown-student',
        eventType: 'student_gate',
        direction: 'in',
        occurredAt: '2026-12-14T07:45:00.000Z',
        studentId: 'student-missing',
      },
      context(),
    )
    expect(unknownStudent.code).toBe('unknown_student')

    const bothPeople = evaluateOfflineEvent(
      {
        clientEventId: 'both',
        eventType: 'staff_gate',
        direction: 'in',
        occurredAt: '2026-12-14T07:45:00.000Z',
        personType: 'teacher',
        teacherId: 'teacher-1',
        staffProfileId: 'staff-1',
      },
      context(),
    )
    expect(bothPeople.code).toBe('invalid_person')

    const unknownStaff = evaluateOfflineEvent(
      {
        clientEventId: 'unknown-staff',
        eventType: 'staff_gate',
        direction: 'out',
        occurredAt: '2026-12-14T09:30:00.000Z',
        personType: 'staff',
        staffProfileId: 'staff-missing',
      },
      context(),
    )
    expect(unknownStaff.code).toBe('unknown_person')
  })
})
