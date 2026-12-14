/**
 * Live backup + restore drill against the local D1/R2 emulation (Phase 9
 * deliverable, rerun after Phase 6 migrations).
 *
 * Plain `nuxt dev` has no R2 binding, so this script attaches wrangler's
 * platform proxy (the same Miniflare-backed state `wrangler d1` uses),
 * creates an encrypted logical backup, then reads it back, decrypts it,
 * compares checksums and per-table row counts, and prints the evidence.
 *
 *   npm run db:backup:drill
 */
import { readFileSync } from 'node:fs'
import { getPlatformProxy } from 'wrangler'
import { drizzle } from 'drizzle-orm/d1'
import { schema } from './schema'
import {
  createBackup,
  runBackupDrill,
  type BackupDeps,
} from '../server/services/backup'
import { deriveBackupKeyMaterial } from '../server/utils/backups/crypto'
import type { D1Database } from '../server/utils/db'
import type { R2BucketLike } from '../server/utils/storage'

function sessionSecret(): string {
  if (process.env.SESSION_SECRET) return process.env.SESSION_SECRET
  try {
    const file = readFileSync('.dev.vars', 'utf8')
    for (const line of file.split('\n')) {
      const match = /^\s*SESSION_SECRET\s*=\s*(.+?)\s*$/.exec(line)
      if (match?.[1]) return match[1].replace(/^["']|["']$/g, '')
    }
  } catch {
    // Fall through to the explicit error below.
  }
  throw new Error(
    'SESSION_SECRET was not found in .dev.vars or the environment.',
  )
}

async function main(): Promise<void> {
  const proxy = (await getPlatformProxy({
    configPath: './wrangler.toml',
    persist: true,
  })) as unknown as {
    env: { DB?: D1Database; R2_BUCKET?: R2BucketLike }
    dispose(): Promise<unknown>
  }

  try {
    const d1 = proxy.env.DB
    const bucket = proxy.env.R2_BUCKET
    if (!d1) throw new Error('Local D1 binding DB is unavailable.')
    if (!bucket) throw new Error('Local R2 binding R2_BUCKET is unavailable.')

    const deps: BackupDeps = {
      db: drizzle(d1 as never, { schema }) as unknown as BackupDeps['db'],
      bucket,
      keyMaterial: deriveBackupKeyMaterial(sessionSecret()),
    }

    const run = await createBackup(deps, {
      trigger: 'manual',
      createdById: null,
      note: 'Phase 6 backup and restore drill (local D1 + R2).',
    })

    const evidence = await runBackupDrill(deps, run.id)

    const object = await bucket.get(run.objectKey)
    if (!object?.body) throw new Error('Backup object could not be read back.')
    const stored = new Uint8Array(await new Response(object.body).arrayBuffer())
    const envelopeMagic = new TextDecoder().decode(stored.slice(0, 7))

    const output = {
      result: 'PASS',
      run: {
        id: run.id,
        status: 'verified',
        trigger: run.trigger,
        objectKey: run.objectKey,
        sizeBytes: run.sizeBytes,
        tableCount: run.tableCount,
        checksum: run.checksum,
        contentChecksum: run.contentChecksum,
        generatedAt: run.generatedAt,
      },
      artifact: {
        envelopeMagic,
        encrypted: envelopeMagic === 'SMSBAK1',
        storedBytes: stored.byteLength,
      },
      evidence,
      tableCounts: run.tableCounts,
    }

    console.log(JSON.stringify(output, null, 2))
    if (!evidence.checksumMatches || !evidence.contentChecksumMatches) {
      throw new Error('Drill evidence reported a checksum mismatch.')
    }
    if (envelopeMagic !== 'SMSBAK1') {
      throw new Error('Stored artifact is not an encrypted SMS backup.')
    }
  } finally {
    await proxy.dispose()
  }
}

main().catch((error: unknown) => {
  console.error(
    JSON.stringify(
      {
        result: 'FAIL',
        error: error instanceof Error ? error.message : String(error),
      },
      null,
      2,
    ),
  )
  process.exitCode = 1
})
