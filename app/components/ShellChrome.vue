<script setup lang="ts">
import { accountContact } from '~/utils/contact'
/**
 * Role-aware authenticated chrome (staff + student/parent/teacher portals).
 *
 * One component renders every authenticated shell so a page can opt into
 * "whatever shell matches my role" via layouts/default.vue. Navigation is
 * permission/role filtered — UX only; the server stays authoritative.
 */
import { nextTick, watch } from 'vue'
import { useAuthStore } from '~/stores/auth'
import { schoolSettingsApi } from '~/services/school-settings'
import {
  landingPathForRoles,
  PORTAL_HOMES,
  PORTAL_NAV,
  portalSwitchLinks,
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
  if (props.audience !== 'staff') {
    return PORTAL_NAV[props.audience].filter((item) => !item.more)
  }
  return STAFF_PRIMARY_NAV.filter(
    (item: StaffNavItem) =>
      item.permission === 'dashboard.view' || auth.can(item.permission),
  )
})

// Portal items that do not fit the tab row, and links to the account's
// other views (staff and parent), live in the menu panel.
const switchLinks = computed(() => portalSwitchLinks(auth.roles, props.audience))
interface MenuGroup {
  label: string
  items: Array<{ to: string; label: string }>
}
const groups = computed<MenuGroup[]>(() => {
  if (props.audience !== 'staff') {
    const more = PORTAL_NAV[props.audience]
      .filter((item) => item.more)
      .map(({ to, label }) => ({ to, label }))
    return [
      ...(more.length ? [{ label: 'More', items: more }] : []),
      ...(switchLinks.value.length ? [{ label: 'Your other views', items: switchLinks.value }] : []),
      { label: 'You', items: [{ to: '/account', label: 'Account' }] },
    ]
  }
  const staffGroups: MenuGroup[] = STAFF_NAV_GROUPS.map((group) => ({
    label: group.label,
    items: group.items.filter((item) => !item.permission || auth.can(item.permission)),
  })).filter((group) => group.items.length > 0)
  if (switchLinks.value.length) {
    staffGroups.push({ label: 'Your other views', items: switchLinks.value })
  }
  return staffGroups
})

// Keep the current tab in view when the tab row scrolls sideways (phones).
const navEl = ref<HTMLElement | null>(null)
function revealActiveTab() {
  const nav = navEl.value
  const active = nav?.querySelector<HTMLElement>('.router-link-exact-active')
  if (!nav || !active) return
  const left = active.offsetLeft - nav.offsetLeft
  if (left < nav.scrollLeft || left + active.offsetWidth > nav.scrollLeft + nav.clientWidth) {
    nav.scrollLeft = Math.max(0, left - 16)
  }
}

const homePath = computed(() =>
  props.audience === 'staff'
    ? landingPathForRoles(auth.roles)
    : PORTAL_HOMES[props.audience],
)
const roleLabel = computed(() =>
  props.audience === 'staff' ? 'Staff portal' : PORTAL_ROLE_LABELS[props.audience],
)
// Fall back to the bundled crest when no logo is uploaded or the stored
// object cannot be loaded, so the header never shows a broken image.
// A failed logo is remembered for the browser session, so it is asked
// for once rather than on every page (workflow audit, December 2026).
const FALLBACK_LOGO = '/logo.png'
const LOGO_FAILED_KEY = 'sms:logo-failed'
const logoFailed = ref(false)
const logoSrc = computed(() =>
  settings.value?.logoKey && !logoFailed.value
    ? schoolSettingsApi.logoUrl()
    : FALLBACK_LOGO,
)
function onLogoError() {
  logoFailed.value = true
  try {
    if (settings.value?.logoKey) {
      sessionStorage.setItem(LOGO_FAILED_KEY, settings.value.logoKey)
    }
  } catch {
    // Storage unavailable (private mode): the fallback still shows.
  }
}
function logoKnownMissing(logoKey: string | null | undefined): boolean {
  try {
    return Boolean(logoKey) && sessionStorage.getItem(LOGO_FAILED_KEY) === logoKey
  } catch {
    return false
  }
}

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
  () => {
    closeMenu()
    nextTick(revealActiveTab)
  },
)

