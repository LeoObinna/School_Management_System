<script setup lang="ts">
import { useAuthStore } from '~/stores/auth'
import { parentsApi } from '~/services/parents'
import { formatApiError } from '~/utils/errors'
import { formatMoney } from '~/shared/utils/money'
import type { ParentSelf } from '~/shared/types'

definePageMeta({ layout: 'default', public: false, permissions: ['dashboard.view'] })

useHead({ title: 'My Dashboard — Parent' })

const auth = useAuthStore()
const loading = ref(true)
const loadError = ref<string | null>(null)
const me = ref<ParentSelf | null>(null)

async function load() {
  loading.value = true
  loadError.value = null
  try {
    me.value = await parentsApi.getMe()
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
        Your account is not linked to a parent profile. Contact an administrator if you believe this is an error.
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
            <p v-if="me.profile.email" class="text-sm text-text-secondary">
              {{ me.profile.email }}
            </p>
            <p v-if="me.profile.phone" class="text-sm text-text-secondary">
              {{ me.profile.phone }}
            </p>
          </div>
          <div class="text-right">
            <p class="text-2xl font-bold text-brand-primary">
              {{ me.children.length }}
            </p>
            <p class="text-xs uppercase tracking-wide text-text-muted">
              Child{{ me.children.length === 1 ? '' : 'ren' }}
            </p>
          </div>
        </div>
      </VcsCard>

      <!-- Fees summary -->
      <section class="grid grid-cols-1 gap-4 sm:grid-cols-3">
        <NuxtLink to="/billing">
          <VcsStatCard
            label="Outstanding invoices"
            :value="me.fees.outstandingInvoiceCount"
          />
        </NuxtLink>
        <NuxtLink to="/billing">
          <VcsStatCard
            label="Overdue"
            :value="me.fees.overdueInvoiceCount"
          />
        </NuxtLink>
        <NuxtLink to="/billing">
          <VcsStatCard
            label="Total outstanding"
            :value="formatMoney(me.fees.outstandingBalance)"
          />
        </NuxtLink>
      </section>

      <!-- Children -->
      <VcsCard title="My Children">
        <div v-if="!me.children.length" class="text-sm text-text-muted">
          No children linked to this account.
        </div>
        <ul v-else class="divide-y divide-border-default">
          <li
            v-for="child in me.children"
            :key="child.studentId"
            class="flex items-center justify-between gap-4 py-3"
          >
            <div>
              <p class="font-medium text-text-primary">
                {{ child.firstName }} {{ child.lastName }}
              </p>
              <p class="text-sm text-text-secondary">
                {{ child.admissionNumber }}
                <span v-if="child.currentClassName">
                  · {{ child.currentClassName
                  }}<span v-if="child.currentSectionName">
                    — {{ child.currentSectionName }}</span
                  >
                </span>
              </p>
            </div>
            <div class="flex gap-3 text-sm">
              <NuxtLink
                to="/my-results"
                class="text-brand-primary hover:underline"
              >
                Results
              </NuxtLink>
              <NuxtLink
                to="/attendance"
                class="text-brand-primary hover:underline"
              >
                Attendance
              </NuxtLink>
            </div>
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
