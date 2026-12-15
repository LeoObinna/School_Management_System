<script setup lang="ts">
/**
 * Staff substitutions (Student safety & operations).
 *
 * Records who covers an absent teacher or staff member, prevents
 * double-booking, and moves the arrangement through planned →
 * confirmed → completed (or cancelled).
 */
import { academicsApi } from '~/services/academics'
import { peopleApi } from '~/services/people'
import { staffSubstitutionsApi } from '~/services/staff-substitutions'
import { formatApiError } from '~/utils/errors'
import type {
  SchoolClass,
  StaffSubstitutionItem,
  SubstitutionStatus,
} from '~/shared/types'

definePageMeta({ layout: 'staff', permissions: ['staff.substitutes.manage'] })

const rows = ref<StaffSubstitutionItem[]>([])
const teachers = ref<Array<{ id: string; name: string }>>([])
const staff = ref<Array<{ id: string; name: string }>>([])
const classes = ref<SchoolClass[]>([])
const dateFilter = ref(new Date().toISOString().slice(0, 10))
const loading = ref(false)
const saving = ref(false)
const error = ref<string | null>(null)
const notice = ref<string | null>(null)

const form = reactive({
  personType: 'teacher' as 'teacher' | 'staff',
  absentId: '',
  substituteTeacherId: '',
  date: new Date().toISOString().slice(0, 10),
  classId: '',
  reason: '',
  notes: '',
})

const absentOptions = computed(() =>
  (form.personType === 'teacher' ? teachers.value : staff.value).map((p) => ({
    label: p.name,
    value: p.id,
  })),
)
const teacherOptions = computed(() =>
  teachers.value.map((t) => ({ label: t.name, value: t.id })),
)
const classOptions = computed(() => [
  { label: 'No specific class', value: '' },
  ...classes.value.map((k) => ({ label: k.name, value: k.id })),
])

async function load() {
  loading.value = true
  error.value = null
  try {
    const [result, teacherPage, staffPage, classPage] = await Promise.all([
      staffSubstitutionsApi.list({ date: dateFilter.value, perPage: 100 }),
      peopleApi.listTeachers({ perPage: 200 }),
      peopleApi.listStaff({ perPage: 200 }),
      academicsApi.listClasses({ perPage: 200 }),
    ])
    rows.value = result.data
    teachers.value = teacherPage.data.map((t) => ({
      id: t.id,
      name: `${t.firstName} ${t.lastName}`.trim(),
    }))
    staff.value = staffPage.data.map((s) => ({
      id: s.id,
      name: `${s.firstName} ${s.lastName}`.trim(),
    }))
    classes.value = classPage.data
  } catch (e) {
    error.value = formatApiError(e)
  } finally {
    loading.value = false
  }
}

onMounted(load)

async function create() {
  error.value = null
  notice.value = null
  if (!form.absentId || !form.substituteTeacherId) {
    error.value = 'Choose the absent person and the substitute teacher.'
    return
  }
  saving.value = true
  try {
    await staffSubstitutionsApi.create({
      personType: form.personType,
      teacherId: form.personType === 'teacher' ? form.absentId : undefined,
      staffProfileId: form.personType === 'staff' ? form.absentId : undefined,
      substituteTeacherId: form.substituteTeacherId,
      date: form.date,
      classId: form.classId || undefined,
      reason: form.reason.trim() || undefined,
      notes: form.notes.trim() || undefined,
    })
    form.absentId = ''
    form.substituteTeacherId = ''
    form.reason = ''
    form.notes = ''
    notice.value = 'Substitution recorded.'
    await load()
  } catch (e) {
    error.value = formatApiError(e)
  } finally {
    saving.value = false
  }
}

async function setStatus(row: StaffSubstitutionItem, status: SubstitutionStatus) {
  error.value = null
  notice.value = null
  try {
    await staffSubstitutionsApi.update(row.id, { status })
    notice.value = `Substitution marked ${status}.`
    await load()
  } catch (e) {
    error.value = formatApiError(e)
  }
}
</script>

<template>
  <div class="space-y-6">
    <VcsPageHeader
      title="Staff substitutions"
      description="Assign cover for an absent teacher or staff member. A teacher cannot be double-booked on the same date."
    />

    <p v-if="error" class="rounded-md bg-danger/10 p-3 text-body-sm text-danger">{{ error }}</p>
    <p v-if="notice" class="rounded-md bg-success/10 p-3 text-body-sm text-success">{{ notice }}</p>

    <VcsCard>
      <h2 class="text-body font-semibold text-text-primary">Record cover</h2>
      <div class="mt-3 grid grid-cols-1 gap-4 sm:grid-cols-2">
        <VcsSelect
          v-model="form.personType"
          label="Absent person type"
          :options="[
            { label: 'Teacher', value: 'teacher' },
            { label: 'Non-teaching staff', value: 'staff' },
          ]"
        />
        <VcsSelect
          v-model="form.absentId"
          label="Absent person"
          :options="absentOptions"
        />
        <VcsSelect
          v-model="form.substituteTeacherId"
          label="Substitute teacher"
          :options="teacherOptions"
        />
        <VcsInput v-model="form.date" label="Date" type="date" />
        <VcsSelect v-model="form.classId" label="Class" :options="classOptions" />
        <VcsInput v-model="form.reason" label="Reason" placeholder="Sick leave, training…" />
      </div>
      <VcsInput v-model="form.notes" label="Notes" class="mt-4" />
      <div class="mt-4">
        <VcsButton :loading="saving" @click="create">Save substitution</VcsButton>
      </div>
    </VcsCard>

    <VcsCard>
      <div class="flex flex-wrap items-end justify-between gap-3">
        <h2 class="text-body font-semibold text-text-primary">Cover for the day</h2>
        <div class="w-52">
          <VcsInput v-model="dateFilter" label="Date" type="date" @update:model-value="load" />
        </div>
      </div>

      <p v-if="loading" class="mt-4 text-body-sm text-text-muted">Loading…</p>
      <p v-else-if="rows.length === 0" class="mt-4 text-body-sm text-text-muted">
        No substitutions recorded for this date.
      </p>

      <VcsTable v-else class="mt-4">
        <template #header>
          <tr>
            <th>Absent</th>
            <th>Covered by</th>
            <th>Class</th>
            <th>Reason</th>
            <th>Status</th>
            <th>Actions</th>
          </tr>
        </template>
        <tr v-for="row in rows" :key="row.id">
          <td class="font-medium">{{ row.absentPersonName }}</td>
          <td>{{ row.substituteName }}</td>
          <td>{{ row.className ?? '—' }}</td>
          <td class="text-caption text-text-muted">{{ row.reason ?? '—' }}</td>
          <td><VcsStatusBadge :status="row.status" /></td>
          <td>
            <div class="flex flex-wrap gap-2">
              <VcsButton
                v-if="row.status === 'planned'"
                size="sm"
                @click="setStatus(row, 'confirmed')"
              >
                Confirm
              </VcsButton>
              <VcsButton
                v-if="row.status === 'confirmed'"
                size="sm"
                @click="setStatus(row, 'completed')"
              >
                Complete
              </VcsButton>
              <VcsButton
                v-if="row.status === 'planned' || row.status === 'confirmed'"
                size="sm"
                variant="danger"
                @click="setStatus(row, 'cancelled')"
              >
                Cancel
              </VcsButton>
            </div>
          </td>
        </tr>
      </VcsTable>
    </VcsCard>
  </div>
</template>
