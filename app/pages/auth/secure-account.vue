<script setup lang="ts">
/**
 * Forced credential setup (Phase 1).
 *
 * The only page the API lets an unfinished account use: replace the
 * invitation/initial password, then enroll the second factor required
 * by privileged roles. Once both flags are cleared the user continues
 * to their normal landing page.
 */
import { computed, reactive, ref } from 'vue'
import { authApi } from '~/services/auth'
import { useAuthStore } from '~/stores/auth'
import { formatApiError } from '~/utils/errors'
import { landingPathForRoles } from '~/utils/portal'

definePageMeta({ layout: 'auth', public: true })

const auth = useAuthStore()
const router = useRouter()

const mustChangePassword = computed(
  () => auth.user?.mustChangePassword === true,
)
const mustEnrollMfa = computed(
  () => auth.user?.mfaRequired === true && auth.user?.mfaEnabled !== true,
)
const complete = computed(
  () => !mustChangePassword.value && !mustEnrollMfa.value,
)

const passwords = reactive({
  currentPassword: '',
  password: '',
  passwordConfirmation: '',
})
const saving = ref(false)
const error = ref('')
const passwordMessage = ref('')

async function changePassword() {
  error.value = ''
  passwordMessage.value = ''
  if (passwords.password !== passwords.passwordConfirmation) {
    error.value = 'Passwords do not match.'
    return
  }
  saving.value = true
  try {
    // /auth/change-password stays reachable while the flag is set and
    // returns a fresh session because every other session is revoked.
    const session = await authApi.changePassword({ ...passwords })
    auth.hydrate(session)
    passwords.currentPassword = ''
    passwords.password = ''
    passwords.passwordConfirmation = ''
    passwordMessage.value = 'Password updated.'
  } catch (err) {
    error.value = formatApiError(err)
  } finally {
    saving.value = false
  }
}

async function continueToPortal() {
  await router.replace(landingPathForRoles(auth.roles))
}
</script>

<template>
  <div class="space-y-6">
    <header>
      <h1 class="font-display text-h4 text-brand-primary">Secure your account</h1>
      <p class="mt-1 text-body-sm text-text-muted">
        Two quick steps before you can use the portal.
      </p>
    </header>

    <p v-if="error" class="rounded-md bg-danger/10 p-3 text-body-sm text-danger">
      {{ error }}
    </p>

    <!-- Step 1: password ------------------------------------------------ -->
    <form
      v-if="mustChangePassword"
      class="space-y-4"
      @submit.prevent="changePassword"
    >
      <div>
        <h2 class="text-h5 text-text-primary">1. Choose a new password</h2>
        <p class="mt-1 text-body-sm text-text-secondary">
          Your account is using a temporary password. Replace it to continue.
        </p>
      </div>

      <VcsInput
        v-model="passwords.currentPassword"
        label="Temporary password"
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

      <p v-if="passwordMessage" class="text-body-sm text-success">
        {{ passwordMessage }}
      </p>

      <VcsButton type="submit" block :loading="saving">
        {{ saving ? 'Saving…' : 'Save password and continue' }}
      </VcsButton>
    </form>

    <!-- Step 2: second factor ------------------------------------------- -->
    <div v-if="!mustChangePassword && !complete" class="space-y-4">
      <div>
        <h2 class="text-h5 text-text-primary">2. Add a second factor</h2>
        <p class="mt-1 text-body-sm text-text-secondary">
          Your role requires two-factor authentication at every sign-in.
        </p>
      </div>
      <MfaSetupCard required />
    </div>

    <!-- Done ------------------------------------------------------------ -->
    <div v-if="complete" class="space-y-4">
      <p class="rounded-md bg-success/10 p-3 text-body-sm text-success">
        Your account is secure. You can continue to the portal.
      </p>
      <VcsButton block @click="continueToPortal">Continue</VcsButton>
    </div>
  </div>
</template>
