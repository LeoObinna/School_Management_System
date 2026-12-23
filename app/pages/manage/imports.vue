<script setup lang="ts">
/**
 * Import pupil records (Phase 4).
 *
 * Template → upload → review → import → (if needed) undo. The browser
 * reads the chosen spreadsheet (Excel or CSV) and posts it as CSV text,
 * so nothing is written before every row has been checked. Opening
 * balances become "brought forward" bills; brothers and sisters who
 * share a parent's phone become one family.
 */
import { importsApi } from '~/services/imports'
import { academicsApi } from '~/services/academics'
import { formatApiError } from '~/utils/errors'
import { formatMoney } from '~/shared/utils/money'
import { readXlsxRows, rowsToCsv, XlsxReadError } from '~/shared/utils/xlsx-read'
import type {
  AcademicSession,
  ImportJob,
  ImportJobDetail,
  ImportJobRow,
  ImportJobStatus,
  Term,
} from '~/shared/types'

definePageMeta({ layout: 'staff', permissions: ['imports.manage'] })

const STATUS_LABELS: Record<ImportJobStatus, string> = {
  validated: 'Ready to import',
  committed: 'Imported',
  rolled_back: 'Undone',
  failed: 'Stopped part-way',
}
const STATUS_TONES: Record<ImportJobStatus, 'info' | 'success' | 'neutral' | 'danger'> = {
  validated: 'info',
  committed: 'success',
  rolled_back: 'neutral',
  failed: 'danger',
}

const loading = ref(false)
const uploading = ref(false)
const busy = ref(false)
const loadError = ref<string | null>(null)
const actionError = ref<string | null>(null)
const notice = ref<string | null>(null)

const jobs = ref<ImportJob[]>([])
const selected = ref<ImportJobDetail | null>(null)
const problemsOnly = ref(false)

const sessions = ref<AcademicSession[]>([])
const terms = ref<Term[]>([])
const sessionId = ref('')
const termId = ref('')

async function loadJobs() {
  loading.value = true
  loadError.value = null
  try {
    jobs.value = (await importsApi.list({ page: 1, perPage: 20 })).data
  } catch (error) {
    loadError.value = formatApiError(error)
  } finally {
    loading.value = false
  }
}

async function loadSessions() {
  try {
    sessions.value = (await academicsApi.listSessions({ perPage: 100 })).data
    sessionId.value = sessions.value.find((s) => s.isCurrent)?.id ?? sessions.value[0]?.id ?? ''
  } catch (error) {
    loadError.value = formatApiError(error)
  }
}

watch(sessionId, async (id) => {
  terms.value = id ? (await academicsApi.listTerms({ sessionId: id, perPage: 20 })).data : []
  termId.value = terms.value.find((t) => t.isCurrent)?.id ?? terms.value[0]?.id ?? ''
})

/** Excel is read here; CSV is sent as it is. */
async function fileToCsv(file: File): Promise<string> {
  const name = file.name.toLowerCase()
  if (name.endsWith('.csv')) return file.text()
  if (name.endsWith('.xlsx')) return rowsToCsv(await readXlsxRows(await file.arrayBuffer()))
  if (name.endsWith('.xls')) {
    throw new XlsxReadError('This is an old Excel (.xls) file. Open it in Excel and save it as .xlsx, then try again.')
  }
  throw new XlsxReadError('Choose an Excel (.xlsx) or CSV file.')
}

async function onFileChosen(event: Event) {
  const input = event.target as HTMLInputElement
  const file = input.files?.[0]
  if (!file) return
  actionError.value = null
  notice.value = null
  uploading.value = true
  try {
    const csv = await fileToCsv(file)
    selected.value = await importsApi.create({
      filename: file.name,
      csv,
      sessionId: sessionId.value || undefined,
      termId: termId.value || undefined,
    })
    problemsOnly.value = selected.value.errorRows > 0
    notice.value = selected.value.errorRows > 0
      ? `Checked ${selected.value.totalRows} rows: ${selected.value.validRows} ready, ${selected.value.errorRows} need fixing. Nothing has been saved yet.`
      : `Checked ${selected.value.totalRows} rows: all ready. Nothing has been saved yet; review and import below.`
    await loadJobs()
  } catch (error) {
    actionError.value = error instanceof XlsxReadError ? error.message : formatApiError(error)
  } finally {
    uploading.value = false
    input.value = ''
  }
}

async function openJob(job: ImportJob) {
  actionError.value = null
  try {
    selected.value = await importsApi.get(job.id)
    problemsOnly.value = false
  } catch (error) {
    actionError.value = formatApiError(error)
  }
}

