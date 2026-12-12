/**
 * School settings domain service (Phase 14A; KV-cached in Phase 12).
 *
 * Settings live in the `school_settings` key/value table (schema/core.ts).
 * This module owns the mapping between DB keys and the typed
 * `SchoolSettings` object, provides defaults, and upserts changed keys
 * atomically.
 *
 * Two read paths:
 * - {@link getSchoolSettings}: full object (admin)
 * - {@link getPublicSchoolSettings}: branding/identity subset (any auth user)
 *
 * Both reads flow through a single KV cache entry (TRD §12 + §16) —
 * settings change rarely but are read on every authenticated page, so a
 * 60-second TTL with write-through invalidation cuts D1 reads without
 * introducing perceptible staleness. KV is non-authoritative; a miss
 * transparently falls through to D1, and unbound environments (plain
 * `nuxt dev`) bypass the cache entirely.
 */
import type { H3Event } from 'h3'
import { inArray } from 'drizzle-orm'
import { schoolSettings } from '../../database/schema'
import type { SchoolSettings, PublicSiteSettings } from '../../shared/types'
import {
  schoolSettingsSchema,
  schoolPublicSettingsSchema,
  publicSiteSettingsSchema,
  type SchoolSettingsUpdate,
  type SchoolPublicSettings,
} from '../../shared/schemas'
import type { SmsDb } from '../utils/pagination'
import { cacheKey, getOrSet, invalidate } from '../utils/cache'

async function db(): Promise<SmsDb> {
  return (await import('../utils/db')).db
}

/** Drizzle client for an explicit SSR event (falls back to ambient). */
async function clientFor(event?: H3Event | null): Promise<SmsDb> {
  const { databaseFor } = await import('../utils/db')
  return databaseFor(event) as unknown as SmsDb
}

/** Single cache entry; the public subset derives from the cached full. */
const SETTINGS_CACHE_KEY = cacheKey('school', 'settings')
const SETTINGS_CACHE_TTL = 60

/**
 * Maps the typed settings object to/from the `school.<field>` DB keys
 * used by the seed. Adding a setting means extending this map and the
 * zod schema together.
 */
const FIELD_TO_KEY: Record<keyof SchoolSettings, string> = {
  name: 'school.name',
  motto: 'school.motto',
  address: 'school.address',
  email: 'school.email',
  phone: 'school.phone',
  logoKey: 'school.logo_key',
  primaryColor: 'school.primary_color',
  secondaryColor: 'school.secondary_color',
  currency: 'school.currency',
  bankName: 'school.bank_name',
  accountName: 'school.account_name',
  accountNumber: 'school.account_number',
  academicYearStartMonth: 'school.academic_year_start_month',
  // Finance/academic policies (requirements §5.4 / §19.5)
  siblingDiscountPercent: 'fees.sibling_discount_percent',
  defaultInstalmentCount: 'fees.default_instalment_count',
  instalmentIntervalDays: 'fees.instalment_interval_days',
  holdReportCardsForUnpaid: 'report_cards.hold_for_unpaid',
  attendanceParentNotifications: 'attendance.parent_notifications',
}

const KEY_TO_FIELD = Object.fromEntries(
  Object.entries(FIELD_TO_KEY).map(([field, key]) => [key, field]),
) as Record<string, keyof SchoolSettings>

const ALL_KEYS = Object.values(FIELD_TO_KEY)

/** Default values returned when a key is absent in the database. */
const DEFAULTS: SchoolSettings = {
  name: 'Victorious Children School',
  motto: '',
  address: '',
  email: '',
  phone: '',
  logoKey: '',
  primaryColor: '#1a237e',
  secondaryColor: '#1a1a2e',
  currency: 'NGN',
  bankName: '',
  accountName: '',
  accountNumber: '',
  academicYearStartMonth: 9,
  siblingDiscountPercent: 0,
  defaultInstalmentCount: 3,
  instalmentIntervalDays: 30,
  holdReportCardsForUnpaid: false,
  attendanceParentNotifications: false,
}

