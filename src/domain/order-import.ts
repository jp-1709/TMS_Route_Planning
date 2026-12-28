import { isIsoDate, toIsoDate } from '@/lib/time'

/** One item line of the upload sheet. Everything stays text until it is checked, so typing errors remain editable. */
export const IMPORT_FIELDS = [
  'reference', 'outlet', 'date', 'category', 'service', 'source', 'destination', 'addressType', 'remarks', 'item', 'qty', 'weight', 'length', 'width',
] as const
export type ImportField = (typeof IMPORT_FIELDS)[number]
export type ImportValues = Record<ImportField, string>
export interface ImportLine {
  /** Row number as Excel shows it. */
  row: number
  values: ImportValues
}

export const FIELD_INFO: Record<ImportField, { label: string; required?: boolean; aliases: string[] }> = {
  reference: { label: 'Reference Number', required: true, aliases: ['referencenumber', 'referenceno', 'reference', 'refno', 'ordernumber', 'orderno'] },
  outlet: { label: 'Customer', required: true, aliases: ['customer', 'customercode', 'consignee', 'consigneecode', 'outlet', 'outletcode'] },
  date: { label: 'Shipment Date', required: true, aliases: ['shipmentdate', 'deliverydate', 'shipdate', 'date'] },
  category: { label: 'Order Category', required: true, aliases: ['ordercategory', 'category'] },
  service: { label: 'Service Type', aliases: ['servicetype', 'service'] },
  source: { label: 'Source Address', aliases: ['sourceaddress', 'source', 'origin'] },
  destination: { label: 'Destination Address', required: true, aliases: ['destinationaddress', 'destination'] },
  addressType: { label: 'Address Type', aliases: ['addresstype'] },
  remarks: { label: 'Order Remarks', aliases: ['orderremarks', 'remarks', 'remark', 'notes'] },
  item: { label: 'Item Number', required: true, aliases: ['itemnumber', 'itemno', 'itemcode', 'item', 'sku'] },
  qty: { label: 'Qty', required: true, aliases: ['qty', 'quantity'] },
  weight: { label: 'Weight', aliases: ['weight', 'weightkg'] },
  length: { label: 'Length', aliases: ['length', 'lengthcm'] },
  width: { label: 'Width', aliases: ['width', 'widthcm'] },
}
export const SHEET_NAME = 'Distribution Order'
export type Mapping = Partial<Record<ImportField, number>>

export type CellValue = string | number | null
/** Excel users type a leading apostrophe to force text. */
export const cleanCell = (v: CellValue | undefined) => (v === null || v === undefined ? '' : String(v).trim().replace(/^['’]/, '').trim())
const normal = (v: CellValue | undefined) => cleanCell(v).toLowerCase().replace(/[^a-z]/g, '')

export function guessMapping(header: readonly CellValue[]): Mapping {
  const names = header.map(normal)
  const taken = new Set<number>()
  const out: Mapping = {}
  for (const f of IMPORT_FIELDS)
    for (const alias of FIELD_INFO[f].aliases) {
      const at = names.findIndex((n, i) => n === alias && !taken.has(i))
      if (at < 0) continue
      out[f] = at
      taken.add(at)
      break
    }
  return out
}

/** The heading row is the one, among the first ten, that names the most known columns. */
export function findHeader(rows: readonly (readonly CellValue[])[]): { index: number; mapping: Mapping } {
  let best = { index: 0, mapping: {} as Mapping }
  rows.slice(0, 10).forEach((r, index) => {
    const mapping = guessMapping(r)
    if (Object.keys(mapping).length > Object.keys(best.mapping).length) best = { index, mapping }
  })
  return best
}

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec']
/** Reads ISO, day-first and `23 Dec 2026` dates, and Excel day numbers. Month-first dates are refused, not guessed. */
export function parseDate(text: string): string | null {
  const s = text.trim().replace(/[T ]\d{1,2}:\d{2}.*$/, '')
  const iso = (y: string, m: number, d: string) => {
    const out = `${y}-${String(m).padStart(2, '0')}-${d.padStart(2, '0')}`
    return isIsoDate(out) ? out : null
  }
  if (/^\d{5}(\.\d+)?$/.test(s)) return toIsoDate(new Date(Date.UTC(1899, 11, 30) + Math.floor(Number(s)) * 86_400_000))
  let m = /^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})$/.exec(s)
  if (m) return iso(m[1]!, Number(m[2]), m[3]!)
  m = /^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})$/.exec(s)
  if (m) return iso(m[3]!, Number(m[2]), m[1]!)
  m = /^(\d{1,2})[- ]([a-z]{3})[a-z]*[- ,]+(\d{4})$/i.exec(s)
  const month = m ? MONTHS.indexOf(m[2]!.toLowerCase()) : -1
  return m && month >= 0 ? iso(m[3]!, month + 1, m[1]!) : null
}

