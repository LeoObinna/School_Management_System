<script setup lang="ts">
import { accountContact } from '~/utils/contact'
import { useAuthStore } from '~/stores/auth'
import { usersApi, rolesApi } from '~/services/users'
import { usePaginated } from '~/composables/usePaginated'
import { formatApiError } from '~/utils/errors'
import type { RoleListItem, UserListItem } from '~/shared/types'

definePageMeta({ layout: 'staff', permissions: ['users.view'] })

const auth = useAuthStore()
const canCreate = computed(() => auth.can('users.create'))
const canUpdate = computed(() => auth.can('users.update'))
const canDelete = computed(() => auth.can('users.delete'))

const { items, total, loading, error, load } =
  usePaginated<UserListItem>(usersApi.listUsers)

const search = ref('')
const roleFilter = ref('')
const includeInactive = ref(false)
const allRoles = ref<RoleListItem[]>([])
const roleOptions = computed(() => [
  { label: 'All roles', value: '' },
  ...allRoles.value.map((role) => ({ label: role.name, value: role.slug })),
])

// --- user modal (create / edit) -------------------------------------------
const modalOpen = ref(false)
const editing = ref<UserListItem | null>(null)
const saving = ref(false)
const formError = ref<string | null>(null)
const form = reactive({
  name: '',
  email: '',
  password: '',
  phone: '',
  gender: '',
  isActive: true,
  roleIds: [] as string[],
})

// --- roles modal -----------------------------------------------------------
const rolesModalOpen = ref(false)
const rolesTarget = ref<UserListItem | null>(null)
const rolesChoices = ref<{ id: string; name: string; slug: string }[]>([])
const rolesSelected = ref<string[]>([])
const rolesSaving = ref(false)
const rolesError = ref<string | null>(null)

// --- reset password modal --------------------------------------------------
const resetModalOpen = ref(false)
const resetTarget = ref<UserListItem | null>(null)
const resetPassword = ref('')
const resetSaving = ref(false)
const resetError = ref<string | null>(null)

async function refresh() {
  await load({
    perPage: 100,
    ...(includeInactive.value ? {} : { isActive: true }),
    ...(roleFilter.value ? { role: roleFilter.value } : {}),
    ...(search.value ? { search: search.value } : {}),
  })
}

async function loadRoles() {
  try {
    const res = await rolesApi.listRoles()
    allRoles.value = res.data
  } catch {
    // Non-fatal — role picker still works without labels.
  }
}

function openCreate() {
  editing.value = null
  formError.value = null
  Object.assign(form, {
    name: '',
    email: '',
    password: '',
    phone: '',
    gender: '',
    isActive: true,
    roleIds: [],
  })
  modalOpen.value = true
}

function openEdit(user: UserListItem) {
  editing.value = user
  formError.value = null
  Object.assign(form, {
    name: user.name,
    email: user.email,
    password: '',
    phone: user.phone ?? '',
    gender: '',
    isActive: user.isActive,
    roleIds: [],
  })
  modalOpen.value = true
}

async function submit() {
  saving.value = true
  formError.value = null
  try {
    const body: Record<string, unknown> = {
      name: form.name,
      email: form.email,
      ...(form.phone ? { phone: form.phone } : {}),
      ...(form.gender ? { gender: form.gender } : {}),
      isActive: form.isActive,
    }
    if (form.password) {
      body.password = form.password
    }
    if (editing.value) {
      await usersApi.updateUser(editing.value.id, body)
    } else {
      if (!form.password) {
        throw new Error('Password is required when creating a user.')
      }
      if (form.roleIds.length === 0) {
        throw new Error('Select at least one role when creating a user.')
      }
      body.roleIds = form.roleIds
      await usersApi.createUser(body as never)
    }
    modalOpen.value = false
    await refresh()
  } catch (e) {
    formError.value = formatApiError(e)
  } finally {
    saving.value = false
  }
}

async function toggleActive(user: UserListItem) {
  const verb = user.isActive ? 'Deactivate' : 'Reactivate'
  if (!confirm(`${verb} ${accountContact(user)}?`)) return
  try {
    await usersApi.updateUser(user.id, { isActive: !user.isActive })
    await refresh()
  } catch (e) {
    error.value = formatApiError(e)
  }
}

