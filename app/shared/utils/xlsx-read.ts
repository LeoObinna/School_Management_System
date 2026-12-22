/**
 * Minimal .xlsx reader: the first worksheet as rows of text.
 *
 * Schools keep pupil records in Excel, so the import page reads the
 * workbook in the browser and sends CSV text, instead of asking staff to
 * "Save as CSV" first. Only what an import needs is supported: shared and
 * inline strings, numbers, booleans and date-formatted cells (returned as
 * YYYY-MM-DD). Formulas are read from their cached values. No dependency:
 * the zip is read by hand and inflated with the platform's
 * DecompressionStream (browsers, Workers and Node 18+).
 */

export class XlsxReadError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'XlsxReadError'
  }
}

interface ZipEntry {
  name: string
  method: number
  compressedSize: number
  localOffset: number
}

function u16(view: DataView, at: number): number {
  return view.getUint16(at, true)
}
function u32(view: DataView, at: number): number {
  return view.getUint32(at, true)
}

function zipEntries(bytes: Uint8Array): Map<string, ZipEntry> {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  // End of central directory: last 22 bytes, plus up to 64 KiB of comment.
  let eocd = -1
  for (let i = bytes.length - 22; i >= Math.max(0, bytes.length - 65_557); i--) {
    if (u32(view, i) === 0x06054b50) {
      eocd = i
      break
    }
  }
  if (eocd < 0) throw new XlsxReadError('This is not an Excel (.xlsx) file.')
  const count = u16(view, eocd + 10)
  let at = u32(view, eocd + 16)
  const decoder = new TextDecoder()
  const entries = new Map<string, ZipEntry>()
  for (let i = 0; i < count; i++) {
    if (u32(view, at) !== 0x02014b50) throw new XlsxReadError('The Excel file is damaged.')
    const nameLength = u16(view, at + 28)
    const extraLength = u16(view, at + 30)
    const commentLength = u16(view, at + 32)
    const name = decoder.decode(bytes.subarray(at + 46, at + 46 + nameLength))
    entries.set(name, {
      name,
      method: u16(view, at + 10),
      compressedSize: u32(view, at + 20),
      localOffset: u32(view, at + 42),
    })
    at += 46 + nameLength + extraLength + commentLength
  }
  return entries
}

async function inflateRaw(data: Uint8Array): Promise<Uint8Array> {
  const source = new ReadableStream<Uint8Array>({
    start(controller) {
      controller.enqueue(data)
      controller.close()
    },
  })
  const inflate = new DecompressionStream('deflate-raw') as unknown as ReadableWritablePair<Uint8Array, Uint8Array>
  const reader = source.pipeThrough(inflate).getReader()
  const chunks: Uint8Array[] = []
  let length = 0
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    chunks.push(value)
    length += value.length
  }
  const out = new Uint8Array(length)
  let at = 0
  for (const chunk of chunks) {
    out.set(chunk, at)
    at += chunk.length
  }
  return out
}

async function readEntry(bytes: Uint8Array, entry: ZipEntry): Promise<string> {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  const at = entry.localOffset
  if (u32(view, at) !== 0x04034b50) throw new XlsxReadError('The Excel file is damaged.')
  const start = at + 30 + u16(view, at + 26) + u16(view, at + 28)
  const data = bytes.subarray(start, start + entry.compressedSize)
  let raw: Uint8Array
  if (entry.method === 0) raw = data
  else if (entry.method === 8) raw = await inflateRaw(data)
  else throw new XlsxReadError('The Excel file uses a compression this page cannot read. Save it again in Excel.')
  return new TextDecoder().decode(raw)
}

function decodeXml(value: string): string {
  return value.replace(/&(#x[0-9a-f]+|#\d+|amp|lt|gt|quot|apos);/gi, (_, code: string) => {
    const lower = code.toLowerCase()
    if (lower === 'amp') return '&'
    if (lower === 'lt') return '<'
    if (lower === 'gt') return '>'
    if (lower === 'quot') return '"'
    if (lower === 'apos') return "'"
    const n = lower.startsWith('#x') ? Number.parseInt(lower.slice(2), 16) : Number(lower.slice(1))
    return String.fromCodePoint(n)
  })
}

function attr(tag: string, name: string): string | null {
  const m = new RegExp(`\\s${name}="([^"]*)"`).exec(tag)
  return m ? decodeXml(m[1]!) : null
}

/** All <t> text inside a fragment (rich text runs are joined). */
function textOf(fragment: string): string {
  let out = ''
  for (const m of fragment.matchAll(/<t(?:\s[^>]*)?>([\s\S]*?)<\/t>/g)) out += decodeXml(m[1]!)
  return out
}

function sharedStrings(xml: string | null): string[] {
  if (!xml) return []
  return [...xml.matchAll(/<si>([\s\S]*?)<\/si>/g)].map((m) => textOf(m[1]!))
}

const BUILT_IN_DATE_FORMATS = new Set([14, 15, 16, 17, 18, 19, 20, 21, 22, 45, 46, 47])

