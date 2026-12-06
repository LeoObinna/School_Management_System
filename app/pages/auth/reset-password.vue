<script setup lang="ts">
/**
 * Reset-password page (public). The signed token and email arrive as
 * query params from the emailed link (or the dev-only API fallback).
 */
import { ref } from 'vue'
import { authApi } from '~/services/auth'
import { formatApiError } from '~/utils/errors'

definePageMeta({ layout: 'auth', public: true })

const route = useRoute()

const token = computed(() =>
  typeof route.query.token === 'string' ? route.query.token : '',
)
const email = computed(() =>
  typeof route.query.email === 'string' ? route.query.email : '',
)
const hasLink = computed(() => Boolean(token.value && email.value))

const password = ref('')
const confirmation = ref('')
const pending = ref(false)
const error = ref('')
const success = ref('')

async function onSubmit() {
  error.value = ''
  success.value = ''
  if (password.value !== confirmation.value) {
    error.value = 'Passwords do not match.'
    return
  }
  pending.value = true
  try {
    const res = await authApi.resetPassword({
      token: token.value,
      email: email.value,
      password: password.value,
      passwordConfirmation: confirmation.value,
    })
    success.value = res.message
  } catch (err) {
    error.value = formatApiError(err)
  } finally {
    pending.value = false
  }
}
</script>

<template>
  <div class="space-y-6">
    <header>
      <h1 class="text-h5 font-semibold text-text-primary">Choose a new password</h1>
    </header>

    <div v-if="!hasLink" class="space-y-4">
      <p class="text-body-sm text-danger">
        This reset link is incomplete or has expired.
      </p>
      <VcsButton to="/auth/forgot-password">Request a new link</VcsButton>
    </div>

    <div v-else-if="success" class="space-y-4">
      <p class="text-body-sm text-success">{{ success }}</p>
      <VcsButton to="/auth/login">Sign in</VcsButton>
    </div>

    <form v-else class="space-y-4" @submit.prevent="onSubmit">
      <p class="text-body-sm text-text-muted">
        Resetting the password for <span class="font-medium text-text-secondary">{{ email }}</span>.
      </p>
      <VcsInput
        v-model="password"
        label="New password"
        type="password"
        required
        minlength="8"
        autocomplete="new-password"
        placeholder="At least 8 characters"
      />
      <VcsInput
        v-model="confirmation"
        label="Confirm new password"
        type="password"
        required
        minlength="8"
        autocomplete="new-password"
        placeholder="Repeat the password"
      />

      <p v-if="error" class="text-body-sm text-danger">{{ error }}</p>

      <VcsButton type="submit" block :loading="pending">
        {{ pending ? 'Saving…' : 'Set new password' }}
      </VcsButton>
    </form>

    <p class="text-body-sm">
      <NuxtLink to="/auth/login" class="text-brand-primary hover:underline">← Back to sign in</NuxtLink>
    </p>
  </div>
</template>
