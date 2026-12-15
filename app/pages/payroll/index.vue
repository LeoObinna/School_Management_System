<script setup lang="ts">
import { useAuthStore } from '~/stores/auth'
import { peopleApi } from '~/services/people'
import { payrollApi } from '~/services/finance-ops'
import { formatApiError } from '~/utils/errors'
import { formatMoney, parseNairaToKobo } from '~/shared/utils/money'
import type {
  PayrollGateReconciliation,
  PayrollRun,
  Payslip,
  SalaryComponent,
  StaffProfile,
  StaffSalary,
} from '~/shared/types'

definePageMeta({ layout: 'staff', permissions: ['payroll.view'] })

const auth = useAuthStore()
const canManage = computed(() => auth.can('payroll.manage'))

const runs = ref<PayrollRun[]>([])
const payslips = ref<Payslip[]>([])
const salaries = ref<StaffSalary[]>([])
const staff = ref<StaffProfile[]>([])
const components = ref<SalaryComponent[]>([])
const selected = ref<PayrollRun | null>(null)
const gateReport = ref<PayrollGateReconciliation | null>(null)
const loading = ref(true)
const saving = ref(false)
const busyId = ref<string | null>(null)
const loadError = ref<string | null>(null)
const notice = ref<string | null>(null)

const runForm = reactive({
  periodMonth: new Date().toISOString().slice(0, 7),
  notes: '',
})
const salaryForm = reactive({
  staffProfileId: '',
  amount: '',
  effectiveFrom: new Date().toISOString().slice(0, 10),
})
const componentForm = reactive({
  name: '',
  type: 'earning' as 'earning' | 'deduction',
  amount: '',
})

async function load() {
  loading.value = true
  loadError.value = null
  try {
    const [runResult, payslipResult, salaryResult, staffResult, componentResult] =
      await Promise.all([
        payrollApi.listRuns({ perPage: 25 }),
        payrollApi.listPayslips({ perPage: 25 }),
        payrollApi.listSalaries({ perPage: 100 }),
        peopleApi.listStaff({ perPage: 100 }),
        payrollApi.listComponents(),
      ])
    runs.value = runResult.data
    payslips.value = payslipResult.data
    salaries.value = salaryResult.data
    staff.value = staffResult.data
    components.value = componentResult
  } catch (e) {
    loadError.value = formatApiError(e)
  } finally {
    loading.value = false
  }
}

async function createRun() {
  saving.value = true
  loadError.value = null
  try {
    await payrollApi.createRun({
      periodMonth: runForm.periodMonth,
      notes: runForm.notes.trim() || null,
    })
    notice.value = `Payroll prepared for ${runForm.periodMonth}.`
    runForm.notes = ''
    await load()
  } catch (e) {
    loadError.value = formatApiError(e)
  } finally {
    saving.value = false
  }
}

async function submit(run: PayrollRun) {
  busyId.value = run.id
  loadError.value = null
  try {
    await payrollApi.submitRun(run.id)
    notice.value = `${run.periodMonth} payroll submitted for owner approval.`
    await load()
  } catch (e) {
    loadError.value = formatApiError(e)
  } finally {
    busyId.value = null
  }
}

async function pay(run: PayrollRun) {
  busyId.value = run.id
  loadError.value = null
  try {
    await payrollApi.payRun(run.id, { method: 'bank_transfer' })
    notice.value = `${run.periodMonth} payroll paid and posted to the ledger.`
    await load()
  } catch (e) {
    loadError.value = formatApiError(e)
  } finally {
    busyId.value = null
  }
}

async function open(run: PayrollRun) {
  loadError.value = null
  gateReport.value = null
  try {
    selected.value = await payrollApi.getRun(run.id)
  } catch (e) {
    loadError.value = formatApiError(e)
  }
}

async function checkAttendance() {
  if (!selected.value) return
  loadError.value = null
  try {
    gateReport.value = await payrollApi.gateReconciliation(selected.value.id)
  } catch (e) {
    loadError.value = formatApiError(e)
  }
}

async function addSalary() {
  saving.value = true
  loadError.value = null
  try {
    await payrollApi.createSalary({
      staffProfileId: salaryForm.staffProfileId,
      baseSalaryKobo: parseNairaToKobo(salaryForm.amount),
      effectiveFrom: salaryForm.effectiveFrom,
    })
    notice.value = 'Salary record saved.'
    salaryForm.amount = ''
    await load()
  } catch (e) {
    loadError.value = formatApiError(e)
  } finally {
    saving.value = false
  }
}

