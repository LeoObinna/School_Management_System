<script setup lang="ts">
import { useAuthStore } from '~/stores/auth'
import { academicsApi } from '~/services/academics'
import { resourcesApi } from '~/services/assignments'
import { formatApiError } from '~/utils/errors'
import type {
  LearningResourceListItem,
  SchoolClass,
  Subject,
} from '~/shared/types'

definePageMeta({ layout: 'staff', permissions: ['resources.view'] })

const auth = useAuthStore()
const canManage = computed(() => auth.can('resources.manage'))

const loading = ref(false)
const loadError = ref<string | null>(null)
const resources = ref<LearningResourceListItem[]>([])
const classes = ref<SchoolClass[]>([])
const subjects = ref<Subject[]>([])

const filters = reactive({ classId: '', subjectId: '' })

async function loadAll() {
  loading.value = true
  loadError.value = null
  try {
    const [list, classPage, subjectPage] = await Promise.all([
      resourcesApi.list({
        classId: filters.classId || undefined,
        subjectId: filters.subjectId || undefined,
      }),
      academicsApi.listClasses({ perPage: 100, isActive: true }),
      academicsApi.listSubjects({ perPage: 100, isActive: true }),
    ])
    resources.value = list.data
    classes.value = classPage.data
    subjects.value = subjectPage.data
  } catch (e) {
    loadError.value = formatApiError(e)
  } finally {
    loading.value = false
  }
}

watch(
  () => [filters.classId, filters.subjectId],
  () => {
    void loadAll()
  },
)

onMounted(loadAll)

// --- Upload / edit ---------------------------------------------------------
const modalOpen = ref(false)
const editing = ref<LearningResourceListItem | null>(null)
const saving = ref(false)
const formError = ref<string | null>(null)
const form = reactive({
  title: '',
  description: '',
  classId: '',
  subjectId: '',
  isPublished: true,
})
const file = ref<File | null>(null)

function openUpload() {
  editing.value = null
  Object.assign(form, {
    title: '',
    description: '',
    classId: '',
    subjectId: '',
    isPublished: true,
  })
  file.value = null
  formError.value = null
  modalOpen.value = true
}

function openEdit(r: LearningResourceListItem) {
  editing.value = r
  Object.assign(form, {
    title: r.title,
    description: r.description ?? '',
    classId: r.classId ?? '',
    subjectId: r.subjectId ?? '',
    isPublished: r.isPublished,
  })
  file.value = null
  formError.value = null
  modalOpen.value = true
}

async function submitForm() {
  saving.value = true
  formError.value = null
  try {
    if (editing.value) {
      await resourcesApi.update(editing.value.id, {
        title: form.title.trim(),
        description: form.description.trim() || null,
        classId: form.classId || null,
        subjectId: form.subjectId || null,
        isPublished: form.isPublished,
      })
    } else {
      if (!file.value) {
        throw new Error('Choose a file to upload.')
      }
      await resourcesApi.upload(
        {
          title: form.title.trim(),
          description: form.description.trim() || null,
          classId: form.classId || null,
          subjectId: form.subjectId || null,
          isPublished: form.isPublished,
        },
        file.value,
      )
    }
    modalOpen.value = false
    await loadAll()
  } catch (e) {
    formError.value = formatApiError(e)
  } finally {
    saving.value = false
  }
}

async function removeResource(r: LearningResourceListItem) {
  if (!confirm(`Delete resource "${r.title}"? The stored file will be removed.`)) {
    return
  }
  try {
    await resourcesApi.remove(r.id)
    await loadAll()
  } catch (e) {
    loadError.value = formatApiError(e)
  }
}
</script>

