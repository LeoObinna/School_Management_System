<script setup lang="ts">
import { useAuthStore } from '~/stores/auth'
import { schoolSettingsApi } from '~/services/school-settings'
import { formatApiError } from '~/utils/errors'
import type { SchoolSettings } from '~/shared/types'

definePageMeta({ layout: 'staff', permissions: ['school.settings.view'] })

const auth = useAuthStore()
const canUpdate = computed(() => auth.can('school.settings.update'))

const loading = ref(false)
const saving = ref(false)
const loadError = ref<string | null>(null)
const saveError = ref<string | null>(null)
const savedAt = ref<string | null>(null)

const logoBusy = ref(false)
const logoError = ref<string | null>(null)
// Bumped after every logo change so the <img> refetches despite the
// constant logo URL. Starts at 0 (no query param) so the server- and
// client-rendered src are identical during hydration; a Date.now() seed
// here would cause a hydration mismatch.
const logoVersion = ref(0)
const fileInput = ref<HTMLInputElement | null>(null)
const hasLogo = computed(() => Boolean(form.logoKey))

async function onLogoFileChosen(event: Event) {
  const input = event.target as HTMLInputElement
  const file = input.files?.[0]
  if (!file) return
  logoBusy.value = true
  logoError.value = null
  try {
    const updated = await schoolSettingsApi.uploadLogo(file)
    Object.assign(form, updated)
    logoVersion.value = Date.now()
  } catch (err) {
    logoError.value = formatApiError(err)
  } finally {
    logoBusy.value = false
    // Reset so choosing the same file again still fires a change event.
    input.value = ''
  }
}

async function removeLogo() {
  if (!form.logoKey) return
  if (!window.confirm('Remove the school logo?')) return
  logoBusy.value = true
  logoError.value = null
  try {
    const updated = await schoolSettingsApi.removeLogo()
    Object.assign(form, updated)
    logoVersion.value = Date.now()
  } catch (err) {
    logoError.value = formatApiError(err)
  } finally {
    logoBusy.value = false
  }
}

const form = reactive<SchoolSettings>({
  name: '',
  motto: '',
  address: '',
  email: '',
  phone: '',
  logoKey: '',
  primaryColor: '',
  secondaryColor: '',
  currency: '',
  bankName: '',
  accountName: '',
  accountNumber: '',
  academicYearStartMonth: null,
  siblingDiscountPercent: 0,
  defaultInstalmentCount: 3,
  instalmentIntervalDays: 30,
  holdReportCardsForUnpaid: false,
  attendanceParentNotifications: false,
})

async function load() {
  loading.value = true
  loadError.value = null
  try {
    const data = await schoolSettingsApi.get()
    Object.assign(form, data)
  } catch (err) {
    loadError.value = formatApiError(err)
  } finally {
    loading.value = false
  }
}

async function save() {
  saving.value = true
  saveError.value = null
  savedAt.value = null
  try {
    // logoKey is managed exclusively through the logo upload/remove
    // endpoints; never let the text-form save repoint it.
    const patch: Record<string, unknown> = { ...form }
    delete patch.logoKey
    if (
      form.academicYearStartMonth === null ||
      form.academicYearStartMonth === undefined
    ) {
      patch.academicYearStartMonth = null
    }
    const updated = await schoolSettingsApi.update(patch)
    Object.assign(form, updated)
    savedAt.value = new Date().toLocaleTimeString('en-NG')
  } catch (err) {
    saveError.value = formatApiError(err)
  } finally {
    saving.value = false
  }
}

onMounted(load)
</script>

