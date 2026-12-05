# API Design

## Conventions

- Base path: `/api/v1`
- Runtime: Nuxt 4 / Nitro server routes (deployed as a Cloudflare
  Pages Worker). There is no separate Laravel service.
- Content-Type: `application/json`
- Authentication: signed, `HttpOnly` cookie session created by
  `POST /auth/login`. The client must send the session cookie
  automatically (`credentials: 'include'`).
- CSRF: state-changing requests (`POST`/`PUT`/`PATCH`/`DELETE`) must
  carry the `x-csrf-token` header issued at login. The Nitro CSRF
  middleware enforces this server-side.
- Authorization: every route checks a permission slug
  (`requirePermission(event, '<slug>')`). Client-side guards are
  convenience only; the server is authoritative.
- Slugs are always derived server-side from names — clients never
  submit them.
- Time-stamped "delete" endpoints for academic structure resources
  deactivate (`isActive = false`) rather than physically delete, so
  historical records stay intact.

## Pagination

List endpoints accept `page` (default 1) and `perPage` (default 20,
max 100), plus resource-specific filters (`search`, `isActive`,
`sessionId`, `classId`, …). Boolean query params accept `"true"`,
`"1"`, `"false"`, `"0"` — note `?isActive=false` is handled
explicitly because `Boolean("false")` is `true` in JavaScript.

Paginated responses use this envelope:

```json
{
  "data": [],
  "meta": {
    "currentPage": 1,
    "perPage": 20,
    "total": 0,
    "lastPage": 1
  }
}
```

A few lookup endpoints (teacher lookup, teacher-subject lists,
teacher assignments) return a lighter `{ "data": [...] }` envelope
and nested class-subject lists return a bare JSON array.

## Error response format

```json
{
  "message": "Human-readable summary",
  "data": {
    "errors": {
      "field_name": ["Validation message"]
    }
  }
}
```

HTTP status codes:

| Code | Meaning                              |
|------|--------------------------------------|
| 200  | OK                                   |
| 201  | Created                              |
| 400  | Bad request (malformed parameters)   |
| 401  | Unauthenticated                      |
| 403  | Forbidden (authorization failed)     |
| 404  | Not found                            |
| 409  | Conflict (duplicate / invariant)     |
| 422  | Validation error                     |
| 429  | Rate limited                         |
| 500  | Server error (never expose SQL/trace)|

`409` is returned for duplicate slugs/links (e.g. adding a subject a
class already offers) and for broken relation invariants (e.g. the
section does not belong to the class, or the class does not offer the
subject being assigned).

## Authentication & health

```text
POST /api/v1/auth/login
POST /api/v1/auth/logout
GET  /api/v1/auth/me
POST /api/v1/auth/forgot-password
POST /api/v1/auth/reset-password
GET  /api/v1/health        # { status: "ok", db: "ok", ... }
```

**Rate limiting (Phase 13).** Credential endpoints are throttled with a
shared sliding window backed by Cloudflare KV (`EDGE_KV`; per-isolate
in-memory fallback in Node dev): `POST /auth/login` allows 10 attempts
per 5 minutes per IP+email, and `POST /auth/forgot-password` allows 5
per 15 minutes per IP. Over-limit requests get `429` with a numeric
`Retry-After` (delta seconds). A successful login clears its counter.

**Session revocation (Phase 13).** Logout writes a per-session
revocation marker and password reset writes a per-user not-before
marker to `EDGE_KV`; cookies replayed after either are rejected. The
markers self-expire after the maximum session lifetime. Revocation is
inert under plain Node dev (no KV binding); KV propagation is
eventual (~60s at the edge).

**Security response headers (Phase 13).** Every response carries
`Strict-Transport-Security`, `X-Content-Type-Options: nosniff`,
`X-Frame-Options: DENY`, frame-ancestor protection,
`Referrer-Policy`, `Permissions-Policy` and
`Cross-Origin-Resource-Policy`. A Content-Security-Policy is deployed
in report-only mode pending a nonce policy for the Nuxt payload.

## Phase 3 — Academic foundation

Permissions required are listed per route. `.view` permits reads;
`.manage` permits writes.

### Academic sessions

| Method & path | Permission |
|---|---|
| GET    /academic-sessions | `academic_sessions.view` |
| POST   /academic-sessions | `academic_sessions.manage` |
| GET    /academic-sessions/current | `academic_sessions.view` |
| GET    /academic-sessions/:id | `academic_sessions.view` |
| PUT    /academic-sessions/:id | `academic_sessions.manage` |
| DELETE /academic-sessions/:id | `academic_sessions.manage` (deactivate) |

Create/update body: `{ name, startDate?, endDate?, isCurrent? }`
(`YYYY-MM-DD`; `endDate` must be on/after `startDate`). Setting
`isCurrent: true` clears the flag on every other session.

### Terms

| Method & path | Permission |
|---|---|
| GET    /terms | `terms.view` (filter `?sessionId=`) |
| POST   /terms | `terms.manage` |
| GET    /terms/:id | `terms.view` |
| PUT    /terms/:id | `terms.manage` |
| DELETE /terms/:id | `terms.manage` (deactivate) |

Body: `{ sessionId, name, sequence, startDate?, endDate?, isCurrent? }`.
Only one term per session may be current.

### Classes

| Method & path | Permission |
|---|---|
| GET    /classes | `classes.view` |
| POST   /classes | `classes.manage` |
| GET    /classes/:id | `classes.view` (detail: sections + subjects) |
| PUT    /classes/:id | `classes.manage` |
| DELETE /classes/:id | `classes.manage` (deactivate) |

Body: `{ name, level?, sequence?, isActive? }`. `level` is free text,
never a hard-coded enum.

### Sections

| Method & path | Permission |
|---|---|
| GET    /sections | `sections.view` (filter `?classId=`) |
| POST   /sections | `sections.manage` |
| GET    /sections/:id | `sections.view` |
| PUT    /sections/:id | `sections.manage` |
| DELETE /sections/:id | `sections.manage` (deactivate) |

Body: `{ classId, name, capacity?, room?, isActive? }`.

### Subjects

| Method & path | Permission |
|---|---|
| GET    /subjects | `subjects.view` (`?search=`) |
| POST   /subjects | `subjects.manage` |
| GET    /subjects/:id | `subjects.view` |
| PUT    /subjects/:id | `subjects.manage` |
| DELETE /subjects/:id | `subjects.manage` (deactivate) |

Body: `{ name, code?, description?, isActive? }`.

### Class subjects (subjects offered by a class)

| Method & path | Permission |
|---|---|
| GET    /classes/:id/subjects | `classes.view` (bare array, joined) |
| POST   /classes/:id/subjects | `class_subjects.manage` |
| PUT    /classes/:id/subjects/:subjectId | `class_subjects.manage` |
| DELETE /classes/:id/subjects/:subjectId | `class_subjects.manage` |

POST body: `{ subjectId, isCompulsory?, maxScore? }`
(`isCompulsory` defaults to `true`). PUT accepts
`{ isCompulsory?, maxScore? }`; send `maxScore: null` to clear it.
Duplicate links return `409`.

### Teacher lookup and teacher subjects

| Method & path | Permission |
|---|---|
| GET    /teachers | `teachers.view` — active teachers `{ data }` lookup list |
| GET    /teacher-subjects?teacherId= | `teacher_assignments.manage` |
| POST   /teacher-subjects | `teacher_assignments.manage` |
| DELETE /teacher-subjects/:teacherId/:subjectId | `teacher_assignments.manage` |

POST body: `{ teacherId, subjectId }` (duplicates ignored/rejected).

### Teacher class assignments

| Method & path | Permission |
|---|---|
| GET    /teacher-assignments | `teacher_assignments.manage` (filters: `teacherId`, `classId`, `sectionId`, `subjectId`, `sessionId`) |
| POST   /teacher-assignments | `teacher_assignments.manage` |
| DELETE /teacher-assignments/:id | `teacher_assignments.manage` |

POST body:

```json
{
  "teacherId": "uuid",
  "classId": "uuid",
  "subjectId": "uuid",
  "sessionId": "uuid",
  "sectionId": "uuid (optional — whole class when omitted)",
  "isPrimaryTeacher": false
}
```

The server verifies that the teacher, class, session and subject
exist, that the section (if given) belongs to the class, and that the
class offers the subject. Duplicate assignments return `409`. GET
rows include denormalized `teacherName`, `className`, `sectionName`,
`subjectName` and `sessionName`.

## Phase 4 — People & enrollment

All endpoints live under `/api/v1`. Write actions are authorized,
audited, and return `403` without the matching permission. Soft-deleted
rows (`deletedAt`) are excluded from reads; deactivate/archive actions
set `deletedAt` rather than removing the row.

| Method | Path | Permission | Description |
|--------|------|------------|-------------|
| GET | `/students` | `students.view` | List students (search, status/class filters, paginated) |
| POST | `/students` | `students.create` | Create a student |
| GET | `/students/{id}` | `students.view` | Get one student |
| PUT | `/students/{id}` | `students.update` | Update a student |
| DELETE | `/students/{id}` | `students.update` | Archive a student (soft delete) |
| GET | `/students/{id}/parents` | `students.view` | List guardians linked to a student |
| POST | `/students/{id}/parents` | `parents.link_children` | Link a parent to a student |
| PUT | `/students/{id}/parents/{parentId}` | `parents.link_children` | Update a link (relationship/flags) |
| DELETE | `/students/{id}/parents/{parentId}` | `parents.link_children` | Unlink a parent |
| GET | `/students/{id}/enrollments` | `students.view` | List a student's enrollments |
| GET | `/parents` | `parents.view` | List parents (paginated) |
| POST | `/parents` | `parents.create` | Create a parent |
| GET | `/parents/{id}` | `parents.view` | Get one parent |
| PUT | `/parents/{id}` | `parents.update` | Update a parent |
| DELETE | `/parents/{id}` | `parents.update` | Deactivate a parent |
| GET | `/parents/{id}/children` | `parents.view` | List a parent's children |
| GET | `/teachers` | `teachers.view` | List teachers (paginated; replaces lookup list) |
| POST | `/teachers` | `teachers.create` | Create a teacher |
| GET | `/teachers/{id}` | `teachers.view` | Get one teacher |
| PUT | `/teachers/{id}` | `teachers.update` | Update a teacher |
| DELETE | `/teachers/{id}` | `teachers.update` | Deactivate a teacher |
| GET | `/staff` | `staff.view` | List non-teaching staff (paginated) |
| POST | `/staff` | `staff.create` | Create a staff profile |
| GET | `/staff/{id}` | `staff.view` | Get one staff profile |
| PUT | `/staff/{id}` | `staff.update` | Update a staff profile |
| DELETE | `/staff/{id}` | `staff.update` | Deactivate a staff profile |
| GET | `/enrollments` | `enrollments.view` | List enrollments (session/class/student filters) |
| POST | `/enrollments` | `enrollments.create` | Enroll a student in a class/session |
| GET | `/enrollments/{id}` | `enrollments.view` | Get one enrollment |
| PUT | `/enrollments/{id}` | `enrollments.update` | Update an enrollment |
| DELETE | `/enrollments/{id}` | `enrollments.update` | Remove an enrollment |

**Enrollment rules.** `createEnrollment` verifies the student, session,
class and (if given) term/section exist, that the term belongs to the
session and the section to the class. Duplicate placements for the same
`(student, session, term, class, section)` return `409`. `termId` and
`sectionId` are optional.

**Parent/student links.** `student_parents` uses a composite primary key
`(studentId, parentId)`; `POST` and `PUT` set `relationship`,
`isPrimary` and `isEmergencyContact`.

## Phase 5 — Timetable & attendance

All endpoints live under `/api/v1`. Write actions are authorized and
audited. Timetable slots are half-open: a slot ending at 10:00 does not
conflict with one starting at 10:00.

### Timetable (`/timetable`)

| Method | Path | Permission | Description |
|--------|------|------------|-------------|
| GET | `/timetable` | `timetable.view` | List entries (filters: sessionId, termId, classId, sectionId, teacherId, weekday) |
| POST | `/timetable` | `timetable.manage` | Create an entry (conflict checked) |
| GET | `/timetable/{id}` | `timetable.view` | Get one entry |
| PUT | `/timetable/{id}` | `timetable.manage` | Update an entry (conflict re-checked) |
| DELETE | `/timetable/{id}` | `timetable.manage` | Remove an entry |

