# Phase 19 — VCS Design System Migration (Portal & Dashboard)

> Status: **In progress.** Owner approved 2026-12-06. First increment
> delivers `dashboard.vue` as a showcase; owner reviews visually before
> the rollout fans out to the remaining pages.

## 1. Goal

Make the authenticated School Management System (staff dashboard +
management pages) visually consistent with the public website and role
portals by migrating every page from legacy Tailwind utilities
(`bg-gray-*`, `text-indigo-*`, ad-hoc chrome) onto the canonical VCS
design system: semantic tokens in `app/assets/css/main.css` + the `Vcs*`
component library in `app/components/` + a shared staff layout shell.

**Non-goals (explicitly out of scope this phase):** no routing changes,
no API changes, no behavior/logic changes, no new features, no dark mode
(spec 08 §74 defers it), no deploy. DOM structure, `v-if` permission
gates, and event handlers must remain behaviorally identical — only
presentation classes and component usage change.

## 2. Authority

- `docs/spec/v2/03_UI_UX_DESIGN_BRIEF.md` — primary visual contract
- `docs/spec/v2/08_DESIGN_SYSTEM.md` — implementation-level spec
- `app/assets/css/main.css` — live tokens (`@theme`)
- `app/components/Vcs*.vue` + `app/components/vcs/` — component library

## 3. Current state (audit 2026-12-06)

**Already migrated (no legacy utilities):** all public pages
(`/`, `/about`, `/news`, …) and all role portals under
`app/pages/portal/` (student/parent/teacher), which use
`layouts/portal.vue`.

**Legacy (in scope — 43 pages, confirmed by grep for
`bg-gray-*|text-gray-*|border-gray-*|text-indigo-*|bg-indigo-*`):**

```
Root:      account, attendance, dashboard, documents, enrollments,
           exams, inventory, messages, my-classes, my-results,
           my-students, notifications, parents, roles, staff,
           students, teachers, timetable, users
manage/:   admissions, announcements, contact-messages, events, gallery
academics/: assignments, classes, sessions, subjects
auth/:     forgot-password, login, reset-password
finance/:  fees, invoices
assignments/: index
audit-logs/: index
exam-results/: enter
parents/me, payments/callback, reports/index, resources/index,
students/me, submissions/to-grade, teachers/me
```

**Structural gap:** staff pages have no shared layout shell — each page
(e.g. `dashboard.vue`) hand-rolls its own `<header>`. `public.vue` and
`portal.vue` exist; a `staff.vue` shell does not. There is intentionally
no `layouts/default.vue`.

## 4. Definition of Done (per page)

A page is migrated when:
1. No raw hex, no arbitrary Tailwind values, no `gray-*`/`indigo-*`
   legacy utilities remain (grep-verified).
2. All surfaces consume semantic tokens (`bg-surface`, `border-border-`,
   `text-text-*`, `text-brand-*`).
3. Reusable UI uses `Vcs*` components; no inline recreation of an
   existing component.
4. DOM structure, `auth.can(...)` gates, data loading, and event
   handlers are behaviorally unchanged.
5. The page adopts `definePageMeta({ layout: 'staff' })` (staff pages).
6. `npm run type-check`, `npm run test`, `npm run build` exit 0.
7. `npm run cf:dev` smoke: page renders at desktop + mobile with no
   console errors; functional flows unchanged.

## 5. Priority tiers & execution order

See the breakdown delivered to the owner. Sequence:

```
C-1 (this doc + scope lock) → C-2/C-3/C-4 (parallel: shell, component
audit, token map) → C-5 (baseline gate) → H-1 (dashboard showcase →
owner review) → H-2…H-9 (domain rollout, each gated) → M-1…M-6
(hardening) → L-1…L-3 (polish; L-4 dark mode deferred)
```

## 6. Release gate (every batch)

`type-check` + `test` + `build` green; `cf:dev` smoke passed;
before/after visual diff reviewed (intended changes only). Deploy is
manual Wrangler only with explicit owner approval — never automatic.

## 7. Increment 1 deliverable (this pass)

- This plan document.
- Baseline gate recorded (green/red starting state).
- `layouts/staff.vue` shared staff shell.
- `dashboard.vue` migrated to the shell + tokens + `Vcs*` components.
- Quality gate run; report to owner; **pause for visual approval**
  before H-2 and beyond.