<template>
  <div class="settings-page">
    <header class="page-header">
      <div>
        <h1>School Settings</h1>
        <p class="muted">School identity, branding and bank details. Changes take effect immediately.</p>
      </div>
    </header>

    <p v-if="loading" class="muted">Loading settings…</p>
    <p v-else-if="loadError" class="error">Could not load settings: {{ loadError }}</p>

    <form v-if="!loading && !loadError" class="settings-form" @submit.prevent="save">
      <section class="settings-group">
        <h2>Identity</h2>
        <label>
          <span>School name</span>
          <input v-model="form.name" type="text" maxlength="200" :disabled="!canUpdate" />
        </label>
        <label>
          <span>Motto</span>
          <input v-model="form.motto" type="text" maxlength="300" :disabled="!canUpdate" />
        </label>
      </section>

      <section class="settings-group">
        <h2>Contact</h2>
        <label>
          <span>Address</span>
          <input v-model="form.address" type="text" maxlength="500" :disabled="!canUpdate" />
        </label>
        <label>
          <span>Email</span>
          <input v-model="form.email" type="email" maxlength="255" :disabled="!canUpdate" />
        </label>
        <label>
          <span>Phone</span>
          <input v-model="form.phone" type="tel" maxlength="50" :disabled="!canUpdate" />
        </label>
      </section>

      <section class="settings-group">
        <h2>Branding</h2>
        <div class="logo-field">
          <span class="logo-label">School logo</span>
          <div class="logo-row">
            <div class="logo-preview">
              <img
                v-if="hasLogo"
                :src="schoolSettingsApi.logoUrl(logoVersion)"
                alt="School logo"
              />
              <span v-else class="muted">No logo set</span>
            </div>
            <div v-if="canUpdate" class="logo-actions">
              <input
                ref="fileInput"
                type="file"
                accept="image/png,image/jpeg,image/webp,image/gif"
                hidden
                @change="onLogoFileChosen"
              />
              <button
                type="button"
                class="secondary-btn"
                :disabled="logoBusy"
                @click="fileInput?.click()"
              >
                {{ logoBusy ? 'Working…' : hasLogo ? 'Replace logo' : 'Upload logo' }}
              </button>
              <button
                v-if="hasLogo"
                type="button"
                class="danger-btn"
                :disabled="logoBusy"
                @click="removeLogo"
              >
                Remove
              </button>
              <p class="muted logo-hint">PNG, JPEG, WebP or GIF, max 5 MB.</p>
              <p v-if="logoError" class="error">{{ logoError }}</p>
            </div>
          </div>
        </div>
        <label>
          <span>Primary color</span>
          <input v-model="form.primaryColor" type="color" :disabled="!canUpdate" />
        </label>
        <label>
          <span>Secondary color</span>
          <input v-model="form.secondaryColor" type="color" :disabled="!canUpdate" />
        </label>
      </section>

      <section class="settings-group">
        <h2>Bank details</h2>
        <label>
          <span>Bank name</span>
          <input v-model="form.bankName" type="text" maxlength="200" :disabled="!canUpdate" />
        </label>
        <label>
          <span>Account name</span>
          <input v-model="form.accountName" type="text" maxlength="200" :disabled="!canUpdate" />
        </label>
        <label>
          <span>Account number</span>
          <input v-model="form.accountNumber" type="text" maxlength="50" :disabled="!canUpdate" />
        </label>
      </section>

      <section class="settings-group">
        <h2>Academics &amp; Finance</h2>
        <label>
          <span>Currency (ISO 4217)</span>
          <input v-model="form.currency" type="text" maxlength="3" :disabled="!canUpdate" />
        </label>
        <label>
          <span>Academic year start month</span>
          <select v-model.number="form.academicYearStartMonth" :disabled="!canUpdate">
            <option :value="null">— not set —</option>
            <option v-for="m in 12" :key="m" :value="m">{{ m }}</option>
          </select>
        </label>
      </section>

      <section class="settings-group">
        <h2>Attendance notifications</h2>
        <label class="checkbox-row">
          <input
            v-model="form.attendanceParentNotifications"
            type="checkbox"
            :disabled="!canUpdate"
          />
          <span>Notify parents about absences and late arrivals</span>
        </label>
        <small class="muted">Submitting a register creates in-app alerts for linked parents. Parents who have enabled urgent SMS and provided a phone number also receive a Termii SMS when it is configured.</small>
      </section>

      <section class="settings-group">
        <h2>Fee policies</h2>
        <label>
          <span>Sibling discount (%)</span>
          <input
            v-model.number="form.siblingDiscountPercent"
            type="number"
            min="0"
            max="100"
            step="0.5"
            :disabled="!canUpdate"
          />
          <small class="muted">Applied automatically to a student's invoice when a sibling is actively enrolled in the same session. 0 disables it.</small>
        </label>
        <label>
          <span>Default instalment count</span>
          <input
            v-model.number="form.defaultInstalmentCount"
            type="number"
            min="1"
            max="24"
            :disabled="!canUpdate"
          />
        </label>
        <label>
          <span>Instalment interval (days)</span>
          <input
            v-model.number="form.instalmentIntervalDays"
            type="number"
            min="1"
            max="365"
            :disabled="!canUpdate"
          />
        </label>
        <label class="checkbox-row">
          <input
            v-model="form.holdReportCardsForUnpaid"
            type="checkbox"
            :disabled="!canUpdate"
          />
          <span>Hold report cards when fees are unpaid</span>
        </label>
        <small class="muted">When on, families with an outstanding balance for a session see the report card listed but cannot view grades or download the PDF until the balance is cleared. Staff are never blocked.</small>
      </section>

      <div class="form-actions">
        <button type="submit" :disabled="!canUpdate || saving">
          {{ saving ? 'Saving…' : 'Save settings' }}
        </button>
        <span v-if="savedAt" class="saved">Saved at {{ savedAt }}</span>
        <span v-if="saveError" class="error">{{ saveError }}</span>
        <span v-if="!canUpdate" class="muted">You do not have permission to change settings.</span>
      </div>
    </form>
  </div>
