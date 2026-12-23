/**
 * Invitation service (Phase 27).
 *
 * Private-role accounts are never self-registered. An administrator
 * invites an email (optionally by SMS as well), the raw single-use token
 * is returned once for delivery, and only its SHA-256 hash is stored.
 * Accepting the invitation creates the account already activated — the
 * user chose their own password, so no forced change is needed.
 */
import { and, desc, eq, inArray, isNull, or } from 'drizzle-orm'
import {
  parents,
  roles,
  staffProfiles,
  students,
  teachers,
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
import {
  canLinkProfile,
  missingRoleIds,
  profileLinks,
  rolesRequireMfa,
  type ProfileLink,
  type ProfileTargets,
} from '../utils/auth/account-linking'
import {
  normalizePhone,
  placeholderEmailForPhone,
  visibleEmail,
} from '../../shared/utils/phone'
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
// Kept with the account rules so the seed and the app share one list.
import { MFA_REQUIRED_ROLE_SLUGS } from '../../shared/utils/account-authority'
export { MFA_REQUIRED_ROLE_SLUGS }

export interface InvitationCreateInput extends ProfileTargets {
  /** Optional when a phone number is given (phone-only accounts). */
  email?: string | null
  phone?: string | null
  roleIds: string[]
  campusId?: string | null
}

export interface InvitationCreateOptions {
  /**
   * The caller may also manage users. Only then does an address that
   * already has an account gain the roles directly, instead of the
   * request failing.
   */
  canGrantExistingAccount?: boolean
}

export type InvitationCreateResult =
  | {
      kind: 'invited'
      invitation: InvitationListItem
      token: string
      expiresAt: string
    }
  | {
      kind: 'granted'
      userId: string
      email: string
      addedRoles: { id: string; name: string; slug: string }[]
      linked: ProfileLink[]
    }

const PROFILE_LABEL: Record<ProfileLink['kind'], string> = {
  student: 'pupil',
  parent: 'parent',
  teacher: 'teacher',
  staff: 'staff',
}

/** Current owner of each named record; throws if a record is missing. */
async function loadProfileOwners(
  client: SmsDb,
  links: ProfileLink[],
): Promise<Map<string, string | null>> {
  const owners = new Map<string, string | null>()
  for (const link of links) {
    const table =
      link.kind === 'student'
        ? students
        : link.kind === 'parent'
          ? parents
          : link.kind === 'teacher'
            ? teachers
            : staffProfiles
    const [row] = await client
      .select({ userId: table.userId })
      .from(table)
      .where(and(eq(table.id, link.id), isNull(table.deletedAt)))
      .limit(1)
    if (!row) {
      throw smsNotFound(`The ${PROFILE_LABEL[link.kind]} record was not found.`)
    }
    owners.set(`${link.kind}:${link.id}`, row.userId)
  }
  return owners
}

/**
 * Statements that set each record's user_id. The `user_id IS NULL`
 * guard means a record already linked to another login is never taken.
 */
export function profileLinkStatements(
  client: SmsDb,
  links: ProfileLink[],
  userId: string,
  now: string,
): D1BatchItem[] {
  return links.map((link) => {
    switch (link.kind) {
      case 'student':
        return client
          .update(students)
          .set({ userId, updatedAt: now })
          .where(and(eq(students.id, link.id), isNull(students.userId)))
      case 'parent':
        return client
          .update(parents)
          .set({ userId, updatedAt: now })
          .where(and(eq(parents.id, link.id), isNull(parents.userId)))
      case 'teacher':
        return client
          .update(teachers)
          .set({ userId, updatedAt: now })
          .where(and(eq(teachers.id, link.id), isNull(teachers.userId)))
      case 'staff':
        return client
          .update(staffProfiles)
          .set({ userId, updatedAt: now })
          .where(
            and(eq(staffProfiles.id, link.id), isNull(staffProfiles.userId)),
          )
    }
  }) as D1BatchItem[]
}

export interface InvitationListItem {
  id: string
  /** Null for a phone-only invitation. */
  email: string | null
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
  options: InvitationCreateOptions = {},
): Promise<InvitationCreateResult> {
  const client = await db()
  const phone = normalizePhone(input.phone)
  if (input.phone && !phone) {
    throw smsConflict('Enter a valid phone number, for example 0803 123 4567.')
  }
  const email = input.email
    ? normalizeEmail(input.email)
    : phone
      ? placeholderEmailForPhone(phone)
      : null
  if (!email) {
    throw smsConflict('Enter an email address or a phone number.')
  }
  const roleIds = [...new Set(input.roleIds)]

  if (roleIds.length === 0) {
    throw smsConflict('Select at least one role for the invitation.')
  }

  const roleRows = await client
    .select({ id: roles.id, name: roles.name, slug: roles.slug })
    .from(roles)
    .where(inArray(roles.id, roleIds))
  if (roleRows.length !== roleIds.length) {
    throw smsNotFound('One or more selected roles no longer exist.')
  }

  const links = profileLinks(input)
  const owners = await loadProfileOwners(client, links)

  const [existingUser] = await client
    .select({ id: users.id, mfaRequired: users.mfaRequired })
    .from(users)
    .where(
      and(
        phone
          ? or(eq(users.email, email), eq(users.phone, phone))
          : eq(users.email, email),
        isNull(users.deletedAt),
      ),
    )
    .limit(1)

  if (existingUser) {
    if (!options.canGrantExistingAccount) {
      throw smsConflict(
        'An account already exists for this email address or phone number. Someone who can manage users can add the role to that account.',
      )
    }
    return grantToExistingAccount(client, {
      userId: existingUser.id,
      email,
      alreadyMfaRequired: existingUser.mfaRequired,
      roleRows,
      links,
      owners,
      campusId: input.campusId ?? null,
    })
  }

  for (const link of links) {
    if (owners.get(`${link.kind}:${link.id}`)) {
      throw smsConflict(
        `That ${PROFILE_LABEL[link.kind]} record is already linked to another account.`,
      )
    }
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
          phone
            ? or(eq(userInvitations.email, email), eq(userInvitations.phone, phone))
            : eq(userInvitations.email, email),
          isNull(userInvitations.acceptedAt),
          isNull(userInvitations.revokedAt),
        ),
      ),
    client.insert(userInvitations).values({
      id: invitationId,
      email,
      phone,
      campusId: input.campusId ?? null,
      targetStudentId: input.targetStudentId ?? null,
      targetParentId: input.targetParentId ?? null,
      targetTeacherId: input.targetTeacherId ?? null,
      targetStaffProfileId: input.targetStaffProfileId ?? null,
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
    kind: 'invited',
    token,
    expiresAt,
    invitation: {
      id: invitationId,
      email: visibleEmail(email),
      phone,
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

/**
 * Adds the missing roles to an account that already exists and links
 * the named records to it. Used for staff who are also parents, and any
 * person who gains a second role.
 */
async function grantToExistingAccount(
  client: SmsDb,
  input: {
    userId: string
    email: string
    alreadyMfaRequired: boolean
    roleRows: { id: string; name: string; slug: string }[]
    links: ProfileLink[]
    owners: Map<string, string | null>
    campusId: string | null
  },
): Promise<InvitationCreateResult> {
  for (const link of input.links) {
    if (!canLinkProfile(input.owners.get(`${link.kind}:${link.id}`), input.userId)) {
      throw smsConflict(
        `That ${PROFILE_LABEL[link.kind]} record is already linked to another account.`,
      )
    }
  }

  const current = await client
    .select({ roleId: userRoles.roleId })
    .from(userRoles)
    .where(eq(userRoles.userId, input.userId))
  const toAdd = missingRoleIds(
    current.map((row) => row.roleId),
    input.roleRows.map((role) => role.id),
  )
  const addedRoles = input.roleRows.filter((role) => toAdd.includes(role.id))
  const now = new Date().toISOString()
  const newLinks = input.links.filter(
    (link) => !input.owners.get(`${link.kind}:${link.id}`),
  )

  const statements: D1BatchItem[] = [
    ...toAdd.map((roleId) =>
      client.insert(userRoles).values({
        userId: input.userId,
        roleId,
        campusId: input.campusId,
        createdAt: now,
      }),
    ),
    ...profileLinkStatements(client, newLinks, input.userId, now),
  ]
  // Adding a privileged role turns MFA on; it is never turned off here.
  if (
    !input.alreadyMfaRequired &&
    rolesRequireMfa(
      addedRoles.map((role) => role.slug),
      MFA_REQUIRED_ROLE_SLUGS,
    )
  ) {
    statements.push(
      client
        .update(users)
        .set({ mfaRequired: true, updatedAt: now })
        .where(eq(users.id, input.userId)),
    )
  }
  if (statements.length > 0) {
    await runBatch(client, statements)
  }

  return {
    kind: 'granted',
    userId: input.userId,
    email: input.email,
    addedRoles,
    linked: newLinks,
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
    email: visibleEmail(row.email),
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

  const userId = crypto.randomUUID()
  const statements = await accountFromInvitationStatements(client, invitation, {
    userId,
    name: input.name,
    passwordHash: await hashPassword(input.password),
    mustChangePassword: false,
    now,
  })
  await runBatch(client, statements)

  return { userId, email: invitation.email }
}

type InvitationRow = typeof userInvitations.$inferSelect

/** A pending, unexpired invitation for this phone number, if any. */
export async function findPendingInvitationByPhone(
  client: SmsDb,
  phone: string,
  nowMs: number = Date.now(),
): Promise<InvitationRow | null> {
  const rows = await client
    .select()
    .from(userInvitations)
    .where(
      and(
        eq(userInvitations.phone, phone),
        isNull(userInvitations.acceptedAt),
        isNull(userInvitations.revokedAt),
      ),
    )
    .orderBy(desc(userInvitations.createdAt))
    .limit(1)
  const row = rows[0]
  return row && new Date(row.expiresAt).getTime() > nowMs ? row : null
}

/**
 * The batch that turns an invitation into an account: the user row, its
 * roles, the accepted mark, and the links to the named records. Shared
 * by the invitation link and the phone-code sign-in.
 */
export async function accountFromInvitationStatements(
  client: SmsDb,
  invitation: InvitationRow,
  options: {
    userId: string
    name: string
    passwordHash: string
    mustChangePassword: boolean
    now: string
  },
): Promise<D1BatchItem[]> {
  const { userId, now } = options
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
  const requiresMfa = rolesRequireMfa(
    roleRows.map((role) => role.slug),
    MFA_REQUIRED_ROLE_SLUGS,
  )

  const existingUser = await client
    .select({ id: users.id })
    .from(users)
    .where(
      and(
        invitation.phone
          ? or(eq(users.email, invitation.email), eq(users.phone, invitation.phone))
          : eq(users.email, invitation.email),
        isNull(users.deletedAt),
      ),
    )
    .limit(1)
  if (existingUser.length > 0) {
    throw smsConflict('An account already exists for this email address or phone number.')
  }

  return [
    client.insert(users).values({
      id: userId,
      name: options.name.trim(),
      email: invitation.email,
      phone: invitation.phone,
      password: options.passwordHash,
      isActive: true,
      emailVerifiedAt: visibleEmail(invitation.email) ? now : null,
      mustChangePassword: options.mustChangePassword,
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
    // Link the new account to the pupil, parent, teacher or staff record
    // the invitation names, so each portal resolves the right person.
    // The user_id IS NULL guard never takes an already linked record.
    ...profileLinkStatements(client, profileLinks(invitation), userId, now),
  ]
}

export const INVITATION_TTL = { days: INVITATION_TTL_DAYS } as const