/** A lock is only real while `lockedUntil` is in the future. */
function isLocked(user: UserListItem): boolean {
  return !!user.lockedUntil && Date.parse(user.lockedUntil) > Date.now()
}

async function unlock(user: UserListItem) {
  try {
    await usersApi.unlockUser(user.id)
    await refresh()
  } catch (e) {
    error.value = formatApiError(e)
  }
}

async function softDelete(user: UserListItem) {
  if (
    !confirm(
      `Permanently deactivate ${accountContact(user)}? They will not be able to log in. This is reversible from the user record.`,
    )
  )
    return
  try {
    await usersApi.deleteUser(user.id)
    await refresh()
  } catch (e) {
    error.value = formatApiError(e)
  }
}

async function openRoles(user: UserListItem) {
  rolesTarget.value = user
  rolesError.value = null
  rolesSelected.value = []
  rolesModalOpen.value = true
  try {
    // Lazy-load the picker choices once; admin-only.
    if (rolesChoices.value.length === 0) {
      // Reuse the complete role list as the picker.
      const res = await rolesApi.listRoles()
      rolesChoices.value = res.data.map((r: RoleListItem) => ({
        id: r.id,
        name: r.name,
        slug: r.slug,
      }))
    }
    // Pre-fill currently-assigned roles. We need role ids but the list
    // endpoint only gives us slugs; resolve them via the picker.
    const slugToId = new Map(rolesChoices.value.map((r) => [r.slug, r.id]))
    rolesSelected.value = user.roles
      .map((slug) => slugToId.get(slug))
      .filter((v): v is string => Boolean(v))
  } catch (e) {
    rolesError.value = formatApiError(e)
  }
}

async function submitRoles() {
  if (!rolesTarget.value) return
  if (rolesSelected.value.length === 0) {
    rolesError.value = 'Select at least one role.'
    return
  }
  rolesSaving.value = true
  rolesError.value = null
  try {
    await usersApi.setUserRoles(rolesTarget.value.id, {
      roleIds: rolesSelected.value,
    })
    rolesModalOpen.value = false
    await refresh()
  } catch (e) {
    rolesError.value = formatApiError(e)
  } finally {
    rolesSaving.value = false
  }
}

function openReset(user: UserListItem) {
  resetTarget.value = user
  resetPassword.value = ''
  resetError.value = null
  resetModalOpen.value = true
}

async function submitReset() {
  if (!resetTarget.value) return
  if (resetPassword.value.length < 8) {
    resetError.value = 'Password must be at least 8 characters.'
    return
  }
  resetSaving.value = true
  resetError.value = null
  try {
    await usersApi.resetUserPassword(resetTarget.value.id, {
      newPassword: resetPassword.value,
    })
    resetModalOpen.value = false
  } catch (e) {
    resetError.value = formatApiError(e)
  } finally {
    resetSaving.value = false
  }
}

function formatRoles(roles: string[]): string {
  return roles.length === 0 ? '—' : roles.join(', ')
}

function formatDate(value: string | null): string {
  if (!value) return '—'
  const d = new Date(value)
  return Number.isNaN(d.getTime()) ? '—' : d.toLocaleString('en-NG')
}

onMounted(async () => {
  await Promise.all([refresh(), loadRoles()])
})
</script>

