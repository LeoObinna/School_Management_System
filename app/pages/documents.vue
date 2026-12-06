<script setup lang="ts">
import { useAuthStore } from '~/stores/auth'
import { documentsApi } from '~/services/documents'
import { formatApiError } from '~/utils/errors'
import type { DocumentListItem } from '~/shared/types'
import type { DocumentVisibility } from '~/shared/schemas'

definePageMeta({ layout: 'staff', permissions: ['documents.view'] })

const auth = useAuthStore()
const canManage = computed(() => auth.can('documents.manage'))

const R2_NOTICE =
  'Document upload/download requires `npm run cf:dev` or a deployed environment'

// ---------------------------------------------------------------------------
// List + filters
// ---------------------------------------------------------------------------

const loading = ref(false)
const loadError = ref<string | null>(null)
const notice = ref<string | null>(R2_NOTICE)
const documents = ref<DocumentListItem[]>([])

const search = ref('')
const visibilityFilter = ref<DocumentVisibility | ''>('')

async function loadDocuments() {
  loading.value = true
  loadError.value = null
  try {
    const result = await documentsApi.list({
      search: search.value || undefined,
      visibility: visibilityFilter.value || undefined,
    })
    documents.value = result.data
  } catch (e) {
    loadError.value = formatApiError(e)
  } finally {
    loading.value = false
  }
}

onMounted(() => {
  void loadDocuments()
})

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function fmtDate(value: string | null): string {
  return value ? new Date(value).toLocaleDateString() : '—'
}

function fmtBytes(value: number | null): string {
  if (!value) return ''
  if (value < 1024) return `${value} B`
  if (value < 1024 * 1024) return `${(value / 1024).toFixed(0)} KB`
  return `${(value / (1024 * 1024)).toFixed(1)} MB`
}

function visibilityLabel(v: DocumentVisibility): string {
  return v === 'admin' ? 'Admins only' : 'All staff'
}

function downloadUrl(id: string): string {
  // Same-origin authorized stream; open in a new tab.
  return documentsApi.downloadUrl(id)
}

// ---------------------------------------------------------------------------
// Upload form
// ---------------------------------------------------------------------------

const uploadOpen = ref(false)
const uploading = ref(false)
const uploadError = ref<string | null>(null)
const uploadFile = ref<File | null>(null)
const uploadForm = reactive({
  title: '',
  description: '',
  category: '',
  visibility: 'staff' as DocumentVisibility,
})

function resetUploadForm() {
  Object.assign(uploadForm, {
    title: '',
    description: '',
    category: '',
    visibility: 'staff',
  })
  uploadFile.value = null
  uploadError.value = null
}

function openUpload() {
  resetUploadForm()
  uploadOpen.value = true
}

function onFileChange(e: Event) {
  const input = e.target as HTMLInputElement
  uploadFile.value = input.files?.[0] ?? null
}

async function submitUpload() {
  if (!uploadFile.value) {
    uploadError.value = 'Please choose a file.'
    return
  }
  if (!uploadForm.title.trim()) {
    uploadError.value = 'Title is required.'
    return
  }
  uploading.value = true
  uploadError.value = null
  try {
    const form = new FormData()
    form.append('file', uploadFile.value)
    form.append('title', uploadForm.title)
    form.append('description', uploadForm.description)
    form.append('category', uploadForm.category)
    form.append('visibility', uploadForm.visibility)
    await documentsApi.create(form)
    uploadOpen.value = false
    await loadDocuments()
  } catch (e) {
    uploadError.value = formatApiError(e)
  } finally {
    uploading.value = false
  }
}

// ---------------------------------------------------------------------------
// Edit metadata
// ---------------------------------------------------------------------------

const editOpen = ref(false)
const saving = ref(false)
const editError = ref<string | null>(null)
const editingId = ref<string | null>(null)
const editForm = reactive({
  title: '',
  description: '',
  category: '',
  visibility: 'staff' as DocumentVisibility,
})