/** Fields visible to any authenticated user (no bank/finance/academic). */
const PUBLIC_FIELDS: (keyof SchoolPublicSettings)[] = [
  'name',
  'motto',
  'address',
  'email',
  'phone',
  'logoKey',
  'primaryColor',
  'secondaryColor',
]

/** Numeric policy fields stored as text but typed as number. */
const NUMERIC_FIELDS: ReadonlySet<keyof SchoolSettings> = new Set([
  'academicYearStartMonth',
  'siblingDiscountPercent',
  'defaultInstalmentCount',
  'instalmentIntervalDays',
])

/** Boolean policy fields stored as text ('true'/'false'). */
const BOOLEAN_FIELDS: ReadonlySet<keyof SchoolSettings> = new Set([
  'holdReportCardsForUnpaid',
  'attendanceParentNotifications',
])

/** Coerces a stored value string into the typed field value. */
function coerce(field: keyof SchoolSettings, value: string | null): unknown {
  if (value === null || value === '') {
    if (field === 'academicYearStartMonth') return null
    if (NUMERIC_FIELDS.has(field) || BOOLEAN_FIELDS.has(field)) {
      return DEFAULTS[field]
    }
    return ''
  }
  // The month is range-validated at read time; out-of-range stored values
  // surface as null rather than failing the schema parse (keeps legacy
  // rows readable).
  if (field === 'academicYearStartMonth') {
    const n = Number(value)
    return Number.isInteger(n) && n >= 1 && n <= 12 ? n : null
  }
  if (NUMERIC_FIELDS.has(field)) {
    const n = Number(value)
    return Number.isFinite(n) ? n : DEFAULTS[field]
  }
  if (BOOLEAN_FIELDS.has(field)) {
    return value === 'true'
  }
  return value
}

/**
 * Reads all known keys, returns the merged typed settings object.
 * Cached in KV for {@link SETTINGS_CACHE_TTL} seconds; a miss falls
 * through to D1. The cache is best-effort and non-authoritative.
 */
export async function getSchoolSettings(event: H3Event): Promise<SchoolSettings> {
  return getOrSet(event, SETTINGS_CACHE_KEY, SETTINGS_CACHE_TTL, () =>
    loadSchoolSettingsFromDb(event),
  )
}

/** Loads settings from D1 (cache miss path). Exposed for tests. */
async function loadSchoolSettingsFromDb(
  event?: H3Event | null,
): Promise<SchoolSettings> {
  const client = await clientFor(event)
  const rows = await client
    .select({ key: schoolSettings.key, value: schoolSettings.value })
    .from(schoolSettings)
    .where(inArray(schoolSettings.key, ALL_KEYS))

  const result = { ...DEFAULTS } as Record<string, unknown>
  for (const row of rows) {
    const field = KEY_TO_FIELD[row.key]
    if (field) {
      result[field] = coerce(field, row.value)
    }
  }
  return schoolSettingsSchema.parse(result) as SchoolSettings
}

/** Public branding/identity subset for any authenticated user. */
export async function getPublicSchoolSettings(
  event: H3Event,
): Promise<SchoolPublicSettings> {
  const all = await getSchoolSettings(event)
  const subset: Record<string, unknown> = {}
  for (const field of PUBLIC_FIELDS) {
    subset[field] = all[field]
  }
  return schoolPublicSettingsSchema.parse(subset) as SchoolPublicSettings
}

/** Constant public streaming route for the school logo (Phase 18). */
export const PUBLIC_LOGO_URL = '/api/v1/public/logo'

/**
 * Public website settings payload (Phase 18A). Unlike
 * {@link getPublicSchoolSettings} this includes the bank transfer details
 * (the fees page shows them when populated) and replaces the raw logo
 * object key with the constant public streaming route URL. Reads through
 * the same cached full settings object, so it costs no extra D1 read.
 */
