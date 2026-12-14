<script setup lang="ts">
/**
 * Staged CSV import (Phase 9).
 *
 * Upload → review → commit → (if needed) rollback. The browser reads the
 * chosen CSV as text and posts it, so nothing is written to storage
 * before validation. Error reports download as CSV/XLSX from the API.
 */
import { importsApi } from '~/services/imports'
import { formatApiError } from '~/utils/errors'
import type { ImportJob, ImportJobDetail, ImportJobStatus } from '~/shared/types'

definePageMeta({ layout: 'staff', permissions: ['imports.manage'] })

const STATUS_LABELS: Record<ImportJobStatus, string> = {
  validated: 'Awaiting review',
  committed: 'Committed',
  rolled_back: 'Rolled back',
  failed: 'Failed',
}

const loading = ref(false)
const uploading = ref(false)
const busy = ref(false)
const loadError = ref<string | null>(null)
const actionError = ref<string | null>(null)
const notice = ref<string | null>(null)

const jobs = ref<ImportJob[]>([])
const selected = ref<ImportJobDetail | null>(null)
const fileInput = ref<HTMLInputElement | null>(null)

async function loadJobs() {
  loading.value = true
  loadError.value = null
  try {
    const result = await importsApi.list({ page: 1, perPage: 20 })
    jobs.value = result.data
  } catch (error) {
    loadError.value = formatApiError(error)
  } finally {
    loading.value = false
  }
}

async function onFileChosen(event: Event) {
  const input = event.target as HTMLInputElement
  const file = input.files?.[0]
  if (!file) return
  actionError.value = null
  notice.value = null
  if (!file.name.toLowerCase().endsWith('.csv')) {
    actionError.value = 'Choose a CSV file. Export the spreadsheet as CSV UTF-8 first.'
    input.value = ''
    return
  }
  uploading.value = true
  try {
    const csv = await file.text()
    selected.value = await importsApi.create({ filename: file.name, csv })
    notice.value = `Staged ${selected.value.totalRows} row(s): ${selected.value.validRows} valid, ${selected.value.errorRows} with errors.`
    await loadJobs()
  } catch (error) {
    actionError.value = formatApiError(error)
  } finally {
    uploading.value = false
    input.value = ''
  }
}

async function openJob(job: ImportJob) {
  actionError.value = null
  try {
    selected.value = await importsApi.get(job.id)
  } catch (error) {
    actionError.value = formatApiError(error)
  }
}

async function commitSelected() {
  if (!selected.value) return
  if (!window.confirm(`Commit ${selected.value.validRows} valid row(s)?`)) return
  busy.value = true
  actionError.value = null
  try {
    selected.value = await importsApi.commit(selected.value.id)
    notice.value = `Committed ${selected.value.committedRows} student record(s).`
    await loadJobs()
  } catch (error) {
    actionError.value = formatApiError(error)
    await openJob(selected.value)
  } finally {
    busy.value = false
  }
}

async function rollbackSelected() {
  if (!selected.value) return
  if (
    !window.confirm(
      'Roll back this batch? The students it created will be deleted. Batches whose students already have an enrolment cannot be rolled back.',
    )
  ) {
    return
  }
  busy.value = true
  actionError.value = null
  try {
    selected.value = await importsApi.rollback(selected.value.id)
    notice.value = 'Batch rolled back.'
    await loadJobs()
  } catch (error) {
    actionError.value = formatApiError(error)
  } finally {
    busy.value = false
  }
}

function errorReportUrl(id: string, format: 'csv' | 'xlsx'): string {
  return `/api/v1/imports/${id}/errors?format=${format}`
}

function fmtDate(value: string): string {
  return new Date(value).toLocaleString()
}

onMounted(() => {
  void loadJobs()
})
</script>

