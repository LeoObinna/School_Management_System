<script setup lang="ts">
import { useAuthStore } from '~/stores/auth'
import { academicsApi, type ClassDetail } from '~/services/academics'
import { usePaginated } from '~/composables/usePaginated'
import { formatApiError } from '~/utils/errors'
import type { SchoolClass, Subject } from '~/shared/types'

definePageMeta({ layout: 'staff', public: false, permissions: ['classes.view'] })

const auth = useAuthStore()
const canManageClasses = computed(() => auth.can('classes.manage'))
const canManageSections = computed(() => auth.can('sections.manage'))
const canManageClassSubjects = computed(() =>
  auth.can('class_subjects.manage'),
)

// --- Class list -----------------------------------------------------------
const classPage = usePaginated<SchoolClass>(academicsApi.listClasses)
const {
  items: classItems,
  total: classTotal,
  loading: classesLoading,
  error: classesError,
} = classPage

const classModalOpen = ref(false)
const editingClass = ref<SchoolClass | null>(null)
const classSaving = ref(false)
const classFormError = ref<string | null>(null)
const classForm = reactive({ name: '', level: '', sequence: '0' })

async function loadClasses() {
  await classPage.load({ perPage: 100, isActive: true })
}

function openClassCreate() {
  editingClass.value = null
  classFormError.value = null
  Object.assign(classForm, { name: '', level: '', sequence: String(classItems.value.length) })
  classModalOpen.value = true
}

function openClassEdit(klass: SchoolClass) {
  editingClass.value = klass
  classFormError.value = null
  Object.assign(classForm, {
    name: klass.name,
    level: klass.level ?? '',
    sequence: String(klass.sequence),
  })
  classModalOpen.value = true
}

async function submitClass() {
  classSaving.value = true
  classFormError.value = null
  try {
    const body = {
      name: classForm.name,
      sequence: Number(classForm.sequence) || 0,
      ...(classForm.level ? { level: classForm.level } : {}),
    }
    if (editingClass.value) {
      await academicsApi.updateClass(editingClass.value.id, body)
    } else {
      await academicsApi.createClass(body)
    }
    classModalOpen.value = false
    await loadClasses()
  } catch (e) {
    classFormError.value = formatApiError(e)
  } finally {
    classSaving.value = false
  }
}

async function deactivateClass(klass: SchoolClass) {
  if (!confirm(`Deactivate class "${klass.name}"?`)) {
    return
  }
  try {
    await academicsApi.deactivateClass(klass.id)
    if (selectedClassId.value === klass.id) {
      selectedClassId.value = ''
      detail.value = null
    }
    await loadClasses()
  } catch (e) {
    classesError.value = formatApiError(e)
  }
}

// --- Class detail (sections + subjects) -----------------------------------
const selectedClassId = ref('')
const detail = ref<ClassDetail | null>(null)
const detailLoading = ref(false)
const detailError = ref<string | null>(null)

const subjectCatalog = ref<Subject[]>([])
const newSubjectId = ref('')
const newSection = reactive({ name: '', capacity: '', room: '' })

async function selectClass(id: string) {
  selectedClassId.value = id
  detailLoading.value = true
  detailError.value = null
  try {
    detail.value = await academicsApi.getClass(id)
    newSection.name = ''
    newSection.capacity = ''
    newSection.room = ''
  } catch (e) {
    detail.value = null
    detailError.value = formatApiError(e)
  } finally {
    detailLoading.value = false
  }
}

async function addSection() {
  if (!detail.value || !newSection.name) {
    return
  }
  try {
    await academicsApi.createSection({
      classId: detail.value.id,
      name: newSection.name,
      ...(newSection.capacity
        ? { capacity: Number(newSection.capacity) }
        : {}),
      ...(newSection.room ? { room: newSection.room } : {}),
    })
    await selectClass(detail.value.id)
  } catch (e) {
    detailError.value = formatApiError(e)
  }
}

