/**
 * Document byte protection (Phase 7): hashing, at-rest AES-GCM and
 * short-lived signed download tokens.
 *
 * All primitives use Web Crypto so the same code runs on Cloudflare
 * Workers, the Node dev server and Vitest. Keys are derived from the
 * application `SESSION_SECRET`; nothing derived is ever persisted.
 */
import {
  base64UrlToBytes,
  bytesToBase64Url,
  timingSafeEqual,
  utf8ToBytes,
} from '../auth/encoding'

const AES_IV_BYTES = 12
const ENCRYPTION_MAGIC = 'SMSENC1'
const ENCRYPTION_MAGIC_BYTES = utf8ToBytes(ENCRYPTION_MAGIC)

/** SHA-256 of the raw bytes as lowercase hex (duplicate detection key). */
export async function sha256Hex(bytes: Uint8Array): Promise<string> {
  const digest = await globalThis.crypto.subtle.digest(
    'SHA-256',
    bytes as unknown as ArrayBuffer,
  )
  return [...new Uint8Array(digest)]
    .map((byte) => byte.toString(16).padStart(2, '0'))
    .join('')
}

async function deriveAesKey(keyMaterial: string): Promise<CryptoKey> {
  if (!keyMaterial) {
    throw new Error('A document encryption key is not configured.')
  }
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

export function isEncryptedDocument(bytes: Uint8Array): boolean {
  if (bytes.length < ENCRYPTION_MAGIC_BYTES.length) return false
  return ENCRYPTION_MAGIC_BYTES.every(
    (byte, index) => bytes[index] === byte,
  )
}

/**
 * Encrypts an object for storage: `SMSENC1` magic + 12-byte IV +
 * AES-GCM ciphertext. The magic lets the download path detect encrypted
 * objects without trusting the metadata column alone.
 */
export async function encryptDocumentBytes(
  bytes: Uint8Array,
  keyMaterial: string,
): Promise<Uint8Array> {
  const key = await deriveAesKey(keyMaterial)
  const iv = new Uint8Array(AES_IV_BYTES)
  globalThis.crypto.getRandomValues(iv)
  const ciphertext = new Uint8Array(
    await globalThis.crypto.subtle.encrypt(
      { name: 'AES-GCM', iv },
      key,
      bytes as unknown as ArrayBuffer,
    ),
  )
  const out = new Uint8Array(
    ENCRYPTION_MAGIC_BYTES.length + AES_IV_BYTES + ciphertext.length,
  )
  out.set(ENCRYPTION_MAGIC_BYTES, 0)
  out.set(iv, ENCRYPTION_MAGIC_BYTES.length)
  out.set(ciphertext, ENCRYPTION_MAGIC_BYTES.length + AES_IV_BYTES)
  return out
}

/** Reverses {@link encryptDocumentBytes}. Throws on a bad key or tamper. */
export async function decryptDocumentBytes(
  bytes: Uint8Array,
  keyMaterial: string,
): Promise<Uint8Array> {
  if (!isEncryptedDocument(bytes)) return bytes
  const key = await deriveAesKey(keyMaterial)
  const iv = bytes.subarray(
    ENCRYPTION_MAGIC_BYTES.length,
    ENCRYPTION_MAGIC_BYTES.length + AES_IV_BYTES,
  )
  const ciphertext = bytes.subarray(
    ENCRYPTION_MAGIC_BYTES.length + AES_IV_BYTES,
  )
  return new Uint8Array(
    await globalThis.crypto.subtle.decrypt(
      { name: 'AES-GCM', iv: iv as unknown as ArrayBuffer },
      key,
      ciphertext as unknown as ArrayBuffer,
    ),
  )
}

// ---------------------------------------------------------------------------
// Signed download tokens
// ---------------------------------------------------------------------------

export interface DownloadTokenClaims {
  documentId: string
  userId: string
  /** ISO-8601 expiry; the token is dead at or after this instant. */
  expiresAt: string
}

const TOKEN_VERSION = 'docv1'

async function hmacKey(secret: string): Promise<CryptoKey> {
  if (!secret) {
    throw new Error('A signing secret is not configured.')
  }
  return globalThis.crypto.subtle.importKey(
    'raw',
    utf8ToBytes(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign', 'verify'],
  )
}

async function hmacSign(payload: string, secret: string): Promise<Uint8Array> {
  const key = await hmacKey(secret)
  const signature = await globalThis.crypto.subtle.sign(
    'HMAC',
    key,
    utf8ToBytes(payload),
  )
  return new Uint8Array(signature)
}

function isValidClaims(value: unknown): value is DownloadTokenClaims {
  if (!value || typeof value !== 'object') return false
  const claims = value as Record<string, unknown>
  return (
    typeof claims.documentId === 'string' &&
    claims.documentId.length > 0 &&
    typeof claims.userId === 'string' &&
    claims.userId.length > 0 &&
    typeof claims.expiresAt === 'string' &&
    !Number.isNaN(Date.parse(claims.expiresAt))
  )
}

/** `docv1.<base64url(claims)>.<base64url(HMAC-SHA256)>` */
export async function signDownloadToken(
  claims: DownloadTokenClaims,
  secret: string,
): Promise<string> {
  const payload = bytesToBase64Url(
    utf8ToBytes(JSON.stringify(claims)),
  )
  const signature = await hmacSign(`${TOKEN_VERSION}.${payload}`, secret)
  return `${TOKEN_VERSION}.${payload}.${bytesToBase64Url(signature)}`
}

/**
 * Verifies signature and expiry. Returns null for any malformed,
 * tampered or expired token — callers respond 403.
 */
export async function verifyDownloadToken(
  token: string,
  secret: string,
  nowIso: string = new Date().toISOString(),
): Promise<DownloadTokenClaims | null> {
  if (!secret) return null
  const parts = token.split('.')
  if (parts.length !== 3 || parts[0] !== TOKEN_VERSION) return null
  const payload = parts[1]!
  const provided = parts[2]!
  let expected: Uint8Array
  try {
    expected = await hmacSign(`${TOKEN_VERSION}.${payload}`, secret)
  } catch {
    return null
  }
  let actual: Uint8Array
  try {
    actual = base64UrlToBytes(provided)
  } catch {
    return null
  }
  if (!timingSafeEqual(expected, actual)) return null

  let claims: unknown
  try {
    claims = JSON.parse(new TextDecoder().decode(base64UrlToBytes(payload)))
  } catch {
    return null
  }
  if (!isValidClaims(claims)) return null
  if (Date.parse(claims.expiresAt) <= Date.parse(nowIso)) return null
  return claims
}

/** Salted IP hash for the access audit trail (raw addresses never stored). */
export async function hashClientAddress(
  address: string | null,
  secret: string,
): Promise<string | null> {
  if (!address) return null
  return sha256Hex(utf8ToBytes(`${address}:${secret}`))
}
