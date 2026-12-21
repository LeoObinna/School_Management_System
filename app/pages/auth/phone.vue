<script setup lang="ts">
/**
 * Phone sign-in (public): code first, then a password.
 *
 *  1. Phone number → the school sends a 6-digit code by SMS.
 *  2. Code → verified (a pending invitation becomes an account here).
 *  3. New password → saved and signed in. Next time: phone + password.
 *
 * Also the way back in for a parent who forgot their password.
 */
import { computed, ref } from 'vue'
import { phoneAuthApi } from '~/services/auth'
import { useAuthStore } from '~/stores/auth'
import { formatApiError } from '~/utils/errors'
import { landingPathForRoles } from '~/utils/portal'
import { needsCredentialSetup } from '~/utils/credential-setup'
import { maskPhone, normalizePhone } from '~/shared/utils/phone'

definePageMeta({ layout: 'auth', public: true })

const auth = useAuthStore()
const router = useRouter()

const step = ref<'phone' | 'code' | 'password'>('phone')
const phone = ref('')
const code = ref('')
const password = ref('')
const passwordConfirmation = ref('')
const remember = ref(true)
const setToken = ref('')
const personName = ref('')
const newAccount = ref(false)
const pending = ref(false)
const error = ref('')
const notice = ref('')
const devCode = ref('')

const canonicalPhone = computed(() => normalizePhone(phone.value))
const masked = computed(() => (canonicalPhone.value ? maskPhone(canonicalPhone.value) : ''))
const stepNumber = computed(() => ({ phone: 1, code: 2, password: 3 })[step.value])

async function sendCode() {
  error.value = ''
  notice.value = ''
  devCode.value = ''
  if (!canonicalPhone.value) {
    error.value = 'Enter a valid phone number, for example 0803 123 4567.'
    return
  }
  pending.value = true
  try {
    const res = await phoneAuthApi.requestCode(phone.value)
    notice.value = res.message
    devCode.value = res.devCode ?? ''
    code.value = ''
    step.value = 'code'
  } catch (err) {
    error.value = formatApiError(err)
  } finally {
    pending.value = false
  }
}

async function checkCode() {
  error.value = ''
  pending.value = true
  try {
    const res = await phoneAuthApi.verifyCode({ phone: phone.value, code: code.value.trim() })
    setToken.value = res.token
    personName.value = res.name
    newAccount.value = res.newAccount
    step.value = 'password'
  } catch (err) {
    error.value = formatApiError(err)
    code.value = ''
  } finally {
    pending.value = false
  }
}

async function savePassword() {
  error.value = ''
  if (password.value !== passwordConfirmation.value) {
    error.value = 'The two passwords do not match.'
    return
  }
  pending.value = true
  try {
    const session = await phoneAuthApi.setPassword({
      token: setToken.value,
      password: password.value,
      passwordConfirmation: passwordConfirmation.value,
      remember: remember.value,
    })
    auth.hydrate(session)
    await router.replace(
      needsCredentialSetup(auth.user) ? '/auth/secure-account' : landingPathForRoles(auth.roles),
    )
  } catch (err) {
    error.value = formatApiError(err)
  } finally {
    pending.value = false
  }
}

function startOver() {
  step.value = 'phone'
  code.value = ''
  setToken.value = ''
  error.value = ''
  notice.value = ''
  devCode.value = ''
}
</script>

<template>
  <div class="space-y-6">
    <header>
      <p class="text-xs font-medium uppercase tracking-wide text-brand-accent-text">
        Step {{ stepNumber }} of 3
      </p>
      <h1 class="mt-1 font-display text-h4 text-brand-primary">Sign in with your phone</h1>
      <p class="mt-1 text-body-sm text-text-muted">
        For first-time sign-in, or if you have forgotten your password.
      </p>
    </header>

    <!-- 1. Phone number -->
    <form v-if="step === 'phone'" class="space-y-4" @submit.prevent="sendCode">
      <VcsInput
        v-model="phone"
        label="Phone number"
        type="tel"
        inputmode="tel"
        required
        autocomplete="tel"
        placeholder="0803 123 4567"
        description="Use the number the school has on file for you."
      />
      <p v-if="error" class="text-body-sm text-danger">{{ error }}</p>
      <VcsButton type="submit" block :loading="pending">
        {{ pending ? 'Sending…' : 'Send me a code' }}
      </VcsButton>
    </form>

    <!-- 2. Code -->
    <form v-else-if="step === 'code'" class="space-y-4" @submit.prevent="checkCode">
      <p class="text-body-sm text-text-secondary">{{ notice }}</p>
      <p
        v-if="devCode"
        class="rounded-md border border-border-default bg-surface-muted p-3 text-body-sm text-text-secondary"
      >
        Development only (no SMS provider): your code is
        <span class="font-mono font-semibold text-text-primary">{{ devCode }}</span>.
      </p>
      <VcsInput
        v-model="code"
        label="6-digit code"
        inputmode="numeric"
        required
        autocomplete="one-time-code"
        :maxlength="6"
        :description="`Sent by SMS to the number ending ${masked}. It expires in 10 minutes.`"
      />
      <p v-if="error" class="text-body-sm text-danger">{{ error }}</p>
      <VcsButton type="submit" block :loading="pending">
        {{ pending ? 'Checking…' : 'Continue' }}
      </VcsButton>
      <div class="flex justify-between text-body-sm">
        <button type="button" class="text-text-secondary hover:underline" @click="startOver">
          Change number
        </button>
        <button
          type="button"
          class="text-brand-primary hover:underline"
          :disabled="pending"
          @click="sendCode"
        >
          Send a new code
        </button>
      </div>
    </form>

    <!-- 3. Password -->
    <form v-else class="space-y-4" @submit.prevent="savePassword">
      <p class="text-body-sm text-text-secondary">
        <template v-if="newAccount">Welcome, {{ personName }}. Your account is ready.</template>
        <template v-else>Hello {{ personName }}.</template>
        Choose a password. Next time, sign in with your phone number and this password.
      </p>
      <VcsInput
        v-model="password"
        label="New password"
        type="password"
        required
        :minlength="8"
        autocomplete="new-password"
        description="At least 8 characters."
      />
      <VcsInput
        v-model="passwordConfirmation"
        label="Confirm new password"
        type="password"
        required
        :minlength="8"
        autocomplete="new-password"
      />
      <label class="flex items-center gap-2 text-body-sm text-text-secondary">
        <input
          v-model="remember"
          type="checkbox"
          class="h-4 w-4 rounded border-border-strong text-brand-primary focus:ring-brand-primary"
        >
        Keep me signed in on this device
      </label>
      <p v-if="error" class="text-body-sm text-danger">{{ error }}</p>
      <VcsButton type="submit" block :loading="pending">
        {{ pending ? 'Saving…' : 'Save password and sign in' }}
      </VcsButton>
    </form>

    <p class="text-center text-body-sm">
      <NuxtLink to="/auth/login" class="text-text-secondary hover:underline">
        Back to sign in
      </NuxtLink>
    </p>
  </div>
</template>
