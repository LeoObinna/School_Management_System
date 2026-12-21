/**
 * Phone sign-in: a one-time SMS code first, then a password.
 *
 *  1. requestPhoneCode  — sends a six-digit code to a number that has an
 *     account or a pending invitation. The reply is the same either way,
 *     and nothing is sent (or paid for) for unknown numbers.
 *  2. verifyPhoneCode   — checks the code. For a pending invitation it
 *     creates the account and links the parent/pupil/staff record. It
 *     returns a short-lived token that can only set a password.
 *  3. setPasswordWithPhoneToken — sets the password and signs in.
 *
 * A code never signs anyone in by itself, so the SMS cost is paid once
 * per parent (and again only to recover a forgotten password). Accounts
 * that need two-step sign-in (owner, accountant, admin…) cannot use
 * phone codes at all: SMS is weaker than their authenticator app.
 */
import { createError, type H3Event } from 'h3'
import { and, desc, eq, gt, isNull } from 'drizzle-orm'
import {
  parents,
  phoneLoginCodes,
  staffProfiles,
  students,
  teachers,
  users,
} from '../../database/schema'
import {
  PHONE_CODE_TTL_SECONDS,
  codeIsUsable,
  evaluateCodeRequest,
  generatePhoneCode,
  hashPhoneCode,
} from '../utils/auth/phone-codes'
import { profileLinks } from '../utils/auth/account-linking'
import { hashPassword, passwordFingerprint } from '../utils/auth/password'
import { base64UrlToBytes, randomToken, timingSafeEqual, utf8ToBytes } from '../utils/auth/encoding'
import { PHONE_SET_TTL_SECONDS, signToken, verifyToken } from '../utils/auth/tokens'
import { issueSession } from '../utils/auth/session-service'
import { revokeAllSessions } from '../utils/auth/revocation'
import { sendSms } from '../utils/sms/termii-client'
import { smsFieldError } from '../utils/http-errors'
import { runBatch } from '../utils/pagination'
import { CLEARED_LOGIN_FAILURES } from '../../shared/utils/login-lock'
import { maskPhone, normalizePhone } from '../../shared/utils/phone'
import type { AuthSessionResponse } from '../../shared/types'
import {
  accountFromInvitationStatements,
  findPendingInvitationByPhone,
} from './invitations'
import { getPublicSchoolSettings } from './school-settings'

async function db() {
  return (await import('../utils/db')).db
}

const WRONG_CODE = 'That code is wrong or has expired. Request a new code.'

function requirePhone(raw: string): string {
  const phone = normalizePhone(raw)
  if (!phone) {
    throw smsFieldError('phone', 'Enter a valid phone number, for example 0803 123 4567.')
  }
  return phone
}

function readTermii(event: H3Event): { apiKey: string; senderId: string } | null {
  const env = (event.context as { cloudflare?: { env?: Record<string, unknown> } })
    .cloudflare?.env
  const apiKey = (env?.TERMII_API_KEY as string | undefined) || process.env.TERMII_API_KEY || ''
  const senderId =
    (env?.TERMII_SENDER_ID as string | undefined) || process.env.TERMII_SENDER_ID || ''
  return apiKey && senderId ? { apiKey, senderId } : null
}

/** A live account for this number, if any. */
async function findUserByPhone(phone: string) {
  const client = await db()
  const [user] = await client
    .select({
      id: users.id,
      name: users.name,
      isActive: users.isActive,
      mfaRequired: users.mfaRequired,
      password: users.password,
    })
    .from(users)
    .where(and(eq(users.phone, phone), isNull(users.deletedAt)))
    .limit(1)
  return user ?? null
}

export interface PhoneCodeRequestResult {
  message: string
  /** Dev only (EXPOSE_RESET_TOKENS with no SMS provider): the code itself. */
  devCode?: string
  /** Who triggered a real send, for the audit log (never returned to the client). */
  auditUserId?: string | null
  sent: boolean
}

