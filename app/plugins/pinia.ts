import { createPinia } from 'pinia'

/**
 * Pinia setup plugin.
 *
 * We configure Pinia manually (rather than via @pinia/nuxt) for Nuxt 4
 * compatibility. Stores live in ~/stores and are auto-imported.
 *
 * Because @pinia/nuxt is not used, Pinia state is NOT automatically
 * serialized into the Nuxt payload between SSR and the client. Without
 * manual hydration the client re-creates every store with its default
 * state on first paint, so any auth-dependent markup rendered on the
 * server (authenticated) diverges from the client's first render
 * (unauthenticated) → a hydration mismatch on every authenticated page
 * (and on /auth/login when a session cookie is present). We snapshot the
 * pinia state at the end of SSR and restore it on the client before the
 * app hydrates — mirroring what @pinia/nuxt does automatically.
 */
export default defineNuxtPlugin((nuxtApp) => {
  const pinia = createPinia()
  nuxtApp.vueApp.use(pinia)

  if (import.meta.server) {
    // After SSR renders (route middleware has run and stores are
    // populated), write the state into the payload for the client.
    nuxtApp.hook('app:rendered', () => {
      ;(nuxtApp.payload.data as Record<string, unknown>).pinia =
        pinia.state.value
    })
  } else {
    const restored = (nuxtApp.payload.data as Record<string, unknown>).pinia
    if (restored) {
      // Restore server-rendered store state before the app hydrates so
      // the client's first paint matches the server HTML.
      pinia.state.value = restored as typeof pinia.state.value
    }
  }
})
