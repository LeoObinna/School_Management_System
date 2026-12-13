<script setup lang="ts">
/**
 * Two-factor (TOTP) settings card.
 *
 * One card serves both the forced-setup page and the self-service
 * account page: it starts enrollment, shows the server-rendered QR plus
 * the manual secret, confirms a live code, displays the single-use
 * recovery codes exactly once, and (when MFA is not role-mandatory)
 * allows disabling it with the current password.
 *
 * Security details live on the server: the secret is encrypted at rest,
 * codes are replay-protected and recovery codes are stored hashed.
 */
import { computed, ref } from 'vue'
import { mfaApi } from '~/services/auth'
import { useAuthStore } from '~/stores/auth'
import { formatApiError } from '~/utils/errors'
import type { MfaEnrollmentStart } from '~/shared/types'

const props = withDefaults(defineProps<{ required?: boolean }>(), {
  required: false,
})

const emit = defineEmits<{
  (event: 'enrolled'): void
  (event: 'disabled'): void
}>()

const auth = useAuthStore()

const enabled = computed(() => auth.user?.mfaEnabled === true)

// idle -> enrolling (QR + code) -> codes (recovery codes) -> idle
type Stage = 'idle' | 'enrolling' | 'codes'
const stage = ref<Stage>('idle')

const starting = ref(false)
const confirming = ref(false)
const disabling = ref(false)
const code = ref('')
const disablePassword = ref('')
const enrollment = ref<MfaEnrollmentStart | null>(null)
const recoveryCodes = ref<string[]>([])
const error = ref('')
const notice = ref('')
const copied = ref('')

async function copy(value: string, label: string) {
  try {
    await navigator.clipboard.writeText(value)
    copied.value = label
    window.setTimeout(() => {
      if (copied.value === label) copied.value = ''
    }, 2000)
  } catch {
    // Clipboard permission is best-effort; the value stays selectable.
    copied.value = ''
  }
}

async function startEnrollment() {
  error.value = ''
  notice.value = ''
  starting.value = true
  try {
    enrollment.value = await mfaApi.enroll()
    code.value = ''
    stage.value = 'enrolling'
  } catch (err) {
    error.value = formatApiError(err)
  } finally {
    starting.value = false
  }
}

async function confirmEnrollment() {
  error.value = ''
  confirming.value = true
  try {
    const result = await mfaApi.confirm(code.value.trim())
    recoveryCodes.value = result.recoveryCodes
    stage.value = 'codes'
    // Refresh the cached profile so `mfaEnabled` is accurate everywhere.
    await auth.fetchSession()
    emit('enrolled')
  } catch (err) {
    error.value = formatApiError(err)
  } finally {
    confirming.value = false
  }
}

/** Closes the recovery-code screen after the user has saved the codes. */
function finishEnrollment() {
  stage.value = 'idle'
  enrollment.value = null
  recoveryCodes.value = []
  code.value = ''
  notice.value =
    'Two-factor authentication is on. Keep your recovery codes somewhere safe.'
}

async function disable() {
  error.value = ''
  notice.value = ''
  disabling.value = true
  try {
    await mfaApi.disable(disablePassword.value)
    disablePassword.value = ''
    await auth.fetchSession()
    notice.value = 'Two-factor authentication has been turned off.'
    emit('disabled')
  } catch (err) {
    error.value = formatApiError(err)
  } finally {
    disabling.value = false
  }
}
</script>