**Conflict rules (409).** Same weekday, session and overlapping time,
with term/section scope — a whole-session entry clashes with term-
specific entries and a whole-class entry with section-specific ones:

- teacher already teaching at that time;
- class already occupied (section scope aware);
- room already booked (case-insensitive room match).

Server also verifies session/term membership, section/class membership,
subject and teacher existence.

### Attendance (`/attendance`)

Registers are unique per session/term/class/section/date; one record per
student (upserted on `(attendanceSessionId, studentId)`). Workflow:
`open → submitted → approved`. Approved registers are locked and only
open registers can be deleted.

| Method | Path | Permission | Description |
|--------|------|------------|-------------|
| GET | `/attendance/sessions` | `attendance.view` | List registers (session/class/status/date range, paginated) |
| POST | `/attendance/sessions` | `attendance.mark` | Open a register (409 on duplicate) |
| GET | `/attendance/sessions/{id}` | `attendance.view` | Register header + records |
| PUT | `/attendance/sessions/{id}` | `attendance.update` | Update notes |
| DELETE | `/attendance/sessions/{id}` | `attendance.update` | Delete an open register |
| PUT | `/attendance/sessions/{id}/records` | `attendance.mark` | Bulk mark/upsert records (409 when register is approved) |
| POST | `/attendance/sessions/{id}/submit` | `attendance.update` | open → submitted |
| POST | `/attendance/sessions/{id}/approve` | `attendance.approve` | submitted → approved |
| GET | `/attendance/report` | `attendance.view` | Class report (requires sessionId + classId; optional termId/sectionId) |
| GET | `/attendance/students/{id}` | `attendance.view` | Student history + summary (requires sessionId) |

`PUT .../records` body: `{ records: [{ studentId, status, remark? }] }`
with status `present|absent|late|excused`; non-enrolled students are
rejected with 422. Reports return per-student totals and an attendance
rate of `(present + late) / total` rounded to 1 dp; whole-session/
whole-class registers count toward term/section reports.

## Phase 6 — Assignments, submissions & resources

All endpoints live under `/api/v1`. File bytes are stored privately in
Cloudflare R2 via the `R2_BUCKET` binding; PostgreSQL stores metadata and
object keys. Uploads are multipart/form-data with a single `file` part
(plus text fields). The server validates size (25 MB assignment/
submission, 50 MB resource), declared MIME against an allow-list
(PDF, images, text, Office, ZIP) and extension/MIME agreement, and
generates safe object keys — client filenames are never trusted. R2 is
required for file routes; without the binding they return `503` (use
`wrangler pages dev`, staging or production). Downloads stream through
the authorized API with `Content-Disposition`; objects are never public.

### Assignments (`/assignments`)

| Method | Path | Permission | Description |
|--------|------|------------|-------------|
| GET | `/assignments` | `assignments.view` | List (session/term/class/section/subject/teacher/status). Staff see all; students only **published** assignments for classes they are actively enrolled in, each with `mySubmission` |
| POST | `/assignments` | `assignments.create` | Create (linked teacher account required; status defaults to draft) |
| GET | `/assignments/{id}` | `assignments.view` | Detail incl. `attachments` (student must be enrolled; draft → 404) |
| PUT | `/assignments/{id}` | `assignments.update` | Partial update; teachers only their own, admins any |
| DELETE | `/assignments/{id}` | `assignments.delete` | Deletes metadata and purges R2 attachment/submission objects |
| POST | `/assignments/{id}/attachments` | `assignments.update` | Multipart upload (201) |
| GET | `/assignments/{id}/attachments/{attachmentId}` | `assignments.view` | Download stream (published + enrolled for students) |
| DELETE | `/assignments/{id}/attachments/{attachmentId}` | `assignments.update` | Delete metadata + R2 object |
| GET | `/my/assignments` | `assignments.view` | Student board: published enrolled-class work + own submission |

Status is `draft|scheduled|published|archived`; publishing sets
`publishedAt`. Body fields: classId, optional sectionId/termId,
subjectId, sessionId, title, instructions?, maxScore? (1–100000),
dueDate? (ISO 8601), status?. Server verifies session/term and
section/class/subject references (422).

### Submissions

One submission per student per assignment (unique index). Status:
`draft → submitted|late → graded|returned`. Graded/returned work is
locked.

| Method | Path | Permission | Description |
|--------|------|------------|-------------|
| GET | `/assignments/{id}/submission` | `submissions.view` | The caller's own submission (or null) |
| PUT | `/assignments/{id}/submission` | `submissions.create` | Save work: JSON (`{textContent?, removeFile?}`) or multipart (`file`, optional `textContent`) |
| POST | `/assignments/{id}/submission/submit` | `submissions.create` | draft → `submitted`, or `late` when due date has passed |
| GET | `/assignments/{id}/submission/download` | `submissions.view` | Download own submitted file |
| GET | `/assignments/{id}/submissions` | `submissions.view` | Staff list with student names, optional status filter |
| GET | `/assignments/{id}/submissions/{studentId}/download` | `submissions.view` | Staff download of a student's file |
| POST | `/assignments/{id}/submissions/{studentId}/grade` | `submissions.grade` | `{score, feedback?, status?}`; score must be ≤ assignment maxScore (422) |

Students can only act on published assignments for classes (and
sections, when targeted) they are actively enrolled in. Replacing an
uploaded file deletes the previous R2 object.

### Learning resources (`/resources`)

| Method | Path | Permission | Description |
|--------|------|------------|-------------|
| GET | `/resources` | `resources.view` | List (class/subject filters); students see only published, school-wide or enrolled-class items |
| POST | `/resources` | `resources.manage` | Multipart upload: `file` + title/description/classId/subjectId/isPublished (201) |
| GET | `/resources/{id}` | `resources.view` | Metadata (same visibility rules) |
| GET | `/resources/{id}/download` | `resources.view` | Authorized download stream |
| PUT | `/resources/{id}` | `resources.manage` | Update metadata/publish state (file cannot be replaced in place) |
| DELETE | `/resources/{id}` | `resources.manage` | Delete metadata + R2 object |

The `submissions.create` permission was added to the catalog and
granted to the student role. Mutations are audited
(`assignment.create`, `assignment.attachment.upload`,
`submission.save/submit/grade`, `resource.upload/update/delete`).

## Phase 7 — Exams, scores, results & report cards

All endpoints live under `/api/v1`. Scores and grade boundaries use
NUMERIC-backed strings transported as zod-validated strings to
preserve precision. Result workflow is a state machine:
`draft → submitted → approved → published`; once a publication leaves
`draft`, scores are locked and cannot be edited.

### Assessment types (`/assessment-types`)

| Method | Path | Permission | Description |
|--------|------|------------|-------------|
| GET | `/assessment-types` | `exams.view` | List (paginated, optional `isActive`) |
| POST | `/assessment-types` | `exams.create` | Create (name, slug, weight?, description?, isActive?) |
| PUT | `/assessment-types/{id}` | `exams.update` | Partial update (at least one field) |

### Grading scales (`/grading-scales`)

| Method | Path | Permission | Description |
|--------|------|------------|-------------|
| GET | `/grading-scales` | `exams.view` | List with items (optional `sessionId`/`isActive`) |
| POST | `/grading-scales` | `exams.create` | Create with `items[]` (grade, minScore, maxScore, remark?, points?) |
| GET | `/grading-scales/{id}` | `exams.view` | Detail with items |
| PUT | `/grading-scales/{id}` | `exams.update` | Partial update; `items[]` replaces all rows in a transaction |

Each grade item must satisfy `minScore < maxScore`. Items array is
1–50 rows.

### Exams (`/exams`)

| Method | Path | Permission | Description |
|--------|------|------------|-------------|
| GET | `/exams` | `exams.view` | List (session/term/class/status filters) |
| POST | `/exams` | `exams.create` | Create (sessionId, classId, name, optional termId/startDate/endDate/status) |
| GET | `/exams/{id}` | `exams.view` | Detail incl. `subjects[]` |
| PUT | `/exams/{id}` | `exams.update` | Partial update |
| POST | `/exams/{id}/open` | `exams.update` | Set status to `open` |
| POST | `/exams/{id}/close` | `exams.update` | Set status to `closed` |
| POST | `/exams/{examId}/subjects` | `exams.update` | Attach a subject with maxScore/examDate |
| PUT | `/exams/{examId}/subjects/{subjectId}` | `exams.update` | Update exam_subject maxScore/examDate |
| DELETE | `/exams/{examId}/subjects/{subjectId}` | `exams.update` | Detach subject (cascades to exam_scores) |
| PUT | `/exams/{examId}/scores` | `exam_results.enter` | Bulk upsert exam scores (1–200 rows); teachers only for assigned class/subject |

Status enum: `open | closed`. Teachers may only manage exams and
enter scores for classes/subjects they are assigned to in the session.

### Assessment scores (`/assessment-scores`)

Continuous assessment scores per student/subject/term/type.

| Method | Path | Permission | Description |
|--------|------|------------|-------------|
| GET | `/assessment-scores` | `exam_results.view` | List (student/subject/session/term/type filters); students see only their own |
| POST | `/assessment-scores` | `exam_results.enter` | Upsert (unique on student+subject+session+term+type) |
| PUT | `/assessment-scores/bulk` | `exam_results.enter` | Bulk upsert (1–200 rows) |

### Result publications (`/exam-results`)

Workflow: `draft → submitted → approved → published`. State-machine
guards block backwards transitions; once `submitted`, scores are
locked.

| Method | Path | Permission | Description |
|--------|------|------------|-------------|
| GET | `/exam-results` | `exam_results.view` | List (session/term/class/status) |
| POST | `/exam-results` | `exam_results.submit` | Get-or-create a `draft` publication for session/term/class/section |
| GET | `/exam-results/{id}` | `exam_results.view` | Detail |
| POST | `/exam-results/{id}/submit` | `exam_results.submit` | draft → submitted (locks scores) |
| POST | `/exam-results/{id}/approve` | `exam_results.approve` | submitted → approved |
| POST | `/exam-results/{id}/publish` | `exam_results.publish` | approved → published |

### Report cards & student results (`/students/{id}/…`, `/report-cards`)

