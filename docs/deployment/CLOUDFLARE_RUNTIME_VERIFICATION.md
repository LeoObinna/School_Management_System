# Cloudflare Runtime Verification

Verification date: 2026-10-28
Verified against: Pages project `vcs-school-preview`, Worker `sms-production`
Result classifications: **PASS** (directly verified) · **FAIL** (tested, failed) · **BLOCKED** (identified blocker) · **NOT TESTED**

---

## 1. Current architecture

| Component | Runtime | Artifact | Bindings |
|---|---|---|---|
| Public site + portals + API | Cloudflare Pages (`vcs-school-preview`) | `dist/` from `NITRO_PRESET=cloudflare-pages` (`_worker.js` + static assets) | D1 `DB`, R2 `R2_BUCKET`, KV `EDGE_KV`, Queue producer `NOTIFICATION_QUEUE`, secret `SESSION_SECRET` |
| Background jobs (queue consumer, cron `*/5 * * * *`) | Standalone Worker (`sms-production`) | `.output/` from `NITRO_PRESET=cloudflare-module` | Same resources + ASSETS |

Pages does not support queue **consumers** or cron triggers, so those remain on the standalone Worker. This is intentional, not a gap.

## 2. Request routing

- `https://vcs-school-preview.pages.dev/*` (pages, SSR, `/api/v1/*`) → Pages `_worker.js`.
- Immutable deployment aliases (`https://<hash>.vcs-school-preview.pages.dev`) serve the specific deployment they were created from — older aliases do **not** pick up new bindings.
- `sms-production.victoriouschildrenschool1.workers.dev` → standalone Worker (queue consumer + cron + full app copy).

Both runtimes use the same D1 database, R2 bucket, KV namespace and queue.

## 3. Root cause of `database: false`

**PASS — cause established and fixed.** The Pages project had zero bindings configured. The health endpoint (`server/api/v1/health.get.ts`) runs `SELECT 1` through the Drizzle/D1 client resolved from `event.context.cloudflare.env.DB` (`server/utils/db.ts`). With no `DB` binding on Pages, resolution threw and the endpoint correctly reported `database: false`. No code bug; no concealed exception.

Fix: bound `DB` (+ `R2_BUCKET`, `EDGE_KV`, `NOTIFICATION_QUEUE` producer, `SESSION_SECRET`, `nodejs_compat` flag) on the Pages project via the Cloudflare API, then redeployed. Binding changes only take effect on a new deployment — redeploy is mandatory.

## 4. Binding configuration and verification

| Binding | Resource | Configured (API-verified) | Runtime-verified |
|---|---|---|---|
| `DB` (D1) | `sms-production` (id `02e2d8c3…594ab`) | PASS | PASS — health `database:true`, login, students/news queries |
| `R2_BUCKET` (R2) | `sms-production` | PASS | NOT TESTED at runtime (PDF flow writes to R2; skipped to avoid production writes). Code path (`server/utils/storage.ts:45`) uses the same `cloudflare.env` pattern that now works for D1. |
| `EDGE_KV` (KV) | `sms-edge-production` (id `580f9b72…2611e`) | PASS | PASS (indirect) — login throttling reads/writes KV on the login path, which succeeded. |
| `NOTIFICATION_QUEUE` (producer) | `sms-notifications-production` | PASS | NOT TESTED — publishing an announcement writes production data and fans out notifications; deliberately skipped. |
| `SESSION_SECRET` | secret_text env var | PASS | PASS — login issues signed sessions; logout invalidates them. |
| Queue consumer + cron | `sms-notifications-production`, `*/5 * * * *` | On Worker only (by design) | NOT TESTED end-to-end; Worker binding set API-verified. |

API schema note: Pages secrets are set via `deployment_configs.<env>.env_vars` with `{type: "secret_text", value: …}` and queue producers via `queue_producers: {BINDING: {name: …}}`. A `secrets:` top-level field and `queues:` are silently ignored by the current API.

## 5. Health endpoint results

| URL | Before bindings | After bindings |
|---|---|---|
| `https://vcs-school-preview.pages.dev/api/v1/health` | `database: false` | **`database: true`** — PASS |
| `https://aa0c944a…/api/v1/health` (post-binding alias) | — | `database: true` — PASS |
| Worker `/api/v1/health` | — | BLOCKED (see §6) |

## 6. Pages and Worker accessibility

