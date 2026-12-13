/**
 * Default-campus seeding helpers.
 *
 * Migration 0013 creates `campus-main` and backfills records that already
 * existed. Demo/database seeds insert rows after migrations run, so they
 * need the same backfill once seeding finishes. Idempotent by design.
 */
import { sql } from 'drizzle-orm'
import type { DrizzleD1Database } from 'drizzle-orm/d1'
import type { Schema } from '../schema'
import { DEFAULT_CAMPUS_ID } from '../schema'

/**
 * Foundation tables that carry `campus_id` as of migration 0013. Later
 * phases append their own tables when they introduce the column.
 */
const CAMPUS_SCOPED_TABLES = [
  'school_settings',
  'academic_sessions',
  'classes',
  'sections',
  'subjects',
  'students',
  'parents',
  'teachers',
  'staff_profiles',
  'student_enrollments',
  'documents',
] as const

export async function ensureDefaultCampus(
  db: DrizzleD1Database<Schema>,
): Promise<void> {
  const now = new Date().toISOString()
  await db.run(
    sql`INSERT OR IGNORE INTO campuses (id, name, code, timezone, address, is_active, created_at, updated_at)
        VALUES (${DEFAULT_CAMPUS_ID}, 'Main Campus', 'MAIN', 'Africa/Lagos', NULL, 1, ${now}, ${now})`,
  )
}

export async function backfillDefaultCampus(
  db: DrizzleD1Database<Schema>,
): Promise<void> {
  await ensureDefaultCampus(db)
  for (const table of CAMPUS_SCOPED_TABLES) {
    // Table names come from the closed allowlist above, never from input.
    await db.run(
      sql.raw(
        `UPDATE "${table}" SET "campus_id" = '${DEFAULT_CAMPUS_ID}' WHERE "campus_id" IS NULL`,
      ),
    )
  }
}