<template>
  <div class="space-y-6">
    <VcsPageHeader
      title="User accounts"
      :description="`Login accounts and role assignments. Total: ${total}`"
    >
      <template #actions>
        <VcsButton v-if="canCreate" @click="openCreate">
          New user
        </VcsButton>
      </template>
    </VcsPageHeader>

    <VcsCard>
      <div class="flex flex-wrap items-end gap-4">
        <VcsInput
          v-model="search"
          label="Search"
          type="search"
          placeholder="Search by name or email…"
          class="min-w-0 flex-1 sm:min-w-64"
          @change="refresh"
        />
        <VcsSelect
          v-model="roleFilter"
          label="Role"
          :options="roleOptions"
          class="w-full sm:w-48"
          @change="refresh"
        />
        <label class="flex h-11 items-center gap-2 text-body-sm text-text-secondary">
          <input
            v-model="includeInactive"
            type="checkbox"
            class="h-4 w-4 accent-brand-primary"
            @change="refresh"
          >
          Show inactive
        </label>
      </div>
    </VcsCard>

    <div
      v-if="error"
      class="flex flex-wrap items-center gap-2 rounded-md bg-danger/10 p-3 text-body-sm text-danger"
    >
      <span>{{ error }}</span>
      <VcsButton variant="ghost" size="sm" @click="refresh">
        Retry
      </VcsButton>
    </div>

    <VcsLoadingState
      v-if="loading"
      variant="rows"
      :count="5"
      label="Loading users"
    />
    <VcsCard v-else-if="items.length === 0" flush>
      <VcsEmptyState title="No users." />
    </VcsCard>
    <VcsTable v-else>
      <template #caption>User accounts</template>
      <template #header>
        <tr>
          <th scope="col">Name</th>
          <th scope="col">Email</th>
          <th scope="col">Roles</th>
          <th scope="col">Status</th>
          <th scope="col">Last login</th>
          <th v-if="canUpdate || canDelete" scope="col" class="text-right">
            Actions
          </th>
        </tr>
      </template>
      <tr v-for="user in items" :key="user.id">
        <td class="font-medium text-text-primary">{{ user.name }}</td>
        <td class="text-text-secondary">{{ accountContact(user) }}</td>
        <td class="text-text-secondary">{{ formatRoles(user.roles) }}</td>
        <td>
          <VcsStatusBadge :status="user.isActive ? 'active' : 'inactive'" />
          <span
            v-if="isLocked(user)"
            class="ml-2 text-caption font-semibold text-danger"
          >
            Locked
          </span>
        </td>
        <td class="text-text-secondary">{{ formatDate(user.lastLoginAt) }}</td>
        <td v-if="canUpdate || canDelete">
          <div class="flex flex-wrap justify-end gap-1">
            <VcsButton
              v-if="canUpdate"
              variant="ghost"
              size="sm"
              @click="openEdit(user)"
            >
              Edit
            </VcsButton>
            <VcsButton
              v-if="canUpdate"
              variant="ghost"
              size="sm"
              @click="openRoles(user)"
            >
              Roles
            </VcsButton>
            <VcsButton
              v-if="canUpdate"
              variant="ghost"
              size="sm"
              @click="openReset(user)"
            >
              Reset password
            </VcsButton>
            <VcsButton
              v-if="canUpdate && isLocked(user)"
              variant="secondary"
              size="sm"
              @click="unlock(user)"
            >
              Unlock
            </VcsButton>
            <VcsButton
              v-if="canUpdate"
              variant="ghost"
              size="sm"
              @click="toggleActive(user)"
            >
              {{ user.isActive ? 'Deactivate' : 'Reactivate' }}
            </VcsButton>
            <VcsButton
              v-if="canDelete"
              variant="danger"
              size="sm"
              @click="softDelete(user)"
            >
              Delete
            </VcsButton>
          </div>
        </td>
      </tr>
    </VcsTable>

    <!-- Create / edit user modal -->
    <VcsModal
      :open="modalOpen"
      :title="editing ? 'Edit user' : 'New user'"
      size="lg"
      @close="modalOpen = false"
    >
      <form class="space-y-4" @submit.prevent="submit">
        <p
          v-if="formError"
          class="rounded-md bg-danger/10 p-3 text-body-sm text-danger"
        >
          {{ formError }}
        </p>
        <VcsInput
          v-model="form.name"
          label="Name"
          required
          maxlength="150"
        />
        <VcsInput
          v-model="form.email"
          label="Email"
          type="email"
          required
          maxlength="255"
        />
        <VcsInput
          v-model="form.password"
          label="Password"
          type="password"
          :required="!editing"
          :description="editing ? 'Leave blank to keep the current password.' : 'Use a strong temporary password. The user must change it after signing in.'"
          minlength="8"
          maxlength="256"
        />
        <fieldset v-if="!editing" class="space-y-2">
          <legend class="text-body-sm font-medium text-text-primary">
            Roles
          </legend>
          <p class="text-body-sm text-text-secondary">
            Select at least one role. Privileged roles require MFA enrollment.
          </p>
          <div class="grid grid-cols-1 gap-2 sm:grid-cols-2">
            <label
              v-for="role in allRoles"
              :key="role.id"
              class="flex items-center gap-2 text-body-sm text-text-primary"
            >
              <input
                v-model="form.roleIds"
                :value="role.id"
                type="checkbox"
                class="h-4 w-4 accent-brand-primary"
              >
              <span>{{ role.name }}</span>
              <span class="text-text-muted">({{ role.slug }})</span>
            </label>
          </div>
        </fieldset>
        <div class="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <VcsInput v-model="form.phone" label="Phone" maxlength="50" />
          <VcsSelect
            v-model="form.gender"
            label="Gender"
            :options="[
              { label: '—', value: '' },
              { label: 'Male', value: 'male' },
              { label: 'Female', value: 'female' },
              { label: 'Other', value: 'other' },
            ]"
          />
        </div>
        <label class="flex items-center gap-2 text-body-sm text-text-primary">
          <input
            v-model="form.isActive"
            type="checkbox"
            class="h-4 w-4 accent-brand-primary"
          >
          Active (can log in)
        </label>
      </form>
      <template #footer>
        <VcsButton variant="secondary" @click="modalOpen = false">
          Cancel
        </VcsButton>
        <VcsButton :disabled="saving" :loading="saving" @click="submit">
          {{ saving ? 'Saving…' : 'Save' }}
        </VcsButton>
      </template>
    </VcsModal>

    <!-- Manage roles modal -->
    <VcsModal
      :open="rolesModalOpen"
      :title="rolesTarget ? `Roles — ${accountContact(rolesTarget)}` : 'Roles'"
      @close="rolesModalOpen = false"
    >
      <div class="space-y-3">
        <p
          v-if="rolesError"
          class="rounded-md bg-danger/10 p-3 text-body-sm text-danger"
        >
          {{ rolesError }}
        </p>
        <p class="text-body-sm text-text-secondary">
          Pick one or more roles. Replaces the user's current set.
        </p>
        <div
          v-for="role in rolesChoices"
          :key="role.id"
          class="flex items-start gap-2"
        >
          <label class="flex items-center gap-2 text-body-sm text-text-primary">
            <input
              v-model="rolesSelected"
              :value="role.id"
              type="checkbox"
              class="h-4 w-4 accent-brand-primary"
            >
            <span class="font-medium">{{ role.name }}</span>
            <span class="text-text-muted">({{ role.slug }})</span>
          </label>
        </div>
      </div>
      <template #footer>
        <VcsButton variant="secondary" @click="rolesModalOpen = false">
          Cancel
        </VcsButton>
        <VcsButton
          :disabled="rolesSaving"
          :loading="rolesSaving"
          @click="submitRoles"
        >
          {{ rolesSaving ? 'Saving…' : 'Save roles' }}
        </VcsButton>
      </template>
    </VcsModal>

    <!-- Reset password modal -->
    <VcsModal
      :open="resetModalOpen"
      :title="
        resetTarget ? `Reset password — ${accountContact(resetTarget)}` : 'Reset password'
      "
      @close="resetModalOpen = false"
    >
      <div class="space-y-4">
        <p
          v-if="resetError"
          class="rounded-md bg-danger/10 p-3 text-body-sm text-danger"
        >
          {{ resetError }}
        </p>
        <p class="text-body-sm text-text-secondary">
          The user will be signed out of all devices and will need the new
          password to log in again.
        </p>
        <VcsInput
          v-model="resetPassword"
          label="New password"
          type="password"
          minlength="8"
          maxlength="256"
          required
        />
      </div>
      <template #footer>
        <VcsButton variant="secondary" @click="resetModalOpen = false">
          Cancel
        </VcsButton>
        <VcsButton
          :disabled="resetSaving"
          :loading="resetSaving"
          @click="submitReset"
        >
          {{ resetSaving ? 'Resetting…' : 'Reset password' }}
        </VcsButton>
      </template>
    </VcsModal>
  </div>
</template>
