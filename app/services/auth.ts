/**
 * Auth recovery API access layer (forgot/reset password).
 */
import { api } from './api'
import type { MessageResponse } from '~/shared/types'

export interface ForgotPasswordResponse extends MessageResponse {
  /** Dev-only: present when EXPOSE_RESET_TOKENS is enabled. */
  resetToken?: string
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
}
