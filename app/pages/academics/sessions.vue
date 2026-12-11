<script setup lang="ts">
import { useAuthStore } from '~/stores/auth'
import { academicsApi } from '~/services/academics'
import { usePaginated } from '~/composables/usePaginated'
import { formatApiError } from '~/utils/errors'
import type { AcademicSession, Term } from '~/shared/types'

definePageMeta({ layout: 'staff', public: false, permissions: ['academic_sessions.view'] })

const auth = useAuthStore()
const canManageSessions = computed(() => auth.can('academic_sessions.manage'))
const canManageTerms = computed(() => auth.can('terms.manage'))

const tab = ref<'sessions' | 'terms'>('sessions')

// --- Sessions -------------------------------------------------------------
const sessionPage = usePaginated<AcademicSession>(academicsApi.listSessions)
const {
  items: sessionsItems,
  total: sessionsTotal,
  loading: sessionsLoading,
  error: sessionsError,
} = sessionPage

const sessionModalOpen = ref(false)
const editingSession = ref<AcademicSession | null>(null)
const sessionSaving = ref(false)
const sessionFormError = ref<string | null>(null)
const sessionForm = reactive({
  name: '',
  startDate: '',
  endDate: '',
  isCurrent: false,
})

async function loadSessions() {
  await sessionPage.load({ perPage: 100 })
}

function openSessionCreate() {
  editingSession.value = null
  sessionFormError.value = null
  Object.assign(sessionForm, {
    name: '',
    startDate: '',
    endDate: '',
    isCurrent: false,
  })
  sessionModalOpen.value = true
}

function openSessionEdit(session: AcademicSession) {
  editingSession.value = session
  sessionFormError.value = null
  Object.assign(sessionForm, {
    name: session.name,
    startDate: session.startDate ?? '',
    endDate: session.endDate ?? '',
    isCurrent: session.isCurrent,
  })
  sessionModalOpen.value = true
}

async function submitSession() {
  sessionSaving.value = true
  sessionFormError.value = null
  try {
    const body = {
      name: sessionForm.name,
      ...(sessionForm.startDate ? { startDate: sessionForm.startDate } : {}),
      ...(sessionForm.endDate ? { endDate: sessionForm.endDate } : {}),
      isCurrent: sessionForm.isCurrent,
    }
    if (editingSession.value) {
      await academicsApi.updateSession(editingSession.value.id, body)
    } else {
      await academicsApi.createSession(body)
    }
    sessionModalOpen.value = false
    await loadSessions()
  } catch (e) {
    sessionFormError.value = formatApiError(e)
  } finally {
    sessionSaving.value = false
  }
}

async function makeSessionCurrent(session: AcademicSession) {
  try {
    await academicsApi.updateSession(session.id, { isCurrent: true })
    await loadSessions()
  } catch (e) {
    sessionsError.value = formatApiError(e)
  }
}

async function deactivateSession(session: AcademicSession) {
  if (!confirm(`Deactivate session "${session.name}"? Historical records are kept.`)) {
    return
  }
  try {
    await academicsApi.deactivateSession(session.id)
    await loadSessions()
  } catch (e) {
    sessionsError.value = formatApiError(e)
  }
}

// --- Terms ----------------------------------------------------------------
const termPage = usePaginated<Term>(academicsApi.listTerms)
const {
  items: termsItems,
  loading: termsLoading,
  error: termsError,
} = termPage
const termSessionFilter = ref<string>('')

const termModalOpen = ref(false)
const editingTerm = ref<Term | null>(null)
const termSaving = ref(false)
const termFormError = ref<string | null>(null)
const termForm = reactive({
  sessionId: '',
  name: '',
  sequence: '1',
  startDate: '',
  endDate: '',
  isCurrent: false,
})

const termSessionFilterOptions = computed(() => [
  { label: 'All sessions', value: '' },
  ...sessionsItems.value.map((s) => ({ label: s.name, value: s.id })),
])
const termFormSessionOptions = computed(() =>
  sessionsItems.value.map((s) => ({ label: s.name, value: s.id })),
)

