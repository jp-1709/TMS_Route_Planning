import { expose } from 'comlink'
import { readSheet } from 'read-excel-file/web-worker'
import writeXlsx, { type Cell, type Row } from 'write-excel-file/universal-single-thread'
import { parseWall } from '@/lib/time'

export type SheetValue = string | number | null
export interface SheetColumn {
  header: string
  /** `date` takes `YYYY-MM-DD`, `datetime` takes `YYYY-MM-DD HH:mm:ss`, `duration` takes minutes. All become real Excel values. */
  type: 'text' | 'number' | 'date' | 'datetime' | 'duration'
  /** Excel number format, e.g. `0.000`. */
  format?: string
  width?: number
}

export interface SheetData {
  sheet: string
  columns: SheetColumn[]
  rows: SheetValue[][]
  /** Number formats of single cells, where a column mixes them. */
  formats?: (string | undefined)[][]
}

function toCell(value: SheetValue | undefined, column: SheetColumn, format = column.format): Cell {
  if (value === null || value === undefined || value === '') return null
  if (column.type === 'number') return { type: Number, value: Number(value), format: format ?? '0' }
  if (column.type === 'date') return { type: Date, value: parseWall(String(value)), format: 'dd mmm yyyy' }
  if (column.type === 'datetime') return { type: Date, value: parseWall(String(value)), format: 'dd mmm yyyy hh:mm' }
  if (column.type === 'duration') return { type: Number, value: Number(value) / 1440, format: '[h]:mm' }
  return { type: String, value: String(value) }
}

const service = {
  write(sheets: SheetData[]): Promise<ArrayBuffer> {
    return writeXlsx(
      sheets.map(({ sheet, columns, rows, formats }) => {
        const head: Row = columns.map((c) => ({ value: c.header, fontWeight: 'bold', align: c.type === 'number' || c.type === 'duration' ? 'right' : 'left', wrap: true }))
        return { sheet, data: [head, ...rows.map((r, n) => columns.map((c, i) => toCell(r[i], c, formats?.[n]?.[i])))], columns: columns.map((c) => ({ width: c.width ?? 14 })), stickyRowsCount: 1 }
      }),
    ).toArrayBuffer()
  },
  /** First sheet as plain values. Dates come back as `YYYY-MM-DD`. */
  async read(file: Blob): Promise<SheetValue[][]> {
    const rows = await readSheet(file)
    return rows.map((r) => r.map((v) => (v instanceof Date ? v.toISOString().slice(0, 10) : typeof v === 'boolean' ? String(v) : (v as SheetValue))))
  },
}
export type SpreadsheetService = typeof service
expose(service)
