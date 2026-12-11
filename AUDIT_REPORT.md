# Production Readiness Audit — Victorious Children School SMS

**Date:** 2026-12-11
**Scope:** Full stack (Nuxt 4 + Cloudflare Workers/D1/R2/KV/Queues) — public website, authentication, all role portals, staff modules, API layer, business rules, UX and deployment readiness.
**Method:** Static review of every page, layout, middleware, service and API handler; route-graph reachability analysis; role-by-role runtime probing against a local D1 database seeded with demo users (admin / teacher / parent / student); browser verification of the login and staff-navigation flows; full quality gates.

**Coverage note:** 69 pages, 29 components, 301 API handlers and 8 migrations were enumerated. Every page was checked for metadata (layout, permissions, public flag) and for broken internal links; all 301 handlers were checked for an authentication guard (22 public handlers were individually reviewed as intentional); authentication, RBAC scoping, finance/Paystack, exams/results, attendance, admissions, contact/newsletter and the public content API were deep-reviewed and exercised at runtime.

**On separate login portals:** the system deliberately uses **one hardened credential store and one login endpoint** for every role; "portals" are the role-scoped workspaces entered after sign-in. Duplicating login forms per role would multiply attack surface without adding security. The login page now makes the four audiences explicit and routes each user to the correct portal, while still refusing to place an account in a portal it does not hold.

**Baseline measured before changes:** type-check 0 errors, 785 tests across 64 files, worker build OK.
**Final measured after remediation:** type-check 0 errors, **795 tests across 65 files**, worker build OK, runtime role probes PASS.

---

## 1. Executive summary

The platform's security foundations are strong: server-authoritative RBAC with 112 permission slugs, signed HttpOnly session cookies, CSRF double-submit protection, login/forgot/reset throttling, Paystack signature verification with idempotent reconciliation, refresh-token-free 12-hour sessions, revocation notifications, and audit logging. 279 of 301 API handlers require an authenticated actor; the remaining 22 are intentionally public (auth entry points, health, website content, applications, contact, newsletter, Paystack webhook) and all public write endpoints are throttled.

However, the audit found **two critical defects** that would have broken production use or leaked personal data, plus several high-impact gaps:

| ID | Severity | Finding | Status |
|----|----------|---------|--------|
| C-1 | **Critical** | Parents could enumerate every student and every guardian's contact details through the people directory API (`/students`, `/students/:id`, `/students/:id/parents`, `/parents`) | **Fixed** |
| C-2 | **Critical** | Nuxt route shadowing made `/students/me`, `/parents/me`, `/teachers/me` and all four `/academics/*` admin screens render the wrong page (the list/public page), making core academics CRUD unreachable | **Fixed** |
| H-1 | High | No navigation to ~30 staff modules; School Settings was completely orphaned (no inbound link anywhere) | **Fixed** |
| H-2 | High | No way to link a student/parent/teacher profile to a login account, so newly created real users could never sign in to their portal | **Fixed** |
| H-3 | High | `/settings`, `/billing`, `/payments/callback` rendered with no application shell; parents/students saw "Staff portal" chrome on account and self-service pages | **Fixed** |
| M-1 | Medium | Portal routes were not role-isolated: a student could open `/portal/parent` and see the parent shell | **Fixed** |
| M-2 | Medium | Single opaque login form gave no portal choice for student/parent/teacher/staff | **Fixed** |
| M-3 | Medium | Broken link `/my/assignments` (route never existed) | **Fixed** |
| M-4 | Medium | Server-side `setPageLayout()` usage produced Nuxt hydration warnings (removed during H-3) | **Fixed** |
| M-5 | Medium | CSP is report-only, not enforced | **Open (deliberate)** |
| L-1 | Low | Email addresses are never verified (`email_verified_at` never written) | **Open** |
| L-2 | Low | No self-service portal invitation/credentials email; onboarding requires an admin | **Open (documented)** |
| L-3 | Low | Public "About" page contains intentional placeholder copy | **Deferred (owner decision)** |
| L-4 | Low | Vitest environment bootstraps jsdom 65× (~77% of test time) | **Open** |

---

## 2. Critical findings

### C-1 — Broken row-level access control on the people directory (PII exposure)

**Severity:** Critical (privacy / authorization)
**Affected:** `GET /api/v1/students`, `GET /api/v1/students/:id`, `GET /api/v1/students/:id/parents`, `GET /api/v1/parents`, `GET /api/v1/parents/:id`, `GET /api/v1/parents/:id/children`

