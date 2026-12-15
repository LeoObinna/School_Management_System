/**
 * Invitation service (Phase 27).
 *
 * Private-role accounts are never self-registered. An administrator
 * invites an email (optionally by SMS as well), the raw single-use token
 * is returned once for delivery, and only its SHA-256 hash is stored.
 * Accepting the invitation creates the account already activated — the
 * user chose their own password, so no forced change is needed.
 */
import { and, desc, eq, inArray, isNull } from 'drizzle-orm'
import {
  roles,
  students,
  userInvitationRoles,
  userInvitations,
  userRoles,
  users,
} from '../../database/schema'
import { hashPassword } from '../utils/auth/password'
import {
  INVITATION_TTL_DAYS,
  createInvitationToken,
  hashInvitationToken,
  invitationExpiryIso,
} from '../utils/auth/invitations'
import { smsConflict, smsNotFound } from '../utils/http-errors'
import {
  runBatch,
  type D1BatchItem,
  type SmsDb,
} from '../utils/pagination'

async function db(): Promise<SmsDb> {
  return (await import('../utils/db')).db
}

/** Roles that must enroll a second factor before using the portal. */
export const MFA_REQUIRED_ROLE_SLUGS = [
  'super_admin',
  'admin',
  'owner',
  'accountant',
  'security',
] as const

export interface InvitationCreateInput {
  email: string
  phone?: string | null
  roleIds: string[]
  campusId?: string | null
}

export interface InvitationListItem {
  id: string
  email: string
  phone: string | null
  roles: { id: string; name: string; slug: string }[]
  campusId: string | null
  expiresAt: string
  acceptedAt: string | null
  revokedAt: string | null
  createdAt: string
  /** True when still pending and not past its expiry. */
  pending: boolean
}

function normalizeEmail(email: string): string {
  return email.trim().toLowerCase()
}

export async function createInvitation(
  input: InvitationCreateInput,
  createdById: string | null,
): Promise<{ invitation: InvitationListItem; token: string; expiresAt: string }> {
  const client = await db()
  const email = normalizeEmail(input.email)
  const roleIds = [...new Set(input.roleIds)]

  if (roleIds.length === 0) {
    throw smsConflict('Select at least one role for the invitation.')
  }

  const existingUser = await client
    .select({ id: users.id })
    .from(users)
    .where(and(eq(users.email, email), isNull(users.deletedAt)))
    .limit(1)
  if (existingUser.length > 0) {
    throw smsConflict('An account already exists for this email address.')
  }

  const roleRows = await client
    .select({ id: roles.id, name: roles.name, slug: roles.slug })
    .from(roles)
    .where(inArray(roles.id, roleIds))
  if (roleRows.length !== roleIds.length) {
    throw smsNotFound('One or more selected roles no longer exist.')
  }

  const now = new Date().toISOString()
  const token = createInvitationToken()
  const tokenHash = await hashInvitationToken(token)
  const invitationId = crypto.randomUUID()
  const expiresAt = invitationExpiryIso()

  const statements = [
    // Supersede any earlier pending invitation for the same address.
    client
      .update(userInvitations)
      .set({ revokedAt: now, updatedAt: now })
      .where(
        and(
          eq(userInvitations.email, email),
          isNull(userInvitations.acceptedAt),
          isNull(userInvitations.revokedAt),
        ),
      ),
    client.insert(userInvitations).values({
      id: invitationId,
      email,
      phone: input.phone ?? null,
      campusId: input.campusId ?? null,
      tokenHash,
      expiresAt,
      createdById,
      createdAt: now,
      updatedAt: now,
    }),
    ...roleIds.map((roleId) =>
      client
        .insert(userInvitationRoles)
        .values({ invitationId, roleId, createdAt: now }),
    ),
  ]
  await runBatch(client, statements)

  return {
    token,
    expiresAt,
    invitation: {
      id: invitationId,
      email,
      phone: input.phone ?? null,
      roles: roleRows,
      campusId: input.campusId ?? null,
      expiresAt,
      acceptedAt: null,
      revokedAt: null,
      createdAt: now,
      pending: true,
    },
  }
}

