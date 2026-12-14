<script setup lang="ts">
import { useAuthStore } from '~/stores/auth'
import { financeOpsApi } from '~/services/finance-ops'
import { formatApiError } from '~/utils/errors'
import { formatMoney, parseNairaToKobo } from '~/shared/utils/money'
import type {
  Expense,
  ExpenseCategory,
  ExpenseStatus,
  PaymentMethod,
  Vendor,
} from '~/shared/types'

definePageMeta({ layout: 'staff', permissions: ['expenses.view'] })

const auth = useAuthStore()
const canManage = computed(() => auth.can('expenses.manage'))

const expenses = ref<Expense[]>([])
const vendors = ref<Vendor[]>([])
const categories = ref<ExpenseCategory[]>([])
const loading = ref(true)
const loadError = ref<string | null>(null)
const notice = ref<string | null>(null)
const busyId = ref<string | null>(null)
const statusFilter = ref<ExpenseStatus | ''>('')

const form = reactive({
  vendorId: '',
  categoryId: '',
  expenseDate: new Date().toISOString().slice(0, 10),
  description: '',
  amount: '',
  notes: '',
})
const vendorForm = reactive({ name: '', bankName: '' })
const categoryForm = reactive({ name: '' })
const saving = ref(false)

async function load() {
  loading.value = true
  loadError.value = null
  try {
    const [expensesResult, vendorsResult, categoriesResult] =
      await Promise.all([
        financeOpsApi.listExpenses({
          status: statusFilter.value || undefined,
          perPage: 50,
        }),
        financeOpsApi.listVendors({ perPage: 100 }),
        financeOpsApi.listExpenseCategories(),
      ])
    expenses.value = expensesResult.data
    vendors.value = vendorsResult.data
    categories.value = categoriesResult
  } catch (e) {
    loadError.value = formatApiError(e)
  } finally {
    loading.value = false
  }
}

async function createExpense() {
  saving.value = true
  loadError.value = null
  notice.value = null
  try {
    const amountKobo = parseNairaToKobo(form.amount)
    await financeOpsApi.createExpense({
      vendorId: form.vendorId || null,
      categoryId: form.categoryId || null,
      expenseDate: form.expenseDate,
      description: form.description.trim(),
      amountKobo,
      notes: form.notes.trim() || null,
    })
    notice.value = 'Expense saved as a draft. Submit it for owner approval when ready.'
    Object.assign(form, {
      vendorId: '',
      categoryId: '',
      description: '',
      amount: '',
      notes: '',
    })
    await load()
  } catch (e) {
    loadError.value = formatApiError(e)
  } finally {
    saving.value = false
  }
}

async function createVendor() {
  if (!vendorForm.name.trim()) return
  try {
    await financeOpsApi.createVendor({ name: vendorForm.name.trim() })
    vendorForm.name = ''
    notice.value = 'Vendor added.'
    await load()
  } catch (e) {
    loadError.value = formatApiError(e)
  }
}

async function createCategory() {
  if (!categoryForm.name.trim()) return
  try {
    await financeOpsApi.createExpenseCategory({
      name: categoryForm.name.trim(),
    })
    categoryForm.name = ''
    notice.value = 'Expense category added.'
    await load()
  } catch (e) {
    loadError.value = formatApiError(e)
  }
}

async function submit(expense: Expense) {
  busyId.value = expense.id
  loadError.value = null
  try {
    await financeOpsApi.submitExpense(expense.id)
    notice.value = `${expense.expenseNumber} submitted for owner approval.`
    await load()
  } catch (e) {
    loadError.value = formatApiError(e)
  } finally {
    busyId.value = null
  }
}

async function pay(expense: Expense) {
  const method = window.prompt(
    'Payment method (cash, bank_transfer, cheque):',
    'bank_transfer',
  )
  if (!method) return
  const allowed: PaymentMethod[] = [
    'cash',
    'bank_transfer',
    'card',
    'online_gateway',
    'cheque',
    'other',
  ]
  if (!allowed.includes(method as PaymentMethod)) {
    loadError.value = 'Choose cash, bank_transfer, cheque, card, online_gateway or other.'
    return
  }
  busyId.value = expense.id
  loadError.value = null
  try {
    await financeOpsApi.payExpense(expense.id, {
      method: method as PaymentMethod,
    })
    notice.value = `${expense.expenseNumber} paid and posted to the ledger.`
    await load()
  } catch (e) {
    loadError.value = formatApiError(e)
  } finally {
    busyId.value = null
  }
}

onMounted(load)
</script>