## 8. Foundation completion review — 2026-12-06

The owner asked for evidence rather than retrospective completion claims.
Repository inspection produced this status:

| Item | Status | Evidence / remaining work |
| --- | --- | --- |
| C-1 governance | Partial | Scope, inventory and DoD exist here; the full before-state desktop/mobile screenshot baseline was not captured. |
| C-2 staff shell | Complete (foundation) | `layouts/staff.vue` provides identity, permission-gated nav, account/sign-out, skip link and container; dashboard adopted it. Other pages adopt it in their batches. |
| C-3 component audit | Partial | `Vcs*` inventory confirmed; `VcsInput` min/max-length gap filled for auth. A complete legacy-pattern coverage matrix remains open. |
| C-4 token parity | Partial | Live tokens inspected and applied to migrated pages; the comprehensive legacy-class → token/component map remains open. |
| C-5 quality/smoke harness | Partial | Baseline tests/type-check/build and real browser smoke were run; the reusable anonymous/authenticated, every-role, desktop/mobile checklist remains open. |

These partial items must not be reported as complete. Domain batches close
their own component/token needs without claiming the global matrices exist.

## 9. Delivery log

- **H-1 dashboard:** migrated and owner-approved.
- **H-2 auth:** shared `layouts/auth.vue`; login, forgot-password and
  reset-password migrated. `VcsInput` now forwards `minlength` and
  `maxlength` so reset-password client validation remains intact.
- **Global hydration hardening:** `plugins/pinia.ts` serializes store state
  into the Nuxt payload during SSR and restores it before client hydration.
  Verified with an empty console on an authenticated SSR dashboard load.
- **H-3 finance (implementation):** `finance/fees.vue` and
  `finance/invoices.vue` adopted the staff shell and VCS components;
  shared `BillingPanel.vue` and `payments/callback.vue` were migrated
  without adding a staff layout because parents also use them.
  `billing.vue` remains the thin compatibility wrapper. Local status-color
  maps were replaced by `VcsStatusBadge`; `issued`, `verified`, `refunded`
  and `void` tones were added centrally with unit coverage. Financial API
  calls, permission gates, money handling, checkout, receipt and QR logic
  are unchanged. Full gate and runtime smoke results are recorded after
  they complete in the README delivery entry.
- **H-3 verification:** legacy-style grep clean; `type-check` exit 0;
  64 test files / 783 tests passed; worker build exit 0. Staff fees and
  invoices plus parent billing/callback passed non-mutating `wrangler dev`
  browser smoke with empty consoles. Screenshot capture and physical
  390px resizing were unavailable, so mobile remains source-inspected and
  assigned to M-1 rather than claimed as runtime-verified.
- **H-4 People:** `students`, `parents`, `teachers`, `staff`, `users`,
  `roles` and `enrollments` adopted the staff shell and VCS primitives.
  Student guardian/enrollment details, user administration, role lookup,
  enrollment workflows and every RBAC gate remain unchanged. People status
  tones were centralized with focused coverage. Legacy scans and
  `type-check` passed; 64 test files / 784 tests passed; worker build exit
  0. All seven routes passed authenticated, non-mutating browser smoke;
  every tested create dialog closed without saving and no destructive
  action was submitted. Final console/network inspection was clean.
  Automation required login again after direct cross-page navigation.
  Physical mobile verification remains assigned to M-1.
- **H-5 Academics:** `academics/sessions`, `academics/classes` and
  `academics/subjects` adopted the staff shell and VCS primitives.
  Session/term management, the class detail panel (sections + subjects
  with compulsory toggle and max-score save) and subject administration
  are unchanged; every RBAC gate, payload and `confirm()` dialog is
  preserved. `open` was added to the central status-tone map with unit
  coverage. Legacy scans and `type-check` passed; 64 test files / 785
  tests passed; worker build exit 0. Runtime: auth API verified healthy
  (login and `/auth/me` → 200, superadmin 113 permissions) and
  server-side route resolution confirmed for each route, but full
  authenticated SSR rendering is blocked by a pre-existing SSR
  auth-state-isolation issue affecting all protected pages (verified not
  introduced by Phase 19 by reverting `plugins/pinia.ts` with no effect);
  recorded as a known limitation. No mutation performed. Mobile remains
  assigned to M-1. No migration, endpoint change, commit or deploy.
