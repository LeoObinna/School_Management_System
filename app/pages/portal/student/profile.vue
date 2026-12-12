<script setup lang="ts">
import { studentsApi } from '~/services/students'
import { formatApiError } from '~/utils/errors'
import type { StudentProfileDetail } from '~/shared/types'

definePageMeta({ layout: 'portal', permissions: ['dashboard.view'] })

const profile = ref<StudentProfileDetail | null>(null)
const loading = ref(true)
const error = ref<string | null>(null)

async function loadProfile() {
  loading.value = true
  error.value = null
  profile.value = null
  try {
    profile.value = await studentsApi.getMyProfile()
  } catch (e) {
    error.value = formatApiError(e)
  } finally {
    loading.value = false
  }
}

onMounted(loadProfile)
</script>

<template>
  <div>
    <VcsPageHeader
      title="My profile"
      description="Your personal details, guardians, and enrollment history."
    />

    <VcsCard v-if="loading">
      <VcsLoadingState variant="text" :count="6" label="Loading your profile" />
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
