# TRAE CN MASTER DEVELOPMENT README

## Victorious Children School --- School Management System (SMS)

### Nuxt 4 + TypeScript + Vue 3 + Nitro + Cloudflare Workers + D1 + R2 + KV

> **MASTER SOURCE OF TRUTH.** Build the authenticated SMS first. Build
> the public school website later.
>
> This README is the single authoritative project specification. The
> v2.0 D1 spec package at `docs/spec/v2/` (placed 2026-09-21) is the
> canonical directive for the D1 migration. PostgreSQL/Neon/Hyperdrive
> were decommissioned on 2026-09-24; D1 is the sole database engine
> (see §51 change log and §52).

## 1. Final architecture

This project uses the following approved stack:

-   Frontend + server: Nuxt 4 (Vue 3, TypeScript, Nitro server routes).
-   Database: Cloudflare D1 (SQLite) — sole database engine in every
    environment (decommissioned PostgreSQL/Neon/Hyperdrive 2026-09-24).
-   ORM: Drizzle ORM (SQLite dialect).
-   Validation: zod schemas shared between client and server.
-   Compute: Cloudflare Workers + Workers Static Assets (Nitro
    `cloudflare-module` preset, deployed manually with Wrangler).
-   Files: Cloudflare R2 through Worker bindings only (no S3 keys).
-   Background jobs: Cloudflare Queues; scheduled tasks: Cron Triggers.
-   Edge state: Cloudflare KV (rate limiter + session revocation;
    non-authoritative).
-   Edge/security: Cloudflare DNS, TLS, WAF, rate limiting.
-   Source control: Git + GitHub.
-   AI IDE: TRAE CN.
-   Testing: Vitest, @vue/test-utils, Playwright (future E2E).
-   Production: Cloudflare Workers + D1 + R2 + KV behind Cloudflare.

Architecture:

``` text
Cloudflare (DNS, TLS, WAF, CDN)
   |
   v
Nuxt 4 — Vue 3 + TypeScript (pages/components)
   |
   v
Nitro server routes /api/v1 (auth, RBAC, validation, domain logic)
   |
   +---- Cloudflare D1 (authoritative; via env.DB binding)
   +---- Cloudflare R2 (objects/files)
   +---- Cloudflare KV (rate limit + session revocation; non-authoritative)
   +---- Cloudflare Queues (background jobs)
```

Do not introduce React/Next.js, Laravel, MySQL/MongoDB, Supabase,
Firebase, PlanetScale, Docker, Codespaces, or a second backend
framework without an explicitly approved Architecture Decision
Record. PostgreSQL, Neon, and Hyperdrive are decommissioned
(2026-09-24); D1 is the sole database engine.

### Type conventions (v2.0 D1 spec, 2026-09-21)

-   Money: INTEGER kobo (₦150,000 = 15,000,000).
-   Scores / weights / grade boundaries: INTEGER fixed-point ×100.
-   Timestamps: TEXT ISO-8601 UTC.
-   Dates: `YYYY-MM-DD`. Times: `HH:MM:SS`.
-   IDs: TEXT app-generated UUIDs.
-   Enums: TEXT + CHECK constraint (not pgEnum).

## 2. Product boundary

Build a production-ready multi-role School Management System for
nursery, primary, JSS and SS operations. The first release must not
depend on a public marketing website.

Initial roles:

1.  Super Admin
2.  Admin
3.  Teacher
4.  Student
5.  Parent

Future roles may include Accountant, Principal, Vice Principal, Exam
Officer, Receptionist, Librarian, Transport Officer and other staff.

The system must preserve historical academic and financial records
across sessions and terms.

## 3. Core modules

-   Authentication and account security
-   RBAC and permissions
-   School settings
-   Academic sessions and terms
-   Classes and sections
-   Subjects and class subjects
-   Teacher assignments
-   Students
-   Parents/guardians
-   Teachers/staff
-   Enrollments
-   Timetable
-   Attendance
-   Assignments and submissions
-   Learning resources
-   Exams and assessments
-   Scores/results
-   Configurable grading
-   Result approval/publication
-   Report cards
-   Fees, invoices, payments and receipts
-   Admissions
-   Documents
-   Announcements
-   Notifications
-   Messaging
-   Events
-   Gallery
-   Reports/exports
-   Audit logs
-   R2 file management

## 4. Non-goals for initial build

Do not begin with:

-   public marketing homepage
-   public CMS website
-   public SEO pages
-   public gallery/events website
-   public admissions marketing pages

Later structure may be:

``` text
www.school-domain.com       -> public website
portal.school-domain.com    -> authenticated SMS
api.school-domain.com       -> versioned API/integrations
```

The exact domain must be supplied by the project owner; never invent
one.

## 5. TRAE operating rules

Before every change TRAE must:

1.  Read `README.md` and `PROJECT_RULES.md`.
2.  Inspect the repository and existing implementation.
3.  Identify the current phase.
4.  Make a small implementation plan.
5.  Implement only the approved phase/task.
6.  Add/update tests.
7.  Run relevant checks.
8.  Update documentation.
9.  Report files, migrations, endpoints, tests and known limitations.

TRAE must never:

-   invent requirements;
-   overwrite unrelated work;
-   rewrite the project unnecessarily;
-   bypass authorization;
-   hard-code school policies, fees or grading rules;
-   hard-code secrets;
-   commit `.env` or credentials;
-   use real student data in fixtures;
-   expose private files publicly;
-   trust client-supplied roles, permissions or payment status;
-   delete historical academic records merely because a student leaves;
-   introduce duplicate models/routes/migrations;
-   build the public website before the SMS foundation is stable.

## 6. Project rules file

Create `PROJECT_RULES.md` at repository root. It must include:

``` text
Mission: production-ready School Management System.
Frontend + backend: Nuxt 4 + TypeScript (Vue 3 + Nitro).
Database: Cloudflare D1 (SQLite).
Object storage: Cloudflare R2.
Compute: Cloudflare Workers. Background jobs: Cloudflare Queues.

Use Vue 3 Composition API and <script setup lang="ts">.
Use strict TypeScript across client and server.
Use reusable components.
Use zod schemas for validation (shared in shared/schemas/).
Use Nitro server middleware for authentication and RBAC.
Use server/services/ for multi-step domain workflows.
Use database transactions for multi-write operations.
Use D1 as the sole authoritative source of truth (PostgreSQL/Neon/
Hyperdrive decommissioned 2026-09-24; see §52).
Use R2 for objects, D1 for file metadata.
Keep server routes thin; domain logic lives in server/services/.
Never hard-code secrets or school policy.
Never trust client authorization claims.
Preserve historical records.
Add tests for critical behavior and authorization boundaries.
Run type-check, tests, lint and build before completing a phase.
Document architectural deviations.
```

## 7. Roles and access boundaries

### Super Admin

System-level operator; roles/permissions, school/system settings,
integrations, storage, audit logs and high-level administration.

### Admin

Broad school operations according to explicit permissions: people,
academics, admissions, attendance, results, finance, timetable,
communications, reports and settings.

### Teacher

Own profile, assigned classes/subjects, timetable, permitted attendance,
assignments, resources, grading and result entry/submission. No finance
access unless explicitly granted.

### Student

Own profile, enrollment, timetable, attendance, assignments,
submissions, published results/report cards, announcements and permitted
resources. No access to other students.

### Parent

Own account and only linked children. Can view child academics,
attendance, timetable, published results, report cards, fees, invoices,
payments, receipts, announcements and permitted communications.

Parent-child access must always be enforced server-side through the
authenticated parent's links.

## 8. Permission model

Use explicit permissions rather than scattered role-name checks. At
minimum support:

``` text
dashboard.view
school.settings.view / school.settings.update
users.view / users.create / users.update / users.delete
roles.view / roles.manage
students.view / students.create / students.update / students.delete / students.archive / students.export
parents.view / parents.create / parents.update / parents.link_children
teachers.view / teachers.create / teachers.update / teachers.delete
academic_sessions.view / academic_sessions.manage
terms.view / terms.manage
classes.view / classes.manage
sections.view / sections.manage
subjects.view / subjects.manage
class_subjects.manage
teacher_assignments.manage
enrollments.view / enrollments.create / enrollments.update
attendance.view / attendance.mark / attendance.update / attendance.approve / attendance.export
assignments.view / assignments.create / assignments.update / assignments.delete
submissions.view / submissions.grade
resources.view / resources.manage
exams.view / exams.create / exams.update
exam_results.view / exam_results.enter / exam_results.update / exam_results.submit / exam_results.approve / exam_results.publish
report_cards.view / report_cards.generate / report_cards.publish
fees.view / fees.manage_structure
invoices.view / invoices.create / invoices.update
payments.view / payments.record / payments.verify / payments.refund
receipts.view / receipts.generate
finance.export
admissions.view / admissions.create / admissions.update / admissions.review / admissions.approve / admissions.reject
admissions.documents.view / admissions.documents.manage
timetable.view / timetable.manage
announcements.view / announcements.create / announcements.update / announcements.publish
notifications.view
messages.view / messages.send
reports.view / reports.export
audit_logs.view
```

## 9. UI/UX direction

The portal must feel like a modern SaaS product, with a refined
Apple-inspired level of simplicity and polish without copying
proprietary designs.

Desktop shell:

``` text
+----------------------------------------------------------------+
| School | Session | Search | Notifications | Profile            |
+-------------+--------------------------------------------------+
| Sidebar     | Page title / actions                           |
| Dashboard   | KPI cards / filters / tables / charts             |
| Students    |                                                  |
| Academics   | Main content                                     |
| Attendance  |                                                  |
| Finance     |                                                  |
| Reports     |                                                  |
| Settings    |                                                  |
+-------------+--------------------------------------------------+
```

Mobile requirements:

-   collapsible navigation
-   responsive tables/card fallback
-   no horizontal overflow
-   touch-friendly controls
-   accessible forms
-   clear loading, empty, error and success states
-   confirmations for destructive actions
-   restrained animation

Use reusable Vue components rather than page-specific duplication.

## 10. Application structure (client)

``` text
app/
├── app.vue
├── pages/              # file-based routing (auth/admin/teacher/student/parent)
├── components/         # {ui,forms,tables,charts,navigation,feedback}
├── layouts/
├── composables/
├── middleware/         # client route guards (UX only)
├── plugins/
├── stores/             # Pinia
├── assets/
└── public/
```

Use a centralized API access layer (`$fetch` wrappers / composables);
do not scatter raw HTTP calls throughout components. Use Pinia for
genuinely shared state, not every API response.

## 11. Server / API structure (Nitro)

``` text
server/
├── api/v1/             # server routes (thin: validate, authorize, respond)
├── middleware/         # auth session + RBAC enforcement
├── services/           # multi-step domain workflows
├── repositories/       # Drizzle data access
├── plugins/
└── utils/

shared/
├── types/              # types shared by client and server
└── schemas/            # zod validation schemas

database/
├── schema/             # Drizzle table definitions
├── migrations/         # generated SQL migrations
└── seeds/
```

Keep server routes thin. Use Drizzle relationships, zod validation,
server middleware authorization and database transactions. Client route
guards are UX only; server middleware is authoritative.

## 12. Database model

Primary tables:

``` text
users
roles
permissions
role_permissions
user_roles
school_settings

students
parents
teachers
staff_profiles
student_parents

academic_sessions
terms
classes
sections
subjects
class_subjects
teacher_subjects
teacher_class_assignments
student_enrollments

timetable_entries

attendance_sessions
attendance_records

assignments
assignment_attachments
assignment_submissions

assessment_types
exams
exam_subjects
assessment_scores
exam_scores
grading_scales
grading_scale_items
result_publications
report_cards

fee_structures
fee_items
student_invoices
invoice_items
payments
payment_receipts

admission_applications
admission_documents
admission_assessments

announcements
notifications
messages

events
gallery_albums
gallery_images

audit_logs
```

Rules:

-   D1 is the sole authoritative source of truth (PostgreSQL/Neon/
    Hyperdrive decommissioned 2026-09-24 — see §52).
-   Use foreign keys and meaningful unique constraints.
-   Index real query paths.
-   Use exact decimal types for money.
-   Preserve timestamps and academic history.
-   Use transactions for financial/result workflows.
-   Use soft deletion only where domain-appropriate.
-   Never use floating point for monetary calculations.

## 13. Academic model

Sessions contain terms, for example:

``` text
2026/2027
├── First Term
├── Second Term
└── Third Term
```

Support Crèche/Nursery/Primary/JSS/SS and sections such as A/B/C without
hard-coding them.

Enrollment must track student, session, optional term, class, section,
enrollment date, status and roll number.

Never infer historical enrollment from the student's current class
alone.

## 14. Student lifecycle

``` text
Applicant -> Admitted -> Enrolled -> Active -> Graduated/Transferred/Withdrawn/Archived
```

Leaving school must not destroy historical records.

## 15. Attendance

Statuses:

``` text
present
absent
late
excused
```

Support daily marking, editing with permission, reports, student/class
percentages, session/term history and configurable parent notifications.
Prevent duplicate records for the same student and attendance context.

## 16. Timetable

Entries contain session, term, class, section, subject, teacher, room,
weekday, start and end times.

Prevent obvious conflicts:

-   teacher in two classes at once
-   class in two subjects at once
-   room used twice at once

## 17. Assignments/resources

Assignments contain teacher, class/section, subject, title,
instructions, due date, maximum score, attachments, publish date and
status.

Submissions contain student, assignment, text/file, submitted time,
score, feedback, grader and grading time.

Resources may include PDFs, slides, handouts and images. Store objects
in R2 and metadata in D1.

## 18. Exams/results/grading

Support configurable assessment types such as CA/test, assignment,
midterm, examination, practical and project.

Result workflow:

``` text
Draft -> Submitted -> Approved -> Published
```

Only published results are visible to students/parents unless an
explicitly authorized preview exists.

Grades must be configurable. Example only:

``` text
70-100 A
60-69  B
50-59  C
45-49  D
40-44  E
0-39   F
```

Do not hard-code ranges in controllers or Vue components.

Report cards must support student/session/term/class, subject results,
totals, average, grade, remarks, attendance, teacher/principal remarks
and signature placeholders. Support generate, preview, publish, PDF and
print.

## 19. Finance

Model:

``` text
Fee Structure -> Invoice -> Invoice Items -> Payment -> Verification -> Receipt
```

Support fee structures/items, discounts if approved, invoices, payments,
verification, receipts, balances and reports.

Money must use exact numeric types.

Payment integrations, when added, must use verified webhooks,
idempotency, provider references and secure secrets. Never trust browser
payment success alone.

## 20. Admissions

Workflow:

``` text
Application -> Documents -> Review -> Assessment/Interview -> Decision -> Admission -> Enrollment
```

Support application status, documents, assessments, notes and decisions.

## 21. Communication

Support announcements, notifications and controlled messaging.
Announcements should support draft/scheduled/published/archived states
and audience targeting.

Bulk notifications/emails must use queues.

## 22. Events/gallery

Events contain title, description, date/time, location, audience and
status.

Gallery uses albums and images. Images belong in R2;
thumbnails/optimization may be asynchronous.

## 23. R2 storage

Use separate buckets/environments, for example:

``` text
sms-production
```

Object prefixes may include:

``` text
students/photos/
admissions/documents/
assignments/attachments/
assignments/submissions/
resources/
report-cards/
receipts/
events/
gallery/
exports/
```

D1 stores object metadata. R2 stores the object. Private objects must
remain private and be served through authorized backend access or
temporary/presigned URLs.

Validate uploads server-side by type, MIME, size, category and
authorization. Generate safe object keys. Never trust filenames or
client MIME declarations.

## 24. API

Use `/api/v1` and consistent JSON responses.

Authentication:

``` text
POST /api/v1/auth/login
POST /api/v1/auth/logout
GET  /api/v1/auth/me
POST /api/v1/auth/forgot-password
POST /api/v1/auth/reset-password
```

Core resources:

``` text
GET/POST        /api/v1/students
GET/PUT/DELETE  /api/v1/students/{student}
POST            /api/v1/students/{student}/archive

GET/POST        /api/v1/parents
GET/PUT         /api/v1/parents/{parent}
POST            /api/v1/parents/{parent}/children

GET/POST        /api/v1/teachers
GET/PUT         /api/v1/teachers/{teacher}

GET/POST/PUT    /api/v1/enrollments/{enrollment}

GET/POST/PUT    /api/v1/attendance/sessions
POST            /api/v1/attendance/sessions/{session}/submit
POST            /api/v1/attendance/sessions/{session}/approve

GET/POST/PUT    /api/v1/assignments
POST            /api/v1/assignments/{assignment}/publish
GET             /api/v1/assignments/{assignment}/submissions
POST            /api/v1/assignments/{assignment}/submissions
PUT             /api/v1/submissions/{submission}/grade

GET/POST/PUT    /api/v1/exams
POST            /api/v1/exams/{exam}/open
POST            /api/v1/exams/{exam}/close
POST            /api/v1/exam-results/{result}/submit
POST            /api/v1/exam-results/{result}/approve
POST            /api/v1/exam-results/{result}/publish
GET             /api/v1/students/{student}/results
GET             /api/v1/students/{student}/report-cards

GET/POST/PUT    /api/v1/fee-structures
GET/POST/PUT    /api/v1/invoices
GET/POST        /api/v1/payments
POST            /api/v1/payments/{payment}/verify
POST            /api/v1/payments/{payment}/refund
GET             /api/v1/payments/{payment}/receipt
GET             /api/v1/finance/outstanding
GET             /api/v1/finance/summary

GET/POST/PUT    /api/v1/admissions
POST            /api/v1/admissions/{application}/review
POST            /api/v1/admissions/{application}/approve
POST            /api/v1/admissions/{application}/reject
```

Use pagination for large collections. Support safe search/filter/sort.
Never expose internal SQL/errors.

## 25. Authentication/security

Use Nitro server middleware with signed, HTTP-only, Secure, SameSite
session cookies. Support login, logout, password reset, session
security, optional email verification, throttling, strong password
rules and 2FA-ready architecture. (Sessions may use cookie-only signed
state or Cloudflare KV server-side sessions if revocation requires it.)

Security requirements:

-   HTTPS
-   CSRF protection for state-changing cookie-authenticated requests
-   password hashing (argon2/bcrypt via Web Crypto or a vetted library)
-   server-side authorization (Nitro middleware, never UI-only checks)
-   validation (zod on every server route)
-   XSS/SQL-injection protections through Vue auto-escaping and Drizzle
    parameterized queries
-   rate limiting (Cloudflare WAF plus server-side limits)
-   secure cookies
-   private files
-   least-privilege database accounts
-   audit logging
-   safe error responses
-   secret management (gitignored local `.env`; `wrangler secret put`)

Frontend route guards are UX only; server middleware is authoritative.

## 26. Audit logs

Audit sensitive operations: authentication/security events,
user/role/permission changes, student/enrollment changes, attendance
edits, score changes, result approval/publication,
invoice/payment/refund changes, admission decisions, sensitive file
access and settings changes.

Never log passwords, tokens, API/R2 secrets, private keys or card data.

## 27. Dashboards

Admin: student/teacher/parent/class counts, attendance rate, outstanding
fees, admissions pipeline, attendance, collections, results awaiting
approval, events, announcements and audit activity; quick actions for
common tasks.

Teacher: assigned classes, timetable, attendance due, assignments to
grade, results to complete and announcements.

Student: current class, timetable, attendance, assignments, published
results, announcements, optional fees, report card and resources.

Parent: child selector, child summaries, attendance, results, fees,
assignments, events, announcements and invoice/payment/receipt actions.

## 28. Queues and scheduler

Use Cloudflare Queues for work that must not block a request or that
exceeds Worker CPU limits:

``` text
GenerateReportCard
GenerateReceipt
SendNotification
SendEmail
ProcessCSVImport
ProcessBulkAnnouncement
ProcessPaymentWebhook
GenerateExport
ProcessImage
```

Cloudflare Cron Triggers handle scheduled work: fee reminders,
attendance reminders, scheduled announcements, admission expiration,
report jobs and cleanup. Jobs must be safe to retry and idempotent.
Critical database writes remain transactional and are never deferred
to a queue.

## 29. Environment strategy

Two environments:

``` text
LOCAL DEV (Mac + local D1) -> PRODUCTION
```

### Local development

Development runs on the local machine with Node 24 and npm from `app/`.
The D1 `DB` binding declared in `wrangler.toml` is reached through
`wrangler`'s `getPlatformProxy({ persist: true })` during both
`nuxt dev` and `wrangler dev`, with R2 emulated on local disk — no
remote Cloudflare resources and no external database server are needed
for development. No Docker, Kubernetes, Redis, Codespace, PHP, Composer
or Laravel tooling is required; background jobs use Cloudflare Queues
(Phase 10).

``` text
npm install
npm run dev       # Nuxt dev server (Node runtime; local D1 via proxy)
npm run cf:dev    # build + wrangler dev (Workers + binding emulation)
```

### Remote / managed services

-   The production D1 database is Cloudflare-managed (provisioned with
    `wrangler d1 create`); the same `DB` binding is reached through
    the Workers runtime. Nothing is provisioned remotely during local
    development.
-   R2 objects, Queues and the Worker runtime are Cloudflare-managed.
-   No PHP, Composer, Redis server, or long-lived application server is
    required anywhere.

### Production

Worker `sms-production` (Wrangler named environment `production`),
`sms-production` R2 bucket, separate `sms-production` D1 database,
Full (strict) TLS and WAF. Never use real student data outside local
development fixtures.

Environments are deployed only by manual Wrangler commands from the
local machine (see §39); there is no Git-based automatic deployment.

## 30. Developer machine

The development machine (the current setup: 2017 Intel MacBook,
macOS 13, 8 GB RAM) runs the full toolchain locally. No PHP, Composer,
Redis, Docker, Kubernetes, Laravel Herd, or Codespace is required.

What the machine needs:

``` text
TRAE CN (IDE)
Node.js 24 + npm 11 (verified: Node v24.11.1 / npm 11.6.2)
Git
A modern browser
```

No external database server is required — D1 is emulated locally by
`wrangler` (Miniflare-backed SQLite under `.wrangler/state/v3/d1/`).

## 31. Local setup

``` bash
# 1. Install dependencies (from app/)
cd app
npm install

# 2. Create your local environment file (never committed)
cp .env.example .env
#    edit .env: set a random SESSION_SECRET (openssl rand -base64 48).
#    No DATABASE_URL is needed — D1 is reached through the DB binding
#    in wrangler.toml via wrangler's getPlatformProxy.

# 3. Prepare the local D1 database (Miniflare-backed, persisted under
#    .wrangler/state/v3/d1/)
npm run db:migrate
npm run db:seed        # fake demo data only

# 4. Authenticate Wrangler once (opens the browser) — only required for
#    deploys/remote operations; plain `wrangler dev` works without it
npx wrangler login
npx wrangler whoami
```

Verify:

``` bash
node -v                # expect v24.x
npm -v                 # expect 11.x
npx wrangler --version
git --version
```

Run the app:

``` text
npm run dev       # http://localhost:3000 (Node runtime; local D1 proxy)
npm run cf:dev    # Workers runtime emulation with local R2 on disk and
                  # local D1 (wrangler.toml [[d1_databases]]). Never use
                  # --remote locally.
```

Do not start feature work until these checks pass. The quality gate
before every deploy is `npm run test`, `npm run type-check` and
`npm run build` (see §34).

## 32. Repository

Monorepo:

``` text
School_Management_System/
├── README.md                  # master source of truth
├── PROJECT_RULES.md
├── ARCHITECTURE_FEASIBILITY_ASSESSMENT.md
├── ARCHITECTURE_DECISION_RECORD.md
├── MIGRATION_PLAN.md
├── .env.example
├── .gitignore
├── app/                       # Nuxt 4 application (client + Nitro server)
├── frontend/                  # original Vue 3 scaffold (preserved reference)
├── docs/
└── .github/workflows/
```

The original `frontend/` Vue 3 scaffold is preserved until the Nuxt app
reaches feature parity. Deletion requires an explicit approved
checkpoint.

## 33. Git/GitHub

Branches:

``` text
main
develop
feature/*
fix/*
hotfix/*
```

Use pull requests and CI. Protect `main`. Keep `.env` ignored. Enable
secret scanning/push protection and dependency alerts where available.

Commit examples:

``` text
feat: add student enrollment workflow
fix: prevent duplicate attendance records
test: add parent authorization coverage
refactor: move result calculation into service
docs: update R2 deployment instructions
```

## 34. Quality gates and deployment

There is **no CI/CD deployment pipeline**: no GitHub Actions deploy, no
Cloudflare Pages Git integration, no Workers Builds, and no automatic
production deployment on push or pull request. GitHub is used
strictly for source control and version history.

Before every release the developer runs the quality gate locally in
`app/`:

``` text
npm run test         # vitest (unit/component/server tests)
npm run type-check   # nuxt typecheck (strict TypeScript)
npm run build        # Nitro cloudflare-module Worker build
```

Releases are then initiated **manually** from the local machine with
Wrangler (`npm run deploy:production`; see §39). Never deploy without
passing the local checks. Apply migrations locally with `npm run
db:migrate` (D1) or remotely with `wrangler d1 migrations apply DB -e
production --remote` before deploying.

## 35. Testing

Server tests (Vitest) must cover authentication, authorization,
parent-child isolation, teacher scope, student isolation, attendance
uniqueness, timetable conflicts, result workflow, grade calculations,
finance, payments, admissions, file access and audit logging.

Client tests cover components, forms, validation, stores, route guards
and API error states.

E2E tests (Playwright, future) cover login, student creation, parent
linking, teacher assignment, attendance, assignments, results,
invoices/payments/receipts, admissions and report cards.

## 36. Seed data

Create repeatable fake demo data for roles, permissions, users,
sessions, terms, classes, subjects and relationships. Never use real
personal data.

## 37. Performance

Use pagination, indexes, eager loading, query optimization, caching only
where justified, queues for expensive work, optimized images and
lazy-loaded frontend modules where helpful. Avoid N+1 queries and giant
API responses.

## 38. Accessibility/privacy

Use semantic HTML, labels, keyboard navigation, visible focus,
accessible errors and sufficient contrast. Collect only necessary school
data, restrict access, audit sensitive operations and do not expose
private data in URLs unnecessarily.

## 39. Cloudflare

Approved Cloudflare services and their purpose:

``` text
Workers     — Nuxt/Nitro application runtime (SSR + API)
D1          — SQLite database (authoritative; sole database engine)
R2          — object storage (files, photos, documents, receipts)
Queues      — background jobs (reports, emails, notifications, images)
Cron Triggers — scheduled tasks
DNS         — domain management
TLS         — HTTPS at the edge (Full strict)
WAF         — managed and custom firewall rules
Rate Limiting — edge-level throttling (e.g. /api/v1/auth/login)
```

KV is permitted only for non-authoritative caching or server-side
sessions if required; D1 remains the source of truth. Durable Objects
are permitted only where strong-consistency coordination is
demonstrated (e.g. a timetable booking lock).

Configure safe caching only for public/static content. Do not cache
private authenticated responses. Cloudflare does not replace
application authorization.

### Deployment model — manual Wrangler to Workers

The Nuxt app builds with Nitro's `cloudflare-module` preset to
`.output/server/index.mjs` (the Worker) plus `.output/public` (Workers
Static Assets). `app/wrangler.toml` declares `main`, the `[assets]`
binding (`ASSETS`), and the named environment `production`,
with its own D1 database id and R2 bucket. Bindings reach the app
through `event.context.cloudflare.env`; the D1 client is initialised
from `env.DB` per isolate (`server/plugins/cloudflare.ts` +
`server/utils/db.ts`), and R2 is used exclusively via the `R2_BUCKET`
binding (no S3 key/secret in the Worker).

``` text
Local Mac ── git push ──► GitHub (version history only; never deploys)
Local Mac ── wrangler ──► Cloudflare Workers (production)
```

One-time provisioning (resources are not created by deploys):

``` text
wrangler d1 create sms-production
wrangler r2 bucket create sms-production
wrangler kv namespace create sms-edge-production
wrangler queues create sms-notifications-production
wrangler secret put SESSION_SECRET -e production
```

Put the returned D1 database id and KV namespace id into
`app/wrangler.toml` (replacing the `REPLACE_WITH_PRODUCTION_D1_ID` and
`REPLACE_WITH_PRODUCTION_EDGE_KV_ID` placeholders). Apply schema
remotely with `wrangler d1 migrations apply DB -e production --remote`.

PRODUCTION STATUS: D1/R2/KV/Queues provisioned and the `sms-production`
Worker deployed 2026-09-24 (staging tier removed from the codebase the
same day; the dormant `sms-staging` Worker + Neon `sms_staging` PG
database are left intact but unreferenced). Demo seed data is loaded
for smoke verification — wipe and re-seed with real data before going
truly live.

Daily commands, run from `app/`:

``` text
npm run dev                # Nuxt dev server (Node; local D1 via proxy)
npm run cf:dev             # build + wrangler dev (full Worker emulation;
                           # local D1 via [[d1_databases]] in wrangler.toml,
                           # R2 emulated on disk; never pass --remote)
npm run deploy:production  # build + wrangler deploy -e production
```