| Method | Path | Permission | Description |
|--------|------|------------|-------------|
| GET | `/students/{id}/results` | `exam_results.view` | Aggregated subject results + totals/grade (only when publication is `published` for students/parents) |
| GET | `/students/{id}/report-cards` | `report_cards.view` | List report cards (students only own; parents only own children's; non-staff only **published**) |
| POST | `/students/{id}/report-cards` | `report_cards.generate` | Compute and persist report card (idempotent on student+session+term) |
| POST | `/report-cards/{id}/publish` | `report_cards.publish` | Mark as `published` (sets `publishedAt`) |

### Self / parent context (`/my`)

| Method | Path | Permission | Description |
|--------|------|------------|-------------|
| GET | `/my/school-context` | `exam_results.view` | Returns `{ studentId, children[] }` — resolves the current user's student profile (students) or children list (parents); staff get null fields |

Used by the `/results` page to drive self/child result lookups without
exposing other people's ids.

Mutations are audited (`assessment_type.create`, `grading_scale.update`,
`exam.create/open/close`, `exam_score.bulk_enter`,
`assessment_score.bulk_enter`, `result.submit/approve/publish`,
`report_card.generate/publish`).

## Phase 8 — Finance

All endpoints live under `/api/v1`. Money is PostgreSQL NUMERIC(12,2),
transported as strings with at most two decimal places; the server does
all arithmetic in integer cents (`app/shared/utils/money.ts`). Payments
are **manual** this phase — staff record and verify them; no payment
gateway or webhook is wired up (`providerReference` and
`idempotencyKey` columns are reserved). Receipts are JSON/metadata only
(no PDF; `objectKey` stays null) and are generated automatically when a
payment is verified.

Invoice workflow: `draft → issued → partially_paid → paid`; an invoice
may be `void`. Only `draft` invoices can be edited; an invoice with
payments cannot be voided. Overpayment is rejected.

### Fee structures (`/fee-structures`)

| Method | Path | Permission | Description |
|--------|------|------------|-------------|
| GET | `/fee-structures` | `fees.view` | List structures with items (optional `sessionId`/`classId`/`isActive`); parents scoped to their children's classes |
| POST | `/fee-structures` | `fees.manage_structure` | Create with `items[]` (1–100) |
| GET | `/fee-structures/{id}` | `fees.view` | Detail with items |
| PUT | `/fee-structures/{id}` | `fees.manage_structure` | Partial update; sending `items[]` replaces all rows in a transaction |
| POST | `/fee-structures/{id}/items` | `fees.manage_structure` | Add one fee item |
| PUT | `/fee-structures/{id}/items/{itemId}` | `fees.manage_structure` | Update one fee item |
| DELETE | `/fee-structures/{id}/items/{itemId}` | `fees.manage_structure` | Remove one fee item |

Fee item: `name`, positive `amount`, optional `description`,
`isOptional`, `dueDate`.

### Invoices (`/invoices`)

| Method | Path | Permission | Description |
|--------|------|------------|-------------|
| GET | `/invoices` | `invoices.view` | List (student/session/term/status filters); parents see only their children's non-draft invoices |
| POST | `/invoices` | `invoices.create` | Create from `feeStructureId` (+ optional `feeItemIds[]`) or manual `items[]`; starts as `draft` |
| GET | `/invoices/{id}` | `invoices.view` | Detail with `items[]` and `payments[]` |
| PUT | `/invoices/{id}` | `invoices.update` | Edit a draft (discount/tax/items recompute totals) |
| POST | `/invoices/{id}/issue` | `invoices.update` | draft → issued |
| POST | `/invoices/{id}/void` | `invoices.update` | Void (blocked once amount paid > 0) |

Create requires either `feeStructureId` or at least one manual item.
Invoice numbers are `INV-YYYY-NNNN`; totals are
`subtotal − discount + tax = total`.

### Payments (`/payments`)

| Method | Path | Permission | Description |
|--------|------|------------|-------------|
| GET | `/payments` | `payments.view` | List (invoice/student/session/method/status); parents see only verified/refunded payments for their children |
| POST | `/payments` | `payments.record` | Record a payment (`invoiceId`, positive `amount`, method); `verifyImmediately` records-and-verifies when the caller has `payments.verify` |
| GET | `/payments/{id}` | `payments.view` | Payment detail with receipt |
| POST | `/payments/{id}/verify` | `payments.verify` | pending → verified; updates invoice totals and creates the receipt |
| POST | `/payments/{id}/refund` | `payments.refund` | verified → refunded; reverses amount paid and reopens the balance |
| GET | `/payments/{id}/receipt` | `receipts.view` | Receipt metadata |

Methods: `cash | bank_transfer | card | online_gateway | cheque |
other`. Payment numbers are `PAY-YYYY-NNNN`; receipts are
`RCT-YYYY-NNNN`.

### Reports (`/finance`)

| Method | Path | Permission | Description |
|--------|------|------------|-------------|
| GET | `/finance/outstanding` | `invoices.view` | Outstanding invoices (balance > 0, issued/partially_paid); parents must pass their own `studentId` |
| GET | `/finance/outstanding?format=csv` | `finance.export` | Same data as a CSV download |
| GET | `/finance/summary` | `invoices.view` | Totals (invoiced/collected/outstanding/refunded), invoices by status, payments by method |

Mutations are audited (`fee_structure.create/update`,
`fee_structure.item_add/update/delete`, `invoice.create/update/issue/
void`, `payment.record/verify/refund`, `receipt.generate`).

## Phase 9 — Admissions

All endpoints live under `/api/v1/admissions` and are **staff only**
(admin / super_admin permissions). Applicants have no login accounts in
this phase; the public application form is deferred to the Phase 14
public website.

Workflow: `applied → documents_submitted → under_review →
assessment_scheduled → assessed → accepted → enrolled`. An application
may also be `waitlisted`, `rejected`, `admitted` or `withdrawn`. The
`documents_submitted`, `assessment_scheduled` and `assessed` states are
derived automatically when the first document is uploaded or when an
assessment gains a schedule / outcome. Terminal applications cannot be
edited. Application numbers are `APP-YYYY-NNNN`.

### Applications & decisions (`/admissions`)

| Method | Path | Permission | Description |
|--------|------|------------|-------------|
| GET | `/admissions` | `admissions.view` | Paginated list (`page`, `perPage`, `search`, `sessionId`, `intendedClassId`, `status`) with document/assessment counts |
| POST | `/admissions` | `admissions.create` | Staff intake of an application; starts as `applied` |
| GET | `/admissions/{id}` | `admissions.view` | Detail with `documents[]` and `assessments[]` |
| PUT | `/admissions/{id}` | `admissions.update` | Edit an open application |
| POST | `/admissions/{id}/review` | `admissions.review` | Mark `under_review`; optional `notes` |
| POST | `/admissions/{id}/approve` | `admissions.approve` | → `accepted`; `decisionNotes` required |
| POST | `/admissions/{id}/reject` | `admissions.reject` | → `rejected`; `decisionNotes` required |
| POST | `/admissions/{id}/waitlist` | `admissions.review` | → `waitlisted`; optional `decisionNotes` |
| POST | `/admissions/{id}/withdraw` | `admissions.update` | → `withdrawn`; optional `decisionNotes` |
| POST | `/admissions/{id}/enroll` | `admissions.approve` | Accepted/waitlisted → enrolled student (201) |

Decisions can only be recorded from a non-terminal status. The enroll
conversion is one transaction: it creates the `students` row (staff
supplies the unique `admissionNumber`, status `enrolled`), an active
`student_enrollments` row (`sessionId`, `classId`, optional
`sectionId`/`termId`/`rollNumber`, required `enrollmentDate`), updates
the application to `enrolled` with `admittedStudentId`, and — when
`createGuardianParent` is true and guardian details exist — reuses or
creates a `parents` row linked via `student_parents`
(`relationship = guardian`). Response:
`{ application, student, enrollment, parent }`.

### Assessments / interviews

| Method | Path | Permission | Description |
|--------|------|------------|-------------|
| POST | `/admissions/{id}/assessments` | `admissions.update` | Add (`title`, `assessmentType`: exam/interview/test/other, ISO `scheduledAt`, `score`, `result`: pass/fail/consider, `notes`); 201 |
| PUT | `/admissions/{id}/assessments/{assessmentId}` | `admissions.update` | Partial update |
| DELETE | `/admissions/{id}/assessments/{assessmentId}` | `admissions.update` | Remove |

### Documents (R2)

| Method | Path | Permission | Description |
|--------|------|------------|-------------|
| POST | `/admissions/{id}/documents` | `admissions.documents.manage` | `multipart/form-data`: file part `file` (≤ 10 MB; PDF, images, Office, text, ZIP) + text part `documentType`; 201 |
| GET | `/admissions/{id}/documents/{documentId}` | `admissions.documents.view` | Authorized streaming download from R2 |
| DELETE | `/admissions/{id}/documents/{documentId}` | `admissions.documents.manage` | Deletes metadata and the R2 object |

Bytes are stored in R2 under `admissions/documents/...` with metadata in
`admission_documents`; a failed metadata insert deletes the orphaned
object. In plain Node dev (`npm run dev`) without an R2 binding, upload
and download return 503 — use `npm run cf:dev` (Wrangler emulation) or
a deployed environment for file operations. Mutations are audited
(`admission.application.create/update/review/approve/reject/waitlist/
withdraw/enroll`, `admission.assessment.create/update/delete`,
`admission.document.upload/delete`).

## Phase 10 — Communication/events

All endpoints live under `/api/v1`. The whole phase is **staff only**
and RBAC-guarded by `requirePermission(event, '<slug>')`. Announcements
fan out notifications **synchronously on publish**: when an
announcement moves from `draft` to `published`, the server creates one
`notifications` row per recipient in the configured audience within the
same request. Gallery image bytes live in Cloudflare R2 via the
`R2_BUCKET` binding (metadata in PostgreSQL); under plain Node dev
(`npm run dev`) without the binding, gallery image upload and download
return `503` — use `npm run cf:dev` (Wrangler emulation) or a deployed
environment.

### Audience → role mapping

Announcement and event `audience` values expand to one or more role
slugs server-side. Clients never submit role lists.

| Audience | Roles |
|----------|-------|
| `everyone` | all authenticated users |
| `admins` | `super_admin`, `admin` |
| `staff` | `super_admin`, `admin` |
| `teachers` | `teacher` |
| `students` | `student` |
| `parents` | `parent` |

### Announcements (`/announcements`)

Create/update bodies accept `title`, optional `body`, `audience`,
optional `classId`, `status` and — only when `status` is `scheduled` —
`scheduledFor` (ISO 8601 datetime, must be in the future). A scheduled
announcement is published automatically by the Cron Task
`publish-scheduled-announcements` (every 5 minutes, Phase 13); manual
publish via `/publish` always works and clears `scheduledFor`.

| Method | Path | Permission | Audit action | Notes |
|--------|------|------------|--------------|-------|
| GET | `/announcements` | `announcements.view` | — | List (audience/scope filters); recipients see only their audiences; response rows include `scheduledFor` |
| POST | `/announcements` | `announcements.manage` | `announcement.create` | Create as `draft` (default), `scheduled` (future `scheduledFor` required) or `published` |
| GET | `/announcements/{id}` | `announcements.view` | — | Detail with author and audience |
| PUT | `/announcements/{id}` | `announcements.manage` | `announcement.update` | Partial update (draft or scheduled only); switching to `scheduled` requires `scheduledFor`; leaving scheduled status keeps the stored time |
| DELETE | `/announcements/{id}` | `announcements.manage` | `announcement.delete` | Remove metadata (draft only) |
| POST | `/announcements/{id}/publish` | `announcements.publish` | `announcement.publish` | draft/scheduled → published; enqueues one `announcement.published` queue message (inline fan-out in Node dev) |
| POST | `/announcements/{id}/archive` | `announcements.manage` | `announcement.archive` | published → archived |

### Notifications (`/notifications`)

Notifications are per-user; each row points back to its source
(announcement, message or event).

| Method | Path | Permission | Audit action | Notes |
|--------|------|------------|--------------|-------|
| GET | `/notifications` | `notifications.view` | — | List the current user's notifications (paginated, optional `unreadOnly`) |
| POST | `/notifications/read-all` | `notifications.mark_read` | `notification.mark_all_read` | Mark every unread notification as read |
| POST | `/notifications/{id}/read` | `notifications.mark_read` | `notification.mark_read` | Mark one as read |
| DELETE | `/notifications/{id}` | `notifications.delete` | `notification.delete` | Remove one notification |

### Messages (`/messages`)

| Method | Path | Permission | Audit action | Notes |
|--------|------|------------|--------------|-------|
| GET | `/messages` | `messages.view` | — | List conversations/threads for the current user |
| POST | `/messages` | `messages.send` | `message.send` | Body: `recipientId` (UUID) **or** `recipientEmail` (resolved server-side) plus `subject?` and `body` |
| GET | `/messages/{id}` | `messages.view` | — | Thread detail |
| POST | `/messages/{id}/read` | `messages.mark_read` | `message.mark_read` | Mark the thread as read |

### Events (`/events`)

| Method | Path | Permission | Audit action | Notes |
|--------|------|------------|--------------|-------|
| GET | `/events` | `events.view` | — | List (audience/scope filters) |
| POST | `/events` | `events.manage` | `event.create` | Create calendar event with `audience`, optional `startAt`/`endAt`, `location?`, `description?` |
| GET | `/events/{id}` | `events.view` | — | Detail |
| PUT | `/events/{id}` | `events.manage` | `event.update` | Partial update |
| DELETE | `/events/{id}` | `events.manage` | `event.delete` | Remove |

### Gallery (`/gallery/albums`)

| Method | Path | Permission | Audit action | Notes |
|--------|------|------------|--------------|-------|
| GET | `/gallery/albums` | `gallery.view` | — | List albums |
| POST | `/gallery/albums` | `gallery.manage` | `gallery.album.create` | Create album |
| GET | `/gallery/albums/{id}` | `gallery.view` | — | Album detail with images |
| PUT | `/gallery/albums/{id}` | `gallery.manage` | `gallery.album.update` | Update album metadata |
| DELETE | `/gallery/albums/{id}` | `gallery.manage` | `gallery.album.delete` | Remove album and its images |
| POST | `/gallery/albums/{id}/images` | `gallery.manage` | `gallery.image.upload` | `multipart/form-data`: file part `file` (≤ 25 MB, images only), 201 |
| GET | `/gallery/albums/{id}/images/{imageId}` | `gallery.view` | — | Authorized streaming download from R2 with `Content-Disposition` |
| DELETE | `/gallery/albums/{id}/images/{imageId}` | `gallery.manage` | `gallery.image.delete` | Removes metadata and the R2 object |

Gallery image upload and download return `503` under plain Node dev
(`npm run dev`) without the R2 binding — use `npm run cf:dev` (Wrangler
emulation) or a deployed environment. Message recipients can be
specified by `recipientId` (UUID) **or** `recipientEmail`; the server
resolves the email to a user account before persisting.

Mutations are audited (`announcement.create/update/delete/publish/
archive`, `notification.mark_read/mark_all_read/delete`,
`message.send/mark_read`, `event.create/update/delete`,
`gallery.album.create/update/delete`, `gallery.image.upload/delete`).

## Phase 11 — Reports/audit

All endpoints live under `/api/v1`. The phase is staff-only and
RBAC-guarded by `requirePermission(event, '<slug>')`. Reports
(`reports.view` to read, `reports.export` to receive CSV) and
audit logs (`audit_logs.view` to read, with CSV export gated by
`reports.export`). The student directory CSV export is gated by the
previously-dormant `students.export` slug. No new permissions or
migrations were added in Phase 11.

### Reports (`/reports`)

| Method | Path | Permission | Notes |
|--------|------|------------|-------|
| GET | `/reports/overview` | `reports.view` | School-wide counts (students total/active/archived, teachers/parents/staff, classes/sections/subjects, events upcoming/past) plus enrollments-by-status and announcements-by-status breakdowns; optional `sessionId`/`termId` filters |
| GET | `/reports/attendance` | `reports.view` | Per-class attendance totals (present/absent/late/excused, total, % rate); optional `sessionId`/`termId`/`classId`/`dateFrom`/`dateTo` filters; `?format=csv` requires `reports.export` |
| GET | `/reports/enrollments` | `reports.view` | Per-class-by-status enrollment counts; optional `sessionId`/`classId`/`status` filters; `?format=csv` requires `reports.export` |

CSV responses return `Content-Type: text/csv` with a `Content-Disposition:
attachment; filename="..."` header and a header row followed by data rows.
Cells containing `"`, `,` or newline are quoted/escaped per RFC 4180.

### Audit logs (`/audit-logs`)

Audit log reads are super_admin-only. The seeder inserts rows directly
via Drizzle (not through API routes), so a fresh dev DB has audit rows
only after seeding; real audit rows accumulate through normal mutation
routes.

| Method | Path | Permission | Notes |
|--------|------|------------|-------|
| GET | `/audit-logs` | `audit_logs.view` | Paginated list (LEFT JOIN users for userName/userEmail); filters: `action` (text), `resource` (curated enum), `userId` (UUID), `dateFrom`/`dateTo` (timestamp), `search` (ilike description/action), `order` (`asc` = oldest first, `desc` = newest first); `?format=csv` requires `reports.export` |

### Student directory CSV (`/students`)

The existing `GET /students` list endpoint was extended with an
optional `?format=csv` branch that emits a flat directory CSV (admission
no, first/last name, status, class, guardian name/email/phone). Capped
at 5000 rows. JSON behaviour is unchanged.

| Method | Path | Permission | Notes |
|--------|------|------------|-------|
| GET | `/students?format=csv` | `students.export` | CSV directory export (no JSON pagination envelope) |

### Frontend integration

Phase 11 client wiring lives in `app/services/reports.ts`
(`reportsApi` for overview/attendance/enrollments, `auditLogsApi`
for list, `downloadCsv(path, fileName, params)` helper using native
`fetch` with `credentials:'include'` and a Blob URL for programmatic
download). `app/pages/reports/index.vue` and
`app/pages/audit-logs/index.vue` consume the service. The dashboard
`app/pages/index.vue` adds Reports and Audit logs sections (gated by
`reports.view` and `audit_logs.view` respectively).

## Frontend integration

The Nuxt app calls all APIs through `app/services/api.ts` (an ofetch
wrapper that attaches the CSRF header) and typed domain wrappers such as
`app/services/academics.ts`, `finance.ts`, `admissions.ts`,
`communications.ts` and `events.ts`. Pages and components never call
`$fetch` directly for domain data. Admissions document downloads use
same-origin authenticated links built by `admissionsApi.documentUrl(...)`.

## Auditing

All Phase 3 mutations write an audit record (`writeAudit`) with
actions such as `academic_session.create`, `term.update`,
`class_subject.add` and `teacher_assignment.create`, attributed to
the authenticated user.

## Phase 12 — Hardening (Part A)

Part A closes two security/authorization gaps flagged as "deferred to
Phase 12" in earlier phases. No new routes, permissions or migrations
are introduced; existing endpoints gain an additive validation/scoping
layer.

### File-upload magic-byte content sniffing

`readUpload` (in `server/utils/multipart.ts`) now sniffs the leading
512 bytes of every uploaded file and rejects mismatches with the
declared MIME. This applies to all five upload routes: assignment
attachments, submissions, gallery images, learning resources and
admission documents.

- `sniffMagicBytes(bytes)` (`server/utils/uploads.ts`) returns a
  canonical MIME family for strong signatures: `application/pdf`,
  `image/png`, `image/jpeg`, `image/gif`, `image/webp`,
  `image/svg+xml`, `application/zip` (covers OOXML `.docx/.xlsx/.pptx`
  containers), `application/x-cfb` (legacy Office OLE),
  `application/x-msdownload` (MZ DOS/PE executables),
  `application/x-elf`, or `text/plain` (printable-ASCII heuristic). It
  returns `null` for unknown content.
- `assertSniffMatchesDeclared(sniffed, declaredMime)` throws
  `422 File content does not match the declared type.` when the sniffed
  family is incompatible with the declared MIME. Compatible = sniff is
  `null`; equals the declared MIME; is the ZIP container for a declared
  `application/vnd.openxmlformats-officedocument.*`; is the OLE
  compound for a declared legacy `application/msword` /
  `application/vnd.ms-excel` / `application/vnd.ms-powerpoint`; is
  `text/plain` for any `text/*`; or is `image/svg+xml` for a declared
  `image/svg+xml`. Everything else (e.g. an EXE sniffed under a
  declared `application/pdf`) is rejected.
- The existing declared-MIME + extension cross-check
  (`validateUpload`) is unchanged; the sniff is an additive
  defense-in-depth layer. Anti-malware scanning (a ClamAV/AV gateway)
  remains deferred.

### Row-level scoping (timetable, attendance, exams)

List endpoints were previously permission-gated but not scoped to the
caller's business identity, so a teacher could read the whole school's
timetable/attendance/exams and a student/parent could read other
people's records. They are now scoped via `resolveActorProfile(event,
staffPermission)` (`server/utils/auth/actor.ts`), cached per request.

| Endpoint | Staff marker | Teacher scope | Student scope | Parent scope |
| --- | --- | --- | --- | --- |
| `GET /api/v1/timetable` | `timetable.manage` | own entries (`teacherId = self`; a passed foreign `teacherId` is silently ignored) | classes they're actively enrolled in | children's enrolled classes |
| `GET /api/v1/attendance/sessions` | `attendance.approve` | classes they teach that session | their enrolled classes | children's classes |
| `GET /api/v1/attendance/report` | `attendance.approve` | must teach the requested class else `403` | must be enrolled else `403` | a child must be enrolled else `403` |
| `GET /api/v1/attendance/students/:id` | `attendance.approve` | student must be in a class they teach else `403` | only self (other id → `403`) | only own children else `403` |
| `GET /api/v1/exams` | `exams.create` | exams for classes they teach | their enrolled classes' exams | children's classes' exams |

Staff = admins (super_admin/admin roles) OR callers holding the staff
marker permission. Staff bypass row-level scoping and see everything;
their explicit query filters still apply. Exam score entry, result
publications and report-card paths were already scoped in Phase 7 and
are unchanged. Assignment/exam *create/update* flows keep their own
`getActor` (auth-based) resolution; only the shared list/read scoping
above is new.

### Tests

- `server/utils/__tests__/uploads.test.ts`: 18 new cases covering each
  recognised signature, the text/SVG heuristics, and the
  pass/reject matrix of `assertSniffMatchesDeclared`.
- `server/services/__tests__/schedule-scope.test.ts`: 8 cases for the
  pure `classifyActorScope` decision branches (staff / teacher /
  student / parent / none, and precedence rules).

## Phase 12 — Hardening (Part B)

Part B moves announcement notification fan-out off the publish request
and onto Cloudflare Queues, consumed inside the same Worker.

### Flow

1. `POST /api/v1/announcements/:id/publish` marks the announcement
   `published`, counts the audience recipients, and enqueues ONE message
   on the `NOTIFICATION_QUEUE` producer binding. The response keeps its
   `{ announcement, notified }` shape; `notified` is the targeted
   recipient count computed before fan-out.
2. Cloudflare delivers the batch to the Worker's `queue()` handler.
   Nitro's `cloudflare-module` runtime already exports that handler and
   re-emits the batch as the `cloudflare:queue` Nitro hook; the consumer
   is `server/plugins/cloudflare-queue.ts` (no custom Worker entry).
3. The consumer opens a short-lived Hyperdrive-backed client via
   `createWorkerDatabase()` (`server/utils/db.ts`), dispatches each
   message through `dispatchMessage()`
   (`server/services/notification-dispatch.ts`), and `ack()`s on
   success. A transient error calls `message.retry()` (redelivery with
   backoff); a malformed envelope (zod `ZodError`) is a poison message
   and is `ack()`ed so it cannot block the queue. The client is closed
   when the batch settles.

In plain Node dev (`nuxt dev`) there is no queue binding;
`publishAnnouncement` calls `dispatchAnnouncement` inline so
notifications are still created synchronously.

### Message contract

```json
{ "kind": "announcement.published", "announcementId": "<uuid>" }
```

Validated by `announcementPublishedMessageSchema` (zod). The consumer
re-reads the announcement from the id (audience/title/body are not
duplicated in the message). Only `announcement.published` exists today;
unknown kinds fail validation.

### Idempotency (at-least-once delivery)

Migration `0002_bright_betty_brant.sql` adds nullable
`notifications.announcement_id` plus a partial unique index
`notifications_user_announcement_idx ON (user_id, announcement_id)
WHERE announcement_id IS NOT NULL`. The consumer's INSERT ends with
`ON CONFLICT (user_id, announcement_id) WHERE announcement_id IS NOT
NULL DO NOTHING`, so a redelivered message (crash mid-batch, retry)
never creates duplicate rows. A no-op redelivery after the
announcement leaves `published` returns 0. Verified against local
PostgreSQL: first delivery inserted the recipient rows; an immediate
redelivery inserted 0.

### wrangler.toml

`[[queues.consumers]]` is declared for local (`sms-notifications-local`),
`env.staging` and `env.production` (`max_batch_size = 10`,
`max_batch_timeout = 5`), alongside the existing producers. Provision
per environment once: `wrangler queues create sms-notifications-staging`
/ `-production`. `wrangler deploy --dry-run` confirms the binding.

### Files

`database/schema/communication.ts` + migration 0002;
`server/services/notification-dispatch.ts` (envelope, audience SQL,
recipient count, idempotent fan-out, router);
`server/utils/notifications-queue.ts` (binding accessor + producer);
`server/utils/db.ts` (`createWorkerDatabase`);
`server/plugins/cloudflare-queue.ts` (consumer hook);
`server/services/communication.ts` (`publishAnnouncement` enqueues,
inline fallback); publish route passes the binding.

### Tests

`server/services/__tests__/notification-dispatch.test.ts` (17 cases):
envelope validation (object/JSON string, unknown kind, malformed/non-uuid
id, garbage), audience fragment parameter binding, recipient-count
coercion, idempotent INSERT SQL, stale/missing announcement behaviour,
and router branch selection against a mock Drizzle client.

## Phase 12 — Hardening (Part C / Option A)

Option A renders a PDF on report-card generate/publish, stores it in
R2, and adds an authorized download endpoint. No new migration, table
column, or permission — the existing `report_cards.object_key` column
and `report_cards.view` permission are reused. Options B
(Excel/.xlsx exports) and C (gallery image thumbnails) remain deferred.

### Flow

1. `POST /api/v1/students/:id/report-cards` runs
   `generateReportCard` (unchanged), then calls
   `storeReportCardPdf(event, card)` which renders the PDF via
   `renderReportCardPdf(card)`, writes it to the `R2_BUCKET` binding
   via `putObject` under a stable key
   (`report-cards/<sessionId>/<termId>/<studentId>/<cardId>.pdf`),
   and persists the key on the row via `setReportCardObjectKey`. The
   response re-fetches the card so `objectKey` reflects what was
   stored.
2. `POST /api/v1/report-cards/:id/publish` runs `publishReportCard`
   (unchanged), then calls `storeReportCardPdf` again so the stored
   PDF reflects the published status and any updated remarks. The same
   stable key is reused (R2 puts overwrite).
3. `GET /api/v1/report-cards/:id/pdf` authorises via
   `requirePermission('report_cards.view')`, resolves the actor with
   `getActor`, and calls `getReportCard(id, actor)` — which enforces
   own/children + published-only access for non-staff callers (404
   when missing, 403 when forbidden). When `objectKey` is null it
   returns 404 ("Report card PDF has not been generated."). Otherwise
   it streams the object from R2 via `streamObject` with
   `Content-Type: application/pdf` and a
   `Content-Disposition: attachment; filename=report-card-<admissionNumber>.pdf`
   header.

### Plain Node dev

`putObject` throws 503 when the `R2_BUCKET` binding is absent
(`nuxt dev`). `storeReportCardPdf` swallows that specific 503 and
leaves `objectKey` null — generation/publish still succeed and return
the card; the download endpoint then returns 404. Use `npm run cf:dev`
or staging/prod to actually store and serve PDFs.

### Files

`server/utils/pdf/report-card.ts` (pure `renderReportCardPdf`,
`buildReportCardObjectKey`, `storeReportCardPdf` R2 orchestrator);
`server/services/exams.ts` (`setReportCardObjectKey`);
`server/api/v1/students/[id]/report-cards.post.ts` +
`server/api/v1/report-cards/[id]/publish.post.ts` (wired);
`server/api/v1/report-cards/[id]/pdf.get.ts` (download);
`server/utils/storage.ts` (`putObject` widened to
`ArrayBuffer | ArrayBufferView` so a `Uint8Array` can be passed
directly).

### Tests

`server/utils/pdf/__tests__/report-card.test.ts` (15 cases): object-key
build/stability/character stripping; PDF magic header; single page for
an empty card; header/student-block/totals/remarks rendering; empty
subject state; subject table with scores + score breakdown; several
table-only subjects on one page; pagination for 30 subjects; null
optional fields; omission of absent sections; long-name truncation; and
long-remark wrapping. Text assertions inflate pdf-lib's
FlateDecode-compressed streams and decode the `<hex> Tj` text operands
(standard Helvetica fonts) — no extra text-extraction dependency.

### Known limitations

- Standard Latin fonts (Helvetica) only; non-Latin student names may
  not render correctly. Unicode font embedding (bundling a TTF and
  `embedFont`) is deferred.
- PDF storage requires the `R2_BUCKET` binding; plain `npm run dev`
  cannot store or serve PDFs. Use `npm run cf:dev` or staging/prod.
- The PDF is regenerated only on generate/publish — editing a
  published card's remarks without re-publishing leaves a stale PDF
  (matches the publish-gated access model).

## Phase 12 — Hardening (Part C / Option B)

### xlsx exports

Every existing CSV report endpoint now accepts
`?format=json|csv|xlsx` (unknown values return `422` instead of
silently falling back to JSON):

| Endpoint | Permissions (non-json) |
|---|---|
| `GET /api/v1/reports/attendance` | `reports.view` + `reports.export` |
| `GET /api/v1/reports/enrollments` | `reports.view` + `reports.export` |
| `GET /api/v1/reports/admissions` | `admissions.view` + `reports.export` |
| `GET /api/v1/audit-logs` | `audit_logs.view` + `reports.export` |
| `GET /api/v1/students` | `students.view` + `students.export` |
| `GET /api/v1/finance/outstanding` | `invoices.view` + `finance.export` |

xlsx workbooks are generated edge-side by `write-excel-file`
(universal build — no Node/`fs`/Web Worker dependencies; fflate is
bundled inline) and sent as
`application/vnd.openxmlformats-officedocument.spreadsheetml.sheet`.
The header row is bold; money/score values remain **text cells** so
NUMERIC precision is never lossy-converted in Excel.

Exam score sheets (xlsx only — no csv):

- `GET /api/v1/exams/:id?format=xlsx` — requires `exams.view` plus
  `reports.export`. Columns: admission number, student name, subject
  code, subject name, max score, score, grade; ordered by admission
  number then subject name. `json`/no format returns the normal exam
  document; any other format value is a `422`.

### Admissions pipeline report

- `GET /api/v1/reports/admissions` — `admissions.view`
  (`reports.export` for csv/xlsx). Optional `sessionId`,
  `intendedClassId`. Returns one row per pipeline stage in workflow
  order (`applied → documents_submitted → under_review →
  assessment_scheduled → assessed → accepted → rejected →
  waitlisted → admitted → enrolled → withdrawn`) with a zero-filled
  count, plus a `total`. The xlsx/csv render appends a `Total` row.

### Audit certificate

- `GET /api/v1/reports/audit-certificate` — requires both
  `audit_logs.view` and `reports.export`; streams an A4 PDF
  (`application/pdf`, inline). Optional filters: `action`,
  `resource`, `userId`, `dateFrom`, `dateTo` (same date semantics as
  the audit-log list). The certificate contains the generation
  timestamp and requesting actor, the exact scope/filter window, the
  total/earliest/latest record counts, a per-action breakdown table
  (paginated), an append-only statement, and a point-in-time
  reference string. It is rendered on demand from live aggregates and
  is **not** persisted to R2.

## Phase 12 — Hardening (Part C / Option C)

### Gallery thumbnails

- `GET /api/v1/gallery/albums/:id/images/:imageId/thumbnail` —
  requires `gallery.view` (the same permission as the full image).
  Streams a derived JPEG thumbnail (`image/jpeg`, disposition
  `inline`, `Cache-Control: private, max-age=31536000, immutable`).

Behavior:

- Thumbnails are generated on-Worker with WASM codecs
  (`@jsquash` mozjpeg/PNG/libwebp/resize). Raster JPEG, PNG and WebP
  sources wider than 480 px are downscaled (lanczos3, quality 82) and
  re-encoded as JPEG. Images at or below the cap are never upscaled.
  GIF and SVG are intentionally not thumbnailed.
- **Eager generation at upload**: when a supported image is posted to
  `POST /api/v1/gallery/albums/:id/images`, the thumbnail is produced
  best-effort and stored in R2 alongside the original at a
  deterministic key (`<object-key>.thumb.jpg`, recorded in
  `thumb_object_key`). Any failure is swallowed; the upload still
  succeeds.
- **Lazy backfill on GET**: rows with a null `thumb_object_key`
  (legacy rows or eager-generation failures) are backfilled on the
  first authorized thumbnail request.
- **404 fallback**: when no thumbnail can exist (GIF/SVG), the source
  bytes are missing, or processing fails, the endpoint returns `404`
  with `{ "error": "No thumbnail is available for this image." }`; the
  gallery UI then loads the original image URL. A stored key whose R2
  object is missing triggers one regeneration attempt before 404.
- The original R2 object remains the source of truth; the thumbnail is
  an immutable, regenerable cache and is deleted together with its
  image (and with album deletion).
- Generation adds WASM CPU time to uploads of supported images; source
  dimensions are capped at 10,000 px to bound memory use.

## Phase 14A — Admin foundation: school settings + logo

Settings are key/value rows in the `school_settings` table
(`school.<field>` keys) mapped to one typed object by
`server/services/school-settings.ts`. Reads are served through a single
KV cache entry (`cache:school:settings`, 60 s TTL, fail-open; unbound in
plain Node dev); every write invalidates the entry and re-reads.

### Settings object

- `name`, `motto`, `address`, `email`, `phone`, `logoKey`,
  `primaryColor`, `secondaryColor` — identity/branding (public subset).
- `currency`, `bankName`, `accountName`, `accountNumber`,
  `academicYearStartMonth` — finance/academic (admin only).

### Endpoints

- `GET /api/v1/my/school-settings` — any authenticated user; returns the
  public branding/identity subset (never bank details).
- `GET /api/v1/school-settings` — requires `school.settings.view`;
  returns the full object.
- `PUT /api/v1/school-settings` — requires `school.settings.update`;
  zod-validated partial update (`schoolSettingsUpdateSchema`); fields
  absent from the body are untouched; audited
  (`school_settings.update`).
- `POST /api/v1/school-settings/logo` — requires
  `school.settings.update`; `multipart/form-data` with a single `file`
  part. Stores the bytes in R2 FIRST (`school/logo/<uuid>-<name>`,
  validated as the `school_logo` category), then repoints
  `school.logo_key` and deletes the previous object best-effort. Returns
  the full settings object. On metadata failure the newly stored object
  is rolled back. Audited (`school_settings.logo.upload`).
- `GET /api/v1/school-settings/logo` — any authenticated user; streams
  the current logo inline (`Content-Disposition: inline`,
  `Cache-Control: private, max-age=300`). `404` when no logo is set or
  the stored object is missing. The URL is constant while the object key
  changes on replacement, hence the short cache TTL; the settings UI
  appends `?v=<timestamp>` after a change to bust it.
- `DELETE /api/v1/school-settings/logo` — requires
  `school.settings.update`; clears `school.logo_key`, deletes the R2
  object best-effort, audited (`school_settings.logo.remove`); returns
  the full settings object.

### Logo upload envelope (`school_logo` category)

- Raster images only: `image/png`, `image/jpeg`, `image/webp`,
  `image/gif`. SVG is deliberately rejected because the logo is served
  inline on authenticated pages. Declared MIME + filename extension are
  cross-checked and the leading bytes undergo the Phase 12 magic-byte
  sniff (an executable renamed `.png` returns `422`).
- Size cap: 5 MB. Empty files and non-multipart requests return `422`.
- CSRF: the POST/DELETE require the double-submit `x-csrf-token` header;
  without it they return `403` (same as every state-changing endpoint).

### Seeding

`database/seed-d1.ts` seeds the real school logo
(`database/seed-assets/vcs-logo.jpeg`, the school branding supplied by
the project owner — not student data) into local R2 at
`school/logo/vcs-logo.jpeg` and sets `school.logo_key`. It skips when a
key is already set, so re-runs never clobber a UI-uploaded logo; the
D1-only catalog in `database/seeds/index.ts` deliberately omits
`school.logo_key`. Production logo is set through the Settings UI (the
seeder only ever runs against local emulation). Plain Node `nuxt dev`
has no R2 binding, so uploads/serve require `npm run cf:dev` or
production.

## Phase 14B — Admin foundation: documents module

A staff document library: R2 object storage with D1 metadata, served
only through the authorized download endpoint (no public bucket URLs).
The table follows the v2 spec's polymorphic `owner_type` / `owner_id`
design; Phase 14B ships the school-wide library (`owner_type='school'`,
`owner_id=null`), with the same columns available for per-staff
attachment (`owner_type='staff'`, `owner_id=staff_profiles.id`).

### Table `documents`

`id, owner_type, owner_id, object_key, file_name, mime_type, size_bytes,
title, description, category, visibility, created_by_id, created_at,
updated_at` with indexes on `(owner_type, owner_id)`, `visibility`,
`category`, and a CHECK `visibility IN ('staff','admin')`.

### Permissions

- `documents.view` — admins (super_admin/admin) and teachers. Students
  and parents have no access.
- `documents.manage` — admins only (super_admin/admin; admin inherits
  via the ALL-minus-exclude rule). Teachers can list/download staff
  documents but cannot upload, edit or delete.

### Visibility model

- `visibility='staff'` — any authenticated staff member (admin or
  teacher) can list/read/download.
- `visibility='admin'` — admins only. A teacher requesting an
  admin-only document gets `404` (not `403`) so existence is not
  leaked; the list endpoint filters it out entirely.
- Visibility is enforced in both the list and the single-read/download
  paths.

### Endpoints

- `GET /api/v1/documents` — requires `documents.view`. Query filters:
  `ownerType`, `ownerId`, `category`, `visibility`, `search` (title +
  description), plus the standard `page`/`perPage`/`sort`/`order`.
  Returns `{ data: DocumentListItem[] }`. Non-admin callers are scoped
  to `visibility='staff'` regardless of the `visibility` filter.
- `POST /api/v1/documents` — requires `documents.manage`;
  `multipart/form-data` with a `file` part plus `title` (required),
  `description`, `category`, `visibility` (default `staff`),
  `ownerType` (default `school`), `ownerId`. Storage-first: bytes go to
  R2 at `documents/<ownerType>/<ownerId|school>/<uuid>-<name>` under
  the `school_document` upload category (25 MB, full document MIME
  range, magic-byte sniff), then the D1 row is inserted and audited
  (`document.upload`). On metadata failure the R2 object is rolled
  back. Returns the created `DocumentListItem`.
- `GET /api/v1/documents/:id` — requires `documents.view`; returns the
  document metadata (no bytes).
- `GET /api/v1/documents/:id/download` — requires `documents.view`;
  streams the object with `Content-Disposition: attachment` and the
  stored filename. `404` if the row or R2 object is missing.
- `PUT /api/v1/documents/:id` — requires `documents.manage`; partial
  update of `title`, `description`, `category`, `visibility` only
  (file bytes are immutable — replace by delete + re-upload). Bumps
  `updated_at`; audited (`document.update`).
- `DELETE /api/v1/documents/:id` — requires `documents.manage`; asserts
  R2 availability first, deletes the D1 row, purges the R2 object,
  audited (`document.delete`). Returns `{ ok: true }`.

### Upload envelope (`school_document` category)

- Full document MIME range: PDF, Office (doc/docx/xls/xlsx/ppt/pptx),
  text, and raster images. 25 MB cap. Magic-byte sniff applies — an
  executable renamed `.pdf` returns `422` ("File content does not match
  the declared type").
- CSRF: POST/PUT/DELETE require the double-submit `x-csrf-token`
  header; without it they return `403`.

### Seeding

No document rows are seeded — documents are admin-generated content.
A fresh database (or one seeded before 14B) must be re-seeded
(`npm run db:seed`) to add the `documents.view`/`documents.manage`
permission rows and the teacher role assignment. Plain Node
`nuxt dev` has no R2 binding, so upload/download require
`npm run cf:dev` or production (same as gallery/resources/logo).

## Phase 14C — Admin foundation: inventory ledger

A stock catalog of books and equipment. Pure D1 (no R2, no file
upload), bulk-quantity tracking. Loans/check-out to students are a
later increment and are intentionally out of scope here.

### Table `inventory_items`

`id, name, item_type, category, identifier, quantity,
available_quantity, location, condition, status, notes, created_by_id,
created_at, updated_at`.

- `item_type` CHECK IN (`book`,`equipment`).
- `condition` CHECK IN (`new`,`good`,`fair`,`poor`,`damaged`),
  default `good`.
- `status` CHECK IN (`active`,`retired`), default `active`.
- Unique index on `(item_type, identifier)` — an ISBN/asset tag is one
  catalog row per type. NULL identifiers never conflict (SQLite treats
  NULLs as distinct), so items without an identifier can repeat.
- Indexes on `item_type`, `category`, `status`.
- Stock invariant (enforced in the service, not just by a CHECK):
  `0 <= available_quantity <= quantity`.

### Permissions

- `inventory.view` — admins and teachers. Students and parents have no
  access.
- `inventory.manage` — admins only. Teachers can browse but cannot
  create/update/delete.

### Endpoints

All list/create/update/delete use the standard CSRF double-submit for
state-changing methods (`403` without `x-csrf-token`).

- `GET /api/v1/inventory` — requires `inventory.view`; paginated
  `{ data, meta }`. Query filters: `itemType`, `category`, `status`,
  `condition`, `search` (matches name, identifier, category) plus
  `page`/`perPage`/`sort`/`order`. Each `data[]` item includes
  `createdByName` (uploader).
- `POST /api/v1/inventory` — requires `inventory.manage`. JSON body
  (not multipart):
  - `name` (required, ≤255), `itemType` (default `book`), `category`,
    `identifier`, `location`, `notes` (blank strings normalized to
    null), `quantity` (int ≥1), `availableQuantity` (int 0..quantity;
    defaults to `quantity` when omitted), `condition` (default
    `good`), `status` (default `active`).
  - Returns `201` + the created item; audited `inventory.create`.
  - `422` for failed validation, including `availableQuantity >
    quantity`; a duplicate `(itemType, identifier)` returns `422` with
    a field error on `identifier`.
- `GET /api/v1/inventory/:id` — requires `inventory.view`; returns one
  item. Malformed UUID → `422`; well-formed but unknown id → `404`.
- `PUT /api/v1/inventory/:id` — requires `inventory.manage`; partial
  update of any editable field. `quantity`/`availableQuantity` are
  merged with the existing row before the invariant is re-checked, so
  lowering total below current available (or raising available above
  total) returns `422`; bumps `updated_at`; audited
  `inventory.update`.
- `DELETE /api/v1/inventory/:id` — requires `inventory.manage`;
  intended for erroneous entries (normal decommissioning uses
  `status='retired'`). Audited `inventory.delete`; returns
  `{ ok: true }`.

### Seeding

No item rows are seeded — inventory is staff-entered data. A database
seeded before 14C must be re-seeded (`npm run db:seed`) to add the
`inventory.view`/`inventory.manage` permission rows and the teacher
`inventory.view` grant. Unlike documents/gallery this module is pure
D1, so it also works under plain `nuxt dev` (no R2 binding needed).

## Phase 14D — Expanded financial reports ✅

Read-only staff-only analytics over issued / partially_paid / paid
invoices (drafts and voided are excluded, matching
`GET /finance/summary`). No schema change and no new permissions —
these reports reuse the existing finance permission slugs.

### Access model (important)

The JSON endpoints require `invoices.view`, but **parents also hold
`invoices.view`** so they can view their own children's fees. Because
these are school-wide aggregates, the service additionally requires a
finance staff actor (`getFinanceActor(...).isStaff` — admin or a holder
of a finance write/export slug). Parents therefore receive `403` from
these endpoints despite holding `invoices.view`; teachers lack
`invoices.view` entirely and are rejected at the permission gate. The
`csv`/`xlsx` formats require `finance.export`.

### Endpoints

Common response envelope: `{ data: { filters, totals, data } }`, where
`filters` echoes the applied filters (`null` when absent) and `totals`
is `{ billed, collected, outstanding, invoiceCount }`. All JSON money
values are **INTEGER kobo**. Query filters are optional UUIDs
(`422` on malformed values; unknown keys stripped).

- `GET /api/v1/reports/finance/fee-purposes` — filters `sessionId`,
  `termId`, `classId`. One row per fee purpose:
  `{ purpose, lineCount, invoiceCount, billed, collected,
  outstanding }`. The purpose is the linked fee item name, falling
  back to the invoice line description. Payments are recorded against
  invoices (not lines), so collected/outstanding are **allocated** to
  purposes in proportion to each line's share of the invoice total
  using a largest-remainder split that is exact to the kobo (all
  allocations sum to `amount_paid`). Per-purpose `billed` is the gross
  line charge (subtotal) and therefore excludes invoice-level
  discount/tax; rows always balance as billed = collected +
  outstanding. Rows are ordered by billed descending.
- `GET /api/v1/reports/finance/by-class` — filters `sessionId`,
  `termId`. One row per class: `{ classId, className, invoiceCount,
  studentCount, billed, collected, outstanding }`. The class is the
  student's **active** enrollment in the invoice's own session;
  students without one are grouped in a trailing `Unassigned` row
  (`classId: null`). Duplicate active enrollments for the same
  student/session resolve deterministically to one class. Billed uses
  invoice totals (discount/tax included).
- `GET /api/v1/reports/finance/by-term` — filters `sessionId`,
  `classId`. One row per term: `{ termId, termName, invoiceCount,
  studentCount, billed, collected, outstanding }`. Invoices without a
  term appear in a trailing `Unassigned term` row (`termId: null`);
  assigned terms order by term start date then sequence.

### Exports

All three endpoints accept `?format=csv|xlsx` (requires
`finance.export`; unknown format → `422`). Spreadsheet columns render
money as 2-decimal naira strings under `(NGN)` headers (e.g.
`57500.00`), while the JSON form stays kobo integers. Filenames:
`finance-by-fee-purpose.csv/.xlsx`, `finance-by-class.*`,
`finance-by-term.*`.

### UI

The staff financial section on `/reports` (page itself requires
`reports.view`) shows shared session/term/class filters plus the three
tables with totals and per-table CSV/XLSX buttons. The section is only
rendered for finance staff (`invoices.create`, `fees.manage_structure`,
`payments.record`, or `finance.export`) — teachers and parents never
see it.

## Phase 15 — Payments: Paystack + QR codes ✅

Hosted-redirect Paystack checkout plus bank-transfer QR codes, and
branded PDF receipts for every verified payment. No schema change (the
`payments` table already carried `provider_reference`, a unique
`idempotency_key` and `webhook_payload`) and no new permissions —
parents/students reuse `invoices.view` / `payments.view` /
`receipts.view`. All money is INTEGER kobo end-to-end; PDF money is
rendered ASCII-safe (`NGN 150,000.00`) because standard PDF fonts
cannot encode `₦`.

### Online checkout (Paystack hosted redirect)

The server initializes the transaction and the parent is redirected to
Paystack's hosted checkout — no public key and no third-party JS in the
app. **The browser callback alone never verifies a payment**: both the
callback page and the webhook re-verify server-side against Paystack
(`GET /transaction/verify/:reference`) and require an exact kobo amount
match, `currency == NGN`, and `status == success` before any accounting
runs.

- `GET /api/v1/payments/paystack/config` → `{ enabled: boolean }`. Any
  authenticated user; `enabled` is false when `PAYSTACK_SECRET_KEY` is
  not configured, and the whole online-payment UI hides itself
  (graceful no-key mode).
- `POST /api/v1/payments/paystack/initialize` — `payments.view`;
  parent/child scope enforced. Body `{ invoiceId, amount }` (integer
  kobo, `5000` minimum, ≤ invoice balance; invoice must be `issued` or
  `partially_paid`). Creates the pending payment
  (`method: online_gateway`, our `PAY-YYYY-NNNN` reference,
  `providerReference` = `VCS-{invoiceNumber}-{10 hex}`,
  `idempotencyKey` = `paystack:{reference}`) and returns
  `{ authorizationUrl, reference }`. Audited (`payment.initialize`).
- `POST /api/v1/payments/paystack/verify` — `payments.view`,
  parent-scoped (404 for other people's references). Body
  `{ reference }`. Idempotent: an already-verified payment returns
  `alreadyVerified: true` unchanged; amount/currency mismatch leaves
  the payment pending and returns a conflict. On success the shared
  verification batch runs exactly once (payment → verified with
  `paidAt`, invoice amountPaid/balance/status, receipt row). Audited
  (`payment.verify` / `payment.verify-attempt`).
- `POST /api/v1/payments/paystack/webhook` — **unauthenticated**;
  guarded by the `x-paystack-signature` HMAC-SHA512 hex of the raw body
  (timing-safe compare, fail-closed; bad signature → 403). Only
  `charge.success` is processed; everything else is acked. The handler
  always returns 200 after a valid signature (unknown references and
  replays are no-ops) so Paystack does not retry forever, and stores
  the raw payload on the payment's `webhookPayload`.

Callback URL derives from the request origin (`/payments/callback`) —
no domain is hard-coded. Secrets: `PAYSTACK_SECRET_KEY` via
`wrangler secret put` per environment or `app/.env` locally; never in
`wrangler.toml` or the client bundle.

### Branded PDF receipts

- `GET /api/v1/payments/{id}/receipt/download` — `receipts.view`,
  parent/child scope enforced via the existing finance reads. Lazily
  renders the branded A4 PDF on first request (school name/motto/colour
  and bank block — bank details appear only when configured — item
  table, totals, verification QR carrying receipt/payment references
  and amount), stores it in R2 at `receipts/{receiptNumber}.pdf`,
  persists `payment_receipts.object_key`, and streams
  `Content-Type: application/pdf` as an attachment. Later downloads
  serve the stored object. Audited (`receipt.download`).

### Bank-transfer QR codes

Pure-JS QR (`qrcode/lib/browser.js`) — SVG for browsers, vector
rectangles embedded in the receipt PDF (no PNG/canvas in Workers).
Payloads are plain text, human-verifiable (no proprietary bank QR
standard assumed).

- `GET /api/v1/finance/office-qr.svg` — `payments.view`. Static office
  QR encoding the school's bank details from Settings. 404 when bank
  details are not configured. `Cache-Control: private, max-age=300`.
- `GET /api/v1/finance/bank-details` — `payments.view`. JSON
  `{ bankName, accountName, accountNumber }` for the billing page's
  bank-transfer card (bank details stay off the public settings
  surface).
- `GET /api/v1/invoices/{id}/qr.svg` — `payments.view`, parent/child
  scope enforced (404 for out-of-scope invoices). Dynamic per-invoice
  QR: bank details + invoice number as the transfer reference + current
  balance as the amount due. 404 when bank details are not configured;
  `Cache-Control: private, no-store` (balance is dynamic).

Billing UI: the bank-transfer card + office QR render on `/billing`
whenever bank details exist; each payable invoice's detail drawer shows
the per-invoice QR — beside the Pay Online form when Paystack is
configured, as the primary path otherwise.

## Phase 16 — Dedicated role portals ✅

Student, parent and teacher self-service portals at `/portal/*`, plus
two teacher tools: multi-subject CSV bulk score entry and lesson notes
with attachments. Owner decisions baked in: login redirects by primary
role (student/parent/teacher → their portal home; staff/admin keep the
dashboard) are **UX only** — every endpoint still enforces
server-side authorization; enrollment is **view-only** in portals; CSV
score entry is **multi-subject**; lesson notes are text + R2
attachments.

### Student portal

- `GET /api/v1/students/me/dashboard` — `dashboard.view`; the studentId
  is resolved from the actor (never the client; 404 when no student
  profile is linked). Aggregated landing payload: profile, active
  enrollment (current session), full-week timetable, pending
  assignments, 5 recent announcements, up to 10 recent exam scores —
  each row surfaced only when the exam's session/term/class has a
  `published` result_publications entry (NULL-safe term/section match)
  — and the current-term attendance summary + 5 most recent days.
- `GET /api/v1/students/me/enrollments` — `dashboard.view`; the
  student's full enrollment history, newest first (view-only per owner
  decision; registration stays with staff).

### Parent portal

- `GET /api/v1/parents/me/overview` — `dashboard.view`; per-child
  snapshot for the parent home: current session/term, and per child
  `{ progress (current-term published results or null), cumulativeAverage
  (mean of published report-card averages, ×100 ints rendered as
  decimal), attendance summary, per-child outstanding fees
  (issued/partially_paid invoices, overdue count) }`. Children are
  resolved from the actor; a child failing one sub-query yields
  null/empty for that slice instead of failing the whole overview.
- `GET /api/v1/parents/me/teachers` — `dashboard.view`; the teachers of
  the parent's children, deduped across class/subject assignments for
  the children's active-enrollment sessions. `userId` is the teacher's
  linked login account (the message recipient); null when the teacher
  has no user account (listed but not selectable). Parent of no
  children → empty list.

### Teacher portal

- `GET /api/v1/teachers/me/performance` — `exam_results.view`; query
  `{ classId (required), sessionId?, subjectId? }`. Published-score
  aggregates per exam/subject: student count, average/highest/lowest
  (×100 ints as decimal strings) and grade distribution. Non-admin
  staff must hold a class assignment for the requested class; admins
  may inspect any class.

### Multi-subject CSV bulk score entry (teacher tool)

The CSV is parsed **client-side** (dependency-free RFC4180 parser in
`app/shared/utils/csv.ts`: quoted fields, embedded commas/newlines/
escaped quotes, CRLF/LF/CR) into `{ admission_number, subject_code,
score }` rows; the server then validates **per row** so one bad line
never 400s the whole file. Transport schema is deliberately lenient
(strings, ≤1000 rows); all business validation is per-row:

order — missing cells → score format (`-?\d{1,5}(\.\d{1,2})?`, ≤2
decimals) → enrollment lookup by admission number → exam-subject lookup
by exact subject code (trim; NULL codes never match) → per-subject
assignment (non-admin: teacher must be assigned to the subject for the
class; `section_id IS NULL` matches any section; `sections` containing
NULL covers all) → negative score → over max → **duplicates last**
(`Duplicate of row N.`; the key is registered only for rows that would
actually be committed, so an invalid row never masks a later valid
row) → grade via the active grading scale.

Both endpoints reuse the canonical enter-path semantics: admins bypass
assignment checks; teachers need class-level + per-subject/section
assignment; the exam must be `open` and the term's results must not be
published (`assertScoresUnlocked` → 409). Upserts target
`(exam_subject_id, student_id)` via one chunked D1 batch (implicit
transaction, ≤100 statements); `entered_by_id` = the acting teacher
(null for admin).

- `POST /api/v1/exam-results/bulk-preview` — `exam_results.enter`;
  body `{ examId, rows: [{ admissionNumber, subjectCode, score }] }`.
  Returns `{ exam, rows: [{ rowNumber, admissionNumber, subjectCode,
  score, ok, error, studentId, studentName, examSubjectId, subjectName,
  maxScore, grade }], summary: { total, valid, invalid } }` — no writes.
- `POST /api/v1/exam-results/bulk` — same body + response plus
  `committed: N`; commits only `ok` rows atomically. Audited
  (`exam_score.bulk_csv_enter`).

Portal UI `/portal/teacher/scores`: open-exams picker, template CSV
download (example rows per subject), client-side parse + preview table
(green OK with grade/max, red per-row errors), then commit.

### Lesson notes (teacher tool, migration 0003)

`lesson_notes` (teacher-owned; class/subject/session required, term +
week optional, title ≤200, content ≤20000) + `lesson_note_files`
(R2 metadata; objects under the `lesson-notes/` prefix, 25 MB cap,
magic-byte-validated upload). New permissions `lesson_notes.view` +
`lesson_notes.manage` (teacher + admin roles via the seed catalog).
Scoping: teachers see/manage **only their own** notes; admins read and
manage all (but **cannot author** — `teacher_id` is NOT NULL);
other staff see an empty list / 404 out-of-scope (no existence
probing); parents have no access at all. Out-of-scope and missing notes
both return 404 `Lesson note not found.`

- `GET /api/v1/lesson-notes` — `lesson_notes.view`; filters
  `{ classId?, subjectId?, sessionId?, termId? }`, newest first.
  Staff callers with `lesson_notes.manage` (e.g. admin) see all notes;
  plain-view staff see only their own (teachers) or nothing.
- `POST /api/v1/lesson-notes` — `lesson_notes.manage`; teachers only
  (403 otherwise). Body `{ classId, subjectId, sessionId, termId?,
  week?, title, content }`. Audited (`lesson_note.create`).
- `GET /api/v1/lesson-notes/{id}` — `lesson_notes.view`; 404 when
  missing or out-of-scope.
- `PATCH /api/v1/lesson-notes/{id}` — `lesson_notes.manage`; owner or
  admin only (403 for other teachers). Partial update, at least one
  field. Audited (`lesson_note.update`).
- `DELETE /api/v1/lesson-notes/{id}` — `lesson_notes.manage`; owner or
  admin only. Deletes the note (files CASCADE) and every R2 object.
  Audited (`lesson_note.delete`).
- `POST /api/v1/lesson-notes/{id}/files` — `lesson_notes.manage`;
  multipart field `file` (25 MB cap, category
  `lesson_note_attachment`). Stored in R2 at
  `lesson-notes/{noteId}/{uuid}/{fileName}`; metadata row insert failure
  cleans up the uploaded object. Audited (`lesson_note_file.upload`).
- `GET /api/v1/lesson-notes/{id}/files/{fileId}` — `lesson_notes.view`
  (parent attempts → 403 at the permission gate); authorized streaming
  download with the original file name/mime type — **never** a public
  r2.dev URL.
- `DELETE /api/v1/lesson-notes/{id}/files/{fileId}` —
  `lesson_notes.manage`; owner or admin only; R2 checked available
  before the DB delete so metadata and bytes do not diverge. Audited
  (`lesson_note_file.delete`).

Portal UI `/portal/teacher/lesson-notes`: session/class filters, editor
overlay with term/week, attachment upload/download/remove, Edit/Delete
gated on `lesson_notes.manage`.


## Phase 17 — Communication channels (email / SMS / notifications) ✅

Resend for email, Termii for Nigerian SMS. Four event triggers:
announcement published, result published, payment verified, daily fee
reminder. Per-user preferences (5 booleans) gate each channel. Public
newsletter subscribe/unsubscribe. No digest (owner decision). All
external delivery attempts are tracked in `notification_deliveries`
(idempotent: skip if a `sent` row already exists for the same
notification + channel + recipient).

### Migration 0004

Three tables: `notification_deliveries` (one row per external channel
attempt — `notification_id` nullable for standalone sends, `channel`
email|sms, `provider` resend|termii, `status` pending|sent|bounced|
failed), `user_notification_preferences` (per-user PK, 5 booleans all
default 1/true), `newsletter_subscriptions` (public, unique email,
status subscribed|unsubscribed).

### Notification preferences

- `GET /api/v1/me/notification-preferences` — any authenticated user;
  returns the 5 booleans (defaults to all-true when no row exists).
- `PATCH /api/v1/me/notification-preferences` — any authenticated
  user; partial update, at least one field required. Audited
  (`notification_preference.update`).

Fields: `announcementEmail`, `feeReminderEmail`,
`resultPublishedEmail`, `paymentReceiptEmail`, `urgentSms`.

### Newsletter (public)

- `POST /api/v1/newsletter/subscribe` — **unauthenticated**; body
  `{ email, name? }`. Idempotent: already-subscribed → 200 unchanged;
  unsubscribed → re-subscribes. Rate-limited 5/5min per IP.
- `POST /api/v1/newsletter/unsubscribe` — **unauthenticated**; body
  `{ email }`. 404 if email not in the list.
- `GET /api/v1/admin/newsletter-subscriptions` — `newsletter.view`;
  paginated `{ status?, page, perPage }`.

### Event-driven notification triggers

All triggers fan out via `NOTIFICATION_QUEUE` (at-least-once delivery,
idempotent on redelivery). When the queue binding is absent (plain
`nuxt dev`), announcement fan-out falls back to synchronous inline
dispatch.

- **Announcement published** (`kind: 'announcement.published'`): creates
  in-app `notification` rows for all active users matching the audience
  filter; then sends email (Resend, gated on
  `announcement_email` pref) and SMS (Termii, audiences all/parents/
  teachers only, gated on `urgent_sms` pref + `users.phone`) to each
  recipient. SMS/email deliveries are standalone (no `notificationId`)
  so redelivery could duplicate them — accepted in 17A design.
- **Result published** (`kind: 'result.published'`,
  `{ publicationId }`): parents of every student in the published
  class/session/term; in-app `result_published` row per
  (parent, student), link
  `/portal/parent/report-cards?publication=<id>&student=<id>`; email
  via `resultPublishedEmail` template; SMS via
  `resultPublishedSms` template. Triggered by
  `POST /api/v1/exam-results/:id/publish`.
- **Payment verified** (`kind: 'payment.verified'`,
  `{ paymentId }`): parents of the student; in-app `payment_receipt`
  row, link `/portal/parent/fees?payment=<id>`; email via
  `paymentReceiptEmail` template. No SMS for payments. Triggered by
  Paystack verify (both callback and webhook paths).
- **Fee reminders** (daily cron `send-fee-reminders`): queries overdue
  invoices (`status IN ('issued','partially_paid','overdue') AND
  balance > 0 AND due_date < today`); consolidated per parent (one
  in-app `fee_reminder` row + one email listing all overdue invoices);
  SMS via `feeReminderSms` template. EDGE_KV gate
  (`cron:fee-reminders:YYYY-MM-DD`) ensures once-per-day; per-parent
  link marker (`?reminder=<date>`) makes mid-run crash re-runs safe.

### Queue message contract

Zod discriminated union in `notification-dispatch.ts`:

| Kind | Payload | Handler |
|---|---|---|
| `announcement.published` | `{ announcementId }` | `dispatchAnnouncement` |
| `result.published` | `{ publicationId }` | `dispatchResultPublished` |
| `payment.verified` | `{ paymentId }` | `dispatchPaymentVerified` |
| `email.send` | `{ to, subject, html, text, notificationId? }` | `dispatchEmailSend` |
| `sms.send` | `{ to, text, notificationId? }` | `dispatchSmsSend` |

Malformed/unknown messages are acked as poison (no retry). Transient
(DB) failures trigger `message.retry()`.

### Cron triggers

`nuxt.config.ts` `scheduledTasks`:
```text
*/5 * * * *  publish-scheduled-announcements, send-fee-reminders
```

`send-fee-reminders` self-gates to once per UTC day via EDGE_KV.
`publish-scheduled-announcements` publishes due scheduled
announcements (unchanged from Phase 13).

### Environment

| Variable | Purpose | Where |
|---|---|---|
| `RESEND_API_KEY` | Resend API key | `.dev.vars` / `wrangler secret put` |
| `SEND_FROM_EMAIL` | From address | `.dev.vars` / `wrangler secret put` |
| `TERMII_API_KEY` | Termii API key | `.dev.vars` / `wrangler secret put` |
| `TERMII_SENDER_ID` | SMS sender name (≤11 chars) | `.dev.vars` / `wrangler secret put` |
| `SCHOOL_NAME` | Branding (email/SMS) | optional, from school settings |
| `SCHOOL_MOTTO` | Branding (email footer) | optional |
| `SCHOOL_PRIMARY_COLOR` | Branding (email accent) | optional, default `#1a237e` |
| `SCHOOL_LOGO_URL` | Branding (email header) | optional |

