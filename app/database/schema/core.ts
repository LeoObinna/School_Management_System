/**
 * Core identity & access tables.
 *
 * users, roles, permissions, join tables, school settings, audit logs.
 * Follows README §12 and the dependency order in README §40.
 *
 * The 5-table RBAC shape (users, roles, permissions, role_permissions,
 * user_roles) is preserved verbatim — no flattening to a single
 * users.role column. Sessions stay stateless signed cookies + KV
 * revocation; there is NO sessions table here.
 */
import {
  sqliteTable,
  text,
  integer,
  uniqueIndex,
  index,
  primaryKey,
} from 'drizzle-orm/sqlite-core'
import { sql } from 'drizzle-orm'
import { genderEnum } from './enums'
import { campuses } from './campus'

// ---------------------------------------------------------------------------
// Users
// ---------------------------------------------------------------------------
export const users = sqliteTable(
  'users',
  {
    id: text('id')
      .primaryKey()
      .$defaultFn(() => crypto.randomUUID()),
    name: text('name').notNull(),
    email: text('email').notNull(),
    password: text('password').notNull(),
    phone: text('phone'),
    gender: genderEnum('gender'),
    avatarUrl: text('avatar_url'),
    isActive: integer('is_active', { mode: 'boolean' })
      .default(true)
      .notNull(),
    emailVerifiedAt: text('email_verified_at'),
    lastLoginAt: text('last_login_at'),
    // Credential lockout (requirements §15 / §8). Consecutive failed
    // logins are counted per account; once the threshold is reached the
    // account is locked until `locked_until` and admins are alerted.
    failedLoginAttempts: integer('failed_login_attempts')
      .default(0)
      .notNull(),
    lockedUntil: text('locked_until'),
    lastFailedLoginAt: text('last_failed_login_at'),
    // First-login / credential lifecycle (Phase 27). Invited accounts
    // start with must_change_password = true; MFA is required for
    // privileged roles and becomes usable once a TOTP method is confirmed.
    mustChangePassword: integer('must_change_password', { mode: 'boolean' })
      .default(false)
      .notNull(),
    passwordChangedAt: text('password_changed_at'),
    mfaRequired: integer('mfa_required', { mode: 'boolean' })
      .default(false)
      .notNull(),
    mfaEnabled: integer('mfa_enabled', { mode: 'boolean' })
      .default(false)
      .notNull(),
    locale: text('locale').default('en').notNull(),
    deactivatedAt: text('deactivated_at'),
    createdAt: text('created_at')
      .$defaultFn(() => new Date().toISOString())
      .notNull(),
    updatedAt: text('updated_at')
      .$defaultFn(() => new Date().toISOString())
      .notNull(),
    deletedAt: text('deleted_at'),
  },
  (t) => ({
    emailIdx: uniqueIndex('users_email_idx').on(t.email),
    // Partial unique index (migration 0029): one live account per phone.
    phoneIdx: uniqueIndex('users_phone_live_idx')
      .on(t.phone)
      .where(sql`${t.phone} IS NOT NULL AND ${t.deletedAt} IS NULL`),
  }),
)

// ---------------------------------------------------------------------------
// Roles
// ---------------------------------------------------------------------------
export const roles = sqliteTable(
  'roles',
  {
    id: text('id')
      .primaryKey()
      .$defaultFn(() => crypto.randomUUID()),
    name: text('name').notNull(),
    slug: text('slug').notNull(),
    description: text('description'),
    isSystem: integer('is_system', { mode: 'boolean' })
      .default(false)
      .notNull(),
    createdAt: text('created_at')
      .$defaultFn(() => new Date().toISOString())
      .notNull(),
    updatedAt: text('updated_at')
      .$defaultFn(() => new Date().toISOString())
      .notNull(),
  },
  (t) => ({
    slugIdx: uniqueIndex('roles_slug_idx').on(t.slug),
  }),
)

// ---------------------------------------------------------------------------
// Permissions
// ---------------------------------------------------------------------------
export const permissions = sqliteTable(
  'permissions',
  {
    id: text('id')
      .primaryKey()
      .$defaultFn(() => crypto.randomUUID()),
    name: text('name').notNull(),
    slug: text('slug').notNull(),
    group: text('group'),
    description: text('description'),
    createdAt: text('created_at')
      .$defaultFn(() => new Date().toISOString())
      .notNull(),
  },
  (t) => ({
    slugIdx: uniqueIndex('permissions_slug_idx').on(t.slug),
  }),
)

