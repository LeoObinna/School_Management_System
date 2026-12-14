/**
 * Backup byte protection (Phase 9).
 *
 * Snapshots are checksummed and AES-GCM encrypted with a key derived
 * from the application `SESSION_SECRET` before they are written to R2.
 * The envelope is `SMSBAK1` + 12-byte IV + ciphertext, so a truncated or
 * replaced object fails the magic check and a modified ciphertext fails
 * GCM authentication. All primitives are Web Crypto and run unchanged on
 * Workers, Node dev and Vitest.
 */
import { utf8ToBytes } from '../auth/encoding'

const MAGIC = 'SMSBAK1'
const MAGIC_BYTES = utf8ToBytes(MAGIC)
const IV_BYTES = 12

export class BackupIntegrityError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'BackupIntegrityError'
  }
}

/**
 * Domain-separated key material so a document key and a backup key are
 * never interchangeable. Throws when the secret is missing: an
 * unencrypted backup must never be produced.
 */
export function deriveBackupKeyMaterial(sessionSecret: string): string {
  if (!sessionSecret) {
    throw new Error(
      'SESSION_SECRET is not configured; refusing to create an unencrypted backup.',
    )
  }
  return `sms-backup-v1::${sessionSecret}`
}

async function aesKey(keyMaterial: string): Promise<CryptoKey> {
  const digest = await globalThis.crypto.subtle.digest(
    'SHA-256',
    utf8ToBytes(keyMaterial),
  )
  return globalThis.crypto.subtle.importKey(
    'raw',
    new Uint8Array(digest),
    { name: 'AES-GCM' },
    false,
    ['encrypt', 'decrypt'],
  )
}

export async function encryptBackupBytes(
  bytes: Uint8Array,
  keyMaterial: string,
): Promise<Uint8Array> {
  const key = await aesKey(keyMaterial)
  const iv = new Uint8Array(IV_BYTES)
  globalThis.crypto.getRandomValues(iv)
  const ciphertext = new Uint8Array(
    await globalThis.crypto.subtle.encrypt(
      { name: 'AES-GCM', iv },
      key,
      bytes as unknown as ArrayBuffer,
    ),
  )
  const out = new Uint8Array(
    MAGIC_BYTES.length + IV_BYTES + ciphertext.length,
  )
  out.set(MAGIC_BYTES, 0)
  out.set(iv, MAGIC_BYTES.length)
  out.set(ciphertext, MAGIC_BYTES.length + IV_BYTES)
  return out
}

export async function decryptBackupBytes(
  bytes: Uint8Array,
  keyMaterial: string,
): Promise<Uint8Array> {
  if (bytes.length <= MAGIC_BYTES.length + IV_BYTES) {
    throw new BackupIntegrityError('Backup object is truncated.')
  }
  const magicOk = MAGIC_BYTES.every((byte, index) => bytes[index] === byte)
  if (!magicOk) {
    throw new BackupIntegrityError(
      'Backup object is not an SMS backup envelope.',
    )
  }
  const key = await aesKey(keyMaterial)
  const iv = bytes.subarray(MAGIC_BYTES.length, MAGIC_BYTES.length + IV_BYTES)
  const ciphertext = bytes.subarray(MAGIC_BYTES.length + IV_BYTES)
  try {
    return new Uint8Array(
      await globalThis.crypto.subtle.decrypt(
        { name: 'AES-GCM', iv: iv as unknown as ArrayBuffer },
        key,
        ciphertext as unknown as ArrayBuffer,
      ),
    )
  } catch {
    throw new BackupIntegrityError(
      'Backup could not be decrypted: wrong key or tampered object.',
    )
  }
}
