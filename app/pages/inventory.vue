<script setup lang="ts">
import { useAuthStore } from '~/stores/auth'
import { inventoryApi } from '~/services/inventory'
import { formatApiError } from '~/utils/errors'
import type {
  InventoryItemListItem,
  InventoryItemType,
  InventoryCondition,
  InventoryStatus,
} from '~/shared/types'

definePageMeta({ layout: 'staff', permissions: ['inventory.view'] })

const auth = useAuthStore()
const canManage = computed(() => auth.can('inventory.manage'))

// ---------------------------------------------------------------------------
// List + filters + pagination
// ---------------------------------------------------------------------------

const loading = ref(false)
const loadError = ref<string | null>(null)
const items = ref<InventoryItemListItem[]>([])
const total = ref(0)
const page = ref(1)
const perPage = 20
const lastPage = computed(() =>
  Math.max(1, Math.ceil(total.value / perPage)),
)

const filters = reactive({
  search: '',
  itemType: '' as '' | InventoryItemType,
  status: '' as '' | InventoryStatus,
  condition: '' as '' | InventoryCondition,
})

async function loadItems() {
  loading.value = true
  loadError.value = null
  try {
    const result = await inventoryApi.list({
      page: page.value,
      perPage,
      search: filters.search || undefined,
      itemType: filters.itemType || undefined,
      status: filters.status || undefined,
      condition: filters.condition || undefined,
    })
    items.value = result.data
    total.value = result.meta.total
  } catch (e) {
    loadError.value = formatApiError(e)
  } finally {
    loading.value = false
  }
}

function applyFilters() {
  page.value = 1
  void loadItems()
}

onMounted(() => {
  void loadItems()
})

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

const TYPE_LABELS: Record<InventoryItemType, string> = {
  book: 'Book',
  equipment: 'Equipment',
}

const CONDITION_LABELS: Record<InventoryCondition, string> = {
  new: 'New',
  good: 'Good',
  fair: 'Fair',
  poor: 'Poor',
  damaged: 'Damaged',
}

function stockState(item: InventoryItemListItem): {
  label: string
} {
  if (item.status === 'retired') {
    return { label: 'Retired' }
  }
  if (item.availableQuantity <= 0) {
    return { label: 'Out of stock' }
  }
  if (item.availableQuantity < Math.ceil(item.quantity * 0.25)) {
    return { label: 'Low stock' }
  }
  return { label: 'In stock' }
}

// ---------------------------------------------------------------------------
// Create / edit modal
// ---------------------------------------------------------------------------

const formOpen = ref(false)
const saving = ref(false)
const formError = ref<string | null>(null)
const editingId = ref<string | null>(null)

const form = reactive({
  name: '',
  itemType: 'book' as InventoryItemType,
  category: '',
  identifier: '',
  quantity: '1',
  availableQuantity: '1',
  location: '',
  condition: 'good' as InventoryCondition,
  status: 'active' as InventoryStatus,
  notes: '',
})

function resetForm() {
  Object.assign(form, {
    name: '',
    itemType: 'book',
    category: '',
    identifier: '',
    quantity: '1',
    availableQuantity: '1',
    location: '',
    condition: 'good',
    status: 'active',
    notes: '',
  })
  formError.value = null
}

function openCreate() {
  editingId.value = null
  resetForm()
  formOpen.value = true
}

function openEdit(item: InventoryItemListItem) {
  editingId.value = item.id
  Object.assign(form, {
    name: item.name,
    itemType: item.itemType,
    category: item.category ?? '',
    identifier: item.identifier ?? '',
    quantity: String(item.quantity),
    availableQuantity: String(item.availableQuantity),
    location: item.location ?? '',
    condition: item.condition,
    status: item.status,
    notes: item.notes ?? '',
  })
  formError.value = null
  formOpen.value = true
}

