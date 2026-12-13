/**
 * Small AES-GCM envelope for at-rest secrets (TOTP seeds).
 *
 * The key is derived from SESSION_SECRET with SHA-256, so rotating the
 * session secret invalidates encrypted MFA seeds (users then re-enroll).
 * Envelope format: `v1.<ivBase64Url>.<ciphertextBase64Url>`.
 *
 * This is application-level protection on top of platform encryption;
 * the derived key is never persisted or logged.
 */
import { bytesToBase64Url, base64UrlToBytes, utf8ToBytes } from './encoding'

const VERSION = 'v1'
const IV_BYTES = 12

async function deriveKey(keyMaterial: string): Promise<CryptoKey> {
  if (!keyMaterial) {
    throw new Error('A non-empty key material is required.')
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

export async function encryptSecret(
  plaintext: string,
  keyMaterial: string,
): Promise<string> {
  const key = await deriveKey(keyMaterial)
  const iv = new Uint8Array(IV_BYTES)
  globalThis.crypto.getRandomValues(iv)
  const ciphertext = new Uint8Array(
    await globalThis.crypto.subtle.encrypt(
      { name: 'AES-GCM', iv },
      key,
      utf8ToBytes(plaintext),
    ),
  )
  return `${VERSION}.${bytesToBase64Url(iv)}.${bytesToBase64Url(ciphertext)}`
}

export async function decryptSecret(
  envelope: string,
  keyMaterial: string,
): Promise<string> {
  const [version, ivPart, ciphertextPart] = envelope.split('.')
  if (version !== VERSION || !ivPart || !ciphertextPart) {
    throw new Error('Unsupported secret envelope.')
  }
  const key = await deriveKey(keyMaterial)
  const plaintext = await globalThis.crypto.subtle.decrypt(
    { name: 'AES-GCM', iv: base64UrlToBytes(ivPart) },
    key,
    base64UrlToBytes(ciphertextPart),
  )
  return new TextDecoder().decode(plaintext)
}
