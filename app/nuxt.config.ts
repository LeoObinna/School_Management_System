// https://nuxt.com/docs/api/configuration/nuxt-config
import tailwindcss from '@tailwindcss/vite'
import { jsquashWasmLoader } from './build/jsquash-wasm-loader'

export default defineNuxtConfig({
  compatibilityDate: '2025-07-15',
  devtools: { enabled: true },

  // Use project root as srcDir so ~/ resolves to app/ and shared/
  // server/ (at root) are reachable without ~~ prefixes.
  srcDir: '.',

  // Nested components are used by basename (for example
  // components/ui/BaseModal.vue → <BaseModal>), without directory prefixes.
  components: {
    dirs: [{ path: '~/components', pathPrefix: false }],
  },

  // Strict TypeScript across the whole app
  typescript: {
    strict: true,
    typeCheck: false, // run `npm run type-check` separately
  },

  // Deploy to Cloudflare Pages with a bundled Worker (cloudflare-pages preset).
  // This generates .output/public/_worker.js which handles SSR + API routes
  // alongside static assets. Cloudflare resource bindings (D1, R2, KV)
  // must be configured on the Pages project.
  nitro: {
    preset: 'cloudflare-pages',
    // Enables h3's AsyncLocalStorage event context so shared utilities
    // (e.g. the DB layer resolving the per-request D1 client) can
    // call useEvent() outside the route handler, including in Workers.
    experimental: {
      asyncContext: true,
      // Enables Nitro Tasks scanning (server/tasks/**) so the Cron
      // Trigger can dispatch publish-scheduled-announcements.
      tasks: true,
    },
    // Cron Triggers (Phase 13): the every-5-minute schedule in
    // wrangler.toml dispatches the tasks defined in server/tasks/. Nitro
    // registers tasks by their file-derived name (filename without
    // extension), so the entries MUST match exactly.
    // publish-scheduled-announcements publishes announcements whose
    // status='scheduled' and scheduled_for is due;
    // publish-scheduled-assignments does the same for assignments using
    // published_at; send-fee-reminders (Phase 17C) self-gates to once per
    // UTC day via an EDGE_KV marker.
    scheduledTasks: {
      '*/5 * * * *': [
        'publish-scheduled-announcements',
        'publish-scheduled-assignments',
        'send-fee-reminders',
      ],
    },
    // Inline the @jsquash WASM codecs (gallery thumbnails) as compiled
    // WebAssembly.Module exports; see build/jsquash-wasm-loader.ts.
    // NOTE: the Node-only `wrangler` import used by `nuxt dev`
    // (getPlatformProxy in server/utils/db.ts) is kept out of this
    // bundle by making the dynamic import non-literal there. Do NOT
    // add `wrangler` to rollupConfig.external: Rollup would render a
    // literal external import("wrangler") in output, which wrangler's
    // own esbuild pass would then try to bundle (failing on its CLI).
    rollupConfig: {
      plugins: [jsquashWasmLoader()],
    },
  },

  // Pinia is configured via ~/plugins/pinia.ts (manual setup for Nuxt 4
  // compatibility — @pinia/nuxt does not yet support Nuxt 4).
  modules: [],

  // Tailwind CSS v4 via the Vite plugin
  vite: {
    plugins: [tailwindcss(), jsquashWasmLoader()],
  },

  css: ['~/assets/css/main.css'],

  app: {
    head: {
      title: 'Victorious Children School',
      htmlAttrs: { lang: 'en' },
      meta: [
        { charset: 'utf-8' },
        { name: 'viewport', content: 'width=device-width, initial-scale=1' },
        {
          name: 'description',
          content:
            'Victorious Children School, Ojodu, Lagos — Not to Equal, But to Excel.',
        },
      ],
      // Preload the two fonts above the fold (08 §7/§61). Other cuts
      // load on demand via CSS font matching.
      link: [
        // Favicon: branded SVG mark (torch + open book) with the
        // legacy .ico fallback for older browsers (18D).
        { rel: 'icon', href: '/favicon.svg', type: 'image/svg+xml' },
        {
          rel: 'shortcut icon',
          href: '/favicon.ico',
          sizes: '32x32',
          type: 'image/x-icon',
        },
        {
          rel: 'preload',
          as: 'font',
          type: 'font/woff2',
          href: '/fonts/InterVariable.woff2',
          crossorigin: '',
        },
        {
          rel: 'preload',
          as: 'font',
          type: 'font/woff2',
          href: '/fonts/cormorant-garamond-latin-600-normal.woff2',
          crossorigin: '',
        },
      ],
    },
  },

  runtimeConfig: {
    // Server-only secrets. These MUST stay empty here: Nuxt serializes
    // runtimeConfig defaults INTO the deployed Worker bundle, so reading
    // process.env at build time would ship SESSION_SECRET to anyone who
    // can fetch the Worker script. Values are injected PER REQUEST at
    // runtime instead — see server/plugins/cloudflare.ts (Cloudflare
    // bindings in Workers, process.env loaded from app/.env in plain
    // Node dev).
    sessionSecret: '',
    // Paystack secret key (Phase 15). Empty default — injected per
    // request by server/plugins/cloudflare.ts from the PAYSTACK_SECRET_KEY
    // binding/secret (Workers) or process.env (plain Node dev). When
    // absent, online checkout is disabled and the UI hides it.
    paystackSecretKey: '',
    // Dev-only: surface password-reset tokens from the API until the
    // Queues-backed mailer exists (Phase 10). NEVER enabled in
    // production. Resolved per request in the cloudflare plugin.
    exposeResetTokens: false,
    // Public config exposed to client
    public: {
      apiBaseUrl: '/api/v1',
    },
  },
})
