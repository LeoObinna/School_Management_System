<script setup lang="ts">
/**
 * Role-aware authenticated chrome (staff + student/parent/teacher portals).
 *
 * One component renders every authenticated shell so a page can opt into
 * "whatever shell matches my role" via layouts/default.vue. Navigation is
 * permission/role filtered — UX only; the server stays authoritative.
 */
import { watch } from 'vue'
import { useAuthStore } from '~/stores/auth'
import { schoolSettingsApi } from '~/services/school-settings'
import {
  landingPathForRoles,
  PORTAL_HOMES,
  PORTAL_NAV,
  PORTAL_ROLE_LABELS,
  type PortalRole,
} from '~/utils/portal'
import {
  STAFF_NAV_GROUPS,
  STAFF_PRIMARY_NAV,
  type StaffNavItem,
} from '~/utils/staff-nav'
import type { SchoolPublicSettings } from '~/shared/types'

const props = defineProps<{ audience: 'staff' | PortalRole }>()

const auth = useAuthStore()
const router = useRouter()
const route = useRoute()

const settings = ref<SchoolPublicSettings | null>(null)

const primaryNav = computed<Array<{ to: string; label: string }>>(() => {
  if (props.audience !== 'staff') return PORTAL_NAV[props.audience]
  return STAFF_PRIMARY_NAV.filter(
    (item: StaffNavItem) =>
      item.permission === 'dashboard.view' || auth.can(item.permission),
  )
})

const groups = computed(() => {
  if (props.audience !== 'staff') return []
  return STAFF_NAV_GROUPS.map((group) => ({
    label: group.label,
    items: group.items.filter((item) => !item.permission || auth.can(item.permission)),
  })).filter((group) => group.items.length > 0)
})

const homePath = computed(() =>
  props.audience === 'staff'
    ? landingPathForRoles(auth.roles)
    : PORTAL_HOMES[props.audience],
)
const roleLabel = computed(() =>
  props.audience === 'staff' ? 'Staff portal' : PORTAL_ROLE_LABELS[props.audience],
)
const logoSrc = computed(() =>
  settings.value?.logoKey ? schoolSettingsApi.logoUrl() : null,
)

const menuOpen = ref(false)

function toggleMenu() {
  menuOpen.value = !menuOpen.value
}

function closeMenu() {
  menuOpen.value = false
}

function onKeydown(event: KeyboardEvent) {
  if (event.key === 'Escape') closeMenu()
}

watch(
  () => route.fullPath,
  () => closeMenu(),
)

onMounted(() => {
  document.addEventListener('keydown', onKeydown)
  // Branding is best-effort; the shell still works with the fallback name.
  schoolSettingsApi
    .getPublic()
    .then((value) => {
      settings.value = value
    })
    .catch(() => {
      settings.value = null
    })
})

onBeforeUnmount(() => document.removeEventListener('keydown', onKeydown))

async function onLogout() {
  await auth.logout()
  await router.replace('/auth/login')
}
</script>

<template>
  <div class="flex min-h-screen flex-col bg-surface-subtle text-text-primary">
    <a
      href="#main-content"
      class="sr-only focus:not-sr-only focus:absolute focus:left-2 focus:top-2 focus:z-50 focus:rounded-md focus:bg-brand-primary focus:px-4 focus:py-2 focus:text-sm focus:text-text-inverse"
    >
      Skip to main content
    </a>

    <header class="relative border-b border-border-default bg-surface">
      <div
        class="mx-auto flex w-full max-w-content flex-wrap items-center gap-x-3 gap-y-1.5 px-3 py-2.5 sm:gap-x-6 sm:gap-y-2 sm:px-4 sm:py-3"
      >
        <NuxtLink :to="homePath" class="flex min-w-0 items-center gap-2 sm:gap-3">
          <img
            v-if="logoSrc"
            :src="logoSrc"
            alt=""
            class="h-8 w-8 rounded-full object-cover sm:h-9 sm:w-9"
          >
          <span class="min-w-0">
            <span
              class="block truncate font-display text-[0.9375rem] font-semibold uppercase leading-tight tracking-wide text-brand-primary sm:text-lg"
            >
              {{ settings?.name ?? 'Victorious Children School' }}
            </span>
            <span class="block text-xs text-text-muted">{{ roleLabel }}</span>
          </span>
        </NuxtLink>

        <nav
          class="flex w-full items-center gap-1 overflow-x-auto pb-1 text-sm sm:w-auto sm:overflow-visible sm:pb-0"
          :aria-label="audience === 'staff' ? 'Staff' : 'Portal'"
        >
          <NuxtLink
            v-for="item in primaryNav"
            :key="item.to"
            :to="item.to"
            class="shrink-0 whitespace-nowrap rounded-md px-3 py-1.5 text-text-secondary hover:bg-surface-muted hover:text-brand-primary"
            exact-active-class="bg-surface-muted font-medium text-brand-primary"
          >
            {{ item.label }}
          </NuxtLink>
        </nav>

        <div class="ml-auto flex items-center gap-2 sm:gap-3">
          <span class="hidden text-sm text-text-muted lg:block">
            {{ auth.user?.email }}
          </span>
          <button
            v-if="audience === 'staff'"
            type="button"
            class="rounded-md border border-border-default px-2.5 py-1.5 text-sm text-text-secondary hover:bg-surface-muted hover:text-text-primary sm:px-3"
            aria-controls="module-menu"
            :aria-expanded="menuOpen"
            @click="toggleMenu"
          >
            Menu
          </button>
          <NuxtLink
            to="/account"
            class="hidden rounded-md px-2.5 py-1.5 text-sm text-text-secondary hover:bg-surface-muted hover:text-brand-primary sm:inline-block sm:px-3"
          >
            Account
          </NuxtLink>
          <button
            type="button"
            class="rounded-md border border-border-default px-2.5 py-1.5 text-sm text-text-secondary hover:bg-surface-muted hover:text-text-primary sm:px-3"
            @click="onLogout"
          >
            Sign out
          </button>
        </div>
      </div>

      <!-- Grouped module menu: every permission-gated staff surface. -->
      <div
        v-if="menuOpen && audience === 'staff'"
        id="module-menu"
        class="absolute inset-x-0 top-full z-40 border-b border-border-default bg-surface shadow-lg"
      >
        <div
          class="mx-auto grid w-full max-w-content grid-cols-1 gap-x-8 gap-y-6 px-4 py-6 sm:grid-cols-2 lg:grid-cols-4"
        >
          <section v-for="group in groups" :key="group.label">
            <h2 class="text-xs font-semibold uppercase tracking-wide text-text-muted">
              {{ group.label }}
            </h2>
            <ul class="mt-2 space-y-1">
              <li v-for="item in group.items" :key="item.to">
                <NuxtLink
                  :to="item.to"
                  class="block rounded-md px-2 py-1.5 text-sm text-text-secondary hover:bg-surface-muted hover:text-brand-primary"
                  active-class="bg-surface-muted font-medium text-brand-primary"
                  @click="closeMenu"
                >
                  {{ item.label }}
                </NuxtLink>
              </li>
            </ul>
          </section>
        </div>
      </div>
    </header>

    <main
      id="main-content"
      tabindex="-1"
      class="mx-auto w-full max-w-content flex-1 px-4 py-8 focus:outline-none"
    >
      <slot />
    </main>
  </div>
</template>