export async function requestPhoneCode(
  event: H3Event,
  rawPhone: string,
): Promise<PhoneCodeRequestResult> {
  const phone = requirePhone(rawPhone)
  const client = await db()
  const nowMs = Date.now()
  const generic = `If ${maskPhone(phone)} is registered with the school, a 6-digit code is on its way by SMS.`

  const recent = await client
    .select({ createdAt: phoneLoginCodes.createdAt })
    .from(phoneLoginCodes)
    .where(
      and(
        eq(phoneLoginCodes.phone, phone),
        gt(phoneLoginCodes.createdAt, new Date(nowMs - 3600_000).toISOString()),
      ),
    )
  const decision = evaluateCodeRequest(
    recent.map((row) => Date.parse(row.createdAt)),
    nowMs,
  )
  if (!decision.allowed) {
    throw createError({
      statusCode: 429,
      statusMessage: 'Too Many Requests',
      message: `Please wait ${decision.retryAfterSeconds} seconds before asking for another code.`,
      data: { retryAfterSeconds: decision.retryAfterSeconds },
    })
  }

  const user = await findUserByPhone(phone)
  const eligibleUser = user && user.isActive && !user.mfaRequired ? user : null
  const invitation = eligibleUser ? null : await findPendingInvitationByPhone(client, phone, nowMs)
  if (!eligibleUser && !invitation) {
    // Same reply as a real send; nothing stored, nothing paid for.
    return { message: generic, sent: false }
  }

  const config = useRuntimeConfig(event)
  const code = generatePhoneCode()
  const now = new Date(nowMs).toISOString()
  await runBatch(client, [
    // Only the newest code works.
    client
      .update(phoneLoginCodes)
      .set({ consumedAt: now })
      .where(and(eq(phoneLoginCodes.phone, phone), isNull(phoneLoginCodes.consumedAt))),
    client.insert(phoneLoginCodes).values({
      phone,
      codeHash: await hashPhoneCode(config.sessionSecret, phone, code),
      expiresAt: new Date(nowMs + PHONE_CODE_TTL_SECONDS * 1000).toISOString(),
      createdAt: now,
    }),
  ])

  const termii = readTermii(event)
  if (termii) {
    try {
      const settings = await getPublicSchoolSettings(event)
      await sendSms(termii.apiKey, {
        to: phone.replace(/^\+/, ''),
        from: termii.senderId,
        text: `${settings.name || 'School'}: your sign-in code is ${code}. It expires in ${PHONE_CODE_TTL_SECONDS / 60} minutes. Never share it.`,
      })
    } catch (error) {
      console.error(
        '[phone-login] SMS delivery failed:',
        error instanceof Error ? error.message : error,
      )
    }
    return { message: generic, sent: true, auditUserId: eligibleUser?.id ?? null }
  }

  if (config.exposeResetTokens) {
    return { message: generic, sent: true, devCode: code, auditUserId: eligibleUser?.id ?? null }
  }
  console.error('[phone-login] Termii is not configured; the code was not sent.')
  return { message: generic, sent: false }
}

/** "First Last" from the record an invitation links, for the new account. */
async function nameFromInvitationRecord(
  targets: Parameters<typeof profileLinks>[0],
): Promise<string | null> {
  const client = await db()
  for (const link of profileLinks(targets)) {
    const table =
      link.kind === 'student'
        ? students
        : link.kind === 'parent'
          ? parents
          : link.kind === 'teacher'
            ? teachers
            : staffProfiles
    const [row] = await client
      .select({ firstName: table.firstName, lastName: table.lastName })
      .from(table)
      .where(eq(table.id, link.id))
      .limit(1)
    if (row) return `${row.firstName} ${row.lastName}`.trim()
  }
  return null
}

export interface PhoneCodeVerifyResult {
  token: string
  expiresInSeconds: number
  name: string
  newAccount: boolean
  userId: string
}

