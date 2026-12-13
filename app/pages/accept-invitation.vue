<script setup lang="ts">
/**
 * Invitation acceptance (public).
 *
 * Invitees arrive from the one-time link created by an administrator
 * (`/accept-invitation?token=…`). They choose their name and password;
 * the server activates the account with the invited roles and marks
 * privileged roles as MFA-required. The token is single-use, hashed at
 * rest and expires after seven days.
 */
import { computed, reactive, ref } from 'vue'
import { authApi } from '~/services/auth'
import { formatApiError } from '~/utils/errors'

definePageMeta({ layout: 'auth', public: true })

const route = useRoute()

const token = computed(() =>
  typeof route.query.token === 'string' ? route.query.token.trim() : '',
)
const hasToken = computed(() => token.value.length > 0)

const form = reactive({
  name: '',
  password: '',
  passwordConfirmation: '',
})
const pending = ref(false)
const error = ref('')
const success = ref<{ message: string; email: string } | null>(null)

async function onSubmit() {
  error.value = ''
  if (form.password !== form.passwordConfirmation) {
    error.value = 'Passwords do not match.'
    return
  }
  pending.value = true
  try {
    success.value = await authApi.acceptInvitation({
      token: token.value,
      name: form.name.trim(),
      password: form.password,
      passwordConfirmation: form.passwordConfirmation,
    })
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
      <h1 class="font-display text-h4 text-brand-primary">
        Victorious Children School
      </h1>
      <p class="mt-1 text-body-sm text-text-muted">Accept your invitation</p>
    </header>

    <div v-if="!hasToken" class="space-y-4">
      <p class="text-body-sm text-danger">
        This invitation link is incomplete. Open the link from your invitation
        message again, or ask the school office for a new one.
      </p>
      <VcsButton to="/auth/login" variant="secondary" block>
        Go to sign in
      </VcsButton>
    </div>

    <div v-else-if="success" class="space-y-4">
      <p class="rounded-md bg-success/10 p-3 text-body-sm text-success">
        {{ success.message }}
      </p>
      <p class="text-body-sm text-text-secondary">
        Your sign-in email is
        <span class="font-medium text-text-primary">{{ success.email }}</span>.
        Privileged roles are asked to add a second factor at first sign-in.
      </p>
      <VcsButton to="/auth/login" block>Sign in</VcsButton>
    </div>

    <form v-else class="space-y-4" @submit.prevent="onSubmit">
      <p class="text-body-sm text-text-secondary">
        Choose the name and password you will use to sign in. This link works
        once and expires after seven days.
      </p>

      <VcsInput
        v-model="form.name"
        label="Full name"
        required
        autocomplete="name"
        :maxlength="150"
        placeholder="Your full name"
      />
      <VcsInput
        v-model="form.password"
        label="Password"
        type="password"
        required
        :minlength="8"
        autocomplete="new-password"
        placeholder="At least 8 characters"
      />
      <VcsInput
        v-model="form.passwordConfirmation"
        label="Confirm password"
        type="password"
        required
        :minlength="8"
        autocomplete="new-password"
        placeholder="Repeat your password"
      />

      <p v-if="error" class="rounded-md bg-danger/10 p-3 text-body-sm text-danger">
        {{ error }}
      </p>

      <VcsButton
        type="submit"
        block
        :disabled="pending || !form.name.trim()"
        :loading="pending"
      >
        {{ pending ? 'Creating your account…' : 'Accept invitation' }}
      </VcsButton>

      <p class="text-center text-body-sm">
        <NuxtLink to="/auth/login" class="text-brand-primary hover:underline">
          Already accepted? Sign in
        </NuxtLink>
      </p>
    </form>
  </div>
</template>