Release order: local quality gate (§34) → `npm run db:migrate` (local
D1) or `wrangler d1 migrations apply DB -e production --remote`
(production) → manual Wrangler deploy. `SESSION_SECRET` must remain
stable across deploys; `EXPOSE_RESET_TOKENS` must never be enabled
outside local development.

The legacy Cloudflare Pages configuration has been removed; the project
deploys exclusively as a Workers + Static Assets bundle via the
`cloudflare-module` Nitro preset. Queues, Queue consumers and Cron
Triggers are wired from Phase 12 Part B / Phase 13 onward.

### Observability

No extra monitoring products are required. Use Wrangler and the
Cloudflare dashboard (Workers & Pages → select `sms-production`):

``` text
# Live request/console/error log stream for an environment (Ctrl-C to exit)
npx wrangler tail sms-production

# Recent deployments with version ids and upload timestamps
npx wrangler deployments list -e production
```

The dashboard shows per-deployment request volume, CPU time, errors and
the currently active version id. The application emits no secrets to
logs; audit events go to the D1 `audit_logs` table, not to Worker
logs.

### Manual rollback (code only — never destructive to the database)

Each `wrangler deploy` creates an immutable Worker version. Rolling back
re-points traffic at a previous version and does not touch D1,
R2 objects, or migrations:

``` text
# 1. Find the known-good version id
npx wrangler deployments list -e production

# 2. Roll traffic back to it
npx wrangler rollback -e production      # prompts for confirmation
```

Rollback applies to Worker code and configuration only. Database
migrations are not reversed automatically — migrations are kept forward-
compatible with the previously deployed Worker, and data changes must be
handled with explicit, approved forward migrations.

## 40. Migration order

Use this dependency-aware sequence unless a documented dependency
requires adjustment:

``` text
users -> roles -> permissions -> role_permissions -> user_roles -> school_settings
academic_sessions -> terms -> classes -> sections -> subjects -> class_subjects
students -> parents -> teachers -> staff_profiles -> student_parents
teacher_subjects -> teacher_class_assignments -> student_enrollments
timetable_entries
attendance_sessions -> attendance_records
assignments -> assignment_attachments -> assignment_submissions
assessment_types -> exams -> exam_subjects -> grading_scales -> grading_scale_items
assessment_scores -> exam_scores -> result_publications -> report_cards
fee_structures -> fee_items -> student_invoices -> invoice_items -> payments -> payment_receipts
admission_applications -> admission_documents -> admission_assessments
announcements -> notifications -> messages
events -> gallery_albums -> gallery_images
audit_logs
```

## 41. Development phases

### Phase 0 --- Infrastructure & architecture migration  ✅ COMPLETE

Nuxt 4 scaffold (`app/`), Cloudflare Pages/Workers Nitro preset,
Drizzle ORM, PostgreSQL connection, foundation schema (users, roles,
permissions, join tables, school settings, audit logs), R2/Hyperdrive/
Queues wrangler bindings, Tailwind v4, Pinia, Vitest, devcontainer
(Node 24 + PostgreSQL 16), single-job CI.

Acceptance: Nuxt app builds for Cloudflare, type-check/tests pass,
migration SQL generates, Codespace and CI configured. — MET.

### Phase 1 --- Foundation  ✅ COMPLETE

Full PostgreSQL schema (all tables in §12/§40 via Drizzle), shared zod
schemas and TypeScript domain types, database seeders (fake demo data),
API conventions/error handling, and the frontend design system /
navigation shell.

Delivered in this migration increment (data layer foundation):

- Domain-split Drizzle schema under `app/database/schema/`
  (`enums`, `core`, `academics`, `people`, `enrollment`, `attendance`,
  `assignments`, `exams`, `finance`, `admissions`, `communication`,
  `events`) aggregated by `schema/index.ts`: **52 tables, 16 pg enums**.
- All money and grade/score columns use `NUMERIC` (20 such columns);
  no `real`/`double precision` anywhere.
- Shared zod validation foundation in `app/shared/schemas/`
  (`common`, `auth`, `academics`) reused by client and Nitro server.
- Idempotent RBAC + demo seeder: `app/database/seeds/` (permission
  catalog from §8, five roles, role/permission grants, five fake demo
  users with PBKDF2-hashed passwords (the Web Crypto hashing util was
  added in Phase 2; the seeder was re-pointed to it), school settings, one current
  session + three terms, starter classes/sections/subjects). Run with
  `npm run db:seed` (`DATABASE_URL` required; `SEED_PASSWORD` optional).
- Initial migration `0000_clever_garia.sql` regenerated from the full
  schema.
- Checks: `nuxt typecheck` exit 0, Vitest **20/20 pass**, `nuxt build`
  succeeds for the `cloudflare-pages` preset.

Not yet done in Phase 1 (deferred to keep increments small): API
conventions/error-handling middleware and the frontend design system /
navigation shell — these lead directly into Phase 2.

Acceptance: complete schema generates; migrations are reproducible;
validation and RBAC seed data are tested; type-check, tests and build
all pass. — MET for the data-layer foundation.

### Phase 2 --- Authentication/RBAC  ✅ COMPLETE

Users, roles, permissions, Nitro auth middleware (signed HTTP-only
cookies), RBAC permission middleware, client route protection, role
dashboards and audit foundation.

Delivered in this increment:

-   **Password hashing** with the Web Crypto API
    (`app/server/utils/auth/password.ts`): PBKDF2-HMAC-SHA-512,
    210,000 iterations, 16-byte salt, 64-byte key. Stored as
    `pbkdf2$sha512$<iter>$<salt>$<hash>`. Chosen over argon2/bcrypt so
    the same code runs natively on both Cloudflare Workers and Node
    without native bindings. Includes a password fingerprint used to
    invalidate reset tokens after a password change. The demo seeder
    now uses this util (its old scrypt hashes are upgraded on upsert).
-   **Signed, purpose-bound tokens** (`tokens.ts`): HMAC-SHA-256
    session tokens (7-day TTL, 30 days when "remember me") and
    1-hour password-reset tokens, formatted
    `<payloadB64url>.<sigB64url>` and verified constant-time. Sessions
    are cookie-only (no server-side session/KV store yet).
-   **Secure cookies** (`cookies.ts`): `sms_session` is HTTP-only,
    `Secure`, `SameSite=Lax`, `path=/`; a non-HTTP-only `sms_csrf`
    cookie supports the double-submit CSRF check.
-   **Auth context + RBAC** (`context.ts`, `permissions.ts`,
    `rbac.ts`): on every request the session is verified and the
    user's roles/permissions are aggregated in one SQL query.
    `requireUser` (401), `requireRole` and `requirePermission(slug)`
    (403) guard server routes; `super_admin` has wildcard access.
    Client route guards in `app/middleware/auth.global.ts` are UX only
    --- the server guards are authoritative.
-   **CSRF middleware** (`middleware/00.auth.ts`): authenticated
    state-changing `/api/` requests (non-GET/HEAD/OPTIONS) must send a
    valid `x-csrf-token` header matching the session-derived CSRF
    token. Safe methods and unauthenticated requests are exempt.
-   **Endpoints** under `/api/v1/auth`: `login`, `logout`, `me`,
    `forgot-password`, `reset-password`. Login uses a sliding-window
    rate limiter (10 attempts / 5 min per IP+email) with a
    `Retry-After` header, returns one generic error for unknown email
    or wrong password, and stamps `lastLoginAt`.
-   **Audit logging** (`utils/audit.ts`): login success/failure,
    logout and password reset are written to `audit_logs` (best
    effort) with sensitive fields stripped and the client IP recorded.
-   **Client**: `app/services/api.ts` (sends cookies, attaches the
    CSRF header automatically), Pinia `useAuthStore` with a `can()`
    permission getter, a global route guard, a login page and a
    protected dashboard that demonstrates role/permission rendering.
-   Validation failures return a uniform `422` with a field-level
    `data.errors` map (shared zod schemas).
-   Checks: `nuxt typecheck` exit 0, Vitest **46/46 pass** (7 files),
    `nuxt build` succeeds for the `cloudflare-pages` preset.

Known limitations (deferred by design):

-   The login limiter is in-memory and therefore per Worker isolate;
    a shared KV/Durable Object limiter and WAF rules come with
    hardening (Phase 12/13).
-   No server-side session revocation yet (stateless signed cookies);
    logout clears the cookie. A revocation list (KV/DB) is a later
    hardening item.
-   Forgot-password returns the reset token only when the server-only
    `EXPOSE_RESET_TOKENS` flag is true (local dev); real email delivery
    is deferred to Phase 10 (Queues/communication).
-   Endpoint-level HTTP integration tests are not included (no live
    PostgreSQL on the Mac); the crypto, token, RBAC and throttle logic
    is covered by pure unit tests. Parent/child row-level data
    isolation is enforced alongside the modules that own that data.

Acceptance: auth works end-to-end, RBAC is enforced server-side,
type-check/tests/build all pass. --- MET (pending live verification in
Codespaces with PostgreSQL).

### Phase 3 --- Academic foundation  ✅ COMPLETE

Sessions, terms, classes, sections, subjects, class subjects and teacher
assignments.

Delivered:

-   Shared zod schemas (`shared/schemas/academics.ts`) and API types
    (`shared/types`) for every Phase 3 resource, including date-order
    rules, partial/no-op-update rejection, uuid relation checks and a
    `booleanParamSchema` preprocessor (`"false"` must not coerce to
    `true`). `maxScore: null` explicitly clears a class-subject score.
-   Server services: `academic-structure.ts` (sessions, terms,
    classes, sections, subjects and class subjects) and
    `teacher-academics.ts` (teacher lookup, teacher subjects and class
    assignments). Server-side invariants: slugs are derived and
    uniquified server-side; setting a session/term current clears the
    flag on siblings inside a transaction; term dates must sit inside
    the session; assignment creation verifies the teacher, class,
    session and subject exist, the section belongs to the class and
    the class offers the subject; duplicate links return 409.
-   Thin Nitro routes under `/api/v1` (27 route files) with
    `requirePermission` checks (`*.view` / `*.manage`,
    `class_subjects.manage`, `teacher_assignments.manage`,
    `teachers.view`), 422 validation, 404/409 mapping, 201 on create
    and audit records for every mutation. Structure deletes are
    deactivations (`isActive = false`) to preserve history; teacher
    links/assignments are removed directly.
-   Server utilities: `smsSlugify`, pagination envelope helper,
    Date→JSON serializers, Postgres error classifiers (23505/23503)
    and typed query/body parsing.
-   Client: `put`/`del` on the api service, typed
    `services/academics.ts`, a `usePaginated` collection composable,
    an accessible `UiBaseModal`, and four permission-guarded pages —
    `academics/sessions` (sessions + terms tabs), `academics/classes`
    (class detail with sections and offered subjects),
    `academics/subjects` and `academics/assignments` (teacher subjects
    and class allocations). Dashboard gains gated Academics links.
-   RBAC catalog: teachers additionally receive
    `academic_sessions.view` and `terms.view` so they can read the
    academic calendar.
-   Seeder: four fake teachers (one linked to the demo teacher login),
    teacher-subject capability links and four teacher class
    assignments for the current session. Fully idempotent; no real
    personal data.
-   No database migration was required — all Phase 3 tables existed in
    the Phase 1 schema and initial migration.

Known limitations (deferred by design):

-   Teacher profile CRUD (staff records, user linking, lifecycle) is
    Phase 4; Phase 3 seeds minimal teachers only so assignments work.
-   No endpoint-level HTTP integration tests yet (no live PostgreSQL on
    the Mac): the new logic is covered by 33 pure unit tests (schema
    contract + slug helper); live verification in Codespaces is
    pending.
-   Class/section student capacity enforcement and timetable conflict
    checks arrive with Phases 4/5.

Acceptance: full academic foundation CRUD works through authorized
endpoints and admin UI, relations and single-current invariants are
enforced server-side, type-check, 79 tests and Cloudflare build pass.
--- MET (pending live verification in Codespaces with PostgreSQL).

### Phase 4 --- People  ✅ COMPLETE

Students, parents, teachers, staff foundation, parent-child links and
enrollment/lifecycle.

**Delivered**

- Shared zod schemas and TypeScript types for students, parents,
  teachers, staff, student-parent links and enrollments
  (`app/shared/schemas/people.ts`, `app/shared/types/index.ts`).
- People service (`app/server/services/people.ts`) with full CRUD,
  soft-delete (archive/deactivate via `deletedAt`), parent↔student
  linking, and enrollment lifecycle.
- 31 Nitro routes under `/api/v1` (students, parents, teachers, staff,
  enrollments) with RBAC + audit logging. See `docs/API.md` Phase 4.
- `staff.view/.create/.update/.delete` permissions added to the RBAC
  catalog; admin inherits all.
- Client service (`app/services/people.ts`) and 5 admin pages:
  `students.vue` (with guardian links and enrollment history),
  `parents.vue`, `teachers.vue`, `staff.vue`, `enrollments.vue`.
  Dashboard gains a **People** section gated by permissions.
- Demo data: 4 students, 3 parents, parent-child links and current-term
  enrollments seeded.
- Enrollment `create` validates student/session/class (and term-in-
  session, section-in-class) and returns `409` on duplicate placement.
- Migration `0001_glossy_golden_guardian.sql` adds unique indexes on
  `parents.email` and `staff_profiles.staff_number` so seeder upserts
  are idempotent.

**Limitations / known**

- No live PostgreSQL verification on the Mac thin client; schema logic
  covered by `app/shared/__tests__/people.test.ts` (18 cases).
- `parents.link_children` permission controls student-parent link
  routes (POST/PUT/DELETE).
- Enrollment delete uses the `enrollments.update` permission (no
  `enrollments.delete` exists in the catalog).

### Phase 5 --- Timetable/attendance  ✅ COMPLETE

Timetable, conflict detection, attendance, reports and approval where
required.

**Delivered**

- Shared zod schemas and TypeScript types for timetable entries and
  attendance sessions/records/reports
  (`app/shared/schemas/schedule.ts`, `app/shared/types/index.ts`).
- Schedule service (`app/server/services/schedule.ts`):
  - timetable CRUD with server-side conflict detection (teacher
    double-booked, class double-booked, room double-booked) on
    overlapping weekday slots, term/section scope aware; half-open
    intervals so back-to-back lessons are allowed; reference validation
    (term-in-session, section-in-class, subject/teacher existence);
  - attendance registers with bulk upsert marking, enrollment
    validation, open → submitted → approved workflow, approved-register
    locking;
  - class percentage report and per-student session/term history;
    attendance rate = (present + late) / total.
- 15 Nitro routes under `/api/v1/timetable` and `/api/v1/attendance`
  with RBAC (`timetable.view/.manage`, `attendance.view/.mark/.update/
  .approve`) and audit logging. See `docs/API.md` Phase 5.
- Client service (`app/services/schedule.ts`) and pages:
  `timetable.vue` (weekly grid + create/edit/delete) and
  `attendance.vue` (registers, marking roster, submit/approve, class
  report). Dashboard gains a **Schedule** section. `UiBaseModal` gains
  an optional `wide` size.
- Pure, unit-tested overlap helper (`server/utils/time.ts`).
- Seeder: 7 demo timetable entries plus one submitted Primary 1
  register with records; all pre-checked for idempotency.
- 17 new unit tests (schedule schemas + time overlap); 114 tests pass,
  type-check and Cloudflare build pass.

**Limitations / known**

- No new database migration needed (timetable/attendance tables existed
  from the initial schema); live PostgreSQL verification pending in
  Codespaces (`db:migrate` + `db:seed`).
- `attendance.export` exists in the catalog but no CSV/PDF export yet
  (deferred with reporting work).
- Configurable parent attendance notifications (README §15) are not
  built this phase (depends on Phase 10 communication).
- Student/parent attendance views are permission-gated but not yet
  row-scoped to "own timetable/own children" (consistent with prior
  phases; row-level scoping delivered in Phase 12 Part A — teachers now
  see only their own classes, students/parents their own/children's).

### Phase 6 --- Assignments/resources  ✅ COMPLETE

Assignments, submissions, grading, resources and R2 integration.

**Delivered**

- Shared zod schemas and TypeScript types for assignments, attachments,
  submissions and learning resources
  (`app/shared/schemas/assignments.ts`, `app/shared/types/index.ts`).
- Storage layer (`server/utils/storage.ts`) over the `R2_BUCKET`
  Worker binding: safe object keys (`assignments/attachments/…`,
  `assignments/submissions/…`, `resources/…`), private authorized
  download streaming, metadata/byte cleanup on delete; pure,
  unit-tested upload validation (`server/utils/uploads.ts`): size caps
  (25 MB / 50 MB), MIME allow-list and extension/MIME cross-check,
  filename sanitization; multipart helper (`server/utils/multipart.ts`).
- Assignments service (`server/services/assignments.ts`): CRUD with
  draft/scheduled/published/archived state (publishing stamps
  `publishedAt`), reference validation (term-in-session,
  section-in-class), teacher-ownership enforcement, R2-backed
  attachments; one submission per student per assignment with
  draft → submitted/late → graded/returned workflow (late derived from
  due date), graded-lock, inline score/feedback grading bounded by
  maxScore; students only see published assignments for classes (and
  sections) they are actively enrolled in.
- Resources service (`server/services/resources.ts`): school-wide or
  class/subject-scoped resource library, published visibility for
  students, metadata CRUD with R2 byte lifecycle.
- 22 Nitro routes under `/api/v1/assignments`, `/api/v1/resources` and
  `/api/v1/my`, JSON + multipart support, RBAC and audit
  (`submissions.create` added to the catalog for the student role).
  See `docs/API.md` Phase 6.
- Client service (`app/services/assignments.ts`), role-adaptive
  `pages/assignments/index.vue` (staff create/manage/attach/grade;
  students draft, upload, submit, view grades) and
  `pages/resources/index.vue` (upload, download, publish); dashboard
  gains a **Teaching** section.
- Seeder: one published Primary 1 assignment with a graded text
  submission (STU-001, 90/100) and one draft JSS 1 assignment; no
  seeded files (R2 objects cannot exist before binding configuration);
  idempotent.
- 29 new unit tests (assignment/resource schemas, upload validation,
  object-key construction); 143 tests pass, type-check and Cloudflare
  build pass.

**Limitations / known**

- File routes require the R2 binding; plain `nuxt dev` returns 503 for
  object I/O — run via `wrangler dev` (or production).
  The S3-compatible credentials fallback in runtime config is wired in
  Phase 13. Live R2 verification in production (`db:migrate` + `db:seed`).
- Magic-byte content sniffing was delivered in Phase 12 Part A
  (`sniffMagicBytes` + `assertSniffMatchesDeclared` in
  `server/utils/uploads.ts`, wired into `readUpload`); anti-malware
  scanning (e.g. a ClamAV/AV gateway) remains deferred. Validation uses
  declared MIME + extension agreement plus the magic-byte check.
- Assignment creation requires a teacher-linked account; admins create
  via a teacher login (assigning-on-behalf can be added later).
- Resource files cannot be replaced in place (delete + re-upload);
  `scheduled` assignments store `publishedAt` but are not auto-published
  by a cron yet (deployment/Queues phase).
- Parent assignment views and submission notifications are not built
  (Phase 10); gradebook/report aggregation is Phase 7.

### Phase 7 --- Exams/results  ✅ COMPLETE

Assessment types, exams, scores, grading scales, approval, publication
and report cards. Result workflow is a state machine
(`draft → submitted → approved → published`) with scores locked once
`submitted`. Students/parents only see `published` results. Report
cards have metadata + JSON view + workflow only; PDF generation is
deferred to a later phase (`objectKey` stays null). Staff `/exams` page
manages exams, scores and the publication workflow; student/parent
`/results` page shows published subject results and report cards. See
`docs/API.md` Phase 7.

### Phase 8 --- Finance  ✅ COMPLETE

Fee structures and fee items, invoices (draft → issued → partially
paid → paid / void), manual payment recording and verification,
refunds, auto-generated receipts, balances and finance reports
(outstanding, summary, CSV export). Money is NUMERIC(12,2) transported
as strings and computed in integer cents. Parents/students are scoped
to their own/children's data on `/billing`; staff manage fees on
`/finance/fees` and invoices/payments on `/finance/invoices`. Payments
are recorded and verified manually this phase — the payment
gateway/webhook integration is deferred (`providerReference` and
`idempotencyKey` columns are reserved) and receipts are metadata-only
JSON (`objectKey` stays null); PDF receipts are deferred. See
`docs/API.md` Phase 8.

### Phase 9 --- Admissions  ✅ COMPLETE

Staff-intake applications (`applied → documents_submitted →
under_review → assessment_scheduled → assessed → accepted →
enrolled`, plus `waitlisted`/`rejected`/`withdrawn`), R2-backed
applicant documents with metadata in PostgreSQL (multipart upload,
authorized streaming download, 10 MB limit), entrance
assessments/interviews (schedule, score, result), review and
accept/reject/waitlist/withdraw decisions with notes, and a separate
two-step conversion: enroll an accepted/waitlisted application in one
transaction that creates the student (staff-supplied admission
number), the active enrollment and, optionally, a guardian parent
record. Numbers are `APP-YYYY-NNNN`; all routes are staff-only
(admin/super_admin permissions) and live on `/admissions`. The public,
unauthenticated application form is deferred to Phase 18, and R2
upload/download returns 503 under plain Node dev (use `npm run cf:dev`
or a deployed environment). See `docs/API.md` Phase 9.

### Phase 10 --- Communication/events  ✅ COMPLETE

Announcements (draft/scheduled/published/archived with audience
targeting and synchronous notification fan-out on publish — moved to
the async queue consumer in Phase 12 Part B), notifications
(per-recipient, list/mark-read/delete scoped to the authenticated
user), internal messages (send by email or user ID, inbox with
mark-read), events (CRUD with audience), and gallery (albums +
R2-backed images with multipart upload, authorized streaming
download, 25 MB limit). Queue producer bindings declared in
`wrangler.toml`; the consumer + `queue()` handler landed in Phase 12
Part B. Learning resources deferred (Phase 7 territory);
thumbnail/optimization pipeline deferred to Phase 12; public
events/gallery website deferred to Phase 18. Gallery upload/download
returns 503 under plain Node dev (use `npm run cf:dev`). See
`docs/API.md` Phase 10.

### Phase 11 --- Reports/audit  ✅ COMPLETE

Operational reports, exports and audit UI. Audit log viewer
(super_admin-only via `audit_logs.view`) with filter bar (action,
resource, user, dates, search), expandable rows showing `resourceId`
and pretty-printed `metadata`, and CSV export (gated by
`reports.export`). Reports overview endpoint (school-wide counts for
students/teachers/parents/staff/classes/sections/subjects, with
enrollments-by-status and announcements-by-status breakdowns and
upcoming/past event counts). Attendance per-class report (present/
absent/late/excused totals + rate) and enrollment per-class-by-status
report, both with CSV export. Student directory CSV export using the
previously-dormant `students.export` slug. Dashboard adds Reports +
Audit logs sections. Ten idempotent audit log seed rows cover typical
actions (auth.login.success, role.update, student.create/archive,
invoice.create, attendance.mark, payment.verify,
announcement.publish, admission.advance, user.update). No new
permissions or migrations. Delivered in Phase 12: row-level scoping for
teachers (Part A), queue consumer handler (Part B), PDF report cards
(Part C / Option A), xlsx exports + admissions-pipeline report + PDF
audit certificates (Part C / Option B), and on-Worker WASM gallery
image thumbnails (Part C / Option C). See `docs/API.md` Phase 11.

### Phase 12 --- Hardening  ✅ COMPLETE

Security, authorization, file security, rate limits, queues,
performance, accessibility and review.

**Part A --- Security & authorization hardening  ✅ COMPLETE**

- File-upload magic-byte content sniffing
  (`server/utils/uploads.ts`): `sniffMagicBytes` reads the leading bytes
  and `assertSniffMatchesDeclared` verifies the sniffed family is
  consistent with the declared MIME. Wired into `readUpload`
  (`server/utils/multipart.ts`) so all five upload routes
  (assignment attachments, submissions, gallery images, resources,
  admission documents) inherit it. A renamed EXE/PNG/etc. named `.pdf`
  with a matching declared type now returns 422. Recognised: PDF, PNG,
  JPEG, GIF, WebP, SVG, ZIP/OOXML, legacy Office OLE, MZ/ELF
  executables, plus a printable-text heuristic. Unknown content falls
  back to the existing declared-MIME + extension check.
- Shared business-actor resolver (`server/utils/auth/actor.ts`):
  `resolveActorProfile(event, staffPermission)` resolves the caller's
  teacherId / studentId / staffProfileId / parent's children, cached
  per request on `event.context.actorBusinessIds`. Does not touch the
  auth middleware hot path (`loadUserGrants` unchanged). Includes the
  pure `classifyActorScope` decision function and shared
  `studentEnrolledClassIds` / `teacherTaughtClassIds` helpers.
- Row-level scoping for timetable, attendance and exams lists
  (`server/services/schedule.ts`, `server/services/exams.ts`):
  teachers see only their own timetable entries and the classes they
  teach; students see their own enrolled classes; parents see their
  children's classes; staff (admins + callers holding the route's
  admin-only permission: `timetable.manage`, `attendance.approve`,
  `exams.create`) see everything. `attendanceClassReport` and
  `studentAttendance` gain 403 access checks for non-staff callers. A
  teacher passing a foreign `teacherId` is silently scoped to self.
- Tests: 26 new pure unit tests (18 sniff/compatibility +
  8 `classifyActorScope` branches). Suite 317/317 pass; typecheck
  clean; cloudflare-module build succeeds; `db:seed` idempotent.

**Part B --- Queue consumer + async notifications  ✅ COMPLETE**

- Announcement fan-out moved off the publish request:
  `publishAnnouncement` marks the row published, counts the audience
  recipients, and enqueues ONE `announcement.published` message on the
  `NOTIFICATION_QUEUE` producer (`server/services/communication.ts`,
  `server/utils/notifications-queue.ts`). The API contract
  (`{ announcement, notified }`) is unchanged; `notified` is the
  targeted recipient count.
- Consumer inside the same Worker: Nitro's cloudflare-module runtime
  already exports a `queue()` handler that emits the
  `cloudflare:queue` Nitro hook, so no custom Worker entry is needed.
  `server/plugins/cloudflare-queue.ts` handles the batch with a
  short-lived D1 client (`createWorkerD1Database` in
  `server/utils/db.ts`), ack on success, `message.retry()` on
  transient failure, ack of malformed poison messages.
- Dispatch logic in `server/services/notification-dispatch.ts`: zod
  message envelope, audience targeting (moved from communication.ts),
  recipient count, idempotent per-recipient insert, and the message
  router.
- Idempotency for at-least-once delivery: migration 0002 adds
  `notifications.announcement_id` + a partial unique index
  `(user_id, announcement_id) WHERE announcement_id IS NOT NULL`;
  the consumer INSERTs `ON CONFLICT … DO NOTHING`. Verified against
  local D1 (first delivery inserts rows; redelivery inserts 0). Plain
  Node dev has no queue binding, so fan-out runs inline.
- `wrangler.toml` declares `[[queues.consumers]]` for local and
  production (`max_batch_size = 10`, `max_batch_timeout = 5`);
  `wrangler deploy --dry-run` passes.
- Tests: 17 new dispatch tests (envelope validation, audience SQL
  parameter binding, idempotent insert, stale/missing announcement,
  routing). Suite 334/334 pass; typecheck clean; build succeeds;
  migrations apply and `db:seed` is idempotent.

**Part C / Option A --- PDF report cards  ✅ COMPLETE**

- A PDF is rendered on report-card generate
  (`POST /api/v1/students/:id/report-cards`) and re-rendered on
  publish (`POST /api/v1/report-cards/:id/publish`), stored in R2
  under a stable key
  (`report-cards/<sessionId>/<termId>/<studentId>/<cardId>.pdf`), and
  the `report_cards.object_key` column is updated. No new migration,
  table column, or permission — the existing `object_key` column and
  `report_cards.view` permission are reused.
- New download endpoint `GET /api/v1/report-cards/:id/pdf` streams the
  stored PDF from R2 with `application/pdf` + an attachment filename.
  `requirePermission('report_cards.view')` +
  `getActor('report_cards.view')` + `getReportCard(id, actor)`
  enforces own/children + published-only access for non-staff callers
  (404 when missing, 403 when forbidden). A null `objectKey` returns
  404 ("Report card PDF has not been generated.").
- Rendering uses `pdf-lib` (pure JavaScript, Workers-compatible) in a
  pure function `renderReportCardPdf(card)` (`server/utils/pdf/report-card.ts`):
  A4 portrait, standard Helvetica fonts, header (school name +
  session/term), student block, subject results table (subject/total/
  max/pct/grade), per-subject score breakdown, totals row
  (total/average/overall grade), remarks (attendance/teacher/principal)
  and a status/date footer. Pages paginate automatically. Long subject
  names are truncated with an ellipsis; long remarks are word-wrapped.
