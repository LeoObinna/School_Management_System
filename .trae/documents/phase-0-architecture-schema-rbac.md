# Phase 0 — Architecture, Database Schema and Permissions Matrix

**Project:** Victorious Children School — School Website and Management System  
**Status:** Proposed for owner approval; no application code is included in this phase  
**Date:** 2026-12-13  
**Repository baseline inspected:** commit `6498630` on `main`  
**Lead workflow:** `System Workflow.pdf`, six pages  
**Implementation baseline:** the current Nuxt/D1 repository, not a greenfield rebuild

## 1. Decision

Retain and extend the existing stack:

| Layer | Retained technology | Phase 0 decision |
|---|---|---|
| Application | TypeScript, Nuxt 4, Vue 3, Nitro/H3 | One modular monolith serving the public site, private portal and JSON/file APIs. |
| UI | Tailwind CSS 4, the existing VCS components, Pinia | Preserve current design-system and routing conventions. Add an offline-capable gate shell in Phase 6. |
| Database | Cloudflare D1/SQLite through Drizzle ORM | D1 remains the single authoritative shared database. Do not introduce PostgreSQL, Prisma or a second business datastore. |
| Files | Cloudflare R2 | Keep private R2 objects behind authorized application endpoints. Add quarantine, encryption, signed access and retention controls. |
| Edge state | Cloudflare KV | Retain for login throttling, session revocation and short-lived cache only; never as the source of truth. |
| Async work | Cloudflare Queues and Cron Triggers | Add durable domain events/outbox semantics and idempotent consumers. |
| External services | Paystack, Resend, Termii | Put each behind a typed adapter; add push-notification and malware-scanning adapters. |
| Tests | Vitest, strict TypeScript, Nuxt build | Retain and add route-authorization, D1 workflow and offline-sync test layers. |
| Deployment | Manual Wrangler from the local Mac | Preserve. No GitHub Actions deployment, Workers Builds or Pages Git integration. |

The suggested Next.js/PostgreSQL/Prisma default is not applicable because a mature stack already exists. The approved D1 conventions remain: TEXT UUIDs, INTEGER kobo, INTEGER fixed-point scores, ISO-8601 UTC timestamps, `YYYY-MM-DD` dates and TEXT+CHECK enums.

### Configuration drift to correct in Phase 1

The deployment comments and production script target Workers + Static Assets, but the inspected `nuxt.config.ts` still declares `cloudflare-pages` and `package.json` retains legacy Pages scripts. The production build script explicitly sets `NITRO_PRESET=cloudflare-module`, so this is configuration drift rather than proof that production is broken. Phase 1 must make `cloudflare-module` the single default and remove the obsolete Pages path without changing the manual deployment rule.

## 2. What the PDF requires the architecture to preserve

The PDF is an organising workflow, not a request for a separate database per module.

### 2.1 System view

| Layer | Required behaviour | Architectural consequence |
|---|---|---|
| Data entry | Admin, teachers, accountant and security each write only their own records. | Permission checks plus domain ownership and row/field scopes on every mutation. |
| Store and link | One shared record per student, staff member, payment and document. | D1 foreign keys, stable IDs, historical rows and canonical domain services. No copied dashboard or portal records. |
| Results | Parents, students, owner and public website see role-appropriate views of the same records. | Authorized read projections, published-only public queries and event-driven notifications. |

### 2.2 Eight-stage student journey

| Stage | Required system output | Current baseline | Target phase |
|---|---|---|---|
| 1. Apply | Public application, uploads, required-item checks. | Mostly present: public/staff applications, assessments and R2 admission documents. | 2 |
| 2. Enrol | Decision, unique student ID, placement and login accounts. | Conversion creates student, optional parent profile and enrolment; complete account provisioning is absent. | 2 |
| 3. Pay | Acceptance/first invoice, verified payment, receipt and balance. | Invoices, Paystack/manual verification and receipts exist; acceptance-offer linkage and the complete enrolment bundle are partial. | 2 and 5 |
| 4. Onboard | ID card, pick-up registration/verification and checklist. | Pick-up authorization exists; ID-card jobs and checklist are absent. | 2 |
| 5. Daily run | Gate movement, attendance, lessons, payments and alerts. | Broad foundations exist; complete event choreography and offline gate sync are missing. | 3–6 |
| 6. Assess | Scores, totals, averages and positions. | Gradebook, fixed-point calculations and exam workflows exist; retain and complete approval/position tests. | 3 |
| 7. Report | Principal review, publish and parent/student notification. | Draft/submitted/approved/published results and report-card versions exist; unify the approval and publication event contract. | 3–4 |
| 8. Year end | Promotion, repeat, transfer, graduation, archive and account changes. | Historical enrolments and exit/deactivation exist; lifecycle transitions need an atomic, auditable state machine. | 2–3 |

### 2.3 Daily operating loop

The daily loop becomes a set of durable events rather than route-to-route ad-hoc calls:

1. Staff scan → attendance reconciliation, lateness/absence detection, substitute workflow and payroll inputs.
2. Child arrival → gate movement, parent alert, attendance pre-mark and live presence.
3. Teacher register → parent absence alert and gate/class mismatch alert.
4. Lessons, visitors, incidents and payments → one linked record and targeted notifications.
5. Pick-up → authorization/photo/custody-alert check, release log, parent/class updates.
6. Scheduled jobs → daily reports, reminders, retention work and backups.

## 3. Existing implementation audit

### 3.1 Confirmed foundation

- `app/package.json`: Nuxt 4.5, Vue 3.5, strict TypeScript tooling, Drizzle, D1/Wrangler, Tailwind 4, Zod, Vitest, Paystack support, QR and PDF libraries, Excel/CSV utilities.
- `app/database/schema/index.ts`: 18 domain schema modules and **73 existing tables**.
- `app/database/migrations`: 13 migrations, `0000` through `0012`.
- `app/database/seeds/catalog.ts`: **8 roles and 130 permission slugs**, with multi-role `user_roles` and `role_permissions` preserved.
- `app/server/utils/auth/rbac.ts`: server-side `requireUser`, `requirePermission`, `requireAnyPermission` and `requireRole`.
- `app/server/utils/auth/actor.ts` and `people-access.ts`: parent-child, student-self and teacher-class scopes already exist.
- `app/server/api/v1/auth`: login, verified reset, lockout, logout and current-user flows exist. Invitations, first-login password change and MFA were not found.
- `app/server/utils/audit.ts`: audit infrastructure exists, but writes are best-effort and the current schema has general metadata rather than explicit before/after snapshots.
- `app/server/utils/storage.ts`: private R2 streaming with `no-store`; no public R2 URL is required.
- `app/server/services/notification-dispatch.ts`: typed queue messages, idempotent delivery rows and Resend/Termii delivery exist for announcements, results, payments and attendance.
- Public Home, About, Academics, Admissions, News, Events, Gallery, Contact and Login pages already exist. News, events and gallery read published portal records.
- **73 test files** were located before running the baseline. These include RBAC helpers, self-scoping, admissions, payments, attendance/security, documents and provider clients.