export async function listInvitations(): Promise<InvitationListItem[]> {
  const client = await db()
  const rows = await client
    .select()
    .from(userInvitations)
    .orderBy(desc(userInvitations.createdAt))
    .limit(200)

  if (rows.length === 0) return []

  const links = await client
    .select({
      invitationId: userInvitationRoles.invitationId,
      id: roles.id,
      name: roles.name,
      slug: roles.slug,
    })
    .from(userInvitationRoles)
    .innerJoin(roles, eq(roles.id, userInvitationRoles.roleId))
    .where(
      inArray(
        userInvitationRoles.invitationId,
        rows.map((row) => row.id),
      ),
    )

  const rolesByInvitation = new Map<
    string,
    { id: string; name: string; slug: string }[]
  >()
  for (const link of links) {
    const list = rolesByInvitation.get(link.invitationId) ?? []
    list.push({ id: link.id, name: link.name, slug: link.slug })
    rolesByInvitation.set(link.invitationId, list)
  }

  const now = Date.now()
  return rows.map((row) => ({
    id: row.id,
    email: row.email,
    phone: row.phone,
    roles: rolesByInvitation.get(row.id) ?? [],
    campusId: row.campusId,
    expiresAt: row.expiresAt,
    acceptedAt: row.acceptedAt,
    revokedAt: row.revokedAt,
    createdAt: row.createdAt,
    pending:
      !row.acceptedAt &&
      !row.revokedAt &&
      new Date(row.expiresAt).getTime() > now,
  }))
}

export async function revokeInvitation(id: string): Promise<void> {
  const client = await db()
  const [existing] = await client
    .select({ id: userInvitations.id, acceptedAt: userInvitations.acceptedAt })
    .from(userInvitations)
    .where(eq(userInvitations.id, id))
    .limit(1)
  if (!existing) {
    throw smsNotFound('Invitation not found.')
  }
  if (existing.acceptedAt) {
    throw smsConflict('This invitation has already been accepted.')
  }
  const now = new Date().toISOString()
  await client
    .update(userInvitations)
    .set({ revokedAt: now, updatedAt: now })
    .where(eq(userInvitations.id, id))
}

export interface InvitationAcceptInput {
  token: string
  name: string
  password: string
}

export async function acceptInvitation(
  input: InvitationAcceptInput,
): Promise<{ userId: string; email: string }> {
  const client = await db()
  const tokenHash = await hashInvitationToken(input.token)
  const now = new Date().toISOString()
  const nowMs = Date.now()

  const [invitation] = await client
    .select()
    .from(userInvitations)
    .where(eq(userInvitations.tokenHash, tokenHash))
    .limit(1)

  if (
    !invitation ||
    invitation.acceptedAt ||
    invitation.revokedAt ||
    new Date(invitation.expiresAt).getTime() <= nowMs
  ) {
    throw smsNotFound('This invitation is invalid or has expired.')
  }

  const roleLinks = await client
    .select({ roleId: userInvitationRoles.roleId })
    .from(userInvitationRoles)
    .where(eq(userInvitationRoles.invitationId, invitation.id))
  const roleIds = roleLinks.map((link) => link.roleId)
  if (roleIds.length === 0) {
    throw smsConflict('This invitation has no roles assigned.')
  }

  const roleRows = await client
    .select({ slug: roles.slug })
    .from(roles)
    .where(inArray(roles.id, roleIds))
  const requiresMfa = roleRows.some((role) =>
    (MFA_REQUIRED_ROLE_SLUGS as readonly string[]).includes(role.slug),
  )

  const existingUser = await client
    .select({ id: users.id })
    .from(users)
    .where(and(eq(users.email, invitation.email), isNull(users.deletedAt)))
    .limit(1)
  if (existingUser.length > 0) {
    throw smsConflict('An account already exists for this email address.')
  }

  const userId = crypto.randomUUID()
  const passwordHash = await hashPassword(input.password)

  const statements: D1BatchItem[] = [
    client.insert(users).values({
      id: userId,
      name: input.name.trim(),
      email: invitation.email,
      phone: invitation.phone,
      password: passwordHash,
      isActive: true,
      emailVerifiedAt: now,
      mustChangePassword: false,
      passwordChangedAt: now,
      mfaRequired: requiresMfa,
      mfaEnabled: false,
      createdAt: now,
      updatedAt: now,
    }),
    ...roleIds.map((roleId) =>
      client.insert(userRoles).values({
        userId,
        roleId,
        campusId: invitation.campusId,
        createdAt: now,
      }),
    ),
    client
      .update(userInvitations)
      .set({ acceptedAt: now, updatedAt: now })
      .where(eq(userInvitations.id, invitation.id)),
  ]

  // A student invitation links the new account to its student record so
  // the student portal resolves the right person. Never steal an already
  // linked account.
  if (invitation.targetStudentId) {
    statements.push(
      client
        .update(students)
        .set({ userId, updatedAt: now })
        .where(
          and(
            eq(students.id, invitation.targetStudentId),
            isNull(students.userId),
          ),
        ),
    )
  }

  await runBatch(client, statements)

  return { userId, email: invitation.email }
}

export const INVITATION_TTL = { days: INVITATION_TTL_DAYS } as const