async function loadTerms() {
  await termPage.load({
    perPage: 100,
    ...(termSessionFilter.value ? { sessionId: termSessionFilter.value } : {}),
  })
}

watch(tab, async (value) => {
  if (value === 'terms') {
    if (sessionsItems.value.length === 0) {
      await loadSessions()
    }
    await loadTerms()
  }
})

function openTermCreate() {
  editingTerm.value = null
  termFormError.value = null
  const currentSession =
    sessionsItems.value.find((s) => s.isCurrent) ?? sessionsItems.value[0]
  Object.assign(termForm, {
    sessionId: termSessionFilter.value || currentSession?.id || '',
    name: '',
    sequence: String(termsItems.value.length + 1),
    startDate: '',
    endDate: '',
    isCurrent: false,
  })
  termModalOpen.value = true
}

function openTermEdit(term: Term) {
  editingTerm.value = term
  termFormError.value = null
  Object.assign(termForm, {
    sessionId: term.sessionId,
    name: term.name,
    sequence: String(term.sequence),
    startDate: term.startDate ?? '',
    endDate: term.endDate ?? '',
    isCurrent: term.isCurrent,
  })
  termModalOpen.value = true
}

async function submitTerm() {
  termSaving.value = true
  termFormError.value = null
  try {
    const body = {
      sessionId: termForm.sessionId,
      name: termForm.name,
      sequence: Number(termForm.sequence),
      ...(termForm.startDate ? { startDate: termForm.startDate } : {}),
      ...(termForm.endDate ? { endDate: termForm.endDate } : {}),
      isCurrent: termForm.isCurrent,
    }
    if (editingTerm.value) {
      await academicsApi.updateTerm(editingTerm.value.id, body)
    } else {
      await academicsApi.createTerm(body)
    }
    termModalOpen.value = false
    await loadTerms()
  } catch (e) {
    termFormError.value = formatApiError(e)
  } finally {
    termSaving.value = false
  }
}

async function makeTermCurrent(term: Term) {
  try {
    await academicsApi.updateTerm(term.id, { isCurrent: true })
    await loadTerms()
  } catch (e) {
    termsError.value = formatApiError(e)
  }
}

async function deactivateTerm(term: Term) {
  if (!confirm(`Deactivate term "${term.name}"?`)) {
    return
  }
  try {
    await academicsApi.deactivateTerm(term.id)
    await loadTerms()
  } catch (e) {
    termsError.value = formatApiError(e)
  }
}

function sessionName(id: string): string {
  return sessionsItems.value.find((s) => s.id === id)?.name ?? '—'
}

onMounted(loadSessions)
</script>

