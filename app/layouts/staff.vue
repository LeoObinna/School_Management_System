<script setup lang="ts">
/**
 * Staff/admin portal shell (Phase 19). Applied via
 * definePageMeta({ layout: 'staff' }). Mirrors layouts/portal.vue so the
 * authenticated surface shares one chrome: school identity, a compact
 * permission-gated top nav, account access and sign-out. Navigation
 * items are filtered by the caller's permissions so no inaccessible
 * section is advertised (server RBAC remains authoritative — this is
 * UX only).
 *
 * There is intentionally NO layouts/default.vue: public, portal and
 * staff shells are all applied explicitly.
 */
import { useAuthStore } from '~/stores/auth'
import { schoolSettingsApi } from '~/services/school-settings'
import { landingPathForRoles } from '~/utils/portal'
import type { SchoolPublicSettings } from '~/shared/types'

const auth = useAuthStore()
const router = useRouter()

const settings = ref<SchoolPublicSettings | null>(null)

type NavItem = { to: string; label: string; permission: string }

const NAV: NavItem[] = [
  { to: '/dashboard', label: 'Dashboard', permission: 'dashboard.view' },
  { to: '/students', label: 'Students', permission: 'students.view' },
  { to: '/academics/sessions', label: 'Academics', permission: 'academic_sessions.view' },
  { to: '/attendance', label: 'Attendance', permission: 'attendance.view' },
  { to: '/finance/invoices', label: 'Finance', permission: 'invoices.view' },
  { to: '/reports', label: 'Reports', permission: 'reports.view' },
]

const homePath = computed(() => landingPathForRoles(auth.roles))
const nav = computed(() =>
  NAV.filter((item) => auth.can(item.permission) || item.permission === 'dashboard.view'),
)
const logoSrc = computed(() =>
  settings.value?.logoKey ? schoolSettingsApi.logoUrl() : null,
)

async function onLogout() {
  await auth.logout()
  await router.replace('/auth/login')
}

onMounted(async () => {
  // Branding is best-effort; the shell still works with the fallback name.
  try {
    settings.value = await schoolSettingsApi.getPublic()
  } catch {
    settings.value = null
  }
})
</script>

<template>
  <div class="flex min-h-screen flex-col bg-surface-subtle text-text-primary">
    <a
      href="#staff-main"
      class="sr-only focus:not-sr-only focus:absolute focus:left-2 focus:top-2 focus:z-50 focus:rounded-md focus:bg-brand-primary focus:px-4 focus:py-2 focus:text-sm focus:text-text-inverse"
    >
      Skip to main content
    </a>

    <header class="border-b border-border-default bg-surface">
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
            <span class="block text-xs text-text-muted">Staff portal</span>
          </span>
        </NuxtLink>

        <nav
          v-if="nav.length > 1"
          class="flex w-full items-center gap-1 overflow-x-auto pb-1 text-sm sm:w-auto sm:overflow-visible sm:pb-0"
          aria-label="Staff"
        >
          <NuxtLink
            v-for="item in nav"
            :key="item.to"
            :to="item.to"
            class="shrink-0 whitespace-nowrap rounded-md px-3 py-1.5 text-text-secondary hover:bg-surface-muted hover:text-brand-primary"
            exact-active-class="bg-surface-muted font-medium text-brand-primary"
          >
            {{ item.label }}
          </NuxtLink>
        </nav>

        <div class="ml-auto flex items-center gap-2 sm:gap-3">
          <span class="hidden text-sm text-text-muted sm:block">
            {{ auth.user?.email }}
          </span>
          <NuxtLink
            to="/account"
            class="rounded-md px-2.5 py-1.5 text-sm text-text-secondary hover:bg-surface-muted hover:text-brand-primary sm:px-3"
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
    </header>

    <main
      id="staff-main"
      tabindex="-1"
      class="mx-auto w-full max-w-content flex-1 px-4 py-8 focus:outline-none"
    >
      <slot />
    </main>
  </div>
</template>
