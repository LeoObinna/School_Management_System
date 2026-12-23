<script setup lang="ts">
/**
 * Parent pick-up authorisations (requirements §5.7 / §6.3 / §7.3-F).
 * A parent registers the people allowed to collect their child; the
 * school verifies each one before the gate may release the child.
 */
import { securityApi } from '~/services/security'
import { parentsApi } from '~/services/parents'
import { formatApiError } from '~/utils/errors'
import type { ParentChildSummary, PickupAuthorizationItem } from '~/shared/types'

definePageMeta({
  layout: 'portal',
  permissions: ['security.pickup.request'],
})

const loading = ref(false)
const error = ref<string | null>(null)
const notice = ref<string | null>(null)
const children = ref<ParentChildSummary[]>([])
const pickups = ref<PickupAuthorizationItem[]>([])
const photo = ref<File | null>(null)

const form = reactive({
  studentId: '',
  name: '',
  relationship: '',
  phone: '',
  isOneTime: false,
})

async function load() {
  loading.value = true
  error.value = null
  try {
    const [kids, list] = await Promise.all([
      parentsApi.listMyChildren(),
      securityApi.pickup.list({ perPage: 100, order: 'desc' }),
    ])
    children.value = kids.data
    pickups.value = list.data
    if (!form.studentId && kids.data[0]) form.studentId = kids.data[0].studentId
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
  if (!form.studentId || !form.name.trim()) {
    error.value = 'Choose a child and enter the person’s name.'
    return
  }
  loading.value = true
  error.value = null
  notice.value = null
  try {
    const created = await securityApi.pickup.create({
      studentId: form.studentId,
      name: form.name,
      relationship: form.relationship || 'Guardian',
      phone: form.phone || '',
      isOneTime: form.isOneTime,
    })
    if (photo.value) {
      const body = new FormData()
      body.append('file', photo.value)
      await securityApi.pickup.uploadPhoto(created.id, body)
    }
    Object.assign(form, {
      studentId: children.value[0]?.studentId ?? '',
      name: '',
      relationship: '',
      phone: '',
      isOneTime: false,
    })
    photo.value = null
    notice.value = 'Pick-up person submitted for school verification.'
    await load()
  } catch (e) {
    error.value = formatApiError(e)
  } finally {
    loading.value = false
  }
}

function fmtDate(value: string | null): string {
  return value ? new Date(value).toLocaleDateString('en-NG') : '—'
}
</script>

<template>
  <div class="space-y-6">
    <VcsPageHeader
      title="Pick-up authorisations"
      description="Register the people allowed to collect your child. The school verifies each person before release."
    />

    <p v-if="error" class="rounded-md bg-danger/10 p-3 text-body-sm text-danger">{{ error }}</p>
    <p v-if="notice" class="rounded-md bg-success/10 p-3 text-body-sm text-success">{{ notice }}</p>

    <VcsCard>
      <h2 class="text-h5 text-text-primary">Add a pick-up person</h2>
      <form class="mt-3 grid gap-3 sm:grid-cols-2" @submit.prevent="submit">
        <VcsSelect
          v-model="form.studentId"
          label="Child"
          :options="children.map((c) => ({
            label: `${c.firstName} ${c.lastName} (${c.admissionNumber})`,
            value: c.studentId,
          }))"
        />
        <VcsInput v-model="form.name" label="Full name" />
        <VcsInput v-model="form.relationship" label="Relationship" placeholder="Mother, uncle, driver…" />
        <VcsInput v-model="form.phone" label="Phone" type="tel" />
        <label class="flex items-center gap-2 text-body-sm">
          <input v-model="form.isOneTime" type="checkbox">
          One-time authorisation
        </label>
        <label class="block text-body-sm">
          <span class="text-text-secondary">Photo (optional)</span>
          <input type="file" accept="image/*" class="mt-1 block w-full text-body-sm" @change="onPhoto">
        </label>
        <div class="sm:col-span-2">
          <VcsButton type="submit" :loading="loading">Submit for verification</VcsButton>
        </div>
      </form>
    </VcsCard>

    <VcsCard>
      <h2 class="text-h5 text-text-primary">Registered pick-up persons</h2>
      <VcsTable class="mt-3">
        <template #caption>Your pick-up authorisations</template>
        <template #header>
          <tr>
            <th scope="col">Child</th>
            <th scope="col">Person</th>
            <th scope="col">Relationship</th>
            <th scope="col">Status</th>
            <th scope="col">Valid until</th>
          </tr>
        </template>
        <tr v-for="p in pickups" :key="p.id">
          <td>{{ p.studentName }}</td>
          <td>
            {{ p.name }}
            <span v-if="p.isOneTime" class="text-text-muted"> · one-time</span>
          </td>
          <td>{{ p.relationship }}</td>
          <td><VcsStatusBadge :status="p.status" /></td>
          <td>{{ fmtDate(p.validUntil) }}</td>
        </tr>
      </VcsTable>
      <VcsEmptyState v-if="pickups.length === 0" title="No pick-up persons registered yet" />
    </VcsCard>
  </div>
</template>
