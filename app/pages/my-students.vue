<script setup lang="ts">
/**
 * Teacher self-service: my students roster (README §17, Phase 7).
 * Lists active students enrolled in the caller's assigned classes.
 * Optional ?classId narrows the list to one of the teacher's classes;
 * the service refuses unknown classIds silently (empty result) so we
 * don't leak which classes exist. Search matches name/admission number.
 */
import { teachersApi } from '~/services/teachers'
import { formatApiError } from '~/utils/errors'
import type { TeacherStudentRow } from '~/shared/types'

definePageMeta({ layout: 'staff', permissions: ['students.view'] })

useHead({ title: 'My Students — Teacher' })

const route = useRoute()
const router = useRouter()

const loading = ref(true)
const loadError = ref<string | null>(null)
const rows = ref<TeacherStudentRow[]>([])
const total = ref(0)
const page = ref(Math.max(1, Number(route.query.page ?? 1) || 1))
const perPage = ref(20)
const search = ref(String(route.query.search ?? ''))
const classId = ref(String(route.query.classId ?? ''))

async function load() {
  loading.value = true
  loadError.value = null
  try {
    const res = await teachersApi.listMyStudents({
      page: page.value,
      perPage: perPage.value,
      order: 'asc',
      search: search.value.trim() || undefined,
      classId: classId.value || undefined,
    })
    rows.value = res.data
    total.value = res.meta.total
  } catch (e) {
    rows.value = []
    total.value = 0
    loadError.value = formatApiError(e)
  } finally {
    loading.value = false
  }
}

const lastPage = computed(() =>
  Math.max(1, Math.ceil(total.value / perPage.value)),
)

function applySearch() {
  page.value = 1
  void router.replace({
    query: {
      ...(classId.value ? { classId: classId.value } : {}),
      ...(search.value ? { search: search.value } : {}),
    },
  })
  void load()
}

function clearFilters() {
  search.value = ''
  classId.value = ''
  applySearch()
}

function goto(p: number) {
  if (p < 1 || p > lastPage.value) return
  page.value = p
  void router.replace({
    query: {
      ...(classId.value ? { classId: classId.value } : {}),
      ...(search.value ? { search: search.value } : {}),
      page: String(p),
    },
  })
  void load()
}

onMounted(load)
</script>

<template>
  <div class="space-y-6">
    <VcsPageHeader
      title="My Students"
      description="Roster of students in the classes you teach."
    />

    <div class="flex flex-col gap-3 sm:flex-row sm:items-end">
      <VcsInput
        v-model="search"
        label="Search"
        type="search"
        placeholder="Search name or admission number…"
        class="flex-1"
        @keydown.enter.prevent="applySearch"
      />
      <div class="flex items-center gap-2">
        <VcsButton @click="applySearch">Search</VcsButton>
        <VcsButton
          v-if="search || classId"
          variant="secondary"
          @click="clearFilters"
        >
          Clear
        </VcsButton>
      </div>
    </div>

    <div
      v-if="loadError"
      class="flex flex-wrap items-center justify-between gap-3 rounded-md bg-danger/10 p-4 text-body-sm text-danger"
    >
      <span>{{ loadError }}</span>
      <VcsButton size="sm" variant="ghost" @click="load">Retry</VcsButton>
    </div>

    <VcsCard v-if="loading" flush>
      <div class="p-6">
        <VcsLoadingState variant="rows" :count="5" label="Loading students" />
      </div>
    </VcsCard>
    <VcsCard v-else-if="!rows.length" flush>
      <VcsEmptyState title="No students match the current filter." />
    </VcsCard>
    <div v-else class="space-y-3">
      <VcsTable>
        <template #caption>My students</template>
        <template #header>
          <tr>
            <th scope="col">Admission #</th>
            <th scope="col">Name</th>
            <th scope="col">Class</th>
            <th scope="col">Section</th>
            <th scope="col">Guardian</th>
            <th scope="col">Phone</th>
          </tr>
        </template>
        <tr v-for="s in rows" :key="s.id">
          <td class="text-text-secondary">{{ s.admissionNumber }}</td>
          <td class="font-medium text-text-primary">{{ s.firstName }} {{ s.lastName }}</td>
          <td class="text-text-secondary">{{ s.className || '—' }}</td>
          <td class="text-text-secondary">{{ s.sectionName || '—' }}</td>
          <td class="text-text-secondary">{{ s.guardianName || '—' }}</td>
          <td class="text-text-secondary">{{ s.guardianPhone || '—' }}</td>
        </tr>
      </VcsTable>

      <div
        class="flex flex-wrap items-center justify-between gap-3 text-body-sm text-text-secondary"
      >
        <p>
          Showing
          <span class="font-medium text-text-primary">{{ rows.length }}</span>
          of
          <span class="font-medium text-text-primary">{{ total }}</span>
        </p>
        <div class="flex items-center gap-2">
          <VcsButton
            size="sm"
            variant="secondary"
            :disabled="page <= 1"
            @click="goto(page - 1)"
          >
            Previous
          </VcsButton>
          <span class="px-2 py-1.5">Page {{ page }} of {{ lastPage }}</span>
          <VcsButton
            size="sm"
            variant="secondary"
            :disabled="page >= lastPage"
            @click="goto(page + 1)"
          >
            Next
          </VcsButton>
        </div>
      </div>
    </div>
  </div>
</template>