When `RESEND_API_KEY` or `TERMII_API_KEY` is absent, the corresponding
channel is skipped silently (delivery rows recorded as failed with
"not configured" error); in-app notifications still work.

### Known limitations

- No email tracking (open rates, click tracking).
- No SMS two-way (reply handling).
- No push notifications (Phase 19+).
- Public newsletter form deferred to Phase 18; the API endpoints are
  built and can be called from the public site.
- Announcement email/SMS deliveries are standalone (no
  `notificationId`) so redelivery could theoretically duplicate them.
- Phone numbers sent to Termii as stored (no normalization).

## Phase 18 — Public website ✅ (18A, 18B, 18C, 18D)

Increment 18A: public foundation — routing move, brand shell, public
API group and the full homepage (UI brief §6 order). Public pages set
`definePageMeta({ layout: 'public', public: true })`; the client route
guard lets `meta.public` pages through without a session. SSR data loads
call the server services directly inside the Worker (no HTTP hop); the
client falls back to the HTTP endpoints below.

Increment 18B: content pages — news (list/detail), events
(upcoming/past), gallery (album grid → album detail → lightbox),
academics (session/terms + level/class structure), About and Fees
(canonical facts + clearly-marked placeholders), all wired into the
homepage sections.

Increment 18C: public submissions — admission application wizard
(`/admissions`), admission status checker (`/admissions#status-checker`),
contact form (`/contact`) and the staff contact inbox
(`/manage/contact-messages`, permission `contact_messages.view`).
Public POSTs are honeypot-protected (`_website` must be empty; a filled
honeypot returns fake 201 success and persists nothing) and rate-limited
by IP (KV sliding window). The application response is the allocated
`APP-YYYY-NNNN` number only — no applicant data echoed. The status
checker matches the application number exactly plus one guardian contact
factor (email case-insensitive OR phone exact) and answers a generic
404 for every mismatch so numbers cannot be enumerated.