const summary = computed(() => selected.value?.summary ?? null)

function confirmText(job: ImportJobDetail): string {
  const s = job.summary
  const parts = [`Import ${job.validRows} pupil(s)`]
  if (s) {
    if (s.newFamilies) parts.push(`form ${s.newFamilies} new famil${s.newFamilies === 1 ? 'y' : 'ies'}`)
    if (s.newGuardians) parts.push(`add ${s.newGuardians} guardians`)
    if (s.placed && job.termName) parts.push(`place ${s.placed} in their classes for ${job.termName}, ${job.sessionName}`)
    if (s.withBalance) parts.push(`issue ${s.withBalance} opening balance bills totalling ${formatMoney(s.openingBalanceKobo)}`)
  }
  const rest = job.errorRows > 0 ? `\n\n${job.errorRows} row(s) with problems will be left out.` : ''
  return `${parts.join(', ')}?${rest}`
}

async function commitSelected() {
  if (!selected.value) return
  if (!window.confirm(confirmText(selected.value))) return
  busy.value = true
  actionError.value = null
  try {
    selected.value = await importsApi.commit(selected.value.id)
    const c = selected.value.created
    notice.value = c
      ? `Imported ${c.pupils} pupils and ${c.guardians} new guardians in ${c.families} new household records, with ${c.openingBalances} opening balances.`
      : `Imported ${selected.value.committedRows} pupils.`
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
      'Undo this batch? The pupils, new guardians, new household records, class places and opening balances it created will be removed. This is refused once any of its pupils has payments, attendance, scores or other bills.',
    )
  ) {
    return
  }
  busy.value = true
  actionError.value = null
  try {
    selected.value = await importsApi.rollback(selected.value.id)
    notice.value = 'Batch undone.'
    await loadJobs()
  } catch (error) {
    actionError.value = formatApiError(error)
  } finally {
    busy.value = false
  }
}

// --- Row display ----------------------------------------------------------

interface RowView {
  admissionNumber: string | null
  firstName: string
  lastName: string
  className: string | null
  familyName: string | null
  existingFamilyId: string | null
  isFamily?: boolean
  guardians: Array<{ firstName: string; lastName: string; relationship: string; existingParentId: string | null }>
  openingBalanceKobo: number
}

function view(row: ImportJobRow): RowView | null {
  return row.normalized as RowView | null
}

function rawName(row: ImportJobRow): string {
  const r = row.raw
  return `${r.first_name ?? r.firstname ?? ''} ${r.last_name ?? r.surname ?? r.lastname ?? ''}`.trim() || '—'
}

const visibleRows = computed(() =>
  (selected.value?.rows ?? []).filter((row) => !problemsOnly.value || row.errors.length > 0),
)

function errorReportUrl(id: string, format: 'csv' | 'xlsx'): string {
  return `/api/v1/imports/${id}/errors?format=${format}`
}

function fmtDate(value: string): string {
  return new Date(value).toLocaleString('en-NG')
}

onMounted(() => {
  void loadJobs()
  void loadSessions()
})
</script>

