<script setup lang="ts">
import { useAuthStore } from '~/stores/auth'
import { teachersApi } from '~/services/teachers'
import { formatApiError } from '~/utils/errors'
import type { TeacherSelf } from '~/shared/types'

definePageMeta({ layout: 'default', public: false, permissions: ['dashboard.view'] })

useHead({ title: 'My Dashboard — Teacher' })

const auth = useAuthStore()
const loading = ref(true)
const loadError = ref<string | null>(null)
const me = ref<TeacherSelf | null>(null)

async function load() {
  loading.value = true
  loadError.value = null
  try {
    me.value = await teachersApi.getMe()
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

    <!-- Deep-link tab strip (Phase 7 Option B). Overview renders the
         widgets below; the other tabs navigate to their surfaces. -->
    <nav class="flex flex-wrap gap-1 border-b border-border-default">
      <NuxtLink
        to="/teachers/me"
        class="border-b-2 border-brand-primary px-4 py-2 text-sm font-medium text-brand-primary"
      >
        Overview
      </NuxtLink>
      <NuxtLink
        to="/my-classes"
        class="border-b-2 border-transparent px-4 py-2 text-sm font-medium text-text-secondary hover:text-text-primary"
      >
        My Subjects
      </NuxtLink>
      <NuxtLink
        to="/attendance"
        class="border-b-2 border-transparent px-4 py-2 text-sm font-medium text-text-secondary hover:text-text-primary"
      >
        Attendance
      </NuxtLink>
      <NuxtLink
        to="/exam-results/enter"
        class="border-b-2 border-transparent px-4 py-2 text-sm font-medium text-text-secondary hover:text-text-primary"
      >
        Results
      </NuxtLink>
      <NuxtLink
        to="/timetable"
        class="border-b-2 border-transparent px-4 py-2 text-sm font-medium text-text-secondary hover:text-text-primary"
      >
        Timetable
      </NuxtLink>
    </nav>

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
        Your account is not linked to a teacher profile. Contact an administrator if you believe this is an error.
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
              Staff #{{ me.profile.staffNumber }}
            </p>
            <p
              v-if="me.profile.specialization"
              class="text-sm text-text-secondary"
            >
              {{ me.profile.specialization }}
            </p>
          </div>
          <div class="text-right">
            <p class="text-2xl font-bold text-brand-primary">
              {{ me.classes.length }}
            </p>
            <p class="text-xs uppercase tracking-wide text-text-muted">
              Class{{ me.classes.length === 1 ? '' : 'es' }}
            </p>
          </div>
        </div>
      </VcsCard>

      <!-- Quick stats -->
      <section class="grid grid-cols-1 gap-4 sm:grid-cols-3">
        <NuxtLink to="/my-classes">
          <VcsStatCard label="My Classes" :value="me.classes.length" />
        </NuxtLink>
        <NuxtLink to="/timetable">
          <VcsStatCard
            label="Today's Periods"
            :value="me.todayTimetable.length"
          />
        </NuxtLink>
        <NuxtLink to="/submissions/to-grade">
          <VcsStatCard
            label="Submissions to Grade"
            :value="me.pendingSubmissionsCount"
          />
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