/** Which cell style indexes display a date. */
function dateStyles(xml: string | null): Set<number> {
  const result = new Set<number>()
  if (!xml) return result
  const custom = new Map<number, string>()
  for (const m of xml.matchAll(/<numFmt\s[^>]*>/g)) {
    const id = Number(attr(m[0], 'numFmtId'))
    custom.set(id, attr(m[0], 'formatCode') ?? '')
  }
  const xfs = /<cellXfs[^>]*>([\s\S]*?)<\/cellXfs>/.exec(xml)?.[1] ?? ''
  let index = 0
  for (const m of xfs.matchAll(/<xf\s[^>]*?(?:\/>|>)/g)) {
    const id = Number(attr(m[0], 'numFmtId') ?? 0)
    const code = custom.get(id)
    // A custom code is a date when it has d/m/y outside quoted text.
    const isDate = BUILT_IN_DATE_FORMATS.has(id)
      || (code !== undefined && /[dmy]/i.test(code.replace(/"[^"]*"|\[[^\]]*\]/g, '')) && !/^general$/i.test(code))
    if (isDate) result.add(index)
    index += 1
  }
  return result
}

/** Excel serial day (1900 system) → YYYY-MM-DD. */
export function excelSerialToDate(serial: number): string {
  const ms = Date.UTC(1899, 11, 30) + Math.round(serial * 86_400_000)
  return new Date(ms).toISOString().slice(0, 10)
}

function columnIndex(ref: string): number {
  const letters = /^[A-Z]+/.exec(ref)?.[0] ?? 'A'
  let n = 0
  for (const ch of letters) n = n * 26 + (ch.charCodeAt(0) - 64)
  return n - 1
}

function formatNumber(raw: string): string {
  const n = Number(raw)
  if (!Number.isFinite(n)) return raw
  if (Number.isInteger(n)) return String(n)
  // Float noise such as 42000.000000000007 becomes 42000.
  return String(Math.round(n * 100) / 100)
}

/** First worksheet in workbook order, as rows of cell text. */
export async function readXlsxRows(data: ArrayBuffer | Uint8Array): Promise<string[][]> {
  const bytes = data instanceof Uint8Array ? data : new Uint8Array(data)
  const entries = zipEntries(bytes)
  const read = async (name: string) => {
    const entry = entries.get(name)
    return entry ? readEntry(bytes, entry) : null
  }

  let sheetPath = 'xl/worksheets/sheet1.xml'
  const [workbook, rels] = await Promise.all([read('xl/workbook.xml'), read('xl/_rels/workbook.xml.rels')])
  const firstSheet = workbook ? /<sheet\s[^>]*>/.exec(workbook)?.[0] : null
  const relId = firstSheet ? attr(firstSheet, 'r:id') : null
  if (relId && rels) {
    const rel = [...rels.matchAll(/<Relationship\s[^>]*>/g)].find((m) => attr(m[0], 'Id') === relId)
    const target = rel ? attr(rel[0], 'Target') : null
    if (target) sheetPath = target.startsWith('/') ? target.slice(1) : `xl/${target.replace(/^\.\//, '')}`
  }
  const sheet = await read(sheetPath)
  if (!sheet) throw new XlsxReadError('The workbook has no worksheet.')
  const [strings, styles] = await Promise.all([read('xl/sharedStrings.xml'), read('xl/styles.xml')])
  const shared = sharedStrings(strings)
  const dates = dateStyles(styles)

  const rows: string[][] = []
  for (const rowMatch of sheet.matchAll(/<row\b([^>]*?)(?:\/>|>([\s\S]*?)<\/row>)/g)) {
    const rowNumber = Number(attr(rowMatch[1] ?? '', 'r') ?? rows.length + 1)
    const cells: string[] = []
    let next = 0
    for (const c of (rowMatch[2] ?? '').matchAll(/<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
      const tag = c[1] ?? ''
      const body = c[2] ?? ''
      const ref = attr(tag, 'r')
      const col = ref ? columnIndex(ref) : next
      next = col + 1
      const type = attr(tag, 't')
      const style = Number(attr(tag, 's') ?? -1)
      const v = /<v>([\s\S]*?)<\/v>/.exec(body)?.[1]
      let value = ''
      if (type === 's') value = shared[Number(v)] ?? ''
      else if (type === 'inlineStr') value = textOf(body)
      else if (type === 'str') value = decodeXml(v ?? '')
      else if (type === 'b') value = v === '1' ? 'TRUE' : 'FALSE'
      else if (type === 'e') value = ''
      else if (v !== undefined) value = dates.has(style) ? excelSerialToDate(Number(v)) : formatNumber(v)
      cells[col] = value.trim()
    }
    // Keep line numbers matching what the user sees in Excel.
    while (rows.length < rowNumber - 1) rows.push([])
    rows[rowNumber - 1] = Array.from(cells, (cell) => cell ?? '')
  }
  // Drop trailing empty rows and pad every row to the header width.
  while (rows.length > 0 && rows[rows.length - 1]!.every((c) => !c)) rows.pop()
  const width = Math.max(0, ...rows.map((r) => {
    let w = r.length
    while (w > 0 && !r[w - 1]) w--
    return w
  }))
  return rows.map((r) => Array.from({ length: width }, (_, i) => r[i] ?? ''))
}

function csvCell(value: string): string {
  return /[",\n\r]/.test(value) ? `"${value.replace(/"/g, '""')}"` : value
}

/** Rows → CSV text the import endpoint accepts. */
export function rowsToCsv(rows: string[][]): string {
  return `${rows.map((r) => r.map(csvCell).join(',')).join('\n')}\n`
}
