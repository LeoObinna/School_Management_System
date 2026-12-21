<script setup lang="ts">
import { computed, ref } from 'vue'
import { useAuthStore } from '~/stores/auth'
import {
  landingPathForRole,
  landingPathForRoles,
  PORTAL_HOMES,
  ROLE_LABELS,
  STAFF_ROLE_ORDER,
  type PortalRole,
} from '~/utils/portal'
import { needsCredentialSetup } from '~/utils/credential-setup'
import type { RoleSlug } from '~/shared/types'

definePageMeta({ layout: 'auth', public: true })

const auth = useAuthStore()
const route = useRoute()
const router = useRouter()

type PortalChoice = PortalRole | 'staff'

const PORTALS: Array<{ id: PortalChoice; label: string; description: string }> = [
  {
    id: 'student',
    label: 'Student',
    description: 'Timetable, results and learning resources.',
  },
  {
    id: 'parent',
    label: 'Parent',
    description: "Your children's fees, attendance and report cards.",
  },
  {
    id: 'teacher',
    label: 'Teacher',
    description: 'Classes, attendance, scores and lesson notes.',
  },
  {
    id: 'staff',
    label: 'Staff / Admin',
    description: 'All other school roles: finance, safety, HR, admissions and more.',
  },
]

// One credential store serves every role; the choice only decides where
// the portal tab sends you after a successful sign-in. "Auto" lets the
// account's assigned roles decide.
const portal = ref<PortalChoice>('staff')
const staffRole = ref<RoleSlug | 'auto'>('auto')

const staffRoleOptions = computed(() => [
  { label: 'Use my account roles', value: 'auto' },
  ...STAFF_ROLE_ORDER.map((role) => ({
    label: ROLE_LABELS[role],
    value: role,
  })),
])

const email = ref('')
const password = ref('')
const remember = ref(false)
const pending = ref(false)
const error = ref('')

// --- second factor ---------------------------------------------------------
// The password step returns a short-lived challenge token instead of a
// session; nothing is authenticated until /auth/mfa/verify succeeds.
const step = ref<'credentials' | 'mfa'>('credentials')
const challengeToken = ref('')
const code = ref('')
const usingRecovery = ref(false)
const challengePending = ref(false)

const codeLabel = computed(() =>
  usingRecovery.value ? 'Recovery code' : 'Authentication code',
)
const codeDescription = computed(() =>
  usingRecovery.value
    ? 'Enter one of the single-use recovery codes you saved during setup.'
    : 'Enter the 6-digit code from your authenticator app.',
)

/**
 * Only follow internal, non-auth paths. This keeps the login redirect
 * useful for deep links (for example the fees page) without allowing an
 * open redirect or a loop back into the auth pages.
 */
function safeRedirect(value: unknown): string | null {
  if (typeof value !== 'string') return null
  if (!value.startsWith('/') || value.startsWith('//')) return null
  if (value.startsWith('/auth')) return null
  return value
}

/**
 * Post-login destination for the selected portal. If the account does
 * not hold that portal's role we fall back to its own landing page, so
 * the choice can never trap a user on an inaccessible surface.
 */
function destination(): string {
  if (portal.value === 'staff') {
    if (staffRole.value !== 'auto' && auth.hasRole(staffRole.value)) {
      return landingPathForRole(staffRole.value)
    }
    return landingPathForRoles(auth.roles)
  }
  if (auth.hasRole(portal.value)) {
    return PORTAL_HOMES[portal.value]
  }
  return landingPathForRoles(auth.roles)
}

/**
 * After a session exists, send unfinished accounts to the credential
 * setup page: the server rejects every other API call until the
 * password is replaced and the required second factor enrolled.
 */
async function finishSignIn() {
  if (needsCredentialSetup(auth.user)) {
    await router.replace('/auth/secure-account')
    return
  }
  const redirect = safeRedirect(route.query.redirect) ?? destination()
  await router.replace(redirect)
}

async function onSubmit() {
  error.value = ''
  pending.value = true
  try {
    const result = await auth.login(email.value, password.value, remember.value)
    if ('mfaRequired' in result) {
      challengeToken.value = result.challengeToken
      password.value = ''
      code.value = ''
      usingRecovery.value = false
      step.value = 'mfa'
      return
    }
    await finishSignIn()
  } catch (err) {
    const data = (err as { data?: { message?: string } })?.data
    error.value = data?.message ?? 'Unable to sign in. Please try again.'
  } finally {
    pending.value = false
  }
}

async function onVerify() {
  error.value = ''
  challengePending.value = true
  try {
    await auth.verifyMfa(
      challengeToken.value,
      code.value.trim(),
      remember.value,
    )
    await finishSignIn()
  } catch (err) {
    const data = (err as { data?: { message?: string } })?.data
    error.value =
      data?.message ?? 'That code could not be verified. Please try again.'
    code.value = ''
  } finally {
    challengePending.value = false
  }
}

