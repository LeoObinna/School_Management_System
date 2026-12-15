<script setup lang="ts">
import { useAuthStore } from '~/stores/auth'
import { financeOpsApi } from '~/services/finance-ops'
import { formatApiError } from '~/utils/errors'
import { formatMoney, parseNairaToKobo } from '~/shared/utils/money'
import type {
  BankAccount,
  BankImportResult,
  BankStatement,
  ReconciliationSummary,
} from '~/shared/types'

definePageMeta({ layout: 'staff', permissions: ['reconciliation.view'] })

const auth = useAuthStore()
const canManage = computed(() => auth.can('reconciliation.manage'))

const accounts = ref<BankAccount[]>([])
const statements = ref<BankStatement[]>([])
const summary = ref<ReconciliationSummary | null>(null)
const loading = ref(true)
const saving = ref(false)
const loadError = ref<string | null>(null)
const notice = ref<string | null>(null)
const importResult = ref<BankImportResult | null>(null)
const importing = ref(false)

const accountForm = reactive({
  name: '',
  bankName: '',
  accountNumber: '',
})
const statementForm = reactive({
  bankAccountId: '',
  periodStart: new Date().toISOString().slice(0, 8) + '01',
  periodEnd: new Date().toISOString().slice(0, 10),
  openingBalance: '',
  closingBalance: '',
})
const lineForm = reactive({
  lineDate: new Date().toISOString().slice(0, 10),
  description: '',
  amount: '',
  reference: '',
})

async function load() {
  loading.value = true
  loadError.value = null
  try {
    const [accountResult, statementResult] = await Promise.all([
      financeOpsApi.listBankAccounts(),
      financeOpsApi.listBankStatements({ perPage: 50 }),
    ])
    accounts.value = accountResult
    statements.value = statementResult.data
  } catch (e) {
    loadError.value = formatApiError(e)
  } finally {
    loading.value = false
  }
}

async function createAccount() {
  saving.value = true
  loadError.value = null
  try {
    await financeOpsApi.createBankAccount({
      name: accountForm.name.trim(),
      bankName: accountForm.bankName.trim(),
      accountNumber: accountForm.accountNumber.trim(),
    })
    notice.value = 'Bank account added.'
    Object.assign(accountForm, { name: '', bankName: '', accountNumber: '' })
    await load()
  } catch (e) {
    loadError.value = formatApiError(e)
  } finally {
    saving.value = false
  }
}

async function createStatement() {
  saving.value = true
  loadError.value = null
  try {
    const statement = await financeOpsApi.createBankStatement({
      bankAccountId: statementForm.bankAccountId,
      periodStart: statementForm.periodStart,
      periodEnd: statementForm.periodEnd,
      openingBalanceKobo: parseNairaToKobo(statementForm.openingBalance || '0'),
      closingBalanceKobo: parseNairaToKobo(statementForm.closingBalance || '0'),
    })
    notice.value = 'Statement recorded. Add the lines printed on the bank statement.'
    await load()
    await open(statement.id)
  } catch (e) {
    loadError.value = formatApiError(e)
  } finally {
    saving.value = false
  }
}

async function open(statementId: string) {
  loadError.value = null
  importResult.value = null
  try {
    summary.value = await financeOpsApi.getReconciliation(statementId)
  } catch (e) {
    loadError.value = formatApiError(e)
  }
}

async function importCsv(event: Event) {
  const input = event.target as HTMLInputElement
  const file = input.files?.[0]
  if (!file || !summary.value) return
  importing.value = true
  loadError.value = null
  importResult.value = null
  try {
    const csv = await file.text()
    importResult.value = await financeOpsApi.importBankStatement(
      summary.value.statementId,
      csv,
    )
    notice.value = 'Statement imported.'
    await open(summary.value.statementId)
  } catch (e) {
    loadError.value = formatApiError(e)
  } finally {
    importing.value = false
    input.value = ''
  }
}

async function addLine() {
  if (!summary.value) return
  saving.value = true
  loadError.value = null
  try {
    const amountKobo = parseNairaToKobo(lineForm.amount)
    await financeOpsApi.addBankLine(summary.value.statementId, {
      lineDate: lineForm.lineDate,
      description: lineForm.description.trim(),
      // Negative amounts are money out of the bank account.
      amountKobo,
      reference: lineForm.reference.trim() || null,
    })
    Object.assign(lineForm, { description: '', amount: '', reference: '' })
    await open(summary.value.statementId)
  } catch (e) {
    loadError.value = formatApiError(e)
  } finally {
    saving.value = false
  }
}

async function matchPayment(lineId: string) {
  const paymentId = window.prompt('Payment id (verified payments only):')
  if (!paymentId) return
  loadError.value = null
  try {
    summary.value = await financeOpsApi.matchBankLine(lineId, {
      paymentId: paymentId.trim(),
    })
    notice.value = 'Statement line matched to the payment.'
  } catch (e) {
    loadError.value = formatApiError(e)
  }
}