### 3.2 Current 73-table inventory

| Domain | Existing tables |
|---|---|
| Identity/core (7) | `users`, `roles`, `permissions`, `role_permissions`, `user_roles`, `school_settings`, `audit_logs` |
| Academic setup (6) | `academic_sessions`, `terms`, `classes`, `sections`, `subjects`, `class_subjects` |
| People/leave (6) | `students`, `parents`, `teachers`, `staff_profiles`, `student_parents`, `staff_leave_requests` |
| Enrolment/timetable (4) | `teacher_subjects`, `teacher_class_assignments`, `student_enrollments`, `timetable_entries` |
| Attendance (2) | `attendance_sessions`, `attendance_records` |
| Assignments (3) | `assignments`, `assignment_attachments`, `assignment_submissions` |
| Lesson notes (2) | `lesson_notes`, `lesson_note_files` |
| Exams/results (9) | `assessment_types`, `exams`, `exam_subjects`, `grading_scales`, `grading_scale_items`, `assessment_scores`, `exam_scores`, `result_publications`, `report_cards` |
| Finance (10) | `fee_structures`, `fee_items`, `student_invoices`, `invoice_items`, `payments`, `payment_receipts`, `finance_approval_requests`, `student_discounts`, `invoice_discount_applications`, `invoice_instalments` |
| Admissions (3) | `admission_applications`, `admission_documents`, `admission_assessments` |
| Communication (5) | `announcements`, `notifications`, `messages`, `learning_resources`, `contact_messages` |
| Delivery/preferences (3) | `notification_deliveries`, `user_notification_preferences`, `newsletter_subscriptions` |
| Public content (3) | `events`, `gallery_albums`, `gallery_images` |
| Documents (1) | `documents` |
| Inventory (1) | `inventory_items` |
| Security/safety (8) | `staff_gate_logs`, `pickup_authorizations`, `student_gate_logs`, `visitor_logs`, `visitor_pre_registrations`, `incident_reports`, `emergency_alerts`, `emergency_headcounts` |

### 3.3 Priority gaps and confirmed risks

| Priority | Area | Evidence-based finding | Required resolution |
|---|---|---|---|
| Blocker | Minimum data | `students/index.get.ts` and `students/[id].get.ts` return the shared student model after `students.view`. Accountant and Security hold that permission, while the model includes blood group and other private fields. | Introduce role-specific field projections and deny sensitive columns by default. Add negative endpoint tests. |
| Blocker | Identity | No invitation, forced-first-password-change or MFA model was found. Admin user creation currently accepts a normal password. | Phase 1 invitation and MFA flows; random unusable initial password hashes; forced change; recovery and revocation. |
| Blocker | Audit integrity | `writeAudit` swallows failures and runs separately from domain writes. | For mandatory audited mutations, insert audit and outbox rows in the same D1 batch and fail the operation if the audit cannot be committed. |
| Blocker | Document immutability | `documents.ts` exposes metadata/object deletion and updates without an approved-version guard. Download/view routes do not currently write a document-access audit entry. | Draft-only deletion; immutable approved content; correction by new version; audited metadata views and downloads; retention-only purge. |
| Blocker | Document scope | Read access is mainly `staff`/`admin` plus confidentiality/status, not category/owner/department aware. | Central authorization policy keyed by role, category, linked record, confidentiality and campus. |
| High | Enrolment consistency | `enrollApplication` uses a D1 batch for student/parent/enrolment, but not the full account/invoice/onboarding/outbox bundle. | Make the complete authoritative enrolment commit idempotent and atomic; queue external side effects. |
| High | Student exit consistency | Exit updates student, enrolment and login sequentially rather than in one batch. | Convert lifecycle transitions to atomic batches with immutable lifecycle events and outbox rows. |
| High | Acceptance fee | Invoices require a student, while the current application-to-student conversion happens only at final enrolment. | Create an `admitted` student/guardian record at offer time without active logins; attach the acceptance invoice to it; activate/provision access at enrolment. |
| High | Event coverage | Queue kinds cover announcements, result publication, payment verification and attendance submission, but not the complete required automation set. | Durable domain events and idempotent handlers for every event in §6 below. |
| High | Offline gate | Gate tables/routes exist, but no service worker, IndexedDB outbox, device identity, idempotent client event IDs or conflict flow was found. | Phase 6 offline PWA and sync protocol with a safety-first conflict policy. |
| High | Finance completeness | Fees/invoices/payments/receipts/refunds/discounts/instalments exist. Expenses, vendors, budgets, payroll, payslips and bank reconciliation are absent. | Add the Phase 5 ledger and operational finance tables/workflows. |
| High | HR completeness | Profiles and leave exist. Contracts, substitute assignment, appraisals and recruitment are absent. | Add department-scoped HR capabilities and link leave/gate/timetable/payroll. |
| High | Role coverage | Only `super_admin`, `admin`, `owner`, `accountant`, `security`, `teacher`, `student`, `parent` are seeded. | Add scoped HoD/exam-officer and departmental staff roles; preserve multiple roles per user. |
| High | Owner permissions | Owner currently has operational permissions such as discount/instalment/leave management in addition to approvals. | Reduce Owner/Board to read-only oversight plus explicit approval actions. |
| High | Multi-campus | No campus entity or campus scope was found. | Add a default campus and `campus_id` scope in migrations before new modules grow further. |
| Medium | Setup completeness | Sessions, terms, classes, sections, subjects and grading exist; school-day/holiday calendar and versioned report-card formats do not. | Add calendar days and report-card templates; use calendar days in attendance/payroll calculations. |
| Medium | Communication | Email/SMS/in-app and fixed role audiences exist; push, one-class targeting, complaints and helpdesk are absent. | Unify targeting/delivery and add push subscriptions and helpdesk tickets. |
| Medium | Approvals | Fee approval, finance maker-checker, exam moderation/locking and document approvals exist separately. Payroll/contracts and the full two-stage exam-paper process are absent. | Use shared approval requests/steps with domain-specific policies and payload hashes. |
| Medium | Public CMS | News/events/gallery are portal-fed; arbitrary public page content is not a versioned CMS. | Add versioned structured pages for Home/About/Academics/Admissions/Contact, retaining existing public designs. |
| Medium | Data protection/operations | No consent records, retention-policy engine, import staging or restore-drill artefacts were found. | Add consent/retention, staged imports, daily backup runbook and tested restore evidence. |