export function readLines(rows: readonly (readonly CellValue[])[], headerIndex: number, mapping: Mapping): ImportLine[] {
  const out: ImportLine[] = []
  for (let i = headerIndex + 1; i < rows.length; i++) {
    const cells = rows[i]!
    const values = {} as ImportValues
    let any = false
    for (const f of IMPORT_FIELDS) {
      const at = mapping[f]
      const v = at === undefined ? '' : cleanCell(cells[at])
      values[f] = f === 'date' && v ? (parseDate(v) ?? v) : v
      if (v) any = true
    }
    if (any) out.push({ row: i + 1, values })
  }
  return out
}

/** The destination repeats the outlet code, so it follows a corrected outlet. */
export function editLine(line: ImportLine, field: ImportField, value: string): ImportLine {
  const values = { ...line.values, [field]: field === 'date' ? (parseDate(value) ?? value) : value }
  if (field === 'outlet' && line.values.destination === line.values.outlet) values.destination = value
  return { ...line, values }
}

// ---- Checks ------------------------------------------------------------------

export type IssueCode =
  | 'no_reference' | 'reference_exists' | 'mixed_order' | 'unknown_outlet' | 'bad_date' | 'bad_category' | 'destination_differs' | 'unknown_item' | 'bad_qty' | 'bad_size'
  | 'item_incomplete' | 'past_date'
export const WARNINGS: ReadonlySet<IssueCode> = new Set(['item_incomplete', 'past_date'])
export const ISSUE_LABEL: Record<IssueCode, string> = {
  no_reference: 'Reference is empty',
  reference_exists: 'Reference already imported',
  mixed_order: 'Outlet, date or category differs within one reference',
  unknown_outlet: 'Unknown outlet',
  bad_date: 'Date not understood',
  bad_category: 'Category must be Delivery or Pickup',
  destination_differs: 'Destination is not the customer code',
  unknown_item: 'Unknown item',
  bad_qty: 'Quantity must be a whole number above 0',
  bad_size: 'Weight or size is not a number above 0',
  item_incomplete: 'Item has no size or weight',
  past_date: 'Date is in the past',
}
export interface Issue {
  code: IssueCode
  field: ImportField
}

export interface CheckContext {
  today: string
  outlets: ReadonlySet<string>
  /** Item number to whether size and weight are complete. */
  items: ReadonlyMap<string, boolean>
  /** References the server already has. */
  existing: ReadonlySet<string>
}

const num = (s: string) => Number(s.replace(',', '.'))
export const parseCategory = (s: string) => (/^deliver(y|ies)?$/i.test(s) ? 'Delivery' : /^pick[ -]?up$/i.test(s) ? 'Pickup' : null)

/** `first` is the first line of the same reference: it sets outlet, date and category for the order. */
export function checkLine(line: ImportLine, first: ImportLine, ctx: CheckContext): Issue[] {
  const v = line.values
  const out: Issue[] = []
  const add = (code: IssueCode, field: ImportField) => out.push({ code, field })
  if (!v.reference) add('no_reference', 'reference')
  else if (ctx.existing.has(v.reference)) add('reference_exists', 'reference')
  if (!ctx.outlets.has(v.outlet)) add('unknown_outlet', 'outlet')
  const date = parseDate(v.date)
  if (!date) add('bad_date', 'date')
  else if (date < ctx.today) add('past_date', 'date')
  if (!parseCategory(v.category)) add('bad_category', 'category')
  // An empty destination is filled from the customer code, which it has to equal anyway.
  if (v.destination && v.destination !== v.outlet) add('destination_differs', 'destination')
  const f = first.values
  if (v.reference && line !== first) {
    if (v.outlet !== f.outlet) add('mixed_order', 'outlet')
    else if (date !== parseDate(f.date)) add('mixed_order', 'date')
    else if (parseCategory(v.category) !== parseCategory(f.category)) add('mixed_order', 'category')
  }
  const complete = ctx.items.get(v.item)
  if (complete === undefined) add('unknown_item', 'item')
  else if (!complete) add('item_incomplete', 'item')
  const qty = num(v.qty)
  if (!v.qty || !Number.isInteger(qty) || qty <= 0) add('bad_qty', 'qty')
  for (const k of ['weight', 'length', 'width'] as const) if (v[k] && !(num(v[k]) > 0)) add('bad_size', k)
  return out
}

