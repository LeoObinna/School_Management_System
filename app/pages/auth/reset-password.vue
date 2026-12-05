<script setup lang="ts">
/**
 * Reset-password page (public). The signed token and email arrive as
 * query params from the emailed link (or the dev-only API fallback).
 */
import { ref } from 'vue'
import { authApi } from '~/services/auth'
import { formatApiError } from '~/utils/errors'

definePageMeta({ public: true })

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
  <div class="min-h-screen flex items-center justify-center bg-gray-50 px-4">
    <div class="w-full max-w-md bg-white rounded-xl shadow-sm border border-gray-200 p-8">
      <h1 class="text-2xl font-semibold text-gray-900 mb-1">Choose a new password</h1>

      <div v-if="!hasLink" class="mt-4 space-y-4">
        <p class="text-sm text-red-600">
          This reset link is incomplete or has expired.
        </p>
        <NuxtLink
          to="/auth/forgot-password"
          class="inline-block rounded-lg bg-blue-600 px-4 py-2 text-sm font-medium text-white hover:bg-blue-700"
        >
          Request a new link
        </NuxtLink>
      </div>

      <div v-else-if="success" class="mt-4 space-y-4">
        <p class="text-sm text-green-700">{{ success }}</p>
        <NuxtLink
          to="/auth/login"
          class="inline-block rounded-lg bg-blue-600 px-4 py-2 text-sm font-medium text-white hover:bg-blue-700"
        >
          Sign in
        </NuxtLink>
      </div>

      <form v-else class="mt-4 space-y-4" @submit.prevent="onSubmit">
        <p class="text-sm text-gray-500">
          Resetting the password for <span class="font-medium text-gray-700">{{ email }}</span>.
        </p>
        <div>
          <label for="password" class="block text-sm font-medium text-gray-700 mb-1">New password</label>
          <input
            id="password"
            v-model="password"
            type="password"
            required
            minlength="8"
            autocomplete="new-password"
            class="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm focus:border-blue-500 focus:ring-1 focus:ring-blue-500 outline-none"
            placeholder="At least 8 characters"
          >
        </div>
        <div>
          <label for="confirmation" class="block text-sm font-medium text-gray-700 mb-1">Confirm new password</label>
          <input
            id="confirmation"
            v-model="confirmation"
            type="password"
            required
            minlength="8"
            autocomplete="new-password"
            class="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm focus:border-blue-500 focus:ring-1 focus:ring-blue-500 outline-none"
            placeholder="Repeat the password"
          >
        </div>

        <p v-if="error" class="text-sm text-red-600">{{ error }}</p>

        <button
          type="submit"
          :disabled="pending"
          class="w-full rounded-lg bg-blue-600 px-4 py-2 text-sm font-medium text-white hover:bg-blue-700 disabled:opacity-60"
        >
          {{ pending ? 'Saving…' : 'Set new password' }}
        </button>
      </form>

      <p class="mt-6 text-sm text-gray-600">
        <NuxtLink to="/auth/login" class="text-blue-600 hover:underline">← Back to sign in</NuxtLink>
      </p>
    </div>
  </div>
</template>
