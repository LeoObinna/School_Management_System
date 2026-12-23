<script setup lang="ts">
import { parentsApi } from '~/services/parents'
import { formatApiError } from '~/utils/errors'
import type { ParentChildSummary } from '~/shared/types'

definePageMeta({ layout: 'portal', permissions: ['students.view'] })

const children = ref<ParentChildSummary[]>([])
const loading = ref(true)
const error = ref<string | null>(null)

function fullName(child: ParentChildSummary): string {
  return [child.firstName, child.otherNames, child.lastName]
    .filter(Boolean)
    .join(' ')
}

function currentClass(child: ParentChildSummary): string {
  if (!child.currentClassName) return '—'
  return [child.currentClassName, child.currentSectionName]
    .filter(Boolean)
    .join(' · ')
}

async function loadChildren() {
  loading.value = true
  error.value = null
  try {
    const response = await parentsApi.listMyChildren()
    children.value = response.data
  } catch (e) {
    error.value = formatApiError(e)
  } finally {
    loading.value = false
  }
}

onMounted(loadChildren)

// --- Young children's logins (crèche to Primary 3) -------------------------
const passwordFor = ref<string | null>(null)
const newPassword = ref('')
const passwordBusy = ref(false)
const passwordError = ref<string | null>(null)
const passwordDone = ref<string | null>(null)

function startPassword(child: ParentChildSummary) {
  passwordFor.value = child.studentId
  newPassword.value = ''
  passwordError.value = null
  passwordDone.value = null
}

async function savePassword(child: ParentChildSummary) {
  if (newPassword.value.length < 8) {
    passwordError.value = 'Use at least 8 characters.'
    return
  }
  passwordBusy.value = true
  passwordError.value = null
  try {
    await parentsApi.setChildLoginPassword(child.studentId, newPassword.value)
    passwordDone.value = child.studentId
    passwordFor.value = null
    newPassword.value = ''
  } catch (e) {
    passwordError.value = formatApiError(e)
  } finally {
    passwordBusy.value = false
  }
}
</script>

<template>
  <div>
    <VcsPageHeader
      title="Children"
      description="View your linked children's profiles and published report cards."
    />

    <VcsLoadingState
      v-if="loading"
      variant="cards"
      :count="3"
      label="Loading linked children"
    />

    <VcsCard v-else-if="error">
      <div
        class="flex flex-wrap items-center justify-between gap-3 text-body-sm text-danger"
        role="alert"
      >
        <p>{{ error }}</p>
        <VcsButton size="sm" variant="secondary" @click="loadChildren">
          Retry
        </VcsButton>
      </div>
    </VcsCard>

    <VcsCard v-else-if="children.length === 0" flush>
      <VcsEmptyState
        title="No children linked"
        description="No children are linked to your account yet. Please contact the school office for assistance."
      />
    </VcsCard>

    <ul v-else class="grid gap-4 md:grid-cols-2">
      <li v-for="child in children" :key="child.studentId">
        <VcsCard flush>
          <div class="p-6">
            <div class="flex flex-wrap items-start justify-between gap-3">
              <div>
                <h2 class="text-h5 text-text-primary">{{ fullName(child) }}</h2>
                <p class="mt-1 text-body-sm text-text-secondary">
                  Admission no. {{ child.admissionNumber || '—' }}
                </p>
              </div>
              <VcsStatusBadge :status="child.status" />
            </div>

            <dl class="mt-5 grid gap-4 sm:grid-cols-2">
              <div>
                <dt class="text-caption uppercase tracking-wide text-text-muted">
                  Relationship
                </dt>
                <dd class="mt-1 text-body-sm font-medium text-text-primary">
                  {{ child.relationship || '—' }}
                </dd>
              </div>
              <div>
                <dt class="text-caption uppercase tracking-wide text-text-muted">
                  Current class
                </dt>
                <dd class="mt-1 text-body-sm font-medium text-text-primary">
                  {{ currentClass(child) }}
                </dd>
              </div>
            </dl>

            <div
              v-if="child.portalManagedByParent"
              class="mt-5 rounded-md bg-surface-muted p-4"
            >
              <h3 class="text-body-sm font-semibold text-text-primary">Child's login</h3>
              <template v-if="child.hasLogin">
                <p class="mt-1 text-body-sm text-text-secondary">
                  You look after this login.
                  <span v-if="child.childLogin">Sign-in name: <span class="font-medium text-text-primary">{{ child.childLogin }}</span></span>
                </p>
                <p
                  v-if="passwordDone === child.studentId"
                  class="mt-2 text-body-sm text-success"
                  role="status"
                >
                  Password updated. Your child can sign in with it now.
                </p>
                <form
                  v-if="passwordFor === child.studentId"
                  class="mt-3 flex flex-wrap items-end gap-2"
                  @submit.prevent="savePassword(child)"
                >
                  <label class="min-w-0 flex-1 text-body-sm">
                    <span class="mb-1 block text-text-muted">New password</span>
                    <input
                      v-model="newPassword"
                      type="password"
                      autocomplete="new-password"
                      minlength="8"
                      required
                      class="w-full rounded-md border border-border-default bg-surface px-3 py-1.5"
                    >
                  </label>
                  <VcsButton size="sm" type="submit" :loading="passwordBusy">Save</VcsButton>
                  <VcsButton size="sm" variant="ghost" @click="passwordFor = null">Cancel</VcsButton>
                </form>
                <VcsButton
                  v-else
                  class="mt-3"
                  size="sm"
                  variant="secondary"
                  @click="startPassword(child)"
                >
                  Set a new password
                </VcsButton>
                <p
                  v-if="passwordError && passwordFor === child.studentId"
                  class="mt-2 text-body-sm text-danger"
                  role="alert"
                >
                  {{ passwordError }}
                </p>
              </template>
              <p v-else class="mt-1 text-body-sm text-text-secondary">
                Your child has no login yet. Young children can use the parent
                portal through your account; ask the school office if you want
                one created.
              </p>
            </div>

            <div
              class="mt-6 flex flex-wrap gap-2 border-t border-border-default pt-4"
            >
              <VcsButton
                size="sm"
                :to="`/portal/parent/children/${child.studentId}`"
              >
                View profile
              </VcsButton>
              <VcsButton
                size="sm"
                variant="secondary"
                :to="`/portal/parent/report-cards?studentId=${child.studentId}`"
              >
                Report cards
              </VcsButton>
            </div>
          </div>
        </VcsCard>
      </li>
    </ul>
  </div>
</template>
