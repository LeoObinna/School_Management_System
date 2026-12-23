/**
 * SQLite TEXT+CHECK enums shared across the SMS schema.
 *
 * `sqliteEnum(values)` produces a `text(name, { enum: values })`
 * column factory. Drizzle's SQLite core generates a CHECK constraint
 * from the `enum` option, so the database-level guarantee is
 * preserved at write time.
 *
 * The factory pattern `genderEnum('gender')` lets service-layer
 * code call these enums as column builders. Each export retains its
 * TypeScript literal-union type so callers can use values as type
 * parameters.
 *
 * Fixed workflow statuses only — never hard-coded school policy
 * (class levels, section names, term names, grading ranges are
 * stored as data rows).
 */
import { text } from 'drizzle-orm/sqlite-core'

/**
 * Builds a `text` column factory with a CHECK constraint enforcing
 * the supplied values.
 *
 * The returned factory exposes an `enumValues` array (typed as the
 * readonly literal tuple), supporting both runtime iteration
 * (`[...statusEnum.enumValues]`) and type extraction
 * (`(typeof statusEnum.enumValues)[number]`).
 *
 * Usage:
 *   export const genderEnum = sqliteEnum(['male','female','other'] as const)
 *   gender: genderEnum('gender')                              // nullable
 *   status: studentStatusEnum('status').default('applicant').notNull()
 */
function sqliteEnum<T extends string>(values: readonly T[]) {
  // The enum tuple MUST be cast to `[T, ...T[]]` (not to Drizzle's
  // declared `[string, ...string[]]`), so the column's inferred data
  // type stays the literal union (e.g. 'draft'|'published'|…) instead
  // of widening to plain `string`. The runtime contract is identical —
  // a non-empty string tuple producing a CHECK constraint.
  const builder = (name: string) =>
    text(name, { enum: values as unknown as [T, ...T[]] })
  return Object.assign(builder, { enumValues: values })
}

// Student lifecycle (README §14)
export const studentStatusEnum = sqliteEnum([
  'applicant',
  'admitted',
  'enrolled',
  'active',
  'graduated',
  'transferred',
  'withdrawn',
  'archived',
] as const)

/**
 * How a student entered the school (requirements §16 enrolment types)
 * and why they left. Exit is a separate, auditable transition so the
 * historical enrolment rows stay untouched.
 */
export const studentEntryTypeEnum = sqliteEnum([
  'new',
  'transfer_in',
  'returning',
  'sibling',
  'scholarship',
] as const)

export const studentExitReasonEnum = sqliteEnum([
  'withdrawal',
  'graduation',
  'transfer_out',
  'expulsion',
  'other',
] as const)

/** Multi-step exit approval (requirements §16). */
export const studentExitStatusEnum = sqliteEnum([
  'pending',
  'approved',
  'rejected',
] as const)

// Enrollment status
export const enrollmentStatusEnum = sqliteEnum([
  'active',
  'completed',
  'promoted',
  'repeated',
  'withdrawn',
] as const)

// Attendance (README §15)
export const attendanceStatusEnum = sqliteEnum([
  'present',
  'absent',
  'late',
  'excused',
] as const)

// Attendance session approval state
export const attendanceSessionStatusEnum = sqliteEnum([
  'open',
  'submitted',
  'approved',
] as const)

// Where an attendance record came from. A teacher's register submission
// stays authoritative; gate pre-marks only fill records the register has
// not touched yet, and later corrections are marked separately (§5.4).
export const attendanceSourceEnum = sqliteEnum([
  'teacher',
  'gate_premark',
  'correction',
] as const)

// Result workflow (README §18)
export const resultStatusEnum = sqliteEnum([
  'draft',
  'submitted',
  'approved',
  'published',
] as const)

// Assignment / resource publication state
export const publicationStatusEnum = sqliteEnum([
  'draft',
  'scheduled',
  'published',
  'archived',
] as const)

// Submission state
export const submissionStatusEnum = sqliteEnum([
  'draft',
  'submitted',
  'late',
  'graded',
  'returned',
] as const)