- Plain Node dev (`nuxt dev`) has no `R2_BUCKET` binding, so
  `storeReportCardPdf` swallows the 503 from `putObject` and leaves
  `objectKey` null — generation/publish still succeed and return the
  card; the download endpoint returns 404. Use `npm run cf:dev` or
  production to actually store and serve PDFs.
- Tests: 15 new pure unit tests
  (`server/utils/pdf/__tests__/report-card.test.ts`) — object-key
  build/stability/character stripping; PDF magic header; single page
  for an empty card; header/student-block/totals/remarks rendering;
  empty subject state; subject table with scores + score breakdown;
  several table-only subjects on one page; pagination for 30 subjects;
  null optional fields; omission of absent sections; long-name
  truncation; long-remark wrapping. Text assertions inflate pdf-lib's
  FlateDecode streams and decode the `<hex> Tj` text operands so no
  extra text-extraction dependency is needed. Suite 349/349 pass;
  typecheck clean; cloudflare-module build succeeds.
- `putObject` (`server/utils/storage.ts`) was widened from
  `ArrayBuffer` to `ArrayBuffer | ArrayBufferView` so a `Uint8Array`
  can be passed directly (matches the underlying R2 binding signature).

Known limitations: standard Latin fonts only (Unicode font embedding
deferred); PDF storage requires the R2 binding; PDF regenerated only
on generate/publish (editing a published card's remarks without
re-publishing leaves a stale PDF).

**Part C / Option B --- xlsx exports, admissions pipeline, audit certificate  ✅ COMPLETE**

- The five existing CSV exports
  (`reports/attendance`, `reports/enrollments`, `audit-logs`,
  `students`, `finance/outstanding`) now accept
  `?format=json|csv|xlsx` through a shared edge-safe helper
  (`server/utils/exports.ts`): RFC-4180 CSV (single implementation —
  the five routes had diverged), and xlsx via `write-excel-file`'s
  **universal** subpath with fflate bundled inline (no Node built-ins,
  no Web Workers; verified in the Worker bundle). Bold header row;
  NUMERIC money/score values stay text cells to preserve precision.
  Unknown `format` values now `422` instead of silently returning JSON.
- New exam score sheet: `GET /api/v1/exams/:id?format=xlsx`
  (`getExamScoresForExport`, xlsx only — other formats 422), columns
  admission number/student/subject code/name/max/score/grade, gated by
  `exams.view` + `reports.export`.
- New `GET /api/v1/reports/admissions` pipeline report (json/csv/xlsx):
  per-stage counts in workflow order with zero-fill for all 11
  admission statuses, optional session/class filters, trailing Total
  row in file formats; gated by `admissions.view` + `reports.export`.
- New `GET /api/v1/reports/audit-certificate` streams an on-demand A4
  PDF (`pdf-lib`, pure `renderAuditCertificatePdf`) over audit-log
  aggregates: actor + generation time, exact filter scope,
  total/earliest/latest, paginated per-action breakdown table,
  append-only statement and reference. Gated by `audit_logs.view` +
  `reports.export`; not persisted to R2. No migrations or new
  permission slugs.
- Tests: 20 new — export util (CSV escaping, format validation, xlsx
  round-trip with `read-excel-file/node`, decimal strings kept as
  text), pipeline ordering/zero-fill/enum coverage, and 8 certificate
  PDF tests (stream-inflate/hex-decode assertions, pagination). Suite
  369/369 pass; typecheck clean; build succeeds; `wrangler deploy
  --dry-run` ok (xlsx chunk contains zero `node:` specifiers);
  `db:seed` idempotent.

Part B does NOT add email delivery yet — queue messages create in-app
notification rows only; an email provider integration remains future
work.

**Part C / Option C --- gallery image thumbnails  ✅ COMPLETE**

- JPEG/PNG/WebP gallery uploads are decoded, width-capped and
  re-encoded **on the Worker** with `@jsquash` WASM codecs (mozjpeg,
  squoosh PNG, libwebp, squoosh resize): 480 px max width, lanczos3,
  JPEG quality 82; images already at/under the cap are never
  upscaled. GIF (animation) and SVG (resolution-independent) are
  deliberately not thumbnailed; source dimensions are capped at
  10,000 px to bound WASM memory/CPU.
- The codecs (~1 MB raw wasm) are base64-inlined into five lazily
  dynamic-imported chunks by a custom Rollup/Vite plugin
  (`build/jsquash-wasm-loader.ts`, also wired into Vitest with
  `test.server.deps.inline` for `@jsquash`) — no wrangler wasm rules,
  external image service, or Cloudflare Images binding.
- Eager best-effort generation at multipart upload; the thumb is
  stored in R2 at a deterministic key (`<objectKey>.thumb.jpg`) in the
  pre-existing nullable `thumb_object_key` column — no migration.
  Failures leave the key null and never block the upload.
- New `GET /api/v1/gallery/albums/:id/images/:imageId/thumbnail`
  (`gallery.view`): inline JPEG with
  `private, max-age=31536000, immutable`; lazy backfill on first view
  for legacy/failed rows; one regeneration attempt if the advertised
  R2 object is missing; `404` otherwise so the gallery grid falls
  back per-image to the original URL. Thumbs are deleted with their
  image and on album deletion. No new permission slugs.
- Tests: 9 new
  (`server/utils/images/__tests__/thumbnail.test.ts`) run the real
  WASM — PNG/JPEG/WebP downscale round-trips, aspect-ratio-preserving
  custom widths, no-op for small sources, null for unsupported/
  corrupt/empty input, deterministic key helper. Suite 378/378 pass;
  typecheck clean; build succeeds; `wrangler deploy --dry-run` ok
  (codec chunks contain zero `node:` specifiers and no unresolved
  imports); `db:seed` idempotent.

Known limitations: GIF/SVG show the original (no thumb); plain Node
`nuxt dev` has no R2 binding so generation needs `npm run cf:dev` or
production (upload still succeeds with a null key); supported-image
uploads now include bounded WASM processing time.

Remaining Phase 12 workstreams deferred:

- Shared KV/Durable-Object rate limiter and server-side session
  revocation list (infra-dependent; candidate for Phase 13).
- Performance, accessibility and review.

See `docs/API.md` Phase 12 (Parts A–C / Options A–C).

### Phase 13 --- Production readiness  (infra + deploy DONE 2026-09-24; REMAINDER DEFERRED — DOMAIN BLOCKED)

Cloudflare Workers, TLS/WAF, D1, R2, Queues, Cron Triggers, backups,
monitoring, deployment and rollback. PostgreSQL/Neon/Hyperdrive were
decommissioned 2026-09-24 — D1 is the sole database engine, so this
phase is now a pure D1 + DNS + TLS + backups cutover.

> **Status (owner decision 2026-09-24):** the domain-independent
> groundwork is complete and production is live on the `workers.dev`
> URL, but the custom domain is not yet available, so this phase is
> **parked** (not cancelled) and feature work proceeds with Phase 14.
> The remaining items are explicitly carried into Phase 19 (Launch)
> prep: TLS/WAF/DNS on the real domain, live re-verification of the
> KV rate limiter + session revocation list, D1/R2 backups,
> monitoring/alerting, and the deploy + rollback drill.

- [done 2026-09-24] Provision the production D1 database
  (`wrangler d1 create sms-production`), put the returned id into
  `wrangler.toml`, apply migrations remotely
  (`wrangler d1 migrations apply DB -e production --remote`), and
  seed demo data. Provision R2 bucket `sms-production`, KV namespace
  `sms-edge-production`, Queue `sms-notifications-production`, and
  `SESSION_SECRET` on Worker `sms-production`.
- [done 2026-09-24] Real D1 + KV ids in `wrangler.toml` production
  block; queue producer/consumer declarations live; Cron Triggers
  wired (Phase 13).
- [done 2026-09-24] Manual `npm run deploy:production`; stable
  `SESSION_SECRET` (wrangler secret); secrets never placed in
  `wrangler.toml`. TLS/WAF on the real domain remains DEFERRED to
  Phase 19 pending the domain.
- [code-complete 2026-09-20, live re-verification DEFERRED to Phase
  19] Shared KV rate limiter and server-side session revocation list
  (carried over from Phase 12 deferred workstreams) — deployed with
  the Worker; production behavior to be re-checked during launch prep.
- [DEFERRED to Phase 19] Backups, monitoring/alerting, and a verified
  deploy + rollback drill.

Exit criteria (revised): production reachable on D1/R2 — **met via
workers.dev 2026-09-24**; full test suite green — met; demo seed data
only (never real student data) — met; real-domain TLS/WAF, backups,
monitoring and deploy/rollback drill — deferred to Phase 19 with the
domain. Staging tier removed from the codebase 2026-09-24; the
dormant `sms-staging` Worker + Neon `sms_staging` PG are left intact
but unreferenced.

### Phase 14 --- SMS completion: admin foundation  (✅ COMPLETE 2026-09-25 — 14A–14D all done)

Closes the authenticated-SMS gaps in the product spec (admin
dashboard) and stores school identity/branding as **data** — never
hard-coded.

- User account, role and permission administration — ✅ DONE (delivered
  ahead of the roadmap as "Phase 6 admin gaps": `GET/POST/PUT/DELETE
  /api/v1/users`, role replacement, admin password reset with session
  revocation, roles/permissions viewers, `/users` + `/roles` pages).
- **14A ✅ COMPLETE 2026-09-24 — School settings + logo.** Settings
  module/service/UI (name, motto, address, email, phone, brand colors,
  currency, bank name/account name/number, academic-year start month;
  KV-cached) existed from the pre-D1 branch and was finished this
  increment with a real R2-backed school logo: `POST/GET/DELETE
  /api/v1/school-settings/logo` (raster-only `school_logo` upload
  category, 5 MB, magic-byte sniff, inline authorized serve, old-object
  cleanup, audited), an upload/preview/remove widget on `/settings`
  (the free-text object-key field was removed), and seeding of the
  owner-supplied school logo (`database/seed-assets/vcs-logo.jpeg`)
  into local R2, idempotently and without clobbering later uploads.
  See `docs/API.md` Phase 14A.
- Documents module (staff document management, R2-backed, authorized
  streaming, no public bucket URLs) — **14B ✅ COMPLETE 2026-09-24.**
  `documents` table (polymorphic owner_type/owner_id, visibility
  staff|admin) + migration 0001; `documents.view` (admin+teacher) and
  `documents.manage` (admin) permissions; 6 routes
  (`GET/POST /documents`, `GET/PUT/DELETE /documents/:id`,
  `GET /documents/:id/download`); `school_document` upload category
  (25 MB, full doc MIME range, magic-byte sniff); visibility-enforced
  service (teachers see only `staff` docs, admin-only returns 404 not
  403); `/documents` page (list, search, upload/edit/delete modals,
  download); dashboard nav link. See `docs/API.md` Phase 14B.
- Inventory module (books/equipment ledger) — **14C ✅ COMPLETE
  2026-09-24.** `inventory_items` table + migration 0002 (type
  book|equipment, condition, status active|retired, ISBN/asset-tag
  identifier unique per type, bulk quantity + available quantity with
  the `0 <= available <= quantity` invariant); `inventory.view`
  (admin+teacher) and `inventory.manage` (admin) permissions; 5 routes
  (`GET/POST /inventory`, `GET/PUT/DELETE /inventory/:id`, JSON,
  paginated + filters, audited); `/inventory` table page (search,
  type/condition/status filters, pagination, add/edit modal, retire vs
  delete, in/low/out-of-stock badges); dashboard card. Pure D1 — no R2.
  Loans/check-out to students explicitly deferred. See
  `docs/API.md` Phase 14C.
- Expanded financial reports (per fee purpose, per class, per term) —
  **14D ✅ COMPLETE 2026-09-25.** Three read-only staff-only report
  endpoints (no migration, no new permissions — reuses
  `invoices.view` plus a staff-actor check, `finance.export` for
  exports): `GET /reports/finance/fee-purposes`,
  `/reports/finance/by-class`, `/reports/finance/by-term`, each JSON
  (integer kobo) plus `csv`/`xlsx` (naira 2-dp columns). Fee purpose =
  linked fee-item name else line description; invoice-level payments
  are allocated to purposes with a kobo-exact largest-remainder split;
  class grouping uses the active enrollment in the invoice's session
  ("Unassigned" bucket), term grouping keeps term-less invoices under
  "Unassigned term"; issued/partially_paid/paid invoices only;
  optional sessionId/termId/classId filters; parents (who hold
  invoices.view for their own children) and teachers get 403. New
  financial section on `/reports` with shared filters, three tables +
  totals and per-table CSV/XLSX buttons. See `docs/API.md` Phase 14D.

### Phase 15 --- Payments: Paystack + QR codes  (✅ COMPLETE 2026-09-25)

Delivered in three increments (15A checkout, 15B receipts, 15C QR).

- Paystack hosted-redirect checkout: server-side initialize → Paystack
  checkout → callback page → server-side verify; signed (HMAC-SHA512),
  idempotent webhook (`charge.success` only; replays are no-ops) using
  the `provider_reference`/`idempotency_key` fields. The browser
  callback never verifies — amount (exact kobo), currency and status
  are re-verified against Paystack before any accounting. Graceful
  no-key mode hides checkout when `PAYSTACK_SECRET_KEY` is unset.
- Parents/students pay their own issued/partially-paid invoices, any
  amount ≥ ₦50 up to the balance. No schema change, no new
  permissions.
- Branded PDF receipts generated server-side (pdf-lib), school
  name/motto/colour + bank details from School Settings, verification
  QR embedded; lazily stored in R2 (`receipts/{receiptNumber}.pdf`) and
  streamed via `GET /payments/{id}/receipt/download` (parent-scoped,
  audited).
- QR codes (pure-JS, Workers-safe): static office QR (bank details) at
  `GET /finance/office-qr.svg` plus a dynamic per-invoice QR (bank +
  invoice reference + amount due) at `GET /invoices/{id}/qr.svg`;
  bank-details JSON for the billing page's transfer card; receipt PDF
  embeds its QR as vector modules.
- Fee purposes (tuition, sports, etc.) shown per invoice line in the
  billing drawer; they remain configurable data, never hard-coded.
  See `docs/API.md` Phase 15.

### Phase 16 --- Dedicated role portals  (✅ COMPLETE 2026-09-27)

Delivered in four increments (16A student, 16B parent, 16C teacher,
16D teacher tools) per the owner-approved plan
(`.trae/documents/phase16_role_portals_plan.md`; enrollment VIEW-ONLY,
multi-subject CSV, lesson notes = text + R2 attachments).

- Login redirects by primary portal role (teacher > parent >
  student → `/portal/*` home; staff/admin keep the dashboard);
  server authorization remains authoritative (middleware is UX-only).
- Branded `portal` layout (role-scoped nav, school settings brand,
  sign-out); Student portal: dashboard (timetable week, recent
  published scores, attendance summary), resources, view-only
  enrollment history — new `GET /students/me/dashboard` +
  `GET /students/me/enrollments`.
- Parent portal: per-child overview (progress under the publication
  lock, cumulative average, attendance, outstanding fees via the
  shared `BillingPanel`), report-card PDF links, attendance calendar,
  teacher contacts + messaging — new `GET /parents/me/overview` +
  `GET /parents/me/teachers`.
- Teacher portal: dashboard, attendance register recorder (create/
  mark/submit under existing permissions), performance tables under
  the publication lock — new `GET /teachers/me/performance`
  (assignment-guarded; admins bypass).
- Multi-subject CSV bulk scores: dependency-free shared parser
  (`shared/utils/csv`, RFC4180, unit-tested) parses client-side;
  `POST /exam-results/bulk-preview` returns per-row OK/error
  (enrollment, exam-subject code, max score, per-row teacher
  assignment, duplicates); `POST /exam-results/bulk` re-validates and
  commits valid rows as upserts on (examSubjectId, studentId) inside
  one atomic D1 batch, audited. Portal page offers template download,
  green/red preview and commit.
- Lesson notes (migration `0003_lesson_notes.sql`): teacher-authored
  text notes with optional R2 attachments (`lesson-notes/` prefix,
  `lesson_note_attachment` category, 25 MB); full CRUD + attachment
  upload/download/delete scoped to the owning teacher (admins manage
  all; out-of-scope reads 404 so existence cannot be probed); new
  `lesson_notes.view`/`lesson_notes.manage` permissions; downloads
  stream `private, no-store` through the authorized route only.
- Grade submission flow continues to run over the existing
  exam-score + report-card endpoints (no duplicate models).
  See `docs/API.md` Phase 16.

### Phase 17 --- Communication channels  (✅ COMPLETE 2026-09-28)

- **17A** Resend email integration: `sendEmail` client (retry once on
  5xx, never logs API key), four HTML/text templates (announcement,
  fee reminder, result published, payment receipt), `email.send` queue
  message kind, `notification_deliveries` table (migration 0004),
  announcement publish enqueues fan-out via `NOTIFICATION_QUEUE`.
- **17B** Notification preferences + newsletter: per-user
  `user_notification_preferences` (5 booleans, all default true),
  `newsletter_subscriptions` table; `GET/PATCH
  /api/v1/me/notification-preferences`, `POST
  /api/v1/newsletter/{subscribe,unsubscribe}` (public, rate-limited),
  `GET /api/v1/admin/newsletter-subscriptions` (`newsletter.view`);
  `newsletter.view` + `newsletter.manage` permissions added.
- **17C** Event-driven notifications: `result.published` and
  `payment.verified` queue message kinds; `dispatchResultPublished`
  (parents of students in the published class/session/term),
  `dispatchPaymentVerified` (parents of the student), `dispatchFeeReminders`
  (daily cron task `send-fee-reminders` with EDGE_KV once-per-day gate,
  consolidated per-parent overdue-invoice email + in-app row).
- **17D** Termii SMS integration: `sendSms` client (api_key in body,
  retry once on 5xx), three ≤160-char templates (urgent notice, fee
  reminder, result published), `sms.send` queue message kind; SMS
  fan-out wired into announcement publish (audiences all/parents/
  teachers), fee reminders, and result published — gated on
  `urgent_sms` preference + `users.phone`.
- **17E** cf:dev smoke verified all four triggers live: announcement
  fan-out (5 in-app rows, 5 failed email + 1 failed SMS delivery rows
  with fake keys), result-published fan-out (1 parent), fee-reminder
  cron (1 parent, KV gate blocked second run), queue envelope bug
  fixed (`queue.send(message)` not `queue.send({ body: message })`),
  raw INSERT `notifications.id` + `created_at` bug fixed (SQL-generated
  UUID v4 + bound timestamp). No digest per owner decision. No commits,
  no production deploy.

### Phase 18 --- Public website  (18A ✅ 18B ✅ 18C ✅ 18D ✅ COMPLETE 2026-10-06)

Public-facing website delivered in four increments (18A→18D).
18A foundation complete: routing move, public API group, full homepage.
18B content pages complete: news, events, gallery, academics, about,
fees — all live from the public APIs.
18C submissions complete: public admission application wizard
(`/admissions`), admission status checker, contact form (`/contact`)
and the staff contact inbox (`/manage/contact-messages`).
18D hardening complete: public result checker (`/results/checker`),
robots.txt, dynamic sitemap, branded favicon, app-wide branded error
page, reduced-motion/aria pass and an end-to-end public-endpoint
privacy review. Phase 18 is complete; production deployment remains
owner-manual.

- **Homepage (18A/18B)**: hero (name/motto/location), primary actions
  (Apply Now, Pay Fees, Check Results, Portal Login), statistics
  strip (live aggregate counts), "Why VCS", live academic-levels strip,
  admissions CTA, live news/events grid, live gallery covers, portal
  CTA.
- **Content pages (18B)**: `/news` + `/news/[id]` (published,
  audience-all announcements), `/events` (upcoming/past tabs),
  `/gallery` (album grid → album detail → keyboard-navigable lightbox),
  `/academics` (session/terms + level/class/subject structure),
  `/about` and `/fees` (canonical facts + marked placeholders; fees
  links to portal payment and shows bank transfer details only when all
  three bank fields are populated).
- **Submissions (18C)**: `/admissions` — public application wizard
  (`AdmissionWizard.vue`, 4-step form with honeypot, class select from
  active academics API; success shows `APP-YYYY-NNNN` only) + inline
  status checker (`StatusChecker.vue`, exact match + generic error,
  no applicant data echoed). `/contact` — public contact form
  (`ContactForm.vue`, honeypot + department select) + FAQ accordion
  (`FaqAccordion.vue`) + conditional OpenStreetMap iframe (rendered
  only when an address is set in school settings). Staff contact inbox
  (`/manage/contact-messages`) with read/archive workflow, audit log.
- **Result checker + SEO (18D)**: `/results/checker`
  (`ResultChecker.vue`) — anonymous, gated by admission number +
  surname + term; only published result publications are answered and
  scores reuse the authenticated aggregation core; generic 404 for all
  failures; `public-result-check` rate limit. `robots.txt` disallows
  private groups; dynamic `/sitemap.xml` lists static pages plus
  published news/album URLs (albums are hash-deep-linked on /gallery);
  branded SVG favicon (torch + open book) with .ico fallback;
  app-wide `error.vue` for 404/500; reduced-motion JS/CSS coverage.
  The smoke pass also fixed latent component resolution across 18B/18C
  (`components/public/*` resolve under the `Public` prefix; all public
  pages now use `Public*` tags — wizard, checkers, cards, FAQ and
  lightbox actually render).
- Public endpoints: `/api/v1/public/school-settings` (identity + bank
  details), `/api/v1/public/logo` (R2 stream), `/api/v1/public/stats`
  (aggregate counts), `/api/v1/public/news` (+`/{id}`),
  `/api/v1/public/events`, `/api/v1/public/gallery/albums` (+`/{id}`),
  `/api/v1/public/gallery/images/{imageId}` (published-album gate, thumb
  variant), `/api/v1/public/academics`, `/api/v1/public/admissions/applications`
  (POST, honeypot + rate limit), `/api/v1/public/admissions/status` (GET,
  exact-match + generic 404), `/api/v1/public/contact` (POST, honeypot +
  rate limit) — all unauthenticated with appropriate Cache-Control or
  rate-limit headers; SQL filters + mapper double-gates keep drafts,
  targeted audiences, unpublished albums and R2 keys off the public
  surface.
- Public shell: `layouts/public.vue`, `SiteHeader`, `SiteFooter`;
  pages opt in via `definePageMeta({ layout: 'public', public: true })`.
- Routing: `/` = public homepage; staff dashboard moved to `/dashboard`;
  staff `admissions/events/gallery/announcements` moved to `/manage/*`.
- Rate-limit scopes added for 18C/18D forms: `public-admission`,
  `public-admission-status`, `public-contact`, `public-result-check`.
- 18C adds `contact_messages.view` (permission catalog now 113 slugs;
  super_admin + admin receive it).
- Design system: brand tokens (blue `#1a237e`, gold `#C9A84C`, red
  `#B22234`, cream `#F8F4E8`, ink `#1a1a2e`), self-hosted Inter + Cormorant
  Garamond, 13 Vcs* components.
- CSRF middleware exempts anonymous public POSTs by design (only
  enforced when a session cookie is present).
- No real student data, unpublished rows, or private files exposed.

### Phase 19 --- Launch  (roadmap 2026-09-20; NOT STARTED)

- Real content population; privacy review of every public endpoint.
- WAF/rate-limit rules; DNS split between public site and
  authenticated portal (see §4); production soak; go-live plus rollback.

All phases keep the standing rules: zod validation, server-side
authorization, Vitest coverage, `docs/API.md` + README updates, and
manual Wrangler deploys only (no GitHub Actions/Pages Git/Workers
Builds).

### Refinement pass — 2026-12-05  ✅ COMPLETE

Audit + completion of three partial workflows (no migration):

- **Password recovery end-to-end.** `/auth/forgot-password` now emails
  the signed 1-hour reset link via Resend when configured (generic
  response, no account enumeration); `/auth/forgot-password` and
  `/auth/reset-password` pages are linked from sign-in, with the
  dev-token fallback retained for local testing.
- **Self-service account.** New `PATCH /api/v1/me/profile` and
  `POST /api/v1/me/change-password` (current-password check, session
  revocation, `change-password` rate-limit scope) plus an `/account`
  page linked from the staff dashboard and role-portal headers.
  `changePasswordSchema`/`updateProfileSchema` are no longer dead code.
- **Attendance export.** `GET /api/v1/attendance/report` accepts
  `?format=csv|xlsx` behind `attendance.export`; the `/attendance`
  class-report tab exposes CSV/Excel buttons.
- **Fix:** dashboard "Pending assignments" now points at `/assignments`
  instead of the non-existent `/my/assignments`; exam score-entry
  selects no longer nest `<span>`/`<option>` (removes the Vue hydration
  warning).

### Follow-up completion — 2026-12-05

- **Scheduled assignments now publish automatically.** The assignment
  editor collects `publishedAt` when status is `scheduled`; both create
  and update schemas require it. The five-minute Cloudflare cron runs
  `publish-scheduled-assignments`, whose conditional update safely
  claims due rows without double-publishing during overlapping runs.
- **Consistent inline mutation errors.** Student, parent, staff,
  teacher, enrollment, user, class, session, subject, teacher-assignment,
  timetable and attendance screens no longer use browser `alert()`;
  failures appear in their existing inline error regions.
- **Reference/list request fix.** Admin and portal screens now respect
  the API's maximum `perPage=100` instead of issuing rejected 200–500
  row requests. `BaseModal` renders its Teleport through `ClientOnly`,
  removing SSR/hydration mismatches; nested components now resolve by
  basename, and SSR forwards the session cookie so role-dependent markup
  matches on server and client. Nuxt-dev cron ticks skip cleanly until
  Workers bindings are supplied by `wrangler dev --test-scheduled`.

See `docs/API.md` → "Refinement pass — 2026-12-05".

### Landing-page hardening — 2026-12-05

- **Social/SEO metadata.** `usePublicSeo` now emits an absolute
  canonical URL, absolute `og:url`, a 1200×630 `og-image.jpg`, image
  alt/dimensions, `en_NG` locale and matching Twitter image metadata.
  Site-wide `EducationalOrganization` + `WebSite` JSON-LD ships with
  every public page; `/contact` adds `FAQPage` JSON-LD from its FAQ
  content.
- **Accessible brand colour.** New `brand-accent-text` token
  (`#806326`) is used for gold text on light surfaces (5.1:1 on cream,
  5.6:1 on white). `text-muted` was darkened to `#6b655f` for AA
  contrast on cream. Decorative gold on navy is unchanged.
- **CTA intent.** Pay Fees now deep-links to `/portal/parent/fees`; the
  auth guard adds `?redirect=` and login only follows safe internal
  paths, so parents return to the fees page after sign-in. The header
  Apply CTA is visible at all mobile widths (compact “Apply” label).
- **Dev SSR parity.** The local D1 platform-proxy client is shared via a
  symbol-keyed global, so Nuxt dev's second Vite module graph no longer
  fails public-page data loading while `nuxt dev` runs.

### Hydration-mismatch fix + VCS portal migration start — 2026-12-06

- **Root cause of the long-standing `Hydration completed but contains
  mismatches` warning** (previously logged as a known/pre-existing issue
  on all authenticated pages, see the Phase 14A/14B entries). Pinia is
  configured manually in `app/plugins/pinia.ts` because `@pinia/nuxt`
  does not yet support Nuxt 4 (`modules: []`). That manual setup never
  serialized store state into the Nuxt payload, so on SSR the server's
  auth store held `user` + `initialized: true` (rendering authenticated
  markup) while the client re-created an empty store on first paint and
  re-fetched the session — its initial render was unauthenticated and
  diverged from the server HTML on every authenticated page (and on
  `/auth/login` when a session cookie was present).
- **Fix.** `plugins/pinia.ts` now mirrors what `@pinia/nuxt` does
  automatically: on the server it snapshots `pinia.state.value` into
  `nuxtApp.payload.data.pinia` in the `app:rendered` hook; on the client
  it restores that state before hydration. The auth store is therefore
  populated identically on both sides, and `auth.ensureInitialized()`
  becomes a no-op on the client (no redundant `/auth/me` refetch).
- **Verification.** `type-check` and `build:worker` exit 0. In
  `wrangler dev` (production build), a fresh SSR load of `/dashboard`
  while authenticated now yields an **empty console** (no hydration
  warning, no errors); the dashboard renders correctly with all
  sections. The Phase 14A/14B "known/pre-existing" note is superseded.
- **VCS design-system migration (Phase 19) begun.** Added shared
  `layouts/staff.vue` (staff portal shell) and `layouts/auth.vue`
  (centered auth card on the cream brand surface). Migrated
  `pages/dashboard.vue` and the three auth pages (`login`,
  `forgot-password`, `reset-password`) off legacy `gray-*`/`indigo-*`
  utilities onto VCS tokens + `VcsCard`/`VcsStatCard`/`VcsPageHeader`/
  `VcsButton`/`VcsInput`. `VcsInput` gained `minlength`/`maxlength`
  passthrough so the reset-password client validation is preserved.
  Presentation-only: no routing, API, permission-gate or handler logic
  changed. The CSS legacy-alias block in `main.css` is retained until
  the remaining portal pages are migrated.

