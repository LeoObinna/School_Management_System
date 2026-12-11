<script setup lang="ts">
import { useAuthStore } from '~/stores/auth'
import { studentsApi } from '~/services/students'
import { formatApiError } from '~/utils/errors'
import type { StudentSelf } from '~/shared/types'

definePageMeta({ layout: 'default', public: false, permissions: ['dashboard.view'] })

useHead({ title: 'My Dashboard — Student' })

const auth = useAuthStore()
const loading = ref(true)
const loadError = ref<string | null>(null)
const me = ref<StudentSelf | null>(null)

async function load() {
  loading.value = true
  loadError.value = null
  try {
    me.value = await studentsApi.getMe()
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
      title="My Dashboard"
      :description="auth.user?.name ?? ''"
    />

    <VcsCard flush v-if="loading">
      <div class="p-6">
        <VcsLoadingState
          variant="cards"
          :count="3"
          label="Loading your dashboard"
        />
      </div>
    </VcsCard>
    <div
      v-else-if="loadError"
      class="rounded-md bg-danger/10 p-3 text-body-sm text-danger"
    >
      <span>{{ loadError }}</span>
      <button class="ml-2 underline" @click="load">Retry</button>
    </div>
    <VcsCard v-else-if="!me">
      <p class="text-body-sm text-text-secondary">
        Your account is not linked to a student profile. Contact an administrator if you believe this is an error.
      </p>
    </VcsCard>
    <div v-else class="space-y-6">
      <!-- Profile card -->
      <VcsCard>
        <div class="flex items-center gap-4">
          <div
            class="h-16 w-16 shrink-0 rounded-full bg-brand-primary text-text-inverse flex items-center justify-center text-xl font-bold"
          >
            {{ (me.profile.firstName[0] ?? '') + (me.profile.lastName[0] ?? '') }}
          </div>
          <div class="flex-1">
            <h2 class="text-xl font-semibold text-text-primary">
              {{ me.profile.firstName }} {{ me.profile.lastName }}
            </h2>
            <p class="text-sm text-text-secondary">
              Admission #{{ me.profile.admissionNumber }}
            </p>
            <p v-if="me.activeEnrollment" class="text-sm text-text-secondary">
              {{ me.activeEnrollment.className
              }}<span v-if="me.activeEnrollment.sectionName">
                — {{ me.activeEnrollment.sectionName }}</span
              >
              · {{ me.activeEnrollment.sessionName }}
            </p>
          </div>
          <div class="text-right">
            <p class="text-2xl font-bold text-brand-primary">
              {{ me.todayTimetable.length }}
            </p>
            <p class="text-xs uppercase tracking-wide text-text-muted">
              Period{{ me.todayTimetable.length === 1 ? '' : 's' }} today
            </p>
          </div>
        </div>
      </VcsCard>

      <!-- Quick stats -->
      <section class="grid grid-cols-1 gap-4 sm:grid-cols-3">
        <NuxtLink to="/timetable">
          <VcsStatCard
            label="Today's Periods"
            :value="me.todayTimetable.length"
          />
        </NuxtLink>
        <NuxtLink to="/portal/student">
          <VcsStatCard
            label="Pending Assignments"
            :value="me.pendingAssignments.length"
          />
        </NuxtLink>
        <NuxtLink to="/my-results">
          <VcsStatCard label="View published results" value="Results" />
        </NuxtLink>
      </section>

      <!-- Today's timetable -->
      <VcsCard v-if="me.todayTimetable.length" title="Today's Timetable">
        <ul class="divide-y divide-border-default">
          <li
            v-for="entry in me.todayTimetable"
            :key="entry.id"
            class="flex justify-between py-2"
          >
            <div>
              <p class="font-medium text-text-primary">
                {{ entry.className
                }}<span v-if="entry.sectionName"> — {{ entry.sectionName }}</span>
              </p>
              <p class="text-sm text-text-secondary">
                {{ entry.subjectName
                }}<span v-if="entry.teacherName"> · {{ entry.teacherName }}</span>
              </p>
            </div>
            <p class="text-sm text-text-muted">
              {{ entry.startTime }} – {{ entry.endTime }}
            </p>
          </li>
        </ul>
      </VcsCard>

      <!-- Pending assignments -->
      <VcsCard
        v-if="me.pendingAssignments.length"
        title="Pending Assignments"
      >
        <template #actions>
          <NuxtLink
            to="/my/assignments"
            class="text-sm text-brand-primary hover:underline"
          >
            View all →
          </NuxtLink>
        </template>
        <ul class="divide-y divide-border-default">
          <li
            v-for="a in me.pendingAssignments"
            :key="a.id"
            class="flex justify-between py-2"
          >
            <div>
              <p class="font-medium text-text-primary">{{ a.title }}</p>
              <p class="text-sm text-text-secondary">
                {{ a.className }} · {{ a.subjectName }}
              </p>
            </div>
            <p class="text-sm text-text-muted">
              Due {{ a.dueDate ?? '—' }}
            </p>
          </li>
        </ul>
      </VcsCard>

      <!-- Recent announcements -->
      <VcsCard
        v-if="me.recentAnnouncements.length"
        title="Recent Announcements"
      >
        <ul class="space-y-3">
          <li
            v-for="ann in me.recentAnnouncements"
            :key="ann.id"
            class="border-l-4 border-brand-primary pl-3"
          >
            <p class="font-medium text-text-primary">{{ ann.title }}</p>
            <p class="text-xs text-text-muted">
              {{ ann.authorName ?? 'School' }} · {{ ann.createdAt }}
            </p>
          </li>
        </ul>
      </VcsCard>
    </div>
  </div>
</template>
