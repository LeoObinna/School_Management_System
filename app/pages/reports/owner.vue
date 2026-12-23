<script setup lang="ts">
import { reportsApi } from '~/services/reports'
import { formatApiError } from '~/utils/errors'
import { formatMoney } from '~/shared/utils/money'
import type { DailyCashReport, LedgerRepairResult, OwnerDashboard } from '~/shared/types'
import { useAuthStore } from '~/stores/auth'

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

// --- Daily cash (owner and admin) ------------------------------------------
const auth = useAuthStore()
const canSeeCash = computed(() => auth.can('payments.approve'))
const cashDate = ref(new Date(Date.now() + 60 * 60 * 1000).toISOString().slice(0, 10))
const cash = ref<DailyCashReport | null>(null)
const cashLoading = ref(false)
const cashError = ref<string | null>(null)

async function loadCash() {
  if (!canSeeCash.value) return
  cashLoading.value = true
  cashError.value = null
  try {
    cash.value = await reportsApi.dailyCash(cashDate.value)
  } catch (e) {
    cashError.value = formatApiError(e)
  } finally {
    cashLoading.value = false
  }
}
onMounted(loadCash)
watch(cashDate, loadCash)

// --- One-off books correction ----------------------------------------------
const repair = ref<LedgerRepairResult | null>(null)
const repairBusy = ref(false)
const repairError = ref<string | null>(null)
const repairNothing = computed(
  () => repair.value !== null &&
    repair.value.charges.count + repair.value.payments.count + repair.value.voids.count === 0,
)

async function runRepair(apply: boolean) {
  if (apply && !confirm('Record the missing entries in the books? This adds journal entries and cannot be undone.')) return
  repairBusy.value = true
  repairError.value = null
  try {
    repair.value = await reportsApi.repairLedger(apply)
  } catch (e) {
    repairError.value = formatApiError(e)
  } finally {
    repairBusy.value = false
  }
}