## 4. Target architecture

### 4.1 Modular monolith

```mermaid
flowchart LR
  Public[Public website] --> Nuxt[Nuxt UI + Nitro APIs]
  Portal[Role-based portal] --> Nuxt
  Gate[Offline gate tablet shell] --> Nuxt

  Nuxt --> Auth[Authentication + MFA + session revocation]
  Auth --> Policy[Permission + campus + row + field + approval policy]
  Policy --> Services[Typed domain services]
  Services --> D1[(Cloudflare D1<br/>single source of truth)]
  Services --> R2[(Private R2<br/>quarantine + active + archive)]

  Services --> Outbox[D1 domain events + outbox]
  Outbox --> Queue[Cloudflare Queue]
  Queue --> Handlers[Idempotent event handlers]
  Handlers --> D1
  Handlers --> R2
  Handlers --> Adapters[Payment / Email / SMS / Push / Malware adapters]

  Cron[Cron Triggers] --> Services
  PublicOnly[Published-only public projections] --> D1
  Nuxt --> PublicOnly
```

### 4.2 Mandatory request path

Every private endpoint and file access follows this order:

1. Resolve the session and reject inactive/deactivated, revoked, locked or unverified users.
2. For first-login or MFA-required states, allow only the relevant account-completion routes.
3. Require an explicit permission. `super_admin` wildcard access does not by itself confer a business approval; approver roles are checked separately.
4. Resolve campus, teacher/class/subject, guardian/child, department and ownership scope.
5. Validate input with Zod and enforce domain state-transition rules.
6. Select only fields permitted for that role and purpose.
7. Commit every business mutation and its before/after audit record in one D1 batch. Include the domain-event/outbox row in the same batch whenever follow-up work exists; if mandatory audit cannot be committed, roll back the business mutation.
8. Enqueue only the event ID/kind after commit. A cron outbox publisher retries any row for which queue publication failed.
9. Consumers load authoritative D1 state and commit the `(event_id, handler)` receipt atomically with D1 state changes. Stable delivery IDs, provider idempotency keys where supported, and delivery-status reconciliation reduce external duplicates; the receipt alone cannot prevent a repeated provider call after a post-send crash.

### 4.3 Event and consistency rules

- D1 is authoritative; queue payloads, KV, browser caches and IndexedDB are disposable projections.
- External side effects are never assumed to participate in the D1 transaction.
- Every D1 mutation handler and queue consumer is idempotent. External delivery is treated as at-least-once and reconciled through stable delivery IDs and provider references.
- Numbered records use durable, never-decreasing allocators and unique constraints; no count-and-reuse after archival.
- Multi-step lifecycle changes use D1 batches, not sequential independent writes.
- Public queries independently enforce `published`/public-audience conditions, even if the UI already hides drafts.
- Sensitive queue payloads contain identifiers only, not medical, custody, credential or document contents.

### 4.4 Multi-campus design

- Add `campuses` and one default campus during the first migration.
- Add `campus_id` to campus-owned setup, people, operational, finance, document, communication and reporting rows.
- Backfill all existing rows to the default campus.
- Add campus to relevant unique indexes and foreign-key validation.
- A user may have global, campus-specific or multiple role assignments. A parent-child or teacher-class link must resolve to the same campus.
- Owner dashboards may aggregate all campuses; operational users see only assigned campuses.

### 4.5 Adapter boundaries

```text
PaymentGateway: initialize / verify / webhook-signature / refund
Mailer: send / delivery-status
SmsProvider: send / delivery-status
PushProvider: subscribe / send / revoke
MalwareScanner: scan-quarantined-object / retrieve-verdict
```

Paystack, Resend and Termii become the initial concrete payment/email/SMS adapters. Provider secrets stay in Cloudflare bindings/local env, never in source, audit payloads or queue messages.

## 5. Target logical database schema

This is the implementation blueprint, not migration SQL. Existing tables are migrated additively where possible. Final column-level DDL is generated from Drizzle and reviewed in the phase that introduces it.

### 5.1 Shared column rules

Every campus-owned transactional table receives as applicable:

```text
id TEXT UUID PK
campus_id TEXT NOT NULL REFERENCES campuses(id)
created_at / updated_at TEXT ISO-8601 UTC
created_by / updated_by TEXT REFERENCES users(id)
```

Money is INTEGER kobo; percentages/scores use the existing fixed-point conventions. Historical records use state transitions/deactivation rather than destructive deletion. Polymorphic document/resource links are validated in the domain service because SQLite cannot enforce a foreign key across arbitrary owner types.

### 5.2 Foundation, identity and setup

| Table or change | Purpose and essential fields |
|---|---|
| **New `campuses`** | `id`, `name`, `code`, `timezone`, `address`, `is_active`; one default campus initially. |
| **New `departments`** | `id`, `campus_id`, `name`, `code`, `is_active`; replaces free-text department authorization assumptions. |
| **Extend `users`** | Add `must_change_password`, `password_changed_at`, `mfa_required`, `mfa_enabled`, `locale`, `deactivated_at`; retain existing lockout and soft-deactivation fields. |
| **New `user_invitations`** | `id`, `email`, `phone`, `token_hash`, `expires_at`, `accepted_at`, `created_by`, `campus_id`; never store or log the raw token. |
| **New `user_invitation_roles`** | Invitation-to-role links, with optional campus scope. |
| **Extend `user_roles`** | Add an assignment ID and nullable `campus_id`; global roles remain possible. |
| **New `user_mfa_methods`** | `user_id`, `type`, encrypted TOTP secret, `confirmed_at`, `last_used_step`, timestamps. |
| **New `mfa_recovery_codes`** | One hashed recovery code per row with `used_at`; no plaintext codes. |
| **New `domain_events`** | Immutable `id`, `event_type`, `aggregate_type/id`, `campus_id`, minimal `payload_json`, `occurred_at`. |
| **New `event_deliveries`** | Outbox and idempotency: `event_id`, `handler`, `status`, `attempts`, `available_at`, `processed_at`, safe error text; unique event/handler. |
| **Extend `audit_logs`** | Add `campus_id`, `request_id`, structured `before_json` and `after_json`; retain redacted metadata. Append-only for application roles. Snapshots use field-level redaction/encryption and a sensitivity scope; reading them requires both audit permission and access to the underlying medical, custody, payroll or other protected record. |
| **Extend `school_settings`** | Add nullable `campus_id`; school-wide defaults remain supported. |
| **New `school_calendar_days`** | `campus_id`, `session_id`, optional `term_id`, `date`, `kind`, `is_school_day`, `label`; drives holidays, attendance and payroll. |
| **New `report_card_templates`** | `campus_id`, `name`, `version`, validated `config_json`, `is_active`; report cards retain template ID/version. |
| Existing setup tables | Retain sessions, terms, classes, sections, subjects, grading scales/items and fee structures; add campus/department relations. |

