<script setup lang="ts">
import { peopleApi } from '~/services/people'
import { useAuthStore } from '~/stores/auth'
import { formatApiError } from '~/utils/errors'
import type { StudentProfileDetail } from '~/shared/types'

definePageMeta({ layout: 'staff', permissions: ['students.view'] })

const auth = useAuthStore()
const canUpdate = computed(() => auth.can('students.update'))

const route = useRoute()
const profile = ref<StudentProfileDetail | null>(null)
const loading = ref(true)
const error = ref<string | null>(null)

const studentId = computed(() => {
  const id = route.params.id
  return typeof id === 'string' ? id : ''
})

const pageTitle = computed(() => {
  const student = profile.value?.student
  if (!student) return 'Student profile'
  return [student.firstName, student.otherNames, student.lastName]
    .filter(Boolean)
    .join(' ')
})

async function loadProfile() {
  loading.value = true
  error.value = null
  profile.value = null

  if (!studentId.value) {
    error.value = 'A valid student ID is required.'
    loading.value = false
    return
  }

  try {
    profile.value = await peopleApi.getStudentProfile(studentId.value)
  } catch (e) {
    error.value = formatApiError(e)
  } finally {
    loading.value = false
  }
}

watch(studentId, () => {
  void loadProfile()
})

onMounted(loadProfile)

// --- Exit lifecycle (requirements §16) -------------------------------------
const exitOpen = ref(false)
const exitBusy = ref(false)
const exitError = ref<string | null>(null)
const exitForm = reactive({
  reason: 'withdrawal' as 'withdrawal' | 'graduation' | 'transfer_out' | 'expulsion' | 'other',
  exitDate: new Date().toISOString().slice(0, 10),
  notes: '',
})

async function submitExit() {
  exitBusy.value = true
  exitError.value = null
  try {
    await peopleApi.exitStudent(studentId.value, {
      reason: exitForm.reason,
      exitDate: exitForm.exitDate,
      notes: exitForm.notes || null,
    })
    exitOpen.value = false
    await loadProfile()
  } catch (e) {
    exitError.value = formatApiError(e)
  } finally {
    exitBusy.value = false
  }
}
</script>

<template>
  <div>
    <VcsPageHeader
      :title="pageTitle"
      description="Personal details, guardians, and enrollment history."
    >
      <template #breadcrumb>
        <NuxtLink
          to="/students"
          class="text-body-sm text-brand-primary hover:underline"
        >
          ← Back to students
        </NuxtLink>
      </template>
      <template #actions>
        <NuxtLink :to="`/transcripts/${studentId}`">
          <VcsButton variant="secondary">Transcript</VcsButton>
        </NuxtLink>
        <VcsButton
          v-if="canUpdate"
          variant="secondary"
          @click="exitOpen = true"
        >
          Record exit
        </VcsButton>
      </template>
    </VcsPageHeader>

    <VcsModal :open="exitOpen" title="Record student exit" @close="exitOpen = false">
      <form class="space-y-3" @submit.prevent="submitExit">
        <VcsSelect
          v-model="exitForm.reason"
          label="Reason"
          :options="[
            { label: 'Withdrawal', value: 'withdrawal' },
            { label: 'Graduation', value: 'graduation' },
            { label: 'Transfer out', value: 'transfer_out' },
            { label: 'Expulsion', value: 'expulsion' },
            { label: 'Other', value: 'other' },
          ]"
        />
        <VcsInput v-model="exitForm.exitDate" label="Exit date" type="date" />
        <VcsInput v-model="exitForm.notes" label="Notes (optional)" />
        <p v-if="exitError" class="text-body-sm text-danger">{{ exitError }}</p>
        <div class="flex justify-end gap-2 pt-2">
          <VcsButton type="button" variant="secondary" @click="exitOpen = false">
            Cancel
          </VcsButton>
          <VcsButton type="submit" variant="danger" :loading="exitBusy">
            Record exit
          </VcsButton>
        </div>
      </form>
    </VcsModal>

    <VcsCard v-if="loading">
      <VcsLoadingState variant="text" :count="6" label="Loading student profile" />
    </VcsCard>

    <VcsCard v-else-if="error">
      <div
        class="flex flex-wrap items-center justify-between gap-3 text-body-sm text-danger"
        role="alert"
      >
        <p>{{ error }}</p>
        <VcsButton size="sm" variant="secondary" @click="loadProfile">
          Retry
        </VcsButton>
      </div>
    </VcsCard>

    <template v-else-if="profile">
      <StudentProfile :profile="profile" />
      <StudentRegistrationRecords :student="profile.student" @updated="loadProfile" />
      <StudentFeeSelections v-if="auth.can('fees.selections.manage')" :student-id="profile.student.id" />
    </template>
  </div>
</template>