async function deactivateSection(sectionId: string, name: string) {
  if (!confirm(`Deactivate section "${name}"?`)) {
    return
  }
  try {
    await academicsApi.deactivateSection(sectionId)
    if (detail.value) {
      await selectClass(detail.value.id)
    }
  } catch (e) {
    detailError.value = formatApiError(e)
  }
}

const availableSubjects = computed(() => {
  const linkedIds = new Set(detail.value?.subjects.map((s) => s.subjectId) ?? [])
  return subjectCatalog.value.filter((s) => !linkedIds.has(s.id))
})

const subjectOptions = computed(() =>
  availableSubjects.value.map((s) => ({ label: s.name, value: s.id })),
)

async function addClassSubject() {
  if (!detail.value || !newSubjectId.value) {
    return
  }
  try {
    await academicsApi.addClassSubject(detail.value.id, {
      subjectId: newSubjectId.value,
      isCompulsory: true,
    })
    newSubjectId.value = ''
    await selectClass(detail.value.id)
  } catch (e) {
    detailError.value = formatApiError(e)
  }
}

async function toggleCompulsory(
  row: ClassDetail['subjects'][number],
  value: boolean,
) {
  if (!detail.value) {
    return
  }
  try {
    await academicsApi.updateClassSubject(detail.value.id, row.subjectId, {
      isCompulsory: value,
    })
    await selectClass(detail.value.id)
  } catch (e) {
    detailError.value = formatApiError(e)
  }
}

async function saveMaxScore(
  row: ClassDetail['subjects'][number],
  rawValue: string,
) {
  if (!detail.value) {
    return
  }
  try {
    const maxScore = rawValue === '' ? null : Number(rawValue)
    await academicsApi.updateClassSubject(detail.value.id, row.subjectId, {
      maxScore,
    })
    await selectClass(detail.value.id)
  } catch (e) {
    detailError.value = formatApiError(e)
  }
}

async function removeClassSubject(
  row: ClassDetail['subjects'][number],
) {
  if (!detail.value) {
    return
  }
  if (
    !confirm(`Remove "${row.subject.name}" from ${detail.value.name}?`)
  ) {
    return
  }
  try {
    await academicsApi.removeClassSubject(detail.value.id, row.subjectId)
    await selectClass(detail.value.id)
  } catch (e) {
    detailError.value = formatApiError(e)
  }
}

onMounted(async () => {
  await loadClasses()
  if (auth.can('subjects.view')) {
    try {
      const page = await academicsApi.listSubjects({
        perPage: 100,
        isActive: true,
      })
      subjectCatalog.value = page.data
    } catch {
      // Subject catalogue is optional context; list still works.
    }
  }
})
</script>

