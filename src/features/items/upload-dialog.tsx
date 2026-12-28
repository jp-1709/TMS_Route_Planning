import { useQueryClient } from '@tanstack/react-query'
import { FileSpreadsheet, Upload } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { toast } from '@/lib/toast'
import { Button } from '@/components/ui/button'
import { Dialog } from '@/components/ui/overlay'
import { t, tn } from '@/i18n'
import { cn } from '@/lib/cn'
import { readXlsx, saveXlsx, toSheet } from '@/lib/spreadsheet'
import { api } from '@/services/api'
import { errorMessage, isAbort } from '@/services/errors'
import { ITEM_EXPORT } from './export'
import { refreshItems } from './queries'
import { parseItemSheet, type UploadPreview } from './upload'

const CHUNK = 200

export default function UploadDialog({ onClose }: { onClose: () => void }) {
  const client = useQueryClient()
  const picker = useRef<HTMLInputElement>(null)
  const stop = useRef(new AbortController())
  const [state, setState] = useState<{ step: 'pick' | 'reading' } | { step: 'check'; name: string; preview: UploadPreview } | { step: 'saving'; done: number; total: number }>({ step: 'pick' })
  const [error, setError] = useState<string>()
  const [over, setOver] = useState(false)
  useEffect(() => () => stop.current.abort(), [])

  async function read(file: File | undefined) {
    if (!file) return
    setError(undefined)
    if (!/\.xlsx$/i.test(file.name)) return setError(t('Choose an .xlsx file. Older .xls and .csv files can be saved as .xlsx in Excel.'))
    stop.current = new AbortController()
    setState({ step: 'reading' })
    try {
      setState({ step: 'check', name: file.name, preview: parseItemSheet(await readXlsx(file, stop.current.signal)) })
    } catch (e) {
      setState({ step: 'pick' })
      if (!isAbort(e)) setError(t('The file could not be read: {0}', errorMessage(e)))
    }
  }

  async function save({ rows }: UploadPreview) {
    let created = 0
    let updated = 0
    const failed: { name: string; message: string }[] = []
    const { signal } = (stop.current = new AbortController())
    try {
      for (let i = 0; i < rows.length && !signal.aborted; i += CHUNK) {
        setState({ step: 'saving', done: i, total: rows.length })
        const r = await api.items.bulkUpsert(rows.slice(i, i + CHUNK))
        created += r.created
        updated += r.updated
        failed.push(...r.failed)
      }
      toast.success(t('{0} items added, {1} updated', created, updated))
      if (failed.length) toast.warning(tn('{0} item was refused', '{0} items were refused', failed.length), { description: failed.slice(0, 3).map((f) => `${f.name}: ${f.message}`).join(' '), duration: 12_000 })
      onClose()
    } catch (e) {
      setState({ step: 'pick' })
      setError(t('Stopped after {0} items: {1}', created + updated, errorMessage(e)))
    } finally {
      void refreshItems(client)
    }
  }

  const template = () => saveXlsx('item-upload-template.xlsx', [toSheet({ ...ITEM_EXPORT, columns: ITEM_EXPORT.columns.filter((c) => c.header !== 'CBM') }, [])]).catch((e: unknown) => setError(errorMessage(e)))
  const check = state.step === 'check' ? state : null

  return (
    <Dialog
      open
      onOpenChange={onClose}
      className="max-w-xl"
      title={t('Upload items')}
      description={t('Known item numbers are updated, new ones are added. Empty cells keep the stored value.')}
      footer={
        check ? (
          <>
            <Button onClick={() => setState({ step: 'pick' })}>{t('Choose another file')}</Button>
            <Button variant="accent" disabled={!check.preview.rows.length} onClick={() => void save(check.preview)}>{tn('Save {0} item', 'Save {0} items', check.preview.rows.length)}</Button>
          </>
        ) : (
          <Button onClick={() => void template()}><FileSpreadsheet /> {t('Download template')}</Button>
        )
      }
    >
      {error && <p role="alert" className="mb-3 rounded-md bg-danger-bg px-3 py-2 text-danger">{error}</p>}
      {state.step === 'pick' && (
        <div
          onDragOver={(e) => {
            e.preventDefault()
            setOver(true)
          }}
          onDragLeave={() => setOver(false)}
          onDrop={(e) => {
            e.preventDefault()
            setOver(false)
            void read(e.dataTransfer.files[0])
          }}
          className={cn('flex flex-col items-center gap-3 rounded-lg border border-dashed border-line-strong p-8 text-center', over && 'border-primary-text bg-selected')}
        >
          <Upload aria-hidden className="size-7 text-muted" strokeWidth={1.5} />
          <p>{t('Drop an Excel file here')}</p>
          <Button variant="primary" onClick={() => picker.current?.click()}>{t('Choose a file')}</Button>
          <input ref={picker} type="file" accept=".xlsx" aria-label={t('Excel file')} className="sr-only" tabIndex={-1} onChange={(e) => {
            void read(e.target.files?.[0])
            e.target.value = ''
          }} />
        </div>
      )}
      {state.step === 'reading' && <Progress label={t('Reading the file')} />}
      {state.step === 'saving' && <Progress label={t('Saving {0} of {1}', state.done, state.total)} value={state.done / state.total} />}
      {check && (
        <>
          <p><strong>{check.name}</strong>: {tn('{0} row is ready', '{0} rows are ready', check.preview.rows.length)}{check.preview.problems.length > 0 && <>, <span className="text-warning">{tn('{0} row has a problem and will be skipped', '{0} rows have problems and will be skipped', check.preview.problems.length)}</span></>}.</p>
          {check.preview.problems.length > 0 && (
            <div className="mt-3 max-h-64 overflow-auto rounded-md border">
              <table className="w-full text-sm">
                <thead className="sticky top-0 bg-raised text-xs text-muted"><tr className="[&>th]:px-3 [&>th]:py-1.5 [&>th]:text-start [&>th]:font-medium"><th>{t('Row')}</th><th>{t('Item')}</th><th>{t('Problem')}</th></tr></thead>
                <tbody>{check.preview.problems.map((p) => <tr key={p.row} className="border-t [&>td]:px-3 [&>td]:py-1.5"><td>{p.row}</td><td className="font-mono">{p.code || '–'}</td><td>{p.message}</td></tr>)}</tbody>
              </table>
            </div>
          )}
        </>
      )}
    </Dialog>
  )
}

const Progress = ({ label, value }: { label: string; value?: number }) => (
  <div className="py-8">
    <p className="mb-2" aria-live="polite">{label}</p>
    <div className="h-2 overflow-hidden rounded-full bg-track">
      <div className={cn('h-full bg-primary', value === undefined && 'w-1/4 animate-[indeterminate_1.1s_ease-in-out_infinite]')} style={value === undefined ? undefined : { width: `${value * 100}%` }} />
    </div>
  </div>
)