// ---------------------------------------------------------------------------
// Role <-> Permission (many-to-many)
// ---------------------------------------------------------------------------
export const rolePermissions = sqliteTable(
  'role_permissions',
  {
    roleId: text('role_id')
      .notNull()
      .references(() => roles.id, { onDelete: 'cascade' }),
    permissionId: text('permission_id')
      .notNull()
      .references(() => permissions.id, { onDelete: 'cascade' }),
    createdAt: text('created_at')
      .$defaultFn(() => new Date().toISOString())
      .notNull(),
  },
  (t) => ({
    pk: primaryKey({ columns: [t.roleId, t.permissionId] }),
  }),
)

// ---------------------------------------------------------------------------
// User <-> Role (many-to-many)
// ---------------------------------------------------------------------------
export const userRoles = sqliteTable(
  'user_roles',
  {
    userId: text('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    roleId: text('role_id')
      .notNull()
      .references(() => roles.id, { onDelete: 'cascade' }),
    // NULL = the role applies on every campus.
    campusId: text('campus_id').references(() => campuses.id, {
      onDelete: 'restrict',
    }),
    createdAt: text('created_at')
      .$defaultFn(() => new Date().toISOString())
      .notNull(),
  },
  (t) => ({
    pk: primaryKey({ columns: [t.userId, t.roleId] }),
    userIdx: index('user_roles_user_idx').on(t.userId),
  }),
)

// ---------------------------------------------------------------------------
// Invitations (no self-registration into private roles)
// ---------------------------------------------------------------------------
export const userInvitations = sqliteTable(
  'user_invitations',
  {
    id: text('id')
      .primaryKey()
      .$defaultFn(() => crypto.randomUUID()),
    campusId: text('campus_id').references(() => campuses.id, {
      onDelete: 'restrict',
    }),
    email: text('email').notNull(),
    phone: text('phone'),
    /**
     * When the invitation is for a student login, the student it should
     * link on acceptance. Kept as a plain id to avoid a circular schema
     * import between core and people.
     */
    targetStudentId: text('target_student_id'),
    /** Parent / teacher / staff record to link on acceptance (plain ids, as above). */
    targetParentId: text('target_parent_id'),
    targetTeacherId: text('target_teacher_id'),
    targetStaffProfileId: text('target_staff_profile_id'),
    /** SHA-256 hex of the single-use invitation token; the raw token is never stored. */
    tokenHash: text('token_hash').notNull(),
    expiresAt: text('expires_at').notNull(),
    acceptedAt: text('accepted_at'),
    revokedAt: text('revoked_at'),
    createdById: text('created_by_id').references(() => users.id, {
      onDelete: 'set null',
    }),
    createdAt: text('created_at')
      .$defaultFn(() => new Date().toISOString())
      .notNull(),
    updatedAt: text('updated_at')
      .$defaultFn(() => new Date().toISOString())
      .notNull(),
  },
  (t) => ({
    tokenIdx: uniqueIndex('user_invitations_token_idx').on(t.tokenHash),
    emailIdx: index('user_invitations_email_idx').on(t.email),
    phoneIdx: index('user_invitations_phone_idx').on(t.phone),
  }),
)

/**
 * One-time sign-in codes sent by SMS (phone login). Only an HMAC of the
 * six-digit code is stored; a code expires after 10 minutes, is used
 * once, and is void after five wrong attempts.
 */
export const phoneLoginCodes = sqliteTable(
  'phone_login_codes',
  {
    id: text('id')
      .primaryKey()
      .$defaultFn(() => crypto.randomUUID()),
    phone: text('phone').notNull(),
    codeHash: text('code_hash').notNull(),
    attempts: integer('attempts').default(0).notNull(),
    expiresAt: text('expires_at').notNull(),
    consumedAt: text('consumed_at'),
    createdAt: text('created_at')
      .$defaultFn(() => new Date().toISOString())
      .notNull(),
  },
  (t) => ({
    phoneIdx: index('phone_login_codes_phone_idx').on(t.phone, t.createdAt),
  }),
)

export const userInvitationRoles = sqliteTable(
  'user_invitation_roles',
  {
    invitationId: text('invitation_id')
      .notNull()
      .references(() => userInvitations.id, { onDelete: 'cascade' }),
    roleId: text('role_id')
      .notNull()
      .references(() => roles.id, { onDelete: 'cascade' }),
    createdAt: text('created_at')
      .$defaultFn(() => new Date().toISOString())
      .notNull(),
  },
  (t) => ({
    pk: primaryKey({ columns: [t.invitationId, t.roleId] }),
  }),
)

// ---------------------------------------------------------------------------
// MFA (TOTP) + recovery codes
// ---------------------------------------------------------------------------
export const userMfaMethods = sqliteTable(
  'user_mfa_methods',
  {
    id: text('id')
      .primaryKey()
      .$defaultFn(() => crypto.randomUUID()),
    userId: text('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    type: text('type').default('totp').notNull(),
    /** AES-GCM envelope of the base32 TOTP secret (see auth/secret-box). */
    secretEncrypted: text('secret_encrypted').notNull(),
    confirmedAt: text('confirmed_at'),
    lastUsedStep: integer('last_used_step'),
    createdAt: text('created_at')
      .$defaultFn(() => new Date().toISOString())
      .notNull(),
    updatedAt: text('updated_at')
      .$defaultFn(() => new Date().toISOString())
      .notNull(),
  },
  (t) => ({
    userTypeIdx: uniqueIndex('user_mfa_methods_user_type_idx').on(
      t.userId,
      t.type,
    ),
  }),
)

export const mfaRecoveryCodes = sqliteTable(
  'mfa_recovery_codes',
  {
    id: text('id')
      .primaryKey()
      .$defaultFn(() => crypto.randomUUID()),
    userId: text('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    codeHash: text('code_hash').notNull(),
    usedAt: text('used_at'),
    createdAt: text('created_at')
      .$defaultFn(() => new Date().toISOString())
      .notNull(),
  },
  (t) => ({
    userIdx: index('mfa_recovery_codes_user_idx').on(t.userId),
  }),
)

// ---------------------------------------------------------------------------
// School settings (key/value)
// ---------------------------------------------------------------------------
export const schoolSettings = sqliteTable(
  'school_settings',
  {
    id: text('id')
      .primaryKey()
      .$defaultFn(() => crypto.randomUUID()),
    // Nullable for school-wide settings; campus-specific settings set it.
    campusId: text('campus_id').references(() => campuses.id, {
      onDelete: 'restrict',
    }),
    key: text('key').notNull(),
    value: text('value'),
    type: text('type').default('string').notNull(),
    group: text('group'),
    createdAt: text('created_at')
      .$defaultFn(() => new Date().toISOString())
      .notNull(),
    updatedAt: text('updated_at')
      .$defaultFn(() => new Date().toISOString())
      .notNull(),
  },
  (t) => ({
    keyIdx: uniqueIndex('school_settings_key_idx').on(t.key),
  }),
)

// ---------------------------------------------------------------------------
// Audit logs
// ---------------------------------------------------------------------------
export const auditLogs = sqliteTable(
  'audit_logs',
  {
    id: text('id')
      .primaryKey()
      .$defaultFn(() => crypto.randomUUID()),
    campusId: text('campus_id').references(() => campuses.id, {
      onDelete: 'restrict',
    }),
    requestId: text('request_id'),
    userId: text('user_id').references(() => users.id, {
      onDelete: 'set null',
    }),
    action: text('action').notNull(),
    resource: text('resource').notNull(),
    resourceId: text('resource_id'),
    description: text('description'),
    ipAddress: text('ip_address'),
    userAgent: text('user_agent'),
    metadata: text('metadata'), // JSON string
    /** Redacted JSON snapshots for change auditing (Phase 27). */
    beforeJson: text('before_json'),
    afterJson: text('after_json'),
    /** internal | restricted | confidential — controls snapshot reads. */
    sensitivity: text('sensitivity').default('internal').notNull(),
    createdAt: text('created_at')
      .$defaultFn(() => new Date().toISOString())
      .notNull(),
  },
  (t) => ({
    userIdx: index('audit_logs_user_idx').on(t.userId),
    resourceIdx: index('audit_logs_resource_idx').on(t.resource, t.resourceId),
    createdIdx: index('audit_logs_created_idx').on(t.createdAt),
  }),
)