Increment 18D: public result checker (`/results/checker`) — anonymous,
identity-gated by admission number + surname + term (session from the
academics payload); only a `published` result publication is answered
and score aggregation reuses the authenticated result core. Generic,
indistinguishable 404 for every failure. Also delivered: robots.txt
(disallow `/api/`, `/auth`, `/dashboard`, `/manage`), dynamic
`/sitemap.xml` (static pages + published news/album URLs only), branded
SVG favicon, a public-branded `error.vue`, reduced-motion hardening and
a full public-endpoint privacy review. The smoke pass also resolved two
routing defects found live: the portal self-service results page moved
from `/results` to `/my-results` (it otherwise made the public checker
its nested child), and public components under `components/public/*`
are now referenced with their registered `Public*` names everywhere
(the wizard, status checker, contact form and content cards had been
silently failing to resolve). A third defect found during the final
smoke — public pages intermittently SSR-ing their empty states because
the ambient request event could not be reached across the SSR
dynamic-import boundary — is fixed by threading the explicit request
event from the SSR composables through the services to a new
`databaseFor(event)` helper; HTTP API behaviour is unchanged.

### Routing move

| Before | After |
|---|---|
| `/` (staff dashboard) | `/dashboard` |
| `/admissions` (staff) | `/manage/admissions` |
| `/events` (staff) | `/manage/events` |
| `/gallery` (staff) | `/manage/gallery` |
| `/announcements` (staff) | `/manage/announcements` |