function openEdit(doc: DocumentListItem) {
  editingId.value = doc.id
  Object.assign(editForm, {
    title: doc.title,
    description: doc.description ?? '',
    category: doc.category ?? '',
    visibility: doc.visibility,
  })
  editError.value = null
  editOpen.value = true
}

async function saveEdit() {
  if (!editingId.value) return
  saving.value = true
  editError.value = null
  try {
    await documentsApi.update(editingId.value, {
      title: editForm.title,
      description: editForm.description || null,
      category: editForm.category || null,
      visibility: editForm.visibility,
    })
    editOpen.value = false
    await loadDocuments()
  } catch (e) {
    editError.value = formatApiError(e)
  } finally {
    saving.value = false
  }
}

// ---------------------------------------------------------------------------
// Delete
// ---------------------------------------------------------------------------

async function removeDocument(doc: DocumentListItem) {
  if (!window.confirm(`Delete document "${doc.title}"? This cannot be undone.`)) return
  try {
    await documentsApi.remove(doc.id)
    await loadDocuments()
  } catch (e) {
    loadError.value = formatApiError(e)
  }
}
</script>

<template>
  <div class="space-y-6">
    <VcsPageHeader
      title="Documents"
      description="School policies, letters, certificates and other staff documents"
    >
      <template v-if="canManage" #actions>
        <VcsButton @click="openUpload">Upload document</VcsButton>
      </template>
    </VcsPageHeader>

    <p v-if="notice" class="rounded-md bg-warning/10 p-3 text-body-sm text-warning">
      {{ notice }}
    </p>

    <!-- Filters -->
    <div class="flex flex-wrap items-end gap-3">
      <VcsInput
        v-model="search"
        label="Search"
        type="search"
        placeholder="Search by title or description…"
        class="flex-1"
        @keydown.enter="loadDocuments"
      />
      <VcsSelect
        v-model="visibilityFilter"
        label="Visibility"
        :options="[
          { label: 'All visibility', value: '' },
          { label: 'All staff', value: 'staff' },
          { label: 'Admins only', value: 'admin' },
        ]"
        @change="loadDocuments"
      />
      <VcsButton variant="secondary" @click="loadDocuments">Refresh</VcsButton>
    </div>

    <p v-if="loadError" class="rounded-md bg-danger/10 p-3 text-body-sm text-danger">
      {{ loadError }}
    </p>

    <!-- List -->
    <VcsCard v-if="loading" flush>
      <div class="p-6">
        <VcsLoadingState variant="cards" :count="3" label="Loading documents" />
      </div>
    </VcsCard>
    <VcsCard v-else-if="documents.length === 0" flush>
      <VcsEmptyState title="No documents yet.">
        <template v-if="canManage" #action>
          <VcsButton @click="openUpload">Upload the first one</VcsButton>
        </template>
      </VcsEmptyState>
    </VcsCard>
    <div v-else class="space-y-3">
      <VcsCard v-for="doc in documents" :key="doc.id">
        <div class="flex items-start justify-between gap-4">
          <div class="min-w-0">
            <h3 class="truncate font-medium text-text-primary">{{ doc.title }}</h3>
            <p v-if="doc.description" class="mt-1 text-body-sm text-text-secondary">
              {{ doc.description }}
            </p>
            <div
              class="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-caption text-text-muted"
            >
              <span>{{ doc.fileName }}</span>
              <span v-if="doc.category">· {{ doc.category }}</span>
              <span>· {{ fmtBytes(doc.sizeBytes) }}</span>
              <span>· {{ fmtDate(doc.createdAt) }}</span>
              <span v-if="doc.createdByName">· by {{ doc.createdByName }}</span>
            </div>
            <div class="mt-2">
              <VcsStatusBadge :status="visibilityLabel(doc.visibility)" />
            </div>
          </div>
          <div class="flex shrink-0 items-center gap-3 text-body-sm">
            <a
              :href="downloadUrl(doc.id)"
              target="_blank"
              rel="noopener"
              class="font-medium text-brand-primary hover:underline"
            >
              Download
            </a>
            <template v-if="canManage">
              <button
                class="text-text-secondary hover:underline"
                @click="openEdit(doc)"
              >
                Edit
              </button>
              <button class="text-danger hover:underline" @click="removeDocument(doc)">
                Delete
              </button>
            </template>
          </div>
        </div>
      </VcsCard>
    </div>

    <!-- Upload modal -->
    <VcsModal :open="uploadOpen" title="Upload document" @close="uploadOpen = false">
      <div class="space-y-4">
        <p
          v-if="uploadError"
          class="rounded-md bg-danger/10 p-3 text-body-sm text-danger"
        >
          {{ uploadError }}
        </p>
        <VcsInput v-model="uploadForm.title" label="Title" required maxlength="255" />
        <label class="block space-y-1.5">
          <span class="block text-body-sm font-semibold text-text-primary"
            >Description</span
          >
          <textarea
            v-model="uploadForm.description"
            rows="2"
            maxlength="5000"
            class="w-full rounded-md border border-border-strong bg-surface px-3.5 py-3 text-body text-text-primary focus:border-brand-primary focus:outline-none focus:ring-2 focus:ring-brand-primary/25"
          />
        </label>
        <div class="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <VcsInput
            v-model="uploadForm.category"
            label="Category"
            maxlength="100"
            placeholder="e.g. Policy, Certificate"
          />
          <VcsSelect
            v-model="uploadForm.visibility"
            label="Visibility"
            :options="[
              { label: 'All staff', value: 'staff' },
              { label: 'Admins only', value: 'admin' },
            ]"
          />
        </div>
        <label class="block space-y-1.5">
          <span class="block text-body-sm font-semibold text-text-primary">File *</span>
          <input
            type="file"
            class="block w-full text-body-sm text-text-secondary"
            @change="onFileChange"
          />
          <span class="block text-caption text-text-muted">
            PDF, Office documents, images and text, up to 25 MB
          </span>
        </label>
      </div>
      <template #footer>
        <VcsButton variant="secondary" @click="uploadOpen = false">Cancel</VcsButton>
        <VcsButton :loading="uploading" @click="submitUpload">
          {{ uploading ? 'Uploading…' : 'Upload' }}
        </VcsButton>
      </template>
    </VcsModal>

    <!-- Edit metadata modal -->
    <VcsModal :open="editOpen" title="Edit document" @close="editOpen = false">
      <div class="space-y-4">
        <p
          v-if="editError"
          class="rounded-md bg-danger/10 p-3 text-body-sm text-danger"
        >
          {{ editError }}
        </p>
        <VcsInput v-model="editForm.title" label="Title" required maxlength="255" />
        <label class="block space-y-1.5">
          <span class="block text-body-sm font-semibold text-text-primary"
            >Description</span
          >
          <textarea
            v-model="editForm.description"
            rows="2"
            maxlength="5000"
            class="w-full rounded-md border border-border-strong bg-surface px-3.5 py-3 text-body text-text-primary focus:border-brand-primary focus:outline-none focus:ring-2 focus:ring-brand-primary/25"
          />
        </label>
        <div class="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <VcsInput v-model="editForm.category" label="Category" maxlength="100" />
          <VcsSelect
            v-model="editForm.visibility"
            label="Visibility"
            :options="[
              { label: 'All staff', value: 'staff' },
              { label: 'Admins only', value: 'admin' },
            ]"
          />
        </div>
        <p class="text-body-sm text-text-muted">
          To replace the file itself, delete this document and upload a new one.
        </p>
      </div>
      <template #footer>
        <VcsButton variant="secondary" @click="editOpen = false">Cancel</VcsButton>
        <VcsButton :loading="saving" @click="saveEdit">
          {{ saving ? 'Saving…' : 'Save' }}
        </VcsButton>
      </template>
    </VcsModal>
  </div>
</template>
