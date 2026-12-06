<script setup lang="ts">
/**
 * Teacher self-service: classes I teach (README §17, Phase 7).
 * Lists the caller's teacher_class_assignments via the
 * /teacher-assignments/me endpoint, which resolves the teacherId
 * server-side and reuses the admin listTeacherClassAssignments shape.
 * Each row links through to /my-students?classId=… so the teacher can
 * jump straight into the roster for that class.
 */
import { teachersApi } from '~/services/teachers'
import { formatApiError } from '~/utils/errors'
import type { TeacherClassAssignmentDetail } from '~/shared/types'

definePageMeta({ layout: 'staff', permissions: ['teachers.view'] })

useHead({ title: 'My Classes — Teacher' })

const loading = ref(true)
const loadError = ref<string | null>(null)
const rows = ref<TeacherClassAssignmentDetail[]>([])

async function load() {
  loading.value = true
  loadError.value = null
  try {
    const res = await teachersApi.listMyClasses()
    rows.value = res.data
  } catch (e) {
    loadError.value = formatApiError(e)
  } finally {
    loading.value = false
  }
}

onMounted(load)
</script>

<template>
  <div class="space-y-6">
    <VcsPageHeader
      title="My Classes"
      description="Classes, sections and subjects assigned to you this session."
    />

    <div
      v-if="loadError"
      class="flex flex-wrap items-center justify-between gap-3 rounded-md bg-danger/10 p-4 text-body-sm text-danger"
    >
      <span>{{ loadError }}</span>
      <VcsButton size="sm" variant="ghost" @click="load">Retry</VcsButton>
    </div>

    <VcsCard v-if="loading" flush>
      <div class="p-6">
        <VcsLoadingState variant="rows" :count="3" label="Loading your classes" />
      </div>
    </VcsCard>
    <VcsCard v-else-if="!rows.length" flush>
      <VcsEmptyState
        title="You have no class assignments yet."
        description="Contact an administrator if you believe this is an error."
      />
    </VcsCard>
    <VcsTable v-else>
      <template #caption>My classes</template>
      <template #header>
        <tr>
          <th scope="col">Class</th>
          <th scope="col">Section</th>
          <th scope="col">Subject</th>
          <th scope="col">Session</th>
          <th scope="col">Role</th>
          <th scope="col"></th>
        </tr>
      </template>
      <tr v-for="row in rows" :key="row.id">
        <td class="font-medium text-text-primary">{{ row.className }}</td>
        <td class="text-text-secondary">{{ row.sectionName || '—' }}</td>
        <td class="text-text-secondary">{{ row.subjectName }}</td>
        <td class="text-text-secondary">{{ row.sessionName }}</td>
        <td>
          <VcsBadge :tone="row.isPrimaryTeacher ? 'info' : 'neutral'">
            {{ row.isPrimaryTeacher ? 'Primary' : 'Secondary' }}
          </VcsBadge>
        </td>
        <td class="text-right">
          <NuxtLink
            :to="{ path: '/my-students', query: { classId: row.classId } }"
            class="text-body-sm font-medium text-brand-primary hover:underline"
          >
            View roster →
          </NuxtLink>
        </td>
      </tr>
    </VcsTable>
  </div>
</template>
