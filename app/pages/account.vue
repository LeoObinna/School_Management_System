<script setup lang="ts">
/**
 * Account settings (any authenticated user): update display name/phone
 * and change the password. Email and role changes remain admin-managed.
 */
import { useAuthStore } from '~/stores/auth'
import { accountApi } from '~/services/account'
import { formatApiError } from '~/utils/errors'
import { landingPathForRoles } from '~/utils/portal'

const auth = useAuthStore()
const homePath = computed(() => landingPathForRoles(auth.roles))

const profile = reactive({
  name: auth.user?.name ?? '',
  phone: auth.user?.phone ?? '',
})
const profileSaving = ref(false)
const profileError = ref('')
const profileMessage = ref('')

const passwords = reactive({
  currentPassword: '',
  password: '',
  passwordConfirmation: '',
})
const passwordSaving = ref(false)
const passwordError = ref('')
const passwordMessage = ref('')

async function saveProfile() {
  profileError.value = ''
  profileMessage.value = ''
  profileSaving.value = true
  try {
    const res = await accountApi.updateProfile({
      name: profile.name.trim(),
      phone: profile.phone.trim(),
    })
    auth.user = res.user
    profile.phone = res.user.phone ?? ''
    profileMessage.value = 'Profile updated.'
  } catch (err) {
    profileError.value = formatApiError(err)
  } finally {
    profileSaving.value = false
  }
}

async function changePassword() {
  passwordError.value = ''
  passwordMessage.value = ''
  if (passwords.password !== passwords.passwordConfirmation) {
    passwordError.value = 'Passwords do not match.'
    return
  }
  passwordSaving.value = true
  try {
    const res = await accountApi.changePassword({ ...passwords })
    if (res.session) {
      auth.hydrate(res.session)
    }
    passwords.currentPassword = ''
    passwords.password = ''
    passwords.passwordConfirmation = ''
    passwordMessage.value =
      'Password updated. Other devices have been signed out.'
  } catch (err) {
    passwordError.value = formatApiError(err)
  } finally {
    passwordSaving.value = false
  }
}
</script>

<template>
  <div class="min-h-screen bg-gray-50">
    <header class="bg-white border-b border-gray-200">
      <div class="mx-auto flex max-w-3xl flex-wrap items-center justify-between gap-2 px-4 py-4">
        <NuxtLink :to="homePath" class="text-sm text-indigo-600 hover:underline">
          ← Back
        </NuxtLink>
        <h1 class="text-base font-semibold text-gray-900 sm:text-lg">My account</h1>
        <span class="hidden truncate text-sm text-gray-500 sm:inline">{{ auth.user?.email }}</span>
      </div>
    </header>

    <main class="mx-auto max-w-3xl px-4 py-8 space-y-6">
      <section class="bg-white rounded-lg shadow-sm border border-gray-200 p-6">
        <h2 class="text-lg font-medium text-gray-900 mb-1">Profile</h2>
        <p class="text-sm text-gray-500 mb-4">
          Your email address and roles are managed by the school administration.
        </p>

        <form class="space-y-4" @submit.prevent="saveProfile">
          <div>
            <label for="account-name" class="block text-sm font-medium text-gray-700 mb-1">Full name</label>
            <input
              id="account-name"
              v-model="profile.name"
              type="text"
              required
              maxlength="150"
              class="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm focus:border-blue-500 focus:ring-1 focus:ring-blue-500 outline-none"
            >
          </div>
          <div>
            <label for="account-phone" class="block text-sm font-medium text-gray-700 mb-1">Phone</label>
            <input
              id="account-phone"
              v-model="profile.phone"
              type="tel"
              maxlength="50"
              class="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm focus:border-blue-500 focus:ring-1 focus:ring-blue-500 outline-none"
              placeholder="Optional"
            >
          </div>
          <div>
            <span class="block text-sm font-medium text-gray-700 mb-1">Email</span>
            <p class="text-sm text-gray-600">{{ auth.user?.email }}</p>
          </div>

          <p v-if="profileError" class="text-sm text-red-600">{{ profileError }}</p>
          <p v-if="profileMessage" class="text-sm text-green-700">{{ profileMessage }}</p>

          <button
            type="submit"
            :disabled="profileSaving || !profile.name.trim()"
            class="rounded-lg bg-indigo-600 px-4 py-2 text-sm font-medium text-white hover:bg-indigo-700 disabled:opacity-60"
          >
            {{ profileSaving ? 'Saving…' : 'Save profile' }}
          </button>
        </form>
      </section>

      <section class="bg-white rounded-lg shadow-sm border border-gray-200 p-6">
        <h2 class="text-lg font-medium text-gray-900 mb-1">Change password</h2>
        <p class="text-sm text-gray-500 mb-4">
          Changing your password signs out every other device.
        </p>

        <form class="space-y-4" @submit.prevent="changePassword">
          <div>
            <label for="current-password" class="block text-sm font-medium text-gray-700 mb-1">Current password</label>
            <input
              id="current-password"
              v-model="passwords.currentPassword"
              type="password"
              required
              autocomplete="current-password"
              class="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm focus:border-blue-500 focus:ring-1 focus:ring-blue-500 outline-none"
            >
          </div>
          <div>
            <label for="new-password" class="block text-sm font-medium text-gray-700 mb-1">New password</label>
            <input
              id="new-password"
              v-model="passwords.password"
              type="password"
              required
              minlength="8"
              autocomplete="new-password"
              class="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm focus:border-blue-500 focus:ring-1 focus:ring-blue-500 outline-none"
              placeholder="At least 8 characters"
            >
          </div>
          <div>
            <label for="confirm-password" class="block text-sm font-medium text-gray-700 mb-1">Confirm new password</label>
            <input
              id="confirm-password"
              v-model="passwords.passwordConfirmation"
              type="password"
              required
              minlength="8"
              autocomplete="new-password"
              class="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm focus:border-blue-500 focus:ring-1 focus:ring-blue-500 outline-none"
            >
          </div>

          <p v-if="passwordError" class="text-sm text-red-600">{{ passwordError }}</p>
          <p v-if="passwordMessage" class="text-sm text-green-700">{{ passwordMessage }}</p>

          <button
            type="submit"
            :disabled="passwordSaving"
            class="rounded-lg bg-indigo-600 px-4 py-2 text-sm font-medium text-white hover:bg-indigo-700 disabled:opacity-60"
          >
            {{ passwordSaving ? 'Updating…' : 'Update password' }}
          </button>
        </form>
      </section>
    </main>
  </div>
</template>
