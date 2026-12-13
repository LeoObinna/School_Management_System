/**
 * Web Push transport (Phase 4, spec §5.8).
 *
 * Implements the minimum needed to deliver one notification to one
 * browser subscription: VAPID (ES256) authorization and RFC 8291
 * `aes128gcm` payload encryption, both on WebCrypto so the same code
 * runs in Workers and Node. Credentials are supplied by ProviderConfig;
 * without them the dispatcher records a failed delivery instead of
 * calling this module.
 *
 * Endpoints and keys are never logged by this module.
 */

export interface PushProviderConfig {
  /** base64url uncompressed P-256 public key (65 bytes, VAPID `k`). */
  publicKey: string
  /** base64url raw P-256 private scalar (32 bytes). */
  privateKey: string
  /** `mailto:` or `https:` contact for the VAPID `sub` claim. */
  subject: string
}

export interface PushTarget {
  endpoint: string
  /** Subscription `p256dh` (base64url, 65-byte uncompressed point). */
  p256dh: string
  /** Subscription `auth` secret (base64url, 16 bytes). */
  auth: string
}

export interface PushMessage {
  title: string
  body: string
  link?: string | null
}

const encoder = new TextEncoder()

/** Backing store is always a plain ArrayBuffer here (WebCrypto's BufferSource). */
type Bytes = Uint8Array<ArrayBuffer>

function utf8(value: string): Bytes {
  return encoder.encode(value) as Bytes
}

function concat(...parts: Uint8Array[]): Bytes {
  const length = parts.reduce((total, part) => total + part.length, 0)
  const out = new Uint8Array(length)
  let offset = 0
  for (const part of parts) {
    out.set(part, offset)
    offset += part.length
  }
  return out
}

function base64UrlDecode(value: string): Bytes {
  const normalized = value.replace(/-/g, '+').replace(/_/g, '/')
  const padded = normalized + '='.repeat((4 - (normalized.length % 4)) % 4)
  const binary = atob(padded)
  const out = new Uint8Array(binary.length)
  for (let i = 0; i < binary.length; i += 1) {
    out[i] = binary.charCodeAt(i)
  }
  return out
}

function base64UrlEncode(bytes: Uint8Array): string {
  let binary = ''
  for (const byte of bytes) binary += String.fromCharCode(byte)
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

async function hkdf(
  salt: Bytes,
  ikm: Bytes,
  info: Bytes,
  length: number,
): Promise<Bytes> {
  const key = await crypto.subtle.importKey('raw', ikm, 'HKDF', false, [
    'deriveBits',
  ])
  const bits = await crypto.subtle.deriveBits(
    { name: 'HKDF', hash: 'SHA-256', salt, info },
    key,
    length * 8,
  )
  return new Uint8Array(bits)
}

/** Builds the `Authorization: vapid t=…, k=…` header (12h validity). */
async function vapidAuthorization(
  config: PushProviderConfig,
  endpoint: string,
): Promise<string> {
  const publicKey = base64UrlDecode(config.publicKey)
  const privateKey = base64UrlDecode(config.privateKey)
  if (publicKey.length !== 65 || publicKey[0] !== 0x04) {
    throw new Error('VAPID public key must be an uncompressed P-256 point.')
  }
  if (privateKey.length !== 32) {
    throw new Error('VAPID private key must be a 32-byte scalar.')
  }

  const key = await crypto.subtle.importKey(
    'jwk',
    {
      kty: 'EC',
      crv: 'P-256',
      x: base64UrlEncode(publicKey.slice(1, 33)),
      y: base64UrlEncode(publicKey.slice(33, 65)),
      d: base64UrlEncode(privateKey),
    },
    { name: 'ECDSA', namedCurve: 'P-256' },
    false,
    ['sign'],
  )

  const origin = new URL(endpoint).origin
  const header = base64UrlEncode(utf8(JSON.stringify({ typ: 'JWT', alg: 'ES256' })))
  const claims = base64UrlEncode(
    utf8(
      JSON.stringify({
        aud: origin,
        exp: Math.floor(Date.now() / 1000) + 12 * 60 * 60,
        sub: config.subject,
      }),
    ),
  )
  const signingInput = `${header}.${claims}`
  const signature = await crypto.subtle.sign(
    { name: 'ECDSA', hash: 'SHA-256' },
    key,
    utf8(signingInput),
  )
  return `vapid t=${signingInput}.${base64UrlEncode(
    new Uint8Array(signature),
  )}, k=${config.publicKey}`
}

/** Encrypts one payload per RFC 8291 (`aes128gcm`, single record). */
async function encryptPayload(
  target: PushTarget,
  payload: unknown,
): Promise<Bytes> {
  const uaPublic = base64UrlDecode(target.p256dh)
  const authSecret = base64UrlDecode(target.auth)
  if (uaPublic.length !== 65) {
    throw new Error('Push subscription public key is invalid.')
  }

  const ephemeral = await crypto.subtle.generateKey(
    { name: 'ECDH', namedCurve: 'P-256' },
    true,
    ['deriveBits'],
  )
  const ephemeralPublic = new Uint8Array(
    await crypto.subtle.exportKey('raw', ephemeral.publicKey),
  )
  const uaKey = await crypto.subtle.importKey(
    'raw',
    uaPublic,
    { name: 'ECDH', namedCurve: 'P-256' },
    false,
    [],
  )
  const shared = new Uint8Array(
    await crypto.subtle.deriveBits(
      { name: 'ECDH', public: uaKey },
      ephemeral.privateKey,
      256,
    ),
  )

  const ikm = await hkdf(
    authSecret,
    shared,
    concat(utf8('WebPush: info\0'), uaPublic, ephemeralPublic),
    32,
  )
  const salt = crypto.getRandomValues(new Uint8Array(16))
  const contentKey = await hkdf(
    salt,
    ikm,
    utf8('Content-Encoding: aes128gcm\0'),
    16,
  )
  const nonce = await hkdf(salt, ikm, utf8('Content-Encoding: nonce\0'), 12)

  const key = await crypto.subtle.importKey('raw', contentKey, 'AES-GCM', false, [
    'encrypt',
  ])
  const plaintext = concat(utf8(JSON.stringify(payload)), new Uint8Array([0x02]))
  const ciphertext = new Uint8Array(
    await crypto.subtle.encrypt(
      { name: 'AES-GCM', iv: nonce, tagLength: 128 },
      key,
      plaintext,
    ),
  )

  // Header: salt(16) | record size(4) | key id length(1) | key id(65)
  const recordSize = new Uint8Array([0x00, 0x00, 0x10, 0x00])
  return concat(
    salt,
    recordSize,
    new Uint8Array([ephemeralPublic.length]),
    ephemeralPublic,
    ciphertext,
  )
}

/**
 * Sends one push message. Throws on transport/key errors so the queue
 * consumer can retry; a 404/410 means the subscription is gone and the
 * caller should revoke it.
 */
export async function sendPush(
  config: PushProviderConfig,
  target: PushTarget,
  message: PushMessage,
): Promise<{ providerMessageId: string | null }> {
  const authorization = await vapidAuthorization(config, target.endpoint)
  const body = await encryptPayload(target, message)

  const response = await fetch(target.endpoint, {
    method: 'POST',
    headers: {
      Authorization: authorization,
      'Content-Encoding': 'aes128gcm',
      'Content-Type': 'application/octet-stream',
      TTL: '86400',
      Urgency: 'normal',
    },
    body: body as unknown as BodyInit,
  })

  if (!response.ok) {
    throw new Error(`Push service responded ${response.status}.`)
  }
  return { providerMessageId: response.headers.get('location') }
}