### 5.3 Admissions, enrolment and student lifecycle

| Table or change | Purpose and essential fields |
|---|---|
| **Extend `admission_applications`** | Add campus, enquiry source, offer/decision timestamps and idempotent workflow state; retain assessment/review history. |
| **New `admission_guardians`** | Multiple guardians per application with contact details, relationship and proposed permissions; replaces reliance on one guardian-name field. |
| **New `admission_offers`** | `application_id`, `status`, `offer_document_id`, `acceptance_invoice_id`, `offered_at`, `expires_at`, `responded_at`. |
| **New `student_id_sequences`** | Durable campus/year/next-value allocator; the UUID remains the immutable internal ID and the formatted student/admission number is never reused. |
| **Extend `students`** | Auto-allocated number, campus, lifecycle state and optional user link. `user_id` remains nullable for young pupils. |
| **Extend `student_parents`** | Add active dates and `can_view_academic`, `can_view_finance`, `can_view_medical`, `can_pickup`, `can_receive_notifications`; supports separated guardians. |
| **New `student_lifecycle_events`** | Immutable from/to status, enrolment, reason, effective date, requester/approver and timestamps for promotion, repeat, transfer, withdrawal, graduation and alumni. |
| **New `student_onboarding_items`** | One row per student/checklist type: documents, medical form, fees/plan, uniform/books and pick-up setup; status, evidence IDs, verifier and completion time. |
| **New `id_cards`** | Student/guardian/staff card version, unique card number, R2 document ID, status, issue/expiry and print timestamps. |
| **New `custody_alerts`** | Admin-managed gate-safe restriction flag/message and active dates. Legal evidence is a separate admin-only document and is never sent to Security. |
| **New `student_welfare_flags`** | Repeated-absence flag, trigger count, session/term, status and admin/counsellor assignment; no finance data. |
| Existing admission documents | Migrate/register in the central document service while retaining application linkage. |

**Acceptance-flow assumption:** approval creates or resolves an `admitted` student and guardian profile without active portal logins. This allows the acceptance invoice to retain its student foreign key. Enrolment activates placement, creates/activates eligible user accounts and generates the first instructional invoice. No private self-registration is introduced.

### 5.4 Academics

| Table or change | Purpose and essential fields |
|---|---|
| Existing teacher assignments | Retain `teacher_subjects` and `teacher_class_assignments`; class teacher uses the primary/class designation, subject teacher uses class+subject+session scope. |
| **Extend `subjects` / staff links** | Add `department_id`; HoD scope is limited to subjects/classes in that department. |
| **New `substitute_assignments`** | Timetable entry/date, original and substitute teacher, leave request, status, assigner and notification time. |
| **Extend `attendance_records`** | Add source (`teacher`, `gate_premark`, `correction`), pre-mark time and revision metadata; teacher submission remains authoritative for the register. |
| **Extend `exams`** | Link the central exam-paper document and add release time/encryption key version; retain moderation and paper-lock state. |
| Existing scores/results | Retain fixed-point assessment/exam scores, result publications and versioned report cards. Totals, averages and positions remain derived by tested policy code, not manually edited dashboard values. |
| Shared approvals | Report cards, result publication and exam-paper moderation/release use the common approval-step trail. |

### 5.5 Finance

| Table or change | Purpose and essential fields |
|---|---|
| Existing finance tables | Retain fee structures/items, student invoices/items, payments, receipts, discounts and **`invoice_instalments`**; add campus and immutable posting references. |
| **New `finance_ledger_entries`** | Append-only payment/refund/adjustment posting with resource links, entry type, debit/credit kobo and posting time; balances remain derived/reconciled. |
| **New `vendors`** | Vendor identity, tax/reference details, active state and campus. |
| **New `expenses` / `expense_items`** | Vendor, category, invoice/receipt document, amount, incurred date, status and approval. |
| **New `budgets` / `budget_items`** | Session/campus/department/category, allocated kobo, owner-approval status and version. |
| **New `bank_accounts`** | School-owned account display/reference metadata; no secret credentials. |
| **New `bank_statement_imports`** | Source file document, account, period, hash, importer and status. |
| **New `bank_statement_lines`** | Bank reference, posted date, amount, counterparty/description and matched state. |
| **New `reconciliation_matches`** | Statement line ↔ payment, match type, confidence/status, maker/checker and timestamps. |
| **New `staff_compensations`** | Staff member, effective dates, salary kobo and pay policy; restricted to authorized HR/finance projections. |
| **New `payroll_runs`** | Campus/period, status, totals, maker/checker and owner/authorized approval. |
| **New `payroll_items`** | Staff member, gross/deductions/net kobo, present days, late minutes, paid/unpaid leave and unexplained absence inputs. |
| **New `payslips`** | Payroll item, unique number, secured document ID, issue and view metadata. |
| Shared approvals | Generalize the current finance-only approval trail into the common requests/steps below; do not maintain competing approval histories. |

### 5.6 Shared approvals

| Table | Purpose and essential fields |
|---|---|
| **New `approval_requests`** | `campus_id`, `resource_type/id`, `request_kind`, `status`, `payload_hash`, `requested_by/at`, `completed_at`; one immutable proposed action. |
| **New `approval_steps`** | `request_id`, ordered `sequence`, required approver role/scope, `status`, `decided_by/at`, notes; unique request/sequence. |

Rules:

- Maker and checker must be different individual users.
- A later step cannot execute before earlier required steps.
- Any edit after submission invalidates the payload hash and requires a new request/version.
- Domain services execute the approved action atomically with final approval and audit/outbox records.
- Accountant is the finance process owner. Fee structures/budgets and manual payment verification/refunds/payroll receive Owner/Board final approval; automatic gateway verification posts only after cryptographic provider verification and does not wait for a manual Owner action. Report cards/news require Principal; exam papers require HoD then Exam Officer (the user specification also permits Principal as the second approver); payroll/contracts require two distinct people. Controlled board/legal/policy documents receive Owner/Board approval; operational/registrar categories follow their explicitly assigned Admin/Principal policy. Gate-safety process review belongs to Head of Security, with Admin final approval where the PDF requires it.

