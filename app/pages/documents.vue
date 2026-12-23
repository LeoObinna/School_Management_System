<script setup lang="ts">
import { useAuthStore } from '~/stores/auth'
import { documentsApi } from '~/services/documents'
import { DOCUMENT_CATEGORIES } from '~/shared/utils/document-categories'
import { formatApiError } from '~/utils/errors'
import type {
  DocumentConfidentiality,
  DocumentListItem,
} from '~/shared/types'
import type { DocumentVisibility } from '~/shared/schemas'

definePageMeta({ layout: 'staff', permissions: ['documents.view'] })

const auth = useAuthStore()
const canManage = computed(() => auth.can('documents.manage'))
const canApprove = computed(() => auth.can('documents.approve'))
const canRetention = computed(() => auth.can('documents.retention.manage'))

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
const confidentialityFilter = ref<DocumentConfidentiality | ''>('')

async function loadDocuments() {
  loading.value = true
  loadError.value = null
  try {
    const result = await documentsApi.list({
      search: search.value || undefined,
      visibility: visibilityFilter.value || undefined,
      confidentialityLevel: confidentialityFilter.value || undefined,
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
  void loadExpiring()
})

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function fmtDate(value: string | null): string {
  return value ? new Date(value).toLocaleDateString('en-NG') : '—'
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
  confidentialityLevel: 'internal' as DocumentConfidentiality,
})

function resetUploadForm() {
  Object.assign(uploadForm, {
    title: '',
    description: '',
    category: '',
    visibility: 'staff',
    confidentialityLevel: 'internal',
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
    form.append('confidentialityLevel', uploadForm.confidentialityLevel)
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
  confidentialityLevel: 'internal' as DocumentConfidentiality,
})

function openEdit(doc: DocumentListItem) {
  editingId.value = doc.id
  Object.assign(editForm, {
    title: doc.title,
    description: doc.description ?? '',
    category: doc.category ?? '',
    visibility: doc.visibility,
    confidentialityLevel: doc.confidentialityLevel,
  })
  editError.value = null
  versionFile.value = null
  versionError.value = null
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
      confidentialityLevel: editForm.confidentialityLevel,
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
// New version (keeps the previous file — §7.1 rule 4)
// ---------------------------------------------------------------------------

const versionFile = ref<File | null>(null)
const versionBusy = ref(false)
const versionError = ref<string | null>(null)

function onVersionFile(e: Event) {
  const input = e.target as HTMLInputElement
  versionFile.value = input.files?.[0] ?? null
}

async function uploadVersion() {
  if (!editingId.value || !versionFile.value) {
    versionError.value = 'Choose a replacement file first.'
    return
  }
  versionBusy.value = true
  versionError.value = null
  try {
    const form = new FormData()
    form.append('file', versionFile.value)
    form.append('title', editForm.title)
    form.append('description', editForm.description)
    form.append('category', editForm.category)
    form.append('visibility', editForm.visibility)
    form.append('confidentialityLevel', editForm.confidentialityLevel)
    await documentsApi.newVersion(editingId.value, form)
    versionFile.value = null
    editOpen.value = false
    await loadDocuments()
  } catch (e) {
    versionError.value = formatApiError(e)
  } finally {
    versionBusy.value = false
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

// ---------------------------------------------------------------------------
// Lifecycle actions (§7.2)
// ---------------------------------------------------------------------------

const busyId = ref<string | null>(null)

async function runLifecycle(
  doc: DocumentListItem,
  action: () => Promise<unknown>,
) {
  busyId.value = doc.id
  loadError.value = null
  try {
    await action()
    await loadDocuments()
  } catch (e) {
    loadError.value = formatApiError(e)
  } finally {
    busyId.value = null
  }
}

const CONFIDENTIALITY_LABELS: Record<DocumentConfidentiality, string> = {
  public: 'Public',
  internal: 'Internal',
  restricted: 'Restricted',
  confidential: 'Confidential',
}

function submitForReview(doc: DocumentListItem) {
  return runLifecycle(doc, () => documentsApi.submit(doc.id))
}

function approve(doc: DocumentListItem, publish = false) {
  return runLifecycle(doc, () => documentsApi.approve(doc.id, publish))
}

function reject(doc: DocumentListItem) {
  const reason = window.prompt(`Reason for rejecting "${doc.title}":`)
  if (!reason?.trim()) return
  return runLifecycle(doc, () => documentsApi.reject(doc.id, reason.trim()))
}

function archive(doc: DocumentListItem) {
  return runLifecycle(doc, () => documentsApi.archive(doc.id))
}

// ---------------------------------------------------------------------------
// Expiry / renewal worklist (§7)
// ---------------------------------------------------------------------------

const expiring = ref<DocumentListItem[]>([])
const expiryBusy = ref(false)

async function loadExpiring() {
  try {
    expiring.value = (await documentsApi.expiring()).data
  } catch {
    // Non-admins may lack visibility; the panel simply stays hidden.
    expiring.value = []
  }
}

async function runExpiryPass() {
  expiryBusy.value = true
  loadError.value = null
  try {
    await documentsApi.processExpiry()
    await Promise.all([loadDocuments(), loadExpiring()])
  } catch (e) {
    loadError.value = formatApiError(e)
  } finally {
    expiryBusy.value = false
  }
}

// ---------------------------------------------------------------------------
// Retention secure purge (Phase 7)
// ---------------------------------------------------------------------------

const purgeBusy = ref(false)

async function runSecurePurge() {
  if (
    !window.confirm(
      'Purge every document whose retention date has passed? Bytes are destroyed permanently.',
    )
  ) {
    return
  }
  purgeBusy.value = true
  loadError.value = null
  try {
    const outcome = await documentsApi.purge()
    notice.value = `Secure purge complete: ${outcome.purged} document(s), ${outcome.keysDeleted} object(s) deleted.`
    await loadDocuments()
  } catch (e) {
    loadError.value = formatApiError(e)
  } finally {
    purgeBusy.value = false
  }
}
</script>

<template>
  <div class="space-y-6">
    <VcsPageHeader
      title="Documents"
      description="School policies, letters, certificates and other staff documents"
    >
      <template v-if="canManage || canRetention" #actions>
        <VcsButton
          v-if="canRetention"
          variant="secondary"
          :disabled="purgeBusy"
          @click="runSecurePurge"
        >
          {{ purgeBusy ? 'Purging…' : 'Run secure purge' }}
        </VcsButton>
        <VcsButton v-if="canManage" @click="openUpload">Upload document</VcsButton>
      </template>
    </VcsPageHeader>

    <p v-if="notice" class="rounded-md bg-warning/10 p-3 text-body-sm text-warning">
      {{ notice }}
    </p>

    <!-- Expiry / renewal worklist (§7) -->
    <VcsCard v-if="expiring.length > 0">
      <div class="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 class="text-body font-semibold text-text-primary">
            Expiring documents
          </h2>
          <p class="mt-1 text-body-sm text-text-secondary">
            {{ expiring.length }} document(s) expired or expiring within 30 days.
            Upload a renewal to keep the record valid.
          </p>
        </div>
        <VcsButton
          v-if="canManage"
          variant="secondary"
          size="sm"
          :disabled="expiryBusy"
          @click="runExpiryPass"
        >
          {{ expiryBusy ? 'Processing…' : 'Run expiry pass' }}
        </VcsButton>
      </div>
      <ul class="mt-3 divide-y divide-border-default text-body-sm">
        <li
          v-for="doc in expiring"
          :key="doc.id"
          class="flex flex-wrap items-center justify-between gap-2 py-2"
        >
          <span class="font-medium text-text-primary">{{ doc.title }}</span>
          <span class="text-danger">
            {{ doc.expiresAt ? new Date(doc.expiresAt).toLocaleDateString('en-NG') : '—' }}
          </span>
        </li>
      </ul>
    </VcsCard>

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
      <VcsSelect
        v-model="confidentialityFilter"
        label="Confidentiality"
        :options="[
          { label: 'All levels', value: '' },
          { label: 'Public', value: 'public' },
          { label: 'Internal', value: 'internal' },
          { label: 'Restricted', value: 'restricted' },
          { label: 'Confidential', value: 'confidential' },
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
            <div class="mt-2 flex flex-wrap items-center gap-2">
              <VcsStatusBadge :status="doc.status" />
              <span
                class="rounded-full border border-border-default bg-surface-subtle px-2.5 py-0.5 text-caption font-semibold text-text-secondary"
              >
                {{ CONFIDENTIALITY_LABELS[doc.confidentialityLevel] }}
              </span>
              <span
                v-if="doc.scanStatus !== 'clean'"
                class="rounded-full bg-danger/10 px-2.5 py-0.5 text-caption font-semibold text-danger"
              >
                Scan: {{ doc.scanStatus }}
              </span>
              <span
                v-if="doc.legalHold"
                class="rounded-full bg-danger/10 px-2.5 py-0.5 text-caption font-semibold text-danger"
              >
                Legal hold
              </span>
              <span
                v-if="doc.purgedAt"
                class="rounded-full bg-danger/10 px-2.5 py-0.5 text-caption font-semibold text-danger"
              >
                Purged
              </span>
              <span class="text-caption text-text-muted">v{{ doc.version }}</span>
              <span class="text-caption text-text-muted">· {{ doc.retentionClass }} retention</span>
              <span class="text-caption text-text-muted">· {{ visibilityLabel(doc.visibility) }}</span>
            </div>
            <p v-if="doc.rejectionReason" class="mt-2 text-caption text-danger">
              Rejected: {{ doc.rejectionReason }}
            </p>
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
                v-if="doc.status === 'draft' || doc.status === 'rejected'"
                class="text-brand-primary hover:underline disabled:opacity-50"
                :disabled="busyId === doc.id"
                @click="submitForReview(doc)"
              >
                Submit
              </button>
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
            <template v-if="canApprove && (doc.status === 'submitted' || doc.status === 'under_review')">
              <button
                class="text-success hover:underline disabled:opacity-50"
                :disabled="busyId === doc.id"
                @click="approve(doc)"
              >
                Approve
              </button>
              <button
                class="text-brand-primary hover:underline disabled:opacity-50"
                :disabled="busyId === doc.id"
                @click="approve(doc, true)"
              >
                Publish
              </button>
              <button
                class="text-danger hover:underline disabled:opacity-50"
                :disabled="busyId === doc.id"
                @click="reject(doc)"
              >
                Reject
              </button>
            </template>
            <button
              v-if="canManage && (doc.status === 'approved' || doc.status === 'published')"
              class="text-text-secondary hover:underline"
              @click="archive(doc)"
            >
              Archive
            </button>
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
          <label class="block space-y-1.5">
            <span class="block text-body-sm font-semibold text-text-primary">Category</span>
            <select
              v-model="uploadForm.category"
              class="w-full rounded-md border border-border-strong bg-surface px-3.5 py-3 text-body text-text-primary focus:border-brand-primary focus:outline-none focus:ring-2 focus:ring-brand-primary/25"
            >
              <option value="">Uncategorised</option>
              <option v-for="cat in DOCUMENT_CATEGORIES" :key="cat" :value="cat">
                {{ cat }}
              </option>
            </select>
          </label>
          <VcsSelect
            v-model="uploadForm.visibility"
            label="Visibility"
            :options="[
              { label: 'All staff', value: 'staff' },
              { label: 'Admins only', value: 'admin' },
            ]"
          />
          <VcsSelect
            v-model="uploadForm.confidentialityLevel"
            label="Confidentiality"
            :options="[
              { label: 'Public', value: 'public' },
              { label: 'Internal', value: 'internal' },
              { label: 'Restricted', value: 'restricted' },
              { label: 'Confidential', value: 'confidential' },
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
          <VcsSelect
            v-model="editForm.confidentialityLevel"
            label="Confidentiality"
            :options="[
              { label: 'Public', value: 'public' },
              { label: 'Internal', value: 'internal' },
              { label: 'Restricted', value: 'restricted' },
              { label: 'Confidential', value: 'confidential' },
            ]"
          />
        </div>
        <div class="rounded-md border border-border-default p-3">
          <p class="text-body-sm font-semibold text-text-primary">New version</p>
          <p class="mt-1 text-caption text-text-muted">
            Uploading a replacement keeps the current file as the previous version.
          </p>
          <input
            type="file"
            class="mt-2 block w-full text-body-sm text-text-secondary"
            @change="onVersionFile"
          >
          <p v-if="versionError" class="mt-2 text-caption text-danger">{{ versionError }}</p>
          <VcsButton
            class="mt-2"
            size="sm"
            variant="secondary"
            :loading="versionBusy"
            @click="uploadVersion"
          >
            Upload as new version
          </VcsButton>
        </div>
        <p class="text-body-sm text-text-muted">
          Metadata edits apply to this version only; earlier versions are retained.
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