// Admission workflow (README §20)
export const admissionStatusEnum = sqliteEnum([
  'applied',
  'documents_submitted',
  'under_review',
  'assessment_scheduled',
  'assessed',
  'accepted',
  'rejected',
  'waitlisted',
  'admitted',
  'enrolled',
  'withdrawn',
] as const)

// ---------------------------------------------------------------------------
// Phase 2: offers, document checks, onboarding and ID cards
// ---------------------------------------------------------------------------

/** Admission offer lifecycle. An offer is only actionable while `issued`. */
export const admissionOfferStatusEnum = sqliteEnum([
  'draft',
  'issued',
  'accepted',
  'declined',
  'expired',
  'withdrawn',
] as const)

/** Staff verification state of an uploaded admission document. */
export const documentCheckStatusEnum = sqliteEnum([
  'pending',
  'verified',
  'rejected',
] as const)

/** Enrolment onboarding checklist item kinds. */
export const onboardingItemTypeEnum = sqliteEnum([
  'documents',
  'medical_form',
  'fees_plan',
  'uniform_books',
  'pickup_setup',
  'other',
] as const)

export const onboardingItemStatusEnum = sqliteEnum([
  'pending',
  'in_progress',
  'completed',
  'waived',
] as const)

/** Who an ID card belongs to. Staff cards are issued in Phase 6. */
export const idCardOwnerTypeEnum = sqliteEnum([
  'student',
  'guardian',
  'staff',
] as const)

export const idCardStatusEnum = sqliteEnum([
  'requested',
  'approved',
  'printed',
  'issued',
  'revoked',
  'expired',
] as const)

// Invoice / payment financial state
export const invoiceStatusEnum = sqliteEnum([
  'draft',
  'issued',
  'partially_paid',
  'paid',
  'overdue',
  'void',
] as const)

export const paymentStatusEnum = sqliteEnum([
  'pending',
  'verified',
  'failed',
  'refunded',
] as const)

export const paymentMethodEnum = sqliteEnum([
  'cash',
  'bank_transfer',
  'card',
  'online_gateway',
  'cheque',
  'other',
] as const)

// ---------------------------------------------------------------------------
// Finance approvals (requirements §5.4 / §6.5 / §19.5)
// ---------------------------------------------------------------------------

/** Owner approval state for a fee-structure change. */
export const feeStructureApprovalEnum = sqliteEnum([
  'draft',
  'pending',
  'approved',
  'rejected',
] as const)

/** Sensitive finance actions that require a second person. */
export const financeApprovalTypeEnum = sqliteEnum([
  'payment_refund',
  'invoice_adjustment',
  // Voiding an issued bill above the approval threshold (security audit,
  // December 2026): otherwise a void bypassed the adjustment limit.
  'invoice_void',
] as const)

/** Maker-checker request lifecycle. */
export const financeApprovalStatusEnum = sqliteEnum([
  'pending',
  'approved',
  'rejected',
  'cancelled',
] as const)

// ---------------------------------------------------------------------------
// Fee discounts & instalments (requirements §5.4 / §19)
// ---------------------------------------------------------------------------

/** Source of a fee discount applied to a student/invoice. */
export const studentDiscountTypeEnum = sqliteEnum([
  'scholarship',
  'sibling',
  'staff',
  'other',
] as const)

/** Instalment collection state (oldest-first allocation). */
export const instalmentStatusEnum = sqliteEnum([
  'pending',
  'partial',
  'paid',
] as const)

// Gender
export const genderEnum = sqliteEnum(['male', 'female', 'other'] as const)

// Announcement audience
export const audienceEnum = sqliteEnum([
  'all',
  'staff',
  'teachers',
  'students',
  'parents',
  'admins',
] as const)

// Message / notification state
export const notificationStatusEnum = sqliteEnum(['unread', 'read'] as const)

// External delivery (Phase 17; Phase 4 adds push)
export const deliveryChannelEnum = sqliteEnum(['email', 'sms', 'push'] as const)

export const deliveryStatusEnum = sqliteEnum([
  'pending',
  'sent',
  'bounced',
  'failed',
] as const)

export const deliveryProviderEnum = sqliteEnum([
  'resend',
  'termii',
  'push',
] as const)

