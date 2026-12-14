/**
 * Document security & retention policy (requirements §7, Phase 7).
 *
 * Pure, runtime-agnostic decisions shared by the upload/download routes
 * and the retention job:
 *
 *   * malware/content scan classification (deterministic, no network)
 *   * per-category uploader/downloader role authorization
 *   * guardian-consent gating for student medical records
 *   * watermark requirement per confidentiality level
 *   * retention class -> keep-until date -> purge eligibility
 *
 * Keeping these as data + pure functions means the gate tests can prove
 * the rules without a live D1/R2 runtime, and the same rules govern both
 * the API and the scheduled purge.
 */
import { DOCUMENT_CATEGORY_GROUPS } from './document-categories'

export type DocumentCategoryGroupKey =
  | 'admissions'
  | 'staff'
  | 'medical'
  | 'finance'
  | 'policies'
  | 'incidents'
  | 'resources'
  | 'general'

export type DocumentRetentionClassValue =
  | 'standard'
  | 'academic'
  | 'financial'
  | 'medical'
  | 'permanent'

export type DocumentScanStatusValue = 'pending' | 'clean' | 'infected' | 'failed'

export type DocumentConfidentialityValue =
  | 'public'
  | 'internal'
  | 'restricted'
  | 'confidential'

/** Roles that bypass category and consent restrictions. */
export const DOCUMENT_ADMIN_ROLES = ['super_admin', 'admin'] as const

/** Sentinel allowing any authenticated staff role. */
const ANY_STAFF = '*'

export interface DocumentCategoryAccessRule {
  /** Roles allowed to upload into the category. */
  uploadRoles: readonly string[]
  /** Roles allowed to download from the category. */
  downloadRoles: readonly string[]
  /** Student-owned documents in this category need guardian consent. */
  requiresConsent: boolean
}

/**
 * Category-group authorization matrix. Categories not in the fixed
 * catalogue fall back to `general`, where any document manager may
 * upload and any holder of `documents.view` may read — preserving the
 * pre-Phase-7 uncategorised library while tightly restricting the
 * sensitive groups.
 */
export const DOCUMENT_CATEGORY_ACCESS: Record<
  DocumentCategoryGroupKey,
  DocumentCategoryAccessRule
> = {
  admissions: {
    uploadRoles: ['receptionist', 'admissions_officer'],
    downloadRoles: ['receptionist', 'admissions_officer', 'teacher'],
    requiresConsent: false,
  },
  staff: {
    uploadRoles: ['hr_officer'],
    downloadRoles: ['hr_officer', 'owner'],
    requiresConsent: false,
  },
  medical: {
    uploadRoles: ['nurse'],
    downloadRoles: ['nurse', 'counsellor', 'owner'],
    requiresConsent: true,
  },
  finance: {
    uploadRoles: ['accountant'],
    downloadRoles: ['accountant', 'owner'],
    requiresConsent: false,
  },
  policies: {
    uploadRoles: ['hr_officer'],
    downloadRoles: [ANY_STAFF],
    requiresConsent: false,
  },
  incidents: {
    uploadRoles: ['security', 'head_of_security'],
    downloadRoles: ['security', 'head_of_security', 'counsellor', 'owner'],
    requiresConsent: false,
  },
  resources: {
    uploadRoles: ['teacher', 'head_of_department', 'exam_officer'],
    downloadRoles: [
      'teacher',
      'head_of_department',
      'exam_officer',
      'librarian',
    ],
    requiresConsent: false,
  },
  general: {
    uploadRoles: [ANY_STAFF],
    downloadRoles: [ANY_STAFF],
    requiresConsent: false,
  },
}

/** Category label -> group key, built from the fixed catalogue. */
const CATEGORY_GROUP_BY_LABEL: Record<string, DocumentCategoryGroupKey> =
  Object.fromEntries(
    DOCUMENT_CATEGORY_GROUPS.flatMap((group) =>
      group.categories.map(
        (category) => [category, group.group] as const,
      ),
    ),
  ) as Record<string, DocumentCategoryGroupKey>

export function documentCategoryGroup(
  category: string | null | undefined,
): DocumentCategoryGroupKey {
  if (!category) return 'general'
  return CATEGORY_GROUP_BY_LABEL[category] ?? 'general'
}

