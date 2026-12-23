import { describe, expect, it } from 'vitest'
import {
  canAssignRoles,
  canManageAccount,
  rankOf,
  requiresMfa,
  wouldRemoveLastOwner,
} from '../utils/account-authority'

const manage = (actorRoles: string[], targetRoles: string[], action: Parameters<typeof canManageAccount>[0]['action'], self = false) =>
  canManageAccount({ actorId: 'a', actorRoles, targetId: self ? 'a' : 'b', targetRoles, action }).allowed

describe('account authority', () => {
  it('ranks super admin over owner over admin over everyone else', () => {
    expect(rankOf(['super_admin'])).toBe(4)
    expect(rankOf(['owner', 'parent'])).toBe(3)
    expect(rankOf(['admin'])).toBe(2)
    expect(rankOf(['accountant', 'teacher'])).toBe(1)
    expect(rankOf([])).toBe(0)
  })

  it('lets an admin give ordinary roles but never admin, owner or super admin', () => {
    expect(canAssignRoles(['admin'], ['teacher', 'parent']).allowed).toBe(true)
    expect(canAssignRoles(['admin'], ['admin']).allowed).toBe(false)
    expect(canAssignRoles(['admin'], ['owner']).allowed).toBe(false)
    expect(canAssignRoles(['admin'], ['super_admin']).allowed).toBe(false)
  })

  it('lets the owner give admin and owner but not super admin', () => {
    expect(canAssignRoles(['owner'], ['admin']).allowed).toBe(true)
    expect(canAssignRoles(['owner'], ['owner']).allowed).toBe(true)
    expect(canAssignRoles(['owner'], ['super_admin']).allowed).toBe(false)
    expect(canAssignRoles(['super_admin'], ['super_admin']).allowed).toBe(true)
  })

  it('keeps admins away from top accounts', () => {
    expect(manage(['admin'], ['owner'], 'reset_password')).toBe(false)
    expect(manage(['admin'], ['owner'], 'edit')).toBe(false)
    expect(manage(['admin'], ['admin'], 'deactivate')).toBe(false)
    expect(manage(['admin'], ['owner'], 'unlock')).toBe(false)
    expect(manage(['admin'], ['teacher'], 'reset_password')).toBe(true)
    expect(manage(['admin'], ['accountant'], 'deactivate')).toBe(true)
  })

  it('lets the owner manage admins but not the super admin', () => {
    expect(manage(['owner'], ['admin'], 'reset_password')).toBe(true)
    expect(manage(['owner'], ['super_admin'], 'edit')).toBe(false)
    expect(manage(['super_admin'], ['owner'], 'reset_password')).toBe(true)
  })

  it('stops anyone changing their own roles, password or activation here', () => {
    expect(manage(['owner'], ['owner'], 'change_roles', true)).toBe(false)
    expect(manage(['super_admin'], ['super_admin'], 'reset_password', true)).toBe(false)
    expect(manage(['admin'], ['admin'], 'deactivate', true)).toBe(false)
    expect(manage(['admin'], ['admin'], 'edit', true)).toBe(true)
  })

  it('keeps at least one owner', () => {
    expect(wouldRemoveLastOwner({ activeOwnerIds: ['o1'], targetId: 'o1', targetKeepsOwner: false })).toBe(true)
    expect(wouldRemoveLastOwner({ activeOwnerIds: ['o1', 'o2'], targetId: 'o1', targetKeepsOwner: false })).toBe(false)
    expect(wouldRemoveLastOwner({ activeOwnerIds: ['o1'], targetId: 'o1', targetKeepsOwner: true })).toBe(false)
    expect(wouldRemoveLastOwner({ activeOwnerIds: ['o1'], targetId: 'x', targetKeepsOwner: false })).toBe(false)
  })

  it('requires two-factor for owner, admin, bursar and security accounts', () => {
    expect(requiresMfa(['owner'])).toBe(true)
    expect(requiresMfa(['accountant'])).toBe(true)
    expect(requiresMfa(['teacher', 'parent'])).toBe(false)
  })
})