async function matchExpense(lineId: string) {
  const expenseId = window.prompt('Expense id (paid expenses only):')
  if (!expenseId) return
  loadError.value = null
  try {
    summary.value = await financeOpsApi.matchBankLine(lineId, {
      expenseId: expenseId.trim(),
    })
    notice.value = 'Statement line matched to the expense.'
  } catch (e) {
    loadError.value = formatApiError(e)
  }
}

async function unmatch(lineId: string) {
  if (!summary.value) return
  loadError.value = null
  try {
    summary.value = await financeOpsApi.unmatchBankLine(lineId)
  } catch (e) {
    loadError.value = formatApiError(e)
  }
}

async function close() {
  if (!summary.value) return
  loadError.value = null
  try {
    summary.value = await financeOpsApi.closeBankStatement(
      summary.value.statementId,
    )
    notice.value = 'Period closed and locked.'
    await load()
  } catch (e) {
    loadError.value = formatApiError(e)
  }
}

onMounted(load)
</script>

<template>
  <div class="space-y-6">
    <VcsPageHeader
      title="Bank reconciliation"
      description="Record statement lines manually and match each one to a verified payment or a paid expense. A period can only be closed once the matched movements agree with the bank's closing balance."
    />

    <p v-if="notice" class="rounded-md bg-success/10 p-3 text-body-sm text-success">{{ notice }}</p>
    <p v-if="loadError" class="rounded-md bg-danger/10 p-3 text-body-sm text-danger">{{ loadError }}</p>

    <VcsCard v-if="canManage">
      <h2 class="font-display text-h5 text-brand-primary">Bank accounts and statements</h2>
      <form class="mt-4 grid gap-3 md:grid-cols-4" @submit.prevent="createAccount">
        <VcsInput v-model="accountForm.name" label="Account name" required />
        <VcsInput v-model="accountForm.bankName" label="Bank" required />
        <VcsInput v-model="accountForm.accountNumber" label="Account number" required />
        <div class="flex items-end">
          <VcsButton type="submit" :loading="saving">Add account</VcsButton>
        </div>
      </form>

      <form class="mt-6 grid gap-3 border-t border-border pt-4 md:grid-cols-3 xl:grid-cols-6" @submit.prevent="createStatement">
        <VcsSelect
          v-model="statementForm.bankAccountId"
          label="Bank account"
          required
          :options="[
            { value: '', label: 'Select an account' },
            ...accounts.map((a) => ({ value: a.id, label: `${a.name} — ${a.accountNumber}` })),
          ]"
        />
        <VcsInput v-model="statementForm.periodStart" type="date" label="Period start" required />
        <VcsInput v-model="statementForm.periodEnd" type="date" label="Period end" required />
        <VcsInput v-model="statementForm.openingBalance" label="Opening (₦)" required />
        <VcsInput v-model="statementForm.closingBalance" label="Closing (₦)" required />
        <div class="flex items-end">
          <VcsButton type="submit" :loading="saving">Record statement</VcsButton>
        </div>
      </form>
    </VcsCard>

    <VcsCard v-if="loading" flush>
      <div class="p-6"><VcsLoadingState variant="rows" :count="4" label="Loading statements" /></div>
    </VcsCard>
    <VcsCard v-else-if="statements.length === 0" flush>
      <VcsEmptyState title="No bank statements recorded yet." />
    </VcsCard>
    <VcsCard v-else flush>
      <VcsTable>
        <template #caption>Statements</template>
        <template #header>
          <tr>
            <th scope="col">Account</th>
            <th scope="col">Period</th>
            <th scope="col" class="text-right">Opening</th>
            <th scope="col" class="text-right">Closing</th>
            <th scope="col">Status</th>
            <th scope="col" class="text-right">Actions</th>
          </tr>
        </template>
        <tr v-for="statement in statements" :key="statement.id">
          <td class="font-medium text-text-primary">{{ statement.bankAccountName }}</td>
          <td class="text-text-secondary">{{ statement.periodStart }} – {{ statement.periodEnd }}</td>
          <td class="text-right">{{ formatMoney(statement.openingBalanceKobo) }}</td>
          <td class="text-right">{{ formatMoney(statement.closingBalanceKobo) }}</td>
          <td><VcsStatusBadge :status="statement.status" /></td>
          <td class="text-right">
            <VcsButton size="sm" variant="secondary" @click="open(statement.id)">
              Reconcile
            </VcsButton>
          </td>
        </tr>
      </VcsTable>
    </VcsCard>

    <template v-if="summary">
      <VcsCard>
        <h2 class="font-display text-h5 text-brand-primary">Reconciliation worksheet</h2>
        <div class="mt-3 grid gap-4 sm:grid-cols-4">
          <VcsStatCard label="Opening" :value="formatMoney(summary.openingBalanceKobo)" />
          <VcsStatCard label="Matched in" :value="formatMoney(summary.matchedInKobo)" />
          <VcsStatCard label="Matched out" :value="formatMoney(summary.matchedOutKobo)" />
          <VcsStatCard
            label="Difference"
            :value="formatMoney(summary.differenceKobo)"
            :hint="summary.reconciled ? 'Reconciled' : `${summary.unmatchedCount} unmatched line(s)`"
          />
        </div>
        <div class="mt-4 flex flex-wrap gap-2">
          <VcsButton
            v-if="canManage && summary.status === 'open'"
            :disabled="!summary.reconciled"
            @click="close"
          >
            Close period
          </VcsButton>
          <VcsButton v-else-if="summary.status === 'closed'" variant="secondary" disabled>
            Period locked
          </VcsButton>
        </div>
      </VcsCard>

      <VcsCard v-if="canManage && summary.status === 'open'">
        <h3 class="font-display text-h6 text-brand-primary">Import bank CSV</h3>
        <p class="mt-1 text-body-sm text-text-secondary">
          Upload the statement export from your bank. Duplicate lines are skipped and
          unambiguous matches to verified payments or paid expenses are applied automatically.
        </p>
        <div class="mt-3 flex flex-wrap items-center gap-3">
          <label class="inline-flex cursor-pointer items-center rounded-md border border-border px-3 py-2 text-body-sm text-text-primary hover:bg-surface-muted">
            <span>{{ importing ? 'Importing…' : 'Choose CSV file' }}</span>
            <input
              type="file"
              accept=".csv,text/csv"
              class="sr-only"
              :disabled="importing"
              @change="importCsv"
            >
          </label>
        </div>
        <dl v-if="importResult" class="mt-4 grid gap-3 sm:grid-cols-5">
          <div><dt class="text-body-sm text-text-muted">Parsed</dt><dd class="font-medium">{{ importResult.parsed }}</dd></div>
          <div><dt class="text-body-sm text-text-muted">Imported</dt><dd class="font-medium">{{ importResult.imported }}</dd></div>
          <div><dt class="text-body-sm text-text-muted">Duplicates skipped</dt><dd class="font-medium">{{ importResult.skippedDuplicates }}</dd></div>
          <div><dt class="text-body-sm text-text-muted">Auto-matched</dt><dd class="font-medium">{{ importResult.autoMatched }}</dd></div>
          <div><dt class="text-body-sm text-text-muted">Needs review</dt><dd class="font-medium">{{ importResult.unmatched }}</dd></div>
        </dl>
      </VcsCard>

      <VcsCard v-if="canManage && summary.status === 'open'">
        <h3 class="font-display text-h6 text-brand-primary">Add statement line</h3>
        <form class="mt-3 grid gap-3 md:grid-cols-5" @submit.prevent="addLine">
          <VcsInput v-model="lineForm.lineDate" type="date" label="Line date" required />
          <VcsInput v-model="lineForm.description" label="Description" required />
          <VcsInput v-model="lineForm.amount" label="Amount (₦, negative = out)" required />
          <VcsInput v-model="lineForm.reference" label="Reference" />
          <div class="flex items-end">
            <VcsButton type="submit" :loading="saving">Add line</VcsButton>
          </div>
        </form>
      </VcsCard>

      <VcsCard flush>
        <VcsTable>
          <template #caption>Statement lines</template>
          <template #header>
            <tr>
              <th scope="col">Date</th>
              <th scope="col">Description</th>
              <th scope="col" class="text-right">Amount</th>
              <th scope="col">Status</th>
              <th scope="col" class="text-right">Actions</th>
            </tr>
          </template>
          <tr v-for="line in summary.lines" :key="line.id">
            <td class="text-text-secondary">{{ line.lineDate }}</td>
            <td>
              <div class="text-text-primary">{{ line.description }}</div>
              <div v-if="line.reference" class="text-body-sm text-text-muted">{{ line.reference }}</div>
            </td>
            <td class="text-right font-medium">{{ formatMoney(line.amountKobo) }}</td>
            <td><VcsStatusBadge :status="line.status" /></td>
            <td>
              <div class="flex flex-wrap justify-end gap-2">
                <template v-if="canManage && summary.status === 'open'">
                  <VcsButton
                    v-if="line.status !== 'matched' && line.amountKobo > 0"
                    size="sm"
                    @click="matchPayment(line.id)"
                  >
                    Match payment
                  </VcsButton>
                  <VcsButton
                    v-if="line.status !== 'matched' && line.amountKobo < 0"
                    size="sm"
                    @click="matchExpense(line.id)"
                  >
                    Match expense
                  </VcsButton>
                  <VcsButton
                    v-if="line.status === 'matched'"
                    size="sm"
                    variant="secondary"
                    @click="unmatch(line.id)"
                  >
                    Unmatch
                  </VcsButton>
                </template>
              </div>
            </td>
          </tr>
        </VcsTable>
      </VcsCard>
    </template>
  </div>
</template>