### 5.7 Security and offline sync

| Table or change | Purpose and essential fields |
|---|---|
| Existing gate tables | Retain staff/student gate logs, pick-up authorizations, visitors/pre-registrations, incidents, emergency alerts and headcounts. |
| **Extend gate-event tables** | Add `client_event_id`, `device_id`, `occurred_at`, `received_at`, `sync_version`; unique `(device_id, client_event_id)` for idempotent sync. |
| **New `gate_devices`** | Registered tablet identity, campus, public key, status and last sync; a device never replaces the guard's individual login. |
| **New `gate_sync_conflicts`** | Device/client event, resource, reason, safe payload, status and resolver; conflicts require admin/security review. |
| **Extend student gate logs** | Early-dismissal approval, release status and arrival/pick-up/late-alert timestamps; custody checks reference only the gate-safe alert. |
| **New `emergency_timeline_events`** | Immutable trigger, presence snapshot, headcount request/response, parent notification and resolution events with actor/time. |
| Existing presence | Continue deriving who is on campus from ordered gate events; expose last-sync time and uncertain/offline state rather than presenting stale data as complete. |

Offline safety policy:

- Static shell and the minimum encrypted, expiring authorization snapshot are cached on registered devices.
- Every offline event receives a UUID and device/user/time metadata, is queued in IndexedDB, and is signed as an envelope using the registered device key. Client occurrence time is a claimed value, not inherently authoritative; the server separately records receipt time and verified sequence.
- Server revalidates the device signature, campus, student, time window, one-time use, revocation and custody rules during sync. A valid signature proves envelope integrity, not that a cached authorization is still valid.
- Offline queuing is limited to non-release events such as arrivals, staff scans, incidents and visitor drafts. **Every child release requires online authorization at release time, including recurring authorizations.** An offline attempt remains a pending alert/conflict and is never written as a completed release; later server revalidation cannot undo a physical handover.
- Duplicate and out-of-order events are deterministic; server receipt order does not rewrite the claimed occurrence time, and discrepancies are flagged.

### 5.8 Communication

| Table or change | Purpose and essential fields |
|---|---|
| Existing communication tables | Retain announcements, in-app notifications, logged messages, resources, contact messages and delivery preferences. |
| **New `announcement_targets`** | Typed public/all-parents/class/section/department/staff/specific-user targets; replaces the limitation of fixed role-only audiences. |
| **New `notification_requests`** | Source event, template, audience, requested channels, idempotency key and status. |
| **Extend `notification_deliveries`** | Add `push` to email/SMS while retaining per-recipient provider status. |
| **New `push_subscriptions`** | User/device endpoint and encrypted keys, expiration and revocation; endpoints are never logged. |
| **New `helpdesk_tickets`** | Complaint/support kind, requester, department, assignee, priority, status and timestamps. |
| **New `helpdesk_messages`** | Ticket author, body, internal/public flag and linked documents. |
| Existing messages | Retain full parent-teacher history; authorized Admin read access is explicit and audited. |

### 5.9 Staff and HR

The target treats `staff_profiles` as the canonical employment/personal profile for both teaching and non-teaching staff. `teachers` becomes a one-to-one teaching extension linked by `staff_profile_id`; existing teacher IDs are preserved during backfill so academic/gate foreign keys remain stable. One `users` row may still attach several roles and a parent profile.

| Table or change | Purpose |
|---|---|
| Existing `staff_profiles`, `teachers`, `staff_leave_requests` | Canonical profile, teaching extension, leave workflow; add campus/department and paid/unpaid payroll treatment. |
| **New `staff_contracts`** | Staff member, versioned secured document, start/end, status and two-person approval. |
| **New `staff_appraisals`** | Staff member, period, reviewer, scores/remarks and acknowledgement; department scoped. |
| **New `recruitment_postings`** | Department, title, description, open/close dates and status. |
| **New `recruitment_candidates`** | Posting, applicant details, stage, notes and secured application documents. |
| `substitute_assignments` | Shared with academics; leave approval and missed check-in create cover requirements. |

### 5.10 Documents, consent and retention

| Table or change | Purpose and essential fields |
|---|---|
| **Extend `documents`** | Canonical record link, category, owner, confidentiality, status, version chain, term/date, content hash, duplicate-of, malware-scan state, encryption key version, retention date, legal hold and purge timestamp. |
| **New `document_checks`** | Check type (malware/content/size/metadata/duplicate), verdict, provider reference, safe details and time; upload remains quarantined until required checks pass. |
| **New `document_retention_policies`** | Category/confidentiality/owner-type match, retention period, expiry warning and end-of-retention action. |
| **New `consent_records`** | Student/subject, guardian, purpose (photo/biometric/etc.), policy version, status, evidence document, grant/withdrawal time. |
| Existing specialized file tables | Add/register canonical `document_id` references during their owning phase; preserve assignment/admission/lesson/gate domain linkage. |
| Shared approvals/audit | Document review uses approval steps; metadata view, preview, download, upload, approval, version, archive and purge are audited. |

Document controls:

- Strict allowlist: PDF, JPG, PNG, WebP, DOCX, PPTX, XLSX, CSV and MP4/link. No executable, SVG or general ZIP upload in the central library; detect and reject encrypted/password-protected PDF/Office containers.
- Target envelopes: images 5 MB, documents 15 MB, video 200 MB or a reviewed external link. Existing larger category limits are brought into alignment during migration.
- Filenames display as `StudentID_DocType_Term_Date`; R2 object keys remain opaque UUID-based values.
- Restricted/confidential, custody, medical and exam-paper content uses application-level envelope encryption in addition to platform encryption. A Cloudflare-held key-encryption secret wraps a distinct per-document data key; only the wrapped key and key version may be stored with metadata. Unwrapped keys never enter D1, R2, KV, queues or logs.
- Key rotation creates a new version and controlled re-wrapping; revocation blocks new access. Scanning, preview and watermark workers decrypt only in an authorized ephemeral handler and never persist plaintext renditions unless the same protection is applied.
- Authorized endpoints issue short-lived, signed, purpose-specific access URLs; R2 public buckets/`r2.dev` remain disabled. Current authorization is checked again when the signed URL is used.
- Approved/published content bytes and hashes are immutable. Corrections create a new version. Operational users cannot delete them; only the audited retention worker may purge after retention and legal-hold checks, leaving a tombstone/audit trail.

