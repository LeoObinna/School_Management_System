<script setup lang="ts">
import { peopleApi } from '~/services/people'
import { formatApiError } from '~/utils/errors'
import type { StudentProfileDetail } from '~/shared/types'

definePageMeta({ layout: 'staff', permissions: ['students.view'] })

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
    </VcsPageHeader>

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

    <StudentProfile v-else-if="profile" :profile="profile" />
  </div>
</template>