async function addComponent() {
  saving.value = true
  loadError.value = null
  try {
    await payrollApi.createComponent({
      name: componentForm.name.trim(),
      type: componentForm.type,
      amountKobo: parseNairaToKobo(componentForm.amount),
    })
    notice.value = 'Salary component saved.'
    Object.assign(componentForm, { name: '', amount: '' })
    await load()
  } catch (e) {
    loadError.value = formatApiError(e)
  } finally {
    saving.value = false
  }
}

onMounted(load)
</script>

<template>
  <div class="space-y-6">
    <VcsPageHeader
      title="Payroll"
      description="Prepare a monthly run, send it to the owner for approval, then pay it. Approval issues one payslip per staff member; payment posts the salaries journal."
    />

    <p v-if="notice" class="rounded-md bg-success/10 p-3 text-body-sm text-success">{{ notice }}</p>
    <p v-if="loadError" class="rounded-md bg-danger/10 p-3 text-body-sm text-danger">{{ loadError }}</p>

    <VcsCard v-if="canManage">
      <h2 class="font-display text-h5 text-brand-primary">Monthly run</h2>
      <form class="mt-4 grid gap-3 md:grid-cols-3" @submit.prevent="createRun">
        <VcsInput v-model="runForm.periodMonth" type="month" label="Payroll month" required />
        <VcsInput v-model="runForm.notes" label="Notes" />
        <div class="flex items-end">
          <VcsButton type="submit" :loading="saving">Prepare run</VcsButton>
        </div>
      </form>
      <p class="mt-2 text-body-sm text-text-secondary">
        A month can only be run once. Runs are built from the active salary
        records below plus the active salary components.
      </p>
    </VcsCard>

    <VcsCard v-if="loading" flush>
      <div class="p-6"><VcsLoadingState variant="rows" :count="5" label="Loading payroll" /></div>
    </VcsCard>
    <VcsCard v-else-if="runs.length === 0" flush>
      <VcsEmptyState title="No payroll runs yet." />
    </VcsCard>
    <VcsCard v-else flush>
      <VcsTable>
        <template #caption>Payroll runs</template>
        <template #header>
          <tr>
            <th scope="col">Month</th>
            <th scope="col" class="text-right">Gross</th>
            <th scope="col" class="text-right">Deductions</th>
            <th scope="col" class="text-right">Net</th>
            <th scope="col">Status</th>
            <th scope="col" class="text-right">Actions</th>
          </tr>
        </template>
        <tr v-for="run in runs" :key="run.id">
          <td class="font-medium text-text-primary">{{ run.periodMonth }}</td>
          <td class="text-right">{{ formatMoney(run.grossKobo) }}</td>
          <td class="text-right">{{ formatMoney(run.deductionsKobo) }}</td>
          <td class="text-right font-medium">{{ formatMoney(run.netKobo) }}</td>
          <td><VcsStatusBadge :status="run.status" /></td>
          <td>
            <div class="flex flex-wrap justify-end gap-2">
              <VcsButton size="sm" variant="secondary" @click="open(run)">View</VcsButton>
              <VcsButton
                v-if="canManage && (run.status === 'draft' || run.status === 'cancelled')"
                size="sm"
                :loading="busyId === run.id"
                @click="submit(run)"
              >
                Submit
              </VcsButton>
              <VcsButton
                v-if="canManage && run.status === 'approved'"
                size="sm"
                :loading="busyId === run.id"
                @click="pay(run)"
              >
                Pay
              </VcsButton>
            </div>
          </td>
        </tr>
      </VcsTable>
    </VcsCard>

    <VcsCard v-if="selected" flush>
      <div class="p-4">
        <h2 class="font-display text-h5 text-brand-primary">
          {{ selected.periodMonth }} breakdown
        </h2>
      </div>
      <VcsTable>
        <template #caption>Payroll items</template>
        <template #header>
          <tr>
            <th scope="col">Staff</th>
            <th scope="col" class="text-right">Base</th>
            <th scope="col" class="text-right">Allowances</th>
            <th scope="col" class="text-right">Deductions</th>
            <th scope="col" class="text-right">Net</th>
          </tr>
        </template>
        <tr v-for="item in selected.items ?? []" :key="item.id">
          <td>
            <div class="font-medium text-text-primary">{{ item.staffName }}</div>
            <div class="text-body-sm text-text-secondary">{{ item.staffNumber }}</div>
          </td>
          <td class="text-right">{{ formatMoney(item.baseKobo) }}</td>
          <td class="text-right">{{ formatMoney(item.allowancesKobo) }}</td>
          <td class="text-right">{{ formatMoney(item.deductionsKobo) }}</td>
          <td class="text-right font-medium">{{ formatMoney(item.netKobo) }}</td>
        </tr>
      </VcsTable>
    </VcsCard>

    <VcsCard v-if="selected">
      <div class="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 class="font-display text-h5 text-brand-primary">Paid vs gate attendance</h2>
          <p class="mt-1 text-body-sm text-text-secondary">
            Cross-check salaried staff against gate scans for {{ selected.periodMonth }}
            before the run is approved.
          </p>
        </div>
        <VcsButton variant="secondary" @click="checkAttendance">Run attendance check</VcsButton>
      </div>

      <template v-if="gateReport">
        <div class="mt-4 grid gap-4 sm:grid-cols-2">
          <VcsStatCard
            label="No gate records"
            :value="String(gateReport.missingGateRecords)"
            hint="Paid but no attendance"
          />
          <VcsStatCard
            label="Unpaid gate activity"
            :value="String(gateReport.unpaidGateActivity)"
            hint="Scanned but not on the run"
          />
        </div>

        <div v-if="gateReport.missingGateRecords > 0" class="mt-4">
          <h3 class="font-display text-h6 text-brand-primary">Paid without gate records</h3>
          <ul class="mt-2 space-y-1 text-body-sm text-text-secondary">
            <li v-for="row in gateReport.items.filter((item) => item.flagged)" :key="row.staffProfileId">
              {{ row.staffName }} ({{ row.staffNumber }}) — {{ formatMoney(row.netKobo) }}, 0 gate days
            </li>
          </ul>
        </div>

        <div v-if="gateReport.gateOnly.length > 0" class="mt-4">
          <h3 class="font-display text-h6 text-brand-primary">Gate activity not on this run</h3>
          <ul class="mt-2 space-y-1 text-body-sm text-text-secondary">
            <li v-for="row in gateReport.gateOnly" :key="row.staffProfileId">
              {{ row.staffName }} ({{ row.staffNumber }}) — {{ row.gateDays }} gate day(s)
            </li>
          </ul>
        </div>

        <p
          v-if="gateReport.missingGateRecords === 0 && gateReport.gateOnly.length === 0"
          class="mt-4 rounded-md bg-success/10 p-3 text-body-sm text-success"
        >
          Every staff member on this run has gate attendance recorded this month.
        </p>
      </template>
    </VcsCard>

    <VcsCard v-if="canManage">
      <h2 class="font-display text-h5 text-brand-primary">Salary setup</h2>
      <form class="mt-4 grid gap-3 md:grid-cols-4" @submit.prevent="addSalary">
        <VcsSelect
          v-model="salaryForm.staffProfileId"
          label="Staff member"
          required
          :options="[
            { value: '', label: 'Select staff' },
            ...staff.map((member) => ({
              value: member.id,
              label: `${member.firstName} ${member.lastName} (${member.staffNumber})`,
            })),
          ]"
        />
        <VcsInput v-model="salaryForm.amount" label="Monthly base (₦)" required />
        <VcsInput v-model="salaryForm.effectiveFrom" type="date" label="Effective from" required />
        <div class="flex items-end">
          <VcsButton type="submit" :loading="saving">Save salary</VcsButton>
        </div>
      </form>

      <form class="mt-6 grid gap-3 border-t border-border pt-4 md:grid-cols-4" @submit.prevent="addComponent">
        <VcsInput v-model="componentForm.name" label="Component name" required />
        <VcsSelect
          v-model="componentForm.type"
          label="Type"
          :options="[
            { value: 'earning', label: 'Earning' },
            { value: 'deduction', label: 'Deduction' },
          ]"
        />
        <VcsInput v-model="componentForm.amount" label="Amount (₦)" required />
        <div class="flex items-end">
          <VcsButton type="submit" variant="secondary" :loading="saving">Add component</VcsButton>
        </div>
      </form>

      <div class="mt-4 flex flex-wrap gap-3 text-body-sm text-text-secondary">
        <span>{{ salaries.length }} salary record(s)</span>
        <span>·</span>
        <span>{{ components.length }} active component(s)</span>
      </div>
    </VcsCard>

    <VcsCard v-if="payslips.length > 0" flush>
      <VcsTable>
        <template #caption>Recent payslips</template>
        <template #header>
          <tr>
            <th scope="col">Payslip</th>
            <th scope="col">Staff</th>
            <th scope="col">Period</th>
            <th scope="col" class="text-right">Gross</th>
            <th scope="col" class="text-right">Net</th>
          </tr>
        </template>
        <tr v-for="payslip in payslips" :key="payslip.id">
          <td class="font-medium text-text-primary">{{ payslip.payslipNumber }}</td>
          <td class="text-text-secondary">{{ payslip.staffName }}</td>
          <td class="text-text-secondary">{{ payslip.periodMonth }}</td>
          <td class="text-right">{{ formatMoney(payslip.grossKobo) }}</td>
          <td class="text-right font-medium">{{ formatMoney(payslip.netKobo) }}</td>
        </tr>
      </VcsTable>
    </VcsCard>
  </div>
</template>
