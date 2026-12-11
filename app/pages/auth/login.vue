<script setup lang="ts">
import { ref } from 'vue'
import { useAuthStore } from '~/stores/auth'
import {
  landingPathForRoles,
  PORTAL_HOMES,
  type PortalRole,
} from '~/utils/portal'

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
    description: 'School-wide administration and reporting.',
  },
]

// One credential store serves every role; the choice only decides where
// the portal tab sends you after a successful sign-in.
const portal = ref<PortalChoice>('parent')

const email = ref('')
const password = ref('')
const remember = ref(false)
const pending = ref(false)
const error = ref('')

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
  if (portal.value !== 'staff' && auth.hasRole(portal.value)) {
    return PORTAL_HOMES[portal.value]
  }
  return landingPathForRoles(auth.roles)
}

async function onSubmit() {
  error.value = ''
  pending.value = true
  try {
    await auth.login(email.value, password.value, remember.value)
    // Explicit ?redirect= wins; otherwise the chosen portal (or the
    // account's own primary portal) decides where to land.
    const redirect = safeRedirect(route.query.redirect) ?? destination()
    await router.replace(redirect)
  } catch (err) {
    const data = (err as { data?: { message?: string } })?.data
    error.value = data?.message ?? 'Unable to sign in. Please try again.'
  } finally {
    pending.value = false
  }
}
</script>

<template>
  <div class="space-y-6">
    <header>
      <h1 class="font-display text-h4 text-brand-primary">
        Victorious Children School
      </h1>
      <p class="mt-1 text-body-sm text-text-muted">Sign in to your account</p>
    </header>

    <form v-if="!auth.isAuthenticated" class="space-y-5" @submit.prevent="onSubmit">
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

      <VcsInput
        v-model="email"
        label="Email"
        type="email"
        required
        autocomplete="username"
        placeholder="you@school.edu"
      />

      <VcsInput
        v-model="password"
        label="Password"
        type="password"
        required
        autocomplete="current-password"
        placeholder="••••••••"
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

      <p class="text-center text-body-sm">
        <NuxtLink to="/auth/forgot-password" class="text-brand-primary hover:underline">
          Forgot your password?
        </NuxtLink>
      </p>
    </form>

    <p v-else class="text-body-sm text-text-secondary">
      You are already signed in.
      <NuxtLink to="/dashboard" class="text-brand-primary hover:underline">Go to dashboard</NuxtLink>
    </p>
  </div>
</template>
