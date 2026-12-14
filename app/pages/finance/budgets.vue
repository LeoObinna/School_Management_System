<script setup lang="ts">
import { useAuthStore } from '~/stores/auth'
import { academicsApi } from '~/services/academics'
import { financeOpsApi } from '~/services/finance-ops'
import { formatApiError } from '~/utils/errors'
import { formatMoney, parseNairaToKobo } from '~/shared/utils/money'
import type {
  AcademicSession,
  Budget,
  BudgetVarianceReport,
  ExpenseCategory,
} from '~/shared/types'

definePageMeta({ layout: 'staff', permissions: ['budgets.view'] })

const auth = useAuthStore()
const canManage = computed(() => auth.can('budgets.manage'))

const budgets = ref<Budget[]>([])
const sessions = ref<AcademicSession[]>([])
const categories = ref<ExpenseCategory[]>([])
const variance = ref<BudgetVarianceReport | null>(null)
const loading = ref(true)
const saving = ref(false)
const busyId = ref<string | null>(null)
const loadError = ref<string | null>(null)
const notice = ref<string | null>(null)

const form = reactive({
  sessionId: '',
  name: '',
  notes: '',
  lines: [{ categoryId: '', description: '', amount: '' }],
})

async function load() {
  loading.value = true
  loadError.value = null
  try {
    const [budgetResult, sessionResult, categoryResult] = await Promise.all([
      financeOpsApi.listBudgets({ perPage: 50 }),
      academicsApi.listSessions({ perPage: 100 }),
      financeOpsApi.listExpenseCategories(),
    ])
    budgets.value = budgetResult.data
    sessions.value = sessionResult.data
    categories.value = categoryResult
  } catch (e) {
    loadError.value = formatApiError(e)
  } finally {
    loading.value = false
  }
}

function addLine() {
  form.lines.push({ categoryId: '', description: '', amount: '' })
}

function removeLine(index: number) {
  if (form.lines.length === 1) return
  form.lines.splice(index, 1)
}

async function createBudget() {
  saving.value = true
  loadError.value = null
  notice.value = null
  try {
    await financeOpsApi.createBudget({
      sessionId: form.sessionId,
      name: form.name.trim(),
      notes: form.notes.trim() || null,
      lines: form.lines.map((line) => ({
        categoryId: line.categoryId || null,
        description: line.description.trim(),
        plannedKobo: parseNairaToKobo(line.amount),
      })),
    })
    notice.value = 'Budget saved as a draft. Submit it for owner approval.'
    Object.assign(form, {
      name: '',
      notes: '',
      lines: [{ categoryId: '', description: '', amount: '' }],
    })
    await load()
  } catch (e) {
    loadError.value = formatApiError(e)
  } finally {
    saving.value = false
  }
}

async function submit(budget: Budget) {
  busyId.value = budget.id
  loadError.value = null
  try {
    await financeOpsApi.submitBudget(budget.id)
    notice.value = `${budget.name} submitted for owner approval.`
    await load()
  } catch (e) {
    loadError.value = formatApiError(e)
  } finally {
    busyId.value = null
  }
}

async function showVariance(budget: Budget) {
  loadError.value = null
  try {
    variance.value = await financeOpsApi.budgetVariance(budget.id)
  } catch (e) {
    loadError.value = formatApiError(e)
  }
}

onMounted(load)
</script>

