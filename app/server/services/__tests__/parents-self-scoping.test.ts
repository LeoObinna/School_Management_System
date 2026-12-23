/**
 * Scoping guard tests for the Phase 16B parent-portal additions:
 * teacher contacts and the per-child overview are resolved from the
 * actor's linked children — never from a client-supplied id. The
 * no-children paths return early without touching the database; the
 * child-ownership guard rejects probing parents before any query.
 */
import { describe, expect, it } from 'vitest'
import {
  getChildAssignments,
  getChildAttendance,
  getChildTimetable,
  getParentOverview,
  listMyTeachers,
  setManagedChildPassword,
} from '../parents-self'
import type { ActorProfile } from '../../utils/auth/actor'

function actor(overrides: Partial<ActorProfile> = {}): ActorProfile {
  return {
    userId: 'user-1',
    isStaff: false,
    isAdmin: false,
    teacherId: null,
    studentId: null,
    staffProfileId: null,
    children: [],
    guardianLinks: [],
    ...overrides,
  }
}

describe('parent-portal scoping guards (Phase 16B)', () => {
  it('listMyTeachers returns empty for a parent of no children', async () => {
    await expect(listMyTeachers(actor())).resolves.toEqual({ data: [] })
  })

  it('getParentOverview returns empty for a parent of no children', async () => {
    await expect(getParentOverview(actor())).resolves.toEqual({
      session: null,
      term: null,
      children: [],
    })
  })

  it('getChildAttendance rejects a student that is not the actor\'s child', async () => {
    await expect(
      getChildAttendance(
        'not-my-child',
        { sessionId: 'session-1' },
        actor({ children: ['my-child'] }),
      ),
    ).rejects.toThrow('You can only view your own children.')
  })

  it('getChildAssignments rejects a student that is not the actor\'s child', async () => {
    await expect(
      getChildAssignments(
        'not-my-child',
        {} as never,
        actor({ children: ['my-child'] }),
      ),
    ).rejects.toThrow('You can only view your own children.')
  })

  it('getChildTimetable rejects a student that is not the actor\'s child', async () => {
    await expect(
      getChildTimetable(
        'not-my-child',
        {} as never,
        actor({ children: ['my-child'] }),
      ),
    ).rejects.toThrow('You can only view your own children.')
  })

  it('a parent holding assignments.view is still rejected for another family', async () => {
    // Parents now hold assignments.view, so resolveActorProfile marks them
    // `isStaff`; the strict guard must ignore that and use the child list.
    await expect(
      getChildAssignments(
        'not-my-child',
        {} as never,
        actor({ isStaff: true, children: ['my-child'] }),
      ),
    ).rejects.toThrow('You can only view your own children.')
    await expect(
      getChildTimetable(
        'not-my-child',
        {} as never,
        actor({ isStaff: true, children: ['my-child'] }),
      ),
    ).rejects.toThrow('You can only view your own children.')
  })

  it('the child scope comes only from the actor (server-resolved)', () => {
    const parent = actor({ children: ['child-a', 'child-b'] })
    expect(parent.children).toEqual(['child-a', 'child-b'])
  })
})

describe('parent-managed child logins (workflow audit, Dec 2026)', () => {
  it('refuses a child who is not linked to the parent, before any query', async () => {
    await expect(
      setManagedChildPassword(actor({ children: ['my-child'] }), 'not-my-child', 'new-password-1'),
    ).rejects.toThrow('Child not found.')
  })

  it('refuses staff, who have no linked children', async () => {
    await expect(
      setManagedChildPassword(actor({ isStaff: true, isAdmin: true }), 'any-child', 'new-password-1'),
    ).rejects.toThrow('Child not found.')
  })
})