`/` is now the public homepage. The login page, `landingPathForRoles`
staff fallback and all internal links point at `/dashboard`/`/manage/*`.

### Public endpoints (unauthenticated)

| Method | Path | Purpose |
|---|---|---|
| GET | `/api/v1/public/school-settings` | Identity + branding + bank transfer details for the fees page; `logoUrl` is the constant streaming route (never the R2 object key); bank fields may be empty strings |
| GET | `/api/v1/public/logo` | Streams the school logo inline from R2; `Cache-Control: public, max-age=86400`; 404 when no logo is set |
| GET | `/api/v1/public/stats` | Aggregate counts (students/teachers/classes/subjects; active, non-deleted rows only — no PII); KV-cached 300s |
| GET | `/api/v1/public/news` (18B) | Paginated published announcements with `audience='all'`; `?page=&perPage=`; cache 120s |
| GET | `/api/v1/public/news/{id}` (18B) | Single published/audience-all announcement; generic 404 for drafts, targeted audiences and unknown ids; cache 300s |
| GET | `/api/v1/public/events` (18B) | Paginated published events; `?when=upcoming\|past` (default upcoming), `?page=&perPage=`; cache 120s |
| GET | `/api/v1/public/gallery/albums` (18B) | Paginated published albums with resolved `coverUrl` (cover image or first image; null when empty); cache 120s |
| GET | `/api/v1/public/gallery/albums/{id}` (18B) | Album detail with image list (`url`/`thumbUrl` route URLs — never R2 keys); generic 404 for unpublished/unknown; cache 300s |
| GET | `/api/v1/public/gallery/images/{imageId}` (18B) | Streams the image inline only when the parent album is published; `?variant=thumb` serves the derived JPEG (lazily generated, falls back to full image); `Cache-Control: public, max-age=86400`; generic 404 otherwise |
| GET | `/api/v1/public/academics` (18B) | Current session + terms + active classes grouped by level with active subject names; KV-cached 300s; no staff or student data |
| POST | `/api/v1/public/admissions/applications` (18C) | Public application wizard submit; honeypot + `public-admission` rate limit (5/hour/IP); session pinned to current session server-side; 201 `{ applicationNumber }` only |
| GET | `/api/v1/public/admissions/status` (18C) | Status check by `applicationNumber` + `guardianEmail`\|`guardianPhone`; `public-admission-status` rate limit (20/10 min/IP); generic 404 on any mismatch; returns `{ applicationNumber, status, statusLabel }` only |
| POST | `/api/v1/public/contact` (18C) | Public contact form; honeypot + `public-contact` rate limit (3/10 min/IP); persists to staff inbox; 201 `{ received: true }` |
| GET | `/api/v1/public/results` (18D) | Result check by `admissionNumber` + `surname` + `sessionId` + `termId`; `public-result-check` rate limit (10/10 min/IP); only a published result publication is answered; same generic 404 for every mismatch; returns subject scores/percentages/grades plus totals only — no internal ids |
| GET | `/sitemap.xml` (18D) | Dynamic XML sitemap; static public pages + published news items and albums only; absolute URLs from the request origin; `Cache-Control: max-age=3600` |
| GET | `/robots.txt` (18D) | Disallows `/api/`, `/auth`, `/dashboard`, `/manage`; references the sitemap |

