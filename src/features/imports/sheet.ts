import { FIELD_INFO, IMPORT_FIELDS, ISSUE_LABEL, SHEET_NAME, type ImportLine, type IssueMap, type ImportField } from '@/domain/order-import'
import { t } from '@/i18n'
import type { SheetExport } from '@/lib/spreadsheet'

const NUMERIC = new Set<ImportField>(['qty', 'weight', 'length', 'width'])
const numberOrNull = (s: string) => {
  const n = Number(s.replace(',', '.'))
  return s && Number.isFinite(n) ? n : null
}
/** The upload layout. A number that could not be read is left empty here and quoted in the Problem column. */
const columns: SheetExport<ImportLine>['columns'] = IMPORT_FIELDS.map((f) => ({
  header: FIELD_INFO[f].label, type: NUMERIC.has(f) ? 'number' : 'text', format: f === 'qty' ? '0' : '0.0', width: f === 'remarks' ? 28 : 18,
  value: (l) => (NUMERIC.has(f) ? numberOrNull(l.values[f]) : l.values[f]),
}))

export const templateSheet: SheetExport<ImportLine> = { sheet: SHEET_NAME, filename: 'distribution-order-template.xlsx', columns }
export const rejectedSheet = (issues: IssueMap, filename: string): SheetExport<ImportLine> => ({
  sheet: SHEET_NAME,
  filename: filename.replace(/\.xlsx$/i, '') + '-rejected.xlsx',
  columns: [
    ...columns,
    { header: 'Problem', type: 'text', width: 48, value: (l) => (issues.get(l.row) ?? []).map((i) => `${FIELD_INFO[i.field].label} "${l.values[i.field]}": ${t(ISSUE_LABEL[i.code])}`).join('; ') || t('Another line of this order has a problem') },
  ],
})
