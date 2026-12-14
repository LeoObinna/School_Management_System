/**
 * Phase 7 gate — document security policy, cryptography and watermarking.
 *
 * Proves the parts of the document lifecycle that must hold regardless
 * of database state: scan classification, per-category role
 * authorization, consent gating, retention/purge eligibility, AES-GCM
 * round-tripping, signed-token expiry and PDF watermarking.
 */
import { describe, expect, it } from 'vitest'
import { PDFDocument } from 'pdf-lib'
import {
  DOCUMENT_RETENTION_DAYS,
  DOCUMENT_CATEGORY_ACCESS,
  canDownloadDocumentCategory,
  canUploadDocumentCategory,
  computeRetainUntil,
  consentGateApplies,
  defaultRetentionClass,
  documentCategoryGroup,
  isConsentActive,
  isPurgeEligible,
  requiresWatermark,
  scanAllowsDownload,
  scanDocumentBytes,
} from '../../../../shared/utils/document-security-policy'
import {
  decryptDocumentBytes,
  encryptDocumentBytes,
  hashClientAddress,
  isEncryptedDocument,
  sha256Hex,
  signDownloadToken,
  verifyDownloadToken,
} from '../crypto'
import { watermarkPdf } from '../../pdf/watermark'

const SECRET = 'test-session-secret'

function bytesOf(text: string): Uint8Array {
  return new TextEncoder().encode(text)
}

function concat(parts: number[][]): Uint8Array {
  return new Uint8Array(parts.flat())
}

async function samplePdf(): Promise<Uint8Array> {
  const pdf = await PDFDocument.create()
  pdf.addPage([595, 842])
  return pdf.save()
}

describe('scanDocumentBytes — deterministic malware/content gate', () => {
  it('passes an ordinary PDF', () => {
    const result = scanDocumentBytes(bytesOf('%PDF-1.7\n1 0 obj\n<<>>\nendobj'))
    expect(result.status).toBe('clean')
    expect(result.detail).toBeNull()
    expect(result.engine).toBe('local-signature-v1')
  })

  it('blocks the EICAR anti-malware test signature', () => {
    const result = scanDocumentBytes(
      bytesOf(
        'X5O!P%@AP[4\\PZX54(P^)7CC)7}$EICAR-STANDARD-ANTIVIRUS-TEST-FILE!$H+H*',
      ),
    )
    expect(result.status).toBe('infected')
    expect(result.detail).toMatch(/EICAR/)
  })

  it('blocks a Windows executable renamed to .pdf', () => {
    const result = scanDocumentBytes(concat([[0x4d, 0x5a], [0x00, 0x01]]))
    expect(result.status).toBe('infected')
    expect(result.detail).toMatch(/executable/i)
  })

  it('blocks an ELF binary', () => {
    const result = scanDocumentBytes(
      concat([[0x7f, 0x45, 0x4c, 0x46], [0x02]]),
    )
    expect(result.status).toBe('infected')
  })

  it('blocks PDF JavaScript / launch actions', () => {
    const javascript = scanDocumentBytes(
      bytesOf('%PDF-1.7\n<< /Type /Catalog /JavaScript (alert(1)) >>'),
    )
    expect(javascript.status).toBe('infected')
    expect(javascript.detail).toMatch(/active content/i)

    const launch = scanDocumentBytes(
      bytesOf('%PDF-1.7\n<< /Launch (cmd.exe) >>'),
    )
    expect(launch.status).toBe('infected')
  })

  it('blocks embedded script content in HTML/SVG uploads', () => {
    const result = scanDocumentBytes(
      bytesOf('<html><script>alert(1)</script></html>'),
    )
    expect(result.status).toBe('infected')
  })

  it('fails an empty byte-set', () => {
    const result = scanDocumentBytes(new Uint8Array())
    expect(result.status).toBe('failed')
  })

  it('only allows clean scans to be downloaded', () => {
    expect(scanAllowsDownload('clean')).toBe(true)
    expect(scanAllowsDownload('pending')).toBe(false)
    expect(scanAllowsDownload('infected')).toBe(false)
    expect(scanAllowsDownload('failed')).toBe(false)
  })
})

