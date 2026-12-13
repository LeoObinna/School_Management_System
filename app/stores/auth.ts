/**
 * Client-side authentication store (UX layer only).
 *
 * It mirrors what the server already enforces — nothing here is
 * authoritative. The server's Nitro middleware/RBAC protect every
 * endpoint; this store drives navigation and conditional rendering.
 */
import { defineStore } from 'pinia'
import { api } from '~/services/api'
import { mfaApi } from '~/services/auth'
import type {
  AuthSessionResponse,
  AuthUser,
  LoginResponse,
  RoleSlug,
  MessageResponse,
} from '~/shared/types'

interface AuthState {
  user: AuthUser | null
  roles: RoleSlug[]
  permissions: string[]
  csrfToken: string
  initialized: boolean
  loading: boolean
}

const WILDCARD_ROLES: RoleSlug[] = ['super_admin']

export const useAuthStore = defineStore('auth', {
  state: (): AuthState => ({
    user: null,
    roles: [],
    permissions: [],
    csrfToken: '',
    initialized: false,
    loading: false,
  }),

  getters: {
    isAuthenticated: (state): boolean => state.user !== null,

    can: (state) =>
      (permission: string): boolean => {
        if (state.roles.some((role) => WILDCARD_ROLES.includes(role))) {
          return true
        }
        return state.permissions.includes(permission)
      },

    hasRole: (state) =>
      (...roles: string[]): boolean =>
        state.roles.some((role) => roles.includes(role)),
  },

  actions: {
    hydrate(session: AuthSessionResponse) {
      this.user = session.user
      this.roles = session.roles
      this.permissions = session.permissions
      this.csrfToken = session.csrfToken
      this.initialized = true
    },

    reset() {
      this.user = null
      this.roles = []
      this.permissions = []
      this.csrfToken = ''
      this.initialized = true
    },

    /** Loads the current session from the cookie; safe when anonymous. */
    async fetchSession(headers?: Record<string, string>): Promise<void> {
      this.loading = true
      try {
        // Nuxt's $fetch resolves relative API URLs internally during SSR;
        // the standalone ofetch instance used by `api` is browser-relative.
        const request = $fetch as unknown as (
          url: string,
          options?: { headers?: Record<string, string> },
        ) => Promise<AuthSessionResponse>
        const session = await request(
          '/api/v1/auth/me',
          headers ? { headers } : undefined,
        )
        this.hydrate(session)
      } catch {
        this.reset()
      } finally {
        this.loading = false
      }
    },

    async ensureInitialized(headers?: Record<string, string>): Promise<void> {
      if (!this.initialized) {
        await this.fetchSession(headers)
      }
    },

    /**
     * Signs in. Returns either a hydrated session or an MFA challenge
     * (`mfaRequired: true`) that the caller must complete through
     * {@link verifyMfa}. The store is only hydrated once a session exists.
     */
    async login(
      email: string,
      password: string,
      remember = false,
    ): Promise<LoginResponse> {
      const result = await api.post<LoginResponse>('/auth/login', {
        email,
        password,
        remember,
      })
      if ('mfaRequired' in result) {
        return result
      }
      this.hydrate(result)
      return result
    },

    /** Completes the second login step and hydrates the session. */
    async verifyMfa(
      challengeToken: string,
      code: string,
      remember = false,
    ): Promise<AuthSessionResponse> {
      const session = await mfaApi.verify({ challengeToken, code, remember })
      this.hydrate(session)
      return session
    },

    async logout(): Promise<void> {
      try {
        await api.post<MessageResponse>('/auth/logout')
      } finally {
        this.reset()
      }
    },
  },
})