### Phase 19 H-3 finance migration — 2026-12-06

- **Scope.** Migrated `pages/finance/fees.vue` and
  `pages/finance/invoices.vue` to `layouts/staff.vue` and the VCS
  component library. Migrated shared `components/BillingPanel.vue` and
  `pages/payments/callback.vue` without adding a staff layout because
  parents also use those surfaces. `pages/billing.vue` remains the thin
  compatibility wrapper. No routes, endpoints, database migrations,
  financial rules or payment workflows changed.
- **Components and tokens.** Fee/invoice tables now use `VcsTable`;
  financial KPIs use `VcsStatCard`; dialogs use `VcsModal`; ordinary
  fields use `VcsInput`/`VcsSelect`; actions use `VcsButton`; invoice and
  payment statuses use `VcsStatusBadge`. Local status-color maps were
  removed. `issued → info`, `verified → success`, `refunded → danger`
  and `void → neutral` were added to `components/vcs/status-tones.ts`
  with coverage in its existing test file. Legacy gray/indigo/color
  utilities are grep-clean on every migrated surface.
- **Behavior preserved.** Invoice creation, issue/void permission gates,
  payment recording/verification/refunds, Paystack initialization and
  redirect, office/invoice QR fallbacks, receipt download URLs, student
  selection and kobo/naira conversion are unchanged. Browser checks did
  not submit any create/payment/refund/void action.
- **Quality gate.** `type-check` exit 0; full Vitest suite **64 files,
  783 tests passed**; `build:worker` exit 0 (5.47 MB). `git diff --check`
  passed.
- **Runtime smoke.** As super admin, `/finance/fees` rendered the seeded
  fee structure and New structure opened/closed without saving;
  `/finance/invoices` rendered KPIs/table and INV-2026-0001 opened with
  correct line items, totals and payment history. As parent, `/billing`
  rendered the same invoice and detail drawer; `/payments/callback`
  without a reference showed the intended error and return link. All
  checked consoles were empty; the staff run's 16 observed requests all
  returned HTTP 200.
- **Verification limitation.** The browser environment could not capture
  screenshots or physically resize to 390px, so no true mobile runtime
  pass is claimed. Responsive classes/component overflow containers were
  source-inspected only; physical viewport verification remains in M-1.

### Phase 19 H-4 People migration — 2026-12-06

- **Scope.** Migrated `pages/students.vue`, `pages/parents.vue`,
  `pages/teachers.vue`, `pages/staff.vue`, `pages/users.vue`,
  `pages/roles.vue` and `pages/enrollments.vue` to `layouts/staff.vue`
  and the VCS component library. Routes, endpoints, permissions, API
  payloads, record lifecycle rules and event handlers are unchanged.
- **Components and tokens.** Legacy page chrome, tables, forms, dialogs,
  badges and loading/empty states now use the shared VCS primitives and
  semantic tokens. `applicant`/`admitted → info`, `graduated`/`promoted →
  success`, `repeated → warning`, and `transferred`/`withdrawn → neutral`
  were added to the central status-tone map with unit coverage. Legacy
  color and arbitrary-value scans are clean on all seven pages.
- **Behavior preserved.** Student selection, guardian links and enrollment
  history; parent/teacher/staff create-edit-deactivate flows; user
  create-edit-role-reset-active-delete flows; role expansion and effective
  permission lookup; and enrollment create/remove logic were not changed.
  Browser checks did not save a form, link/unlink a guardian, change a
  role, reset a password, or remove/deactivate any record.
- **Quality gate.** `type-check` exit 0; focused status-tone tests 9/9;
  full Vitest suite **64 files, 784 tests passed**; `build:worker` exit 0;
  `git diff --check` passed.
- **Runtime smoke.** Authenticated checks rendered four students with
  Amara Okafor's guardian and enrollment detail, three parents, four
  teachers, the non-teaching empty state, five user accounts, four current
  enrollments and the role catalog. Every create dialog opened and closed
  without saving. Role collapse/expansion loaded 111 admin permissions and
  the effective-permission lookup remained available. Final inspection
  found no console errors/warnings or failed requests in 53 observed
  network log entries. Automation required re-authentication after direct
  cross-page navigation, so each protected route was verified after login.
- **Verification limitation.** Screenshot capture and physical 390px
  resizing remain unavailable, so no mobile runtime pass is claimed.
  Responsive layouts and table overflow containers were source-inspected;
  physical viewport verification remains in M-1. No database migration,
  endpoint change, commit or deployment occurred.

### Phase 19 H-5 Academics migration — 2026-12-06

- **Scope.** Migrated `pages/academics/sessions.vue`,
  `pages/academics/classes.vue` and `pages/academics/subjects.vue` to
  `layouts/staff.vue` and the VCS component library. Routes, endpoints,
  permissions (`academic_sessions.view`, `classes.view`, `subjects.view`
  and their `.manage` counterparts), API payloads and all create/edit/
  make-current/deactivate/toggle-compulsory/save-max-score handlers are
  unchanged.
- **Components and tokens.** Page chrome, the segmented Sessions/Terms
  tab control, tables, forms and modals now use `VcsPageHeader`,
  `VcsCard`, `VcsTable`, `VcsInput`, `VcsSelect`, `VcsModal`,
  `VcsButton`, `VcsStatusBadge`, `VcsBadge`, `VcsLoadingState` and
  `VcsEmptyState`; loading/empty states render outside `<tbody>`. The
  `open` exam/publication status tone was added to the central
  `status-tones` map (success) with unit coverage. Legacy color and
  arbitrary-value scans are clean on all three pages.
- **Behavior preserved.** Session create/edit/make-current/deactivate and
  their `confirm()` dialogs; term create/edit; class selection + detail
  panel, section add/remove, subject add/remove with compulsory toggle
  and immediate max-score save; subject create/edit/deactivate — all
  unchanged. No form was saved and no record was created, updated or
  deleted during verification.
- **Quality gate.** `git diff --check` passed; legacy-pattern grep clean;
  `type-check` exit 0 (two `VcsInput` string-model mismatches on numeric
  `sequence` fields were fixed by keeping the form value a string and
  coercing at submit — payloads unchanged); focused status-tone tests
  10/10; full Vitest suite **64 files, 785 tests passed**; `build:worker`
  exit 0.
- **Runtime smoke.** `wrangler dev` local D1 smoke: `POST
  /api/v1/auth/login` → 200 and `GET /api/v1/auth/me` → 200 returning the
  superadmin with 113 permissions, confirming the auth API and session
  store are healthy. Server-side route resolution for each migrated route
  was confirmed (each admin page's permission gate fires, proving the
  route resolves to its admin component rather than the public
  `academics.vue`). Full authenticated SSR rendering of the target pages
  could not be completed in this environment: a pre-existing SSR
  auth-state-isolation issue makes `auth.can()` evaluate false on the
  server for every protected page, including untouched pages such as
  `/dashboard`. This was verified NOT to be introduced by Phase 19 —
  reverting the only auth-adjacent uncommitted change (`plugins/pinia.ts`)
  to HEAD had no effect. The issue is recorded as a known limitation for a
  separate investigation; no mutation was performed.
- **Verification limitation.** No authenticated interactive runtime pass
  is claimed for these pages (blocked by the pre-existing SSR issue
  above); API + server route-resolution evidence is provided instead.
  Screenshot capture and physical 390px resizing remain unavailable, so
  responsive layouts were source-inspected and physical viewport
  verification remains in M-1. No database migration, endpoint change,
  commit or deployment occurred.

### Phase 19 H-6 Schedule migration — 2026-12-06

- **Scope.** Migrated `pages/timetable.vue` to `layouts/staff.vue` and the
  VCS component library. Route, endpoint, permissions (`timetable.view` /
  `timetable.manage`), API payloads and all load/watch/create/edit/delete
  handlers are unchanged.
- **Components and tokens.** Filters, the 7-column weekday grid and the
  create/edit modal now use `VcsPageHeader`, `VcsCard`, `VcsSelect`,
  `VcsInput`, `VcsModal`, `VcsButton`, `VcsLoadingState` and
  `VcsEmptyState`. The arbitrary `min-w-[1100px]` grid width was replaced
  with a flex layout of fixed-width day columns (`w-40 shrink-0`) inside an
  `overflow-x-auto` container, preserving horizontal scroll without
  arbitrary Tailwind values. Legacy color and arbitrary-value scans are
  clean.
- **Behavior preserved.** Session/class/teacher filtering, weekday
  grouping/sorting, the class→sections watcher, create/edit payload
  assembly (optional term/section/room null-coalescing), the
  `endTime <= startTime` disable guard, and the delete `confirm()` dialog
  are unchanged. No entry was saved or deleted during verification.
- **Quality gate.** `git diff --check` passed; legacy-pattern grep clean;
  `type-check` exit 0; full Vitest suite **64 files, 785 tests passed**;
  `build:worker` exit 0.
- **Runtime smoke.** Same local environment as H-5: auth API healthy
  (login 200, `/auth/me` 200) and server-side route resolution confirmed.
  Full authenticated SSR render is blocked by the same pre-existing SSR
  auth-state-isolation issue recorded in H-5; no mutation was performed.
- **Verification limitation.** No authenticated interactive runtime pass
  is claimed (blocked by the pre-existing SSR issue); API +
  route-resolution evidence provided. Mobile remains source-inspected
  (M-1). No database migration, endpoint change, commit or deployment
  occurred.

### Phase 19 H-7 Teaching & Assessment migration — 2026-12-06

- **Scope.** Migrated `pages/assignments/index.vue`,
  `pages/academics/assignments.vue`, `pages/exam-results/enter.vue`,
  `pages/submissions/to-grade.vue`, `pages/my-results.vue`,
  `pages/my-classes.vue`, `pages/my-students.vue` and
  `pages/resources/index.vue` to `layouts/staff.vue` and the VCS
  component library. Routes, endpoints, permissions
  (`assignments.view`, `teacher_assignments.manage`,
  `exam_results.enter`, `exam_results.view`, `submissions.view`,
  `teachers.view`, `students.view`, `resources.view`), payloads and
  handlers are unchanged.
- **Components and tokens.** Hand-rolled headers were replaced with
  `VcsPageHeader`; lists/tables use `VcsCard`/`VcsTable`, dialogs use
  `VcsModal`, filters use `VcsInput`/`VcsSelect`, pills use
  `VcsStatusBadge`/`VcsBadge`, and loading/empty states are
  `VcsLoadingState`/`VcsEmptyState` rendered outside `<tbody>`. Both
  score-entry modes in `exam-results/enter.vue` and the master/detail
  roster flows were preserved.
- **Presentation-only removals.** The local `STATUS_STYLES` map in
  `assignments/index.vue` and the `publicationBadge` class-map computed
  in `my-results.vue` were deleted (they contained legacy colour
  classes); badges now come from the central tone map. Unknown statuses
  such as `graded`/`returned` fall back to the neutral tone rather than
  asserting a state — recorded as a deliberate limitation.
- **Behavior preserved.** Assignment create/edit/publish/archive and
  submission viewing; class roster and my-students lookups; exam
  score-entry validation and fixed-point (×100) score handling;
  publication summary rendering; resource upload/delete — all
  unchanged. No form was submitted and no record mutated during
  verification.
- **Quality gate.** Legacy-pattern grep clean on all eight pages;
  `git diff --check` clean; `type-check` exit 0; full Vitest suite
  **64 files, 785 tests passed**; `build:worker` exit 0.
- **Runtime evidence and limitation.** No new runtime smoke was run for
  this batch (the credential-based check was blocked by the environment's
  safety policy). The auth API was verified healthy earlier in this phase,
  and authenticated SSR rendering remains blocked by the pre-existing SSR
  auth-state-isolation issue documented above. No authenticated
  interactive pass is claimed; mobile remains assigned to M-1. No
  migration, endpoint change, commit or deploy.

### Phase 19 H-8 Communication & Engagement migration — 2026-12-06

- **Scope.** Migrated `pages/messages.vue`, `pages/notifications.vue`,
  `pages/manage/announcements.vue`, `pages/manage/contact-messages.vue`,
  `pages/manage/events.vue`, `pages/manage/gallery.vue` and
  `pages/manage/admissions.vue` to `layouts/staff.vue` and the VCS
  component library. Routes, endpoints, permissions (`messages.view`,
  `notifications.view`, `announcements.view`, `contact_messages.view`,
  `events.view`, `gallery.view`, `admissions.view`), payloads and
  handlers are unchanged.
- **Components and tokens.** Page chrome, filters, tables, card grids,
  image grids and all modals (including the four `UiBaseModal`s in
  admissions) now use `VcsPageHeader`, `VcsCard`, `VcsTable`,
  `VcsModal`, `VcsInput`, `VcsSelect`, `VcsButton`,
  `VcsStatusBadge`, `VcsBadge`, `VcsLoadingState` and `VcsEmptyState`.
  The messages master/detail pane, notification mark-read flow and
  upload/remove handlers were preserved.
- **Presentation-only removals.** Local `STATUS_BADGES` /
  `DIRECTION_BADGES` class maps were deleted from all seven pages
  (legacy colour classes; replaced by the central tone map and
  `VcsBadge` tone props). Admission statuses without a central tone
  (`applied`, `documents_submitted`, `under_review`,
  `assessment_scheduled`, `assessed`, `accepted`, `waitlisted`) render
  neutral; `cancelled` events also render neutral. Extending the central
  map is a design decision deferred, not guessed.
- **Behavior preserved.** Announcement/event create/publish/archive,
  contact-message read/archive, gallery album create/upload/delete,
  admission review/accept/enroll transitions, message send and
  notification read state — all unchanged. No form was submitted and no
  record mutated during verification.
- **Quality gate.** Legacy-pattern grep clean on all seven pages;
  `git diff --check` clean; `type-check` exit 0; full Vitest suite
  **64 files, 785 tests passed**; `build:worker` exit 0.
- **Runtime evidence and limitation.** Same as H-7: no new runtime smoke
  was run for this batch; authenticated SSR rendering remains blocked by
  the pre-existing SSR auth-state-isolation issue. No interactive pass
  claimed; mobile assigned to M-1. No migration, endpoint change, commit
  or deploy.

### Phase 19 H-9 Operations & Self-service migration — 2026-12-06

- **Scope.** Migrated the final nine legacy staff pages:
  `pages/account.vue`, `pages/attendance.vue`, `pages/documents.vue`,
  `pages/inventory.vue`, `pages/reports/index.vue`,
  `pages/audit-logs/index.vue`, `pages/parents/me.vue`,
  `pages/students/me.vue` and `pages/teachers/me.vue`. This completes the
  H-1…H-9 domain rollout — **0 legacy pages remain** under `app/pages`
  (repo-wide `grep` for `gray-*`/`indigo-*` is now empty).
- **Components and tokens.** All pages now use `layouts/staff.vue` and the
  VCS primitives (`VcsPageHeader`, `VcsCard`, `VcsTable`, `VcsModal`,
  `VcsInput`, `VcsSelect`, `VcsButton`, `VcsStatusBadge`, `VcsBadge`,
  `VcsLoadingState`, `VcsEmptyState`, `VcsStatCard`). Overview stat tiles
  in reports and the `/me` dashboards became `VcsStatCard`; attendance's
  present/absent/late/excused mark grid and inventory stock adjust
  controls preserved their exact handlers, only restyled.
- **Meta change of note.** `account.vue` had no `definePageMeta`; it
  received `definePageMeta({ layout: 'staff' })` with no permissions
  restriction (self-service for any authenticated user; the global auth
  middleware enforces authentication). All other pages kept their existing
  permissions (`attendance.view`, `documents.view`, `inventory.view`,
  `reports.view`, `audit_logs.view`, `dashboard.view`).
- **Behavior preserved.** Account profile/password changes (including
  `auth.hydrate` session refresh and cross-device sign-out); attendance
  register create/edit, mark grid and report; document upload/delete + R2
  handling; inventory item create/edit/stock adjust + retirement; all
  reports overview/attendance/enrollment/admissions/finance sections and
  CSV/PDF exports; audit-log filtering/export; and the three role
  dashboards — all unchanged. No form was submitted and no record mutated
  during verification.
- **Presentation-only removals.** Local `STATUS_BADGES` maps in attendance
  and inventory were deleted (replaced by `VcsStatusBadge` / the central
  tone map); inventory's `stockState` colour `cls` field was removed.
  Inventory numeric fields (`quantity`, `availableQuantity`) are bound as
  strings for `VcsInput` and coerced with `Number()` at validation +
  payload call sites, so payloads still send numbers. Audit-log `action`
  identifiers render verbatim (monospace) rather than through
  `VcsStatusBadge`, since `formatStatusLabel` would garble dotted
  technical strings.
- **Quality gate.** Legacy-pattern grep clean on all nine pages;
  `git diff --check` clean; `type-check` exit 0; full Vitest suite
  **64 files, 785 tests passed**; `build:worker` exit 0.
- **Runtime evidence and limitation.** Same as H-7/H-8: no new runtime
  smoke was run for this batch; authenticated SSR rendering remains
  blocked by the pre-existing SSR auth-state-isolation issue. No
  interactive pass claimed; mobile assigned to M-1. No migration, endpoint
  change, commit or deploy.

## 42. Phase prompt for TRAE

Use this prompt for each phase:

``` text
Read README.md and PROJECT_RULES.md first.

We are working only on Phase X: [NAME].
Do not implement later phases.

Inspect the repository and report the current relevant architecture, files, database state, routes, frontend state and prerequisites.

Create a concise implementation plan.

Implement only this phase.

For completion:
- add/update Drizzle migrations
- enforce zod validation
- enforce server-side authorization
- add tests
- update API documentation
- update technical documentation
- run vitest
- run nuxt typecheck
- run nuxt build

Finally report files changed, database changes, API changes, client changes, tests, known issues and the next recommended step.
```

## 43. First TRAE prompt

> Historical record of the original Phase 0 prompt under the former
> planned stack. Superseded by the approved Nuxt 4 architecture (§1);
> retained for history. Use the §42 phase prompt for current work.

``` text
You are working on the Victorious Children School School Management System.

Read README.md and PROJECT_RULES.md completely before making changes.
Do not build the entire system.
We are starting Phase 0.

Inspect the repository, Codespace state, devcontainer, installed versions, Git state and existing frontend/backend state.

Prepare the foundation for:
Vue 3, TypeScript, Vite, Tailwind CSS, Pinia, Vue Router,
Laravel 12 API, PHP 8.4+, PostgreSQL, Redis, Laravel Sanctum,
GitHub Codespaces, CI and Cloudflare/R2 integration points.

Do not create business modules yet. Do not create students, teachers, finance, attendance, exams or admissions yet.

Use the README as the architecture source of truth.
Make the smallest safe changes necessary.
Run relevant checks and report the result.
```

## 44. Quality gate / definition of done

A phase is complete only when:

``` text
[ ] feature works
[ ] database migration is correct
[ ] authorization is enforced
[ ] validation exists
[ ] API is documented
[ ] UI handles loading/empty/error/success states
[ ] tests added
[ ] existing tests pass
[ ] TypeScript checks pass
[ ] build passes
[ ] security reviewed
[ ] documentation updated
[ ] Git changes reviewed
```

Production readiness additionally requires proven backups/restores,
secure R2, working queues/scheduler, monitoring, TLS, Cloudflare
configuration, deployment and rollback procedures.

## 45. Final rules

1.  SMS first; public website later.
2.  Nuxt 4 + Vue 3 + TypeScript is the approved application stack.
3.  Nitro server routes (Cloudflare Workers) are the approved backend/API.
4.  D1 is the sole database engine (PostgreSQL/Neon/Hyperdrive
    decommissioned 2026-09-24 — see §52).
5.  Cloudflare Queues handle background jobs; the DB is the source of truth.
6.  Cloudflare R2 is object storage.
7.  Cloudflare is the compute, edge and security layer.
8.  GitHub is source control.
9.  TRAE is the development environment, not the production runtime.
10. Authorization is server-side (Nitro middleware).
11. Historical academic data is preserved.
12. School policies, grading and fees are configurable.
13. Tests are part of feature completion.
14. Security is designed from the beginning.
15. Keep changes small and reviewable.
16. Never expose real student data in development.
17. Do not add infrastructure without a demonstrated need.

## 46. Current approved status

``` text
Application    Nuxt 4 (Vue 3 + TypeScript) + Nitro server routes
Runtime        Cloudflare Workers + Static Assets (cloudflare-module preset)
Database       Cloudflare D1 (SQLite) — sole engine in every environment
               (PostgreSQL/Neon/Hyperdrive decommissioned 2026-09-24)
ORM            Drizzle (SQLite dialect)
Validation     zod (shared schemas)
Background     Cloudflare Queues + Cron Triggers (from Phase 10)
Storage        Cloudflare R2 (R2_BUCKET binding only)
Edge           Cloudflare DNS / TLS / WAF / rate limiting
Source control GitHub (version history only; no Git-driven deployments)
Deployment     Manual Wrangler from the local Mac (wrangler deploy -e …)
IDE            TRAE CN
Dev env        Local Node 24 + local D1 (Miniflare via wrangler.toml; no
               external database server, no DATABASE_URL)
Mac            development + deployment machine (Node 24, npm, Wrangler)
Production     Worker sms-production + sms-production R2 + sms-production D1
               (provisioned + deployed 2026-09-24; demo seed loaded for
               smoke verification)
Website        deferred
Current phase  Phase 18 public website ✅ COMPLETE — 18A ✅ 18B ✅
               18C ✅ 18D ✅ (2026-10-06). Public site: routing move
               (public site owns /, dashboard → /dashboard, staff
               pages → /manage/*); unauthenticated
               /api/v1/public/{school-settings,logo,stats} with
               Cache-Control + KV caching; full homepage per UI brief
               §6 with live SSR statistics. Content: /news(+detail),
               /events, /gallery(+lightbox, hash album deep links),
               /academics, /about, /fees with SQL + mapper double-gates.
               Submissions: /admissions (wizard + status checker,
               honeypot + rate limits, number-only/status-only),
               /contact (form + FAQ + conditional map), staff contact
               inbox (/manage/contact-messages, permission
               `contact_messages.view`, read/archive workflow + audit).
               18D: /results/checker (published-only, surname gate,
               generic 404, reused score core), robots.txt, dynamic
               sitemap, branded favicon, app error page, reduced
               motion + privacy review. TS2589 registry-depth fix
               (plain ofetch in client API wrapper + direct service
               calls in public SSR loaders). Design tokens, public
               shell and Vcs* components. Phase 17 ✅ COMPLETE
               (2026-09-28): email (Resend) + SMS (Termii) notification
               channels. Phase 16 ✅ COMPLETE (2026-09-27): dedicated
               role portals; Phase 15 ✅ COMPLETE (2026-09-25):
               Paystack + QR; Phase 14 ✅ COMPLETE (2026-09-25): admin
               foundation. Phases 0–12 complete; Phase 13 infra +
               production deploy DONE but PARKED (domain blocked;
               → Phase 19). Next: owner-manual production deploy,
               then Phase 19 launch.
```

**This document is the authoritative implementation guide for TRAE.**

## 47. Architecture migration status

The project has **approved the migration** from the previously planned
Vue 3 + Laravel 12 architecture to **Nuxt 4 + Cloudflare Workers**,
with **Cloudflare D1** as the sole database engine
(PostgreSQL/Neon/Hyperdrive decommissioned 2026-09-24).

-   Phase 0 feasibility assessment and decision: complete.
-   Phase 0 infrastructure (Nuxt 4 scaffold, Nitro Cloudflare preset,
    Drizzle, bindings, CI/devcontainer): complete.
-   Phase 1 data-layer foundation: complete — 52-table domain schema,
    shared zod schemas, idempotent RBAC/demo seeder, initial migration;
    type-check, 20 tests and Cloudflare build all pass.
-   Phase 2 authentication/RBAC: complete — Web Crypto PBKDF2 password
    hashing, HMAC-signed cookie sessions, double-submit CSRF
    protection, server-side `requireUser`/`requireRole`/
    `requirePermission` guards, login/logout/me/forgot/reset endpoints,
    login throttling, audit logging and a protected client
    (api service, Pinia auth store, route guard, login + dashboard);
    type-check, 46 tests and Cloudflare build all pass.
-   Phase 3 academic foundation: complete — sessions, terms, classes,
    sections, subjects, class subjects, teacher subjects and teacher
    class assignments with server-derived unique slugs, single-current
    session/term transactions, date and relation invariants, 409
    duplicate handling, RBAC + audit on 27 Nitro routes, four
    permission-guarded admin pages, fake-teacher demo seeding and
    refreshed API docs; no schema migration needed; type-check,
    79 tests and Cloudflare build all pass.
-   The migration is performed **incrementally**, one phase at a time.
-   Existing work is preserved: the original `frontend/` Vue 3 scaffold
    remains in the repository as a reference until the Nuxt app reaches
    feature parity. No destructive migration is authorized.
-   No production system exists yet, so there is no production data at
    risk; the original Laravel backend was never scaffolded.
-   D1 is now primary (per v2.0 spec, 2026-09-21; see §52). Historical
    academic records and durable, auditable financial records remain
    mandatory and are preserved through the PG→D1 migration.
-   The public school website is Phase 18 in the approved 2026-09-20
    roadmap and is **✅ COMPLETE (18A–18D, 2026-10-06)**; production
    deployment is owner-manual and remains pending.
- Current phase: **Phases 0–12 ✅ COMPLETE; Phase 13 infra + production
    deploy DONE but PARKED (domain blocked — TLS/WAF/DNS, backups,
    monitoring, live KV re-verification and rollback drill carried into
    Phase 19); Phase 14 ✅ COMPLETE 2026-09-25 — 14A school settings +
    R2 school logo, 14B staff documents, 14C inventory ledger,
    14D expanded financial reports (per fee purpose/class/term);
    Phase 15 ✅ COMPLETE 2026-09-25 — Paystack hosted-redirect checkout
    with signed idempotent webhook (server-side re-verification only),
    branded PDF receipts lazily stored in R2 with embedded verification
    QR, and office/per-invoice bank-transfer QR codes; Phase 16 ✅
    COMPLETE 2026-09-27 — dedicated student/parent/teacher portals
    (role-based login redirect, portal layout + homes, view-only
    enrollment, parent overview/teachers, teacher performance,
    multi-subject CSV bulk score entry with preview → commit, and
    lesson notes with R2 attachments, migration 0003); Phase 17 ✅
    COMPLETE 2026-09-28 — Resend email + Termii SMS channels,
    event-driven triggers (announcement/result/payment/fee-reminder),
    per-user notification preferences, public newsletter, migration
    0004.**
    The approved forward roadmap (2026-09-20) is: Phase 14 admin
    foundation — 14A settings/logo (done), 14B documents (done), 14C
    inventory (done), 14D expanded financial reports (done); Phase 15
    Paystack + QR payments (done); Phase 16 dedicated
    student/parent/teacher portals (done); Phase 17 email/SMS
    communication channels (done); Phase 18 public website; Phase 19 launch
    (including the deferred Phase 13 domain work). Phase 18 foundation
    (design-token system, public site shell, Vcs* component library)
    was staged 2026-09-27 ahead of the owner's choice of the next
    phase. **Phase 18A routing move DONE 2026-10-06 (no commit/deploy
    yet):** the public site now owns `/` (placeholder homepage on the
    public shell; dynamic sections land with the `/api/v1/public/*`
    group next); the staff dashboard moved from `/` to `/dashboard`;
    staff `admissions`/`events`/`gallery`/`announcements` pages moved
    to `/manage/*` (freeing those URLs for the public site); all
    internal links, the login redirect, `landingPathForRoles` (staff
    fallback `/dashboard`), the `auth.global.ts` portal-role redirect
    (now at `/dashboard`), announcement notification links and seed
    links repointed. Gates: type-check 0 errors, vitest 730/730,
    build OK; dev-server smoke verified `/` 200 (public homepage),
    `/dashboard` 200, `/manage/admissions` 200, `/admissions` 404
    (staff page vacated; public page lands in 18C). The Phase 18 public website plan
    (`.trae/documents/phase18_public_website_plan.md`) is fully
    delivered — 18A→18D completed 2026-10-06 (homepage, content,
    submissions, result checker + SEO/hardening); see §41 Phase 18
    and the §51 change log. No commit or production deploy yet.

## 48. Architecture decision (summary)

**Previous direction:** Vue 3 + Vite frontend, Laravel 12 API,
PostgreSQL, Redis, Cloudflare R2/edge.

**Approved direction:** Nuxt 4 + TypeScript + Vue 3 + Nitro on
Cloudflare Workers, Cloudflare D1 (SQLite), R2, Queues.

**Reason (evidence-based):** single TypeScript stack for client and
server; reduced infrastructure and operational overhead (no PHP/Redis
servers, no external database server); native Cloudflare compute,
scaling and generous free tier; D1 gives binding-managed local/remote
databases with no connection-string management; the backend had not yet
been built, so the move was low-risk. Weighted score: Nuxt option 8.75
vs Laravel option 7.60.

## 49. Documentation hierarchy