async function submitForm() {
  if (!form.name.trim()) {
    formError.value = 'Name is required.'
    return
  }
  if (Number(form.quantity) < 1) {
    formError.value = 'Quantity must be at least 1.'
    return
  }
  if (
    Number(form.availableQuantity) < 0 ||
    Number(form.availableQuantity) > Number(form.quantity)
  ) {
    formError.value = 'Available quantity must be between 0 and total quantity.'
    return
  }
  saving.value = true
  formError.value = null
  try {
    const body = {
      name: form.name,
      itemType: form.itemType,
      category: form.category || null,
      identifier: form.identifier || null,
      quantity: Number(form.quantity),
      availableQuantity: Number(form.availableQuantity),
      location: form.location || null,
      condition: form.condition,
      status: form.status,
      notes: form.notes || null,
    }
    if (editingId.value) {
      await inventoryApi.update(editingId.value, body)
    } else {
      await inventoryApi.create(body)
    }
    formOpen.value = false
    await loadItems()
  } catch (e) {
    formError.value = formatApiError(e)
  } finally {
    saving.value = false
  }
}

// ---------------------------------------------------------------------------
// Delete
// ---------------------------------------------------------------------------

async function removeItem(item: InventoryItemListItem) {
  if (
    !window.confirm(
      `Delete inventory item "${item.name}"? This cannot be undone.`,
    )
  ) {
    return
  }
  try {
    await inventoryApi.remove(item.id)
    await loadItems()
  } catch (e) {
    loadError.value = formatApiError(e)
  }
}
</script>

