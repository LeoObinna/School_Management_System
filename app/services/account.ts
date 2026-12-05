/**
 * Account (self-service) API access layer.
 */
import { api } from './api'
import type {
  AuthSessionResponse,
  AuthUser,
  MessageResponse,
} from '~/shared/types'

export const accountApi = {
  updateProfile: (body: { name?: string; phone?: string }) =>
    api.patch<{ user: AuthUser }>('/me/profile', body),
  changePassword: (body: {
    currentPassword: string
    password: string
    passwordConfirmation: string
  }) =>
    api.post<MessageResponse & { session?: AuthSessionResponse }>(
      '/me/change-password',
      body,
    ),
}