export const subscriptionStatusEnum = sqliteEnum([
  'subscribed',
  'unsubscribed',
] as const)

export const messageDirectionEnum = sqliteEnum([
  'inbound',
  'outbound',
] as const)

// Timetable weekday (1 = Monday ... 7 = Sunday, ISO)
export const weekdayEnum = sqliteEnum([
  'monday',
  'tuesday',
  'wednesday',
  'thursday',
  'friday',
  'saturday',
  'sunday',
] as const)

// Document visibility (Phase 14B) — who may read a staff document.
export const documentVisibilityEnum = sqliteEnum([
  'staff', // any authenticated staff member (admin or teacher)
  'admin', // admins only
] as const)

// Inventory (Phase 14C) — stock ledger for books and equipment.
export const inventoryItemTypeEnum = sqliteEnum([
  'book',
  'equipment',
] as const)

export const inventoryConditionEnum = sqliteEnum([
  'new',
  'good',
  'fair',
  'poor',
  'damaged',
] as const)

export const inventoryStatusEnum = sqliteEnum([
  'active', // tracked and usable
  'retired', // removed from service; kept for history
] as const)

// Contact inbox (Phase 18C) — public contact-form submissions.
export const contactMessageStatusEnum = sqliteEnum([
  'new',
  'read',
  'archived',
] as const)

// ---------------------------------------------------------------------------
// Security & safety (requirements §5.5 / §6.3 / §6.4 / §19)
// ---------------------------------------------------------------------------

/** Gate movement direction. */
export const gateDirectionEnum = sqliteEnum(['in', 'out'] as const)

/** How a gate movement was captured (ID scan vs. manual guard entry). */
export const gateMethodEnum = sqliteEnum(['scan', 'manual'] as const)

/** Which staff table a staff gate log points at. */
export const staffGatePersonTypeEnum = sqliteEnum([
  'teacher',
  'staff',
] as const)

/** Authorised pick-up person verification state. */
export const pickupAuthorizationStatusEnum = sqliteEnum([
  'pending',
  'approved',
  'rejected',
  'revoked',
] as const)

/** Visitor presence at the gate. */
export const visitorStatusEnum = sqliteEnum(['on_site', 'departed'] as const)

/** Incident severity and lifecycle. */
export const incidentSeverityEnum = sqliteEnum([
  'low',
  'medium',
  'high',
  'critical',
] as const)

export const incidentStatusEnum = sqliteEnum([
  'open',
  'investigating',
  'resolved',
] as const)

/** Emergency alert type and state. */
export const emergencyTypeEnum = sqliteEnum([
  'fire',
  'lockdown',
  'medical',
  'other',
] as const)

export const emergencyStatusEnum = sqliteEnum(['active', 'resolved'] as const)

/** Visitor pre-registration lifecycle (requirements §5.5 / §6.3). */
export const visitorPreRegistrationStatusEnum = sqliteEnum([
  'expected',
  'checked_in',
  'cancelled',
  'no_show',
] as const)

/** Staff leave request lifecycle (requirements §6 / §17). */
export const staffLeaveTypeEnum = sqliteEnum([
  'annual',
  'sick',
  'maternity',
  'compassionate',
  'unpaid',
  'other',
] as const)

export const staffLeaveStatusEnum = sqliteEnum([
  'pending',
  'approved',
  'rejected',
  'cancelled',
] as const)

/** Head-of-department exam moderation (requirements §6). */
export const examModerationStatusEnum = sqliteEnum([
  'draft',
  'submitted',
  'approved',
  'rejected',
] as const)

/** Gallery media kind — photos and a dedicated video library (§4). */
export const galleryMediaTypeEnum = sqliteEnum(['image', 'video'] as const)

// ---------------------------------------------------------------------------
// Document lifecycle (requirements §7)
// ---------------------------------------------------------------------------

/** Four confidentiality levels from §7.1. */
export const documentConfidentialityEnum = sqliteEnum([
  'public',
  'internal',
  'restricted',
  'confidential',
] as const)

