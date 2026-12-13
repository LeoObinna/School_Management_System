/**
 * TOTP multi-factor authentication service (Phase 27).
 *
 * Enrollment issues a base32 secret (AES-GCM encrypted at rest) and an
 * otpauth URI for the authenticator app. Confirmation proves the user
 * can generate codes and returns one-time recovery codes. Login
 * verification accepts either a TOTP code or an unused recovery code and
 * records the consumed time step to block replay.
 */
import { and, eq, isNull, lt, or } from 'drizzle-orm'
import {
  mfaRecoveryCodes,
  userMfaMethods,
  users,
} from '../../database/schema'
import {
  buildOtpAuthUri,
  generateTotpSecret,
  verifyTotp,
} from '../utils/auth/totp'
import { decryptSecret, encryptSecret } from '../utils/auth/secret-box'
import {
  createRecoveryCode,
  hashInvitationToken,
} from '../utils/auth/invitations'
import { smsConflict, smsNotFound } from '../utils/http-errors'
import { runBatch, type SmsDb } from '../utils/pagination'

async function db(): Promise<SmsDb> {
  return (await import('../utils/db')).db
}

const MFA_ISSUER = 'Victorious Children School'
const RECOVERY_CODE_COUNT = 10

export interface MfaEnrollmentStart {
  secret: string
  otpauthUri: string
}

export async function beginMfaEnrollment(
  userId: string,
  accountName: string,
  keyMaterial: string,
): Promise<MfaEnrollmentStart> {
  const client = await db()
  const [user] = await client
    .select({ mfaEnabled: users.mfaEnabled })
    .from(users)
    .where(eq(users.id, userId))
    .limit(1)
  if (!user) {
    throw smsNotFound('User not found.')
  }
  if (user.mfaEnabled) {
    throw smsConflict(
      'Two-factor authentication is already enabled. Disable it first to re-enroll.',
    )
  }

  const secret = generateTotpSecret()
  const secretEncrypted = await encryptSecret(secret, keyMaterial)
  const now = new Date().toISOString()

  await client
    .delete(userMfaMethods)
    .where(
      and(
        eq(userMfaMethods.userId, userId),
        eq(userMfaMethods.type, 'totp'),
        isNull(userMfaMethods.confirmedAt),
      ),
    )
  await client.insert(userMfaMethods).values({
    userId,
    type: 'totp',
    secretEncrypted,
    createdAt: now,
    updatedAt: now,
  })

  return {
    secret,
    otpauthUri: buildOtpAuthUri({
      secret,
      accountName,
      issuer: MFA_ISSUER,
    }),
  }
}

export async function confirmMfaEnrollment(
  userId: string,
  code: string,
  keyMaterial: string,
): Promise<{ recoveryCodes: string[] }> {
  const client = await db()
  const [method] = await client
    .select()
    .from(userMfaMethods)
    .where(
      and(
        eq(userMfaMethods.userId, userId),
        eq(userMfaMethods.type, 'totp'),
        isNull(userMfaMethods.confirmedAt),
      ),
    )
    .limit(1)
  if (!method) {
    throw smsNotFound('Start two-factor enrollment before confirming a code.')
  }

  const secret = await decryptSecret(method.secretEncrypted, keyMaterial)
  const result = await verifyTotp(secret, code)
  if (!result.valid || result.step == null) {
    throw smsConflict('That code is not valid. Check your authenticator app.')
  }

  const now = new Date().toISOString()
  const recoveryCodes = Array.from(
    { length: RECOVERY_CODE_COUNT },
    () => createRecoveryCode(),
  )
  const hashes = await Promise.all(
    recoveryCodes.map((recoveryCode) => hashInvitationToken(recoveryCode)),
  )

  await runBatch(client, [
    client
      .update(userMfaMethods)
      .set({
        confirmedAt: now,
        lastUsedStep: result.step,
        updatedAt: now,
      })
      .where(eq(userMfaMethods.id, method.id)),
    client
      .update(users)
      .set({ mfaEnabled: true, updatedAt: now })
      .where(eq(users.id, userId)),
    client.delete(mfaRecoveryCodes).where(eq(mfaRecoveryCodes.userId, userId)),
    client.insert(mfaRecoveryCodes).values(
      hashes.map((codeHash) => ({ userId, codeHash, createdAt: now })),
    ),
  ])

  return { recoveryCodes }
}

export async function verifyMfaChallenge(
  userId: string,
  code: string,
  keyMaterial: string,
): Promise<boolean> {
  const client = await db()
  const [method] = await client
    .select()
    .from(userMfaMethods)
    .where(
      and(
        eq(userMfaMethods.userId, userId),
        eq(userMfaMethods.type, 'totp'),
      ),
    )
    .limit(1)
  if (!method || !method.confirmedAt) {
    return false
  }

  const secret = await decryptSecret(method.secretEncrypted, keyMaterial)
  const result = await verifyTotp(secret, code, {
    lastUsedStep: method.lastUsedStep,
  })
  if (result.valid && result.step != null) {
    // Conditional update makes concurrent replays of the same step no-ops.
    await client
      .update(userMfaMethods)
      .set({
        lastUsedStep: result.step,
        updatedAt: new Date().toISOString(),
      })
      .where(
        and(
          eq(userMfaMethods.id, method.id),
          or(
            isNull(userMfaMethods.lastUsedStep),
            lt(userMfaMethods.lastUsedStep, result.step),
          ),
        ),
      )
    return true
  }

  // Fall back to a one-time recovery code.
  const codeHash = await hashInvitationToken(code.trim().toUpperCase())
  const [recovery] = await client
    .select({ id: mfaRecoveryCodes.id })
    .from(mfaRecoveryCodes)
    .where(
      and(
        eq(mfaRecoveryCodes.userId, userId),
        eq(mfaRecoveryCodes.codeHash, codeHash),
        isNull(mfaRecoveryCodes.usedAt),
      ),
    )
    .limit(1)
  if (!recovery) {
    return false
  }
  await client
    .update(mfaRecoveryCodes)
    .set({ usedAt: new Date().toISOString() })
    .where(
      and(
        eq(mfaRecoveryCodes.id, recovery.id),
        isNull(mfaRecoveryCodes.usedAt),
      ),
    )
  return true
}

export async function disableMfa(userId: string): Promise<void> {
  const client = await db()
  const now = new Date().toISOString()
  await runBatch(client, [
    client.delete(userMfaMethods).where(eq(userMfaMethods.userId, userId)),
    client.delete(mfaRecoveryCodes).where(eq(mfaRecoveryCodes.userId, userId)),
    client
      .update(users)
      .set({ mfaEnabled: false, updatedAt: now })
      .where(eq(users.id, userId)),
  ])
}