describe('category authorization', () => {
  const admin = ['admin']

  it('maps catalogue labels and unknown labels to groups', () => {
    expect(documentCategoryGroup('Medical history')).toBe('medical')
    expect(documentCategoryGroup('Audit report')).toBe('finance')
    expect(documentCategoryGroup('Safeguarding policy')).toBe('policies')
    expect(documentCategoryGroup('Something custom')).toBe('general')
    expect(documentCategoryGroup(null)).toBe('general')
  })

  it('lets admins bypass every category rule', () => {
    expect(canUploadDocumentCategory('Medical history', admin)).toBe(true)
    expect(canDownloadDocumentCategory('Audit report', admin)).toBe(true)
  })

  it('restricts sensitive uploads to the owning role', () => {
    expect(canUploadDocumentCategory('Medical history', ['nurse'])).toBe(true)
    expect(canUploadDocumentCategory('Medical history', ['teacher'])).toBe(false)
    expect(canUploadDocumentCategory('Audit report', ['accountant'])).toBe(true)
    expect(canUploadDocumentCategory('Audit report', ['teacher'])).toBe(false)
    expect(
      canUploadDocumentCategory('Employment contract', ['hr_officer']),
    ).toBe(true)
    expect(
      canUploadDocumentCategory('Employment contract', ['accountant']),
    ).toBe(false)
  })

  it('restricts sensitive downloads to the owning roles', () => {
    expect(canDownloadDocumentCategory('Medical history', ['nurse'])).toBe(true)
    expect(
      canDownloadDocumentCategory('Medical history', ['counsellor']),
    ).toBe(true)
    expect(
      canDownloadDocumentCategory('Medical history', ['accountant']),
    ).toBe(false)
    expect(canDownloadDocumentCategory('Audit report', ['accountant'])).toBe(
      true,
    )
  })

  it('keeps policies readable by every staff role and general uploads open', () => {
    expect(
      canDownloadDocumentCategory('Safeguarding policy', ['teacher']),
    ).toBe(true)
    expect(canDownloadDocumentCategory('Something custom', ['teacher'])).toBe(
      true,
    )
    expect(canUploadDocumentCategory('Something custom', ['teacher'])).toBe(
      true,
    )
  })

  it('declares consent only for the medical group', () => {
    expect(DOCUMENT_CATEGORY_ACCESS.medical.requiresConsent).toBe(true)
    expect(DOCUMENT_CATEGORY_ACCESS.finance.requiresConsent).toBe(false)
  })
})

describe('consent gating', () => {
  it('applies only to student-owned medical records', () => {
    expect(consentGateApplies('Medical history', 'student')).toBe(true)
    expect(consentGateApplies('Medical history', 'staff')).toBe(false)
    expect(consentGateApplies('Audit report', 'student')).toBe(false)
    expect(consentGateApplies(null, 'student')).toBe(false)
  })

  it('treats granted, unexpired consent as active', () => {
    const now = '2026-03-01T00:00:00.000Z'
    expect(isConsentActive({ status: 'granted', expiresAt: null }, now)).toBe(
      true,
    )
    expect(
      isConsentActive(
        { status: 'granted', expiresAt: '2026-04-01T00:00:00.000Z' },
        now,
      ),
    ).toBe(true)
    expect(
      isConsentActive(
        { status: 'granted', expiresAt: '2026-02-01T00:00:00.000Z' },
        now,
      ),
    ).toBe(false)
  })

  it('treats revoked consent as inactive regardless of expiry', () => {
    expect(
      isConsentActive(
        { status: 'revoked', expiresAt: '2099-01-01T00:00:00.000Z' },
        '2026-03-01T00:00:00.000Z',
      ),
    ).toBe(false)
  })
})

describe('watermark requirement', () => {
  it('watermarks restricted and confidential downloads only', () => {
    expect(requiresWatermark('restricted')).toBe(true)
    expect(requiresWatermark('confidential')).toBe(true)
    expect(requiresWatermark('internal')).toBe(false)
    expect(requiresWatermark('public')).toBe(false)
  })
})