/** Lifecycle statuses seen in the portal (§7.2). */
export const documentStatusEnum = sqliteEnum([
  'draft',
  'submitted',
  'under_review',
  'approved',
  'rejected',
  'published',
  'archived',
  'expired',
] as const)

// ---------------------------------------------------------------------------
// School calendar (requirements §13 setup)
// ---------------------------------------------------------------------------

/**
 * Why a date is or is not a school day. Attendance, payroll and
 * late-pickup logic read the calendar instead of hard-coding weekends:
 * a Saturday sports day counts, a mid-week public holiday does not.
 */
export const calendarDayKindEnum = sqliteEnum([
  'school_day',
  'holiday',
  'weekend',
  'exam',
  'event',
  'closure',
] as const)

// ---------------------------------------------------------------------------
// Communication targeting, delivery requests and helpdesk (Phase 4)
// ---------------------------------------------------------------------------

/**
 * Typed announcement targets (§5.8). `audience` remains the coarse
 * role-based fallback; explicit targets narrow a publication to a
 * specific class, section, department or account.
 */
export const announcementTargetTypeEnum = sqliteEnum([
  'public',
  'all_parents',
  'class',
  'section',
  'department',
  'staff',
  'user',
] as const)

/** Lifecycle of one idempotent notification request (§5.8). */
export const notificationRequestStatusEnum = sqliteEnum([
  'pending',
  'completed',
  'partial',
  'failed',
] as const)

/** Complaint/support ticket kind (§5.8). */
export const helpdeskTicketKindEnum = sqliteEnum([
  'complaint',
  'support',
  'request',
  'enquiry',
] as const)

export const helpdeskPriorityEnum = sqliteEnum([
  'low',
  'normal',
  'high',
  'urgent',
] as const)

export const helpdeskStatusEnum = sqliteEnum([
  'open',
  'in_progress',
  'awaiting_requester',
  'resolved',
  'closed',
] as const)

// ---------------------------------------------------------------------------
// Finance operations (Phase 5) — ledger, banking, expenses, budgets, payroll
// ---------------------------------------------------------------------------

/** Standard double-entry account classes. */
export const ledgerAccountTypeEnum = sqliteEnum([
  'asset',
  'liability',
  'equity',
  'income',
  'expense',
] as const)

/** What produced a posted journal (one journal per source record). */
export const ledgerSourceTypeEnum = sqliteEnum([
  'invoice',
  'payment',
  'refund',
  'invoice_adjustment',
  'expense',
  'payroll',
  'opening',
  'manual',
] as const)

/** Parent refund request lifecycle (shared approval decides it). */
export const refundStatusEnum = sqliteEnum([
  'pending',
  'approved',
  'rejected',
  'processed',
  'cancelled',
] as const)

/** A bank statement is `open` until the accountant locks the period. */
export const bankStatementStatusEnum = sqliteEnum(['open', 'closed'] as const)

/** Manual match state of one imported statement line. */
export const bankLineStatusEnum = sqliteEnum([
  'unmatched',
  'matched',
  'ignored',
] as const)

export const expenseStatusEnum = sqliteEnum([
  'draft',
  'submitted',
  'approved',
  'rejected',
  'paid',
  'void',
] as const)

export const budgetStatusEnum = sqliteEnum([
  'draft',
  'submitted',
  'approved',
  'rejected',
  'locked',
] as const)

export const salaryComponentTypeEnum = sqliteEnum([
  'earning',
  'deduction',
] as const)

export const payrollRunStatusEnum = sqliteEnum([
  'draft',
  'submitted',
  'approved',
  'paid',
  'cancelled',
] as const)

export const payslipStatusEnum = sqliteEnum([
  'draft',
  'issued',
  'void',
] as const)

// ---------------------------------------------------------------------------
// Document security & retention (Phase 7) — malware/content scan results,
// at-rest encryption, access audit, guardian consent and retention classes.
// ---------------------------------------------------------------------------

/**
 * Result of the upload scan gate. A document may only be downloaded while
 * `clean`; `pending` is the transient state between byte write and scan.
 * Legacy rows default to `clean` (they predate the gate).
 */
export const documentScanStatusEnum = sqliteEnum([
  'pending',
  'clean',
  'infected',
  'failed',
] as const)

