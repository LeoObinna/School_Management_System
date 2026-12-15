<script setup lang="ts">
/**
 * StatusChecker — public application status lookup (Phase 18C).
 *
 * Requires the application number plus the guardian email or phone used
 * on the application. Any mismatch shows one generic "not found" state —
 * the API never reveals which factor failed.
 */
import { fetchPublicApplicationStatus, uploadPublicAdmissionDocument } from '~/services/public'
import type { AdmissionStatusResponse } from '~/shared/schemas/public'

const applicationNumber = ref('')
const guardianEmail = ref('')
const guardianPhone = ref('')
const checking = ref(false)
const notFound = ref(false)
const errorMessage = ref('')
const result = ref<AdmissionStatusResponse | null>(null)

const DOCUMENT_TYPES = [
  { value: 'birth_certificate', label: 'Birth certificate' },
  { value: 'passport_photo', label: 'Passport photograph' },
  { value: 'previous_report_card', label: 'Previous report card' },
  { value: 'transfer_certificate', label: 'Transfer certificate' },
  { value: 'immunization_record', label: 'Immunization record' },
  { value: 'other', label: 'Other supporting document' },
] as const

const documentType = ref<string>(DOCUMENT_TYPES[0].value)
const documentFile = ref<File | null>(null)
const uploading = ref(false)
const uploadMessage = ref('')
const uploadError = ref('')

function onFileChange(event: Event) {
  const input = event.target as HTMLInputElement
  documentFile.value = input.files?.[0] ?? null
}

async function uploadDocument() {
  uploadMessage.value = ''
  uploadError.value = ''
  if (!documentFile.value) {
    uploadError.value = 'Choose a file to upload.'
    return
  }
  uploading.value = true
  try {
    const response = await uploadPublicAdmissionDocument({
      applicationNumber: applicationNumber.value.trim(),
      guardianEmail: guardianEmail.value.trim() || undefined,
      guardianPhone: guardianPhone.value.trim() || undefined,
      documentType: documentType.value,
      file: documentFile.value,
    })
    uploadMessage.value = `Document uploaded (${response.documentCount} on file).`
    documentFile.value = null
  } catch (e) {
    const status = (e as { response?: { status?: number } }).response?.status
    uploadError.value =
      status === 429
        ? 'Too many uploads. Please wait and try again later.'
        : 'The upload failed. Check the file type and size, then try again.'
  } finally {
    uploading.value = false
  }
}

async function check() {
  errorMessage.value = ''
  notFound.value = false
  result.value = null

  if (!applicationNumber.value.trim()) {
    errorMessage.value = 'Enter the application number (e.g. APP-2026-0001).'
    return
  }
  if (!guardianEmail.value.trim() && !guardianPhone.value.trim()) {
    errorMessage.value = 'Enter the guardian email or phone used on the application.'
    return
  }

  checking.value = true
  try {
    result.value = await fetchPublicApplicationStatus({
      applicationNumber: applicationNumber.value.trim(),
      guardianEmail: guardianEmail.value.trim() || undefined,
      guardianPhone: guardianPhone.value.trim() || undefined,
    })
  } catch (e) {
    const status = (e as { response?: { status?: number } }).response?.status
    if (status === 404) {
      notFound.value = true
    } else if (status === 429) {
      errorMessage.value = 'Too many checks. Please wait a few minutes and try again.'
    } else {
      errorMessage.value = 'The status check failed. Please try again.'
    }
  } finally {
    checking.value = false
  }
}
</script>

<template>
  <VcsCard>
    <h3 class="font-display text-h4 text-brand-primary">
      Check application status
    </h3>
    <p class="mt-2 text-body-sm text-text-secondary">
      Enter the application number you received, plus the guardian email or
      phone number used on the application.
    </p>

    <form class="mt-6 grid gap-5" novalidate @submit.prevent="check">
      <VcsInput
        v-model="applicationNumber"
        label="Application number"
        placeholder="APP-2026-0001"
        required
      />
      <div class="grid gap-5 md:grid-cols-2">
        <VcsInput
          v-model="guardianEmail"
          label="Guardian email"
          type="email"
          inputmode="email"
          autocomplete="email"
        />
        <VcsInput
          v-model="guardianPhone"
          label="Guardian phone"
          type="tel"
          inputmode="tel"
          autocomplete="tel"
        />
      </div>

      <p
        v-if="errorMessage"
        role="alert"
        class="rounded-md border border-danger/30 bg-danger/10 px-4 py-3 text-body-sm text-danger"
      >
        {{ errorMessage }}
      </p>

      <div>
        <VcsButton type="submit" :loading="checking">
          Check status
        </VcsButton>
      </div>
    </form>

    <!-- Result states -->
    <div
      v-if="result"
      class="mt-6 rounded-lg border border-success/30 bg-success/10 px-5 py-4"
      role="status"
    >
      <p class="text-body text-text-primary">
        <span class="font-mono font-semibold">{{ result.applicationNumber }}</span>
        —
        <strong>{{ result.statusLabel }}</strong>
      </p>
    </div>
    <div
      v-else-if="notFound"
      class="mt-6 rounded-lg border border-border bg-surface-muted px-5 py-4"
      role="status"
    >
      <p class="text-body text-text-secondary">
        We could not find an application matching those details. Check the
        application number and the guardian email or phone, or contact the
        school office.
      </p>
    </div>

    <div v-if="result" class="mt-6 border-t border-border pt-6">
      <h4 class="font-display text-h5 text-brand-primary">Upload a document</h4>
      <p class="mt-2 text-body-sm text-text-secondary">
        Attach birth certificates, photographs or previous reports. PDF and image
        files up to 10 MB are accepted.
      </p>

      <form class="mt-4 grid gap-4" novalidate @submit.prevent="uploadDocument">
        <VcsSelect
          v-model="documentType"
          label="Document type"
          :options="DOCUMENT_TYPES.map((type) => ({ value: type.value, label: type.label }))"
        />
        <div>
          <label class="mb-1 block text-body-sm font-medium text-text-primary" for="admission-document">
            File
          </label>
          <input
            id="admission-document"
            type="file"
            accept=".pdf,.png,.jpg,.jpeg,.webp"
            class="block w-full text-body-sm text-text-primary"
            @change="onFileChange"
          >
        </div>

        <p
          v-if="uploadError"
          role="alert"
          class="rounded-md border border-danger/30 bg-danger/10 px-4 py-3 text-body-sm text-danger"
        >
          {{ uploadError }}
        </p>
        <p
          v-if="uploadMessage"
          role="status"
          class="rounded-md border border-success/30 bg-success/10 px-4 py-3 text-body-sm text-success"
        >
          {{ uploadMessage }}
        </p>

        <div>
          <VcsButton type="submit" :loading="uploading">Upload document</VcsButton>
        </div>
      </form>
    </div>
  </VcsCard>
</template>
