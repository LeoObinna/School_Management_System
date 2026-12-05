<script setup lang="ts">
/**
 * Forgot-password page (public). Requests a reset link. The API response
 * is deliberately generic; in local development the server may also
 * return the token so the flow can be completed without a mail provider.
 */
import { ref } from 'vue'
import { authApi } from '~/services/auth'
import { formatApiError } from '~/utils/errors'

definePageMeta({ public: true })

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
  <div class="min-h-screen flex items-center justify-center bg-gray-50 px-4">
    <div class="w-full max-w-md bg-white rounded-xl shadow-sm border border-gray-200 p-8">
      <h1 class="text-2xl font-semibold text-gray-900 mb-1">Reset your password</h1>
      <p class="text-sm text-gray-500 mb-6">
        Enter the email address on your account and we will send you a reset link.
      </p>

      <form class="space-y-4" @submit.prevent="onSubmit">
        <div>
          <label for="email" class="block text-sm font-medium text-gray-700 mb-1">Email</label>
          <input
            id="email"
            v-model.trim="email"
            type="email"
            required
            autocomplete="username"
            class="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm focus:border-blue-500 focus:ring-1 focus:ring-blue-500 outline-none"
            placeholder="you@school.edu"
          >
        </div>

        <p v-if="error" class="text-sm text-red-600">{{ error }}</p>
        <p v-if="message" class="text-sm text-green-700">{{ message }}</p>

        <div v-if="devResetUrl" class="rounded-md bg-amber-50 border border-amber-200 p-3 text-sm text-amber-800">
          <p class="font-medium">Development mode</p>
          <p class="mt-1">Email delivery is not configured. Continue with this link:</p>
          <NuxtLink :to="devResetUrl" class="mt-2 inline-block break-all text-blue-700 underline">
            {{ devResetUrl }}
          </NuxtLink>
        </div>

        <button
          type="submit"
          :disabled="pending"
          class="w-full rounded-lg bg-blue-600 px-4 py-2 text-sm font-medium text-white hover:bg-blue-700 disabled:opacity-60"
        >
          {{ pending ? 'Sending…' : 'Send reset link' }}
        </button>
      </form>

      <p class="mt-6 text-sm text-gray-600">
        <NuxtLink to="/auth/login" class="text-blue-600 hover:underline">← Back to sign in</NuxtLink>
      </p>
    </div>
  </div>
</template>