<template>
  <div class="space-y-6">
    <VcsPageHeader
      title="Expenses"
      description="Record vendor expenses, submit them for owner approval and pay them. Paying an expense posts its double entry to the ledger."
    >
      <template #actions>
        <VcsButton to="/finance/budgets" variant="secondary">
          Budgets
        </VcsButton>
      </template>
    </VcsPageHeader>

    <p v-if="notice" class="rounded-md bg-success/10 p-3 text-body-sm text-success">
      {{ notice }}
    </p>
    <p v-if="loadError" class="rounded-md bg-danger/10 p-3 text-body-sm text-danger">
      {{ loadError }}
    </p>

    <VcsCard v-if="canManage">
      <h2 class="font-display text-h5 text-brand-primary">Record an expense</h2>
      <form class="mt-4 grid gap-4 md:grid-cols-2 xl:grid-cols-3" @submit.prevent="createExpense">
        <VcsInput v-model="form.description" label="Description" required />
        <VcsInput v-model="form.amount" label="Amount (₦)" placeholder="15000.00" required />
        <VcsInput v-model="form.expenseDate" type="date" label="Expense date" required />
        <VcsSelect
          v-model="form.vendorId"
          label="Vendor"
          :options="[
            { value: '', label: 'No vendor' },
            ...vendors.map((v) => ({ value: v.id, label: v.name })),
          ]"
        />
        <VcsSelect
          v-model="form.categoryId"
          label="Category"
          :options="[
            { value: '', label: 'Uncategorised' },
            ...categories.map((c) => ({ value: c.id, label: c.name })),
          ]"
        />
        <VcsInput v-model="form.notes" label="Notes" />
        <div class="flex items-end">
          <VcsButton type="submit" :loading="saving">Save draft</VcsButton>
        </div>
      </form>

      <div class="mt-6 grid gap-4 border-t border-border pt-4 md:grid-cols-2">
        <form class="flex items-end gap-2" @submit.prevent="createVendor">
          <VcsInput v-model="vendorForm.name" label="New vendor" />
          <VcsButton type="submit" variant="secondary">Add</VcsButton>
        </form>
        <form class="flex items-end gap-2" @submit.prevent="createCategory">
          <VcsInput v-model="categoryForm.name" label="New category" />
          <VcsButton type="submit" variant="secondary">Add</VcsButton>
        </form>
      </div>
    </VcsCard>

    <VcsCard flush>
      <form class="flex flex-wrap items-end gap-3 p-4" @submit.prevent="load">
        <VcsSelect
          v-model="statusFilter"
          label="Status"
          :options="[
            { value: '', label: 'All statuses' },
            ...['draft', 'submitted', 'approved', 'rejected', 'paid', 'void'].map((s) => ({
              value: s,
              label: s,
            })),
          ]"
        />
        <VcsButton type="submit" :loading="loading">Apply</VcsButton>
      </form>
    </VcsCard>

    <VcsCard v-if="loading" flush>
      <div class="p-6"><VcsLoadingState variant="rows" :count="6" label="Loading expenses" /></div>
    </VcsCard>
    <VcsCard v-else-if="expenses.length === 0" flush>
      <VcsEmptyState title="No expenses match these filters." />
    </VcsCard>
    <VcsCard v-else flush>
      <VcsTable>
        <template #caption>Expense register</template>
        <template #header>
          <tr>
            <th scope="col">Expense</th>
            <th scope="col">Vendor / category</th>
            <th scope="col">Date</th>
            <th scope="col" class="text-right">Amount</th>
            <th scope="col">Status</th>
            <th scope="col" class="text-right">Actions</th>
          </tr>
        </template>
        <tr v-for="expense in expenses" :key="expense.id">
          <td>
            <div class="font-medium text-text-primary">{{ expense.expenseNumber }}</div>
            <div class="text-body-sm text-text-secondary">{{ expense.description }}</div>
          </td>
          <td class="text-text-secondary">
            {{ expense.vendorName ?? '—' }} · {{ expense.categoryName ?? 'Uncategorised' }}
          </td>
          <td class="text-text-secondary">{{ expense.expenseDate }}</td>
          <td class="text-right font-medium text-text-primary">{{ formatMoney(expense.amountKobo) }}</td>
          <td><VcsStatusBadge :status="expense.status" /></td>
          <td>
            <div class="flex flex-wrap justify-end gap-2">
              <VcsButton
                v-if="canManage && (expense.status === 'draft' || expense.status === 'rejected')"
                size="sm"
                :loading="busyId === expense.id"
                @click="submit(expense)"
              >
                Submit
              </VcsButton>
              <VcsButton
                v-if="canManage && expense.status === 'approved'"
                size="sm"
                :loading="busyId === expense.id"
                @click="pay(expense)"
              >
                Pay
              </VcsButton>
            </div>
          </td>
        </tr>
      </VcsTable>
    </VcsCard>
  </div>
</template>