<template>
  <div class="space-y-6">
    <VcsPageHeader
      title="Learning resources"
      description="Documents and files shared school-wide or for specific classes."
    >
      <template v-if="canManage" #actions>
        <VcsButton @click="openUpload">Upload resource</VcsButton>
      </template>
    </VcsPageHeader>

    <div class="grid gap-4 sm:grid-cols-2">
      <VcsSelect
        v-model="filters.classId"
        label="Class"
        :options="[
          { label: 'All classes / school-wide', value: '' },
          ...classes.map((c) => ({ label: c.name, value: c.id })),
        ]"
      />
      <VcsSelect
        v-model="filters.subjectId"
        label="Subject"
        :options="[
          { label: 'All subjects', value: '' },
          ...subjects.map((s) => ({ label: s.name, value: s.id })),
        ]"
      />
    </div>

    <p v-if="loadError" class="rounded-md bg-danger/10 p-3 text-body-sm text-danger">
      {{ loadError }}
    </p>

    <VcsCard v-if="loading" flush>
      <div class="p-6">
        <VcsLoadingState variant="cards" :count="3" label="Loading resources" />
      </div>
    </VcsCard>
    <VcsCard v-else-if="resources.length === 0" flush>
      <VcsEmptyState title="No resources found." />
    </VcsCard>
    <ul v-else class="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
      <li v-for="r in resources" :key="r.id">
        <VcsCard class="h-full">
          <div class="flex items-start justify-between gap-2">
            <h2 class="text-body-sm font-semibold text-text-primary">{{ r.title }}</h2>
            <VcsBadge v-if="canManage && !r.isPublished" tone="neutral">
              draft
            </VcsBadge>
          </div>
          <p v-if="r.description" class="mt-1 line-clamp-3 text-body-sm text-text-secondary">
            {{ r.description }}
          </p>
          <p class="mt-2 text-caption text-text-muted">
            {{ r.className ?? 'School-wide' }}<template v-if="r.subjectName"> · {{ r.subjectName }}</template>
            · {{ r.fileName }}
          </p>
          <div class="mt-3 flex items-center gap-3 text-body-sm">
            <a
              :href="resourcesApi.downloadUrl(r.id)"
              target="_blank"
              class="font-medium text-brand-primary hover:underline"
            >
              Download
            </a>
            <template v-if="canManage">
              <button class="text-text-secondary hover:underline" @click="openEdit(r)">Edit</button>
              <button class="text-danger hover:underline" @click="removeResource(r)">Delete</button>
            </template>
          </div>
        </VcsCard>
      </li>
    </ul>

    <VcsModal
      :open="modalOpen"
      :title="editing ? 'Edit resource' : 'Upload resource'"
      @close="modalOpen = false"
    >
      <form class="space-y-4" @submit.prevent="submitForm">
        <p v-if="formError" class="rounded-md bg-danger/10 p-3 text-body-sm text-danger">
          {{ formError }}
        </p>
        <VcsInput v-model="form.title" label="Title" required maxlength="255" />
        <label class="block space-y-1.5">
          <span class="block text-body-sm font-semibold text-text-primary">Description</span>
          <textarea
            v-model="form.description"
            rows="3"
            class="w-full rounded-md border border-border-strong bg-surface px-3.5 py-3 text-body text-text-primary focus:border-brand-primary focus:outline-none focus:ring-2 focus:ring-brand-primary/25"
          />
        </label>
        <div class="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <VcsSelect
            v-model="form.classId"
            label="Class (optional)"
            :options="[
              { label: 'School-wide', value: '' },
              ...classes.map((c) => ({ label: c.name, value: c.id })),
            ]"
          />
          <VcsSelect
            v-model="form.subjectId"
            label="Subject (optional)"
            :options="[
              { label: 'No subject', value: '' },
              ...subjects.map((s) => ({ label: s.name, value: s.id })),
            ]"
          />
        </div>
        <label v-if="!editing" class="block space-y-1.5">
          <span class="block text-body-sm font-semibold text-text-primary">File</span>
          <input
            type="file"
            required
            class="block w-full text-body-sm text-text-secondary"
            @change="file = ($event.target as HTMLInputElement).files?.[0] ?? null"
          >
          <span class="block text-caption text-text-muted">
            PDF, Office documents, images, text or ZIP · up to 50 MB.
          </span>
        </label>
        <p v-else class="text-body-sm text-text-muted">
          Replacing the stored file is not supported here; delete and re-upload to change it.
        </p>
        <label class="flex items-center gap-2 text-body-sm text-text-primary">
          <input v-model="form.isPublished" type="checkbox" class="h-4 w-4 accent-brand-primary">
          Published (visible to eligible students)
        </label>
      </form>
      <template #footer>
        <VcsButton variant="secondary" @click="modalOpen = false">Cancel</VcsButton>
        <VcsButton :loading="saving" @click="submitForm">
          {{ saving ? 'Saving…' : editing ? 'Save changes' : 'Upload' }}
        </VcsButton>
      </template>
    </VcsModal>
  </div>
</template>