<template>
  <VcsCard title="Two-factor authentication">
    <p
      v-if="required && !enabled"
      class="mb-4 rounded-md bg-warning/10 p-3 text-body-sm text-warning"
    >
      Your role requires two-factor authentication. It must be enabled before
      you can use the portal.
    </p>

    <p v-if="error" class="mb-4 rounded-md bg-danger/10 p-3 text-body-sm text-danger">
      {{ error }}
    </p>
    <p v-if="notice" class="mb-4 rounded-md bg-success/10 p-3 text-body-sm text-success">
      {{ notice }}
    </p>

    <!-- Enabled -------------------------------------------------------- -->
    <div v-if="enabled" class="space-y-4">
      <p class="flex flex-wrap items-center gap-2 text-body-sm text-text-secondary">
        <span
          class="inline-flex items-center gap-1.5 rounded-full border border-transparent bg-success/10 px-2.5 py-0.5 text-caption font-semibold text-success"
        >
          Enabled
        </span>
        Your account asks for a code from your authenticator app at every sign-in.
      </p>

      <form
        v-if="!required"
        class="space-y-3 border-t border-border-default pt-4"
        @submit.prevent="disable"
      >
        <p class="text-body-sm text-text-secondary">
          Turning this off makes your account password-only again. Enter your
          current password to confirm.
        </p>
        <VcsInput
          v-model="disablePassword"
          label="Current password"
          type="password"
          required
          autocomplete="current-password"
        />
        <VcsButton
          type="submit"
          variant="danger"
          :disabled="disabling || disablePassword.length < 8"
          :loading="disabling"
        >
          {{ disabling ? 'Turning off…' : 'Turn off two-factor authentication' }}
        </VcsButton>
      </form>
    </div>

    <!-- Recovery codes (shown once) ------------------------------------- -->
    <div v-else-if="stage === 'codes'" class="space-y-4">
      <p class="text-body-sm text-text-secondary">
        Save these recovery codes now — each works once if you lose access to
        your authenticator app. They will not be shown again.
      </p>

      <div class="grid grid-cols-2 gap-2 rounded-md border border-border-default bg-surface-subtle p-4 font-mono text-body-sm">
        <span v-for="recoveryCode in recoveryCodes" :key="recoveryCode">
          {{ recoveryCode }}
        </span>
      </div>

      <div class="flex flex-wrap gap-2">
        <VcsButton
          variant="secondary"
          size="sm"
          @click="copy(recoveryCodes.join('\n'), 'codes')"
        >
          {{ copied === 'codes' ? 'Copied' : 'Copy codes' }}
        </VcsButton>
        <VcsButton size="sm" @click="finishEnrollment">I have saved them</VcsButton>
      </div>
    </div>

    <!-- Enrollment in progress ----------------------------------------- -->
    <div v-else-if="stage === 'enrolling' && enrollment" class="space-y-5">
      <div class="flex flex-col gap-4 sm:flex-row sm:items-start">
        <!-- Server-rendered SVG (trusted, generated from the otpauth URI). -->
        <div
          class="w-[180px] shrink-0 rounded-md border border-border-default bg-surface p-2 [&>svg]:h-auto [&>svg]:w-full"
          role="img"
          aria-label="QR code for authenticator app setup"
          v-html="enrollment.qrSvg"
        />
        <div class="space-y-2">
          <p class="text-body-sm text-text-secondary">
            Scan the QR code with Google Authenticator, Microsoft Authenticator
            or any TOTP app. If you cannot scan it, enter this key manually:
          </p>
          <code class="block rounded-md bg-surface-subtle px-3 py-2 font-mono text-body-sm break-all">
            {{ enrollment.secret }}
          </code>
          <VcsButton
            variant="ghost"
            size="sm"
            @click="copy(enrollment.secret, 'secret')"
          >
            {{ copied === 'secret' ? 'Copied' : 'Copy setup key' }}
          </VcsButton>
        </div>
      </div>

      <form class="space-y-3 border-t border-border-default pt-4" @submit.prevent="confirmEnrollment">
        <VcsInput
          v-model="code"
          label="Code from your app"
          description="Enter the current 6-digit code to prove the app is set up."
          inputmode="numeric"
          :maxlength="6"
          required
          autocomplete="one-time-code"
          placeholder="123456"
        />
        <div class="flex flex-wrap gap-2">
          <VcsButton
            type="submit"
            :disabled="confirming || code.trim().length !== 6"
            :loading="confirming"
          >
            {{ confirming ? 'Confirming…' : 'Confirm and enable' }}
          </VcsButton>
          <VcsButton variant="ghost" @click="stage = 'idle'">Cancel</VcsButton>
        </div>
      </form>
    </div>

    <!-- Not enrolled ---------------------------------------------------- -->
    <div v-else class="space-y-4">
      <p class="text-body-sm text-text-secondary">
        Add a second step at sign-in: after your password, enter a rotating
        code from an authenticator app on your phone.
      </p>
      <VcsButton :loading="starting" @click="startEnrollment">
        {{ starting ? 'Preparing…' : 'Set up authenticator app' }}
      </VcsButton>
    </div>
  </VcsCard>
</template>
