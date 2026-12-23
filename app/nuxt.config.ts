// https://nuxt.com/docs/api/configuration/nuxt-config
import { existsSync } from 'node:fs'
import { resolve } from 'node:path'
import tailwindcss from '@tailwindcss/vite'
import { jsquashWasmLoader } from './build/jsquash-wasm-loader'

/**
 * Repair malformed `shared/` external specifiers emitted by the Nuxt 4.5
 * SSR build under Vite 8 / Rolldown 1.2.
 *
 * Nuxt marks `<root>/shared/**` as external for the `ssr` environment so
 * the Nitro pass can bundle it. For some imports (the `shared/schemas`
 * directory barrel and relative-origin shared imports) Rolldown renders
 * the external id as a RELATIVE path computed from `<buildDir>/dist`
 * instead of the chunk's real directory `<buildDir>/dist/server/_nuxt`.
 * The specifier is therefore two `../` too shallow (e.g.
 * `../../../../../shared/schemas/index.ts`), which Nitro's Rollup pass
 * cannot resolve under the `cloudflare-module` preset ("externals are not
 * allowed!"). Absolute specifiers (alias + direct-file imports) already
 * resolve correctly and are left untouched.
 *
 * This hook only claims unresolved-looking relative ids that carry a
 * `shared/...` suffix from an emitted `.nuxt/dist/server` chunk, and maps
 * the suffix back to the authoritative source file. Every other id
 * returns `null` and follows the normal pipeline. It can be removed once
 * the upstream Rolldown external-path regression is fixed.
 */
function repairExternalSharedSpecifiers() {
  return {
    name: 'sms:repair-external-shared-specifiers',
    resolveId(source: string, importer?: string) {
      if (!importer || !source.startsWith('.')) return null
      if (!/[\\/]\.nuxt[\\/]dist[\\/]server[\\/]/.test(importer)) return null

      const match = source.match(/(?:^|\/)(shared\/.+)$/)
      if (!match) return null

      // Anchor the app root to the node_modules prefix of the emitted
      // chunk (cache buildDir lives under node_modules/.cache/...); fall
      // back to cwd for the default `<root>/.nuxt` buildDir.
      const nmPrefix = importer.match(/^(.*?)[\\/]node_modules[\\/]/)
      const rootDir = nmPrefix?.[1] ?? process.cwd()
      const candidate = resolve(rootDir, match[1]!)
      if (!existsSync(candidate)) return null

      return { id: candidate, external: false }
    },
  }
}

export default defineNuxtConfig({
  compatibilityDate: '2025-07-15',
  devtools: { enabled: true },

  // Use project root as srcDir so ~/ resolves to app/ and shared/
  // server/ (at root) are reachable without ~~ prefixes.
  srcDir: '.',

  // Strict TypeScript across the whole app
  typescript: {
    strict: true,
    typeCheck: false, // run `npm run type-check` separately
  },

  // Deploy to Cloudflare Workers with Static Assets (cloudflare-module
  // preset). This generates .output/server/index.mjs (SSR + API routes)
  // and .output/public (static assets). Cloudflare resource bindings
  // (D1, R2, KV, Queues, Cron) are declared in wrangler.toml.
  nitro: {
    preset: 'cloudflare-module',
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
        'process-document-expiry',
        'process-document-retention',
        'publish-scheduled-cms-pages',
        'run-daily-backup',
        'run-daily-operations-digest',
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
      plugins: [jsquashWasmLoader(), repairExternalSharedSpecifiers()],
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
      // Nigerian English: day-first dates in browsers that follow the page
      // language (workflow audit, December 2026).
      htmlAttrs: { lang: 'en-NG' },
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
        // Favicon: school crest (PNG icons generated from the logo).
        { rel: 'icon', href: '/favicon-32.png', sizes: '32x32', type: 'image/png' },
        { rel: 'icon', href: '/icon-192.png', sizes: '192x192', type: 'image/png' },
        { rel: 'apple-touch-icon', href: '/apple-touch-icon.png', sizes: '180x180' },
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