<template>
  <div class="space-y-6">
    <VcsPageHeader
      title="Classes, sections &amp; subjects"
      :description="`${classTotal} class(es)`"
    >
      <template v-if="canManageClasses" #actions>
        <VcsButton @click="openClassCreate">New class</VcsButton>
      </template>
    </VcsPageHeader>

    <div class="grid gap-6 lg:grid-cols-2">
      <!-- Class list -->
      <section class="space-y-4">
        <div
          v-if="classesError"
          class="flex flex-wrap items-center justify-between gap-3 rounded-md bg-danger/10 p-4 text-body-sm text-danger"
        >
          <span>{{ classesError }}</span>
          <VcsButton size="sm" variant="ghost" @click="loadClasses">Retry</VcsButton>
        </div>

        <VcsCard v-if="classesLoading" flush>
          <div class="p-6">
            <VcsLoadingState variant="rows" :count="3" label="Loading classes" />
          </div>
        </VcsCard>
        <VcsCard v-else-if="classItems.length === 0" flush>
          <VcsEmptyState title="No classes" description="No class records were found." />
        </VcsCard>
        <VcsTable v-else>
          <template #caption>Classes</template>
          <template #header>
            <tr>
              <th scope="col">Name</th>
              <th scope="col">Level</th>
              <th scope="col" class="text-right">#</th>
            </tr>
          </template>
          <tr
            v-for="klass in classItems"
            :key="klass.id"
            class="cursor-pointer"
            :class="klass.id === selectedClassId ? 'bg-brand-primary/10' : ''"
            @click="selectClass(klass.id)"
          >
            <td class="font-medium text-text-primary">{{ klass.name }}</td>
            <td class="uppercase text-text-secondary">{{ klass.level || '—' }}</td>
            <td class="text-right text-text-secondary">{{ klass.sequence }}</td>
          </tr>
        </VcsTable>
      </section>

      <!-- Detail panel -->
      <section class="space-y-4">
        <VcsCard v-if="!detail && !detailLoading" flush>
          <VcsEmptyState
            title="Select a class"
            description="Select a class to manage its sections and offered subjects."
          />
        </VcsCard>

        <VcsCard v-else-if="detailLoading" flush>
          <div class="p-6">
            <VcsLoadingState variant="rows" :count="3" label="Loading class detail" />
          </div>
        </VcsCard>

        <div
          v-else-if="detailError"
          class="flex flex-wrap items-center justify-between gap-3 rounded-md bg-danger/10 p-4 text-body-sm text-danger"
        >
          <span>{{ detailError }}</span>
          <VcsButton
            v-if="selectedClassId"
            size="sm"
            variant="ghost"
            @click="selectClass(selectedClassId)"
          >
            Retry
          </VcsButton>
        </div>

        <template v-else-if="detail">
          <div class="flex flex-wrap items-center justify-between gap-2">
            <h2 class="text-h4 text-text-primary">{{ detail.name }}</h2>
            <div class="flex flex-wrap gap-2">
              <VcsButton
                v-if="canManageClasses"
                size="sm"
                variant="ghost"
                @click="openClassEdit(detail)"
              >
                Edit class
              </VcsButton>
              <VcsButton
                v-if="canManageClasses && detail.isActive"
                size="sm"
                variant="danger"
                @click="deactivateClass(detail)"
              >
                Deactivate
              </VcsButton>
            </div>
          </div>

          <!-- Sections -->
          <VcsCard :title="`Sections (${detail.sections.length})`">
            <ul class="divide-y divide-border-default text-body-sm">
              <li v-if="detail.sections.length === 0" class="px-6 py-4 text-text-muted">
                No sections yet.
              </li>
              <li
                v-for="section in detail.sections"
                :key="section.id"
                class="flex items-center justify-between gap-3 px-6 py-3"
              >
                <div>
                  <p class="font-medium text-text-primary">{{ section.name }}</p>
                  <p class="text-caption text-text-muted">
                    Capacity {{ section.capacity ?? '—' }} · Room {{ section.room || '—' }}
                  </p>
                </div>
                <VcsButton
                  v-if="canManageSections"
                  size="sm"
                  variant="danger"
                  @click="deactivateSection(section.id, section.name)"
                >
                  Deactivate
                </VcsButton>
              </li>
            </ul>
            <template v-if="canManageSections" #footer>
              <form
                class="grid grid-cols-1 items-end gap-3 sm:grid-cols-4"
                @submit.prevent="addSection"
              >
                <VcsInput
                  v-model="newSection.name"
                  label="Name"
                  required
                  :maxlength="100"
                  placeholder="A"
                />
                <VcsInput
                  v-model="newSection.capacity"
                  label="Capacity"
                  type="number"
                  :min="1"
                />
                <VcsInput
                  v-model="newSection.room"
                  label="Room"
                  :maxlength="50"
                />
                <VcsButton type="submit">Add</VcsButton>
              </form>
            </template>
          </VcsCard>

          <!-- Subjects offered -->
          <VcsCard :title="`Subjects offered (${detail.subjects.length})`">
            <div class="overflow-x-auto">
              <table class="w-full border-collapse text-left text-body-sm">
                <thead>
                  <tr class="border-b border-border-default text-caption font-semibold uppercase tracking-wide text-text-secondary">
                    <th class="px-4 py-2">Subject</th>
                    <th class="px-4 py-2">Compulsory</th>
                    <th class="px-4 py-2">Max score</th>
                    <th v-if="canManageClassSubjects" class="px-4 py-2"></th>
                  </tr>
                </thead>
                <tbody class="divide-y divide-border-default">
                  <tr v-if="detail.subjects.length === 0">
                    <td :colspan="canManageClassSubjects ? 4 : 3" class="px-4 py-4 text-text-muted">
                      No subjects linked yet.
                    </td>
                  </tr>
                  <tr v-for="row in detail.subjects" :key="row.subjectId">
                    <td class="px-4 py-2">
                      <p class="font-medium text-text-primary">{{ row.subject.name }}</p>
                      <p class="text-caption text-text-muted">{{ row.subject.code || '—' }}</p>
                    </td>
                    <td class="px-4 py-2">
                      <input
                        type="checkbox"
                        class="h-4 w-4 accent-brand-primary"
                        :checked="row.isCompulsory"
                        :disabled="!canManageClassSubjects"
                        @change="toggleCompulsory(row, ($event.target as HTMLInputElement).checked)"
                      />
                    </td>
                    <td class="px-4 py-2">
                      <input
                        :value="row.maxScore ?? ''"
                        type="number"
                        min="1"
                        :disabled="!canManageClassSubjects"
                        class="w-24 rounded-md border border-border-strong bg-surface px-2 py-1 text-body-sm text-text-primary disabled:bg-surface-subtle"
                        @change="saveMaxScore(row, ($event.target as HTMLInputElement).value)"
                      />
                    </td>
                    <td v-if="canManageClassSubjects" class="px-4 py-2 text-right">
                      <VcsButton
                        size="sm"
                        variant="danger"
                        @click="removeClassSubject(row)"
                      >
                        Remove
                      </VcsButton>
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>
            <template v-if="canManageClassSubjects" #footer>
              <form
                class="flex flex-wrap items-end gap-3"
                @submit.prevent="addClassSubject"
              >
                <div class="flex-1">
                  <VcsSelect
                    v-model="newSubjectId"
                    label="Add subject"
                    :options="subjectOptions"
                    placeholder="Select a subject"
                  />
                </div>
                <VcsButton type="submit" :disabled="!newSubjectId">Add</VcsButton>
              </form>
            </template>
          </VcsCard>
        </template>
      </section>
    </div>

    <!-- Class modal -->
    <VcsModal
      :open="classModalOpen"
      :title="editingClass ? 'Edit class' : 'New class'"
      size="md"
      @close="classModalOpen = false"
    >
      <form class="space-y-4" @submit.prevent="submitClass">
        <p v-if="classFormError" class="rounded-md bg-danger/10 p-3 text-body-sm text-danger">
          {{ classFormError }}
        </p>
        <VcsInput
          v-model="classForm.name"
          label="Name"
          required
          :maxlength="100"
          placeholder="JSS 1"
        />
        <div class="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <VcsInput
            v-model="classForm.level"
            label="Level"
            :maxlength="50"
            placeholder="jss"
          />
          <VcsInput
            v-model="classForm.sequence"
            label="Sequence"
            type="number"
            :min="0"
          />
        </div>
      </form>
      <template #footer>
        <VcsButton variant="secondary" @click="classModalOpen = false">Cancel</VcsButton>
        <VcsButton :loading="classSaving" @click="submitClass">
          {{ classSaving ? 'Saving…' : 'Save' }}
        </VcsButton>
      </template>
    </VcsModal>
  </div>
</template>