<template>
  <div class="space-y-6">
    <VcsPageHeader
      title="Sessions &amp; terms"
      description="Manage academic sessions and their terms."
    />

    <div class="inline-flex rounded-lg border border-border-strong bg-surface p-1">
      <button
        type="button"
        class="rounded-md px-4 py-1.5 text-body-sm font-semibold transition"
        :class="
          tab === 'sessions'
            ? 'bg-brand-primary text-text-inverse'
            : 'text-text-secondary hover:bg-surface-subtle'
        "
        @click="tab = 'sessions'"
      >
        Academic sessions
      </button>
      <button
        type="button"
        class="rounded-md px-4 py-1.5 text-body-sm font-semibold transition"
        :class="
          tab === 'terms'
            ? 'bg-brand-primary text-text-inverse'
            : 'text-text-secondary hover:bg-surface-subtle'
        "
        @click="tab = 'terms'"
      >
        Terms
      </button>
    </div>

    <!-- Sessions tab -->
    <section v-if="tab === 'sessions'" class="space-y-4">
      <div class="flex flex-wrap items-center justify-between gap-3">
        <p class="text-body-sm text-text-secondary">{{ sessionsTotal }} session(s)</p>
        <VcsButton v-if="canManageSessions" @click="openSessionCreate">
          New session
        </VcsButton>
      </div>

      <div
        v-if="sessionsError"
        class="flex flex-wrap items-center justify-between gap-3 rounded-md bg-danger/10 p-4 text-body-sm text-danger"
      >
        <span>{{ sessionsError }}</span>
        <VcsButton size="sm" variant="ghost" @click="loadSessions">Retry</VcsButton>
      </div>

      <VcsCard v-if="sessionsLoading" flush>
        <div class="p-6">
          <VcsLoadingState variant="rows" :count="3" label="Loading sessions" />
        </div>
      </VcsCard>
      <VcsCard v-else-if="sessionsItems.length === 0" flush>
        <VcsEmptyState
          title="No academic sessions yet"
          description="Create the first academic session to get started."
        />
      </VcsCard>
      <VcsTable v-else>
        <template #caption>Academic sessions</template>
        <template #header>
          <tr>
            <th scope="col">Name</th>
            <th scope="col">Start</th>
            <th scope="col">End</th>
            <th scope="col">Current</th>
            <th scope="col">Status</th>
            <th v-if="canManageSessions" scope="col" class="text-right">Actions</th>
          </tr>
        </template>
        <tr v-for="session in sessionsItems" :key="session.id">
          <td class="font-medium text-text-primary">{{ session.name }}</td>
          <td class="text-text-secondary">{{ session.startDate || '—' }}</td>
          <td class="text-text-secondary">{{ session.endDate || '—' }}</td>
          <td>
            <VcsBadge v-if="session.isCurrent" tone="info">Current</VcsBadge>
          </td>
          <td>
            <VcsStatusBadge :status="session.isActive ? 'active' : 'inactive'" />
          </td>
          <td v-if="canManageSessions" class="text-right">
            <div class="flex flex-wrap justify-end gap-2">
              <VcsButton
                v-if="!session.isCurrent && session.isActive"
                size="sm"
                variant="ghost"
                @click="makeSessionCurrent(session)"
              >
                Make current
              </VcsButton>
              <VcsButton size="sm" variant="ghost" @click="openSessionEdit(session)">
                Edit
              </VcsButton>
              <VcsButton
                v-if="session.isActive"
                size="sm"
                variant="danger"
                @click="deactivateSession(session)"
              >
                Deactivate
              </VcsButton>
            </div>
          </td>
        </tr>
      </VcsTable>
    </section>

    <!-- Terms tab -->
    <section v-else class="space-y-4">
      <div class="flex flex-wrap items-center justify-between gap-4">
        <VcsSelect
          v-model="termSessionFilter"
          label="Session"
          :options="termSessionFilterOptions"
          class="max-w-xs"
          @change="loadTerms"
        />
        <VcsButton v-if="canManageTerms" @click="openTermCreate">New term</VcsButton>
      </div>

      <div
        v-if="termsError"
        class="flex flex-wrap items-center justify-between gap-3 rounded-md bg-danger/10 p-4 text-body-sm text-danger"
      >
        <span>{{ termsError }}</span>
        <VcsButton size="sm" variant="ghost" @click="loadTerms">Retry</VcsButton>
      </div>

      <VcsCard v-if="termsLoading" flush>
        <div class="p-6">
          <VcsLoadingState variant="rows" :count="3" label="Loading terms" />
        </div>
      </VcsCard>
      <VcsCard v-else-if="termsItems.length === 0" flush>
        <VcsEmptyState title="No terms yet" description="No terms match this filter." />
      </VcsCard>
      <VcsTable v-else>
        <template #caption>Terms</template>
        <template #header>
          <tr>
            <th scope="col">#</th>
            <th scope="col">Name</th>
            <th scope="col">Session</th>
            <th scope="col">Start</th>
            <th scope="col">End</th>
            <th scope="col">Current</th>
            <th v-if="canManageTerms" scope="col" class="text-right">Actions</th>
          </tr>
        </template>
        <tr v-for="term in termsItems" :key="term.id">
          <td class="text-text-secondary">{{ term.sequence }}</td>
          <td class="font-medium text-text-primary">{{ term.name }}</td>
          <td class="text-text-secondary">{{ sessionName(term.sessionId) }}</td>
          <td class="text-text-secondary">{{ term.startDate || '—' }}</td>
          <td class="text-text-secondary">{{ term.endDate || '—' }}</td>
          <td>
            <VcsBadge v-if="term.isCurrent" tone="info">Current</VcsBadge>
          </td>
          <td v-if="canManageTerms" class="text-right">
            <div class="flex flex-wrap justify-end gap-2">
              <VcsButton
                v-if="!term.isCurrent"
                size="sm"
                variant="ghost"
                @click="makeTermCurrent(term)"
              >
                Make current
              </VcsButton>
              <VcsButton size="sm" variant="ghost" @click="openTermEdit(term)">
                Edit
              </VcsButton>
              <VcsButton
                v-if="term.isActive"
                size="sm"
                variant="danger"
                @click="deactivateTerm(term)"
              >
                Deactivate
              </VcsButton>
            </div>
          </td>
        </tr>
      </VcsTable>
    </section>

    <!-- Session modal -->
    <VcsModal
      :open="sessionModalOpen"
      :title="editingSession ? 'Edit session' : 'New session'"
      @close="sessionModalOpen = false"
    >
      <form class="space-y-4" @submit.prevent="submitSession">
        <p
          v-if="sessionFormError"
          class="rounded-md bg-danger/10 p-3 text-body-sm text-danger"
        >
          {{ sessionFormError }}
        </p>
        <VcsInput
          v-model="sessionForm.name"
          label="Name"
          required
          :maxlength="100"
          placeholder="2026/2027"
        />
        <div class="grid gap-4 sm:grid-cols-2">
          <VcsInput v-model="sessionForm.startDate" label="Start date" type="date" />
          <VcsInput v-model="sessionForm.endDate" label="End date" type="date" />
        </div>
        <label class="inline-flex items-center gap-2 text-body-sm text-text-secondary">
          <input
            v-model="sessionForm.isCurrent"
            type="checkbox"
            class="h-4 w-4 accent-brand-primary"
          >
          Set as current session
        </label>
      </form>
      <template #footer>
        <VcsButton variant="secondary" @click="sessionModalOpen = false">
          Cancel
        </VcsButton>
        <VcsButton :loading="sessionSaving" @click="submitSession">
          {{ sessionSaving ? 'Saving…' : 'Save' }}
        </VcsButton>
      </template>
    </VcsModal>

    <!-- Term modal -->
    <VcsModal
      :open="termModalOpen"
      :title="editingTerm ? 'Edit term' : 'New term'"
      @close="termModalOpen = false"
    >
      <form class="space-y-4" @submit.prevent="submitTerm">
        <p
          v-if="termFormError"
          class="rounded-md bg-danger/10 p-3 text-body-sm text-danger"
        >
          {{ termFormError }}
        </p>
        <VcsSelect
          v-model="termForm.sessionId"
          label="Session"
          :options="termFormSessionOptions"
          placeholder="Select a session"
          required
        />
        <div class="grid gap-4 sm:grid-cols-2">
          <VcsInput
            v-model="termForm.name"
            label="Name"
            required
            :maxlength="100"
            placeholder="First Term"
          />
          <VcsInput
            v-model="termForm.sequence"
            label="Sequence"
            type="number"
            :min="1"
            required
          />
        </div>
        <div class="grid gap-4 sm:grid-cols-2">
          <VcsInput v-model="termForm.startDate" label="Start date" type="date" />
          <VcsInput v-model="termForm.endDate" label="End date" type="date" />
        </div>
        <label class="inline-flex items-center gap-2 text-body-sm text-text-secondary">
          <input
            v-model="termForm.isCurrent"
            type="checkbox"
            class="h-4 w-4 accent-brand-primary"
          >
          Set as current term in this session
        </label>
      </form>
      <template #footer>
        <VcsButton variant="secondary" @click="termModalOpen = false">
          Cancel
        </VcsButton>
        <VcsButton :loading="termSaving" @click="submitTerm">
          {{ termSaving ? 'Saving…' : 'Save' }}
        </VcsButton>
      </template>
    </VcsModal>
  </div>
</template>