</template>

<style scoped>
.settings-page {
  max-width: 760px;
  margin: 0 auto;
  padding: 1.5rem;
}
.page-header h1 {
  margin: 0 0 0.25rem;
}
.muted {
  color: #666;
  font-size: 0.9rem;
}
.error {
  color: #b71c1c;
}
.settings-group {
  margin-top: 1.5rem;
  padding: 1rem 1.25rem;
  border: 1px solid #e0e0e0;
  border-radius: 8px;
}
.settings-group h2 {
  margin: 0 0 0.75rem;
  font-size: 1rem;
  text-transform: uppercase;
  letter-spacing: 0.05em;
  color: #1a237e;
}
label {
  display: block;
  margin-bottom: 0.75rem;
}
label span {
  display: block;
  font-size: 0.85rem;
  color: #333;
  margin-bottom: 0.25rem;
}
input[type='text'],
input[type='email'],
input[type='tel'],
input[type='color'],
select {
  width: 100%;
  padding: 0.5rem;
  border: 1px solid #ccc;
  border-radius: 4px;
}
input[type='color'] {
  height: 2.5rem;
  padding: 2px;
}
.logo-field {
  margin-bottom: 0.75rem;
}
.logo-label {
  display: block;
  font-size: 0.85rem;
  color: #333;
  margin-bottom: 0.4rem;
}
.logo-row {
  display: flex;
  gap: 1.25rem;
  align-items: flex-start;
}
.logo-preview {
  width: 128px;
  height: 128px;
  flex: 0 0 128px;
  display: flex;
  align-items: center;
  justify-content: center;
  border: 1px dashed #bbb;
  border-radius: 8px;
  background: #fafafa;
  overflow: hidden;
}
.logo-preview img {
  max-width: 100%;
  max-height: 100%;
  object-fit: contain;
}
.logo-actions {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 0.5rem;
}
.logo-hint {
  margin: 0;
}
.secondary-btn {
  background: #fff;
  color: #1a237e;
  border: 1px solid #1a237e;
}
.danger-btn {
  background: #b22234;
}
.form-actions {
  margin-top: 1.5rem;
  display: flex;
  align-items: center;
  gap: 1rem;
}
button {
  padding: 0.5rem 1.25rem;
  background: #1a237e;
  color: white;
  border: none;
  border-radius: 4px;
  cursor: pointer;
}
button:disabled {
  opacity: 0.6;
  cursor: not-allowed;
}
.saved {
  color: #2e7d32;
  font-size: 0.9rem;
}
</style>
