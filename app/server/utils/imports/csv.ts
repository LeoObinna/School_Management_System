/**
 * RFC 4180 CSV reader for staged imports (Phase 9).
 *
 * Deliberately dependency-free and byte-oriented: the same code runs in
 * the Worker, the Node dev server and Vitest. Excel files are not read
 * here — the pilot procedure is "Save as CSV UTF-8" first (see the
 * Phase 9 training notes), which keeps the parser small and auditable.
 *
 * Structural problems (empty file, unterminated quote, duplicate or
 * blank header, a data row wider than the header) throw
 * {@link CsvParseError}; row-level domain errors are the planner's job.
 */

export class CsvParseError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'CsvParseError'
  }
}

export interface ParsedCsvRow {
  /** 1-based line the record starts on (header is line 1). */
  line: number
  cells: string[]
}

export interface CsvRecord {
  rowNumber: number
  values: Record<string, string>
}

/** Header normalisation: `"First Name"` → `first_name`. */
export function normalizeHeader(header: string): string {
  return header
    .trim()
    .toLowerCase()
    .replace(/[\s-]+/g, '_')
    .replace(/[^a-z0-9_]/g, '')
}

/**
 * Splits the document into records. Blank lines are skipped but their
 * newlines still advance line numbers so error reports match the file
 * the user is looking at.
 */
export function parseCsvRows(text: string): ParsedCsvRow[] {
  const input = text.charCodeAt(0) === 0xfeff ? text.slice(1) : text
  const rows: ParsedCsvRow[] = []
  let cells: string[] = []
  let field = ''
  let inQuotes = false
  let line = 1
  let rowLine = 1

  const endField = (): void => {
    cells.push(field)
    field = ''
  }

  const endRow = (): void => {
    endField()
    if (!cells.every((cell) => cell.trim() === '')) {
      rows.push({ line: rowLine, cells })
    }
    cells = []
    rowLine = line
  }

  for (let i = 0; i < input.length; i++) {
    const char = input[i]!
    if (inQuotes) {
      if (char === '"') {
        if (input[i + 1] === '"') {
          field += '"'
          i++
        } else {
          inQuotes = false
        }
      } else {
        if (char === '\n') line++
        field += char
      }
      continue
    }
    if (char === '"') {
      inQuotes = true
      continue
    }
    if (char === ',') {
      endField()
      continue
    }
    if (char === '\r') {
      if (input[i + 1] === '\n') i++
      line++
      endRow()
      continue
    }
    if (char === '\n') {
      line++
      endRow()
      continue
    }
    field += char
  }

  if (inQuotes) {
    throw new CsvParseError(
      `Unterminated quoted field starting on line ${rowLine}.`,
    )
  }
  if (field !== '' || cells.length > 0) endRow()
  return rows
}

export interface ParsedCsvDocument {
  headers: string[]
  records: CsvRecord[]
}

/** Parses headers + data rows, rejecting ambiguous structures. */
export function parseCsvRecords(text: string): ParsedCsvDocument {
  const rows = parseCsvRows(text)
  if (rows.length === 0) {
    throw new CsvParseError('The file is empty.')
  }
  const headerRow = rows[0]!
  const headers = headerRow.cells.map(normalizeHeader)
  if (headers.some((header) => header === '')) {
    throw new CsvParseError('Every column needs a header.')
  }
  const seen = new Set<string>()
  for (const header of headers) {
    if (seen.has(header)) {
      throw new CsvParseError(`Duplicate column "${header}".`)
    }
    seen.add(header)
  }

  const records = rows.slice(1).map<CsvRecord>((row) => {
    if (row.cells.length > headers.length) {
      throw new CsvParseError(
        `Line ${row.line} has ${row.cells.length} columns; the header defines ${headers.length}.`,
      )
    }
    const values: Record<string, string> = {}
    headers.forEach((header, index) => {
      values[header] = (row.cells[index] ?? '').trim()
    })
    return { rowNumber: row.line, values }
  })

  return { headers, records }
}