<template>
  <div class="space-y-6">
    <VcsPageHeader title="Inventory" description="Books and equipment stock ledger">
      <template v-if="canManage" #actions>
        <VcsButton @click="openCreate">Add item</VcsButton>
      </template>
    </VcsPageHeader>

    <!-- Filters -->
    <div class="flex flex-wrap items-end gap-3">
      <VcsInput
        v-model="filters.search"
        label="Search"
        type="search"
        placeholder="Search name, identifier or category…"
        class="flex-1"
        @keydown.enter="applyFilters"
      />
      <VcsSelect
        v-model="filters.itemType"
        label="Type"
        :options="[
          { label: 'All types', value: '' },
          { label: 'Books', value: 'book' },
          { label: 'Equipment', value: 'equipment' },
        ]"
        @change="applyFilters"
      />
      <VcsSelect
        v-model="filters.condition"
        label="Condition"
        :options="[
          { label: 'Any condition', value: '' },
          { label: 'New', value: 'new' },
          { label: 'Good', value: 'good' },
          { label: 'Fair', value: 'fair' },
          { label: 'Poor', value: 'poor' },
          { label: 'Damaged', value: 'damaged' },
        ]"
        @change="applyFilters"
      />
      <VcsSelect
        v-model="filters.status"
        label="Status"
        :options="[
          { label: 'Any status', value: '' },
          { label: 'Active', value: 'active' },
          { label: 'Retired', value: 'retired' },
        ]"
        @change="applyFilters"
      />
      <VcsButton variant="secondary" @click="applyFilters">Search</VcsButton>
    </div>

    <p v-if="loadError" class="rounded-md bg-danger/10 p-3 text-body-sm text-danger">
      {{ loadError }}
    </p>

    <!-- Table -->
    <VcsCard v-if="loading" flush>
      <div class="p-6">
        <VcsLoadingState variant="rows" :count="3" label="Loading inventory" />
      </div>
    </VcsCard>
    <VcsCard v-else-if="items.length === 0" flush>
      <VcsEmptyState title="No inventory items found.">
        <template v-if="canManage" #action>
          <VcsButton @click="openCreate">Add the first item</VcsButton>
        </template>
      </VcsEmptyState>
    </VcsCard>
    <VcsTable v-else>
      <template #caption>Inventory</template>
      <template #header>
        <tr>
          <th scope="col">Item</th>
          <th scope="col">Type</th>
          <th scope="col">Identifier</th>
          <th scope="col" class="text-right">Qty</th>
          <th scope="col" class="text-right">Available</th>
          <th scope="col">Location</th>
          <th scope="col">Condition</th>
          <th scope="col">Status</th>
          <th v-if="canManage" scope="col" class="text-right">Actions</th>
        </tr>
      </template>
      <tr v-for="item in items" :key="item.id">
        <td>
          <p class="font-medium text-text-primary">{{ item.name }}</p>
          <p v-if="item.category" class="text-caption text-text-muted">
            {{ item.category }}
          </p>
        </td>
        <td class="text-text-secondary">{{ TYPE_LABELS[item.itemType] }}</td>
        <td class="text-text-secondary">{{ item.identifier ?? '—' }}</td>
        <td class="text-right tabular-nums text-text-secondary">{{ item.quantity }}</td>
        <td class="text-right tabular-nums text-text-secondary">
          {{ item.availableQuantity }}
        </td>
        <td class="text-text-secondary">{{ item.location ?? '—' }}</td>
        <td class="text-text-secondary">{{ CONDITION_LABELS[item.condition] }}</td>
        <td>
          <VcsStatusBadge :status="stockState(item).label" />
        </td>
        <td v-if="canManage" class="text-right">
          <div class="flex flex-wrap justify-end gap-2">
            <VcsButton size="sm" variant="ghost" @click="openEdit(item)">Edit</VcsButton>
            <VcsButton size="sm" variant="danger" @click="removeItem(item)">
              Delete
            </VcsButton>
          </div>
        </td>
      </tr>
    </VcsTable>

    <!-- Pagination -->
    <div class="flex flex-wrap items-center justify-between gap-3 text-body-sm text-text-secondary">
      <span>{{ total }} item(s) · page {{ page }} of {{ lastPage }}</span>
      <div class="flex gap-2">
        <VcsButton
          size="sm"
          variant="secondary"
          :disabled="page <= 1"
          @click="page--; void loadItems()"
        >
          Previous
        </VcsButton>
        <VcsButton
          size="sm"
          variant="secondary"
          :disabled="page >= lastPage"
          @click="page++; void loadItems()"
        >
          Next
        </VcsButton>
      </div>
    </div>

    <!-- Create / edit modal -->
    <VcsModal
      :open="formOpen"
      :title="editingId ? 'Edit inventory item' : 'Add inventory item'"
      size="lg"
      @close="formOpen = false"
    >
      <form class="space-y-4" @submit.prevent="submitForm">
        <p v-if="formError" class="rounded-md bg-danger/10 p-3 text-body-sm text-danger">
          {{ formError }}
        </p>

        <VcsInput v-model="form.name" label="Name" required maxlength="255" />

        <div class="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <VcsSelect
            v-model="form.itemType"
            label="Type"
            :options="[
              { label: 'Book', value: 'book' },
              { label: 'Equipment', value: 'equipment' },
            ]"
          />
          <VcsInput
            v-model="form.category"
            label="Category"
            maxlength="100"
            placeholder="e.g. Textbook, ICT, Science"
          />
        </div>

        <div class="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <VcsInput
            v-model="form.identifier"
            label="Identifier (ISBN / asset tag)"
            maxlength="100"
          />
          <VcsInput
            v-model="form.location"
            label="Location"
            maxlength="255"
            placeholder="e.g. Library Shelf A2, Science Lab"
          />
        </div>

        <div class="grid grid-cols-2 gap-4 sm:grid-cols-4">
          <VcsInput
            v-model="form.quantity"
            label="Total qty"
            type="number"
            min="1"
            required
          />
          <VcsInput
            v-model="form.availableQuantity"
            label="Available qty"
            type="number"
            min="0"
          />
          <VcsSelect
            v-model="form.condition"
            label="Condition"
            :options="[
              { label: 'New', value: 'new' },
              { label: 'Good', value: 'good' },
              { label: 'Fair', value: 'fair' },
              { label: 'Poor', value: 'poor' },
              { label: 'Damaged', value: 'damaged' },
            ]"
          />
          <VcsSelect
            v-model="form.status"
            label="Status"
            :options="[
              { label: 'Active', value: 'active' },
              { label: 'Retired', value: 'retired' },
            ]"
          />
        </div>

        <label class="block space-y-1.5">
          <span class="block text-body-sm font-semibold text-text-primary">Notes</span>
          <textarea
            v-model="form.notes"
            rows="2"
            maxlength="2000"
            class="w-full rounded-md border border-border-strong bg-surface px-3.5 py-3 text-body text-text-primary focus:border-brand-primary focus:outline-none focus:ring-2 focus:ring-brand-primary/25"
          />
        </label>
      </form>
      <template #footer>
        <VcsButton variant="secondary" @click="formOpen = false">Cancel</VcsButton>
        <VcsButton :loading="saving" @click="submitForm">
          {{ saving ? 'Saving…' : 'Save' }}
        </VcsButton>
      </template>
    </VcsModal>
  </div>
</template>