| Check | Result |
|---|---|
| Pages stable hostname serves latest deployment | PASS (200, `database:true`) |
| Pages public pages (`/`, `/about`, `/contact`, `/admissions`, `/auth/login`, `/results/checker`) | PASS — HTTP 200, SSR rendered |
| Browser visual QA (rendering, CSS/JS/fonts/images, deep links, console) | PASS — no console errors; one benign aborted `@vite/client` dev-script request (cosmetic, worth removing later) |
| Worker `workers.dev` enabled | PASS — API-verified `enabled: true`, version `94083342…` deployed with all bindings + `SESSION_SECRET` |
| Worker HTTP reachable from this Mac | **BLOCKED — local network interference, not Cloudflare.** Evidence: DNS returns non-Cloudflare IP `104.244.46.93` for `*.workers.dev` (poisoned); forcing resolution to a known-good Cloudflare IP (`172.66.44.145`) completes TLS for `pages.dev` SNI but is **connection-reset** for `workers.dev` SNI → SNI-based filtering on this network. Verify the Worker from any other network. |

## 7. Security and environment separation

- Auth middleware: PASS — unauthenticated `/api/v1/students` → 401.
- CSRF double-submit: PASS — mutating request with session but no token → 403; logout with token → 200.
- Fail-closed auth: PASS — wrong password → 401; session absent after logout.
- `SESSION_SECRET` on Pages is a fresh random value, independent of the Worker's. Sessions issued on Pages are not valid on the Worker and vice versa. Acceptable; rotate both if one is ever exposed.
- **Approved deviation:** with explicit user approval, the public preview is bound to production resources. Demo seed accounts (e.g. `admin@victoriouschildren.school`, default seed password) exist in the production database — **change or disable these before real school use.**

## 8. Workflow test results (on Pages, production DB, demo accounts)

| Workflow | Result |
|---|---|
| Health check | PASS |
| Login (demo admin) | PASS — HTTP 200, session + CSRF cookies issued |
| Authenticated `/auth/me` | PASS — identity and permissions returned |
| Protected read (`/api/v1/students`) | PASS — 200, demo records returned |
| Public read (`/api/v1/public/news`) | PASS — 200 |
| CSRF rejection | PASS — 403 |
| Unauthenticated rejection | PASS — 401 |
| Logout + session invalidation | PASS |
| R2 file access | NOT TESTED (write-only flows available) |
| Queue publish / consume | NOT TESTED (would write production data / send notifications) |
| Cron triggers | NOT TESTED (runs on Worker; safe to observe in dashboard logs) |
| Payments (Paystack) | NOT TESTED (deliberately; no secret set on Pages) |
| Admissions / attendance / results / fees writes | NOT TESTED (production data) |

## 9. Manual Dashboard actions still required

1. **Verify Worker from another network**: open `https://sms-production.victoriouschildrenschool1.workers.dev/api/v1/health` off this network — expect `database:true`. This Mac cannot reach `*.workers.dev` (see §6).
2. **Rotate demo credentials** (Dashboard → D1 → `sms-production`, or via app): change passwords / deactivate the five demo seed users before real use.
3. Optional: add `PAYSTACK_SECRET_KEY` to Pages (Dashboard → Pages → `vcs-school-preview` → Settings → Variables and Secrets) only if checkout should run on the Pages URL.

## 10. Commands

```bash
cd app

# Deploy web app to Pages (publishes to the stable hostname)
npm run deploy:pages:preview        # cloudflare-pages build → dist/ → vcs-school-preview

# Deploy background Worker (queue consumer + cron)
npm run deploy:worker:production    # cloudflare-module build → .output/ → sms-production

# Verify after deploy
curl -s https://vcs-school-preview.pages.dev/api/v1/health   # expect database:true

# Roll back Pages: Dashboard → Pages → vcs-school-preview → Deployments → Rollback
# Roll back Worker:
npx wrangler rollback -e production # code only; DB migrations never roll back
```

## 11. Outstanding risks and blockers

1. **BLOCKED:** `*.workers.dev` unreachable from this network (DNS poison + SNI reset). Worker runtime itself is API-verified healthy. Re-verify off-network.
2. Demo accounts with known passwords exist in production — rotate before real use.
3. Preview Pages environment is bound to production data (approved). Any public-URL user with valid credentials reaches real records.
4. Queue/cron/R2/payment workflows not exercised end-to-end in this pass (by design, to avoid production side effects).
5. The npm script name `deploy:pages:preview` deploys with `--branch=main`, which is the Pages **production** environment of the `vcs-school-preview` project. Naming only; no separate preview channel is currently used.