<template>
  <div class="space-y-6">
    <VcsPageHeader
      title="Staged import"
      description="Upload a CSV, review every row, then commit. Nothing is written until you commit."
    />

    <p v-if="notice" class="rounded-md bg-success/10 p-3 text-body-sm text-success" @click="notice = null">
      {{ notice }}
    </p>
    <p v-if="actionError" class="rounded-md bg-danger/10 p-3 text-body-sm text-danger" @click="actionError = null">
      {{ actionError }}
    </p>
    <p v-if="loadError" class="rounded-md bg-danger/10 p-3 text-body-sm text-danger">
      {{ loadError }}
    </p>

    <VcsCard title="Upload">
      <div class="flex flex-wrap items-center gap-4">
        <input
          ref="fileInput"
          type="file"
          accept=".csv,text/csv"
          class="block text-body-sm text-text-secondary file:mr-3 file:rounded-md file:border-0 file:bg-brand-primary file:px-4 file:py-2 file:text-body-sm file:font-medium file:text-white"
          :disabled="uploading"
          @change="onFileChosen"
        />
        <p class="text-caption text-text-muted">
          Columns: admission_number, first_name, last_name, other_names, gender,
          date_of_birth, status. Save spreadsheets as CSV UTF-8.
        </p>
        <VcsButton v-if="uploading" variant="secondary" disabled>Validating…</VcsButton>
      </div>
    </VcsCard>

    <VcsCard v-if="selected" :title="selected.filename">
      <div class="flex flex-wrap items-center justify-between gap-3">
        <div class="text-body-sm text-text-secondary">
          <p>
            Status: <span class="font-medium text-text-primary">{{ STATUS_LABELS[selected.status] }}</span>
          </p>
          <p class="mt-1">
            {{ selected.totalRows }} row(s) · {{ selected.validRows }} valid ·
            {{ selected.errorRows }} error(s) · {{ selected.committedRows }} committed
          </p>
        </div>
        <div class="flex flex-wrap gap-2">
          <VcsButton
            v-if="selected.status === 'validated' && selected.validRows > 0"
            :disabled="busy"
            @click="commitSelected"
          >
            Commit valid rows
          </VcsButton>
          <VcsButton
            v-if="selected.status === 'committed'"
            variant="secondary"
            :disabled="busy"
            @click="rollbackSelected"
          >
            Roll back batch
          </VcsButton>
          <a
            v-if="selected.errorRows > 0 || selected.rows.some((row) => row.errors.length > 0)"
            :href="errorReportUrl(selected.id, 'csv')"
            class="inline-flex items-center rounded-md border border-border-default px-4 py-2 text-body-sm font-medium text-text-primary hover:bg-surface-subtle"
          >
            Error report (CSV)
          </a>
        </div>
      </div>

      <VcsTable class="mt-4">
        <template #caption>Staged rows</template>
        <template #header>
          <tr>
            <th scope="col">Line</th>
            <th scope="col">Admission no.</th>
            <th scope="col">Name</th>
            <th scope="col">Status</th>
            <th scope="col">Errors</th>
          </tr>
        </template>
        <tr v-for="row in selected.rows" :key="row.id">
          <td class="whitespace-nowrap">{{ row.rowNumber }}</td>
          <td class="whitespace-nowrap">{{ row.raw.admission_number || '—' }}</td>
          <td>
            {{ row.raw.first_name || '—' }} {{ row.raw.last_name || '' }}
          </td>
          <td class="whitespace-nowrap">{{ row.status }}</td>
          <td class="text-caption text-danger">
            {{ row.errors.join(' ') || '—' }}
          </td>
        </tr>
      </VcsTable>
    </VcsCard>

    <VcsCard v-if="loading" flush>
      <div class="p-6">
        <VcsLoadingState variant="rows" :count="3" label="Loading import batches" />
      </div>
    </VcsCard>
    <VcsCard v-else-if="jobs.length === 0" flush>
      <VcsEmptyState title="No import batches yet." />
    </VcsCard>
    <VcsTable v-else>
      <template #caption>Import batches</template>
      <template #header>
        <tr>
          <th scope="col">File</th>
          <th scope="col">Status</th>
          <th scope="col">Rows</th>
          <th scope="col">Created</th>
          <th scope="col" class="text-right"><span class="sr-only">Actions</span></th>
        </tr>
      </template>
      <tr v-for="job in jobs" :key="job.id">
        <td class="font-medium text-text-primary">{{ job.filename }}</td>
        <td class="whitespace-nowrap">{{ STATUS_LABELS[job.status] }}</td>
        <td class="whitespace-nowrap text-caption text-text-secondary">
          {{ job.validRows }} valid / {{ job.errorRows }} errors
        </td>
        <td class="whitespace-nowrap text-caption text-text-secondary">
          {{ fmtDate(job.createdAt) }}
        </td>
        <td class="text-right">
          <VcsButton variant="secondary" @click="openJob(job)">Review</VcsButton>
        </td>
      </tr>
    </VcsTable>
  </div>
</template>
