<script setup lang="ts">
/**
 * Forgot-password page (public). Requests a reset link. The API response
 * is deliberately generic; in local development the server may also
 * return the token so the flow can be completed without a mail provider.
 */
import { ref } from 'vue'
import { authApi } from '~/services/auth'
import { formatApiError } from '~/utils/errors'

definePageMeta({ layout: 'auth', public: true })

const email = ref('')
const pending = ref(false)
const error = ref('')
const message = ref('')
const devToken = ref('')
const devEmail = ref('')

async function onSubmit() {
  error.value = ''
  message.value = ''
  devToken.value = ''
  pending.value = true
  try {
    const res = await authApi.forgotPassword(email.value)
    message.value = res.message
    if (res.resetToken) {
      devToken.value = res.resetToken
      devEmail.value = email.value
    }
  } catch (err) {
    error.value = formatApiError(err)
  } finally {
    pending.value = false
  }
}

const devResetUrl = computed(() =>
  devToken.value
    ? `/auth/reset-password?token=${encodeURIComponent(devToken.value)}&email=${encodeURIComponent(devEmail.value)}`
    : '',
)
</script>

<template>
  <div class="space-y-6">
    <header>
      <h1 class="text-h5 font-semibold text-text-primary">Reset your password</h1>
      <p class="mt-1 text-body-sm text-text-muted">
        Enter the email address on your account and we will send you a reset link.
      </p>
    </header>

    <form class="space-y-4" @submit.prevent="onSubmit">
      <VcsInput
        v-model.trim="email"
        label="Email"
        type="email"
        required
        autocomplete="username"
        placeholder="you@school.edu"
      />

      <p v-if="error" class="text-body-sm text-danger">{{ error }}</p>
      <p v-if="message" class="text-body-sm text-success">{{ message }}</p>

      <div
        v-if="devResetUrl"
        class="rounded-md border border-warning/30 bg-warning/5 p-3 text-body-sm text-warning"
      >
        <p class="font-semibold">Development mode</p>
        <p class="mt-1">Email delivery is not configured. Continue with this link:</p>
        <NuxtLink :to="devResetUrl" class="mt-2 inline-block break-all text-brand-primary underline">
          {{ devResetUrl }}
        </NuxtLink>
      </div>

      <VcsButton type="submit" block :loading="pending">
        {{ pending ? 'Sending…' : 'Send reset link' }}
      </VcsButton>
    </form>

    <p class="text-body-sm">
      <NuxtLink to="/auth/login" class="text-brand-primary hover:underline">← Back to sign in</NuxtLink>
    </p>
  </div>
</template>
