<script setup lang="ts">
/**
 * Gate devices (Phase 6).
 *
 * Registers readers, shows the token once, rotates or revokes it, and
 * exposes the offline sync ledger so a conflict can be reviewed.
 */
import { gateDevicesApi } from '~/services/gate-devices'
import { formatApiError } from '~/utils/errors'
import type {
  GateDevice,
  GateSyncEventRecord,
} from '~/shared/types'

definePageMeta({
  layout: 'staff',
  permissions: ['gate.devices.manage'],
})

const loading = ref(false)
const error = ref<string | null>(null)
const notice = ref<string | null>(null)
const devices = ref<GateDevice[]>([])
const newToken = ref<string | null>(null)

const form = reactive({ name: '', location: '', serialNumber: '' })
const registering = ref(false)

const selectedDevice = ref<GateDevice | null>(null)
const events = ref<GateSyncEventRecord[]>([])
const eventsLoading = ref(false)

async function load() {
  loading.value = true
  error.value = null
  try {
    const result = await gateDevicesApi.list({ perPage: 100 })
    devices.value = result.data
  } catch (e) {
    error.value = formatApiError(e)
  } finally {
    loading.value = false
  }
}

onMounted(load)

async function register() {
  error.value = null
  notice.value = null
  if (!form.name.trim()) {
    error.value = 'Device name is required.'
    return
  }
  registering.value = true
  try {
    const result = await gateDevicesApi.register({
      name: form.name.trim(),
      location: form.location.trim() || undefined,
      serialNumber: form.serialNumber.trim() || undefined,
    })
    newToken.value = result.token
    form.name = ''
    form.location = ''
    form.serialNumber = ''
    notice.value =
      'Device registered. Copy the token now — it is shown only once.'
    await load()
  } catch (e) {
    error.value = formatApiError(e)
  } finally {
    registering.value = false
  }
}

async function rotate(device: GateDevice) {
  if (
    !window.confirm(
      `Rotate the token for ${device.name}? The old token stops working immediately.`,
    )
  ) {
    return
  }
  await act(async () => {
    const result = await gateDevicesApi.rotateToken(device.id)
    newToken.value = result.token
  }, 'Token rotated. Copy the new token now — it is shown only once.')
}

async function setStatus(device: GateDevice, status: 'active' | 'revoked') {
  if (
    status === 'revoked' &&
    !window.confirm(`Revoke ${device.name}? It will be refused at sync.`)
  ) {
    return
  }
  await act(
    () => gateDevicesApi.update(device.id, { status }),
    `Device ${status === 'active' ? 'reactivated' : 'revoked'}.`,
  )
}

async function act(action: () => Promise<unknown>, message: string) {
  error.value = null
  notice.value = null
  try {
    await action()
    notice.value = message
    await load()
  } catch (e) {
    error.value = formatApiError(e)
  }
}

async function toggleEvents(device: GateDevice) {
  if (selectedDevice.value?.id === device.id) {
    selectedDevice.value = null
    events.value = []
    return
  }
  selectedDevice.value = device
  eventsLoading.value = true
  error.value = null
  try {
    const result = await gateDevicesApi.events(device.id, { perPage: 25 })
    events.value = result.data
  } catch (e) {
    error.value = formatApiError(e)
  } finally {
    eventsLoading.value = false
  }
}

function formatTime(value: string | null): string {
  if (!value) return 'Never'
  return new Date(value).toLocaleString('en-NG')
}
</script>

