<script setup lang="ts">
import { useAuthStore } from '~/stores/auth'
import { usersApi, rolesApi } from '~/services/users'
import { formatApiError } from '~/utils/errors'
import type { RoleDetail, RoleListItem, UserDetail } from '~/shared/types'

definePageMeta({ layout: 'staff', permissions: ['roles.view'] })

const auth = useAuthStore()

const roles = ref<RoleListItem[]>([])
const expanded = ref<Record<string, boolean>>({})
const loading = ref(false)
const error = ref<string | null>(null)

// User lookup state
const lookupId = ref('')
const lookupResult = ref<UserDetail | null>(null)
const lookupLoading = ref(false)
const lookupError = ref<string | null>(null)
const roleDetailsCache = ref<Record<string, RoleDetail>>({})

async function loadRoles() {
  loading.value = true
  error.value = null
  try {
    const res = await rolesApi.listRoles()
    roles.value = res.data
    // Expand the first role by default so the page isn't empty.
    if (roles.value.length > 0) {
      expanded.value[roles.value[0]!.id] = true
    }
  } catch (e) {
    error.value = formatApiError(e)
  } finally {
    loading.value = false
  }
}

async function toggleExpand(role: RoleListItem) {
  const open = !expanded.value[role.id]
  expanded.value[role.id] = open
  if (open && !roleDetailsCache.value[role.id]) {
    try {
      roleDetailsCache.value[role.id] = await rolesApi.getRole(role.id)
    } catch (e) {
      error.value = formatApiError(e)
    }
  }
}

function permissionsByGroup(
  detail: RoleDetail | undefined,
): { group: string; items: { slug: string; name: string }[] }[] {
  if (!detail) return []
  const map = new Map<string, { slug: string; name: string }[]>()
  for (const p of detail.permissions) {
    const g = p.group || 'misc'
    if (!map.has(g)) map.set(g, [])
    map.get(g)!.push({ slug: p.slug, name: p.name })
  }
  return [...map.entries()].map(([group, items]) => ({ group, items }))
}

async function lookup() {
  const id = lookupId.value.trim()
  if (!id) return
  lookupLoading.value = true
  lookupError.value = null
  lookupResult.value = null
  try {
    // Treat input as a user id (UUID). If it's not a UUID, the API
    // will return 422 — we show the formatted error.
    lookupResult.value = await usersApi.getUser(id)
  } catch (e) {
    lookupError.value = formatApiError(e)
  } finally {
    lookupLoading.value = false
  }
}

onMounted(loadRoles)
</script>

<template>
  <div class="space-y-6">
    <VcsPageHeader
      title="Roles & permissions"
      description="Read-only view of the system's 5 roles and their permission grants. Role definitions are seeded and not editable here."
    />

    <p
      v-if="error"
      class="rounded-md bg-danger/10 p-3 text-body-sm text-danger"
    >
      {{ error }}
    </p>

    <section class="space-y-3">
      <h2 class="text-h5 text-text-primary">System roles</h2>
      <VcsLoadingState
        v-if="loading"
        variant="rows"
        :count="3"
        label="Loading roles"
      />
      <VcsCard v-else-if="roles.length === 0" flush>
        <VcsEmptyState title="No roles." />
      </VcsCard>
      <div v-else class="space-y-3">
        <VcsCard v-for="role in roles" :key="role.id">
          <div class="flex items-start justify-between gap-4">
            <div>
              <p class="flex flex-wrap items-center gap-2 font-medium text-text-primary">
                {{ role.name }}
                <VcsBadge v-if="role.isSystem" pill>system</VcsBadge>
              </p>
              <p class="mt-1 text-caption text-text-muted">
                {{ role.slug }} · {{ role.permissionCount }} permission{{
                  role.permissionCount === 1 ? '' : 's'
                }}
              </p>
            </div>
            <VcsButton
              variant="ghost"
              size="sm"
              :aria-expanded="Boolean(expanded[role.id])"
              @click="toggleExpand(role)"
            >
              {{ expanded[role.id] ? 'Collapse' : 'Expand' }}
            </VcsButton>
          </div>

          <div
            v-if="expanded[role.id]"
            class="mt-4 border-t border-border-default pt-4"
          >
            <p
              v-if="role.description"
              class="mb-4 text-body-sm text-text-secondary"
            >
              {{ role.description }}
            </p>
            <div
              v-for="group in permissionsByGroup(roleDetailsCache[role.id])"
              :key="group.group"
              class="mb-4 last:mb-0"
            >
              <p class="mb-2 text-label uppercase text-text-secondary">
                {{ group.group }}
              </p>
              <ul class="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
                <li
                  v-for="p in group.items"
                  :key="p.slug"
                  class="text-body-sm text-text-primary"
                >
                  <code class="text-caption text-text-muted">{{ p.slug }}</code>
                  <span class="ml-1">— {{ p.name }}</span>
                </li>
              </ul>
            </div>
            <VcsLoadingState
              v-if="!roleDetailsCache[role.id]"
              variant="text"
              :count="2"
              label="Loading permissions"
            />
          </div>
        </VcsCard>
      </div>
    </section>

    <VcsCard
      v-if="auth.can('users.view')"
      title="Effective permissions lookup"
    >
      <p class="mb-4 text-body-sm text-text-secondary">
        Paste a user id to view their effective roles and permission slugs.
      </p>
      <form
        class="flex flex-col gap-3 sm:flex-row sm:items-end"
        @submit.prevent="lookup"
      >
        <VcsInput
          v-model="lookupId"
          label="User id"
          type="text"
          placeholder="e.g. 3f1b…"
          class="flex-1"
        />
        <VcsButton
          type="submit"
          :disabled="lookupLoading"
          :loading="lookupLoading"
        >
          {{ lookupLoading ? 'Looking up…' : 'Look up' }}
        </VcsButton>
      </form>

      <p
        v-if="lookupError"
        class="mt-4 rounded-md bg-danger/10 p-3 text-body-sm text-danger"
      >
        {{ lookupError }}
      </p>

      <div v-if="lookupResult" class="mt-4 space-y-3">
        <div class="text-body-sm">
          <span class="text-text-muted">User:</span>
          <span class="ml-1 font-medium text-text-primary">
            {{ lookupResult.name }}
          </span>
          <span class="ml-1 text-text-secondary">
            ({{ lookupResult.email }})
          </span>
        </div>
        <div class="text-body-sm">
          <span class="text-text-muted">Roles:</span>
          <span class="ml-1 text-text-primary">
            {{ lookupResult.roles.join(', ') || '—' }}
          </span>
        </div>
        <div>
          <p class="text-body-sm text-text-secondary">
            Permissions ({{ lookupResult.permissions.length }}):
          </p>
          <div class="mt-2 flex flex-wrap gap-1">
            <VcsBadge
              v-for="p in lookupResult.permissions"
              :key="p"
            >
              {{ p }}
            </VcsBadge>
          </div>
        </div>
      </div>
    </VcsCard>
  </div>
</template>