### 5.11 CMS, reporting and imports

| Table or change | Purpose |
|---|---|
| **New `cms_pages`** | Stable public slug/page type, campus, current published version and status. |
| **New `cms_page_versions`** | Structured content JSON, version, editor, approval/publish timestamps; no arbitrary executable HTML/script. |
| Existing news/events/gallery | Continue feeding public pages from published portal records; add principal approval where required. |
| **New `import_jobs`** | Import type, campus, source document, mapping, dry-run/commit status, totals and creator. |
| **New `import_job_rows`** | Row number, raw/normalized data, validation errors, linked created record and status. |
| Existing reports | Retain admin/owner queries and CSV/XLSX/PDF utilities; add academic-performance and complete finance/HR/gate projections. No duplicate reporting datastore. |

Optional library, transport, hostel, canteen, clubs, online quizzes and parent-teacher meeting booking are explicitly deferred. Their role seeds may exist without granting access to unimplemented modules.

## 6. Mandatory event and cross-check contract

| Trigger | Atomic authoritative commit | Idempotent follow-up |
|---|---|---|
| `application.approved` | Accepted/admitted state, student/guardian record, acceptance invoice, approval/audit/outbox. | Offer PDF, parent notification and secure next-step link. |
| `student.enrolled` | Never-reused ID, placement, accounts/roles/invitations, first invoice, onboarding items, audit/outbox. | ID-card rendering, account delivery and pick-up setup request. |
| `payment.verified` | Verified payment, invoice balance/status, ledger entries, receipt metadata, audit/outbox. | Receipt PDF and email/SMS/push/in-app notification. Existing queue kind is retained and expanded. |
| `gate.student.arrived` | Gate event, presence projection/premark, audit/outbox. | Parent arrival alert; on-campus queries immediately read the new event. |
| `attendance.submitted` | Register state and records, audit/outbox. | Parent absence alert, gate-mismatch admin alert and repeated-absence admin/counsellor flag. |
| `staff.gate.recorded` / scheduled absence check | Gate event or daily reconciliation snapshot, audit/outbox. | Payroll input update, admin alert, substitute assignment and substitute dashboard notification. |
| `staff_leave.approved` | Leave state, timetable cover requirement, paid/unpaid payroll marker, audit/outbox. | Substitute notification; gate reconciliation treats approved leave as not absent. |
| `report_card.approved` | Approved/published report-card version, audit/outbox. | Parent/student notification and secure preview/PDF availability. |
| `gate.pickup.completed` | Online-revalidated authorization, immutable release log, one-time consumption, presence, audit/outbox. | Parent and class-teacher notification; class list reads the release event. |
| `emergency.activated` | Emergency state, presence snapshot and timeline/outbox. | Teacher headcount requests and mass parent alert; every response is time-stamped. |
| `lesson.published` / `assignment.published` | Published learning record, target audience and mandatory audit/outbox. | Targeted student/parent notification; no duplicate delivery on retry. |
| `visitor.arrived` | Verified pre-registration or new visitor log, host link and mandatory audit/outbox. | Notify the host and authorized reception/safety roles. |
| `incident.reported` | Restricted incident record, linked evidence and mandatory audit/outbox. | Notify Head of Security/Admin/Owner according to severity without exposing restricted evidence to unauthorized roles. |
| `daily.close.scheduled` | Notification request, report date, initiating cron and mandatory audit/outbox; figures are derived from D1. | Consolidated after-school email/in-app report to Admin/Owner with any delivery failure tracked. |
| `document.*` | Quarantine/state/version/approval/retention change and mandatory audit, with outbox whenever follow-up work exists. | Malware scan, notifications, encrypted rendition/watermark and expiry processing. |

Event acceptance tests cover the complete student journey and daily loop, including lesson/homework publication, visitor-host notice, restricted incident notice and the after-school report—not only the originally implemented payment/attendance queue kinds.

| Required cross-check | Current state | Acceptance rule |
|---|---|---|
| Gate vs classroom attendance | Endpoint/service exists. | Tests cover on-campus+absent, in-class+no-scan, no-register and offline/out-of-order events. |
| Pick-up vs authorized list | Approved/time-window/one-time checks exist. | Tests cover wrong child, revoked/expired, one-time reuse, photo access and custody-safe alerting. |
| Staff scans vs payroll | Hours/leave reconciliation exists; payroll absent. | Payroll item reproducibly links to gate/calendar/leave inputs and cannot silently self-approve. |
| Bank statement vs recorded payments | Absent. | Duplicate statement hashes/lines are rejected; unmatched/over/duplicate/mismatched amounts are reported and approved. |
| Maker-checker | Partial for refunds, adjustments, fees and documents. | Negative tests prove maker=checker is denied for every protected process. |
| Document versions | Version chain exists; deletion/immutability is incomplete. | Approved bytes cannot change/delete; corrections increment version and preserve the old object. |

## 7. Permissions matrix

### 7.1 Notation

- **M** — manage the assigned domain.
- **R** — read an authorized projection.
- **W** — create/edit only owned or assigned records.
- **A** — explicit approval action, not general write access.
- **S** — self/linked-child/assigned-record scope only.
- **—** — deny by default.

All letters are constrained by campus and the detailed scope in §7.3. No UI visibility decision substitutes for server authorization.