1.  **Primary source of truth:** this `README.md`.
2.  **Canonical migration spec:** the `docs/spec/v2/` package (placed
    2026-09-21) — the directive for the D1 migration.
3.  Operational docs live in `docs/`; hard rules live in
    `PROJECT_RULES.md`.
4.  The PG-era decision records (`ARCHITECTURE_FEASIBILITY_ASSESSMENT.md`,
    `ARCHITECTURE_DECISION_RECORD.md`, `MIGRATION_PLAN.md`,
    `MIGRATION_GAP_REPORT.md`) were deleted 2026-09-24 as part of the
    PostgreSQL/Neon/Hyperdrive decommission; they remain recoverable
    from git history.

A future significant architecture change requires updating this README
and creating/updating an Architecture Decision Record — never a
competing README.

## 50. Migration plan reference

Migration is incremental and sequential. Existing work must be
preserved; each phase must pass its tests and quality gate before the
next begins; destructive changes require explicit approval. The
PG→D1 migration is complete (PostgreSQL/Neon/Hyperdrive decommissioned
2026-09-24); see §52 for the migration status and the §51 change log
for the full history.

## 51. Change log

``` text
2026-09-11  Phase 0  Architecture feasibility + decision: approved
                    migration from planned Vue/Laravel to Nuxt 4 +
                    Cloudflare Workers; PostgreSQL retained.
2026-09-11  Phase 0  Infrastructure: Nuxt 4 app scaffolded (app/),
                    Cloudflare Pages preset, Drizzle + PostgreSQL
                    foundation schema, R2/Hyperdrive/Queues bindings,
                    Tailwind, Pinia, Vitest, devcontainer and CI
                    updated; type-check/tests/build pass.
2026-09-11  Phase 1  Data-layer foundation: schema split into 11
                    domain files (52 tables, 16 enums); NUMERIC used
                    for all money/scores; shared zod schemas; idempotent
                    RBAC + demo seeder and db:seed script; initial
                    migration regenerated; type-check, 20 tests and
                    Cloudflare build pass.
2026-09-11  Phase 2  Authentication/RBAC: Web Crypto PBKDF2-HMAC-SHA-512
                    password hashing (seeder re-pointed to it); HMAC
                    signed session + reset tokens in HTTP-only Secure
                    SameSite=Lax cookies; double-submit CSRF middleware;
                    per-request auth context with requireUser/requireRole/
                    requirePermission guards; login/logout/me/forgot/
                    reset endpoints with sliding-window login throttle
                    and audit logging; client api service, Pinia auth
                    store, global route guard, login page and protected
                    dashboard; type-check, 46 tests and Cloudflare build
                    pass.
2026-09-12  Phase 3  Academic foundation: sessions, terms, classes,
                    sections, subjects, class subjects, teacher subjects
                    and teacher class assignments; shared zod schemas
                    and types; services with slug derivation,
                    single-current transactions and relation
                    invariants; 27 RBAC/audited Nitro routes with 404/
                    409/422 handling; typed academics client service,
                    pagination composable, modal and four admin pages
                    with dashboard links; teacher view permissions
                    extended; idempotent fake-teacher seeding; docs/API
                    rewritten; no migration needed; type-check,
                    79 tests and Cloudflare build pass.
2026-09-12  Infra   Deployment model migrated from Cloudflare Pages
                    (cloudflare-pages) to Cloudflare Workers + Static
                    Assets (Nitro cloudflare-module). New app/wrangler.toml
                    with main/.output/server, [assets] ASSETS binding and
                    staging/production named environments (own Hyperdrive
                    ids + R2 buckets); old Pages config preserved as
                    app/wrangler.pages.toml (git rename). DB client now
                    initialises from the HYPERDRIVE binding per isolate
                    (server/plugins/cloudflare.ts, binding-aware lazy
                    db.ts; DATABASE_URL retained for local Node dev);
                    unused R2 S3 key/secret config removed; manual-only
                    deploys via npm run deploy:staging|production; no
                    Git/Workers-Builds/Actions deployment. Verified:
                    143 tests, type-check, cloudflare-module build and
                    wrangler deploy --dry-run for both environments pass.
2026-09-13  Infra   Pre-Phase-7 Cloudflare staging acceptance checkpoint:
                    Codespaces/CI retired (.devcontainer/,
                    .github/workflows/ci.yml, docs/CODESPACES.md removed;
                    history preserved in Git). PROJECT_RULES, TRAE rules,
                    README §29-§34/§39/§46, docs/ARCHITECTURE/DATABASE/
                    CLOUDFLARE/SECURITY/TESTING rewritten for local
                    development + manual Wrangler deployment; observability
                    (wrangler tail/deployments) and manual rollback
                    (wrangler rollback) documented; .dev.vars/.wrangler
                    added to .gitignore. Gates: 143 tests, type-check,
                    cloudflare-module build pass; nuxt dev verified
                    (health degraded-without-DB as designed, login 200,
                    protected API 401). Blocked on owner action before
                    real staging deploy: managed PostgreSQL decision +
                    Hyperdrive/R2 provisioning (token missing r2 scope;
                    re-login may be required) + wrangler secrets.
2026-09-13  Phase 8 Finance: fee structures + fee items, invoices
                    (draft/issued/partially paid/paid/void), manual
                    payment record/verify/refund with overpayment guard,
                    auto-generated receipts, balances and outstanding/
                    summary reports with CSV export; NUMERIC money on
                    the wire with integer-cents shared helpers
                    (shared/utils/money.ts); shared zod schemas + types;
                    finance service with parent/student scoping and
                    year-based INV-/PAY-/RCT- numbering in transactions;
                    21 RBAC/audited Nitro routes; typed finance client
                    service; staff /finance/fees and
                    /finance/invoices pages plus parent/student /billing
                    and dashboard links; idempotent fake finance seeding
                    (structure, partially paid invoice, verified cash
                    payment, receipt); docs/API + ARCHITECTURE updated;
                    payment gateway/webhook and PDF receipts deferred.
2026-09-13  Phase 9 Admissions: staff-only application pipeline
                    (applied/documents/under review/assessment/
                    accepted/waitlisted/rejected/withdrawn/enrolled)
                    with APP-YYYY-NNNN transactional numbering,
                    multipart R2 document upload + authorized streaming
                    download/delete (10 MB category, PG metadata,
                    orphan cleanup), assessments/interviews with derived
                    statuses, review and decision actions with notes
                    and transition guards, and one-transaction
                    accepted/waitlisted -> student + enrollment
                    conversion with optional guardian parent; shared
                    zod schemas + types; 16 RBAC/audited Nitro routes;
                    typed admissions client service; /admissions page
                    and dashboard card; five fake seeded applications
                    (one historical enrolled conversion); docs/API +
                    ARCHITECTURE updated; public application form
                    deferred to Phase 14.
2026-09-16  Phase 10 Communication/events: announcements
                    (draft/scheduled/published/archived with audience
                    targeting and synchronous notification fan-out on
                    publish), notifications (per-recipient,
                    list/mark-read/delete scoped to authenticated
                    user), internal messages (send by email or user
                    ID, inbox with mark-read), events (CRUD with
                    audience), gallery albums + R2-backed images
                    (multipart upload, authorized streaming
                    download, 25 MB category); queue producer
                    bindings declared in wrangler.toml for future
                    async email; shared zod schemas + types; 28
                    RBAC/audited Nitro routes; typed communication +
                    events client services; /announcements,
                    /notifications, /messages, /events and /gallery
                    pages plus dashboard sections; four new
                    permissions (events.view/manage,
                    gallery.view/manage); idempotent fake seeding
                    (4 announcements, 5 notifications, 3 messages, 3
                    events, 2 albums with placeholder images);
                    docs/API + ARCHITECTURE updated; learning
                    resources, thumbnail pipeline and public
                    events/gallery website deferred.
2026-09-16  Phase 11 Reports/audit: audit log viewer
                    (super_admin-only via audit_logs.view) with
                    filter bar and CSV export (reports.export);
                    reports overview (school-wide counts for
                    students/teachers/parents/staff/classes/sections/
                    subjects plus enrollments-by-status and
                    announcements-by-status breakdowns and
                    upcoming/past event counts); attendance per-class
                    report and enrollment per-class-by-status report,
                    both with CSV export; student directory CSV export
                    using the previously-dormant students.export slug;
                    /reports and /audit-logs pages plus dashboard
                    sections; ten idempotent audit log seed rows;
                    shared zod schemas + types; 5 RBAC Nitro routes
                    (4 new + 1 modified); no new permissions or
                    migrations; docs/API + ARCHITECTURE updated; PDF
                    report cards/PDF audit certificates, Excel/.xlsx
                    exports, admissions-pipeline report, row-level
                    scoping for teachers, queue consumer handler
                    deferred to Phase 12.
2026-09-20  Roadmap Forward plan approved and recorded (Phases
                    13–19); no code changes. Phase 13 production
                    readiness; Phase 14 SMS admin foundation
                    (users/roles, school settings with school identity
                    + bank details as data, documents, inventory,
                    financial reports); Phase 15 Paystack + QR
                    payments + branded PDF receipts; Phase 16
                    dedicated student/parent/teacher portals (incl.
                    CSV score upload, lesson notes); Phase 17 email/
                    SMS channels + newsletter; Phase 18 public website
                    (renumbered from the former Phase 14 stub; covers
                    homepage, about, public admissions wizard + status
                    checker, academics, public result checker,
                    activities, news, contact, with brand colors
                    #1a237e/#C9A84C/#B22234/#F8F4E8 and logo lockup);
                    Phase 19 launch. Phase 13 not started — awaiting
                    explicit project-owner go-ahead.
2026-09-20  Phase 13 (partial) Staging cutover LIVE: managed PostgreSQL
                    provisioned on Neon free tier (db sms_staging,
                    Postgres 18.6, DIRECT host ep-calm-shape-…c-6.
                    us-east-2 — not the -pooler endpoint); schema reset
                    note: drizzle journals migrations in a separate
                    "drizzle" schema, so a full DB reset must drop
                    both public and drizzle. Cloudflare resources:
                    Hyperdrive config sms-pg-staging
                    (f9399aef-…, caching DISABLED for read-after-write),
                    R2 bucket sms-staging (no r2.dev public access),
                    Queue sms-notifications-staging (producer+consumer
                    wired by deploy), SESSION_SECRET wrangler secret;
                    migrations + synthetic seed applied from the Mac via
                    the direct URL. Worker sms-staging deployed
                    (https://sms-staging.victoriouschildrenschool1.
                    workers.dev): health database=true, login 200 and
                    /auth/me returns admin role/permissions.
                    Critical runtime fix: PBKDF2 iteration count lowered
                    210000 -> 100000 because deployed Cloudflare Workers
                    WebCrypto rejects PBKDF2 above 100k (verify swallowed
                    the error as failed login; Node dev and local
                    workerd do not enforce it, so only production
                    diagnosis exposed it); test updated to pin 100000;
                    all 378 tests pass, type-check clean. Production not
                    provisioned — pending staging acceptance.
2026-09-20  Security Secret-leak hardening: app/.env DATABASE_URL had
                    been pointed at the staging Neon URL, and Nuxt
                    serialized the build-time process.env values in
                    runtimeConfig INTO the Worker bundle — the Neon
                    password and local SESSION_SECRET were present in
                    deployed script versions. Fix: nuxt.config.ts now
                    ships EMPTY runtimeConfig defaults; new Nitro
                    'request' hook in server/plugins/cloudflare.ts
                    bridges SESSION_SECRET/DATABASE_URL/
                    EXPOSE_RESET_TOKENS per request from Cloudflare
                    bindings (Workers) or process.env/app/.env (Node
                    dev). Verified on staging: config secret == binding
                    secret, databaseUrl empty, 318 bundle chunks contain
                    no secrets, 378 tests + type-check pass, login/
                    auth/me 200. Root .env.example is now a comment-only
                    pointer (no KEY=VALUE); app/.env.example documents
                    STAGING_DATABASE_URL with placeholders. ACTION FOR
                    OWNER: rotate the Neon staging password (it existed
                    in older Worker bundles), update app/.env and
                    `wrangler hyperdrive update sms-pg-staging
                    --connection-string=…`; local SESSION_SECRET already
                    rotated.
2026-09-21  Phase 0 (D1) Project owner approved the v2.0 D1 spec package
                    ( Victorious_Children_School_Cloudflare_D1_AI_Package/
                    → docs/spec/v2/). POLICY REVERSAL: D1 is now the
                    authoritative database; PostgreSQL/Neon/Hyperdrive
                    will be decommissioned ONLY after a D1 staging
                    deployment passes acceptance. The live PG-backed
                    staging Worker remains as fallback until then.
                    Type conventions: money = INTEGER kobo (₦150,000 =
                    15,000,000); scores/weights/boundaries = INTEGER
                    fixed-point ×100; timestamps TEXT ISO-8601 UTC;
                    dates YYYY-MM-DD; times HH:MM:SS; IDs TEXT
                    app-generated UUIDs; enums TEXT+CHECK. RBAC stays
                    5-table (104 slugs); sessions stay stateless signed
                    cookies + KV revocation. Phase 0 deliverable
                    MIGRATION_GAP_REPORT.md approved at repo root.
2026-09-22  Safety   Pre-D1 safety checkpoint: restored master README
                    (had been overwritten with the package README),
                    restored ADR+feasibility docs (still referenced by
                    PROJECT_RULES), placed the 7 canonical v2.0 specs +
                    TRAE_STRICT_COMPLIANCE_PROMPT under docs/spec/v2/,
                    untracked .DS_Store, committed pending Phase 14A
                    school-settings work and Phase 13 API doc updates.
                    Tagged pre-d1 on the last pre-migration commit and
                    branched feat/d1-migration for the in-progress
                    migration work. No destructive Hyperdrive/PG removal
                    yet — that starts only after Phase 1 (config-only
                    D1 binding addition with Hyperdrive kept as
                    fallback) is itself accepted.
2026-09-22  Phase 1  D1 architecture reset (config only, no behavior
                    deletion): added [[d1_databases]] binding `DB`
                    blocks to app/wrangler.toml (top-level local + env.
                    staging + env.production) alongside the existing
                    [[hyperdrive]] blocks (kept as fallback until
                    Phase 6). db.ts gained a Drizzle D1 driver path
                    (drizzle-orm/d1, structural D1Database type to
                    avoid @cloudflare/workers-types direct dep),
                    createWorkerD1Database() helper, getRequestD1Client
                    per-request holder, closeRequestDatabase no-op for
                    D1, and an SMS_USE_D1 env-var dispatch switch
                    (false in Phase 1 — Hyperdrive still serves live
                    staging). Queue consumer + publish-scheduled-
                    announcements cron got D1 fallback when HYPERDRIVE
                    is absent and env.DB is present (inert until
                    Phase 2). app/.env.example documents the SMS_USE_D1
                    switch and flags DATABASE_URL/STAGING_DATABASE_URL
                    as legacy fallback. PROJECT_RULES flipped to
                    D1-authoritative with PG-fallback. README §1, §12, §45, §48, §52 updated for D1. Behavior of the
                    live staging Worker is UNCHANGED — Hyperdrive
                    primary, D1 path inert.
2026-09-22  Phase 2  Schema rewrite PG → SQLite/D1 (no runtime flip;
                    Hyperdrive still serves live staging). drizzle.config.ts
                    dialect switched postgresql → sqlite; legacy PG config
                    retained as drizzle.pg.config.ts; the 4 PG migrations were
                    git-mv archived under database/migrations/legacy-pg/ and
                    the first D1 migration (0000_overrated_marvel_apes.sql,
                    52 tables + indexes + FKs, 125 DDL commands) was generated
                    into database/migrations/. package.json gained db:d1:migrate
                    / db:d1:execute / db:d1:seed; db:migrate|push|studio|seed
                    alias the PG legacy tooling. wrangler.toml D1 blocks gained
                    migrations_dir = "database/migrations" (local + staging +
                    production). All 12 schema files converted: pgTable →
                    sqliteTable; uuid defaultRandom → TEXT primary key with
                    $defaultFn(crypto.randomUUID()); varchar → text;
                    timestamp/date/time → plain TEXT (ISO-8601 / YYYY-MM-DD /
                    HH:MM:SS, no text({mode:'date'})); boolean → INTEGER 0/1;
                    numeric(12,2) money → INTEGER kobo; numeric(7,2) scores/
                    weights/boundaries → INTEGER ×100 fixed-point; bigint →
                    INTEGER. 16 pgEnums replaced by a sqliteEnum() shim
                    (text + CHECK) that preserves the genderEnum('gender')
                    calling convention, the literal-union column type and a
                    pgEnum-compatible .enumValues array. Partial unique index
                    (notifications user+announcement) preserved via
                    .where(sql`announcement_id IS NOT NULL`). 5-table RBAC
                    shape unchanged (D3); no sessions table (D4).
                    Seeder: new database/seed-d1.ts runs the idempotent demo
                    catalog against local D1 via getPlatformProxy; seeds/index.ts
                    is now D1-native (DrizzleD1Database, ISO timestamps, kobo
                    amounts, ×100 scores) and bulk inserts are chunked to
                    respect D1's 100-bind-variable limit; seed.ts kept as a
                    marked PG-legacy fallback (@ts-expect-error; Phase 6).
                    Service layer is now TYPE-CHECKED against D1: AppDatabase
                    (SmsDb alias) resolves to DrizzleD1Database<Schema> with two
                    narrow, TODO-tagged shims — interactive .transaction()
                    (17 sites) and PG-style .execute() (4 raw-SQL sites) — both
                    removed in Phase 3. ~108 database-bound Date values were
                    adapted to ISO strings (runtime-safe: PG implicitly casts
                    ISO text; same instants preserved). Finance kobo adaptation
                    is deliberately DEFERRED to Phase 4b (33 @ts-expect-error
                    markers; converting while PG is live would corrupt amounts)
                    and ×100 score adaptation to Phase 3 (15 markers); PG SQL
                    strings (40 ilike, ::int, FILTER, array_agg, interval) left
                    intact for the Phase 3 dialect migration. Health check moved
                    from PG-only db.$client to db.execute(sql`SELECT 1`).
                    Gates: nuxt typecheck EXIT 0 (0 errors), vitest 413/413
                    across 31 files, nuxt build (cloudflare-module) EXIT 0;
                    `wrangler d1 migrations apply DB --local` applied all 125
                    commands; `npm run db:d1:seed` populated local D1
                    (104 permissions, 5 roles, demo people/academics/finance/
                    exams/communication rows; verified ₦50,000 → 5,000,000
                    kobo, 100.00 → 10,000 and grade-A boundary → 7,000) and a
                    second run proved idempotency. No cloud resources created;
                    staging/production untouched; SMS_USE_D1 stays false.
2026-09-23  Phase 3  Query-dialect migration PG → D1 (RUNTIME FLIP: the
                    application is now D1/SQLite-only; rollback to PG is a
                    redeploy of the previous commit until Phase 6). LIKE:
                    33 ilike → like across people, academic-structure,
                    reports, events, communication, admissions (people's local
                    helper renamed likePattern to avoid colliding with
                    drizzle's like()). Raw SQL de-Postgresified: count(*)::int
                    → cast(count(*) as integer) (incl. five late-found sites
                    in events.ts), FILTER (WHERE …) → sum(case when …),
                    array_agg → group_concat with GrantRow
                    string|null + splitSlugs() in auth/context.ts,
                    array_position → CASE, "= ANY(ARRAY[…])" → IN, PG casts
                    removed, report dates bound as ISO strings, name search
                    uses trim(a || ' ' || b); notification fan-out uses
                    client.get/client.run(sql`INSERT … SELECT … ON CONFLICT …
                    DO NOTHING`) and meta.changes; health uses db.get.
                    All 17 interactive transactions converted to drizzle
                    db.batch() behind a runBatch(db, items) helper
                    (D1BatchStatements/D1BatchItem types in pagination.ts
                    because drizzle 0.39 types batch() as a non-empty readonly
                    tuple; the thenable insert-builder needs an explicit cast
                    when returned from a function, e.g. finance
                    receiptInsert): pre-reads + application-generated UUIDs
                    replace in-transaction reads (academic-structure slug
                    pre-compute, admissions enrollApplication, communication
                    publish, exams grading scales, finance fee structures/
                    invoices/payments/refunds); admissions keeps a 5-attempt
                    application-number retry. isUniqueViolation/
                    isForeignKeyViolation now recognise PG 23505/23503 AND
                    SQLite 2067/787. db.ts rewritten to drizzle-orm/d1 only:
                    lazy forwarding db proxy resolving the per-request/event
                    D1 binding in Workers, process-wide client in plain Node
                    dev via wrangler getPlatformProxy({persist:true})
                    (cached; closeNodeDatabase on Nitro shutdown);
                    plugins/cloudflare.ts guards on
                    navigator.userAgent==='Cloudflare-Workers'. The
                    Node-only wrangler import is assembled at runtime
                    (String.fromCharCode + @vite-ignore) — Rollup folds
                    plain string constants and Nitro auto-externalizes
                    wrangler, both of which make wrangler's own esbuild
                    pass try to bundle its CLI; do NOT add wrangler to
                    rollupConfig.external. Queue consumer and cron task use
                    createWorkerD1Database(env.DB). ×100 fixed-point scores
                    fully adapted in exams.ts (toScore100/fromScore100
                    across every write/DTO path; aggregates accumulate
                    integers; report cards persist integer total/average);
                    chunkRows() (pagination.ts) splits bulk writes to
                    respect D1's 100-bind-variable/100-statement limits
                    (bulk scores, grading-scale/fee/invoice items,
                    attendance). Gates: nuxt typecheck EXIT 0, vitest
                    413/413 across 31 files, nuxt build (cloudflare-module)
                    EXIT 0 with no wrangler code in the Worker bundle;
                    local D1 smoke on wrangler dev (migrations applied,
                    db:d1:seed idempotent, 55 tables): health
                    database:true, login/RBAC (group_concat permissions),
                    LIKE class search, grading-scale ×100 DTOs, and a
                    db.batch class create verified end-to-end (row cleaned
                    up afterward); `nuxt dev` (Node + getPlatformProxy)
                    verified the same. Intentionally retained until
                    Phase 6: postgres dependency, Hyperdrive binding,
                    database/seed.ts, legacy-pg migrations; the 33
                    @ts-expect-error Phase 4b kobo markers stay until
                    Phase 4b. No remote D1 provisioned; staging/production
                    untouched.
2026-09-23  Phase 4b Finance kobo migration (end-to-end INTEGER kobo;
                    the naira-string bridge is gone). Money is now
                    INTEGER kobo at every layer: zod schema → service →
                    D1 → DTO → UI display. shared/utils/money.ts
                    rewritten: parseNairaToKobo / koboToNaira / sumKobo /
                    multiplyKobo / formatMoney (kobo ÷ 100 → currency);
                    the toCents / fromCents / sumMoney / subtractMoney /
                    multiplyMoney naira-string helpers were deleted.
                    shared/schemas/common.ts added koboSchema =
                    z.number().int().min(0); shared/schemas/finance.ts
                    swapped the 7 money fields (fee item amount, manual
                    invoice unitAmount, invoice discount/tax, payment
                    amount) from positiveMoneySchema / nonNegativeMoneySchema
                    (string regex) to positiveKoboSchema / nonNegativeKoboSchema
                    (integer ≥ 0 / ≥ 1, capped at ₦99,999,999.99).
                    shared/types/index.ts changed every money field
                    string → number (FeeItem.amount; InvoiceItem.
                    unitAmount/lineTotal; Invoice.subtotal/discount/tax/
                    total/amountPaid/balance; InvoicePaymentSummary.amount;
                    Payment.amount; OutstandingRow.total/amountPaid/balance;
                    FinanceSummary.totalInvoiced/totalCollected/totalRefunded/
                    totalOutstanding + paymentsByMethod[].total).
                    server/services/finance.ts: all 33 Phase 4b
                    @ts-expect-error markers removed; the toCents/
                    fromCents/sumMoney/multiplyMoney bridge is gone;
                    recordPayment/verifyPayment/refundPayment now do
                    integer kobo arithmetic directly (amountKobo = input.amount;
                    amountPaidKobo = invoice.amountPaid + amountKobo;
                    newBalanceKobo = invoice.total - amountPaidKobo);
                    invoiceTotals returns {subtotal, total} as kobo
                    integers (totalCents field dropped); isInvoiceOverdue
                    + invoicePaymentStatus renamed their *Cents params
                    to *Kobo; financeSummary's four sum() casts flipped
                    from `as text` to `as integer` with sql<number>,
                    and the `?? '0'` fallbacks became `?? 0`. UI:
                    pages/finance/fees.vue + invoices.vue + billing.vue
                    now convert naira text input → kobo via
                    parseNairaToKobo before posting, and prefill forms
                    via koboToNaira(kobo); billing.vue's totalBalance/
                    totalPaid computeds sum kobo integers (no Number()
                    cast, no toFixed(2)); formatMoney already divides
                    kobo by 100. Tests: shared/__tests__/finance.test.ts
                    rewritten — parseNairaToKobo / koboToNaira / sumKobo /
                    multiplyKobo / formatMoney (kobo → currency); schema
                    tests use kobo ints (5,000,000 for ₦50,000; 3,000,000
                    for ₦30,000; 250,000 for ₦2,500) and reject 0,
                    negatives, and non-integers. moneyStringSchema kept
                    in common.ts (still tested by schemas.test.ts) for
                    any future string-money use case. Gates: nuxt
                    typecheck EXIT 0, vitest 413/413 across 31 files,
                    nuxt build (cloudflare-module) EXIT 0. Unchanged: database/
                    schema/finance.ts (already INTEGER kobo since Phase 2);
                    database/seeds (already kobo-native); API routes
                    (parseBody passthrough); audit-log historical rows
                    (immutable). Hyperdrive / postgres dep / seed.ts /
                    legacy-pg migrations remain until Phase 6. No remote
                    D1 provisioned; staging/production untouched.
2026-09-23  Phase 6  Admin gaps — dashboard widgets, user management,
                    roles/permissions viewer (PRD §5 + spec 04_APPFLOW
                    §3 admin flow). Three deliverables: (1) Dashboard
                    widget on pages/index.vue gated by `reports.view`,
                    calls GET /reports/overview (already existed) and
                    renders 6 stat cards (students total/active/archived,
                    teachers, parents, staff) + 3 mini tables (classes,
                    sections, subjects) + upcoming events list. (2) User
                    management surface — 8 routes under
                    app/server/api/v1/{users,roles}/: GET /users
                    (paginated, role filter via EXISTS subquery on
                    user_roles→roles, name/email LIKE search, soft-delete
                    excluded via deletedAt IS NULL, group_concat(DISTINCT
                    roles.slug) for the role list), GET /users/:id (joins
                    loadUserGrants so the effective permission set is
                    authoritative — super_admin wildcard respected),
                    POST /users (admin creates a login account; 409 on
                    duplicate email; needs users.create), PUT /users/:id
                    (update profile + optional password; 422 on bad
                    email; needs users.update), DELETE /users/:id
                    (soft-delete sets deletedAt + isActive=false; needs
                    users.delete), POST /users/:id/reset-password
                    (admin-initiated; sets new hash AND revokes all
                    sessions for that user via sessions DELETE WHERE
                    user_id = ?; needs users.update), PUT
                    /users/:id/roles (REPLACE role set — delete all
                    existing user_roles then insert new set inside a
                    single D1 batch; refuses empty array and unknown
                    roleIds via 422; also revokes sessions so the user
                    re-auths with the new perms; needs users.update).
                    (3) Roles/permissions viewer — GET /roles (5 roles
                    with permission counts) + GET /roles/:id (full
                    permission list grouped by category, read-only —
                    admins inspect, never edit, the 104-slug catalog).
                    Files: shared/schemas/users.ts + roles.ts (zod
                    validation, email regex, password min 8, roleIds
                    non-empty array); server/services/users.ts (both
                    user-mgmt and roles viewer live here — listUsers,
                    getUserOrThrow, createUser, updateUser,
                    adminResetPassword, setUserRoles, softDeleteUser,
                    listRoles, getRoleDetailOrThrow, listRolesForPicker);
                    8 API routes; services/users.ts client wrappers
                    (usersApi + rolesApi); pages/users.vue + roles.vue;
                    pages/index.vue dashboard section + 2 new People
                    nav links (Users, Roles). Authorization: every
                    route uses requirePermission + a server-side
                    actor-business-ids check — students are blocked
                    from /users entirely (403) even if mistakenly
                    granted users.view. Audit: every mutation writes
                    an audit_log entry (user.create / user.update /
                    user.password.reset / user.roles.update /
                    user.delete) via writeAudit at the route layer.
                    Tests: shared/__tests__/users.test.ts — 19 new
                    tests covering zod schemas (email validation,
                    password min length, roleIds non-empty, gender
                    enum, isActive boolean, phone optional). D1
                    GOTCHA found+fixed during smoke: drizzle's
                    `group_concat(DISTINCT r.slug)` with a literal
                    alias FAILS on D1 — must use the column reference
                    `${roles.slug}` in the .select() builder (raw
                    sql\`...\` subqueries like auth/context.ts use
                    literal table names `user_roles ur`/`roles r`,
                    which still works). Gates: nuxt typecheck EXIT 0,
                    vitest 432/432 across 32 files, nuxt build
                    (cloudflare-module) EXIT 0. Local D1 smoke
                    (wrangler dev) ALL flows pass: health db=true,
                    RBAC login OK, GET /users with role filter + search,
                    GET /users/:id with effective perms, GET /roles 5
                    roles + perm counts, GET /roles/:id perms grouped,
                    POST /users 201, 409 duplicate email, PUT
                    /users/:id/roles replaces grants + revokes
                    sessions, POST /users/:id/reset-password revokes
                    sessions, 422 bad email, 422 empty roles array, 422
                    unknown roleId, 403 student-blocked-from-users,
                    404 deleted-user, audit entries verified via
                    superadmin. Unchanged: 104-slug permission catalog
                    + 5-role RBAC (multi-role preserved, not flattened
                    to users.role); reports overview endpoint (already
                    existed from earlier phase). Hyperdrive / postgres
                    dep / seed.ts / legacy-pg migrations remain until
                    Phase 14. No remote D1 provisioned;
                    staging/production untouched.
2026-09-23  Phase 7 Option A  Teacher self-service (PRD §6 + spec
                    04_APPFLOW §4 teacher flow). Teachers now get a
                    scoped experience instead of the admin dashboard:
                    (1) new service server/services/teachers-self.ts
                    with getTeacherSelf / listMyClasses /
                    listMyStudents / listSubmissionsToGrade — every
                    query resolves teacherId server-side via
                    resolveActorBusinessIds + teacherTaughtClassIds
                    and NEVER accepts a teacherId from the client;
                    a classId the teacher does not teach narrows to an
                    empty page (never an error, never other classes).
                    (2) 4 routes: GET /teachers/me (dashboard.view;
                    profile + assigned classes + today's timetable +
                    pending submitted/late submissions count + 5
                    latest announcements; 404 for accounts with no
                    teacher profile), GET /teacher-assignments/me
                    (teachers.view; self-service variant reusing the
                    admin listTeacherClassAssignments shape), GET
                    /teachers/me/students (students.view; paginated
                    roster with primary guardian contact), GET
                    /teachers/me/to-grade (submissions.view; one row
                    per owned assignment with pending review count).
                    (3) 4 pages: /teachers/me (profile card + quick
                    stats + today's timetable + announcements),
                    /my-classes, /my-students (classId/search/paging),
                    /submissions/to-grade (rows deep-link to the
                    existing /assignments/[id] grading view). (4)
                    Teacher widget on pages/index.vue (best-effort
                    GET /teachers/me; 404/other failure hides the
                    widget — admins/students/parents unaffected).
                    (5) Scoping cleanup: assignments service migrated
                    off its duplicated local getActor onto the
                    canonical request-cached resolveActorProfile —
                    listAssignments now scopes non-admin teachers by
                    teacherId (14 assignment routes + my/assignments
                    + 6 resources routes migrated); listPublications
                    in exams service accepts the actor and scopes
                    teachers to taught classes. Files:
                    shared/schemas/teachers.ts (myStudentListQuerySchema,
                    submissionsToGradeQuerySchema) + barrel;
                    shared/types/index.ts (TeacherSelf,
                    TeacherStudentRow, TeacherAssignmentToGradeRow);
                    services/teachers.ts client wrappers.
                    Tests: shared/__tests__/teachers.test.ts — 10 new
                    zod contract tests. Gates: nuxt typecheck EXIT 0,
                    vitest 442/442 across 33 files, nuxt build
                    (cloudflare-module) EXIT 0 (no wrangler in
                    .output). Local D1 smoke (wrangler dev, demo
                    teacher T001): health db=true; /teachers/me
                    profile + 1 class + 1 today period + 2
                    announcements; /teacher-assignments/me 1 row;
                    /teachers/me/students 2 rows, assigned-class
                    filter 2, foreign-class filter 0, search "Amara"
                    1; /teachers/me/to-grade empty queue matches
                    pending count 0; teacher 403 on admin
                    /teacher-assignments; student login 404 on
                    /teachers/me and 403 on /teacher-assignments/me.
                    Unchanged: 104-slug catalog + 5-role multi-role
                    RBAC; existing grading/attendance/timetable
                    routes. Option B (/exam-results/enter score-entry
                    UI, /teachers/me deep-link tabs) and Option C
                    (split admin/teacher assignment pages, teacher
                    landing route guard) remain unstarted pending
                    owner sign-off. Hyperdrive / postgres dep /
                    seed.ts / legacy-pg migrations remain until
                    Phase 14. No remote D1 provisioned;
                    staging/production untouched.
2026-09-24  Phase 8 Option A  Student self-service (PRD §6 + spec
                    04_APPFLOW §4 student flow). Students now get
                    a scoped dashboard instead of the admin
                    overview: (1) new service
                    server/services/students-self.ts with
                    getStudentSelf / listMyTimetable /
                    getMyResults — every query resolves studentId
                    server-side via resolveActorBusinessIds +
                    studentEnrolledClassIds and NEVER accepts a
                    studentId from the client; 404s when the caller
                    has no linked student record (admins/teachers/
                    parents hitting /students/me see empty state,
                    not 500). (2) 3 routes: GET /students/me
                    (dashboard.view; profile + active enrollment +
                    today's timetable top 10 + 5 pending
                    assignments + 5 recent announcements), GET
                    /students/me/timetable (timetable.view; full
                    weekly view, 100-row page, optional
                    sessionId/weekday filter), GET
                    /students/me/results (exam_results.view;
                    reuses getStudentResults which enforces the
                    publication lock — students see nothing until
                    published; requires sessionId+termId UUIDs).
                    (3) 1 page: /students/me (profile card + 3
                    quick-stats linking to /timetable,
                    /my/assignments, /results; today's timetable
                    list; pending assignments list; recent
                    announcements list). (4) Student widget on
                    pages/index.vue (best-effort GET /students/me;
                    404/other failure hides the widget —
                    admins/teachers/parents unaffected; mirrors
                    the teacher widget pattern). (5) Existing
                    student surfaces reused unchanged: /my/
                    assignments, /assignments/[id]/submission*,
                    /attendance/students/[id], /students/[id]/
                    results, /students/[id]/enrollments,
                    /timetable, /announcements, /resources,
                    /results page. Files: shared/schemas/students.ts
                    (myTimetableQuerySchema, myResultsQuerySchema)
                    + barrel; shared/types/index.ts (StudentSelf,
                    StudentSelfProfile, StudentActiveEnrollment);
                    services/students.ts client wrappers. Tests:
                    shared/__tests__/students.test.ts — 9 new zod
                    contract tests (weekday allowlist, UUID
                    rejection, no-silent-default for results,
                    strips smuggled studentId). Gates: nuxt
                    typecheck EXIT 0, vitest 451/451 across 34
                    files, nuxt build (cloudflare-module) EXIT 0
                    (4.34 MB total, 1.47 MB gzip). Local D1 smoke
                    (wrangler dev, demo student STU-001):
                    /students/me 200 (profile + activeEnrollment +
                    todayTimetable 1 + pendingAssignments 0 +
                    recentAnnouncements 2); /students/me/timetable
                    200 (7 entries weekly view);
                    /students/me/results?sessionId+termId 200
                    (publicationStatus=published, English Studies
                    85/100 grade A); /students/me/results (no
                    params) 422 zod validation; RBAC: anonymous
                    /students/me 401; teacher /students/me 404
                    ("No student profile linked to this
                    account"). Unchanged: 104-slug catalog +
                    5-role multi-role RBAC; existing
                    assignments/attendance/timetable/exams routes.
                    Hyperdrive / postgres dep / seed.ts / legacy-pg
                    migrations remain until Phase 14. No remote D1
                    provisioned; staging/production untouched.
2026-09-24  Phase 9 Option A  Parent self-service (PRD §6 + spec
                    04_APPFLOW §4 parent flow). Parents now get a
                    scoped dashboard instead of the admin overview:
                    (1) new service
                    server/services/parents-self.ts with
                    getParentSelf / listMyChildren / getChildResults /
                    getChildAttendance — every query resolves parentId
                    + children server-side via resolveActorBusinessIds
                    and NEVER accepts a parentId from the client;
                    child-specific routes take a studentId path param
                    but assertChildOf() re-verifies it is in
                    actor.children before returning data (403 on
                    probe). getParentSelf 404s when the caller has no
                    linked parent record (admins/teachers/students see
                    empty state, not 500). (2) 4 routes: GET
                    /parents/me (dashboard.view; profile + children
                    list with current class/section + recent
                    announcements + outstanding fees summary
                    computed from student_invoices for the actor's
                    children: outstandingInvoiceCount,
                    outstandingBalance kobo, overdueInvoiceCount),
                    GET /parents/me/children (students.view), GET
                    /parents/me/children/:studentId/results
                    (exam_results.view; reuses getStudentResults which
                    enforces parent ownership + publication lock),
                    GET /parents/me/children/:studentId/attendance
                    (attendance.view; reuses studentAttendance which
                    enforces parent ownership via assertStudentAccess).
                    (3) 1 page: /parents/me (profile card + 3 fees
                    stat cards linking to /billing + children list
                    with Results/Attendance links to /results and
                    /attendance + recent announcements). (4) Parent
                    widget on pages/index.vue (best-effort GET
                    /parents/me; 404 hides widget — mirrors the
                    teacher/student widget pattern). (5) Existing
                    parent surfaces reused unchanged: /results and
                    /attendance pages already resolve the parent's
                    children via getMySchoolContext; /billing
                    invoices/payments already scope parents via
                    getFinanceActor.childIds; /timetable already
                    parent-scopes via classifyActorScope. Files:
                    shared/schemas/parents.ts
                    (myChildResultsQuerySchema requires sessionId+
                    termId UUIDs, strips smuggled parentId/studentId)
                    + barrel; shared/types/index.ts (ParentSelf,
                    ParentSelfProfile, ParentChildSummary,
                    ParentFeesSummary); services/parents.ts client
                    wrappers. Tests: shared/__tests__/parents.test.ts
                    — 5 new zod contract tests. Gates: nuxt typecheck
                    EXIT 0, vitest 456/456 across 35 files, nuxt build
                    (cloudflare-module) EXIT 0 (4.36 MB total, 1.48
                    MB gzip). Local D1 smoke (wrangler dev port 8787,
                    demo parent Ngozi Okafor linked to STU-001 Amara
                    Okafor Primary 1): /parents/me 200 (profile + 1
                    child + fees {1 outstanding, 2,750,000 kobo =
                    ₦27,500, 1 overdue} + 2 announcements);
                    /parents/me/children 200 (1 row, studentId
                    b3a407c9...); /parents/me/children/:id/results?
                    sessionId+termId 200 (publicationStatus=
                    published, English Studies 85/100 grade A);
                    /parents/me/children/:id/results (no params) 422;
                    /parents/me/children/:id/attendance?sessionId 200
                    (summary + 1 row); /parents/me/children/:id/
                    attendance (no sessionId) 422. RBAC: anonymous
                    /parents/me 401; teacher /parents/me 404 ("No
                    parent profile linked to this account."); parent
                    probing FOREIGN studentId on
                    /parents/me/children/:foreignId/results 403
                    ("You can only view your own children.").
                    Unchanged: 104-slug catalog + 5-role multi-role
                    RBAC; existing attendance/exams/finance/timetable
                    routes. Hyperdrive / postgres dep / seed.ts / legacy-pg
                    migrations remain until Phase 14. No remote D1
                    provisioned; staging/production untouched.
2026-09-24  Phase 11 Option A  R2 consolidation (MIGRATION_GAP_REPORT
                    §9 + D6). The R2 access layer was already
                    centralized in server/utils/storage.ts (putObject,
                    getObjectBytes, deleteObject, streamObject,
                    buildObjectKey, getR2Bucket); this phase hardens
                    and extends it. Changes to storage.ts: (1) added
                    assertR2Available(event) — a semantically explicit
                    fail-fast alias for getR2Bucket that reads as intent
                    ("verify storage before mutating the database"); (2)
                    added deleteObjects(event, keys[]) — batch delete
                    helper that fails fast on the first error (callers
                    append .catch(()=>{}) for best-effort cleanup); (3)
                    added headObject(event, key) returning size/
                    contentType/etag/lastModified without downloading
                    the body, plus objectExists(event, key) boolean
                    convenience; (4) extended R2ObjectLike with etag +
                    lastModified fields. Route refactors (no behavior
                    change): (a) 3 delete routes (resources/[id].delete,
                    assignments/[id].delete, assignments/[id]/
                    attachments/[attachmentId].delete) replaced bare
                    getR2Bucket(event) fail-fast calls with
                    assertR2Available(event); (b) assignments/[id].delete
                    replaced its for...of deleteObject loop with
                    deleteObjects; (c) gallery/albums/[id].delete and
                    gallery/albums/[id]/images/[imageId].delete replaced
                    their try/catch deleteObject loops with
                    deleteObjects(...).catch(()=>{}); (d) gallery/
                    albums/[id]/images/index.post.ts replaced the
                    Promise.all(keys.map(deleteObject)) rollback with
                    deleteObjects(...).catch(()=>{}). After this phase,
                    getR2Bucket is called ONLY from within storage.ts —
                    no route touches the binding directly. No schema
                    change (the unified documents table from D6 remains
                    optional and out of scope; 7 metadata tables
                    continue to store object keys independently). No
                    new routes. Tests: server/utils/__tests__/
                    storage.test.ts — 9 new tests covering
                    assertR2Available (present/absent binding),
                    headObject + objectExists (present/missing),
                    deleteObjects (order + empty no-op + fail-fast),
                    and buildObjectKey regression. Gates: nuxt
                    typecheck EXIT 0, vitest 465/465 across 36 files,
                    nuxt build (cloudflare-module) EXIT 0 (4.37 MB
                    total, 1.48 MB gzip). Local D1 smoke (wrangler dev
                    port 8787, admin): DELETE /assignments/:id 200
                    {ok:true} (assertR2Available + deleteObjects path;
                    count 2→1); DELETE /gallery/albums/:id 204
                    (deleteObjects with .catch; count 2→1); DELETE
                    /resources/:non-existent 404 "Resource not found."
                    (assertR2Available passes, R2 binding present).
                    Unchanged: 104-slug catalog + 5-role multi-role
                    RBAC; all upload/download routes; R2 private-by-
                    design with authorized streaming. Hyperdrive /
                    postgres dep / seed.ts / legacy-pg migrations
                    remain until Phase 14. No remote D1 provisioned;
                    staging/production untouched.
2026-09-24  Phase 12 Option A  KV caching (TRD §12 + §16;
                    MIGRATION_GAP_REPORT §17 phase plan item 6).
                    Pre-flight confirmed the EDGE_KV binding is already
                    declared in wrangler.toml (local/staging/
                    production) and that the two prior KV consumers
                    are already production-shaped: the rate limiter
                    (server/utils/auth/throttle.ts) uses `rl:` prefix
                    counters with in-memory fallback and fails OPEN on
                    KV errors, and the session revocation list
                    (server/utils/auth/revocation.ts) uses `sess:rev:`
                    and `sess:nb:` markers and fails CLOSED on bound-KV
                    lookup errors (security-correct). Both have full
                    FakeKv/ThrowingKv test coverage. The remaining
                    caching opportunity was school-settings (read on
                    every authenticated page via GET /api/v1/my/
                    school-settings; admin-only writes via PUT
                    /api/v1/school-settings; rarely changes). Public-
                    website content cache was N/A (Phase 5 skipped).
                    Changes: (1) added server/utils/cache.ts — a small
                    read-through KV cache utility: cacheKey(parts)
                    joins parts under the `cache:` namespace (kept
                    distinct from `rl:` and `sess:`); getOrSet(event,
                    key, ttl, loader) returns the cached JSON value on
                    a hit, otherwise calls loader, persists the JSON-
                    serialised result with expirationTtl clamped to
                    the KV minimum of 60s, and returns it; invalidate
                    (event, key) and invalidateMany(event, keys[])
                    provide best-effort deletes (empty list is a
                    no-op; individual delete errors are swallowed).
                    Fail-open: when EDGE_KV is unbound (plain nuxt
                    dev) the loader result is returned directly and
                    nothing is written; KV get/put/delete errors are
                    caught, logged, and the loader result is still
                    returned. (2) Wired school-settings service to
                    the cache: getSchoolSettings(event) and
                    getPublicSchoolSettings(event) now read through a
                    single KV entry `cache:school:settings` with a 60s
                    TTL; the public subset derives from the cached full
                    object (no second cache key, no double-
                    invalidation). updateSchoolSettings(event, patch)
                    upserts the patched keys, then invalidate()s the
                    cache and re-reads so the returned value is fresh
                    and the next caller's read is repopulated. (3)
                    Threaded H3Event through the three API call sites
                    (index.get, index.put, my/school-settings.get).
                    No routes added, no schema change, no migrations.
                    Tests: 16 new in server/utils/__tests__/cache.test
                    ts (cacheKey shape; getOrSet hit/miss/TTL clamp/
                    null-as-miss/no-binding bypass/get-throws/
                    put-throws; invalidate noop-on-empty + swallow-
                    errors; invalidateMany batch + continue-on-error)
                    and 5 new cache cases in server/services/__tests__/
                    school-settings.test.ts (cache-after-first-read;
                    fall-through on miss; bypass when unbound;
                    invalidate-on-update + fresh re-read; public
                    subset reads from same cache entry). Drive-by:
                    fixed two pre-existing TS2339 errors in
                    server/utils/__tests__/storage.test.ts (Phase 11
                    regression that slipped past the typecheck gate —
                    `bucket.delete.mock.calls` lost the Mock typing
                    through `as unknown as R2BucketLike`; extracted
                    deleteMock as a typed vi.fn() variable before the
                    cast). Gates: nuxt typecheck EXIT 0; vitest 486/
                    486 across 37 files (Phase 11 baseline 465/36 ->
                    +21 tests +1 file); cloudflare-module build EXIT
                    0 (4.37 MB total / 1.48 MB gzip, unchanged). D1
                    smoke on wrangler dev port 8787 (admin@victorious
                    children.school): GET /api/v1/my/school-settings
                    200 (twice, identical payloads — second served
                    from cache); GET /api/v1/school-settings 200
                    (admin full); PUT /api/v1/school-settings 200 with
                    {motto:"...smoke"} — trailing read repopulated
                    cache with the new value; follow-up GET returned
                    the fresh motto (invalidation proven); restored
                    motto to seed value; anonymous GET on both routes
                    401 (RBAC unchanged). Unchanged: 104-slug RBAC;
                    EDGE_KV binding and its rl:/sess: consumers; all
                    other services. Hyperdrive / postgres dep /
                    seed.ts / legacy-pg migrations remain until Phase
                    14. No remote D1 provisioned; staging/production
                    untouched.
2026-09-24  Phase 13 Option A  Reporting/Polish (MIGRATION_GAP_REPORT
                    §17 phase plan item 7). Pre-flight inspection
                    surfaced two backend-implemented reports that were
                    never wired into any UI surface: GET /reports/
                    admissions (admissions pipeline funnel, 11 stages
                    + total, built in Phase 11) and GET /reports/
                    audit-certificate (PDF attestation of audit-log
                    activity, built in Phase 11 Part C Option B). Both
                    had services + routes + types + schemas complete
                    but no client wrappers, no admin page section, and
                    no download button anywhere. Option A scope
                    (confirmed by user) = surface these two existing
                    reports in the admin UI; no new backend, no new
                    routes, no schema changes. Changes: (1) Client
                    wrappers in services/reports.ts: reportsApi.
                    admissions(params?) returns AdmissionsPipeline
                    Report; downloadAuditCertificate(fileName,
                    params?) triggers a PDF blob download via window
                    fetch (mirrors downloadCsv but skips the format
                    param — the audit-certificate endpoint always
                    returns application/pdf). (2) Admin Reports page
                    (pages/reports/index.vue): loadOverview now
                    Promise.all-fetches admissions pipeline alongside
                    overview/attendance/enrollments (gated by
                    admissions.view); new Admissions pipeline section
                    renders an 11-stage funnel table with Stage |
                    Count | Share (%) columns + a trailing Total row;
                    Exports section renamed from "CSV exports" to
                    "Exports" and gained an "Admissions pipeline CSV"
                    button (gated by reports.export && admissions
                    loaded) and an "Audit certificate (PDF)" button
                    (gated by reports.export && audit_logs.view —
                    only super_admin sees it since the admin role
                    intentionally excludes audit_logs.view per the
                    seed ADMIN_EXCLUDE list). (3) Audit-logs page
                    (pages/audit-logs/index.vue): added
                    downloadAuditCert() that passes the current
                    filter window (action/resource/userId/dateFrom/
                    dateTo — search intentionally excluded since
                    AuditCertificateQuery has no search field) to
                    downloadAuditCertificate; new "Audit certificate
                    (PDF)" button in the page header next to Export
                    CSV (gated by reports.export). (4) Tests: 9 new
                    zod contract tests in shared/__tests__/reports.
                    test.ts — admissionsPipelineQuerySchema (accepts
                    empty; accepts session/intendedClass UUIDs;
                    rejects non-UUID session; rejects non-UUID
                    intendedClass) + auditCertificateQuerySchema
                    (accepts empty; accepts all filter params;
                    rejects non-UUID userId; rejects malformed date;
                    strips unknown keys — verifying the schema
                    intentionally excludes free-text search so the
                    certificate always reflects a well-defined
                    filter window). Gates: nuxt typecheck EXIT 0;
                    vitest 495/495 across 37 files (Phase 12
                    baseline 486/37 -> +9 tests); cloudflare-module
                    build EXIT 0 (4.37 MB total / 1.48 MB gzip,
                    unchanged). D1 smoke on wrangler dev port 8787:
                    admin login OK (102 perms — admin role
                    intentionally excludes audit_logs.view + roles
                    manage per seed ADMIN_EXCLUDE); GET /reports/
                    admissions 200 (5 applications across 11 stages:
                    applied 1, under_review 1, accepted 1, rejected
                    1, enrolled 1, total 5); GET /reports/audit-
                    certificate as admin 403 (correct — admin lacks
                    audit_logs.view, button correctly hidden);
                    superadmin login OK (104 perms); GET /reports/
                    audit-certificate as superadmin 200 (PDF 3481
                    bytes, %PDF-1.7 magic header, content-type
                    application/pdf, content-disposition inline
                    filename="audit-certificate-2026-09-24.pdf").
                    Unchanged: 104-slug RBAC; all backend routes/
                    services/schemas (Phase 11 endpoints untouched);
                    Hyperdrive / postgres dep / seed.ts / legacy-pg
                    migrations remain until Phase 14. No remote D1
                    provisioned; staging/production untouched.
2026-09-24  Phase 7 Option B   Teacher self-service follow-up
                    (README §17 phase plan item 7 Option B). Pre-flight
                    confirmed all backend already existed: /exam-results
                    GET/POST + /:id GET + /:id/{submit,approve,publish}
                    POST (all actor-scoped for teachers via
                    teacherTaughtClassIds); /exams/:id/scores PUT
                    (bulkUpsertExamScores, exam_results.enter);
                    /assessment-scores POST/GET + /assessment-scores/bulk
                    PUT (bulkUpsertAssessmentScores); /teachers/me/
                    students GET (class roster, refuses foreign classIds
                    silently); assertCanEnterForStudent + assertScores
                    Unlocked enforce teacher-class ownership + publication
                    lock server-side. No new backend, no new routes, no
                    schema changes. Frontend changes: (1) NEW pages/
                    exam-results/enter.vue — single page with mode toggle
                    ('ca' continuous assessment | 'exam' exam scores),
                    shared Session/Term/Class filters (class list driven
                    by /teacher-assignments/me so teachers only see their
                    own), CA mode adds Subject (scoped to picked class
                    from same assignment list) + Assessment Type + Max
                    Score; Exam mode adds Exam (filtered by session+class)
                    + Exam Subject (loaded from getExam); roster fetched
                    via /teachers/me/students (perPage 100) and rendered
                    as an editable grid; CA mode pre-loads existing scores
                    via listAssessmentScores(sessionId+termId+subjectId+
                    assessmentTypeId) joined client-side by studentId;
                    Save calls bulkUpsertAssessmentScores or
                    bulkUpsertExamScores (idempotent via onConflictDo
                    Update). (2) pages/teachers/me.vue — added 5-tab nav
                    strip (Overview active | My Subjects→/my-classes |
                    Attendance→/attendance | Results→/exam-results/
                    enter | Timetable→/timetable); Overview keeps the
                    existing dashboard widgets unchanged. (3) pages/
                    exams.vue — removed stub 'Bulk score entry' section
                    (free-form UUID grid with no-op reloadScoreRows)
                    and unused script state (scoreRows, scoreBusy,
                    reloadScoreRows, saveBulkScores); replaced with a
                    single 'Open score entry →' NuxtLink to /exam-
                    results/enter. /my-timetable confirmed unnecessary
                    (/timetable.vue already actor-scopes). Tests: no new
                    tests (page orchestrates existing endpoints already
                    covered by backend tests; no new shared schema).
                    Gates: nuxt typecheck EXIT 0; vitest 495/495 across
                    37 files (Phase 13 baseline preserved); cloudflare-
                    module build EXIT 0 (4.39 MB total / 1.49 MB gzip).
                    D1 smoke (wrangler dev port 8787, teacher@
                    victoriouschildren.school T001 Ada Obi — 1 class
                    Primary 1 English Studies 2026/2027 First Term):
                    /teachers/me 200 + tab-nav text compiled into JS
                    bundle Dj76wVk9.js; /exam-results/enter 200 (mode
                    toggle + filters render); /teacher-assignments/me
                    200 (1 row, classId d3a9e1f3-dba2-4277-8071-22455
                    d310990, subjectId a9213a0b-2264-4ab6-a199-e560c
                    9052ec1); /teachers/me/students?classId 200 (2
                    students Amara STU-001 + David STU-002); PUT /
                    assessment-scores/bulk with score 85 → 409 'Results
                    are locked (publication status: published)' —
                    security-correct: existing publication for Ada's
                    class is in published state, assertScoresUnlocked
                    refuses the write; CSRF enforced (403 without x-csrf-
                    token, passes with sms_csrf cookie value); /exams
                    200 (2776b) with stub removed ('Student UUID'
                    placeholder count 0); /exam-results list 200
                    (publication 437340f6 status=published). RBAC: page
                    permissions enforced client-side via middleware/
                    auth.global.ts (UX guard, README §25 — Nitro server
                    middleware authoritative); API layer returns 401
                    unauthed / 403 lacking perm. Unchanged: 104-slug
                    RBAC; all backend routes/services/schemas;
                    Hyperdrive / postgres dep / seed.ts / legacy-pg
                    migrations remain until Phase 14. No remote D1
                    provisioned; staging/production untouched.
2026-09-24  PG/Neon/Hyperdrive DECOMMISSION. Total removal of every
                    PostgreSQL / Neon / Hyperdrive artefact so the
                    database stack focuses purely on Cloudflare D1.
                    Deleted: app/database/seed.ts (PG seed runner,
                    superseded by seed-d1.ts); app/drizzle.pg.config.ts
                    (PG drizzle config); app/database/migrations/
                    legacy-pg/ (4 SQL + 5 meta files); root PG-era
                    decision records MIGRATION_PLAN.md,
                    ARCHITECTURE_DECISION_RECORD.md,
                    ARCHITECTURE_FEASIBILITY_ASSESSMENT.md,
                    MIGRATION_GAP_REPORT.md (recoverable from git).
                    Edited app/wrangler.toml: removed all 3
                    [[hyperdrive]] blocks (local/staging/production)
                    + the staging Hyperdrive id; rewrote provision-once
                    headers to D1/R2/KV/Queues/Cron only. Edited
                    app/package.json: dropped the `postgres` dependency;
                    removed db:pg:* / db:push / db:studio scripts;
                    repointed db:migrate -> db:d1:migrate and
                    db:seed -> db:d1:seed. Edited app/.env.example +
                    gitignored app/.env: removed DATABASE_URL and
                    STAGING_DATABASE_URL blocks (preserved
                    SESSION_SECRET); no DATABASE_URL is needed — D1
                    is reached via the DB binding. Edited
                    app/nuxt.config.ts: removed the databaseUrl
                    runtimeConfig key + Hyperdrive comments. Cleaned
                    stale PG-fallback prose in server/utils/db.ts,
                    server/plugins/cloudflare.ts (removed the dead
                    DATABASE_URL runtime bridge),
                    database/seed-d1.ts, drizzle.config.ts, schema
                    file headers (enums/core/people/academics/
                    enrollment), seeds/index.ts, and service/utils
                    comments (assignments/events/schedule/resources/
                    storage/gallery-thumbnails/http-errors — kept the
                    defensive SQLSTATE branches). Documentation
                    rewrites: README §§1/6/29/30/31/39/40/45/46/47/
                    48/49/50/52 + this change-log entry;
                    PROJECT_RULES.md; .trae/rules/project_rules.md;
                    docs/DATABASE.md (D1-only); docs/CLOUDFLARE.md
                    (Hyperdrive section removed). NOT touched
                    (per owner decision, separate pass): frontend/
                    Vue+Vite scaffold and app/wrangler.pages.toml
                    (still contains [[hyperdrive]] text but is not
                    loaded by Wrangler — flagged as known-deferred).
                    Gates re-run: npm install, type-check, test,
                    build, wrangler deploy --dry-run, db:d1:migrate +
                    db:d1:seed, cf:dev smoke. ACTION FOR OWNER:
                    rotate the Neon staging password (npg_8bGUASvCfL1H
                    was in the now-deleted .env STAGING_DATABASE_URL
                    line — the Neon db will be decommissioned during
                    the staging cutover, but rotate as a precaution).
                    Staging/production D1 database ids remain
                    placeholders until the Phase 13 staging cutover.
2026-09-24  Staging tier REMOVED + production D1/R2 deploy. Owner
                    decision 2026-09-24: drop the staging tier from the
                    codebase and deploy a single production environment
                    on Cloudflare D1 + R2. Removed: app/wrangler.toml
                    [env.staging] block (D1/R2/KV/Queue/cron) + staging
                    comments; app/package.json deploy:staging script;
                    app/wrangler.pages.toml (legacy Pages config,
                    deleted entirely). Updated staging→production in
                    code comments (server/utils/storage.ts, db.ts,
                    notifications-queue.ts, server/api/v1/report-cards/
                    [id]/pdf.get.ts, drizzle.config.ts, nuxt.config.ts,
                    server/middleware/01.security-headers.ts) and
                    app/.env.example. Rewrote PROJECT_RULES.md staging+
                    production sections to production-only. README
                    updated: §29 environment strategy (LOCAL→PRODUCTION
                    ladder, Staging subsection deleted), §34 quality
                    gates, §39 deployment model + observability +
                    rollback, §41 Phase 13 pending checklist (marked
                    done 2026-09-24), §45 current-status table (Staging
                    row removed), §52 migration status item 6. The
                    dormant sms-staging Cloudflare Worker + sms-staging
                    D1/R2/KV/Queue + Hyperdrive sms-pg-staging + Neon
                    sms_staging PG database are LEFT INTACT and
                    unreferenced per owner revision (decommission
                    commands in the plan doc for a later manual pass).
                    Production provisioning + remote migrate + demo
                    seed + deploy + smoke verify: see plan
                    .trae/documents/remove-staging-and-deploy-production.md
                    (gates run before deploy: type-check, vitest, build).
2026-09-24  Phase 13 PARKED (domain blocked) + Phase 14A school
                    settings/logo. Owner decision: custom domain not yet
                    available, so feature work proceeds with Phase 14
                    while the domain-independent Phase 13 remainder
                    (TLS/WAF/DNS, live KV rate-limiter/revocation
                    re-verification, D1/R2 backups, monitoring/
                    alerting, deploy+rollback drill) is carried into
                    Phase 19 launch prep; production stays live on
                    workers.dev. 14A delivered: (1) new school_logo
                    upload category in server/utils/uploads.ts — 5 MB
                    cap, exact-MIME allowlist image/png|jpeg|webp|gif;
                    SVG deliberately excluded (logo is served inline),
                    existing extension cross-check + magic-byte sniff
                    inherited via readUpload. (2) 3 routes under
                    server/api/v1/school-settings/logo/: POST multipart
                    (school.settings.update; R2 storage-first at
                    school/logo/<uuid>-<name>, repoint school.logo_key,
                    best-effort delete of previous object, rollback of
                    new bytes on metadata failure, audit
                    school_settings.logo.upload); GET (requireUser —
                    branding is public-to-authenticated; inline stream,
                    Cache-Control private max-age=300, 404 when unset/
                    missing); DELETE (school.settings.update; clear key
                    then best-effort delete; audit .logo.remove).
                    Service: setSchoolLogoKey/clearSchoolLogoKey +
                    upsertSettingFields helper; writes invalidate the
                    existing cache:school:settings KV entry. (3) Client
                    services/school-settings.ts: uploadLogo(FormData),
                    removeLogo, logoUrl(?v=). (4) pages/settings.vue:
                    free-text R2-key input replaced with a 128px logo
                    preview + hidden file picker (accept raster,
                    Replace/Upload + Remove buttons, hint/error); logo
                    is now written only through the logo endpoints
                    (generic settings PUT strips logoKey); cache-bust
                    ref seeded at 0 (not Date.now()) to keep SSR/CSR
                    identical — fixed a hydration mismatch the widget
                    initially introduced. (5) Real school logo supplied
                    by owner (vcs logo.jpeg, 1080x956 progressive JPEG)
                    copied to app/database/seed-assets/vcs-logo.jpeg
                    (branding asset, not student data); seed-d1.ts now
                    also seeds local R2 via the getPlatformProxy
                    R2_BUCKET and points school.logo_key at
                    school/logo/vcs-logo.jpeg, skipping when a key is
                    already set so re-seeds preserve UI uploads; the
                    D1-only SETTINGS catalog no longer resets
                    school.logo_key. Production logo is set via the
                    Settings UI (seeder is local-only); on plain nuxt
                    dev (no R2 binding) upload/serve 503/404 as with
                    other R2 routes — use cf:dev. Tests: +7 (5
                    school_logo upload-envelope cases incl. SVG/non-
                    image/5 MB/extension rejection; 2 logo-pointer
                    service cases) — suite 502/502 across 37 files;
                    type-check EXIT 0; cloudflare-module build EXIT 0
                    (4.4 MB / 1.49 MB gzip). wrangler dev D1+R2 smoke
                    (admin): anonymous GET 401; admin login 200;
                    /my/school-settings logoKey set; GET logo 200
                    image/jpeg inline, exact 1080x956 bytes (md5 match);
                    student GET 200 / student POST 403 / POST without
                    CSRF 403 / SVG 422 / EXE-renamed-.png 422 via
                    magic-byte sniff / upload-with-CSRF 200 repoint +
                    served-bytes md5 match / DELETE 200 key cleared /
                    subsequent GET 404. Browser: /settings logo widget
                    renders the seeded logo (naturalWidth 1080,
                    complete, 200 image/jpeg). Known/pre-existing: a
                    generic "Hydration completed but contains
                    mismatches" console warning fires on ALL
                    authenticated pages (/users, /announcements,
                    /settings) due to the client-only auth guard vs SSR
                    — not introduced here; candidate for later
                    hardening. docs/API.md Phase 14A section added;
                    README §41/§46/§47 + this entry updated. No
                    migration, no new permission slugs, no remote/prod
                    action taken.
2026-09-24  Phase 14B staff documents module. Built a staff document
                    library (R2-backed, authorized streaming, no public
                    bucket URLs) modeled on the existing resources +
                    gallery modules. (1) New `documents` table
                    (database/schema/documents.ts + enums
                    documentVisibilityEnum in enums.ts) following the
                    v2 spec polymorphic owner_type/owner_id design:
                    id, owner_type, owner_id, object_key, file_name,
                    mime_type, size_bytes, title, description, category,
                    visibility (CHECK IN staff|admin), created_by_id
                    (FK users, set null), created_at, updated_at;
                    indexes on owner, visibility, category. Migration
                    0001_documents.sql applied locally (no remote
                    action). (2) Permissions documents.view +
                    documents.manage added to catalog; admin gets both
                    (ALL-minus-exclude), teacher gets documents.view
                    only, student/parent get none. (3) New
                    school_document upload category (uploads.ts):
                    25 MB cap, full document MIME range (pdf, office,
                    text, raster) inheriting existing extension
                    cross-check + Phase 12 magic-byte sniff. (4) Shared
                    schemas (documents.ts) + types (Document /
                    DocumentListItem / DocumentAccess). (5) Service
                    documents.ts: listDocuments (visibility-scoped:
                    admins see all, teachers see visibility=staff only,
                    admin-only filtered from non-admin lists),
                    getDocumentForActor (404 not 403 for admin-only to
                    avoid leaking existence), createDocument /
                    updateDocument / deleteDocument all admin-gated
                    (403 otherwise), delete returns objectKey for the
                    route to purge R2. (6) 6 routes under
                    server/api/v1/documents/: index.get (list,
                    documents.view), index.post (multipart upload,
                    documents.manage, storage-first to documents/<owner
                    Type>/<ownerId|school>/<uuid>-<name>, rollback on
                    metadata failure, audit document.upload), [id].get
                    (metadata), [id]/download.get (authorized
                    attachment stream), [id].put (partial metadata
                    update, immutable bytes, audit document.update),
                    [id].delete (assertR2Available, delete row + purge
                    R2, audit document.delete). (7) Client
                    services/documents.ts + pages/documents.vue (list
                    with search + visibility filter, upload modal, edit
                    metadata modal, delete confirm, download link, R2
                    notice, BaseModal reuse); dashboard Documents card
                    in the Teaching section of pages/index.vue
                    (documents.view gated). (8) Tests: +4
                    school_document upload-envelope cases (accept
                    pdf/office/image/text, reject exe MIME, >25 MB,
                    extension mismatch) in uploads.test.ts; +13
                    documents service tests (visibility list mapping,
                    admin no-visibility-constraint, teacher staff
                    constraint, admin reads admin-only, teacher 404 on
                    admin-only, 404 missing; create/update/delete
                    admin-gating, 404 update missing, updatedAt bump)
                    in server/services/__tests__/documents.test.ts.
                    Suite 519/519 across 38 files; type-check EXIT 0;
                    cloudflare-module build EXIT 0 (4.45 MB / 1.51 MB
                    gzip). wrangler dev D1+R2 smoke (admin + teacher +
                    student): list empty; upload pdf 201; GET metadata;
                    download 200 bytes md5 match; PUT title+visibility
                    200 + updatedAt bumped; teacher list excludes
                    admin-only doc (empty) / GET admin-only 404 /
                    download 200 once visibility=staff / POST 403 /
                    DELETE 403; student list+download 403; admin DELETE
                    200 ok then list empty + GET 404; exe-renamed-.pdf
                    POST 422 via magic-byte sniff; no-CSRF POST 403;
                    JSON POST 422. Re-seed required to add the new
                    permission rows to an existing local DB. Browser:
                    /documents renders heading, Upload button, modal
                    with Title/Description/Category/Visibility/file
                    fields, empty-state; only the pre-existing global
                    hydration warning (all authenticated pages) in
                    console. docs/API.md Phase 14B section added;
                    README §41/§46/§47 + this entry updated. No
                    production/remote deploy; no commit.
2026-09-24  Phase 14C inventory ledger (books/equipment stock catalog).
                    Owner-confirmed scope: stock ledger only (no
                    loans/check-out), bulk quantities. Pure D1 — no R2
                    and no file upload. (1) New enums in
                    database/schema/enums.ts: inventoryItemTypeEnum
                    (book|equipment), inventoryConditionEnum
                    (new|good|fair|poor|damaged), inventoryStatusEnum
                    (active|retired). New table inventory_items
                    (database/schema/inventory.ts; registered in the
                    schema barrel): id, name, item_type, category,
                    identifier, quantity, available_quantity, location,
                    condition, status, notes, created_by_id FK users
                    set null, created_at, updated_at; CHECK constraints
                    for the three enums; UNIQUE (item_type, identifier)
                    so an ISBN/asset tag maps to one row per type
                    (NULL identifiers never collide); indexes on
                    item_type/category/status. Migration
                    0002_inventory.sql applied locally (6 commands; no
                    remote action). (2) Permissions inventory.view +
                    inventory.manage added to catalog; admin gets both
                    via ALL-minus-exclude, teacher granted
                    inventory.view only, student/parent none.
                    (3) Shared schemas/inventory.ts: create/update/list
                    zod schemas — quantity int >=1, availableQuantity
                    int 0..quantity (refine; defaults to quantity when
                    omitted), enum checks, blank optional text
                    normalized to null, numeric strings coerced;
                    InventoryItem/ListItem types in shared/types.
                    (4) Service server/services/inventory.ts:
                    paginated listInventoryItems (filters
                    itemType/category/status/condition + search over
                    name/identifier/category; order by type then name),
                    getInventoryItem (404 unknown), createInventoryItem
                    (defaults available=quantity; UNIQUE violation →
                    422 field error on identifier), updateInventoryItem
                    (merges partial quantity/available against the
                    existing row then enforces 0<=available<=quantity,
                    bumps updatedAt), deleteInventoryItem (404 unknown),
                    plus a pure applyStockDelta helper for future
                    write-off/restock increments. (5) 5 JSON routes
                    under server/api/v1/inventory/: index.get
                    (inventory.view, paginated), index.post
                    (inventory.manage, 201, audit inventory.create),
                    [id].get, [id].put (audit inventory.update),
                    [id].delete (audit inventory.delete); standard
                    CSRF double-submit; malformed UUID 422, unknown id
                    404. (6) Client services/inventory.ts +
                    pages/inventory.vue (responsive ledger table:
                    search + type/condition/status filters,
                    Prev/Next pagination with total count, add/edit
                    BaseModal with all fields incl. client-side
                    invariant guard, delete confirm, and
                    in/low/out-of-stock + retired badges); dashboard
                    "Inventory" section card gated on inventory.view.
                    (7) Tests +26: 13 shared zod contract tests
                    (defaults, blank→null, numeric coercion,
                    quantity/available/enum rejection, partial update,
                    list filters) and 13 service tests (pagination
                    mapping, 404, available defaults to quantity, UNIQUE
                    →422, partial-update invariant both directions,
                    update/delete 404, applyStockDelta arithmetic +
                    rejects) — suite 545/545 across 40 files;
                    type-check EXIT 0; cloudflare-module build EXIT 0
                    (4.5 MB / 1.53 MB gzip). Re-seeded local DB to add
                    the new permission rows (required on pre-14C DBs).
                    wrangler dev D1 smoke (admin/teacher/student): list
                    empty paginated; create book 201 with uploader name;
                    get; equipment create defaults available=quantity;
                    PUT available>qty 422 field message; partial
                    status=retired 200; duplicate same-type identifier
                    422 identifier; qty0/bad enum/available>qty all
                    422; same identifier other type 201; itemType and
                    status filters correct; malformed id 422 vs
                    well-formed unknown 404; teacher list 200 but
                    POST/PUT 403; student list 403; no-CSRF POST 403;
                    admin DELETE 200 then total 0. Browser: /inventory
                    renders heading, Add button, filters, all table
                    headers; add→row appears→delete→empty state returns;
                    only the pre-existing global hydration warning in
                    console. docs/API.md Phase 14C section added;
                    README §41/§46/§47 + this entry updated. Loans /
                    student check-out deferred to a later increment.
                    No production/remote deploy; no commit.
2026-09-25  Phase 14D expanded financial reports (per fee purpose, per
                    class, per term) — FINAL increment of Phase 14;
                    read-only analytics, no migration, no new
                    permissions, pure D1. (1) Shared types in
                    shared/types/index.ts "Expanded financial reports"
                    block: FinanceFeePurposeRow, FinanceByClassRow,
                    FinanceByTermRow + FinanceReportBase
                    ({ sessionId, termId, classId } echo + totals
                    { billed, collected, outstanding, invoiceCount })
                    and the three report wrappers; all money INTEGER
                    kobo. (2) shared/schemas/reports.ts:
                    financeFeePurposeReportQuerySchema (sessionId/
                    termId/classId), financeByClassReportQuerySchema
                    (sessionId/termId), financeByTermReportQuerySchema
                    (sessionId/classId) — optional UUIDs, unknown keys
                    stripped. (3) New server/services/finance-reports.ts
                    with pure, unit-tested reducers:
                    allocateAcrossLines (largest-remainder allocation
                    of an invoice-level amount across lines weighted by
                    lineTotal — exact to the kobo, allocations always
                    sum to amountPaid), aggregateFeePurposes (purpose =
                    COALESCE(fee_items.name, invoice_items.description);
                    billed gross of line charges, collected allocated,
                    outstanding = billed-collected per line, distinct
                    invoice count, sorted billed desc),
                    resolveStudentSessionClass (deterministic single
                    class per student+session), aggregateByClass
                    (active enrollment of the invoice's own session;
                    Unassigned bucket sorted last; distinct student
                    count; invoice totals incl. discount/tax),
                    aggregateByTerm (Unassigned term bucket; assigned
                    terms sorted by start date then sequence). DB layer
                    fetches scoped invoices (status IN issued/
                    partially_paid/paid, correlated active-enrollment
                    subquery for classId), invoice lines LEFT JOIN fee
                    items, active enrollments, class and term metadata.
                    Access: reuses getFinanceActor and asserts isStaff
                    so parents (who hold invoices.view for their own
                    children) get 403 on school-wide aggregates.
                    (4) 3 routes under server/api/v1/reports/finance/:
                    fee-purposes.get, by-class.get, by-term.get — JSON
                    requires invoices.view (service then enforces
                    staff); format=csv|xlsx additionally requires
                    finance.export; bad format 422; spreadsheet money
                    columns are 2-dp naira strings with (NGN) headers
                    (koboToNaira), JSON stays kobo integers; standard
                    sendCsv/sendWorkbook; filenames finance-by-*.
                    (5) Client: financeReportsApi (feePurposes/
                    byClass/byTerm) added to services/reports.ts;
                    downloadCsv gained an optional 4th format param
                    ('csv'|'xlsx', backward compatible). (6) /reports
                    page gains a staff-only "Financial reports"
                    section (gated on invoices.create /
                    fees.manage_structure / payments.record /
                    finance.export): shared session/term/class filter
                    bar (term depends on session and applies to
                    purpose+class, class applies to purpose+term),
                    three tables with totals rows, per-table
                    CSV/XLSX buttons, ₦ formatting via formatMoney;
                    teachers keep reports.view but never see the
                    section. (7) Tests +25: 5 shared schema contract
                    tests and 20 reducer tests (exact/indivisible/
                    over-payment allocation, per-purpose balancing,
                    cross-invoice merging, billing order, no-line
                    invoices, class grouping + duplicate-enrollment
                    determinism + cross-session isolation, term
                    chronology, Unassigned buckets, distinct counts,
                    empty scope) — suite 570/570 across 41 files;
                    type-check EXIT 0; cloudflare-module build EXIT 0
                    (4.54 MB / 1.54 MB gzip). wrangler dev D1 smoke
                    (admin): seeded ₦57,500 invoice / ₦30,000 paid
                    allocates 2,608,696 + 260,869 + 130,435 kobo
                    (exact sum) across Tuition/Books/Activity Fee;
                    by-class → Primary 1; by-term → First Term; CSV
                    rows render 57500.00/30000.00/27500.00; XLSX valid
                    Office 2007+ file; format=pdf 422; unknown-session
                    UUID → zeroed empty report; malformed UUID 422;
                    parent JSON 403 (staff actor) and CSV 403
                    (finance.export); teacher 403 at permission gate;
                    anonymous 401. Browser: admin /reports shows the
                    three tables with naira amounts, totals and
                    export buttons, session filter reloads; teacher
                    view hides the entire section; only the
                    pre-existing global hydration warning in console.
                    docs/API.md Phase 14D section added; README
                    §41/§46/§47 + this entry updated; Phase 14 marked
                    COMPLETE. No production/remote deploy; no commit.
2026-09-25  Phase 15 payments — Paystack + QR codes, COMPLETE in three
                    increments; no migration (payments table already
                    carried provider_reference / unique idempotency_key
                    / webhook_payload), no new permissions. 15A Paystack
                    end-to-end (hosted redirect, owner-approved over
                    inline JS): runtimeConfig plumbing with per-request
                    injection of PAYSTACK_SECRET_KEY
                    (nuxt.config.ts empty default + cloudflare.ts
                    plugin; .env.example documented); server/utils/
                    paystack/{client,signature,reference,decision}.ts —
                    typed fetch client (502 gateway errors, secrets
                    never logged), Web Crypto HMAC-SHA512 hex webhook
                    signature with timing-safe compare, VCS-{invoice}-
                    {hex} reference generator, pure decideVerification
                    state machine; server/services/paystack.ts
                    orchestration (parent-child scope, payable-status +
                    amount ≤ balance validation, initialize-before-
                    insert ordering, extracted finance.ts
                    applyPaymentVerification batch shared by staff
                    verify and gateway verify with nullable
                    verifiedById); routes payments/paystack/{config.
                    get,initialize.post,verify.post,webhook.post} —
                    webhook unauthenticated (signature is its guard;
                    CSRF middleware only fires with a session cookie),
                    fail-closed 403/409, charge.success only, always-200
                    after valid signature, unknown refs and replays
                    no-op; pages/payments/callback.vue verify flow;
                    billing.vue Pay Online section (partial ≥ ₦50 up to
                    balance) hidden when config reports disabled.
                    15B branded PDF receipts: server/utils/pdf/receipt.ts
                    pure renderer (settings-branded header, item table,
                    totals, bank block only when configured, ASCII-safe
                    NGN money — ₦ not encodable by standard PDF fonts);
                    server/services/receipts.ts lazy ensureReceiptPdf
                    (R2 receipts/{receiptNumber}.pdf + object_key
                    persist) reusing actor-scoped finance reads; GET
                    /payments/{id}/receipt/download (receipts.view,
                    audited); download links on /billing drawer and
                    staff /finance/invoices. 15C QR codes: qrcode
                    package via the pure-JS lib/browser.js entry (no
                    fs/canvas/pngjs in Workers) with ambient types in
                    shared/types/qrcode-browser.d.ts (server/types would
                    be invisible to the app tsconfig project);
                    server/utils/qr/{payload,render}.ts — office/invoice
                    bank-transfer payloads (plain-text, null when bank
                    unconfigured), receipt authenticity payload, SVG
                    string renderer + module matrix; routes GET
                    /finance/office-qr.svg (payments.view, 300s cache),
                    GET /finance/bank-details (payments.view JSON),
                    GET /invoices/{id}/qr.svg (parent-scoped, no-store);
                    billing.vue bank-transfer card + office QR and
                    per-invoice QR in the payable drawer (fallback path
                    when Paystack disabled); staff invoice drawer QR;
                    receipt PDF embeds the QR as vector rectangles.
                    Tests 604 → 614 across 46 files (signature vectors,
                    reference/decision branches, receipt renderer 19,
                    QR payload/SVG/matrix 10); type-check EXIT 0;
                    cloudflare-module build EXIT 0 (4.62 MB / 1.57 MB
                    gzip). wrangler dev D1 smoke: no-key config
                    {enabled:false} + initialize 409; fake-key
                    initialize 502 "Invalid key"; webhook bad signature
                    403 / valid + unknown ref 200 / non-charge.success
                    acked; parent receipt download PDF with branding,
                    bank block and QR caption; second download
                    byte-identical from R2; object_key persisted; office
                    + invoice QR SVGs 200 with correct cache headers;
                    bank-details JSON 200; all unauthenticated 401.
                    docs/API.md Phase 15 section added; docs/SECURITY.md
                    payment-gateway notes; docs/CLOUDFLARE.md
                    PAYSTACK_SECRET_KEY + webhook ops; README §41/§46/
                    §47 + this entry updated. Refunds stay manual
                    (out of scope); a real-transaction smoke needs the
                    owner's Paystack test keys. No production/remote
                    deploy; no commit.
2026-09-27  Phase 16 dedicated role portals — COMPLETE in four
                    increments per the owner-approved plan
                    (.trae/documents/phase16_role_portals_plan.md).
                    16A student portal: GET /api/v1/students/me/
                    {dashboard,enrollments} (student-only, own-scope);
                    login redirect by primary role (student/parent/
                    teacher → /portal/* homes; staff/admin keep the
                    dashboard); layouts/portal.vue with role-filtered
                    nav; pages/portal/student/{index,resources,
                    enrollment}.vue (enrollment VIEW-ONLY per owner).
                    16B parent portal: GET /api/v1/parents/me/overview
                    (children with balances/fee-status) + /parents/me/
                    teachers (per-child class teachers); pages/portal/
                    parent/{index,children,teachers}.vue; ward switching
                    via ?studentId= validated against guardianship.
                    16C teacher portal: pages/portal/teacher/{index,
                    attendance,performance}.vue reusing existing
                    attendance + exam-result endpoints with
                    resolveActorProfile teacher scoping.
                    16D teacher tools: multi-subject CSV bulk score
                    entry — dependency-free RFC4180 parser in shared/
                    utils/csv.ts (client-side parse, server-side
                    per-row validation), POST /api/v1/exam-results/
                    {bulk-preview,bulk} (exam_results.enter; reuse of
                    canonical enter-path authorization — admins bypass,
                    teachers need class-level + per-subject/section
                    assignment; publication lock; grading scale; upsert
                    on (exam_subject_id, student_id) via one chunked D1
                    batch; per-row errors instead of whole-file 400;
                    duplicate key registered only for committable
                    rows); /portal/teacher/scores.vue with template
                    download, preview table, commit. Lesson notes:
                    migration 0003_lesson_notes.sql (lesson_notes +
                    lesson_note_files, teacher-owned), schema +
                    service + 9 routes (CRUD, attachment upload/
                    download/delete with R2 lesson-notes/ prefix,
                    25 MB cap, authorized streaming downloads — never
                    r2.dev), lesson_notes.{view,manage} permissions
                    added to the seed catalog; teachers own-scope,
                    admins read/manage-all (cannot author), other
                    staff/parents 403 or 404-out-of-scope;
                    /portal/teacher/lesson-notes.vue editor with
                    filters + attachments. Tests 614 → 671 across 53
                    files (CSV parser 12, exam-results-bulk 8,
                    lesson-notes scoping 8, portal endpoints); 
                    type-check EXIT 0; cloudflare-module build EXIT 0.
                    wrangler dev D1 smoke: student/parent/teacher login
                    redirects, portal pages render, enrollment view-
                    only, bulk CSV preview errors (over-max, unknown
                    admission, unassigned subject 403) + admin
                    multi-subject commit (committed:2, idempotent
                    re-commit, upsert proven in D1 ENG 8800/A BSC
                    7100/A), duplicate row flagged; lesson notes full
                    CRUD + attachment upload/download (parent download
                    403) + delete + list + 404 after delete. Smoke exam
                    closed. docs/API.md Phase 16 section; docs/
                    SECURITY.md portal scoping + attachment authz;
                    docs/CLOUDFLARE.md lesson-notes/ prefix; README
                    §41/§46/§47 + this entry updated. Known limits:
                    grade submission reuses existing exam-result
                    endpoints (no new grading flow); no commit; no
                    production deploy.
2026-09-28  Phase 17 Communication channels — COMPLETE in five
                    increments (17A–17E). 17A: Resend email client
                    (retry once on 5xx, never logs API key), four
                    HTML/text templates (announcement, fee reminder,
                    result published, payment receipt),
                    `email.send` queue kind, `notification_deliveries`
                    table (migration 0004), announcement publish
                    enqueues fan-out. 17B: per-user
                    `user_notification_preferences` (5 booleans all
                    default true), `newsletter_subscriptions` table;
                    `GET/PATCH /me/notification-preferences`, public
                    `POST /newsletter/{subscribe,unsubscribe}`
                    (rate-limited 5/5min), admin
                    `GET /admin/newsletter-subscriptions`
                    (`newsletter.view`); `newsletter.view` +
                    `newsletter.manage` permissions seeded. 17C:
                    `result.published` + `payment.verified` queue
                    kinds; `dispatchResultPublished` (parents of
                    students in the class), `dispatchPaymentVerified`
                    (parents of the student), `dispatchFeeReminders`
                    (daily cron `send-fee-reminders` with EDGE_KV
                    once-per-day gate, consolidated per-parent
                    overdue-invoice email + in-app row). 17D: Termii
                    SMS client (api_key in body, retry on 5xx), three
                    ≤160-char templates, `sms.send` queue kind; SMS
                    fan-out wired into announcement/fee/result
                    triggers — gated on `urgent_sms` pref +
                    `users.phone`. 17E: cf:dev smoke verified all
                    four triggers live (5 announcement in-app rows, 5
                    failed email + 1 failed SMS deliveries with fake
                    keys, 1 result-published parent, 1 fee-reminder
                    parent, KV gate blocked second run). Two bugs
                    found by live smoke and fixed: (1) queue producer
                    double-wrapped messages
                    (`queue.send({ body: message })` →
                    `queue.send(message)`) — present since Phase 12,
                    never exercised before because plain `nuxt dev`
                    uses the inline fallback; (2) raw
                    `INSERT INTO notifications … SELECT` omitted `id`
                    and `created_at` (NOT NULL, Drizzle `$defaultFn`
                    does not run on raw SQL) → added SQL-generated
                    UUID v4 + bound timestamp. No digest per owner
                    decision. 730 tests, type-check, build all pass.
                    README §41/§46/§47 + this entry; docs/API +
                    SECURITY + CLOUDFLARE + .env.example updated. No
                    commit; no production deploy.
2026-10-06  Phase 18 Public website — COMPLETE in four increments.
                    18A: routing move (public site owns /, dashboard
                    → /dashboard, staff pages → /manage/*), public API
                    group /api/v1/public/{school-settings,logo,stats},
                    KV/CDN cache headers, public rate-limit scopes,
                    full homepage per UI brief §6 with live SSR stats.
                    18B: /news(+detail), /events, /gallery(+lightbox),
                    /academics, /about, /fees — published/audience-all
                    SQL + mapper double-gates; gallery images streamed
                    through published-album gate with lazy thumbnails.
                    18C: /admissions (4-step application wizard +
                    status checker), /contact (form + FAQ + conditional
                    map), staff contact inbox (/manage/contact-
                    messages, permission contact_messages.view,
                    migration 0005 contact_messages), honeypots +
                    number-only/status-label-only responses + generic
                    404 gates. 18D: /results/checker anonymous result
                    check (published result-publication gate, surname
                    match, reused authenticated score core, generic
                    404), robots.txt, dynamic /sitemap.xml (static +
                    published news/album URLs), branded SVG favicon +
                    ico fallback, app-wide branded error.vue,
                    reduced-motion hardening, end-to-end public-
                    endpoint privacy review. Portal self-service
                    results page relocated /results → /my-results so
                    the public /results/checker owns the path; fixed
                    public component resolution (components/public/*
                    need the Public name prefix — wizard/checkers/
                    cards/FAQ/lightbox now render). SSR data loaders
                    thread the explicit request event from the public
                    composables into the services (new databaseFor
                    helper): ambient request context was not reliable
                    across the SSR dynamic-import boundary, which had
                    intermittently SSR'd empty/loading states. Gates
                    pass; cf:dev smoke in 18D. No commit; no
                    production deploy.
```