export function groupLines(lines: readonly ImportLine[]): Map<string, ImportLine[]> {
  const groups = new Map<string, ImportLine[]>()
  for (const l of lines) {
    // Lines without a reference cannot be joined, so each stands alone.
    const key = l.values.reference || `row ${l.row}`
    const g = groups.get(key)
    if (g) g.push(l)
    else groups.set(key, [l])
  }
  return groups
}

export type IssueMap = ReadonlyMap<number, Issue[]>
export function checkAll(lines: readonly ImportLine[], ctx: CheckContext): Map<number, Issue[]> {
  const issues = new Map<number, Issue[]>()
  for (const group of groupLines(lines).values())
    for (const l of group) {
      const found = checkLine(l, group[0]!, ctx)
      if (found.length) issues.set(l.row, found)
    }
  return issues
}
export const hasError = (issues: readonly Issue[] | undefined) => !!issues?.some((i) => !WARNINGS.has(i.code))

export interface ImportOrder {
  reference: string
  outlet: string
  date: string
  category: 'Delivery' | 'Pickup'
  service: string
  source: string
  addressType: string
  remarks: string
  lines: { item: string; qty: number; weight?: number; length?: number; width?: number }[]
}

/** One order per reference. An order with an error on any line is left out as a whole. */
export function buildOrders(lines: readonly ImportLine[], issues: IssueMap): { orders: ImportOrder[]; rejected: ImportLine[] } {
  const orders: ImportOrder[] = []
  const rejected: ImportLine[] = []
  for (const group of groupLines(lines).values()) {
    if (group.some((l) => hasError(issues.get(l.row)))) {
      rejected.push(...group)
      continue
    }
    const h = group[0]!.values
    const size = (s: string) => (s ? num(s) : undefined)
    orders.push({
      reference: h.reference,
      outlet: h.outlet,
      date: parseDate(h.date)!,
      category: parseCategory(h.category)!,
      service: h.service,
      source: h.source,
      addressType: h.addressType,
      remarks: [...new Set(group.map((l) => l.values.remarks).filter(Boolean))].join('; '),
      lines: group.map(({ values: v }) => ({ item: v.item, qty: num(v.qty), weight: size(v.weight), length: size(v.length), width: size(v.width) })),
    })
  }
  return { orders, rejected }
}

export interface IssueGroup {
  key: string
  code: IssueCode
  field: ImportField
  /** Set where one correction fixes every line with the same value. */
  value?: string
  lines: number
  orders: number
}
const BY_VALUE: ReadonlySet<IssueCode> = new Set(['unknown_item', 'unknown_outlet', 'item_incomplete', 'bad_category', 'bad_date', 'past_date'])
export const issueKey = (i: Issue, line: ImportLine) => (BY_VALUE.has(i.code) ? `${i.code}:${line.values[i.field]}` : i.code)

/** Problems first, then notes. The ones that hold back most orders lead. */
export function summarize(lines: readonly ImportLine[], issues: IssueMap): IssueGroup[] {
  const groups = new Map<string, IssueGroup & { refs: Set<string> }>()
  for (const line of lines)
    for (const i of issues.get(line.row) ?? []) {
      const key = issueKey(i, line)
      let g = groups.get(key)
      if (!g) groups.set(key, (g = { key, code: i.code, field: i.field, value: BY_VALUE.has(i.code) ? line.values[i.field] : undefined, lines: 0, orders: 0, refs: new Set() }))
      g.lines++
      g.refs.add(line.values.reference || `row ${line.row}`)
    }
  return [...groups.values()]
    .map(({ refs, ...g }) => ({ ...g, orders: refs.size }))
    .sort((a, b) => Number(WARNINGS.has(a.code)) - Number(WARNINGS.has(b.code)) || b.orders - a.orders)
}