- **H-6 Schedule:** `timetable.vue` adopted the staff shell and VCS
  primitives; session/class/teacher filtering, the 7-column weekday grid,
  create/edit/watch handlers and the delete `confirm()` dialog are
  unchanged. The arbitrary `min-w-[1100px]` grid width was replaced with
  flex day columns (`w-40 shrink-0`) inside `overflow-x-auto`. Legacy
  scans and `type-check` passed; 64 test files / 785 tests passed; worker
  build exit 0. Same runtime limitation as H-5 (pre-existing SSR auth
  issue); no mutation performed. Mobile assigned to M-1. No migration,
  endpoint change, commit or deploy.
- **H-7 Teaching & Assessment:** `assignments/index`,
  `academics/assignments`, `exam-results/enter`, `submissions/to-grade`,
  `my-results`, `my-classes`, `my-students` and `resources/index` adopted
  the staff shell and VCS primitives. Both score-entry modes, fixed-point
  score handling, assignment lifecycle and roster flows are unchanged;
  every permission gate, payload and handler preserved. Two
  presentation-only class maps (`STATUS_STYLES`, `publicationBadge`) were
  deleted in favour of the central tone map. Legacy scans and
  `type-check` passed; 64 test files / 785 tests passed; worker build
  exit 0. Unknown statuses (`graded`, `returned`) render neutral rather
  than guessing a semantic tone — recorded as a deliberate limitation.
  Same runtime limitation as earlier batches (pre-existing SSR auth
  issue); no new smoke run (credential check blocked by environment
  policy); no mutation. Mobile assigned to M-1. No migration, endpoint
  change, commit or deploy.
- **H-8 Communication & Engagement:** `messages`, `notifications`,
  `manage/announcements`, `manage/contact-messages`, `manage/events`,
  `manage/gallery` and `manage/admissions` adopted the staff shell and
  VCS primitives; all four admission `UiBaseModal`s became `VcsModal`.
  Message master/detail, notification read state, announcement/event
  lifecycle, contact-message read/archive, gallery upload/delete and
  admission review/accept/enroll flows are unchanged. Local
  `STATUS_BADGES`/`DIRECTION_BADGES` maps were deleted; badges now use
  the central tone map. Admission intermediate statuses and `cancelled`
  render neutral — extending the central map is deferred, not guessed.
  Legacy scans and `type-check` passed; 64 test files / 785 tests passed;
  worker build exit 0. Same runtime limitation as earlier batches
  (pre-existing SSR auth issue); no new smoke run; no mutation. Mobile
  assigned to M-1. No migration, endpoint change, commit or deploy.
- **H-9 Operations & Self-service (completes H-1…H-9):** `account`,
  `attendance`, `documents`, `inventory`, `reports/index`,
  `audit-logs/index`, `parents/me`, `students/me` and `teachers/me`
  adopted the staff shell and VCS primitives. Repo-wide legacy scan is now
  empty — **0 legacy pages remain** under `app/pages`. Account
  profile/password (incl. `auth.hydrate` + cross-device sign-out),
  attendance registers/mark grid/report, document upload/delete (R2),
  inventory stock adjust/retire, all reports sections + CSV/PDF exports,
  audit-log filtering/export and the three role dashboards are unchanged;
  every permission gate, payload and handler preserved. `account.vue`
  received a new `definePageMeta({ layout: 'staff' })` (no permissions —
  self-service, global auth middleware enforces auth); inventory numeric
  fields bind as strings for `VcsInput` with `Number()` coercion at
  payload sites (payloads unchanged); local `STATUS_BADGES` maps removed.
  Legacy scans and `type-check` passed; 64 test files / 785 tests passed;
  worker build exit 0. Same runtime limitation as earlier batches
  (pre-existing SSR auth issue); no new smoke run; no mutation. Mobile
  assigned to M-1. No migration, endpoint change, commit or deploy. With
  H-9 done, the domain rollout is complete; remaining phase work is the
  M-1…M-6 hardening tier (incl. mobile verification) and L-1…L-3 polish.