export async function getPublicSiteSettings(
  event: H3Event,
): Promise<PublicSiteSettings> {
  const all = await getSchoolSettings(event)
  const subset: Record<string, unknown> = {}
  for (const field of PUBLIC_FIELDS) {
    if (field === 'logoKey') continue
    subset[field] = all[field]
  }
  subset.logoUrl = all.logoKey ? PUBLIC_LOGO_URL : null
  subset.bankName = all.bankName
  subset.accountName = all.accountName
  subset.accountNumber = all.accountNumber
  return publicSiteSettingsSchema.parse(subset) as PublicSiteSettings
}

/**
 * Applies a partial update. Only keys present in `patch` are written
 * (upsert). Invalidates the cache (best-effort) so the next read sees
 * fresh data. Returns the merged full settings after the update.
 */
export async function updateSchoolSettings(
  event: H3Event,
  patch: SchoolSettingsUpdate,
): Promise<SchoolSettings> {
  const entries: [keyof SchoolSettings, unknown][] = (
    Object.entries(patch) as [keyof SchoolSettings, unknown][]
  ).filter(([field]) => Boolean(FIELD_TO_KEY[field]))
  await upsertSettingFields(entries)

  // Write-through invalidation: next read repopulates from D1. Best-effort;
  // a transient KV outage leaves at most `SETTINGS_CACHE_TTL` seconds of
  // staleness, which the outer 60s TTL bounds.
  await invalidate(event, SETTINGS_CACHE_KEY)
  return getSchoolSettings(event)
}

/**
 * Points the school logo at an already-stored R2 object key. The bytes
 * must be persisted BEFORE this is called (storage-first ordering); the
 * caller is responsible for best-effort cleanup of the previous object.
 */
export async function setSchoolLogoKey(
  event: H3Event,
  objectKey: string,
): Promise<SchoolSettings> {
  await upsertSettingFields([['logoKey', objectKey]])
  await invalidate(event, SETTINGS_CACHE_KEY)
  return getSchoolSettings(event)
}

/** Clears the school logo pointer (logo removed). */
export async function clearSchoolLogoKey(
  event: H3Event,
): Promise<SchoolSettings> {
  await upsertSettingFields([['logoKey', '']])
  await invalidate(event, SETTINGS_CACHE_KEY)
  return getSchoolSettings(event)
}

/** Upserts one or more typed settings fields into the key/value table. */
async function upsertSettingFields(
  entries: [keyof SchoolSettings, unknown][],
): Promise<void> {
  const client = await db()
  const now = new Date().toISOString()
  for (const [field, value] of entries) {
    const key = FIELD_TO_KEY[field]
    if (!key) continue
    const stored =
      value === null || value === undefined || value === ''
        ? ''
        : String(value)
    await client
      .insert(schoolSettings)
      .values({
        key,
        value: stored,
        type: NUMERIC_FIELDS.has(field) ? 'number' : 'string',
        group: groupFor(field),
        updatedAt: now,
      })
      .onConflictDoUpdate({
        target: schoolSettings.key,
        set: { value: stored, updatedAt: now },
      })
  }
}

/** Derives the settings `group` for a field (matches seed conventions). */
function groupFor(field: keyof SchoolSettings): string {
  if (
    field === 'currency' ||
    field === 'bankName' ||
    field === 'accountName' ||
    field === 'accountNumber' ||
    field === 'siblingDiscountPercent' ||
    field === 'defaultInstalmentCount' ||
    field === 'instalmentIntervalDays'
  ) {
    return 'finance'
  }
  if (
    field === 'academicYearStartMonth' ||
    field === 'holdReportCardsForUnpaid' ||
    field === 'attendanceParentNotifications'
  ) {
    return 'academics'
  }
  if (
    field === 'logoKey' ||
    field === 'primaryColor' ||
    field === 'secondaryColor'
  ) {
    return 'branding'
  }
  return 'general'
}