export function isDocumentAdmin(roles: readonly string[]): boolean {
  return DOCUMENT_ADMIN_ROLES.some((role) => roles.includes(role))
}

function roleAllowed(
  roles: readonly string[],
  allowed: readonly string[],
): boolean {
  if (allowed.includes(ANY_STAFF)) return true
  return allowed.some((role) => roles.includes(role))
}

export function canUploadDocumentCategory(
  category: string | null | undefined,
  roles: readonly string[],
): boolean {
  if (isDocumentAdmin(roles)) return true
  const rule = DOCUMENT_CATEGORY_ACCESS[documentCategoryGroup(category)]
  return roleAllowed(roles, rule.uploadRoles)
}

export function canDownloadDocumentCategory(
  category: string | null | undefined,
  roles: readonly string[],
): boolean {
  if (isDocumentAdmin(roles)) return true
  const rule = DOCUMENT_CATEGORY_ACCESS[documentCategoryGroup(category)]
  return roleAllowed(roles, rule.downloadRoles)
}

export function requiresGuardianConsent(
  category: string | null | undefined,
): boolean {
  return DOCUMENT_CATEGORY_ACCESS[documentCategoryGroup(category)]
    .requiresConsent
}

/**
 * Consent gates student-owned sensitive records only. School-wide
 * policies or staff-owned medical notes are governed by the category
 * role matrix instead.
 */
export function consentGateApplies(
  category: string | null | undefined,
  ownerType: string | null | undefined,
): boolean {
  return requiresGuardianConsent(category) && ownerType === 'student'
}

/**
 * A consent is active while granted, not revoked and not past expiry.
 * `expiresAt` is an ISO timestamp; null means it has no end date.
 */
export function isConsentActive(
  consent: {
    status: 'granted' | 'revoked'
    expiresAt: string | null
  },
  nowIso: string,
): boolean {
  if (consent.status !== 'granted') return false
  if (!consent.expiresAt) return true
  return Date.parse(consent.expiresAt) > Date.parse(nowIso)
}

/** Restricted/confidential downloads are watermarked per user. */
export function requiresWatermark(
  confidentiality: DocumentConfidentialityValue,
): boolean {
  return confidentiality === 'restricted' || confidentiality === 'confidential'
}

/** Only a fully clean scan may be served. */
export function scanAllowsDownload(status: DocumentScanStatusValue): boolean {
  return status === 'clean'
}

// ---------------------------------------------------------------------------
// Malware / content scan (deterministic local engine)
// ---------------------------------------------------------------------------

export const DOCUMENT_SCAN_ENGINE = 'local-signature-v1'

export interface DocumentScanResult {
  status: DocumentScanStatusValue
  engine: string
  detail: string | null
}

const SCAN_WINDOW_BYTES = 1024 * 1024

const EICAR_MARKER = 'EICAR-STANDARD-ANTIVIRUS-TEST-FILE'

/** Executable containers that must never reach the document library. */
const EXECUTABLE_SIGNATURES: { offset: number; signature: number[]; label: string }[] = [
  { offset: 0, signature: [0x4d, 0x5a], label: 'Windows PE executable' },
  { offset: 0, signature: [0x7f, 0x45, 0x4c, 0x46], label: 'ELF executable' },
  { offset: 0, signature: [0xfe, 0xed, 0xfa, 0xce], label: 'Mach-O executable' },
  { offset: 0, signature: [0xfe, 0xed, 0xfa, 0xcf], label: 'Mach-O executable' },
  { offset: 0, signature: [0xce, 0xfa, 0xed, 0xfe], label: 'Mach-O executable' },
  { offset: 0, signature: [0xca, 0xfe, 0xba, 0xbe], label: 'Mach-O universal binary' },
]

/** PDF tokens that execute code or launch external handlers. */
const PDF_ACTIVE_CONTENT_TOKENS = [
  '/JavaScript',
  '/Launch',
  '/EmbeddedFile',
]