**Evidence (runtime, before fix):**
- Logged in as `parent@victoriouschildren.school`, `GET /api/v1/students?perPage=100` returned **all 4 students** in the school (name, admission number, date of birth, class).
- The same parent fetched three other children's detail records (`/students/:id` → 200) and a classmate's guardian contact list (`/students/:id/parents` → 200).
- Logged in as `teacher@...`, `GET /api/v1/parents` returned every guardian's profile (email, phone, address).

**Root cause:** The permission matrix grants `students.view` and `parents.view` to teacher and parent roles so the *scoped* self-service endpoints can work. The directory endpoints only checked `requirePermission(...)` and then called `listStudents()` / `getStudentOrThrow()` with no row-level constraint. The README (§7) requires parent-child and teacher-class access to be enforced server-side, but only the finance/exam/attendance services implemented it.

**Remediation implemented:**
- New `server/utils/auth/people-access.ts` resolves the caller's business scope once per request (staff / own children / taught classes / own student record) and exposes pure predicates `canReadStudentRow`, `canReadParentRow`, plus `studentDirectoryFilter`.
- `listStudents(query, extraWhere)` now accepts a directory filter.
- All six endpoints apply the scope; the guardian directory additionally requires a staff permission (`parents.update`), because `parents.view` alone must not expose the whole guardian list to teachers.
- 10 new unit tests cover the staff/parent/teacher/student/none matrix.

**Verified after fix:**

| Caller | `/students` | other child `/students/:id` | own child | `/parents` |
|--------|-------------|------------------------------|-----------|------------|
| parent | 1 row (own child) | 403 | 200 | 403 |
| teacher | 2 rows (taught classes) | in-class 200 / other 403 | — | 403 |
| student | 1 row (self) | self 403→own only | — | 403 |
| admin | all rows | 200 | 200 | 200 |

---

### C-2 — Route shadowing broke self-service and academics pages

**Severity:** Critical (core functionality unreachable)
**Affected:** `/students/me`, `/parents/me`, `/teachers/me`, `/academics/sessions`, `/academics/classes`, `/academics/subjects`, `/academics/assignments`

**Evidence (runtime):** `GET /students/me` rendered the **Students list** page (`<h1>Students</h1>`); `GET /academics/sessions` rendered the **public Academics** page. This affected every role.

**Root cause:** Nuxt file-based routing treats `pages/students.vue` and `pages/students/me.vue` as a nested route: the list page becomes the parent component and `me.vue` its child. Because `students.vue` does not render `<NuxtPage />`, the child never appears and the parent content is shown. The same applied to `parents.vue`, `teachers.vue` and the public `academics.vue` vs. the four staff pages in `pages/academics/`.

**Remediation implemented:**
- Converted the four list/public pages to directory indexes (`students/index.vue`, `parents/index.vue`, `teachers/index.vue`, `academics/index.vue`), which makes Nuxt generate a pass-through parent route.
- Explicitly overrode inherited route meta on the children (`layout`, `public: false`) so the `me` pages still receive role-aware chrome and the academics screens are treated as authenticated.
- Confirmed no other file/directory conflicts remain via a route-tree check.

**Verified after fix:** the three self pages render "My dashboard" with the correct portal shell; all four academics pages render their own headings; the public `/academics` page still renders for anonymous visitors.

---

## 3. High findings

### H-1 — Most staff modules had no navigation entry

**Root cause:** The staff header only exposed Dashboard, Students, Academics, Attendance, Finance and Reports. ~30 implemented modules (users, roles, parents, teachers, staff, enrollments, timetable, exams, assignments, resources, results entry, submissions to grade, announcements, events, gallery, messages, notifications, documents, inventory, audit logs, admissions, contact messages, fee structures, **school settings**) were reachable only by typing a URL. A reachability analysis showed `/settings` had **no inbound link anywhere** in the codebase.

**Fix:** New shared `components/ShellChrome.vue` + `utils/staff-nav.ts` render a permission-filtered, grouped **Menu** panel (People / Academics / Teaching / Attendance & reports / Finance / Admissions / Communication / Operations / System) in addition to the compact primary nav. Items the caller cannot access are never shown. Verified in a real browser: admin → Menu → School settings navigates to `/settings` with the staff shell.

### H-2 — No account provisioning path for real students/parents/teachers