## 52. v2.0 D1 spec package (2026-09-21)

The v2.0 spec package is the **authoritative** directive for the
D1 migration. It supersedes earlier PostgreSQL-retention statements in
this README and in `PROJECT_RULES.md` per the project owner's
2026-09-21 decision (see §51 change log). The package lives under
version control at:

-   [docs/spec/v2/README.md](file:///Users/mac/Documents/School_Management_System/docs/spec/v2/README.md) — master rules
-   [docs/spec/v2/01_PRD.md](file:///Users/mac/Documents/School_Management_System/docs/spec/v2/01_PRD.md) — product requirements
-   [docs/spec/v2/02_TRD.md](file:///Users/mac/Documents/School_Management_System/docs/spec/v2/02_TRD.md) — technical architecture
-   [docs/spec/v2/03_UI_UX_DESIGN_BRIEF.md](file:///Users/mac/Documents/School_Management_System/docs/spec/v2/03_UI_UX_DESIGN_BRIEF.md) — visual/interaction requirements
-   [docs/spec/v2/04_APPFLOW.md](file:///Users/mac/Documents/School_Management_System/docs/spec/v2/04_APPFLOW.md) — workflows
-   [docs/spec/v2/05_BACKEND_SCHEMA.md](file:///Users/mac/Documents/School_Management_System/docs/spec/v2/05_BACKEND_SCHEMA.md) — D1 schema
-   [docs/spec/v2/06_IMPLEMENTATION_PLAN.md](file:///Users/mac/Documents/School_Management_System/docs/spec/v2/06_IMPLEMENTATION_PLAN.md) — implementation/migration
-   [docs/spec/v2/07_MIGRATION_GAP_REPORT_TEMPLATE.md](file:///Users/mac/Documents/School_Management_System/docs/spec/v2/07_MIGRATION_GAP_REPORT_TEMPLATE.md) — first-repository-inspection template
-   [docs/spec/v2/TRAE_STRICT_COMPLIANCE_PROMPT.md](file:///Users/mac/Documents/School_Management_System/docs/spec/v2/TRAE_STRICT_COMPLIANCE_PROMPT.md) — TRAE operating contract

Authority order (per package README §4): explicit project-owner
decision → this README → PRD → TRD → UI/UX → AppFlow → Backend Schema
→ Implementation Plan.

Phase 0 deliverable: the MIGRATION_GAP_REPORT.md at repo root was the
first-repository-inspection template (approved 2026-09-21); it was
deleted 2026-09-24 as part of the PostgreSQL/Neon/Hyperdrive
decommission (recoverable from git history).

### Migration status

-   **PostgreSQL/Neon/Hyperdrive decommissioned 2026-09-24; D1 is the
    sole database engine.** The `postgres` npm dependency, all
    `[[hyperdrive]]` blocks, the PG seed runner, the PG drizzle config,
    and the `legacy-pg/` migration tree are gone. No `DATABASE_URL` or
    `STAGING_DATABASE_URL` is read anywhere.
-   Money = INTEGER kobo (₦150,000 = 15,000,000); scores/weights/
    boundaries = INTEGER fixed-point ×100; timestamps TEXT ISO-8601
    UTC; dates `YYYY-MM-DD`; times `HH:MM:SS`; IDs TEXT app-generated
    UUIDs; enums TEXT + CHECK.
-   Existing 5-table RBAC (multi-role, 104 permission slugs) is kept
    (no flattening to `users.role`).
-   Sessions stay stateless signed cookies + KV revocation (no D1
    sessions table).
-   Drizzle generates SQLite DDL; `wrangler d1 migrations` is the
    single applier/tracker.

### Migration phases (historical — from the deleted MIGRATION_GAP_REPORT §16)

1.  Architecture reset (D1 binding declared) — ✅ COMPLETE.
2.  Schema rewrite (52 PG tables → SQLite DDL; 16 pgEnums → TEXT +
    CHECK; 201 PG-specific call sites adapted) — ✅ COMPLETE.
3.  Query dialect migration (40 `ilike` → `LIKE`; 17 interactive
    transactions → D1 batch; ~20 PG raw-SQL fragments rewritten) —
    ✅ COMPLETE.
4.  Paystack net-new (init + webhook + verify + ledger) — deferred to
    SMS Phase 15.
5.  Public website net-new — deferred to SMS Phase 18.
6.  D1 production acceptance → PG decommission — PG decommission DONE
    2026-09-24 (D1 is the sole database engine). Staging tier removed
    from the codebase 2026-09-24; D1 production acceptance (provisioning
    + remote migrate + seed + smoke) completed 2026-09-24. The dormant
    `sms-staging` Worker + Neon `sms_staging` PG are left intact but
    unreferenced.
7.  Production cutover — DNS/TLS/WAF on the real domain remains part
    of SMS Phase 19 launch.

Each phase followed: `Inspect → Plan → Implement → Test → Review →
Document → Commit`. The destructive Hyperdrive removal and PG schema
deletion were authorized by the project owner on 2026-09-24.

### Phase 20 — Security & document lifecycle  (2026-12-11 ✅)

Implements the two largest requirements-document pillars that were still
absent/partial: the **Security & Safety gate module** (§5.5 / §6.3 / §6.4 /
§19) and the **document lifecycle** (§7). This phase **supersedes** the
earlier product-boundary statement that only five roles exist — RBAC now
seeds **eight** roles: `super_admin`, `admin`, `owner`, `accountant`,
`security`, `teacher`, `student`, `parent`.

**Security & Safety (new)**
- Tables: `staff_gate_logs`, `pickup_authorizations`, `student_gate_logs`,
  `visitor_logs`, `incident_reports`, `emergency_alerts`,
  `emergency_headcounts` (migration `0006_security_safety.sql`).
- Services: `server/services/security.ts` — staff attendance with a pure
  lateness helper, student drop-off/pick-up that refuses release without an
  approved in-window pick-up person (one-time authorisations auto-revoke),
  visitor register, incident log, emergency alerts + teacher head-counts,
  live campus presence and today's overview.
- API under `/api/v1/security/*`: overview, campus, staff-gate,
  student-gate, pickup-authorizations (list/create/update/review/photo),
  visitors (list/check-in/checkout), incidents (list/report/update/photo),
  emergency (list/trigger/resolve/headcount).
- UI: `/security` console (gate, pick-up, visitors, incidents, emergency,
  live on-campus tabs), `/security/report` for teachers, and
  `/portal/parent/pickup` for parents to register pick-up persons.
- Permissions: `security.view`, `security.gate.manage`,
  `security.student_gate.manage`, `security.pickup.manage`,
  `security.pickup.request`, `security.visitors.manage`,
  `security.incidents.report`, `security.incidents.manage`,
  `security.emergency.manage`, `security.emergency.respond`.
- Role scoping: Security sees gate/safety only; Accountant is finance-only;
  Owner is read-only oversight + approvals; parents see only their own
  children; teachers see only incidents they reported and confirm
  head-counts for their own classes.

**Document lifecycle (§7 upgrade)**
- `documents` gains `confidentiality_level` (public / internal / restricted
  / confidential), `status` (draft → submitted → under_review → approved /
  rejected → published → archived / expired), `version`,
  `replaces_document_id`, approval trail (`approved_by_id`, `approved_at`,
  `rejection_reason`) and `expires_at` (migration
  `0007_document_workflow.sql`; existing rows default to internal/approved).
- Services/API: submit, approve/publish (restricted/confidential require a
  second person), reject with reason, archive, and upload-as-new-version
  (previous file retained). Reader filter keeps legacy `visibility='admin'`
  rows invisible to non-admins.
- UI: `/documents` now shows status, confidentiality, version and provides
  Submit / Approve / Publish / Reject / Archive / New-version actions.

**Verification (2026-12-11)**
- `npm run type-check` exit 0; `npm run test` **803/803** across 66 files;
  `npm run build:worker` exit 0; both migrations applied cleanly to local
  D1 and the new tables/columns verified via `sqlite_master`.
- No production migration, commit or deploy was performed in this phase.

### Phase 21 — Finance approvals (maker-checker)  (2026-12-11 ✅)

Implements the finance control requirements that were still partial:
**maker-checker on large refunds/adjustments** (§5.4 / §19.5) and
**owner approval of fee-structure changes** (§5.1 / §6.5), using migration
`0008_finance_approvals.sql`.

**Fee-structure owner approval (§6.5)**
- `fee_structures` gains `approval_status` (`draft` / `pending` /
  `approved` / `rejected`), `approved_by_id`, `approved_at`,
  `rejection_reason` and `submitted_at`. Existing rows are grandfathered as
  `approved`.
- Admin/accountant creates and edits (including fee-item add/update/delete)
  now mark the structure `pending`; only users holding `fees.approve`
  (Owner + Super Admin) can approve or reject. `ADMIN_EXCLUDE` keeps
  `fees.approve` off the plain Admin role so the owner remains the checker.
- Invoices can only be generated from `approved` structures; families only
  see approved structures. Routes: `POST /fee-structures/{id}/approve` and
  `POST /fee-structures/{id}/reject`.
- UI `/finance/fees` shows the approval badge, rejection reason and
  Approve/Reject actions, and tells the maker when a save was submitted for
  owner approval.

**Maker-checker refunds and invoice adjustments (§5.4 / §19.5)**
- New `finance_approval_requests` table records type
  (`payment_refund` / `invoice_adjustment`), amount, reason, requester,
  decision, notes and `applied_at`.
- Refunds and write-off adjustments at or below ₦50,000
  (`DUAL_APPROVAL_THRESHOLD_KOBO`) apply immediately for finance staff.
  Above the threshold a maker without `payments.approve` queues a pending
  request (HTTP 202) instead of writing the refund; nothing changes until a
  different user with `payments.approve` approves it. Self-approval is
  refused, and approval re-validates the payment/invoice before applying.
- API: `POST /payments/{id}/refund` (union result), `POST
  /invoices/{id}/adjustments`, and `/finance/approval-requests`
  (list/get/approve/reject).
- UI `/finance/invoices` adds an **Adjust** action (write-off with reason)
  and reports queued refunds/adjustments in the detail drawer.

**Verification (2026-12-11)**
- `npm run type-check` exit 0; `npm run test` **816/816** across 67 files
  (new `finance-approvals.test.ts` covers the threshold boundary and
  kobo-exact write-off math, and the RBAC catalog locks owner-only fee
  approval); `npm run build` exit 0; migration
  `0008_finance_approvals.sql` applied cleanly to local D1 (12 statements).
- No production migration, commit or deploy was performed in this phase.

### Phase 22 — Scholarships, sibling discounts, instalments & report-card hold  (2026-12-11 ✅)

Implements the remaining fee-policy requirements that were still partial:
**scholarships & discounts** (§5.4 / §16.1), **automatic sibling
discounts**, **instalment plans** (§5.4 / §19), and the
**hold-report-cards-for-unpaid-fees policy** (§19.5), using migration
`0009_fee_discounts_instalments.sql`.

**Scholarships & student discounts (§16.1)**
- New `student_discounts` table: per-student, per-session grant with a
  `type` (`scholarship` / `sibling` / `staff` / `other`), name, and either a
  fixed `amount_kobo` or a percentage in `percent_basis_points` (never
  both), plus `is_active`, reason and audit fields.
- Active grants are resolved automatically at invoice generation and applied
  to the invoice `discount`; each applied line is recorded in the new
  `invoice_discount_applications` table for a full audit trail. The total
  discount (manual + automatic) is hard-capped at the subtotal with
  kobo-exact truncation of the final line.
- API under `/finance/discounts` (list/create/update/delete) gated by the
  new `fees.discounts.manage` permission (Owner, Admin, Accountant). UI:
  new `/finance/discounts` page + Finance nav entry.

**Automatic sibling discount (§16.1)**
- New school setting `fees.sibling_discount_percent` (default 0 = off).
- At invoice time the service counts other students who share a parent
  (`student_parents`) **and** are actively enrolled in the same session.
  When ≥1 sibling is found and the percent > 0, a `sibling` discount line
  is added automatically. Setting it to 0 disables the behaviour entirely.

**Instalment plans (§5.4 / §19)**
- New `invoice_instalments` table splits an invoice total into dated
  collection lines (unique per invoice+sequence). `splitInstalments` divides
  evenly and puts the rounding remainder on the last instalment so the rows
  sum exactly to the total.
- `POST /invoices/{id}/instalments` (permission `invoices.instalments.manage`)
  generates a plan from `count`, `first_due_date` and `interval_days`.
  Re-planning is refused once payments exist; plans can't be set on paid/void
  or zero-total invoices.
- Payment verification and refunds call `reconcileInvoiceInstalments`, which
  re-allocates the invoice's verified payments oldest-first (by due date,
  then sequence), keeping each instalment's `amount_paid` and status
  (`pending` / `partial` / `paid`) correct. UI: the invoice detail drawer in
  `/finance/invoices` shows the schedule and a "Create instalment plan"
  action.

**Report-card hold policy (§19.5)**
- New school setting `report_cards.hold_for_unpaid` (default **off**). It is
  a school-wide rule, not per-card coercion.
- When on, a non-staff viewer whose student has any outstanding balance for
  that session sees the report card listed (so the family knows it exists)
  but with grades redacted (`heldForUnpaid: true`), and the PDF route
  returns 403. Admin/teachers are never blocked, so teaching workflows are
  unaffected. New setting fields live alongside the other finance/academic
  policies in `/settings`.

**Pure helpers (testable, DB-free)** — `shared/utils/fee-policies.ts`
centralises the kobo-exact arithmetic: `percentBasisOfKobo`,
`computeDiscountBreakdown` (grants + sibling, capped), `splitInstalments`,
`allocatePaymentToInstalments`, `instalmentIsOverdue`, and
`shouldHoldReportCard`. New `fee-policies.test.ts` covers every branch.

**Verification (2026-12-11)**
- `npm run type-check` exit 0; `npm run test` **836/836** across 68 files
  (20 new tests in `fee-policies.test.ts`); `npm run build` exit 0;
  migration `0009_fee_discounts_instalments.sql` applied cleanly to local
  D1 (8 statements).
- No production migration, commit or deploy was performed in this phase.

### Phase 23 — Report cards, parent children & student profiles  (2026-12-12 ✅)

Implements versioned report-card generation and preview, linked-child parent
profiles, and student self-service profiles while preserving the Phase 22
report-card hold policy.

**Versioned report cards**
- Migration `0010_report_card_versions.sql` adds `version`, `supersedes_id`
  and `archived_at`; existing cards become version 1. Generating updates the
  current unpublished card in place, or creates the next correction draft when
  the latest card is published/archived. Only the latest version can publish;
  the same atomic D1 batch archives every earlier version.
- New `GET /report-cards/{id}` returns the full subject breakdown. Staff can
  inspect version history; students and parents can only fetch their own or
  linked child's current published, unarchived version. The same checks protect
  the PDF route, and parent cumulative averages exclude archived versions.
- Held family cards now redact total, average, overall grade and subject
  results consistently; PDF access remains blocked until fees are cleared.
  Admin/teachers remain unrestricted.

**Generation, preview and PDF**
- `/exams` now provides a student picker, active-enrollment-derived class and
  section, term selection, attendance/teacher/principal remarks, printable
  preview and full version history. Card publishing uses the dedicated
  `report_cards.publish` permission rather than result-publication permission.
- New standalone `/report-cards/{id}` page securely previews a card, shows its
  version/status or held-fees state, supports browser printing and PDF download,
  and includes class-teacher/principal signature placeholders. Parent report
  cards and student results link directly to this view; generated PDFs also
  carry version/status and signature placeholders.

**Student profiles and parent children**
- Shared profile payload combines the student record, guardians and enrollment
  history. Staff/parent access uses scoped `GET /students/{id}/profile`;
  students use `GET /students/me/profile`, with all ownership checks enforced
  server-side.
- New staff `/students/{id}`, parent `/portal/parent/children` (index and child
  detail), and student `/portal/student/profile` screens use the shared VCS
  `StudentProfile` component. Portal navigation and dashboard/list links expose
  the new screens, and each linked child has a direct report-cards link.

**Verification (2026-12-12)**
- `npm run type-check` exit 0; `npm run test` **848/848** across 69 files
  (12 new report-card access/version-policy tests); `npm run build` exit 0;
  migration `0010_report_card_versions.sql` applied cleanly to local D1
  (6 statements).
- No production migration, commit or deploy was performed in this phase.

**Post-phase audit hardening (2026-12-12)**
- Closed a report-card read gap: `report_cards.view` previously let any teacher
  list, preview and download every student's cards, including drafts and
  archived versions. Teachers are now restricted to cards whose class they are
  assigned to teach in that session, matching the existing exam/result scoping;
  admins keep school-wide access and families keep own/children +
  current-published-only access. The rule is a pure predicate
  (`canTeacherReadReportCardRow`) covered by tests.
- The shared `StudentProfile` now shows the current class/section derived from
  the active enrollment, instead of only enrollment history.
- The parent child-detail page links directly to that child's report cards.
- Verification (2026-12-12): `npm run type-check` exit 0; `npm run test`
  **859/859** across 69 files (3 new teacher-scoping tests); `npm run build`
  exit 0; `git diff --check` clean. No new migration was required.

### Phase 24 — Attendance alerts, SMS tracking & payment ledger  (2026-12-12 ✅)

Completes the configurable parent-attendance notification requirement and adds
visible SMS controls/delivery status plus a dedicated reconciliation workspace,
without changing the existing attendance, fee-policy or report-card workflows.

**Student attendance alerts**
- New school setting `attendance.parent_notifications` (default **off**) is
  managed from `/settings`. Submitting a register enqueues the new
  `attendance.submitted` queue event; the dispatcher selects only `absent` and
  `late` records and only active, linked parent accounts.
- Each parent/student/register alert is idempotent. Parents receive an in-app
  attendance alert and, when they have a phone number and `urgent_sms` enabled,
  a single-segment Termii SMS. Existing daily marking, approval, student
  history, class percentages and role scoping remain unchanged.

**SMS preferences and delivery visibility**
- `/notifications` now exposes the existing per-user email and urgent-SMS
  preferences and displays email/SMS delivery status only for notifications
  belonging to the authenticated user. Delivery addresses and error details
  remain scoped through those notification IDs.
- Verified payments now emit `payment.verified` for manual verification and
  record-and-verify flows as well as Paystack. The new payment-receipt SMS is
  independent of the email preference and uses the parent's urgent-SMS
  preference; the existing notification, email and receipt flows are preserved.

**Fee payment tracking**
- `GET /api/v1/payments` now supports reference/student/invoice search, paid-date
  filtering, real pagination metadata and filter-wide pending/verified/refunded
  summaries. Parent/student restrictions still expose only their own verified
  or refunded payments; staff retain the existing payment permissions.
- New `/finance/payments` VCS screen provides session/status/method/date/search
  filters, kobo-exact totals, pagination, pending-payment verification and
  receipt downloads, with a Finance navigation entry. Manual recording,
  refunds, instalments and maker-checker policies remain in their existing
  workflows.

**Verification (2026-12-12)**
- `npm run type-check` exit 0; `npm run test` **856/856** across 69 files
  (8 new attendance/payment SMS and payment-query tests); `npm run build`
  exit 0; `git diff --check` exit 0.
- No new D1 migration was required: the attendance policy uses `school_settings`
  and delivery tracking uses the existing `notification_deliveries` table.
- No production migration, commit or deploy was performed in this phase.

### Phase 25 — Parent portal: assignments, schedule, events, announcements & notifications  (2026-12-12 ✅)

Fills the parent-portal gaps against README §27 while preserving lead/student
scoping: every page resolves the calling parent's children server-side and never
trusts a client-supplied family id.

**New parent pages** (`layouts/portal`, VCS components)
- `/portal/parent/assignments` — published work per selected child with due
  date, max score, submission status/score and teacher feedback. Children are
  listed from `GET /parents/me/children`; the selected id is re-verified before
  any assignment is returned.
- `/portal/parent/schedule` — weekly timetable per child grouped by weekday,
  showing time, subject, teacher and room.
- `/portal/parent/events` — published school events split into upcoming/past.
- `/portal/parent/announcements` — paged published notices with author/date.
- `/portal/parent/notifications` — the shared inbox and delivery preferences,
  extracted into `components/NotificationCenter.vue` so the staff `/notifications`
  page and the portal page render identical behaviour.
- Portal navigation now exposes Schedule, Assignments, Events, Announcements and
  Notifications.

**Server contracts**
- `GET /parents/me/children/{studentId}/assignments` and
  `GET /parents/me/children/{studentId}/timetable` verify the parent-child link,
  then reuse `listAssignments` (student branch: published-only, enrollment
  match, that child's submission state) and `listTimetableEntries` (parent
  branch: enrolled class ids) with the child pinned. `teacherId` is cleared so a
  teacher-parent is never re-scoped to work they authored.
- Parent role gains `assignments.view` in the seed catalog; migration
  `0011_parent_portal_permissions.sql` grants it idempotently to existing
  databases.

**Content hardening for families**
- Announcement and event reads now resolve the actor server-side. Non-staff
  callers cannot request drafts (`status=draft`) and are narrowed to the
  audiences their account belongs to (`all` plus parents/students/teachers) via
  the new `shared/utils/audience.ts` helper. Staff holding the domain's staff
  permission keep unrestricted access; list and detail routes both enforce it.

**Verification (2026-12-12)**
- `npm run type-check` exit 0; `npm run build` exit 0; `git diff --check` clean.
- Migration `0011_parent_portal_permissions.sql` applied locally; the
  `parent -> assignments.view` grant is present in D1.
- `npm run test` — **870/870 across 70 files**, including the new audience
  matrix (8 tests) and parent child-scoping guards (3 tests), one of which
  pins the case where a parent's `assignments.view` grant would otherwise
  mark them as staff.
- No production migration, commit or deploy was performed in this phase.

---

## Phase 26 — Operational completeness (2026-12-12)

Closes the remaining "partial" checklist items that are data- or
workflow-backed. Migration `0012_phase26_operations.sql` is the only
schema change.

**Account security (§8 / §15)**
- `users` gains `failed_login_attempts`, `locked_until`,
  `last_failed_login_at`. `shared/utils/login-lock.ts` is the pure policy:
  5 consecutive failures lock the account for 15 minutes; an expired lock
  restarts the counter. Login returns HTTP 423 with `Retry-After` while
  locked, resets counters on success, and inserts one
  `security.account_locked` notification per admin/owner on the locking
  failure. `POST /users/:id/unlock` (users.update) lifts it early; the
  users page shows a Locked badge and Unlock action.

**Gallery videos (§4)**
- `gallery_images` gains `media_type` and `duration_seconds`; one album
  endpoint (`readUploadByMime`) accepts photos *or* videos, with a
  `gallery_video` envelope (100 MB, mp4/webm/mov + magic-byte sniffing).
  Albums report `videoCount`; the manage grid uploads with an optional
  length and the public gallery renders `<video controls>` tiles.

**Owner dashboard (§3 / §5)**
- `GET /reports/owner` (`reports.view`) aggregates enrolment by
  status/class, billed/collected/outstanding kobo, overdue invoices,
  refunds awaiting approval, staffing (teachers, staff, checked-in, late,
  approved leave today), safety (on-campus, open incidents, active
  emergency, expiring documents) and academic publication/moderation
  counts. New `/reports/owner` page; nav entry under Attendance & reports.

**Transcripts (§3 / §6)**
- `server/services/transcripts.ts` groups every exam score by session →
  term → class with per-subject score/max/grade and term + cumulative
  averages. `GET /students/:id/transcript` is scoped to staff, the
  student themselves, or their linked parents. `/transcripts/:id` renders
  the record with a print action.

**Staff leave + hours reconciliation (§6 / §17)**
- `staff_leave_requests` stores teacher *or* staff leave with a
  `pending → approved/rejected/cancelled` lifecycle. New permissions
  `staff.leave.request` (teacher, admin, owner, security, accountant) and
  `staff.leave.manage` (admin, owner). Separation of duties: a requester
  cannot approve their own leave. `GET /security/staff-hours` joins closed
  gate in/out intervals with approved leave to report days present, hours
  worked, late minutes and unexplained absences. New `/staff/leave` page
  and a "Staff hours" tab in the security console.

**Visitor pre-registration (§5.5 / §6.3)**
- `visitor_pre_registrations` with reference code, expected window and
  `expected → checked_in/cancelled` states. Guard check-in creates the
  normal visitor log (badge + on-site) and links it back, so the expected
  list and live register cannot disagree. Routes under
  `/security/visitors/pre-registrations`; panel on the Visitors tab.

**Pick-up QR + scanner (§5.5)**
- `pickup_authorizations` gains an opaque `qr_token` and expiry.
  `POST /security/pickup-authorizations/:id/qr` issues (rotates) the token
  and returns a server-rendered PNG data URL (`qrcode`). Verification now
  accepts either the short PIN or the QR token, with token expiry checked
  separately from the authorisation window.

**Emergency mass parent notification (§6)**
- `POST /security/emergency/:id/notify-parents` broadcasts an active
  alert to every active parent account as a `security.emergency`
  notification. "Notify all parents" button on the emergency tab.

**Exam moderation + paper locking (§6)**
- `exams` gains `moderation_status`, moderator/notes and
  `paper_locked_at/by`. Draft → submitted → approved/rejected via
  `/exams/:id/submit-moderation` and `/exams/:id/moderate`
  (exam_results.approve). Only approved papers can be locked
  (`/exams/:id/paper-lock`); while locked, exam edits and score entry are
  rejected with 409. List cards show moderation state and lock status.

**Document expiry + catalogue (§7)**
- `documents.expiry_notified_at` makes the daily
  `process-document-expiry` cron idempotent: it flips passed documents to
  `expired` and sends one renewal reminder per document entering the
  30-day window. Manual `POST /documents/process-expiry` and
  `GET /documents/expiring`; documents page shows the renewal worklist.
  `shared/utils/document-categories.ts` adds dedicated HR, medical and
  finance (plus admissions/policies/incidents/resources) catalogue types,
  used by the upload form.

**Student lifecycle (§16)**
- `students` gains `entry_type` (new/transfer-in/returning/sibling/
  scholarship) and `exit_reason/exit_date/exit_notes`.
  `POST /students/:id/exit` records withdrawal/graduation/transfer-out/
  expulsion, closes the active enrolment, flips the status and deactivates
  the linked login (sessions revoked); `POST /students/:id/restore`
  reverses it. Student profile exposes Record exit and a Transcript link.

**Class teacher vs subject teacher (§17)**
- `teacher_class_assignments` responses now expose `assignmentRole`
  (`class_teacher` when `isPrimaryTeacher`, else `subject_teacher`); the
  list accepts `role` as a filter and create accepts `role` as the
  readable form of the stored flag.

**Verification (2026-12-12)**
- `npm run type-check` exit 0; `npm run test` — **893/893 across 73
  files** (new: login-lock 7, staff-hours 10, document categories 4, and
  the public gallery media expectation); `npm run build:worker` exit 0.
- Migration `0012_phase26_operations.sql` applied locally (35 statements)
  and `npm run db:d1:seed` re-run; `staff.leave.*` permissions, visitor
  pre-registration table and lock columns verified in local D1.
- Not performed (manual steps, not requested): production migration,
  commit, deploy. Remaining partial items are listed honestly below.

**Still partial after Phase 26**
- Refund/adjustment maker-checker and scholarship/sibling/instalment
  workflows existed before this phase; no new work was needed here.
- Shared-calendar role filtering, dashboard chart visualisation, backup/
  disaster-recovery evidence, offline gate mode, parent consent for
  photos/biometrics, custody/court-order gate handling, 2FA and formal
  invitation-based onboarding remain open.
- Admission-to-alumni reporting exists across admissions, enrolment and
  the new exit workflow, but there is no single alumni portal/segment.
