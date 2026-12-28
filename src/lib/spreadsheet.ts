import { wrap, type Remote } from 'comlink'
import type { SheetColumn, SheetData, SheetValue, SpreadsheetService } from '@/workers/spreadsheet.worker'
import { output } from './output'

export type { SheetColumn, SheetData, SheetValue }

/** Runs one job in its own worker. The signal stops the worker at once, whatever it is doing. */
async function run<T>(job: (s: Remote<SpreadsheetService>) => Promise<T>, signal?: AbortSignal): Promise<T> {
  signal?.throwIfAborted()
  const worker = new Worker(new URL('../workers/spreadsheet.worker.ts', import.meta.url), { type: 'module' })
  try {
    return await new Promise<T>((resolve, reject) => {
      worker.onerror = (e) => reject(new Error(e.message || 'The spreadsheet worker could not start.'))
      signal?.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError')), { once: true })
      job(wrap<SpreadsheetService>(worker)).then(resolve, reject)
    })
  } finally {
    worker.terminate()
  }
}

const MIME = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'

export interface SheetExport<T> {
  sheet: string
  filename: string
  columns: (SheetColumn & { value: (row: T) => SheetValue })[]
}
export function toSheet<T>(spec: Pick<SheetExport<T>, 'sheet' | 'columns'>, rows: readonly T[]): SheetData {
  return { sheet: spec.sheet, columns: spec.columns.map(({ header, type, format, width }) => ({ header, type, format, width })), rows: rows.map((r) => spec.columns.map((c) => c.value(r))) }
}
export async function saveXlsx(filename: string, sheets: SheetData[], signal?: AbortSignal) {
  const buffer = await run((s) => s.write(sheets), signal)
  await output().save(new Blob([buffer], { type: MIME }), filename)
}
export const readXlsx = (file: Blob, signal?: AbortSignal) => run((s) => s.read(file), signal)