**Root cause:** `students`, `parents` and `teachers` tables (and shared types) have a nullable `user_id`, but the create/update schemas omitted `userId` and no UI exposed it. Only the demo seed linked profiles to users. A school that created a student and parent through the admin UI would end up with profiles that could never sign in — the parent portal, teacher portal and student portal would be unusable for real data.

**Fix:**
- Added optional nullable `userId` to the student, parent and teacher schemas.
- Added a "Login account" picker to the three admin modals (shown only to callers with `users.view`), listing active accounts; clearing it unlinks.
- Verified end-to-end against the local D1 database: created a user, assigned the student role, linked `STU-004`, signed in as that user, `GET /api/v1/students/me` returned STU-004, then unlinked and soft-deleted the test account.

**Remaining:** account creation and role assignment are still two admin steps (Login accounts → roles). A combined "provision portal access" wizard is recommended for scale (see backlog).

### H-3 — Missing / wrong application shells

**Root cause:** There was intentionally no `layouts/default.vue`; pages must opt into `public`, `auth`, `staff` or `portal`. `/settings` had no layout (bare page), and `/billing` + `/payments/callback` had no layout either. Portal users opening `/account`, `/parents/me`, `/students/me`, `/teachers/me` were given the staff shell ("Staff portal").

**Fix:** Extracted the authenticated chrome into `ShellChrome.vue`, rewrote `layouts/staff.vue` and `layouts/portal.vue` as thin wrappers, and added `layouts/default.vue` that selects the staff shell or the correct role portal from the caller's roles. `/settings` now explicitly uses the staff layout; the three formerly bare pages and the four self pages inherit the role-appropriate shell. Verified by SSR probes for every role and by browser.

---

## 4. Medium findings

| ID | Finding | Root cause | Resolution |
|----|---------|------------|------------|
| M-1 | A student could open `/portal/parent` (and a parent `/portal/teacher`) and see another role's shell. | Portal pages only checked `dashboard.view`; no route-level role gate. | Global middleware now requires the matching portal role (admins may inspect all portals) and redirects others to their own landing page. Verified: student → 302 to `/portal/student`; admin → 200. |
| M-2 | One anonymous login form with no indication of which portal it serves. | Unified credential system, no portal affordance. | Login page now presents Student / Parent / Teacher / Staff-Adm-in choices; post-login target follows the chosen portal only if the account holds that role, otherwise the account's real landing. `?redirect=` still wins and is validated against open redirects. Browser-verified. |
| M-3 | "Pending assignments" card linked to `/my/assignments`, which does not exist (only the API does). | Stale route. | Card now links to `/portal/student`. |
| M-4 | Nuxt emitted `NUXT_E2007` hydration warnings on the server. | `setPageLayout()` called inside component setup. | Removed in favour of the route/layout architecture above. No warnings in the final dev log. |
| M-5 | CSP is `Content-Security-Policy-Report-Only`. | Deliberate rollout choice (inline styles from Nuxt/Tailwind). | **Open.** Enforce after collecting report data; see backlog. |
| M-6 | Teacher/student/parent dashboard widgets on `/dashboard` are unreachable for pure portal roles. | Middleware redirects those roles from `/dashboard` to their portal; only dual-role admins see the widgets. | **Open (low impact).** Either remove the dead branches or expose the widgets in the portals. |

---

## 5. Low findings / known limitations

| ID | Finding | Notes |
|----|---------|-------|
| L-1 | Email addresses are never verified. | `users.email_verified_at` exists but is never set; password reset trusts possession of the email. Acceptable for launch if credential emails are sent only to verified staff-entered addresses; implement verification before self-service email changes. |
| L-2 | No invitation/credential email flow. | Admins create the account, set a temporary password, then link the profile (now possible). A "send invitation" email using the existing transactional mail adapter is a recommended enhancement. |
| L-3 | Public "About" page placeholder copy. | Owner decision; not a defect. |
| L-4 | Vitest spends ~77% of runtime bootstrapping jsdom 65 times. | Use `pool: 'vmThreads'` or `isolate: false`; does not affect production. |
| L-5 | R2-dependent features (logo/gallery/documents) need `npm run cf:dev` locally. | Documented; production unaffected. |
| L-6 | Dark mode / M-1…M-6 polish tier from the design-system plan. | Explicitly deferred by the owner. |

---

## 6. Missing functionality and unimplemented requirements (as found)

