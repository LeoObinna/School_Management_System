<script setup lang="ts">
import { ref } from 'vue'
import { useAuthStore } from '~/stores/auth'
import { landingPathForRoles } from '~/utils/portal'

definePageMeta({ layout: 'auth', public: true })

const auth = useAuthStore()
const route = useRoute()
const router = useRouter()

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

async function onSubmit() {
  error.value = ''
  pending.value = true
  try {
    await auth.login(email.value, password.value, remember.value)
    // Explicit ?redirect= wins; otherwise student/parent/teacher roles
    // land on their portal home and staff/admin on the dashboard
    // (Phase 16 owner decision #1). Server-side RBAC stays authoritative.
    const redirect =
      safeRedirect(route.query.redirect) ?? landingPathForRoles(auth.roles)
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

    <form v-if="!auth.isAuthenticated" class="space-y-4" @submit.prevent="onSubmit">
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