### Contact inbox (staff, 18C)

`contact_messages` table (migration 0005). Permission
`contact_messages.view` (catalog 113 slugs); super_admin and admin roles
both receive it.

| Method | Path | Purpose |
|---|---|---|
| GET | `/api/v1/contact-messages` | Paginated inbox; `?status=new\|read\|archived`, `?page=&perPage=` |
| GET | `/api/v1/contact-messages/{id}` | Single message |
| PATCH | `/api/v1/contact-messages/{id}/status` | Body `{ status: 'read'\|'archived' }`; first read stamps `readAt`, archive preserves it; `new` cannot be set back; audited (`contact_message.mark_read` / `contact_message.archive`) |

18B privacy model: every query filters in SQL (`status='published'`,
`audience='all'`, `is_published`) AND the mappers re-check those fields
before shaping payloads (double-gate). Payloads carry display fields
only — no author ids, audiences, statuses or R2 object keys.

Public GET responses carry a shared `public, max-age=N,
stale-while-revalidate` Cache-Control policy via
`setPublicCacheHeaders()` in `server/utils/cache.ts`.

### Rate-limit scopes (for 18C/18D public forms)

`RATE_LIMIT_RULES` in `server/utils/auth/throttle.ts` adds
`public-admission` (5/hour), `public-admission-status` (20/10 min),
`public-contact` (3/10 min) and `public-result-check` (10/10 min),
keyed by IP, KV-backed with in-memory fallback.