1. **Portal account provisioning** — implemented at the record level (linking); a one-click provisioning wizard and credential delivery are not implemented.
2. **Email verification** — schema field present, flow absent.
3. **Self-registration** — intentionally absent (school-managed accounts); confirm this is a product decision.
4. **Multi-factor authentication** — absent (not a stated requirement; recommended for admin accounts).
5. **Enforced CSP** — report-only.
6. **Teacher assignment creation on behalf of students / parent assignment visibility** — documented product limitations from earlier phases, unchanged.
7. **Backups, monitoring/alerting and a production deploy/rollback drill** — carried as launch tasks in the master README; not code defects.
8. **Real-content reseed** — the production database must be wiped and seeded with real data (demo accounts `password123` must not go live).

---

## 7. Prioritized remediation plan

### Done in this pass
1. Enforce row-level scoping on the people directory (C-1).
2. Repair the route tree for self-service and academics pages (C-2).
3. Add complete permission-filtered staff navigation (H-1).
4. Add login-account linking to student/parent/teacher administration (H-2).
5. Add a role-aware default shell and fix bare pages (H-3).
6. Isolate role portals and add explicit portal selection at login (M-1, M-2).
7. Fix the stale assignment link and remove the server-side layout mutation (M-3, M-4).

### Recommended next (before go-live)
1. **Operational:** wipe demo data, reseed, set production `SESSION_SECRET`, D1/KV ids, R2, Paystack keys, `RESEND_API_KEY`/`SEND_FROM_EMAIL`, and run `wrangler d1 migrations apply`.
2. **Security hardening:** enforce CSP after a report-only observation window; add an MFA option for admin/super-admin; add email verification before allowing email changes.
3. **Onboarding UX:** a single "Provision portal access" action that creates the user, assigns the role, links the profile and emails an invitation with a one-time password reset link.
4. **Auth observability:** alert on repeated login throttles and on `auth.session.revoked` events; document the KV-outage behaviour (fail-closed → all sessions invalid).
5. **Performance:** make portal pages SSR-hydrated with `useAsyncData` for first paint (currently `onMounted` fetches), and fix the Vitest environment bootstrap.
6. **Accessibility/QA:** complete the M-1…M-6 viewport matrix, keyboard-only pass, and screen-reader pass for the new menu panel and portal chooser.
7. **Cleanup:** remove or repurpose the legacy `/dashboard` role widgets and the duplicate `/billing` page once bookmarks are irrelevant.

---

## 8. Verification log (final state)

- `npm run type-check` → exit 0.
- `npm run test` → **795/795 passed, 65 files** (includes 10 new people-access tests).
- `npm run build:worker` → success (Cloudflare module output).
- `git diff --check` → clean.
- Runtime role probes (local D1, demo seed):
  - Parent `/students` → 1 row (own child); other child detail → 403; own child → 200; `/parents` → 403.
  - Teacher `/students` → 2 rows (taught classes); `/parents` → 403.
  - Student `/students` → self only; cross detail → 403.
  - Admin `/students` → all; `/parents` → all.
  - Student `/portal/parent` → 302 to `/portal/student`; admin `/portal/parent` → 200.
  - `/students/me`, `/parents/me`, `/teachers/me` → correct self page + role shell.
  - `/academics/sessions|classes|subjects|assignments` → correct admin page.
  - `/settings` → staff shell, reachable from the Menu.
- Browser verification: parent portal login flow (portal card → parent dashboard), and admin Menu → School settings.
- Account provisioning: create user → assign role → link `STU-004` → sign in → `students/me` returns STU-004 → unlink/delete.

---

## 9. Architecture notes (unchanged)

- Nuxt 4 SPA/SSR hybrid on a single Cloudflare Worker (`cloudflare-module` preset) with static assets, D1, R2, KV and Queues; manual `wrangler deploy -e production`.
- Server middleware `00.auth.ts` resolves the session into `event.context.auth` for every request; handlers enforce permissions individually (defence in depth).
- Public/content endpoints are separate from authenticated `/api/v1` modules; the public website consumes them with `useAsyncData` for SEO.
- Portals are first-class: `/portal/student`, `/portal/parent`, `/portal/teacher`, each with its own API namespace (`/students/me`, `/parents/me`, `/teachers/me`) and scoped services.
- Business rules (money in kobo, fixed-point scores, ISO timestamps, UUID ids, soft deletes, audit logs) are intact; no schema migrations were required by this remediation.
