/**
 * Auth-related validation schemas (README §25).
 *
 * Login, password reset and profile updates are validated here on both
 * client and server. The server remains the source of truth for
 * authorization decisions.
 */
import { z } from 'zod'
import { emailSchema, nameSchema } from './common'

export const loginSchema = z.object({
  /** An email address or a phone number (field name kept for clients). */
  email: z.string().trim().toLowerCase().min(3, 'Enter your email or phone number').max(255),
  password: z.string().min(8, 'Password must be at least 8 characters'),
  remember: z.boolean().optional(),
})
export type LoginInput = z.infer<typeof loginSchema>

export const forgotPasswordSchema = z.object({
  email: emailSchema,
})
export type ForgotPasswordInput = z.infer<typeof forgotPasswordSchema>

export const resetPasswordSchema = z.object({
  token: z.string().min(1),
  email: emailSchema,
  password: z.string().min(8, 'Password must be at least 8 characters'),
  passwordConfirmation: z.string().min(8),
})
  .refine((d) => d.password === d.passwordConfirmation, {
    message: 'Passwords do not match',
    path: ['passwordConfirmation'],
  })
export type ResetPasswordInput = z.infer<typeof resetPasswordSchema>

export const changePasswordSchema = z.object({
  currentPassword: z.string().min(8),
  password: z.string().min(8, 'Password must be at least 8 characters'),
  passwordConfirmation: z.string().min(8),
})
  .refine((d) => d.password === d.passwordConfirmation, {
    message: 'Passwords do not match',
    path: ['passwordConfirmation'],
  })
export type ChangePasswordInput = z.infer<typeof changePasswordSchema>

export const updateProfileSchema = z.object({
  name: nameSchema.optional(),
  phone: z.string().trim().max(50).optional(),
  avatarUrl: z.string().url().max(2048).optional().nullable(),
})
export type UpdateProfileInput = z.infer<typeof updateProfileSchema>

/** Six-digit TOTP codes (spaces tolerated for readability). */
const totpCodeSchema = z
  .string()
  .transform((value) => value.replace(/\s+/g, ''))
  .pipe(z.string().regex(/^\d{6}$/, 'Enter the 6-digit code from your app'))

export const mfaChallengeVerifySchema = z.object({
  challengeToken: z.string().min(1),
  code: z.string().trim().min(6, 'Enter a code').max(20),
  remember: z.boolean().optional(),
})
export type MfaChallengeVerifyInput = z.infer<typeof mfaChallengeVerifySchema>

export const mfaConfirmSchema = z.object({
  code: totpCodeSchema,
})
export type MfaConfirmInput = z.infer<typeof mfaConfirmSchema>

export const mfaDisableSchema = z.object({
  password: z.string().min(8, 'Enter your current password'),
})
export type MfaDisableInput = z.infer<typeof mfaDisableSchema>

export const invitationCreateSchema = z.object({
  /** Optional when a phone number is given: most parents have no email. */
  email: emailSchema.optional().nullable().or(z.literal('').transform(() => null)),
  phone: z.string().trim().max(50).optional().nullable(),
  roleIds: z.array(z.string().uuid()).min(1, 'Select at least one role'),
  campusId: z.string().min(1).optional().nullable(),
  /** Record to link the login to on acceptance (at most one is usual). */
  targetStudentId: z.string().min(1).optional().nullable(),
  targetParentId: z.string().min(1).optional().nullable(),
  targetTeacherId: z.string().min(1).optional().nullable(),
  targetStaffProfileId: z.string().min(1).optional().nullable(),
}).refine((d) => Boolean(d.email) || Boolean(d.phone?.trim()), {
  message: 'Enter an email address or a phone number',
  path: ['email'],
})
export type InvitationCreateInputSchema = z.infer<typeof invitationCreateSchema>

export const invitationAcceptSchema = z
  .object({
    token: z.string().min(1),
    name: nameSchema,
    password: z.string().min(8, 'Password must be at least 8 characters'),
    passwordConfirmation: z.string().min(8),
  })
  .refine((d) => d.password === d.passwordConfirmation, {
    message: 'Passwords do not match',
    path: ['passwordConfirmation'],
  })
export type InvitationAcceptInputSchema = z.infer<
  typeof invitationAcceptSchema
>

export const phoneCodeRequestSchema = z.object({
  phone: z.string().trim().min(7, 'Enter your phone number').max(50),
})
export type PhoneCodeRequestInput = z.infer<typeof phoneCodeRequestSchema>

export const phoneCodeVerifySchema = z.object({
  phone: z.string().trim().min(7).max(50),
  code: z.string().trim().regex(/^\d{6}$/, 'Enter the 6-digit code'),
  /** Name to use when this sign-in creates the account from an invitation. */
  name: z.string().trim().max(150).optional(),
})
export type PhoneCodeVerifyInput = z.infer<typeof phoneCodeVerifySchema>

export const phoneSetPasswordSchema = z
  .object({
    token: z.string().min(1),
    password: z.string().min(8, 'Password must be at least 8 characters'),
    passwordConfirmation: z.string().min(8),
    remember: z.boolean().optional(),
  })
  .refine((d) => d.password === d.passwordConfirmation, {
    message: 'Passwords do not match',
    path: ['passwordConfirmation'],
  })
export type PhoneSetPasswordInput = z.infer<typeof phoneSetPasswordSchema>