| Role | Identity/setup | Admissions | Academics | Finance | Gate/safety | HR | Documents | CMS/comms | Reports |
|---|---|---|---|---|---|---|---|---|---|
| Super Admin | M technical | R | R | R | R | R | R technical | R technical | R audit/system |
| Owner/Board | R summary | R | R | R + **A** fees/manual payments/refunds/budgets/payroll | R summary | R + **A** contracts | R + **A** controlled documents/policies/contracts/licences | R | R/export |
| Admin/Principal/Registrar | M | M + **A** | M + principal **A** | R summary only | M verification/emergency | M + final **A** | M + assigned **A** | M + news **A** | R/export |
| Teacher (class/subject) | R setup | — | **W/S** own classes/subjects | — | Incident report/emergency headcount | Own leave/profile | **W/S** teaching categories | **W/S** assigned parents/classes | Own class S |
| Head of Department | Teacher base | — | Teacher base + **A/S** exam moderation | — | Teacher base | Own + department read | Teacher base + department review | Teacher base | Department R |
| Exam Officer | R setup | — | R assigned exams + **A** approval/release | — | — | Own profile/leave | Locked exam papers only | Notices | Exam R |
| Accountant | Own account | — | — | **M** maker/process owner; Owner final approval where required | — | Payroll preparation/inputs only | Finance categories only | Finance notices | Finance R/export |
| Security Officer | Own account | — | No grades/class register; gate mismatch flags only | — | **M** | Own leave/profile | Visitor/incident/vehicle only | Safety notices | Gate R |
| Head of Security | Own account | — | Gate mismatch flags only | — | **M + A** process review | Own leave/profile + team oversight | Safety records **R/A**, no custody evidence | Safety notices | Gate R/export |
| Nurse | Own account | — | No grades | — | Emergency response | Own leave/profile | Medical records only | Medical notices | Health R |
| Librarian | Own account | — | — | — | — | Own leave/profile | Library department only | Department notices | Deferred module |
| Transport Officer | Own account | — | — | — | Transport-related safety only | Own leave/profile | Transport/vehicle only | Department notices | Deferred module |
| Receptionist | Own account | Enquiry/contact intake | No grades | No payments | Visitor pre-registration/log | Own leave/profile | Reception categories only | Contact/helpdesk | Reception R |
| HR Officer | Staff identity/setup M | — | No grades | No payment execution | Attendance summary only | **M** | HR files only | HR notices | HR R/export |
| Counsellor | Own account | — | Attendance/welfare flags only | — | Safety escalation | Own leave/profile | Counselling/behaviour only | Parent contact as authorized | Welfare R |
| IT Officer | Technical account support | No content by default | No grades | No finance | Device health only | Own leave/profile | IT category only | Delivery health | System health R |
| Parent/Guardian | Own account | Own applications | **S** per guardian permissions | **S** per guardian permissions | Pick-up requests/own-child events | — | Allowed own-child uploads | Message/announcements S | Child S |
| Student | Own account if eligible | — | Own published/learning data S | — | Own movement where published | — | Own submissions only | Messages/notices S | Own S |
| Public visitor | None | Protected application/upload only | Published public content | Published fee information only | None | — | Public documents only | Public/contact forms | Public stats only |

### 7.2 Required role additions and permission refinements

- Add `head_of_department`, `exam_officer`, `head_of_security`, `nurse`, `librarian`, `transport_officer`, `receptionist`, `hr_officer`, `counsellor` and `it_officer` seeds.
- Class teacher and subject teacher remain assignment scopes on the base `teacher` role, avoiding duplicate identities.
- Principal is an Admin with the explicit report-card/news approval grants; those grants are withheld from other administrators by default. Registrar uses admissions/records permissions without inheriting Principal-only approvals.
- Add explicit permissions for expenses, vendors, budgets, reconciliation, payroll, contracts, appraisals, recruitment, substitutes, helpdesk, push, custody alerts, CMS pages, import jobs and retention.
- Split document `view/manage/approve` by category and linked-record policy rather than granting broad document access.
- Split reports into domain projections; `reports.view` alone must not open every report to every role.
- Remove operational management grants from Owner/Board; retain explicit approval grants only.
- Require MFA for Owner, Admin and Accountant, and also for Super Admin as a technical safety baseline.

### 7.3 Non-negotiable object/field scopes

| Actor | Server-side scope |
|---|---|
| Security | Student ID/name/photo/class and gate-safe pick-up/custody flags only. Never grades, fees/balances, medical details, discipline content or custody documents. |
| Accountant | Student ID/name/admission number/class and guardian billing contact only. Never grades, medical or discipline data. Payroll projections exclude teaching/academic content. |
| Teacher | Active assignment must match campus+session+class/section and, for subject work, subject. Class-teacher access does not implicitly grant every subject's scores. |
| HoD | Same teacher restrictions plus department-linked exam moderation; no all-school scope unless separately assigned Admin. |
| Parent | Active `student_parents` link plus per-link permissions; one account may have many children, but permissions can differ per child. |
| Student | Own `students.user_id` only; published results/documents only; no login for classes marked ineligible. |
| Nurse | Medical categories and minimum student identity only. No finance/grades/discipline. |
| HR | Employment/contract/leave/appraisal/recruitment records only. No grades or payment execution. |
| Counsellor | Attendance/welfare flags and authorized behaviour records only. No finance or unrelated medical records. |
| Public | Independently queried published/public rows only. Anonymous writes are allowlisted to admission applications and their protected uploads, contact/enquiry, and the existing newsletter subscription. Each requires validation, rate limits and anti-spam controls; uploaded files also remain quarantined until checks pass. |

## 8. Document upload ownership matrix

| Uploader | Allowed categories | Explicit restriction |
|---|---|---|
| Parent/guardian | Application records, birth/previous report/immunization, parent ID/photo, payment proof, consent/doctor note, pick-up photo/ID, custody evidence | Own application/child only; custody evidence is Admin-only after upload. |
| Student | Own assignment submission | No general library upload. |
| Teacher | Lesson plans/notes/slides/assignments, exam paper, mark sheet, behaviour report, class notice | Own classes/subjects; exam paper enters locked/encrypted workflow. |
| Accountant | Fee drafts, bank statements, vendor invoices, expense receipts, payroll sheets, statements | Finance categories only. |
| Security | Visitor ID, incident photo/report, vehicle permit | Nothing else. |
| Admin/Registrar | Curriculum, timetable, circular, news, policy, certificate, transcript, contract, HR/public content | Category-specific approval still applies. |
| Nurse / HR / Owner | Medical / staff HR / licences-minutes-legal agreements respectively | Department/category and confidentiality scope. |
| Public | Protected admission document only | Rate limit, anti-spam, quarantine, malware/content checks; no account or library browse. |

## 9. Test and acceptance strategy

### 9.1 Required layers

1. **Pure policy unit tests:** permissions, scope predicates, money/score calculations, state machines, filename/content policies and reconciliation.
2. **D1 migration/service tests:** local migrated database, foreign keys, unique constraints, atomic enrolment/lifecycle/payment/approval commits and idempotency.
3. **Route authorization contract tests:** every private route declares its permission/scope; anonymous=401, disallowed role=403 or non-enumerating 404, cross-campus/cross-child/cross-class denied, allowed role succeeds.
4. **Negative minimum-data tests:** serialized responses—not just database queries—prove Security/Accountant/Teacher cannot receive prohibited fields.
5. **File tests:** object scope, signed-link expiry, view/download audit, quarantine, encrypted content, version immutability and retention purge.
6. **Offline tests:** duplicate/tampered envelopes, out-of-order scans, device revocation, expired snapshots, authorization revoked after snapshot creation, one-time-code conflict, mandatory online child-release denial and recovery sync.
7. **Provider contract tests:** Paystack/Resend/Termii/push/scanner adapters with fake providers and no real secrets/data.
8. **Quality gates after every phase:** `npm run type-check`, `npm run test`, `npm run build`; then targeted local D1/Wrangler smoke tests.

