<script setup lang="ts">
import { accountContact } from '~/utils/contact'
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
  <div class="space-y-6">
    <VcsPageHeader title="My account">
      <template #actions>
        <VcsButton variant="ghost" size="sm" :to="homePath">← Back</VcsButton>
      </template>
    </VcsPageHeader>

    <VcsCard title="Profile">
      <p class="mb-4 text-body-sm text-text-secondary">
        Your email address and roles are managed by the school administration.
      </p>

      <form class="space-y-4" @submit.prevent="saveProfile">
        <VcsInput
          v-model="profile.name"
          label="Full name"
          required
          :maxlength="150"
        />
        <VcsInput
          v-model="profile.phone"
          label="Phone"
          type="tel"
          :maxlength="50"
          placeholder="Optional"
        />
        <div>
          <span class="block text-body-sm font-semibold text-text-primary">Email</span>
          <p class="text-body-sm text-text-secondary">{{ accountContact(auth.user) }}</p>
        </div>

        <p v-if="profileError" class="rounded-md bg-danger/10 p-3 text-body-sm text-danger">
          {{ profileError }}
        </p>
        <p v-if="profileMessage" class="rounded-md bg-success/10 p-3 text-body-sm text-success">
          {{ profileMessage }}
        </p>

        <VcsButton
          type="submit"
          :disabled="profileSaving || !profile.name.trim()"
          :loading="profileSaving"
        >
          {{ profileSaving ? 'Saving…' : 'Save profile' }}
        </VcsButton>
      </form>
    </VcsCard>

    <VcsCard title="Change password">
      <p class="mb-4 text-body-sm text-text-secondary">
        Changing your password signs out every other device.
      </p>

      <form class="space-y-4" @submit.prevent="changePassword">
        <VcsInput
          v-model="passwords.currentPassword"
          label="Current password"
          type="password"
          required
          autocomplete="current-password"
        />
        <VcsInput
          v-model="passwords.password"
          label="New password"
          type="password"
          required
          :minlength="8"
          autocomplete="new-password"
          placeholder="At least 8 characters"
        />
        <VcsInput
          v-model="passwords.passwordConfirmation"
          label="Confirm new password"
          type="password"
          required
          :minlength="8"
          autocomplete="new-password"
        />

        <p v-if="passwordError" class="rounded-md bg-danger/10 p-3 text-body-sm text-danger">
          {{ passwordError }}
        </p>
        <p v-if="passwordMessage" class="rounded-md bg-success/10 p-3 text-body-sm text-success">
          {{ passwordMessage }}
        </p>

        <VcsButton
          type="submit"
          :disabled="passwordSaving"
          :loading="passwordSaving"
        >
          {{ passwordSaving ? 'Updating…' : 'Update password' }}
        </VcsButton>
      </form>
    </VcsCard>

    <MfaSetupCard :required="auth.user?.mfaRequired === true" />
  </div>
</template>