/** At-rest protection applied to the stored R2 object. */
export const documentEncryptionEnum = sqliteEnum([
  'none',
  'aes_gcm',
] as const)

/**
 * Retention classes map a document to a statutory/operational keep
 * duration. `permanent` rows are never auto-purged.
 */
export const documentRetentionClassEnum = sqliteEnum([
  'standard',
  'academic',
  'financial',
  'medical',
  'permanent',
] as const)

/** Audit actions recorded against a document. */
export const documentAccessActionEnum = sqliteEnum([
  'view',
  'download',
  'upload',
  'version',
  'submit',
  'approve',
  'reject',
  'archive',
  'consent',
  'retention',
  'purge',
] as const)

/** Whether an audited access attempt succeeded. */
export const documentAccessOutcomeEnum = sqliteEnum([
  'allowed',
  'denied',
] as const)

/** Guardian consent state for a sensitive document. */
export const documentConsentStatusEnum = sqliteEnum([
  'granted',
  'revoked',
] as const)

// ---------------------------------------------------------------------------
// Website CMS (Phase 8) — versioned public pages.
// ---------------------------------------------------------------------------

/**
 * Publication state of a CMS page. Only `published` pages are readable
 * on the public site; `scheduled` rows go live through the 5-minute cron
 * once `scheduledFor` is due.
 */
export const cmsPageStatusEnum = sqliteEnum([
  'draft',
  'scheduled',
  'published',
  'archived',
] as const)

// ---------------------------------------------------------------------------
// Phase 9 — staged data import and encrypted backup drill.
// ---------------------------------------------------------------------------

/**
 * What a staged import writes. Only students are supported for the pilot;
 * the column exists so a future importer (staff, guardians) does not
 * need a migration.
 */
export const importTargetEnum = sqliteEnum(['students'] as const)

/** Lifecycle of one staged import batch. */
export const importJobStatusEnum = sqliteEnum([
  'validated',
  'committed',
  'rolled_back',
  'failed',
] as const)

/** Per-row staging state. Only `valid` rows are written on commit. */
export const importRowStatusEnum = sqliteEnum([
  'valid',
  'error',
  'committed',
  'rolled_back',
] as const)

/** Outcome of one encrypted logical backup. */
export const backupRunStatusEnum = sqliteEnum([
  'completed',
  'verified',
  'failed',
] as const)

export const backupTriggerEnum = sqliteEnum(['manual', 'scheduled'] as const)

// ---------------------------------------------------------------------------
// Phase 6 — HR contracts, gate devices and offline device sync.
// ---------------------------------------------------------------------------

/** Employment contract shape. Terms are data, not school policy constants. */
export const staffContractTypeEnum = sqliteEnum([
  'permanent',
  'fixed_term',
  'part_time',
  'probation',
  'internship',
  'volunteer',
] as const)

/**
 * Contract lifecycle. `pending_approval` is the separation-of-duties
 * gate: HR drafts, the owner/admin approves, and only an `active`
 * contract is a payroll input.
 */
export const staffContractStatusEnum = sqliteEnum([
  'draft',
  'pending_approval',
  'active',
  'rejected',
  'terminated',
  'expired',
] as const)

/** A gate device is either trusted (`active`) or blocked (`revoked`). */
export const gateDeviceStatusEnum = sqliteEnum(['active', 'revoked'] as const)

/** Kinds of movement a gate device may submit while offline. */
export const gateSyncEventTypeEnum = sqliteEnum([
  'student_gate',
  'staff_gate',
] as const)

/**
 * Per-event offline outcome. `conflict` means the server refused to
 * record the movement and a human must resolve it; `duplicate` means
 * the same clientEventId was already processed (safe replay).
 */
export const gateSyncEventStatusEnum = sqliteEnum([
  'accepted',
  'conflict',
  'rejected',
  'duplicate',
] as const)

// Staff substitution (Student safety & operations). A planned cover can
// be confirmed, completed or cancelled; completed/cancelled are terminal.
export const substitutionStatusEnum = sqliteEnum([
  'planned',
  'confirmed',
  'completed',
  'cancelled',
] as const)