<template>
  <div class="space-y-6">
    <VcsPageHeader
      title="Budgets"
      description="Plan spend by category, submit the budget for owner approval and compare it with paid expenses."
    >
      <template #actions>
        <VcsButton to="/finance/expenses" variant="secondary">Expenses</VcsButton>
      </template>
    </VcsPageHeader>

    <p v-if="notice" class="rounded-md bg-success/10 p-3 text-body-sm text-success">{{ notice }}</p>
    <p v-if="loadError" class="rounded-md bg-danger/10 p-3 text-body-sm text-danger">{{ loadError }}</p>

    <VcsCard v-if="canManage">
      <h2 class="font-display text-h5 text-brand-primary">New budget</h2>
      <form class="mt-4 space-y-4" @submit.prevent="createBudget">
        <div class="grid gap-4 md:grid-cols-3">
          <VcsSelect
            v-model="form.sessionId"
            label="Academic session"
            required
            :options="[
              { value: '', label: 'Select a session' },
              ...sessions.map((s) => ({ value: s.id, label: s.name })),
            ]"
          />
          <VcsInput v-model="form.name" label="Budget name" required />
          <VcsInput v-model="form.notes" label="Notes" />
        </div>

        <div class="space-y-3">
          <div
            v-for="(line, index) in form.lines"
            :key="index"
            class="grid gap-3 md:grid-cols-4"
          >
            <VcsInput v-model="line.description" label="Line description" required />
            <VcsSelect
              v-model="line.categoryId"
              label="Category"
              :options="[
                { value: '', label: 'Uncategorised' },
                ...categories.map((c) => ({ value: c.id, label: c.name })),
              ]"
            />
            <VcsInput v-model="line.amount" label="Planned (₦)" required />
            <div class="flex items-end">
              <VcsButton type="button" variant="ghost" @click="removeLine(index)">
                Remove
              </VcsButton>
            </div>
          </div>
          <VcsButton type="button" variant="secondary" @click="addLine">Add line</VcsButton>
        </div>

        <VcsButton type="submit" :loading="saving">Save draft</VcsButton>
      </form>
    </VcsCard>

    <VcsCard v-if="loading" flush>
      <div class="p-6"><VcsLoadingState variant="rows" :count="5" label="Loading budgets" /></div>
    </VcsCard>
    <VcsCard v-else-if="budgets.length === 0" flush>
      <VcsEmptyState title="No budgets yet." />
    </VcsCard>
    <VcsCard v-else flush>
      <VcsTable>
        <template #caption>Budget register</template>
        <template #header>
          <tr>
            <th scope="col">Budget</th>
            <th scope="col">Session</th>
            <th scope="col" class="text-right">Planned</th>
            <th scope="col">Status</th>
            <th scope="col" class="text-right">Actions</th>
          </tr>
        </template>
        <tr v-for="budget in budgets" :key="budget.id">
          <td class="font-medium text-text-primary">{{ budget.name }}</td>
          <td class="text-text-secondary">{{ budget.sessionName }}</td>
          <td class="text-right font-medium text-text-primary">{{ formatMoney(budget.totalKobo) }}</td>
          <td><VcsStatusBadge :status="budget.status" /></td>
          <td>
            <div class="flex flex-wrap justify-end gap-2">
              <VcsButton size="sm" variant="secondary" @click="showVariance(budget)">
                Variance
              </VcsButton>
              <VcsButton
                v-if="canManage && (budget.status === 'draft' || budget.status === 'rejected')"
                size="sm"
                :loading="busyId === budget.id"
                @click="submit(budget)"
              >
                Submit
              </VcsButton>
            </div>
          </td>
        </tr>
      </VcsTable>
    </VcsCard>

    <VcsCard v-if="variance" flush>
      <div class="p-4">
        <h2 class="font-display text-h5 text-brand-primary">Planned vs actual</h2>
        <p class="mt-1 text-body-sm text-text-secondary">
          Planned {{ formatMoney(variance.plannedKobo) }} · Actual
          {{ formatMoney(variance.actualKobo) }} · Variance
          {{ formatMoney(variance.varianceKobo) }}
        </p>
      </div>
      <VcsTable>
        <template #caption>Budget variance by category</template>
        <template #header>
          <tr>
            <th scope="col">Category</th>
            <th scope="col" class="text-right">Planned</th>
            <th scope="col" class="text-right">Actual</th>
            <th scope="col" class="text-right">Variance</th>
          </tr>
        </template>
        <tr v-for="row in variance.rows" :key="row.categoryId ?? 'uncategorised'">
          <td class="text-text-primary">{{ row.categoryName }}</td>
          <td class="text-right">{{ formatMoney(row.plannedKobo) }}</td>
          <td class="text-right">{{ formatMoney(row.actualKobo) }}</td>
          <td class="text-right font-medium">{{ formatMoney(row.varianceKobo) }}</td>
        </tr>
      </VcsTable>
    </VcsCard>
  </div>
</template>