### 9.2 Phase 0 baseline results

| Gate | Result |
|---|---|
| TypeScript | **Passed** — `npm run type-check`, exit 0. |
| Vitest | **Passed — 73 files, 893 tests, exit 0** using `npm run test -- --maxWorkers=1 --no-file-parallelism`. The flags only bound resource use; all tests ran. |
| Nuxt production build | **Passed** — `npm run build`, exit 0. The log confirms the plain build currently selects `cloudflare-pages`. |

The initial parallel test/build/type-check run was not accepted as a clean test baseline: Vitest reported 740 passed/1 timed-out test across 60 started files plus 13 worker-start timeouts. The subsequent one-worker run completed every file and passed all 893 tests, so no source or test change was made. Remaining output consists of the non-blocking Vite `configLoader` future-compatibility warning and expected stderr from corrupt-image/unconfigured-Termii negative tests.

No application implementation or deployment is performed in Phase 0.

## 10. Approved-phase execution map

Each phase remains a stop-and-review boundary. Existing working functionality is migrated incrementally; no big-bang replacement.

| Phase | Scope and completion gate |
|---|---|
| **0** | This audit, target architecture, logical schema, permission matrix and assumptions. Owner approval required. |
| **1** | Normalize Workers config; campuses/departments; invitations, forced password change, MFA, lockout/reset/revocation; role additions; strict audit/outbox; **shared approval requests/steps/service**; field projections; sessions/terms/classes/sections/subjects/grading/calendar/report-card setup. Gate: negative RBAC matrix, auth and generic approval-step tests pass. |
| **2** | Admission guardians/documents/checks, offer+acceptance invoice, never-reused IDs, atomic enrolment/account bundle, onboarding, ID cards, lifecycle events and central document basics. Gate: end-to-end application→offer→acceptance→enrolment→onboarding test. |
| **3** | Teacher designations/scopes, timetable, gate-aware attendance, assignments/materials, gradebook totals/averages/positions, exam-paper moderation/release and report-card approval/publication. Gate: assigned/other-teacher tests and complete assessment flow. |
| **4** | Parent/student eligible-account portals, per-guardian permissions, email/SMS/push/in-app engine, class/staff/public targeting, logged messaging, announcements, complaints/helpdesk and event notifications. Gate: linked-child and channel/idempotency tests. |
| **5** | Complete fees/discounts/instalments, payment ledger/receipts, debtors ageing, expenses/vendors/budgets, bank reconciliation, payroll/payslips, reports and finance-specific maker-checker policies on the Phase 1 shared approval service. Gate: payment/refund/reconciliation/payroll atomicity and separation-of-duties tests. |
| **6** | Gate QR/ID/manual flows, staff/payroll reconciliation, early/late/custody-safe pick-up, visitors/badges, incidents, live presence, emergency timeline, HR contracts/leave/substitutes/appraisals/recruitment and offline device sync. Gate: offline conflicts and every safety authorization test. |
| **7** | Central document lifecycle for every uploader, malware/content/duplicate checks, category authorization, approvals, immutable versions, encryption, signed access, watermarks, access audit, consent, retention/expiry and secure purge. Gate: document security and retention suite. |
| **8** | Preserve and complete the public site; versioned CMS pages plus existing portal-fed news/events/gallery, admissions and contact protection. Gate: published-only tests and responsive/accessibility smoke checks. |
| **9** | Owner/admin dashboards and exports, staged Excel/CSV import, backup/restore drill, training notes and pilot checklist. Gate: restore evidence, import rollback/error report and final role/workflow acceptance matrix. |

## 11. Assumptions and decisions for approval

No question blocks completion of Phase 0. The following assumptions will govern Phase 1 unless changed during approval:

1. Start with one default campus, but add campus keys/scopes now.
2. English is the initial locale; data models and UI copy remain multi-language ready without translating all content yet.
3. Acceptance approval creates non-login `admitted` student/guardian records so the acceptance invoice retains relational integrity; active accounts are provisioned at enrolment.
4. Young-pupil login eligibility is school/class policy. Their parent account represents them; no student credentials are generated for ineligible classes.
5. Owner/Board is read-only except for explicit approvals. Admin does not replace Accountant for routine payment/payroll execution. The PDF's payment approval is applied to manual verification/refunds and other controlled finance actions; cryptographically verified gateway receipts post automatically. Owner also approves controlled board/legal/policy documents.
6. Admin/Principal/Registrar can share the existing `admin` role with distinct approval permissions; HoD and Exam Officer receive additional roles/scopes. A user may hold several roles.
7. No biometric collection is introduced by default. Consent records support photos and any future biometric purpose separately.
8. Existing inventory remains untouched; all other optional-later modules are excluded until separately requested.
9. Production remains demo-seeded until the owner explicitly approves wipe/reseed with real data. No real student data or credentials are used in development/tests.
10. Daily backup and restore procedures are operational deliverables in Phase 9, with D1 recovery plus scheduled encrypted exports; deployment itself remains manual.
11. The gate supports offline capture/sync for non-release events, but every child release requires current online authorization. This prevents a stale cached authorization from causing an irreversible physical handover.
12. Head of Security owns gate-safety process review, with Admin final approval where required by the PDF. Exam papers use HoD then Exam Officer; the user specification's Principal alternative is retained.

## 12. Phase 0 files, run and hand-off

### Files changed

- Added: `.trae/documents/phase-0-architecture-schema-rbac.md` (this deliverable).
- Application source, schema, migrations, seed data and deployment configuration: **unchanged**.
- The pre-existing uncommitted deletion of root `README.md` was observed and left untouched.
- A separate `frontend/README.md` deletion appeared during the baseline window. No review/test operation targeted it, no delete/move command was found in the test/review activity, and it was left untouched as an unrelated workspace change.

### How to inspect the current application

```bash
cd /Users/mac/Documents/School_Management_System/app
npm run dev
```

For R2/Queues/Cron-backed functionality, use the existing full Cloudflare development command instead:

```bash
npm run cf:dev
```

No migration, seed or deployment is required to review this Phase 0 document.

### Hand-off

Review and approve this Phase 0 architecture, schema direction, permission matrix and assumptions. Phase 1 starts only after that approval and will stop again with files changed, run instructions, test results and any blocking questions.