<template>
  <div class="space-y-6">
    <VcsPageHeader
      title="Import pupil records"
      description="Bring existing pupils in from a spreadsheet: their class, parents, family and what they owe. Every row is checked first; nothing is saved until you import."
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

    <div class="grid gap-6 lg:grid-cols-2">
      <VcsCard title="1. Fill in the template">
        <ul class="list-disc space-y-1.5 pl-5 text-body-sm text-text-secondary">
          <li>One row per pupil. Only first and last name are required.</li>
          <li>Write the class as it is named here, for example <em>Primary 2</em> or <em>JSS 1</em>. <em>P2</em> and <em>JS1</em> also work.</li>
          <li>Brothers and sisters with the same parent phone number become one family with one bill. Use the <em>family</em> column to group pupils without a shared phone.</li>
          <li>A parent already in the system is linked by their phone or email, not added twice.</li>
          <li><em>opening_balance</em> is what the pupil owed before this system, in naira. It appears on the family bill as brought forward.</li>
          <li>Leave <em>admission_number</em> blank to have one given automatically. Dates can be written 14/03/2018.</li>
        </ul>
        <div class="mt-4 flex flex-wrap gap-2">
          <a
            href="/api/v1/imports/template?format=xlsx"
            class="inline-flex items-center rounded-md bg-brand-primary px-4 py-2 text-body-sm font-medium text-white hover:opacity-90"
          >
            Download Excel template
          </a>
          <a
            href="/api/v1/imports/template?format=csv"
            class="inline-flex items-center rounded-md border border-border-default px-4 py-2 text-body-sm font-medium text-text-primary hover:bg-surface-subtle"
          >
            CSV template
          </a>
        </div>
      </VcsCard>

      <VcsCard title="2. Upload and check">
        <div class="grid gap-4 sm:grid-cols-2">
          <VcsSelect
            v-model="sessionId"
            label="Place pupils in session"
            :options="sessions.map((s) => ({ value: s.id, label: s.name }))"
          />
          <VcsSelect
            v-model="termId"
            label="Term"
            :options="terms.map((t) => ({ value: t.id, label: t.name }))"
          />
        </div>
        <div class="mt-4 flex flex-wrap items-center gap-3">
          <label
            class="inline-flex cursor-pointer items-center rounded-md bg-brand-primary px-4 py-2 text-body-sm font-medium text-white hover:opacity-90"
            :class="uploading ? 'pointer-events-none opacity-60' : ''"
          >
            {{ uploading ? 'Checking…' : 'Choose spreadsheet' }}
            <input
              type="file"
              accept=".xlsx,.csv,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
              class="sr-only"
              :disabled="uploading"
              @change="onFileChosen"
            />
          </label>
          <p class="text-caption text-text-muted">Excel (.xlsx) or CSV, up to 500 pupils per file.</p>
        </div>
      </VcsCard>
    </div>

    <VcsCard v-if="selected" :title="selected.filename">
      <div class="flex flex-wrap items-start justify-between gap-3">
        <div class="space-y-1 text-body-sm text-text-secondary">
          <p class="flex items-center gap-2">
            <VcsBadge :tone="STATUS_TONES[selected.status]" pill>{{ STATUS_LABELS[selected.status] }}</VcsBadge>
            <span v-if="selected.sessionName">
              Placing in {{ selected.termName ? `${selected.termName}, ` : '' }}{{ selected.sessionName }}
            </span>
          </p>
          <p v-if="selected.ignoredColumns.length" class="text-caption text-text-muted">
            Columns not in the template were ignored: {{ selected.ignoredColumns.join(', ') }}.
          </p>
          <p v-if="selected.failure" class="text-caption text-danger">{{ selected.failure }}</p>
        </div>
        <div class="flex flex-wrap gap-2">
          <VcsButton
            v-if="selected.status === 'validated' && selected.validRows > 0"
            :disabled="busy"
            @click="commitSelected"
          >
            {{ busy ? 'Importing…' : `Import ${selected.validRows} pupil${selected.validRows === 1 ? '' : 's'}` }}
          </VcsButton>
          <VcsButton
            v-if="selected.status === 'committed' || selected.status === 'failed'"
            variant="secondary"
            :disabled="busy"
            @click="rollbackSelected"
          >
            Undo batch
          </VcsButton>
          <a
            v-if="selected.rows.some((row) => row.errors.length > 0)"
            :href="errorReportUrl(selected.id, 'xlsx')"
            class="inline-flex items-center rounded-md border border-border-default px-4 py-2 text-body-sm font-medium text-text-primary hover:bg-surface-subtle"
          >
            Download problems
          </a>
        </div>
      </div>

      <div v-if="summary" class="mt-5 grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
        <VcsStatCard
          label="Pupils ready"
          :value="`${summary.valid} of ${summary.total}`"
          :hint="summary.errors ? `${summary.errors} need fixing` : 'No problems found'"
        />
        <VcsStatCard
          label="Families"
          :value="summary.newFamilies + summary.existingFamilies"
          :hint="`${summary.newFamilies} new · ${summary.existingFamilies} already here${summary.oneChildHouseholds ? ` · ${summary.oneChildHouseholds} one-child home${summary.oneChildHouseholds === 1 ? '' : 's'} (not families)` : ''}`"
        />
        <VcsStatCard
          label="Guardians"
          :value="summary.newGuardians + summary.existingGuardians"
          :hint="`${summary.newGuardians} new · ${summary.existingGuardians} linked`"
        />
        <VcsStatCard label="Placed in a class" :value="summary.placed" :hint="`${summary.valid - summary.placed} without a class`" />
        <VcsStatCard
          label="Opening balances"
          :value="formatMoney(summary.openingBalanceKobo)"
          :hint="`${summary.withBalance} pupil${summary.withBalance === 1 ? '' : 's'} owing`"
        />
      </div>

      <div class="mt-5 flex items-center justify-between gap-3">
        <h3 class="text-body font-semibold text-text-primary">Rows</h3>
        <label v-if="selected.rows.some((r) => r.errors.length)" class="flex items-center gap-2 text-body-sm text-text-secondary">
          <input v-model="problemsOnly" type="checkbox" class="rounded border-border-default" />
          Only rows with problems
        </label>
      </div>
      <VcsTable class="mt-2">
        <template #caption>Rows in this file</template>
        <template #header>
          <tr>
            <th scope="col">Line</th>
            <th scope="col">Pupil</th>
            <th scope="col">Class</th>
            <th scope="col">Family</th>
            <th scope="col">Guardians</th>
            <th scope="col" class="text-right">Owes</th>
            <th scope="col">Check</th>
          </tr>
        </template>
        <tr v-for="row in visibleRows" :key="row.id" :class="row.errors.length ? 'bg-danger/5' : ''">
          <td class="whitespace-nowrap align-top">{{ row.rowNumber }}</td>
          <td class="align-top">
            <template v-if="view(row)">
              <span class="font-medium text-text-primary">{{ view(row)!.firstName }} {{ view(row)!.lastName }}</span>
              <span class="block text-caption text-text-muted">{{ view(row)!.admissionNumber ?? 'Number given on import' }}</span>
            </template>
            <span v-else>{{ rawName(row) }}</span>
          </td>
          <td class="whitespace-nowrap align-top">{{ view(row)?.className ?? (view(row) ? 'Not placed' : row.raw.class || '—') }}</td>
          <td class="align-top">
            <template v-if="view(row)?.familyName && view(row)!.isFamily !== false">
              {{ view(row)!.familyName }}
              <span v-if="view(row)!.existingFamilyId" class="block text-caption text-text-muted">already here</span>
            </template>
            <span v-else-if="view(row)?.familyName" class="text-text-muted">One child, not a family</span>
            <span v-else class="text-text-muted">—</span>
          </td>
          <td class="align-top text-body-sm">
            <template v-if="view(row)?.guardians.length">
              <span v-for="g in view(row)!.guardians" :key="`${g.firstName}${g.lastName}`" class="block">
                {{ g.firstName }} {{ g.lastName }}
                <span class="text-caption text-text-muted">({{ g.relationship }}{{ g.existingParentId ? ', linked' : '' }})</span>
              </span>
            </template>
            <span v-else class="text-text-muted">—</span>
          </td>
          <td class="whitespace-nowrap text-right align-top">
            {{ view(row)?.openingBalanceKobo ? formatMoney(view(row)!.openingBalanceKobo) : '—' }}
          </td>
          <td class="align-top text-caption">
            <ul v-if="row.errors.length" class="list-disc space-y-0.5 pl-4 text-danger">
              <li v-for="e in row.errors" :key="e">{{ e }}</li>
            </ul>
            <span v-else-if="row.status === 'committed'" class="text-success">Imported</span>
            <span v-else-if="row.status === 'rolled_back'" class="text-text-muted">Undone</span>
            <span v-else class="text-success">Ready</span>
          </td>
        </tr>
      </VcsTable>
    </VcsCard>

    <VcsCard v-if="loading" flush>
      <div class="p-6">
        <VcsLoadingState variant="rows" :count="3" label="Loading earlier imports" />
      </div>
    </VcsCard>
    <VcsCard v-else-if="jobs.length === 0" flush>
      <VcsEmptyState title="No imports yet." />
    </VcsCard>
    <VcsTable v-else>
      <template #caption>Earlier imports</template>
      <template #header>
        <tr>
          <th scope="col">File</th>
          <th scope="col">Status</th>
          <th scope="col">Rows</th>
          <th scope="col">By</th>
          <th scope="col">Created</th>
          <th scope="col" class="text-right"><span class="sr-only">Actions</span></th>
        </tr>
      </template>
      <tr v-for="job in jobs" :key="job.id">
        <td class="font-medium text-text-primary">{{ job.filename }}</td>
        <td class="whitespace-nowrap">
          <VcsBadge :tone="STATUS_TONES[job.status]" pill>{{ STATUS_LABELS[job.status] }}</VcsBadge>
        </td>
        <td class="whitespace-nowrap text-caption text-text-secondary">
          {{ job.status === 'committed' ? `${job.committedRows} imported` : `${job.validRows} ready / ${job.errorRows} problems` }}
        </td>
        <td class="whitespace-nowrap text-caption text-text-secondary">{{ job.createdByName ?? '—' }}</td>
        <td class="whitespace-nowrap text-caption text-text-secondary">{{ fmtDate(job.createdAt) }}</td>
        <td class="text-right">
          <VcsButton variant="secondary" @click="openJob(job)">Open</VcsButton>
        </td>
      </tr>
    </VcsTable>
  </div>
</template>
