/**
 * Per-user PDF watermark (requirements §7, Phase 7).
 *
 * Restricted and confidential documents are stamped with the downloading
 * user's identity plus the download timestamp so a leaked copy can be
 * traced. Best-effort by design: the caller falls back to the original
 * bytes when the document cannot be parsed (scanned PDFs, malformed
 * attachments) so a watermark failure never blocks a legitimate download.
 *
 * Uses `pdf-lib` with a standard Helvetica font — Latin text only, the
 * same constraint as the report-card and receipt renderers.
 */
import { PDFDocument, StandardFonts, degrees, rgb } from 'pdf-lib'

export interface WatermarkOptions {
  /** Human identity to stamp, e.g. "Ada Okoro <ada@school>" */
  label: string
  /** ISO timestamp rendered next to the label. */
  timestamp?: string
  /** 0–1; defaults to a light diagonal wash. */
  opacity?: number
}

export function isPdfMimeType(mimeType: string | null | undefined): boolean {
  return (mimeType ?? '').toLowerCase().split(';')[0]!.trim() === 'application/pdf'
}

/** Returns watermarked PDF bytes. Throws when the PDF cannot be parsed. */
export async function watermarkPdf(
  bytes: Uint8Array,
  options: WatermarkOptions,
): Promise<Uint8Array> {
  const document = await PDFDocument.load(bytes, { ignoreEncryption: true })
  const font = await document.embedFont(StandardFonts.HelveticaBold)
  const text = options.timestamp
    ? `${options.label} · ${options.timestamp}`
    : options.label
  const opacity = options.opacity ?? 0.12

  for (const page of document.getPages()) {
    const { width, height } = page.getSize()
    const size = Math.max(12, Math.min(26, width / 26))
    const stepY = Math.max(110, height / 5)
    const stepX = Math.max(220, font.widthOfTextAtSize(text, size) + 120)
    for (let y = -stepY; y < height + stepY; y += stepY) {
      for (let x = -stepX; x < width + stepX; x += stepX) {
        page.drawText(text, {
          x,
          y,
          size,
          font,
          color: rgb(0.45, 0.45, 0.52),
          opacity,
          rotate: degrees(35),
        })
      }
    }
  }

  document.setProducer('Victorious Children School SMS')
  document.setModificationDate(new Date())
  return document.save()
}