const METHOD_LABELS: Record<string, string> = {
  cash: 'Cash',
  bank_transfer: 'Bank transfer',
  card: 'Card',
  online_gateway: 'Online',
  cheque: 'Cheque',
  other: 'Other',
}
function methodLabel(method: string): string {
  return METHOD_LABELS[method] ?? method.replace(/_/g, ' ')
}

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
  return new Date(iso).toLocaleString('en-NG')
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

      <!-- Daily cash: who handled money on one day -->
      <VcsCard v-if="canSeeCash">
        <div class="flex flex-wrap items-end justify-between gap-3">
          <div>
            <h2 class="text-body font-semibold text-text-primary">Daily cash</h2>
            <p class="text-caption text-text-muted">
              Who recorded, confirmed and voided money on the chosen day.
            </p>
          </div>
          <label class="text-body-sm">
            <span class="mr-2 text-text-muted">Day</span>
            <input
              v-model="cashDate"
              type="date"
              class="rounded-md border border-border-default bg-surface px-3 py-1.5"
            >
          </label>
        </div>
        <p v-if="cashError" class="mt-3 text-body-sm text-danger">{{ cashError }}</p>
        <VcsLoadingState v-else-if="cashLoading && !cash" />
        <template v-else-if="cash">
          <dl class="mt-4 grid grid-cols-2 gap-4 text-body-sm sm:grid-cols-4">
            <div>
              <dt class="text-text-muted">Recorded</dt>
              <dd class="font-semibold">{{ money(cash.totals.recordedKobo) }} ({{ cash.totals.recordedCount }})</dd>
            </div>
            <div>
              <dt class="text-text-muted">Confirmed</dt>
              <dd class="font-semibold">{{ money(cash.totals.confirmedKobo) }} ({{ cash.totals.confirmedCount }})</dd>
            </div>
            <div>
              <dt class="text-text-muted">Refunded</dt>
              <dd class="font-semibold">{{ money(cash.totals.refundedKobo) }} ({{ cash.totals.refundedCount }})</dd>
            </div>
            <div>
              <dt class="text-text-muted">Bills voided</dt>
              <dd class="font-semibold">{{ cash.totals.voidCount }}</dd>
            </div>
          </dl>
          <p v-if="Object.keys(cash.totals.byMethod).length" class="mt-2 text-caption text-text-muted">
            Recorded by method:
            <span v-for="(kobo, method) in cash.totals.byMethod" :key="method" class="mr-3">
              {{ methodLabel(String(method)) }} {{ money(kobo) }}
            </span>
          </p>
          <p
            v-if="cash.cashAwaitingConfirmation.count"
            class="mt-2 rounded-md bg-warning/10 px-3 py-2 text-body-sm text-text-primary"
          >
            {{ cash.cashAwaitingConfirmation.count }} cash payment(s), {{ money(cash.cashAwaitingConfirmation.kobo) }},
            still waiting for someone to confirm them (any day).
          </p>
          <div v-if="cash.people.length" class="mt-4 overflow-x-auto">
            <table class="w-full text-body-sm">
              <thead>
                <tr class="border-b border-border-default text-left text-text-muted">
                  <th class="py-2 pr-4 font-medium">Staff member</th>
                  <th class="py-2 pr-4 text-right font-medium">Recorded</th>
                  <th class="py-2 pr-4 text-right font-medium">of which cash</th>
                  <th class="py-2 pr-4 text-right font-medium">Confirmed</th>
                  <th class="py-2 pr-4 text-right font-medium">Own entries confirmed</th>
                  <th class="py-2 text-right font-medium">Voids</th>
                </tr>
              </thead>
              <tbody>
                <tr v-for="p in cash.people" :key="p.userId" class="border-b border-border-default last:border-0">
                  <td class="py-2 pr-4 text-text-primary">{{ p.name }}</td>
                  <td class="py-2 pr-4 text-right">{{ money(p.recordedKobo) }} ({{ p.recordedCount }})</td>
                  <td class="py-2 pr-4 text-right">{{ money(p.cashRecordedKobo) }}</td>
                  <td class="py-2 pr-4 text-right">{{ money(p.confirmedKobo) }} ({{ p.confirmedCount }})</td>
                  <td class="py-2 pr-4 text-right" :class="p.selfConfirmedCount ? 'font-semibold text-warning' : ''">
                    {{ p.selfConfirmedCount }}
                  </td>
                  <td class="py-2 text-right">{{ p.voidCount }}</td>
                </tr>
              </tbody>
            </table>
            <p class="mt-2 text-caption text-text-muted">
              "Own entries confirmed" counts payments a person both recorded and
              confirmed. Payments recorded before 22 December 2026 do not show who
              recorded them.
            </p>
          </div>
          <p v-else class="mt-4 text-body-sm text-text-muted">No money was handled on this day.</p>
        </template>
      </VcsCard>

      <!-- One-off correction for records made before the books were fixed -->
      <VcsCard v-if="canSeeCash">
        <h2 class="text-body font-semibold text-text-primary">Books correction</h2>
        <p class="mt-1 text-body-sm text-text-secondary">
          Some bills and payments recorded before December 2026 never reached the
          books. Preview what is missing, then record it. Safe to run more than once.
        </p>
        <div class="mt-3 flex flex-wrap gap-2">
          <VcsButton size="sm" variant="secondary" :loading="repairBusy" @click="runRepair(false)">
            Preview
          </VcsButton>
          <VcsButton
            v-if="repair?.dryRun && !repairNothing"
            size="sm"
            :loading="repairBusy"
            @click="runRepair(true)"
          >
            Record missing entries
          </VcsButton>
        </div>
        <p v-if="repairError" class="mt-2 text-body-sm text-danger">{{ repairError }}</p>
        <p v-else-if="repairNothing" class="mt-2 text-body-sm text-success">
          The books are complete. Nothing to record.
        </p>
        <ul v-else-if="repair" class="mt-2 space-y-1 text-body-sm text-text-primary">
          <li>
            {{ repair.dryRun ? 'Missing' : 'Recorded' }}:
            {{ repair.charges.count }} bill charge(s), {{ money(repair.charges.kobo) }}
          </li>
          <li>{{ repair.payments.count }} payment(s), {{ money(repair.payments.kobo) }}</li>
          <li>{{ repair.voids.count }} voided bill(s) still on the books, {{ money(repair.voids.kobo) }}</li>
        </ul>
      </VcsCard>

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