<template>
  <div class="space-y-6">
    <VcsPageHeader
      title="Gate devices"
      description="Register gate readers and review their offline sync ledger. Student releases are always refused offline and must be verified at the gate."
    />

    <p v-if="error" class="rounded-md bg-danger/10 p-3 text-body-sm text-danger">
      {{ error }}
    </p>
    <p v-if="notice" class="rounded-md bg-success/10 p-3 text-body-sm text-success">
      {{ notice }}
    </p>

    <div
      v-if="newToken"
      class="rounded-md border border-warning/40 bg-warning/10 p-4"
    >
      <p class="text-body-sm font-semibold text-text-primary">
        Device token — shown once
      </p>
      <p class="mt-1 break-all font-mono text-body-sm text-text-primary">
        {{ newToken }}
      </p>
      <div class="mt-3">
        <VcsButton size="sm" variant="secondary" @click="newToken = null">
          I have copied it
        </VcsButton>
      </div>
    </div>

    <VcsCard>
      <h2 class="text-body font-semibold text-text-primary">Register device</h2>
      <div class="mt-3 grid grid-cols-1 gap-4 sm:grid-cols-3">
        <VcsInput v-model="form.name" label="Name" placeholder="Main gate reader" />
        <VcsInput v-model="form.location" label="Location" placeholder="Main gate" />
        <VcsInput v-model="form.serialNumber" label="Serial number" />
      </div>
      <div class="mt-4">
        <VcsButton :loading="registering" @click="register">
          Register
        </VcsButton>
      </div>
    </VcsCard>

    <VcsCard>
      <h2 class="text-body font-semibold text-text-primary">Devices</h2>

      <p v-if="loading" class="mt-4 text-body-sm text-text-muted">Loading…</p>
      <p v-else-if="devices.length === 0" class="mt-4 text-body-sm text-text-muted">
        No gate devices registered yet.
      </p>

      <VcsTable v-else class="mt-4">
        <template #header>
          <tr>
            <th>Device</th>
            <th>Status</th>
            <th>Token</th>
            <th>Last seen</th>
            <th>Actions</th>
          </tr>
        </template>
        <tr v-for="device in devices" :key="device.id">
          <td>
            <p class="font-medium">{{ device.name }}</p>
            <p class="text-caption text-text-muted">
              {{ device.location ?? '—' }} · {{ device.serialNumber ?? 'no serial' }}
            </p>
          </td>
          <td><VcsStatusBadge :status="device.status" /></td>
          <td class="font-mono text-caption">{{ device.tokenPrefix }}…</td>
          <td>{{ formatTime(device.lastSeenAt) }}</td>
          <td>
            <div class="flex flex-wrap gap-2">
              <VcsButton size="sm" variant="secondary" @click="rotate(device)">
                Rotate token
              </VcsButton>
              <VcsButton
                size="sm"
                :variant="device.status === 'active' ? 'danger' : 'secondary'"
                @click="setStatus(device, device.status === 'active' ? 'revoked' : 'active')"
              >
                {{ device.status === 'active' ? 'Revoke' : 'Reactivate' }}
              </VcsButton>
              <VcsButton size="sm" variant="ghost" @click="toggleEvents(device)">
                {{ selectedDevice?.id === device.id ? 'Hide log' : 'Sync log' }}
              </VcsButton>
            </div>
          </td>
        </tr>
      </VcsTable>
    </VcsCard>

    <VcsCard v-if="selectedDevice">
      <h2 class="text-body font-semibold text-text-primary">
        Sync ledger — {{ selectedDevice.name }}
      </h2>
      <p v-if="eventsLoading" class="mt-3 text-body-sm text-text-muted">
        Loading…
      </p>
      <p v-else-if="events.length === 0" class="mt-3 text-body-sm text-text-muted">
        No offline events recorded for this device.
      </p>
      <VcsTable v-else class="mt-3">
        <template #header>
          <tr>
            <th>Event</th>
            <th>Movement</th>
            <th>Occurred</th>
            <th>Result</th>
            <th>Reason</th>
          </tr>
        </template>
        <tr v-for="event in events" :key="event.id">
          <td class="font-mono text-caption">{{ event.clientEventId }}</td>
          <td class="capitalize">
            {{ event.eventType.replace('_', ' ') }} · {{ event.direction }}
          </td>
          <td>{{ formatTime(event.occurredAt) }}</td>
          <td><VcsStatusBadge :status="event.status" /></td>
          <td class="text-caption text-text-muted">{{ event.reason ?? '—' }}</td>
        </tr>
      </VcsTable>
    </VcsCard>
  </div>
</template>
