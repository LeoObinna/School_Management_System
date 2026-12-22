<script setup lang="ts">
/**
 * The unified family bill (Phase 3b): one sheet laid out like the
 * school's paper bill. Rows are the fee heads under Termly / Annual /
 * One-off / Others, with a ₦ | K pair of columns per child and for the
 * family. Below come discounts, balances brought forward, payments and
 * the grand total. On a phone the same figures stack child by child.
 */
import { formatMoney } from '~/shared/utils/money'
import type { FamilyStatement } from '~/shared/types'

const props = defineProps<{ statement: FamilyStatement; schoolName?: string }>()

const children = computed(() => props.statement.children)
const many = computed(() => children.value.length > 3)
const showFamily = computed(() => children.value.length > 1)
// A one-child household is not a family: no family number or wording.
const isFamily = computed(() => props.statement.isFamily)
const billName = computed(() =>
  isFamily.value || children.value.length !== 1
    ? props.statement.familyName
    : children.value[0]!.studentName,
)
const columnCount = computed(() => 1 + children.value.length * 2 + (showFamily.value ? 2 : 0))

/** Splits kobo into the paper bill's ₦ and K columns. */
function naira(kobo: number | undefined): string {
  if (!kobo) return ''
  const sign = kobo < 0 ? '−' : ''
  return sign + Math.floor(Math.abs(kobo) / 100).toLocaleString('en-NG')
}
function k(kobo: number | undefined): string {
  if (!kobo) return ''
  return String(Math.abs(kobo) % 100).padStart(2, '0')
}

interface SummaryRow {
  label: string
  values: number[]
  total: number
  strong?: boolean
}

const summary = computed<SummaryRow[]>(() => {
  const c = children.value
  const t = props.statement.totals
  const rows: SummaryRow[] = [
    { label: 'Total for this term', values: c.map((x) => x.currentChargesKobo), total: t.currentChargesKobo },
  ]
  if (t.currentDiscountKobo > 0) {
    rows.push({
      label: 'Less discount (tuition)',
      values: c.map((x) => -x.currentDiscountKobo),
      total: -t.currentDiscountKobo,
    })
  }
  if (t.broughtForwardKobo > 0) {
    rows.push({
      label: 'Balance brought forward',
      values: c.map((x) => x.broughtForwardKobo),
      total: t.broughtForwardKobo,
    })
  }
  if (t.currentPaidKobo > 0) {
    rows.push({
      label: 'Less paid this term',
      values: c.map((x) => -x.currentPaidKobo),
      total: -t.currentPaidKobo,
    })
  }
  rows.push({
    label: 'Grand total due',
    values: c.map((x) => x.balanceKobo),
    total: t.balanceKobo,
    strong: true,
  })
  return rows
})

function date(value: string | null): string {
  if (!value) return '—'
  const iso = /^\d{4}-\d{2}-\d{2}$/.test(value) ? `${value}T00:00:00Z` : value
  return new Date(iso).toLocaleDateString('en-NG', { day: 'numeric', month: 'short', year: 'numeric' })
}

const earlierInvoices = computed(() =>
  children.value.flatMap((c) =>
    c.earlierOpen.map((i) => ({
      key: i.invoiceId,
      child: c.studentName.split(' ')[0],
      label: `${i.invoiceNumber}${i.termName ? `, ${i.termName}` : ''}`,
      balance: i.balance,
    })),
  ),
)
</script>

