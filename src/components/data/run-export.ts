import { toast } from '@/lib/toast'
import { t } from '@/i18n'
import type { SheetData, SheetExport } from '@/lib/spreadsheet'
import { errorMessage, isAbort } from '@/services/errors'

/** Builds the workbook in a worker and saves it, with progress and cancel in a toast. */
export async function runWorkbook(filename: string, load: () => Promise<SheetData[]> | SheetData[]) {
  const stop = new AbortController()
  const id = toast.loading(t('Preparing the Excel file'), { action: { label: t('Cancel'), onClick: () => stop.abort() } })
  try {
    // Fetched on the first export, so that lists open faster.
    const { saveXlsx } = await import('@/lib/spreadsheet')
    await saveXlsx(filename, await load(), stop.signal)
    toast.success(t('{0} is ready', filename), { id, action: undefined })
  } catch (e) {
    if (isAbort(e)) toast.dismiss(id)
    else toast.error(t('The export failed: {0}', errorMessage(e)), { id, action: undefined })
  }
}
export const runExport = <T>(spec: SheetExport<T>, load: () => Promise<T[]> | T[]) => runWorkbook(spec.filename, async () => {
  const { toSheet } = await import('@/lib/spreadsheet')
  return [toSheet(spec, await load())]
})