describe('retention policy', () => {
  it('derives a retention class from the category', () => {
    expect(defaultRetentionClass('Medical history')).toBe('medical')
    expect(defaultRetentionClass('Audit report')).toBe('financial')
    expect(defaultRetentionClass('Scheme of work')).toBe('academic')
    expect(defaultRetentionClass('Safeguarding policy')).toBe('standard')
  })

  it('computes keep-until and never expires permanent records', () => {
    const from = '2026-01-01T00:00:00.000Z'
    const standard = computeRetainUntil('standard', from)
    expect(standard).toBe(
      new Date(
        Date.parse(from) + DOCUMENT_RETENTION_DAYS.standard! * 86_400_000,
      ).toISOString(),
    )
    expect(computeRetainUntil('permanent', from)).toBeNull()
  })

  it('purges only when the date passed, without a legal hold', () => {
    const now = '2026-06-01T00:00:00.000Z'
    const base = {
      retentionClass: 'standard' as const,
      retainUntil: '2026-05-01T00:00:00.000Z',
      legalHold: false,
      purgedAt: null,
    }
    expect(isPurgeEligible(base, now)).toBe(true)
    expect(isPurgeEligible({ ...base, legalHold: true }, now)).toBe(false)
    expect(isPurgeEligible({ ...base, purgedAt: now }, now)).toBe(false)
    expect(
      isPurgeEligible(
        { ...base, retentionClass: 'permanent', retainUntil: null },
        now,
      ),
    ).toBe(false)
    expect(
      isPurgeEligible(
        { ...base, retainUntil: '2026-07-01T00:00:00.000Z' },
        now,
      ),
    ).toBe(false)
  })
})

describe('document cryptography', () => {
  it('hashes deterministically', async () => {
    const a = await sha256Hex(bytesOf('same bytes'))
    const b = await sha256Hex(bytesOf('same bytes'))
    expect(a).toBe(b)
    expect(a).toMatch(/^[a-f0-9]{64}$/)
  })

  it('round-trips AES-GCM encryption and marks the envelope', async () => {
    const plain = bytesOf('sensitive medical record')
    const encrypted = await encryptDocumentBytes(plain, SECRET)
    expect(isEncryptedDocument(encrypted)).toBe(true)
    expect(new TextDecoder().decode(encrypted)).not.toContain('medical')
    const decrypted = await decryptDocumentBytes(encrypted, SECRET)
    expect(new TextDecoder().decode(decrypted)).toBe('sensitive medical record')
  })

  it('rejects decryption with the wrong key', async () => {
    const encrypted = await encryptDocumentBytes(bytesOf('x'), SECRET)
    await expect(
      decryptDocumentBytes(encrypted, 'other-secret'),
    ).rejects.toThrow()
  })

  it('leaves plaintext objects untouched', async () => {
    const plain = bytesOf('plain')
    expect(await decryptDocumentBytes(plain, SECRET)).toEqual(plain)
  })

  it('signs and verifies a download token', async () => {
    const claims = {
      documentId: 'doc-1',
      userId: 'user-1',
      expiresAt: '2026-03-01T00:05:00.000Z',
    }
    const token = await signDownloadToken(claims, SECRET)
    const verified = await verifyDownloadToken(
      token,
      SECRET,
      '2026-03-01T00:00:00.000Z',
    )
    expect(verified).toEqual(claims)
  })

  it('rejects expired, tampered and foreign-secret tokens', async () => {
    const claims = {
      documentId: 'doc-1',
      userId: 'user-1',
      expiresAt: '2026-03-01T00:05:00.000Z',
    }
    const token = await signDownloadToken(claims, SECRET)
    expect(
      await verifyDownloadToken(token, SECRET, '2026-03-01T00:06:00.000Z'),
    ).toBeNull()
    expect(
      await verifyDownloadToken(`${token}x`, SECRET, '2026-03-01T00:00:00.000Z'),
    ).toBeNull()
    expect(
      await verifyDownloadToken(
        token,
        'another-secret',
        '2026-03-01T00:00:00.000Z',
      ),
    ).toBeNull()
  })

  it('hashes client addresses with the secret salt', async () => {
    const a = await hashClientAddress('203.0.113.9', SECRET)
    const b = await hashClientAddress('203.0.113.9', 'other')
    expect(a).toMatch(/^[a-f0-9]{64}$/)
    expect(a).not.toBe(b)
    expect(await hashClientAddress(null, SECRET)).toBeNull()
  })
})

describe('PDF watermarking', () => {
  it('returns a valid PDF with the same page count', async () => {
    const original = await samplePdf()
    const marked = await watermarkPdf(original, {
      label: 'Ada Okoro <ada@school.test>',
      timestamp: '2026-03-01T00:00:00.000Z',
    })
    const reloaded = await PDFDocument.load(marked)
    expect(reloaded.getPageCount()).toBe(1)
    expect(marked.byteLength).toBeGreaterThan(original.byteLength)
  })
})
