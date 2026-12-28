import type { SheetValue } from '@/lib/spreadsheet'
import type { ItemFields } from '@/services/mappers'
import { CARGO_TYPES, type CargoType } from '@/services/types'

type Field = 'code' | keyof ItemFields
/** Accepted headings, compared without case, spaces or punctuation. */
const HEADINGS: Record<Field, string[]> = {
  code: ['itemnumber', 'itemno', 'itemcode', 'item', 'sku'],
  description: ['description', 'itemdescription', 'itemname'],
  packagingType: ['packagingtype', 'packaging', 'packtype'],
  lengthCm: ['length', 'lengthcm', 'l'],
  widthCm: ['width', 'widthcm', 'w'],
  heightCm: ['height', 'heightcm', 'h'],
  weightKg: ['weight', 'weightkg', 'kg'],
  cargoType: ['cargotype', 'cargo'],
}
const NUMBERS = new Set<Field>(['lengthCm', 'widthCm', 'heightCm', 'weightKg'])
const LABEL: Record<Field, string> = {
  code: 'Item Number', description: 'Description', packagingType: 'Packaging Type', lengthCm: 'Length', widthCm: 'Width', heightCm: 'Height', weightKg: 'Weight', cargoType: 'Cargo Type',
}

export type UploadRow = { code: string } & Partial<ItemFields>
export interface UploadProblem {
  /** Row number as Excel shows it. */
  row: number
  code: string
  message: string
}
export interface UploadPreview {
  rows: UploadRow[]
  problems: UploadProblem[]
}

/** Text cells often carry a leading apostrophe from Excel. */
const clean = (v: SheetValue | undefined) => (v === null || v === undefined ? '' : String(v).trim().replace(/^'/, '').trim())
const normal = (v: SheetValue) => clean(v).toLowerCase().replace(/[^a-z]/g, '')

export function parseItemSheet(sheet: SheetValue[][]): UploadPreview {
  const head = sheet.findIndex((r) => r.some((c) => HEADINGS.code.includes(normal(c))))
  if (head < 0) throw new Error('No “Item Number” column was found in the first sheet.')
  const at = new Map<Field, number>()
  sheet[head]!.forEach((cell, i) => {
    const name = normal(cell)
    for (const f of Object.keys(HEADINGS) as Field[]) if (!at.has(f) && HEADINGS[f].includes(name)) at.set(f, i)
  })
  const rows: UploadRow[] = []
  const problems: UploadProblem[] = []
  const seen = new Set<string>()
  sheet.slice(head + 1).forEach((cells, i) => {
    if (cells.every((c) => clean(c) === '')) return
    const row = head + i + 2
    const code = clean(cells[at.get('code')!])
    const fail = (message: string) => problems.push({ row, code, message })
    if (!code) return fail('The item number is empty.')
    if (seen.has(code)) return fail('This item number is repeated in the file.')
    seen.add(code)
    const out: Record<string, string | number> = { code }
    for (const [field, col] of at) {
      if (field === 'code') continue
      const text = clean(cells[col])
      // An empty cell leaves the stored value as it is.
      if (!text) continue
      if (NUMBERS.has(field)) {
        const n = Number(text.replace(',', '.'))
        if (!(n > 0)) return fail(`${LABEL[field]} “${text}” is not a number above 0.`)
        out[field] = n
      } else if (field === 'cargoType') {
        const type = CARGO_TYPES.find((c) => c.toLowerCase() === text.toLowerCase())
        if (!type) return fail(`Cargo Type “${text}” is unknown. Use ${CARGO_TYPES.join(', ')}.`)
        out.cargoType = type satisfies CargoType
      } else out[field] = text
    }
    rows.push(out as UploadRow)
  })
  return { rows, problems }
}