onMounted(() => {
  document.addEventListener('keydown', onKeydown)
  nextTick(revealActiveTab)
  // Branding is best-effort; the shell still works with the fallback name.
  schoolSettingsApi
    .getPublic()
    .then((value) => {
      // A new logo upload changes the key, so it is tried again.
      logoFailed.value = logoKnownMissing(value?.logoKey)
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

    <header
      class="relative border-b border-border-default border-t-[3px] border-t-brand-accent bg-surface"
    >
      <!--
        Phones/tablets: brand + actions on row 1, a horizontally scrollable
        nav on row 2. xl+: one row (brand | nav | actions), nav scrolls
        rather than wrapping if a role has many top-level items.
      -->
      <div
        class="mx-auto flex w-full max-w-content flex-wrap items-center gap-x-3 gap-y-1 px-3 sm:gap-x-4 sm:px-4 xl:flex-nowrap"
      >
        <NuxtLink
          :to="homePath"
          class="flex min-w-0 flex-1 items-center gap-2 py-2.5 sm:gap-3 xl:flex-none"
        >
          <img
            :src="logoSrc"
            alt=""
            @error="onLogoError"
            class="h-8 w-8 shrink-0 rounded-full object-cover sm:h-9 sm:w-9"
          >
          <span class="min-w-0">
            <span
              class="line-clamp-2 font-display text-[0.9375rem] sm:block sm:truncate font-semibold uppercase leading-tight tracking-wide text-brand-primary sm:text-lg"
            >
              {{ settings?.name ?? 'Victorious Children School' }}
            </span>
            <span class="block text-xs font-medium uppercase tracking-[0.14em] text-brand-accent-text">{{ roleLabel }}</span>
          </span>
        </NuxtLink>

        <nav
          ref="navEl"
          class="order-last -mx-3 flex w-[calc(100%+1.5rem)] items-center gap-1 overflow-x-auto border-t border-border-default px-3 text-sm sm:-mx-4 sm:w-[calc(100%+2rem)] sm:px-4 xl:order-none xl:mx-0 xl:w-auto xl:min-w-0 xl:flex-1 xl:border-t-0 xl:px-0"
          :aria-label="audience === 'staff' ? 'Staff' : 'Portal'"
        >
          <NuxtLink
            v-for="item in primaryNav"
            :key="item.to"
            :to="item.to"
            class="shrink-0 whitespace-nowrap border-b-2 border-transparent px-3 py-2.5 text-text-secondary transition-colors hover:text-brand-primary xl:py-5"
            exact-active-class="!border-brand-accent font-medium !text-brand-primary"
          >
            {{ item.label }}
          </NuxtLink>
        </nav>

        <div class="flex shrink-0 items-center gap-2 py-2.5 sm:gap-2.5">
          <button
            v-if="groups.length"
            type="button"
            class="whitespace-nowrap rounded-md border border-border-default px-2.5 py-1.5 text-sm text-text-secondary hover:bg-surface-muted hover:text-text-primary sm:px-3"
            aria-controls="module-menu"
            :aria-expanded="menuOpen"
            @click="toggleMenu"
          >
            {{ audience === 'staff' ? 'Menu' : 'More' }}
          </button>
          <NuxtLink
            to="/account"
            :title="auth.user ? `Signed in as ${accountContact(auth.user)}` : undefined"
            class="hidden whitespace-nowrap rounded-md px-2.5 py-1.5 text-sm text-text-secondary hover:bg-surface-muted hover:text-brand-primary sm:inline-block sm:px-3"
          >
            Account
          </NuxtLink>
          <button
            type="button"
            class="whitespace-nowrap rounded-md border border-border-default px-2.5 py-1.5 text-sm text-text-secondary hover:bg-surface-muted hover:text-text-primary sm:px-3"
            @click="onLogout"
          >
            Sign out
          </button>
        </div>
      </div>

      <!-- Grouped module menu: every permission-gated staff surface. -->
      <div
        v-if="menuOpen && groups.length"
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
      class="mx-auto w-full min-w-0 max-w-content flex-1 px-3 py-6 focus:outline-none sm:px-4 sm:py-8"
    >
      <slot />
    </main>
  </div>
</template>
