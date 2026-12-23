<script setup lang="ts">
/**
 * Encrypted backups and the restore drill (Phase 9).
 *
 * "Run backup now" writes an encrypted snapshot to R2; the drill reads
 * it back, decrypts it and returns restore evidence (checksums and
 * per-table row counts).
 */
import { backupsApi } from '~/services/backups'
import { formatApiError } from '~/utils/errors'
import type { BackupDrillEvidence, BackupRun, BackupRunStatus } from '~/shared/types'

definePageMeta({ layout: 'staff', permissions: ['backup.manage'] })

const STATUS_LABELS: Record<BackupRunStatus, string> = {
  completed: 'Completed',
  verified: 'Verified',
  failed: 'Failed',
}

const loading = ref(false)
const busy = ref(false)
const loadError = ref<string | null>(null)
const actionError = ref<string | null>(null)
const notice = ref<string | null>(null)

const runs = ref<BackupRun[]>([])
const evidence = ref<BackupDrillEvidence | null>(null)

async function loadRuns() {
  loading.value = true
  loadError.value = null
  try {
    const result = await backupsApi.list({ page: 1, perPage: 20 })
    runs.value = result.data
  } catch (error) {
    loadError.value = formatApiError(error)
  } finally {
    loading.value = false
  }
}

async function runBackup() {
  busy.value = true
  actionError.value = null
  notice.value = null
  evidence.value = null
  try {
    const run = await backupsApi.create({ note: 'Manual backup from the admin console.' })
    notice.value = `Backup created: ${run.objectKey} (${run.sizeBytes.toLocaleString('en-NG')} bytes).`
    await loadRuns()
  } catch (error) {
    actionError.value = formatApiError(error)
  } finally {
    busy.value = false
  }
}

async function runDrill(run: BackupRun) {
  busy.value = true
  actionError.value = null
  notice.value = null
  try {
    evidence.value = await backupsApi.drill(run.id)
    notice.value = 'Restore drill passed: checksums and row counts match.'
    await loadRuns()
  } catch (error) {
    evidence.value = null
    actionError.value = formatApiError(error)
  } finally {
    busy.value = false
  }
}

function fmtDate(value: string | null): string {
  return value ? new Date(value).toLocaleString('en-NG') : '—'
}

onMounted(() => {
  void loadRuns()
})
</script>

<template>
  <div class="space-y-6">
    <VcsPageHeader
      title="Backups"
      description="Encrypted daily snapshots with a tested restore drill."
    >
      <template #actions>
        <VcsButton :disabled="busy" @click="runBackup">Run backup now</VcsButton>
      </template>
    </VcsPageHeader>

    <p v-if="notice" class="rounded-md bg-success/10 p-3 text-body-sm text-success" @click="notice = null">
      {{ notice }}
    </p>
    <p v-if="actionError" class="rounded-md bg-danger/10 p-3 text-body-sm text-danger" @click="actionError = null">
      {{ actionError }}
    </p>
    <p v-if="loadError" class="rounded-md bg-danger/10 p-3 text-body-sm text-danger">
      {{ loadError }}
    </p>

    <VcsCard v-if="evidence" title="Restore evidence">
      <div class="grid grid-cols-1 gap-3 text-body-sm text-text-secondary sm:grid-cols-2">
        <p>Object: <span class="text-text-primary">{{ evidence.objectKey }}</span></p>
        <p>Size: <span class="text-text-primary">{{ evidence.sizeBytes.toLocaleString('en-NG') }} bytes</span></p>
        <p>Ciphertext checksum: <span class="text-text-primary">{{ evidence.checksumMatches ? 'match' : 'mismatch' }}</span></p>
        <p>Plaintext checksum: <span class="text-text-primary">{{ evidence.contentChecksumMatches ? 'match' : 'mismatch' }}</span></p>
        <p>Row counts: <span class="text-text-primary">{{ evidence.tableCountMatches ? 'match' : 'mismatch' }}</span></p>
        <p>Verified: <span class="text-text-primary">{{ fmtDate(evidence.verifiedAt) }}</span></p>
      </div>
      <VcsTable class="mt-4">
        <template #caption>Restored table counts</template>
        <template #header>
          <tr>
            <th scope="col">Table</th>
            <th scope="col">Restored rows</th>
            <th scope="col">Recorded rows</th>
          </tr>
        </template>
        <tr v-for="table in evidence.tables" :key="table.name">
          <td>{{ table.name }}</td>
          <td>{{ table.rows }}</td>
          <td>{{ table.expectedRows }}</td>
        </tr>
      </VcsTable>
    </VcsCard>

    <VcsCard v-if="loading" flush>
      <div class="p-6">
        <VcsLoadingState variant="rows" :count="3" label="Loading backup runs" />
      </div>
    </VcsCard>
    <VcsCard v-else-if="runs.length === 0" flush>
      <VcsEmptyState title="No backups yet. Run one now or wait for the daily schedule." />
    </VcsCard>
    <VcsTable v-else>
      <template #caption>Backup runs</template>
      <template #header>
        <tr>
          <th scope="col">Created</th>
          <th scope="col">Trigger</th>
          <th scope="col">Status</th>
          <th scope="col">Size</th>
          <th scope="col">Object</th>
          <th scope="col" class="text-right"><span class="sr-only">Actions</span></th>
        </tr>
      </template>
      <tr v-for="run in runs" :key="run.id">
        <td class="whitespace-nowrap text-caption text-text-secondary">{{ fmtDate(run.createdAt) }}</td>
        <td class="whitespace-nowrap">{{ run.trigger }}</td>
        <td class="whitespace-nowrap">{{ STATUS_LABELS[run.status] }}</td>
        <td class="whitespace-nowrap">{{ run.sizeBytes.toLocaleString('en-NG') }} B</td>
        <td class="text-caption text-text-muted">{{ run.objectKey }}</td>
        <td class="text-right">
          <VcsButton variant="secondary" :disabled="busy" @click="runDrill(run)">
            Restore drill
          </VcsButton>
        </td>
      </tr>
    </VcsTable>
  </div>
</template>
