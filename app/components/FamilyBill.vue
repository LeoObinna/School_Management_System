<script setup lang="ts">
/**
 * The combined family bill (Phase 3): one statement listing each child's
 * charges for the term, balances brought forward from earlier terms, what
 * has been paid and what the family owes. Print-friendly.
 */
import { formatMoney } from '~/shared/utils/money'
import type { FamilyStatement, InvoiceKind } from '~/shared/types'

defineProps<{ statement: FamilyStatement; schoolName?: string }>()

const kindLabel: Record<InvoiceKind, string> = {
  term_fees: 'Term fees',
  charge: 'Charge',
  opening_balance: 'Opening balance',
  manual: 'Invoice',
}

function date(value: string | null): string {
  if (!value) return '—'
  const iso = /^\d{4}-\d{2}-\d{2}$/.test(value) ? `${value}T00:00:00Z` : value
  return new Date(iso).toLocaleDateString('en-NG', { day: 'numeric', month: 'short', year: 'numeric' })
}
</script>

<template>
  <article class="family-bill space-y-6 rounded-lg border border-border-default bg-surface p-6 print:border-0 print:p-0">
    <header class="flex flex-wrap items-start justify-between gap-4 border-b border-border-default pb-4">
      <div>
        <p v-if="schoolName" class="text-caption uppercase tracking-wide text-text-muted">{{ schoolName }}</p>
        <h2 class="text-h4 text-text-primary">Family bill · {{ statement.familyName }}</h2>
        <p class="text-body-sm text-text-secondary">
          {{ statement.familyNumber }}
          <span v-if="statement.termName"> · {{ statement.termName }}<span v-if="statement.sessionName">, {{ statement.sessionName }}</span></span>
        </p>
      </div>
      <div class="text-right text-body-sm text-text-secondary">
        <p v-if="statement.billTo.length"><span class="text-text-muted">To:</span> {{ statement.billTo.join(', ') }}</p>
        <p v-if="statement.address">{{ statement.address }}</p>
        <p class="text-text-muted">Prepared {{ date(statement.generatedAt) }}</p>
      </div>
    </header>

    <p v-if="statement.children.length === 0" class="text-body-sm text-text-muted">
      No children are listed on this family yet.
    </p>

    <section
      v-for="child in statement.children"
      :key="child.studentId"
      class="break-inside-avoid space-y-2"
    >
      <div class="flex flex-wrap items-baseline justify-between gap-2">
        <h3 class="text-h6 text-text-primary">
          {{ child.studentName }}
          <span class="text-body-sm font-normal text-text-secondary">· {{ child.admissionNumber }}<span v-if="child.className"> · {{ child.className }}</span></span>
        </h3>
        <p class="text-body-sm font-semibold text-text-primary">Owes {{ formatMoney(child.balanceKobo) }}</p>
      </div>
      <table class="w-full text-body-sm">
        <thead class="text-left text-caption uppercase text-text-muted">
          <tr class="border-b border-border-default">
            <th class="py-1.5 pr-2 font-medium">Item</th>
            <th class="py-1.5 pr-2 text-right font-medium">Amount</th>
          </tr>
        </thead>
        <tbody>
          <tr v-if="child.broughtForwardKobo > 0" class="border-b border-border-default">
            <td class="py-1.5 pr-2">
              Balance brought forward
              <span class="text-text-muted">
                ({{ child.earlierOpen.map((i) => `${i.invoiceNumber}${i.termName ? `, ${i.termName}` : ''}`).join('; ') }})
              </span>
            </td>
            <td class="py-1.5 text-right">{{ formatMoney(child.broughtForwardKobo) }}</td>
          </tr>
          <template v-for="invoice in child.current" :key="invoice.invoiceId">
            <tr v-for="(item, index) in invoice.items" :key="`${invoice.invoiceId}-${index}`" class="border-b border-border-default">
              <td class="py-1.5 pr-2">
                {{ item.description }}<span v-if="item.quantity > 1"> × {{ item.quantity }}</span>
                <span class="text-text-muted"> · {{ kindLabel[invoice.kind] }} {{ invoice.invoiceNumber }}</span>
              </td>
              <td class="py-1.5 text-right">{{ formatMoney(item.lineTotal) }}</td>
            </tr>
            <tr v-if="invoice.discount > 0" class="border-b border-border-default text-success">
              <td class="py-1.5 pr-2">Discount on {{ invoice.invoiceNumber }}</td>
              <td class="py-1.5 text-right">−{{ formatMoney(invoice.discount) }}</td>
            </tr>
          </template>
          <tr v-if="child.currentPaidKobo > 0" class="border-b border-border-default">
            <td class="py-1.5 pr-2">Paid this term</td>
            <td class="py-1.5 text-right">−{{ formatMoney(child.currentPaidKobo) }}</td>
          </tr>
          <tr v-if="child.current.length === 0 && child.broughtForwardKobo === 0">
            <td class="py-1.5 text-text-muted" colspan="2">Nothing billed for this term yet.</td>
          </tr>
        </tbody>
      </table>
    </section>

    <footer class="space-y-1 border-t-2 border-text-primary pt-4 text-body-sm">
      <div class="flex justify-between"><span>Brought forward</span><span>{{ formatMoney(statement.totals.broughtForwardKobo) }}</span></div>
      <div class="flex justify-between"><span>This term’s charges</span><span>{{ formatMoney(statement.totals.currentChargesKobo) }}</span></div>
      <div class="flex justify-between"><span>Paid this term</span><span>−{{ formatMoney(statement.totals.currentPaidKobo) }}</span></div>
      <div class="flex justify-between pt-1 text-h6 text-text-primary">
        <span>Family total due</span><span>{{ formatMoney(statement.totals.balanceKobo) }}</span>
      </div>
      <p v-if="statement.totals.pendingPaymentsKobo > 0" class="text-caption text-text-muted">
        {{ formatMoney(statement.totals.pendingPaymentsKobo) }} in payments is waiting to be confirmed and is not yet deducted.
      </p>
    </footer>
  </article>
</template>
