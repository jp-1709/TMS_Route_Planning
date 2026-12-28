import { expose } from 'comlink'
import readSheets from 'read-excel-file/web-worker'
import {
  buildOrders, checkAll, editLine, findHeader, groupLines, hasError, readLines, SHEET_NAME, summarize,
  type CellValue, type CheckContext, type ImportField, type ImportLine, type ImportOrder, type Issue, type IssueGroup, type Mapping,
} from '@/domain/order-import'

export interface SheetInfo {
  sheets: string[]
  sheet: string
  header: string[]
  mapping: Mapping
  /** The first lines under the heading, to help with matching columns. */
  sample: string[][]
  rowCount: number
}
export interface CheckResult {
  issues: Map<number, Issue[]>
  groups: IssueGroup[]
  orders: number
  readyOrders: number
  readyLines: number
}

const text = (v: CellValue | undefined) => (v === null || v === undefined ? '' : String(v))

// The file stays in the worker. The page only holds the lines it shows.
let book: { name: string; rows: CellValue[][] }[] = []
let current = { rows: [] as CellValue[][], header: 0 }
let lines: ImportLine[] = []
let context: CheckContext = { today: '', outlets: new Set(), items: new Map(), existing: new Set() }
let issues = new Map<number, Issue[]>()

function choose(name?: string): SheetInfo {
  const page = book.find((s) => s.name === name) ?? book.find((s) => s.name.trim().toLowerCase() === SHEET_NAME.toLowerCase()) ?? book[0]!
  const { index, mapping } = findHeader(page.rows)
  current = { rows: page.rows, header: index }
  const below = page.rows.slice(index + 1)
  return {
    sheets: book.map((s) => s.name), sheet: page.name, header: (page.rows[index] ?? []).map(text), mapping,
    sample: below.slice(0, 3).map((r) => r.map(text)), rowCount: below.filter((r) => r.some((c) => c !== null)).length,
  }
}

function check(): CheckResult {
  issues = checkAll(lines, context)
  let orders = 0
  let readyOrders = 0
  let readyLines = 0
  for (const group of groupLines(lines).values()) {
    orders++
    if (group.some((l) => hasError(issues.get(l.row)))) continue
    readyOrders++
    readyLines += group.length
  }
  return { issues, groups: summarize(lines, issues), orders, readyOrders, readyLines }
}

const service = {
  async open(file: Blob): Promise<SheetInfo> {
    const sheets = await readSheets(file)
    book = sheets.map((s) => ({
      name: s.sheet,
      rows: s.data.map((r) => r.map((v): CellValue => (v instanceof Date ? v.toISOString().slice(0, 10) : typeof v === 'boolean' ? String(v) : (v as string | number | null)))),
    }))
    return choose()
  },
  choose: (sheet: string) => choose(sheet),
  read(mapping: Mapping) {
    lines = readLines(current.rows, current.header, mapping)
    return { lines, references: [...new Set(lines.map((l) => l.values.reference).filter(Boolean))] }
  },
  /** Checks all lines. Later calls may send only the part of the context that changed. */
  check(patch: Partial<CheckContext>): CheckResult {
    context = { ...context, ...patch }
    return check()
  },
  edit(rows: number[], field: ImportField, value: string): CheckResult {
    const wanted = new Set(rows)
    lines = lines.map((l) => (wanted.has(l.row) ? editLine(l, field, value) : l))
    return check()
  },
  ready: (): ImportOrder[] => buildOrders(lines, issues).orders,
  /** Takes imported orders out, so what is left can be fixed or downloaded. */
  drop(references: string[]): { lines: ImportLine[]; result: CheckResult } {
    const gone = new Set(references)
    lines = lines.filter((l) => !gone.has(l.values.reference))
    return { lines, result: check() }
  },
}
export type ImportService = typeof service
expose(service)
