/**
 * Phase 4 gate — per-guardian permissions are decided from the link,
 * not from a client-supplied id or the parent's other children.
 */
import { describe, expect, it } from 'vitest'
import {
  activeGuardianLinks,
  findGuardianLink,
  guardianAllows,
  guardianCanAccessChild,
  guardianChildIds,
  isGuardianLinkActive,
  todayDateIso,
} from '../guardian-scope'
import type { GuardianChildLink } from '../../types'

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

describe('guardian link activity', () => {
  it('treats a link without dates as active', () => {
    expect(isGuardianLinkActive(link(), '2026-12-13')).toBe(true)
  })

  it('honours the start and end dates inclusively', () => {
    const windowed = link({ activeFrom: '2026-09-01', activeTo: '2026-12-31' })
    expect(isGuardianLinkActive(windowed, '2026-08-31')).toBe(false)
    expect(isGuardianLinkActive(windowed, '2026-09-01')).toBe(true)
    expect(isGuardianLinkActive(windowed, '2026-12-31')).toBe(true)
    expect(isGuardianLinkActive(windowed, '2027-01-01')).toBe(false)
  })

  it('excludes expired links from children and active lists', () => {
    const links = [
      link({ studentId: 'child-a', activeTo: '2026-01-01' }),
      link({ studentId: 'child-b' }),
      link({ studentId: 'child-b' }),
    ]
    expect(activeGuardianLinks(links, '2026-12-13').map((l) => l.studentId)).toEqual([
      'child-b',
      'child-b',
    ])
    expect(guardianChildIds(links, '2026-12-13')).toEqual(['child-b'])
  })

  it('uses the UTC calendar date by default', () => {
    expect(todayDateIso(new Date('2026-12-13T23:30:00.000Z'))).toBe(
      '2026-12-13',
    )
  })
})

describe('guardian capabilities', () => {
  it('maps each capability to its own flag', () => {
    const child = link({
      canViewAcademic: false,
      canViewFinance: true,
      canViewMedical: false,
      canPickup: true,
      canReceiveNotifications: false,
    })
    expect(guardianAllows(child, 'academic')).toBe(false)
    expect(guardianAllows(child, 'finance')).toBe(true)
    expect(guardianAllows(child, 'medical')).toBe(false)
    expect(guardianAllows(child, 'pickup')).toBe(true)
    expect(guardianAllows(child, 'notifications')).toBe(false)
  })

  it('denies everything when the link is absent', () => {
    expect(guardianAllows(undefined, 'academic')).toBe(false)
    expect(
      guardianCanAccessChild([link()], 'other-child', 'academic'),
    ).toBe(false)
  })

  it('keeps permissions per child for one account', () => {
    // The same guardian is allowed grades for child A but only billing
    // for child B — the gate must not leak A's flags to B.
    const links = [
      link({ studentId: 'child-a', canViewAcademic: true, canViewFinance: false }),
      link({ studentId: 'child-b', canViewAcademic: false, canViewFinance: true }),
    ]
    expect(guardianCanAccessChild(links, 'child-a', 'academic')).toBe(true)
    expect(guardianCanAccessChild(links, 'child-a', 'finance')).toBe(false)
    expect(guardianCanAccessChild(links, 'child-b', 'academic')).toBe(false)
    expect(guardianCanAccessChild(links, 'child-b', 'finance')).toBe(true)
  })

  it('denies an expired link even when the flags allow', () => {
    const expired = link({ activeTo: '2025-12-31' })
    expect(
      guardianCanAccessChild([expired], 'child-a', 'academic', '2026-12-13'),
    ).toBe(false)
  })

  it('findGuardianLink returns the first matching link', () => {
    expect(findGuardianLink([link()], 'child-a')?.relationship).toBe('mother')
    expect(findGuardianLink([link()], 'child-z')).toBeUndefined()
  })
})
