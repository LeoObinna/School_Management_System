/**
 * Phase 4 gate — linked-child + per-guardian permission scoping on the
 * parent portal. Denials must happen before any query so a probing
 * parent cannot distinguish "not my child" from "not permitted" by
 * timing, and a second guardian's flags never leak between children.
 */
import { describe, expect, it } from 'vitest'
import {
  getChildAssignments,
  getChildAttendance,
  getChildResults,
  getChildTimetable,
  listMyTeachers,
} from '../parents-self'
import type { ActorProfile } from '../../utils/auth/actor'
import type { GuardianChildLink } from '../../../shared/types'

function link(overrides: Partial<GuardianChildLink> = {}): GuardianChildLink {
  return {
    studentId: 'child-a',
    relationship: 'mother',
    isPrimary: true,
    canViewAcademic: true,
    canViewFinance: true,
    canViewMedical: false,
    canPickup: true,
    canReceiveNotifications: true,
    activeFrom: null,
    activeTo: null,
    ...overrides,
  }
}

function actor(overrides: Partial<ActorProfile> = {}): ActorProfile {
  return {
    userId: 'parent-user',
    isStaff: false,
    isAdmin: false,
    teacherId: null,
    studentId: null,
    staffProfileId: null,
    children: ['child-a'],
    guardianLinks: [link()],
    ...overrides,
  }
}

describe('parent portal guardian gates (Phase 4)', () => {
  it('rejects an academic read when the link does not grant it', async () => {
    const restricted = actor({
      guardianLinks: [link({ canViewAcademic: false })],
    })

    await expect(
      getChildResults(
        'child-a',
        { sessionId: 's-1', termId: 't-1' },
        restricted,
      ),
    ).rejects.toThrow('guardian permissions')

    await expect(
      getChildAttendance('child-a', { sessionId: 's-1' }, restricted),
    ).rejects.toThrow('guardian permissions')

    await expect(
      getChildAssignments('child-a', {} as never, restricted),
    ).rejects.toThrow('guardian permissions')

    await expect(
      getChildTimetable('child-a', {} as never, restricted),
    ).rejects.toThrow('guardian permissions')
  })

  it('rejects a child whose link has expired (removed from children)', async () => {
    const stale = actor({
      children: [],
      guardianLinks: [link({ activeTo: '2025-12-31' })],
    })

    await expect(
      getChildAttendance('child-a', { sessionId: 's-1' }, stale),
    ).rejects.toThrow('You can only view your own children.')
  })

  it('rejects a sibling scope mismatch even with academic permission', async () => {
    const multi = actor({
      children: ['child-a', 'child-b'],
      guardianLinks: [
        link({ studentId: 'child-a' }),
        link({ studentId: 'child-b', canViewAcademic: false }),
      ],
    })

    await expect(
      getChildAssignments('child-b', {} as never, multi),
    ).rejects.toThrow('guardian permissions')
  })

  it('hides teacher contacts when no child grants academic access', async () => {
    const restricted = actor({
      guardianLinks: [link({ canViewAcademic: false })],
    })
    await expect(listMyTeachers(restricted)).resolves.toEqual({ data: [] })
  })

  it('still rejects a student that is not linked at all', async () => {
    await expect(
      getChildResults(
        'someone-else',
        { sessionId: 's-1', termId: 't-1' },
        actor(),
      ),
    ).rejects.toThrow('You can only view your own children.')
  })
})
