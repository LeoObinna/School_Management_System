<script setup lang="ts">
/**
 * Parent portal — fees & payments (Phase 16B). Reuses the Phase 15
 * BillingPanel (Paystack checkout, QR, bank details, receipts); the
 * child switcher is built into the panel.
 *
 * Phase 3 adds the combined family bill on top: every child the guardian
 * may see the finances of, this term's charges and balances brought
 * forward. Hidden when the children are not grouped into a family.
 */
import { billingApi } from '~/services/billing'
import { formatMoney } from '~/shared/utils/money'
import type { FamilyStatement } from '~/shared/types'

definePageMeta({ layout: 'portal', permissions: ['invoices.view'] })

const { settings } = useSchoolSettings()
const statement = ref<FamilyStatement | null>(null)
const showBill = ref(false)

function printBill() {
  window.print()
}

onMounted(async () => {
  try {
    statement.value = await billingApi.myFamilyBill()
  } catch {
    // No family yet (404) or no finance access: the per-child panel below
    // still works, so the bill is simply left out.
    statement.value = null
  }
})
</script>

<template>
  <div class="-mx-4 -my-8">
    <section
      v-if="statement && statement.children.length > 0"
      class="mx-auto max-w-5xl px-4 pt-8"
    >
      <div class="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-border-default bg-surface p-4">
        <div>
          <p class="text-body-sm text-text-secondary">
            {{ statement.isFamily ? 'Family bill' : 'Termly bill' }}<span v-if="statement.termName"> · {{ statement.termName }}</span>
          </p>
          <p class="text-h5 text-text-primary">
            {{ statement.children.length }} {{ statement.children.length === 1 ? 'child' : 'children' }} ·
            {{ statement.isFamily ? 'family total due' : 'total due' }} {{ formatMoney(statement.totals.balanceKobo) }}
          </p>
        </div>
        <div class="flex gap-2" data-print-hide>
          <VcsButton variant="secondary" @click="showBill = !showBill">
            {{ showBill ? 'Hide bill' : 'View bill' }}
          </VcsButton>
          <VcsButton v-if="showBill" variant="secondary" @click="printBill">Print</VcsButton>
        </div>
      </div>
      <div v-if="showBill" class="mt-4">
        <FamilyBill :statement="statement" :school-name="settings.name" />
      </div>
    </section>
    <div :data-print-hide="showBill ? '' : undefined">
      <BillingPanel />
    </div>
  </div>
</template>