function matchesAt(
  bytes: Uint8Array,
  offset: number,
  signature: number[],
): boolean {
  if (offset + signature.length > bytes.length) return false
  for (let i = 0; i < signature.length; i += 1) {
    if (bytes[offset + i] !== signature[i]) return false
  }
  return true
}

function asciiWindow(bytes: Uint8Array): string {
  const window = bytes.subarray(0, Math.min(bytes.length, SCAN_WINDOW_BYTES))
  let text = ''
  for (const byte of window) {
    text += String.fromCharCode(byte)
  }
  return text
}

/**
 * Deterministic scan of an uploaded byte-set.
 *
 * Blocks: the EICAR anti-malware test signature, native executables and
 * active content (PDF JavaScript/launch actions, embedded scripting).
 * The function never throws and never performs I/O so it is safe on the
 * request path and in tests; the engine name is persisted with the
 * result so a future remote scanner can be added behind the same seam.
 */
export function scanDocumentBytes(bytes: Uint8Array): DocumentScanResult {
  const engine = DOCUMENT_SCAN_ENGINE
  if (bytes.length === 0) {
    return { status: 'failed', engine, detail: 'The file is empty.' }
  }

  for (const { offset, signature, label } of EXECUTABLE_SIGNATURES) {
    if (matchesAt(bytes, offset, signature)) {
      return {
        status: 'infected',
        engine,
        detail: `${label} content is blocked.`,
      }
    }
  }

  const text = asciiWindow(bytes)
  if (text.includes(EICAR_MARKER)) {
    return {
      status: 'infected',
      engine,
      detail: 'The anti-malware test signature (EICAR) was detected.',
    }
  }

  const lower = text.toLowerCase()
  if (lower.includes('<script') || lower.includes('javascript:')) {
    return {
      status: 'infected',
      engine,
      detail: 'Embedded script content is blocked.',
    }
  }

  const isPdf = text.startsWith('%PDF-')
  if (isPdf) {
    for (const token of PDF_ACTIVE_CONTENT_TOKENS) {
      if (text.includes(token)) {
        return {
          status: 'infected',
          engine,
          detail: `PDF active content (${token}) is blocked.`,
        }
      }
    }
  }

  return { status: 'clean', engine, detail: null }
}

// ---------------------------------------------------------------------------
// Retention classes
// ---------------------------------------------------------------------------

const DAY_MS = 86_400_000

/** Keep duration in days; `null` means permanent. */
export const DOCUMENT_RETENTION_DAYS: Record<
  DocumentRetentionClassValue,
  number | null
> = {
  standard: 3 * 365,
  academic: 7 * 365,
  financial: 10 * 365,
  medical: 10 * 365,
  permanent: null,
}

/**
 * Default retention class per category group. Finance and medical records
 * get the longer statutory windows; resources follow the academic cycle.
 */
export function defaultRetentionClass(
  category: string | null | undefined,
): DocumentRetentionClassValue {
  switch (documentCategoryGroup(category)) {
    case 'finance':
      return 'financial'
    case 'medical':
      return 'medical'
    case 'resources':
    case 'admissions':
      return 'academic'
    default:
      return 'standard'
  }
}

/** Absolute keep-until timestamp, or null for permanent retention. */
export function computeRetainUntil(
  retentionClass: DocumentRetentionClassValue,
  fromIso: string,
): string | null {
  const days = DOCUMENT_RETENTION_DAYS[retentionClass]
  if (days === null) return null
  return new Date(Date.parse(fromIso) + days * DAY_MS).toISOString()
}

/**
 * Purge eligibility: retention date reached, no legal hold, not already
 * purged, and not permanent. Legal hold always wins (retention is
 * suspended until it is released).
 */
export function isPurgeEligible(
  document: {
    retentionClass: DocumentRetentionClassValue
    retainUntil: string | null
    legalHold: boolean
    purgedAt: string | null
  },
  nowIso: string,
): boolean {
  if (document.purgedAt) return false
  if (document.legalHold) return false
  if (document.retentionClass === 'permanent') return false
  if (!document.retainUntil) return false
  return Date.parse(document.retainUntil) <= Date.parse(nowIso)
}

/** Short-lived signed-URL window (seconds). */
export const DOCUMENT_SIGNED_URL_TTL_SECONDS = 300
