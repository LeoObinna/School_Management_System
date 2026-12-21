/**
 * Auth API access layer.
 *
 * Covers recovery (forgot/reset), the credential-setup password change,
 * two-factor enrollment/challenge/disable, and invitation acceptance.
 * The authoritative enforcement stays on the Nitro server; these calls
 * only mirror its contract for the UI.
 */
import { api } from './api'
import type {
  AuthSessionResponse,
  InvitationAcceptResponse,
  MessageResponse,
  MfaEnrollmentConfirm,
  MfaEnrollmentStart,
} from '~/shared/types'

export interface ForgotPasswordResponse extends MessageResponse {
  /** Dev-only: present when EXPOSE_RESET_TOKENS is enabled. */
  resetToken?: string
}

export interface PhoneCodeRequestResponse extends MessageResponse {
  /** Dev-only: present when EXPOSE_RESET_TOKENS is on and no SMS provider is set. */
  devCode?: string
}

export interface PhoneCodeVerifyResponse {
  token: string
  expiresInSeconds: number
  name: string
  newAccount: boolean
}

/** Phone sign-in: SMS code first, then a password. */
export const phoneAuthApi = {
  requestCode: (phone: string) =>
    api.post<PhoneCodeRequestResponse>('/auth/phone/request-code', { phone }),
  verifyCode: (body: { phone: string; code: string }) =>
    api.post<PhoneCodeVerifyResponse>('/auth/phone/verify-code', body),
  setPassword: (body: {
    token: string
    password: string
    passwordConfirmation: string
    remember?: boolean
  }) => api.post<AuthSessionResponse>('/auth/phone/set-password', body),
}

export const authApi = {
  forgotPassword: (email: string) =>
    api.post<ForgotPasswordResponse>('/auth/forgot-password', { email }),
  resetPassword: (body: {
    token: string
    email: string
    password: string
    passwordConfirmation: string
  }) => api.post<MessageResponse>('/auth/reset-password', body),
  /**
   * Forced credential setup. Unlike /me/change-password this endpoint
   * stays reachable while `mustChangePassword` is set, and it returns a
   * fresh session because every other session is revoked.
   */
  changePassword: (body: {
    currentPassword: string
    password: string
    passwordConfirmation: string
  }) => api.post<AuthSessionResponse>('/auth/change-password', body),
  acceptInvitation: (body: {
    token: string
    name: string
    password: string
    passwordConfirmation: string
  }) => api.post<InvitationAcceptResponse>('/auth/invitations/accept', body),
}

export const mfaApi = {
  enroll: () => api.post<MfaEnrollmentStart>('/auth/mfa/enroll'),
  confirm: (code: string) =>
    api.post<MfaEnrollmentConfirm>('/auth/mfa/confirm', { code }),
  /** Second login step: exchanges the challenge token for a session. */
  verify: (body: { challengeToken: string; code: string; remember?: boolean }) =>
    api.post<AuthSessionResponse>('/auth/mfa/verify', body),
  disable: (password: string) =>
    api.post<MessageResponse>('/auth/mfa/disable', { password }),
}
