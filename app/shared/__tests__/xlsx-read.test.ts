/** Phase 4: the import page reads Excel workbooks in the browser. */
import { describe, expect, it } from 'vitest'
import writeXlsxFile from 'write-excel-file/universal'
import { excelSerialToDate, readXlsxRows, rowsToCsv, XlsxReadError } from '../utils/xlsx-read'
import { parseCsvRecords } from '../../server/utils/imports/csv'

type Cell = { value: string | number | Date; format?: string } | null

async function workbook(data: Cell[][]): Promise<Uint8Array> {
  const blob = await writeXlsxFile(data as never).toBlob()
  return new Uint8Array(await blob.arrayBuffer())
}

describe('xlsx reader', () => {
  it('reads text, numbers and date cells from the first sheet', async () => {
    const bytes = await workbook([
      [{ value: 'first_name' }, { value: 'date_of_birth' }, { value: 'guardian1_phone' }, { value: 'opening_balance' }],
      [
        { value: 'Ada, "Ify"' },
        { value: new Date(Date.UTC(2018, 2, 14)), format: 'dd/mm/yyyy' },
        { value: '08031234567' },
        { value: 42000.5 },
      ],
      [{ value: 'Tobi' }, null, { value: 8051112222 }, { value: 0 }],
    ])
    const rows = await readXlsxRows(bytes)
    expect(rows).toEqual([
      ['first_name', 'date_of_birth', 'guardian1_phone', 'opening_balance'],
      ['Ada, "Ify"', '2018-03-14', '08031234567', '42000.5'],
      ['Tobi', '', '8051112222', '0'],
    ])
    // Round-trips through the CSV the server parses.
    const { records } = parseCsvRecords(rowsToCsv(rows))
    expect(records[0]!.values.first_name).toBe('Ada, "Ify"')
    expect(records[1]!.values.guardian1_phone).toBe('8051112222')
  })

  it('converts Excel serial days', () => {
    expect(excelSerialToDate(43173)).toBe('2018-03-14')
    expect(excelSerialToDate(1)).toBe('1899-12-31')
  })

  it('refuses files that are not workbooks', async () => {
    await expect(readXlsxRows(new TextEncoder().encode('first_name,last_name\nAda,Okafor'))).rejects.toBeInstanceOf(
      XlsxReadError,
    )
  })
})
