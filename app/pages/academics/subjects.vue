<script setup lang="ts">
import { useAuthStore } from '~/stores/auth'
import { academicsApi } from '~/services/academics'
import { usePaginated } from '~/composables/usePaginated'
import { formatApiError } from '~/utils/errors'
import type { Subject } from '~/shared/types'

definePageMeta({ layout: 'staff', public: false, permissions: ['subjects.view'] })

const auth = useAuthStore()
const canManage = computed(() => auth.can('subjects.manage'))

const { items, total, loading, error, load } = usePaginated<Subject>(
  academicsApi.listSubjects,
)
const includeInactive = ref(false)

const modalOpen = ref(false)
const editing = ref<Subject | null>(null)
const saving = ref(false)
const formError = ref<string | null>(null)
const form = reactive({
  name: '',
  code: '',
  description: '',
})

async function refresh() {
  await load({
    perPage: 100,
    ...(includeInactive.value ? {} : { isActive: true }),
  })
}

function openCreate() {
  editing.value = null
  formError.value = null
  Object.assign(form, { name: '', code: '', description: '' })
  modalOpen.value = true
}

function openEdit(subject: Subject) {
  editing.value = subject
  formError.value = null
  Object.assign(form, {
    name: subject.name,
    code: subject.code ?? '',
    description: subject.description ?? '',
  })
  modalOpen.value = true
}

async function submit() {
  saving.value = true
  formError.value = null
  try {
    const body = {
      name: form.name,
      ...(form.code ? { code: form.code } : {}),
      ...(form.description ? { description: form.description } : {}),
    }
    if (editing.value) {
      await academicsApi.updateSubject(editing.value.id, body)
    } else {
      await academicsApi.createSubject(body)
    }
    modalOpen.value = false
    await refresh()
  } catch (e) {
    formError.value = formatApiError(e)
  } finally {
    saving.value = false
  }
}

async function deactivate(subject: Subject) {
  if (!confirm(`Deactivate subject "${subject.name}"?`)) {
    return
  }
  try {
    await academicsApi.deactivateSubject(subject.id)
    await refresh()
  } catch (e) {
    error.value = formatApiError(e)
  }
}

onMounted(refresh)
</script>

<template>
  <div class="space-y-6">
    <VcsPageHeader title="Subjects" :description="`${total} subject(s)`">
      <template v-if="canManage" #actions>
        <VcsButton @click="openCreate">New subject</VcsButton>
      </template>
    </VcsPageHeader>

    <div class="flex justify-end">
      <label class="inline-flex items-center gap-2 text-body-sm text-text-secondary">
        <input
          v-model="includeInactive"
          type="checkbox"
          class="h-4 w-4 accent-brand-primary"
          @change="refresh"
        >
        Show inactive
      </label>
    </div>

    <div
      v-if="error"
      class="flex flex-wrap items-center justify-between gap-3 rounded-md bg-danger/10 p-4 text-body-sm text-danger"
    >
      <span>{{ error }}</span>
      <VcsButton size="sm" variant="ghost" @click="refresh">Retry</VcsButton>
    </div>

    <VcsCard v-if="loading" flush>
      <div class="p-6">
        <VcsLoadingState variant="rows" :count="3" label="Loading subjects" />
      </div>
    </VcsCard>
    <VcsCard v-else-if="items.length === 0" flush>
      <VcsEmptyState title="No subjects" description="No subject records were found." />
    </VcsCard>
    <VcsTable v-else>
      <template #caption>Subjects</template>
      <template #header>
        <tr>
          <th scope="col">Name</th>
          <th scope="col">Code</th>
          <th scope="col">Status</th>
          <th v-if="canManage" scope="col" class="text-right">Actions</th>
        </tr>
      </template>
      <tr v-for="subject in items" :key="subject.id">
        <td>
          <p class="font-medium text-text-primary">{{ subject.name }}</p>
          <p class="text-caption text-text-muted">{{ subject.description }}</p>
        </td>
        <td class="text-text-secondary">{{ subject.code || '—' }}</td>
        <td>
          <VcsStatusBadge :status="subject.isActive ? 'active' : 'inactive'" />
        </td>
        <td v-if="canManage" class="text-right">
          <div class="flex flex-wrap justify-end gap-2">
            <VcsButton size="sm" variant="ghost" @click="openEdit(subject)">
              Edit
            </VcsButton>
            <VcsButton
              v-if="subject.isActive"
              size="sm"
              variant="danger"
              @click="deactivate(subject)"
            >
              Deactivate
            </VcsButton>
          </div>
        </td>
      </tr>
    </VcsTable>

    <VcsModal
      :open="modalOpen"
      :title="editing ? 'Edit subject' : 'New subject'"
      size="md"
      @close="modalOpen = false"
    >
      <form class="space-y-4" @submit.prevent="submit">
        <p v-if="formError" class="rounded-md bg-danger/10 p-3 text-body-sm text-danger">
          {{ formError }}
        </p>
        <VcsInput
          v-model="form.name"
          label="Name"
          required
          :maxlength="150"
        />
        <VcsInput
          v-model="form.code"
          label="Code"
          :maxlength="50"
        />
        <VcsInput
          v-model="form.description"
          label="Description"
          :maxlength="2000"
        />
      </form>
      <template #footer>
        <VcsButton variant="secondary" @click="modalOpen = false">Cancel</VcsButton>
        <VcsButton :loading="saving" @click="submit">
          {{ saving ? 'Saving…' : 'Save' }}
        </VcsButton>
      </template>
    </VcsModal>
  </div>
</template>
