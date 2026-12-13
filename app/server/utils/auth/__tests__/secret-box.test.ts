import { describe, expect, it } from 'vitest'
import { decryptSecret, encryptSecret } from '../secret-box'

const KEY = 'test-session-secret-value'

describe('secret box (AES-GCM envelope)', () => {
  it('round-trips a secret', async () => {
    const envelope = await encryptSecret('GEZDGNBVGY3TQOJQ', KEY)
    expect(envelope.startsWith('v1.')).toBe(true)
    await expect(decryptSecret(envelope, KEY)).resolves.toBe(
      'GEZDGNBVGY3TQOJQ',
    )
  })

  it('produces a different ciphertext for every encryption', async () => {
    const first = await encryptSecret('same-value', KEY)
    const second = await encryptSecret('same-value', KEY)
    expect(first).not.toBe(second)
  })

  it('fails with a different key', async () => {
    const envelope = await encryptSecret('secret', KEY)
    await expect(decryptSecret(envelope, 'other-key')).rejects.toThrow()
  })

  it('rejects tampered or malformed envelopes', async () => {
    const envelope = await encryptSecret('secret', KEY)
    const [version, iv, ciphertext] = envelope.split('.')
    const tampered = `${version}.${iv}.${ciphertext!.slice(0, -2)}AA`
    await expect(decryptSecret(tampered, KEY)).rejects.toThrow()
    await expect(decryptSecret('not-an-envelope', KEY)).rejects.toThrow(
      /Unsupported secret envelope/,
    )
  })
})