/** Abandons the pending challenge and returns to the password step. */
function backToCredentials() {
  step.value = 'credentials'
  challengeToken.value = ''
  code.value = ''
  error.value = ''
}
</script>

<template>
  <div class="space-y-6">
    <header>
      <h1 class="font-display text-h4 text-brand-primary">
        Victorious Children School
      </h1>
      <p class="mt-1 text-body-sm text-text-muted">
        {{ step === 'mfa' ? 'Two-step verification' : 'Sign in to your account' }}
      </p>
    </header>

    <form
      v-if="step === 'mfa'"
      class="space-y-5"
      @submit.prevent="onVerify"
    >
      <p class="text-body-sm text-text-secondary">
        Your account is protected by two-factor authentication. Confirm the
        code to finish signing in as
        <span class="font-medium text-text-primary">{{ email }}</span>.
      </p>

      <VcsInput
        v-model="code"
        :label="codeLabel"
        :description="codeDescription"
        :inputmode="usingRecovery ? 'text' : 'numeric'"
        :maxlength="usingRecovery ? 20 : 6"
        required
        autocomplete="one-time-code"
        :placeholder="usingRecovery ? 'XXXX-XXXX' : '123456'"
      />

      <p v-if="error" class="text-body-sm text-danger">{{ error }}</p>

      <VcsButton type="submit" block :loading="challengePending">
        {{ challengePending ? 'Verifying…' : 'Verify and sign in' }}
      </VcsButton>

      <div class="flex items-center justify-between text-body-sm">
        <button
          type="button"
          class="text-brand-primary hover:underline"
          @click="usingRecovery = !usingRecovery"
        >
          {{ usingRecovery ? 'Use authenticator code' : 'Use a recovery code' }}
        </button>
        <button
          type="button"
          class="text-text-muted hover:text-text-primary hover:underline"
          @click="backToCredentials"
        >
          Use a different account
        </button>
      </div>
    </form>

    <form
      v-else-if="!auth.isAuthenticated"
      class="space-y-5"
      @submit.prevent="onSubmit"
    >
      <fieldset>
        <legend class="text-body-sm font-medium text-text-secondary">
          Sign in as
        </legend>
        <div class="mt-2 grid grid-cols-2 gap-2">
          <button
            v-for="option in PORTALS"
            :key="option.id"
            type="button"
            class="rounded-lg border p-3 text-left transition-colors"
            :class="
              portal === option.id
                ? 'border-brand-primary bg-brand-primary/5'
                : 'border-border-default hover:bg-surface-subtle'
            "
            :aria-pressed="portal === option.id"
            @click="portal = option.id"
          >
            <span class="block text-sm font-semibold text-text-primary">
              {{ option.label }}
            </span>
            <span class="mt-0.5 block text-xs text-text-muted">
              {{ option.description }}
            </span>
          </button>
        </div>
      </fieldset>

      <div v-if="portal === 'staff'" class="space-y-1">
        <VcsSelect
          v-model="staffRole"
          label="Staff role (optional)"
          :options="staffRoleOptions"
        />
        <p class="text-xs text-text-muted">
          Used only to choose your landing page. Your account's assigned roles
          still control access.
        </p>
      </div>

      <VcsInput
        v-model="email"
        label="Email or phone number"
        type="text"
        required
        autocomplete="username"
        description="Parents can use the phone number the school has on file."
      />

      <VcsInput
        v-model="password"
        label="Password"
        type="password"
        required
        autocomplete="current-password"
      />

      <label class="flex items-center gap-2 text-body-sm text-text-secondary">
        <input
          v-model="remember"
          type="checkbox"
          class="h-4 w-4 rounded border-border-strong text-brand-primary focus:ring-brand-primary"
        >
        Remember me
      </label>

      <p v-if="error" class="text-body-sm text-danger">{{ error }}</p>

      <VcsButton type="submit" block :loading="pending">
        {{ pending ? 'Signing in…' : 'Sign in' }}
      </VcsButton>

      <div class="space-y-2 border-t border-border-default pt-4 text-center text-body-sm">
        <p>
          <NuxtLink to="/auth/phone" class="font-medium text-brand-primary hover:underline">
            First time, or forgot your password? Get a code by SMS
          </NuxtLink>
        </p>
        <p>
          <NuxtLink to="/auth/forgot-password" class="text-text-secondary hover:underline">
            Reset by email instead
          </NuxtLink>
        </p>
      </div>
    </form>

    <p v-else class="text-body-sm text-text-secondary">
      You are already signed in.
      <NuxtLink :to="landingPathForRoles(auth.roles)" class="text-brand-primary hover:underline">
        Go to your workspace
      </NuxtLink>
    </p>
  </div>
</template>
