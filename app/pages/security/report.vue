<script setup lang="ts">
/**
 * Staff incident reporting + emergency head-count (requirements §5.3,
 * §6.9, §7.3-F). Teachers hold `security.incidents.report` and
 * `security.emergency.respond`; the server scopes incident reads to the
 * incidents they reported and head-counts to their own classes.
 */
import { securityApi } from '~/services/security'
import { academicsApi } from '~/services/academics'
import { formatApiError } from '~/utils/errors'
import type {
  EmergencyAlertItem,
  IncidentReportItem,
  IncidentSeverity,
} from '~/shared/types'

definePageMeta({
  layout: 'staff',
  permissions: ['security.incidents.report'],
})

const loading = ref(false)
const error = ref<string | null>(null)
const notice = ref<string | null>(null)

const incidents = ref<IncidentReportItem[]>([])
const activeEmergency = ref<EmergencyAlertItem | null>(null)
const classOptions = ref<Array<{ label: string; value: string }>>([])
const photo = ref<File | null>(null)

const form = reactive({
  title: '',
  description: '',
  severity: 'medium' as IncidentSeverity,
  location: '',
  escalated: false,
})

const headcount = reactive({
  classId: '',
  expectedCount: '0',
  presentCount: '0',
})

async function load() {
  loading.value = true
  error.value = null
  try {
    const [mine, emergency, classes] = await Promise.all([
      securityApi.incidents.list({ perPage: 50, order: 'desc' }),
      securityApi.emergency.list({ perPage: 1, order: 'desc', status: 'active' }),
      academicsApi.listClasses({ perPage: 100 }),
    ])
    incidents.value = mine.data
    activeEmergency.value = emergency.data[0] ?? null
    classOptions.value = classes.data.map((c) => ({ label: c.name, value: c.id }))
  } catch (e) {
    error.value = formatApiError(e)
  } finally {
    loading.value = false
  }
}

onMounted(() => {
  void load()
})

function onPhoto(e: Event) {
  const input = e.target as HTMLInputElement
  photo.value = input.files?.[0] ?? null
}

async function submit() {
  if (!form.title.trim() || !form.description.trim()) {
    error.value = 'Title and description are required.'
    return
  }
  loading.value = true
  error.value = null
  notice.value = null
  try {
    const created = await securityApi.incidents.create({
      title: form.title,
      description: form.description,
      severity: form.severity,
      location: form.location || null,
      escalated: form.escalated,
    })
    if (photo.value) {
      const body = new FormData()
      body.append('file', photo.value)
      await securityApi.incidents.uploadPhoto(created.id, body)
    }
    Object.assign(form, {
      title: '',
      description: '',
      severity: 'medium',
      location: '',
      escalated: false,
    })
    photo.value = null
    notice.value = 'Incident reported.'
    await load()
  } catch (e) {
    error.value = formatApiError(e)
  } finally {
    loading.value = false
  }
}

async function confirmHeadcount() {
  if (!activeEmergency.value || !headcount.classId) {
    error.value = 'Select a class first.'
    return
  }
  loading.value = true
  error.value = null
  try {
    await securityApi.emergency.headcount(activeEmergency.value.id, {
      classId: headcount.classId,
      expectedCount: Number(headcount.expectedCount) || 0,
      presentCount: Number(headcount.presentCount) || 0,
    })
    notice.value = 'Head-count confirmed.'
    await load()
  } catch (e) {
    error.value = formatApiError(e)
  } finally {
    loading.value = false
  }
}

function fmtDateTime(value: string | null): string {
  return value ? new Date(value).toLocaleString('en-NG') : '—'
}
</script>

<template>
  <div class="space-y-6">
    <VcsPageHeader
      title="Report an incident"
      description="Record a safety, behaviour or welfare incident for the security log."
    />

    <p v-if="error" class="rounded-md bg-danger/10 p-3 text-body-sm text-danger">{{ error }}</p>
    <p v-if="notice" class="rounded-md bg-success/10 p-3 text-body-sm text-success">{{ notice }}</p>

    <div
      v-if="activeEmergency"
      class="rounded-lg border border-danger/40 bg-danger/10 p-4"
      role="alert"
    >
      <p class="font-semibold text-danger">
        ACTIVE EMERGENCY — {{ activeEmergency.type.toUpperCase() }}
      </p>
      <p class="mt-1 text-body-sm">{{ activeEmergency.message }}</p>
      <div class="mt-3 grid gap-3 sm:grid-cols-3">
        <VcsSelect
          v-model="headcount.classId"
          label="Class"
          :options="[{ label: '— Select —', value: '' }, ...classOptions]"
        />
        <VcsInput v-model="headcount.expectedCount" label="Expected" type="number" />
        <VcsInput v-model="headcount.presentCount" label="Present" type="number" />
      </div>
      <VcsButton class="mt-3" variant="danger" :loading="loading" @click="confirmHeadcount">
        Confirm class head-count
      </VcsButton>
    </div>

    <VcsCard>
      <h2 class="text-h5 text-text-primary">New incident</h2>
      <form class="mt-3 space-y-3" @submit.prevent="submit">
        <VcsInput v-model="form.title" label="Title" />
        <label class="block text-body-sm">
          <span class="text-text-secondary">Description</span>
          <textarea
            v-model="form.description"
            rows="4"
            class="mt-1 w-full rounded-md border border-border-default bg-surface px-3 py-2 text-body-sm"
          />
        </label>
        <VcsSelect
          v-model="form.severity"
          label="Severity"
          :options="[
            { label: 'Low', value: 'low' },
            { label: 'Medium', value: 'medium' },
            { label: 'High', value: 'high' },
            { label: 'Critical', value: 'critical' },
          ]"
        />
        <VcsInput v-model="form.location" label="Location" />
        <label class="flex items-center gap-2 text-body-sm">
          <input v-model="form.escalated" type="checkbox">
          Escalate to admin
        </label>
        <label class="block text-body-sm">
          <span class="text-text-secondary">Photo (optional)</span>
          <input type="file" accept="image/*" class="mt-1 block w-full text-body-sm" @change="onPhoto">
        </label>
        <VcsButton type="submit" :loading="loading">Report incident</VcsButton>
      </form>
    </VcsCard>

    <VcsCard>
      <h2 class="text-h5 text-text-primary">My reported incidents</h2>
      <VcsTable class="mt-3">
        <template #caption>Incidents I reported</template>
        <template #header>
          <tr>
            <th scope="col">Incident</th>
            <th scope="col">Severity</th>
            <th scope="col">Status</th>
            <th scope="col">Occurred</th>
          </tr>
        </template>
        <tr v-for="i in incidents" :key="i.id">
          <td>{{ i.title }}</td>
          <td><VcsStatusBadge :status="i.severity" /></td>
          <td><VcsStatusBadge :status="i.status" /></td>
          <td>{{ fmtDateTime(i.occurredAt) }}</td>
        </tr>
      </VcsTable>
      <VcsEmptyState v-if="incidents.length === 0" title="No incidents reported yet" />
    </VcsCard>
  </div>
</template>