<template>
  <article
    class="family-bill space-y-5 rounded-lg border border-border-default bg-surface p-6 print:border-0 print:p-0"
    :class="{ 'family-bill--landscape': many }"
  >
    <header class="flex flex-wrap items-start justify-between gap-4 border-b border-border-default pb-4">
      <div>
        <p v-if="schoolName" class="text-caption uppercase tracking-wide text-text-muted">{{ schoolName }}</p>
        <h2 class="text-h4 text-text-primary">Termly payment · {{ billName }}</h2>
        <p class="text-body-sm text-text-secondary">
          <template v-if="isFamily">{{ statement.familyNumber }}<span v-if="statement.termName"> · </span></template>
          <span v-if="statement.termName">{{ statement.termName }}<span v-if="statement.sessionName">, {{ statement.sessionName }}</span></span>
        </p>
      </div>
      <div class="text-right text-body-sm text-text-secondary">
        <p v-if="statement.billTo.length"><span class="text-text-muted">To:</span> {{ statement.billTo.join(', ') }}</p>
        <p v-if="statement.address">{{ statement.address }}</p>
        <p class="text-text-muted">Prepared {{ date(statement.generatedAt) }}</p>
      </div>
    </header>

    <p v-if="children.length === 0" class="text-body-sm text-text-muted">
      No pupils are on this bill yet.
    </p>

    <template v-else>
      <!-- One sheet: rows = bill items, columns = children (tablet, desktop, print) -->
      <div class="hidden overflow-x-auto md:block print:block">
        <table class="bill-grid w-full border-collapse text-body-sm">
          <thead>
            <tr class="align-bottom">
              <th class="py-2 pr-3 text-left font-semibold text-text-primary" rowspan="2">Item</th>
              <th
                v-for="child in children"
                :key="child.studentId"
                class="px-2 pt-2 text-center font-semibold text-text-primary"
                colspan="2"
              >
                {{ child.studentName }}
                <span class="block text-caption font-normal text-text-muted">{{ child.className || child.admissionNumber }}</span>
              </th>
              <th v-if="showFamily" class="px-2 pt-2 text-center font-semibold text-text-primary" colspan="2">Family</th>
            </tr>
            <tr class="border-b-2 border-text-primary text-caption text-text-muted">
              <template v-for="child in children" :key="`h-${child.studentId}`">
                <th class="w-20 pl-2 text-right font-medium">₦</th>
                <th class="w-8 pr-2 text-right font-medium">K</th>
              </template>
              <template v-if="showFamily">
                <th class="w-20 pl-2 text-right font-medium">₦</th>
                <th class="w-8 pr-2 text-right font-medium">K</th>
              </template>
            </tr>
          </thead>
          <tbody v-for="section in statement.grid" :key="section.section">
            <tr>
              <th
                class="pb-1 pt-4 text-left text-caption font-semibold uppercase tracking-wide text-text-primary"
                :colspan="columnCount"
              >
                {{ section.label }}
              </th>
            </tr>
            <tr v-for="row in section.rows" :key="row.key" class="border-b border-border-default">
              <td class="py-1.5 pr-3 text-text-primary">{{ row.label }}</td>
              <template v-for="child in children" :key="`${row.key}-${child.studentId}`">
                <td class="pl-2 text-right tabular-nums">{{ naira(row.amounts[child.studentId]) }}</td>
                <td class="pr-2 text-right tabular-nums text-text-secondary">{{ k(row.amounts[child.studentId]) }}</td>
              </template>
              <template v-if="showFamily">
                <td class="pl-2 text-right font-medium tabular-nums">{{ naira(row.totalKobo) }}</td>
                <td class="pr-2 text-right tabular-nums text-text-secondary">{{ k(row.totalKobo) }}</td>
              </template>
            </tr>
          </tbody>
          <tbody v-if="statement.grid.length === 0">
            <tr>
              <td class="py-3 text-text-muted" :colspan="columnCount">Nothing billed for this term yet.</td>
            </tr>
          </tbody>
          <tfoot>
            <tr
              v-for="(row, index) in summary"
              :key="row.label"
              :class="
                row.strong || index === 0
                  ? 'border-t-2 border-text-primary'
                  : 'border-t border-border-default'
              "
            >
              <th
                class="py-1.5 pr-3 text-left"
                :class="row.strong ? 'text-h6 font-semibold text-text-primary' : 'font-medium text-text-secondary'"
              >
                {{ row.label }}
              </th>
              <template v-for="(value, i) in row.values" :key="`${row.label}-${i}`">
                <td class="pl-2 text-right tabular-nums" :class="{ 'font-semibold text-text-primary': row.strong }">
                  {{ naira(value) || (row.strong ? '0' : '') }}
                </td>
                <td class="pr-2 text-right tabular-nums text-text-secondary">{{ k(value) || (row.strong ? '00' : '') }}</td>
              </template>
              <template v-if="showFamily">
                <td class="pl-2 text-right font-semibold tabular-nums" :class="{ 'text-text-primary': row.strong }">
                  {{ naira(row.total) || (row.strong ? '0' : '') }}
                </td>
                <td class="pr-2 text-right tabular-nums text-text-secondary">{{ k(row.total) || (row.strong ? '00' : '') }}</td>
              </template>
            </tr>
          </tfoot>
        </table>
      </div>

      <!-- Phone: the same figures, child by child -->
      <div class="space-y-5 md:hidden print:hidden">
        <section v-for="child in children" :key="`m-${child.studentId}`" class="space-y-2">
          <div class="flex items-baseline justify-between gap-2">
            <h3 class="text-h6 text-text-primary">{{ child.studentName }}</h3>
            <span class="text-caption text-text-muted">{{ child.className || child.admissionNumber }}</span>
          </div>
          <template v-for="section in statement.grid" :key="`m-${child.studentId}-${section.section}`">
            <template v-if="section.rows.some((r) => r.amounts[child.studentId])">
              <p class="pt-1 text-caption font-semibold uppercase tracking-wide text-text-muted">{{ section.label }}</p>
              <div
                v-for="row in section.rows.filter((r) => r.amounts[child.studentId])"
                :key="`m-${child.studentId}-${row.key}`"
                class="flex justify-between gap-3 border-b border-border-default py-1 text-body-sm"
              >
                <span>{{ row.label }}</span>
                <span class="tabular-nums">{{ formatMoney(row.amounts[child.studentId]) }}</span>
              </div>
            </template>
          </template>
          <div class="space-y-0.5 pt-1 text-body-sm">
            <div v-if="child.currentDiscountKobo" class="flex justify-between text-success">
              <span>Discount (tuition)</span><span>−{{ formatMoney(child.currentDiscountKobo) }}</span>
            </div>
            <div v-if="child.broughtForwardKobo" class="flex justify-between">
              <span>Brought forward</span><span>{{ formatMoney(child.broughtForwardKobo) }}</span>
            </div>
            <div v-if="child.currentPaidKobo" class="flex justify-between">
              <span>Paid this term</span><span>−{{ formatMoney(child.currentPaidKobo) }}</span>
            </div>
            <div class="flex justify-between font-semibold text-text-primary">
              <span>Owes</span><span>{{ formatMoney(child.balanceKobo) }}</span>
            </div>
          </div>
        </section>
        <div class="flex justify-between border-t-2 border-text-primary pt-3 text-h6 text-text-primary">
          <span>{{ isFamily ? 'Family total due' : 'Total due' }}</span><span>{{ formatMoney(statement.totals.balanceKobo) }}</span>
        </div>
      </div>

      <div class="space-y-1 text-caption text-text-muted">
        <p v-if="earlierInvoices.length">
          Brought forward from:
          <span v-for="(e, i) in earlierInvoices" :key="e.key">{{ i ? '; ' : '' }}{{ e.child }} {{ e.label }} ({{ formatMoney(e.balance) }})</span>
        </p>
        <p v-if="statement.totals.pendingPaymentsKobo > 0">
          {{ formatMoney(statement.totals.pendingPaymentsKobo) }} in payments is waiting to be confirmed and is not yet deducted.
        </p>
      </div>
    </template>
  </article>
</template>

<style>
@media print {
  @page {
    size: A4 portrait;
    margin: 12mm;
  }
  @page bill-landscape {
    size: A4 landscape;
    margin: 10mm;
  }
  .family-bill--landscape {
    page: bill-landscape;
  }
  .family-bill .bill-grid {
    font-size: 10pt;
  }
}
</style>