export async function verifyPhoneCode(
  event: H3Event,
  rawPhone: string,
  code: string,
  name?: string,
): Promise<PhoneCodeVerifyResult> {
  const phone = requirePhone(rawPhone)
  const client = await db()
  const nowMs = Date.now()
  const config = useRuntimeConfig(event)

  const [record] = await client
    .select()
    .from(phoneLoginCodes)
    .where(and(eq(phoneLoginCodes.phone, phone), isNull(phoneLoginCodes.consumedAt)))
    .orderBy(desc(phoneLoginCodes.createdAt))
    .limit(1)
  if (!record || !codeIsUsable(record, nowMs)) {
    throw smsFieldError('code', WRONG_CODE)
  }

  const expected = await hashPhoneCode(config.sessionSecret, phone, code)
  if (!timingSafeEqual(utf8ToBytes(expected), utf8ToBytes(record.codeHash))) {
    await client
      .update(phoneLoginCodes)
      .set({ attempts: record.attempts + 1 })
      .where(eq(phoneLoginCodes.id, record.id))
    throw smsFieldError('code', WRONG_CODE)
  }

  const now = new Date(nowMs).toISOString()
  await client
    .update(phoneLoginCodes)
    .set({ consumedAt: now })
    .where(eq(phoneLoginCodes.id, record.id))

  let user = await findUserByPhone(phone)
  let newAccount = false
  if (!user) {
    const invitation = await findPendingInvitationByPhone(client, phone, nowMs)
    if (!invitation) throw smsFieldError('code', WRONG_CODE)
    const accountName =
      name?.trim() || (await nameFromInvitationRecord(invitation)) || 'Parent'
    const userId = crypto.randomUUID()
    // A random password nobody knows; the next step replaces it.
    const statements = await accountFromInvitationStatements(client, invitation, {
      userId,
      name: accountName,
      passwordHash: await hashPassword(randomToken(24).token),
      mustChangePassword: true,
      now,
    })
    await runBatch(client, statements)
    user = await findUserByPhone(phone)
    newAccount = true
  }

  if (!user || !user.isActive) throw smsFieldError('code', WRONG_CODE)
  if (user.mfaRequired) {
    throw createError({
      statusCode: 403,
      statusMessage: 'Forbidden',
      message: 'This account uses two-step sign-in. Sign in with your password and authenticator app.',
    })
  }

  const token = await signToken(
    config.sessionSecret,
    { sub: user.id, fp: await passwordFingerprint(user.password) },
    { purpose: 'phone-set', maxAgeSeconds: PHONE_SET_TTL_SECONDS },
  )
  return {
    token,
    expiresInSeconds: PHONE_SET_TTL_SECONDS,
    name: user.name,
    newAccount,
    userId: user.id,
  }
}

export async function setPasswordWithPhoneToken(
  event: H3Event,
  token: string,
  password: string,
  remember: boolean,
): Promise<AuthSessionResponse & { userId: string }> {
  const config = useRuntimeConfig(event)
  const invalid = () =>
    createError({
      statusCode: 400,
      message: 'This step has expired. Request a new code and try again.',
    })

  const claims = await verifyToken(config.sessionSecret, token, 'phone-set')
  if (!claims) throw invalid()

  const client = await db()
  const [user] = await client
    .select({
      id: users.id,
      password: users.password,
      isActive: users.isActive,
      mfaRequired: users.mfaRequired,
    })
    .from(users)
    .where(and(eq(users.id, claims.sub), isNull(users.deletedAt)))
    .limit(1)
  if (!user || !user.isActive || user.mfaRequired) throw invalid()

  let fingerprintMatches = false
  try {
    fingerprintMatches = timingSafeEqual(
      base64UrlToBytes(await passwordFingerprint(user.password)),
      base64UrlToBytes(claims.fp),
    )
  } catch {
    fingerprintMatches = false
  }
  if (!fingerprintMatches) throw invalid()

  const now = new Date().toISOString()
  await client
    .update(users)
    .set({
      password: await hashPassword(password),
      mustChangePassword: false,
      passwordChangedAt: now,
      lastLoginAt: now,
      updatedAt: now,
      ...CLEARED_LOGIN_FAILURES,
    })
    .where(eq(users.id, user.id))

  await revokeAllSessions(event, user.id)
  const session = await issueSession(event, user.id, remember)
  if (!session) {
    throw createError({ statusCode: 403, message: 'Account is not active.' })
  }
  return { ...session, userId: user.id }
}
