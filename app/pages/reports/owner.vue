<script setup lang="ts">
import { reportsApi } from '~/services/reports'
import { formatApiError } from '~/utils/errors'
import { formatMoney } from '~/shared/utils/money'
import type { OwnerDashboard } from '~/shared/types'

definePageMeta({ layout: 'staff', permissions: ['reports.view'] })

const loading = ref(false)
const loadError = ref<string | null>(null)
const data = ref<OwnerDashboard | null>(null)

async function load() {
  loading.value = true
  loadError.value = null
  try {
    data.value = await reportsApi.owner()
  } catch (e) {
    loadError.value = formatApiError(e)
  } finally {
    loading.value = false
  }
}

onMounted(load)

const collectionRate = computed(() => {
  const f = data.value?.finance
  if (!f || f.billedKobo <= 0) return 0
  return Math.round((f.collectedKobo / f.billedKobo) * 100)
})

function money(kobo: number | undefined): string {
  return formatMoney(kobo ?? 0)
}

function shortDate(iso: string | undefined): string {
  if (!iso) return '—'
  return new Date(iso).toLocaleString()
}
</script>

<template>
  <div class="space-y-6">
    <VcsPageHeader
      title="Owner dashboard"
      description="Enrolment, money, staffing and safety at a glance."
    >
      <template #actions>
        <VcsButton variant="secondary" :disabled="loading" @click="load">
          Refresh
        </VcsButton>
      </template>
    </VcsPageHeader>

    <p v-if="loadError" class="rounded-md bg-danger/10 p-3 text-body-sm text-danger">
      {{ loadError }}
    </p>

    <VcsLoadingState v-if="loading && !data" />

    <template v-else-if="data">
      <p class="text-caption text-text-muted">
        As of {{ shortDate(data.asOf) }}
        <span v-if="data.safety.activeEmergency" class="ml-2 font-semibold text-danger">
          Active emergency: {{ data.safety.activeEmergency.type }}
        </span>
      </p>

      <!-- Money -->
      <section class="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <VcsCard>
          <p class="text-caption uppercase tracking-wide text-text-muted">Billed</p>
          <p class="mt-1 text-heading-3 font-semibold text-text-primary">
            {{ money(data.finance.billedKobo) }}
          </p>
        </VcsCard>
        <VcsCard>
          <p class="text-caption uppercase tracking-wide text-text-muted">Collected</p>
          <p class="mt-1 text-heading-3 font-semibold text-success">
            {{ money(data.finance.collectedKobo) }}
          </p>
          <p class="mt-1 text-caption text-text-muted">{{ collectionRate }}% of billed</p>
        </VcsCard>
        <VcsCard>
          <p class="text-caption uppercase tracking-wide text-text-muted">Outstanding</p>
          <p class="mt-1 text-heading-3 font-semibold text-warning">
            {{ money(data.finance.outstandingKobo) }}
          </p>
          <p class="mt-1 text-caption text-text-muted">
            {{ data.finance.overdueInvoices }} overdue invoice(s)
          </p>
        </VcsCard>
        <VcsCard>
          <p class="text-caption uppercase tracking-wide text-text-muted">
            Refunds awaiting approval
          </p>
          <p class="mt-1 text-heading-3 font-semibold text-text-primary">
            {{ data.finance.refundsPendingApproval }}
          </p>
        </VcsCard>
      </section>

      <!-- Enrolment + staffing -->
      <section class="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <VcsCard>
          <h2 class="text-body font-semibold text-text-primary">Enrolment</h2>
          <p class="mt-2 text-heading-3 font-semibold text-text-primary">
            {{ data.enrolment.totalActive }} active students
          </p>
          <p class="mt-1 text-body-sm text-text-secondary">
            {{ data.enrolment.applicationsPending }} application(s) still in the pipeline
          </p>
          <ul class="mt-3 space-y-1 text-body-sm text-text-secondary">
            <li
              v-for="row in data.enrolment.byClass"
              :key="row.className"
              class="flex justify-between"
            >
              <span>{{ row.className }}</span>
              <span class="font-medium text-text-primary">{{ row.count }}</span>
            </li>
          </ul>
        </VcsCard>

        <VcsCard>
          <h2 class="text-body font-semibold text-text-primary">Staffing today</h2>
          <dl class="mt-3 grid grid-cols-2 gap-3 text-body-sm">
            <div>
              <dt class="text-text-muted">Teachers</dt>
              <dd class="text-body font-semibold text-text-primary">
                {{ data.staffing.activeTeachers }}
              </dd>
            </div>
            <div>
              <dt class="text-text-muted">Other staff</dt>
              <dd class="text-body font-semibold text-text-primary">
                {{ data.staffing.activeStaff }}
              </dd>
            </div>
            <div>
              <dt class="text-text-muted">Checked in</dt>
              <dd class="text-body font-semibold text-text-primary">
                {{ data.staffing.checkedInToday }}
              </dd>
            </div>
            <div>
              <dt class="text-text-muted">Late</dt>
              <dd class="text-body font-semibold text-warning">
                {{ data.staffing.lateToday }}
              </dd>
            </div>
            <div>
              <dt class="text-text-muted">Approved leave</dt>
              <dd class="text-body font-semibold text-text-primary">
                {{ data.staffing.onApprovedLeaveToday }}
              </dd>
            </div>
          </dl>
        </VcsCard>
      </section>

      <!-- Safety + academic -->
      <section class="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <VcsCard>
          <h2 class="text-body font-semibold text-text-primary">Safety</h2>
          <dl class="mt-3 grid grid-cols-2 gap-3 text-body-sm">
            <div>
              <dt class="text-text-muted">Students on campus</dt>
              <dd class="text-body font-semibold text-text-primary">
                {{ data.safety.studentsOnCampus }}
              </dd>
            </div>
            <div>
              <dt class="text-text-muted">Open incidents</dt>
              <dd class="text-body font-semibold text-danger">
                {{ data.safety.openIncidents }}
              </dd>
            </div>
            <div>
              <dt class="text-text-muted">Documents expiring</dt>
              <dd class="text-body font-semibold text-warning">
                {{ data.safety.expiringDocuments }}
              </dd>
            </div>
            <div>
              <dt class="text-text-muted">Emergency</dt>
              <dd class="text-body font-semibold text-text-primary">
                {{ data.safety.activeEmergency ? 'ACTIVE' : 'None' }}
              </dd>
            </div>
          </dl>
        </VcsCard>

        <VcsCard>
          <h2 class="text-body font-semibold text-text-primary">Academic</h2>
          <dl class="mt-3 grid grid-cols-2 gap-3 text-body-sm">
            <div>
              <dt class="text-text-muted">Published result sets</dt>
              <dd class="text-body font-semibold text-text-primary">
                {{ data.academic.publishedResults }}
              </dd>
            </div>
            <div>
              <dt class="text-text-muted">Exams awaiting moderation</dt>
              <dd class="text-body font-semibold text-warning">
                {{ data.academic.pendingModeration }}
              </dd>
            </div>
          </dl>
        </VcsCard>
      </section>
    </template>

    <VcsEmptyState
      v-else
      title="No dashboard data"
      description="The owner summary could not be loaded."
    />
  </div>
</template>