### CSRF

The global middleware only enforces the double-submit token when a
session cookie is present, so anonymous public POSTs (18C/18D) are
exempt by design; same-origin checks still apply.

### Known limitations

- The result checker lists terms from the current academic session only
  (the academics payload); online checks against older sessions are not
  offered yet.
- When no active grading scale is configured for the session, subject and
  overall grades come back `null` while scores remain available.
- The app-wide `error.vue` is intentionally branded and standalone — it
  does not carry public/portal navigation chrome.
- The Nitro typed-`$fetch` route registry exceeds TS's instantiation
  depth (TS2589) as the route table grows; the client API wrapper and
  HealthStatus use plain ofetch, and public SSR loaders call services
  directly instead of the route-typed globals.



## Refinement pass — 2026-12-05

Closes three incomplete user-facing workflows found in the production
readiness audit. No database migration was required.

### Self-service account (any authenticated user)

| Method | Path | Purpose |
|---|---|---|
| PATCH | `/api/v1/me/profile` | Body `{ name?, phone? }`; updates only the caller's display name/phone (email, roles and activation remain admin-managed); audited (`me.profile.updated`); returns `{ user }` |
| POST | `/api/v1/me/change-password` | Body `{ currentPassword, password, passwordConfirmation }`; verifies the current password, stores the new hash, revokes every existing session, then re-issues a session for this browser; `change-password` rate-limit scope (5/15 min); audited (`me.password.changed`) |

New UI: `/account` (profile + change password), linked from the staff
dashboard header and the role-portal header.

### Password recovery (public)

`POST /auth/forgot-password` now emails the signed reset link through
Resend when `RESEND_API_KEY` + `SEND_FROM_EMAIL` are configured
(branding from School Settings; link origin from the request URL). The
response stays generic and never reveals whether the account exists;
delivery failures are logged without the token. In plain local dev
(`EXPOSE_RESET_TOKENS=true`) the token is still returned for testing.

New UI: `/auth/forgot-password` and `/auth/reset-password`, linked from
the sign-in page. Reset tokens remain single-purpose, 1-hour, and bound
to the current password hash.

### Attendance export

`GET /api/v1/attendance/report` now accepts `?format=csv|xlsx`. JSON
stays gated by `attendance.view`; exports require `attendance.export`.
The class-report tab on `/attendance` exposes CSV/Excel buttons when the
caller holds the export permission. Columns: admission number, student,
total, present, late, absent, excused, attendance rate.

### Scheduled assignment publishing

Assignment create/update requests with `status: "scheduled"` must include
an ISO `publishedAt`. The `/assignments` editor exposes this as a
date/time field. The five-minute cron now also runs
`publish-scheduled-assignments`, which publishes due rows in batches of
50 using a conditional status update so overlapping runs cannot claim a
row twice. Students continue to see only `published` assignments.

### Inline mutation errors and request limits

The legacy admin CRUD screens no longer report mutation failures through
browser `alert()`. They use their existing inline error banners, keeping
the page context and form state visible. Frontend requests now respect
the shared `perPage <= 100` validation rule (several previously sent
200–500 and received 422). `BaseModal` uses `ClientOnly` around its
Teleport to prevent SSR/hydration mismatches. Nested components resolve
by basename, and the global auth middleware forwards the session cookie
during SSR so role-dependent server/client markup matches. Cron tasks
skip cleanly in plain `nuxt dev`; production binding failures still throw.

### Fix

- Staff dashboard "Pending assignments" pointed at a non-existent
  `/my/assignments` page; it now links to `/assignments` (the
  role-adaptive page).
- `/exam-results/enter` rendered `<span>` inside `<option>`, which is
  invalid HTML and triggered a Vue hydration warning; the option labels
  are now plain text.
