import { useQueryClient } from '@tanstack/react-query'
import { Link } from '@tanstack/react-router'
import { Check, CircleAlert, Download, FileSpreadsheet, TriangleAlert, Upload } from 'lucide-react'
import { useRef, useState } from 'react'
import { runExport } from '@/components/data/run-export'
import { useSession } from '@/components/shell/app-shell'
import { Button } from '@/components/ui/button'
import { Input, Select } from '@/components/ui/form'
import { FIELD_INFO, groupLines, hasError, IMPORT_FIELDS, ISSUE_LABEL, issueKey, SHEET_NAME, WARNINGS, type IssueGroup } from '@/domain/order-import'
import { t, tn } from '@/i18n'
import { cn } from '@/lib/cn'
import { fmtInt } from '@/lib/format'
import { useStore } from '@/lib/store'
import { ErrorGrid, type RowFilter } from './error-grid'
import { FixDrawer, type Fix } from './fix-drawers'
import { backToMapping, checkFile, chooseSheet, commit, continueFixing, editLines, importStore, itemSaved, openFile, outletSaved, resetImport, setColumn, stopSaving, type ImportState } from './session'
import { rejectedSheet, templateSheet } from './sheet'

const all = (s: ImportState) => s
const STEPS = ['Choose file', 'Match columns', 'Check and fix', 'Import'] as const
const stepIndex = (s: ImportState) => (s.step === 'pick' || s.busy?.label === 'read' ? 0 : s.step === 'map' ? 1 : s.step === 'fix' || s.busy?.label === 'check' ? 2 : 3)

function downloadRejected() {
  const { lines, result, filename } = importStore.get()
  const issues = result!.issues
  const rows = [...groupLines(lines).values()].filter((g) => g.some((l) => hasError(issues.get(l.row)))).flat()
  void runExport(rejectedSheet(issues, filename), () => rows)
}

export default function ImportWizard() {
  const s = useStore(importStore, all)
  const at = stepIndex(s)
  return (
    <section aria-label={t('Excel upload')} className="flex min-h-0 flex-1 flex-col">
      <ol className="mb-3 flex shrink-0 flex-wrap gap-x-6 gap-y-1 px-4 text-sm">
        {STEPS.map((label, i) => (
          <li key={label} aria-current={i === at ? 'step' : undefined} className={cn('flex items-center gap-2', i === at ? 'font-semibold' : 'text-muted')}>
            <span className={cn('grid size-6 place-items-center rounded-full border text-xs', i === at && 'border-primary bg-primary text-on-primary', i < at && 'border-success text-success')}>{i < at ? <Check aria-hidden className="size-3.5" /> : i + 1}</span>
            {t(label)}
          </li>
        ))}
      </ol>
      {s.error && <p role="alert" className="mx-4 mb-3 rounded-md bg-danger-bg px-3 py-2 text-danger">{t(s.error)}</p>}
      {s.step === 'pick' && <Pick />}
      {s.step === 'busy' && <Busy s={s} />}
      {s.step === 'map' && <MapColumns s={s} />}
      {s.step === 'fix' && <Fixing s={s} />}
      {s.step === 'done' && <Done s={s} />}
    </section>
  )
}

function Pick() {
  const picker = useRef<HTMLInputElement>(null)
  const [over, setOver] = useState(false)
  return (
    <div className="px-4">
      <div
        onDragOver={(e) => {
          e.preventDefault()
          setOver(true)
        }}
        onDragLeave={() => setOver(false)}
        onDrop={(e) => {
          e.preventDefault()
          setOver(false)
          const file = e.dataTransfer.files[0]
          if (file) openFile(file)
        }}
        className={cn('mx-auto flex max-w-2xl flex-col items-center gap-3 rounded-lg border border-dashed border-line-strong bg-surface px-6 py-12 text-center', over && 'border-primary-text bg-selected')}
      >
        <Upload aria-hidden className="size-8 text-muted" strokeWidth={1.5} />
        <h2 className="text-lg font-semibold">{t('Drop the order file here')}</h2>
        <p className="max-w-md text-muted">{t('An .xlsx file with one row for each item line. Rows with the same reference number become one order.')}</p>
        <div className="mt-1 flex flex-wrap justify-center gap-2">
          <Button variant="primary" onClick={() => picker.current?.click()}>{t('Choose a file')}</Button>
          <Button onClick={() => void runExport(templateSheet, () => [])}><FileSpreadsheet /> {t('Download template')}</Button>
        </div>
        <input ref={picker} type="file" accept=".xlsx" aria-label={t('Order file')} className="sr-only" tabIndex={-1} onChange={(e) => {
          const file = e.target.files?.[0]
          if (file) openFile(file)
          e.target.value = ''
        }} />
      </div>
    </div>
  )
}

function Busy({ s }: { s: ImportState }) {
  const { label, done, total } = s.busy!
  const text = label === 'read' ? t('Reading {0}', s.filename) : label === 'check' ? tn('Checking {0} line', 'Checking {0} lines', total ?? 0) : t('Importing {0} of {1} orders', fmtInt(done ?? 0), fmtInt(total ?? 0))
  const share = done !== undefined && total ? done / total : undefined
  return (
    <div className="mx-auto w-full max-w-md px-4 py-14 text-center">
      <p aria-live="polite" className="mb-3">{text}</p>
      <div role="progressbar" aria-label={text} aria-valuenow={share === undefined ? undefined : Math.round(share * 100)} className="mb-5 h-2 overflow-hidden rounded-full bg-track">
        <div className={cn('h-full bg-primary', share === undefined && 'w-1/4 animate-[indeterminate_1.1s_ease-in-out_infinite]')} style={share === undefined ? undefined : { width: `${share * 100}%` }} />
      </div>
      <Button onClick={label === 'save' ? stopSaving : resetImport}>{label === 'save' ? t('Stop') : t('Cancel')}</Button>
    </div>
  )
}

function MapColumns({ s }: { s: ImportState }) {
  const client = useQueryClient()
  const today = useSession().data?.today
  const { sheet, mapping } = s
  if (!sheet) return null
  const missing = IMPORT_FIELDS.filter((f) => FIELD_INFO[f].required && mapping[f] === undefined)
  return (
    <>
      <div className="min-h-0 flex-1 overflow-y-auto px-4 pb-4">
        <div className="mx-auto max-w-4xl">
          <p className="mb-3"><strong>{s.filename}</strong>: {tn('{0} line found', '{0} lines found', sheet.rowCount)}. {missing.length ? <span className="text-warning">{t('Choose a column for: {0}', missing.map((f) => t(FIELD_INFO[f].label)).join(', '))}</span> : t('All required columns were recognised.')}</p>
          {sheet.sheet !== SHEET_NAME && <p className="mb-3 text-warning">{t('There is no sheet named "{0}", so "{1}" is used.', SHEET_NAME, sheet.sheet)}</p>}
          {sheet.sheets.length > 1 && (
            <label className="mb-3 flex items-center gap-2 text-sm">{t('Sheet')}
              <Select className="w-56" value={sheet.sheet} onChange={(e) => void chooseSheet(e.target.value)}>{sheet.sheets.map((n) => <option key={n}>{n}</option>)}</Select>
            </label>
          )}
          <div className="overflow-x-auto rounded-lg border bg-surface">
            <table className="w-full text-sm">
              <thead className="bg-raised text-xs text-muted"><tr className="[&>th]:px-3 [&>th]:py-2 [&>th]:text-start [&>th]:font-medium"><th>{t('Field')}</th><th>{t('Column in your file')}</th><th className="max-sm:hidden">{t('Examples')}</th></tr></thead>
              <tbody>
                {IMPORT_FIELDS.map((f) => {
                  const at = mapping[f]
                  const { label, required } = FIELD_INFO[f]
                  return (
                    <tr key={f} className="border-t [&>td]:px-3 [&>td]:py-1.5">
                      <td className="whitespace-nowrap">{t(label)}{required && <span className="text-danger"> *</span>}</td>
                      <td>
                        <Select aria-label={t(label)} aria-invalid={(required && at === undefined) || undefined} className="min-w-40" value={at ?? ''} onChange={(e) => setColumn(f, e.target.value === '' ? undefined : Number(e.target.value))}>
                          <option value="">{t('Not in the file')}</option>
                          {sheet.header.map((h, i) => <option key={i} value={i}>{h || t('Column {0}', i + 1)}</option>)}
                        </Select>
                      </td>
                      <td className="max-w-72 truncate font-mono text-xs text-muted max-sm:hidden">{at === undefined ? '' : sheet.sample.map((r) => r[at]).filter(Boolean).join(', ')}</td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        </div>
      </div>
      <Footer>
        <Button onClick={resetImport}>{t('Choose another file')}</Button>
        <Button variant="primary" className="ms-auto" disabled={missing.length > 0 || !sheet.rowCount || !today} onClick={() => checkFile(client, today!)}>{tn('Check {0} line', 'Check {0} lines', sheet.rowCount)}</Button>
      </Footer>
    </>
  )
}

const Footer = ({ children }: { children: React.ReactNode }) => <footer className="flex shrink-0 flex-wrap items-center gap-2 border-t bg-surface px-4 py-3">{children}</footer>

function Fixing({ s }: { s: ImportState }) {
  const client = useQueryClient()
  const [chosen, setChosen] = useState<RowFilter>()
  const [fix, setFix] = useState<Fix>()
  const r = s.result!
  const blocked = r.orders - r.readyOrders
  const filter = chosen ?? (blocked ? 'problems' : 'all')
  const problemLines = [...r.issues.values()].filter(hasError).length
  const settle = () => {
    setFix(undefined)
    setChosen('problems')
  }
  const tab = (id: RowFilter, label: string) => (
    <Button size="sm" aria-pressed={filter === id} className={cn(filter === id && 'border-primary-text bg-selected hover:bg-selected')} onClick={() => setChosen(id)}>{label}</Button>
  )
  return (
    <>
      <p className="px-4 pb-3" aria-live="polite">
        <strong>{t('{0} of {1} orders ready', fmtInt(r.readyOrders), fmtInt(r.orders))}</strong>
        {blocked > 0 && <span className="text-danger">. {tn('{0} order has a problem', '{0} orders have problems', blocked)}</span>}
        <span className="text-muted">. {s.filename}, {tn('{0} line', '{0} lines', s.lines.length)}.</span>
      </p>
      <div className="flex min-h-0 flex-1 border-t max-md:flex-col">
        <aside aria-label={t('Problems found')} className="w-80 shrink-0 overflow-y-auto border-e bg-surface p-3 max-md:max-h-56 max-md:w-full max-md:border-b">
          <h2 className="mb-2 font-semibold">{t('Problems found')}</h2>
          {!r.groups.length && <p className="text-muted">{t('None. Everything can be imported.')}</p>}
          <ul className="space-y-2">
            {r.groups.map((g) => (
              <Problem key={g.key} group={g} active={filter === g.key} onShow={() => setChosen(filter === g.key ? undefined : g.key)} onFix={setFix} onReplace={(value) => {
                void editLines(s.lines.filter((l) => r.issues.get(l.row)?.some((i) => issueKey(i, l) === g.key)).map((l) => l.row), g.field, value).then(settle)
              }} />
            ))}
          </ul>
        </aside>
        <div className="flex min-h-0 min-w-0 flex-1 flex-col bg-surface">
          <div className="flex flex-wrap gap-2 border-b p-2" role="group" aria-label={t('Lines shown')}>
            {tab('problems', t('Lines with problems ({0})', fmtInt(problemLines)))}
            {tab('all', t('All lines ({0})', fmtInt(s.lines.length)))}
          </div>
          <ErrorGrid filter={filter} />
        </div>
      </div>
      <Footer>
        <Button onClick={backToMapping}>{t('Back to columns')}</Button>
        {blocked > 0 && <Button onClick={downloadRejected}><Download /> {t('Download rejected rows')}</Button>}
        {blocked > 0 && r.readyOrders > 0 && <span className="text-sm text-muted">{tn('{0} order with problems stays out as a whole.', '{0} orders with problems stay out as a whole.', blocked)}</span>}
        <Button variant="accent" className="ms-auto" disabled={!r.readyOrders} onClick={() => void commit(client)}>
          {blocked ? tn('Import {0} valid order only', 'Import {0} valid orders only', r.readyOrders) : tn('Import {0} order', 'Import {0} orders', r.readyOrders)}
        </Button>
      </Footer>
      {fix && <FixDrawer fix={fix} onClose={() => setFix(undefined)} onItem={(i) => void itemSaved(i).then(settle)} onOutlet={() => void outletSaved(client).then(settle)} />}
    </>
  )
}

function Problem({ group: g, active, onShow, onFix, onReplace }: { group: IssueGroup; active: boolean; onShow: () => void; onFix: (f: Fix) => void; onReplace: (value: string) => void }) {
  const [replacing, setReplacing] = useState(false)
  const [text, setText] = useState('')
  const warning = WARNINGS.has(g.code)
  const Icon = warning ? TriangleAlert : CircleAlert
  const value = g.value || t('(empty)')
  const kind = g.code === 'unknown_item' ? 'item' : g.code === 'unknown_outlet' ? 'outlet' : g.code === 'item_incomplete' ? 'item_data' : null
  const label = g.value === undefined ? t(ISSUE_LABEL[g.code]) : `${t(ISSUE_LABEL[g.code])}: ${value}`
  return (
    <li className={cn('rounded-md border p-2.5', active && 'border-primary-text bg-selected')}>
      <button type="button" aria-pressed={active} onClick={onShow} className="flex w-full gap-2 text-start">
        <Icon aria-hidden className={cn('mt-0.5 size-4 shrink-0', warning ? 'text-warning' : 'text-danger')} />
        <span><span className="block font-medium break-words">{label}</span><span className="block text-xs text-muted">{tn('{0} line', '{0} lines', g.lines)}, {tn('{0} order', '{0} orders', g.orders)}{warning && `. ${t('Does not block the import')}`}</span></span>
      </button>
      {g.value !== undefined && (kind !== null || !warning) && (
        <div className="mt-2 flex flex-wrap gap-2 ps-6">
          {kind && g.value && <Button size="sm" onClick={() => onFix({ kind, code: g.value! })}>{kind === 'item' ? t('Add missing item') : kind === 'outlet' ? t('Add missing outlet') : t('Complete the item')}</Button>}
          {!warning && !replacing && <Button size="sm" onClick={() => setReplacing(true)}>{t('Replace')}</Button>}
          {replacing && (
            <form className="flex w-full gap-2" onSubmit={(e) => {
              e.preventDefault()
              if (text.trim()) onReplace(text.trim())
            }}>
              <Input autoFocus className="h-8" aria-label={t('Replace {0} with', value)} placeholder={t('Correct value')} value={text} onChange={(e) => setText(e.target.value)} />
              <Button size="sm" type="submit" disabled={!text.trim()}>{t('Replace all')}</Button>
            </form>
          )}
        </div>
      )}
    </li>
  )
}

function Done({ s }: { s: ImportState }) {
  const left = s.result?.orders ?? 0
  return (
    <div className="mx-auto max-w-lg px-4 py-10 text-center">
      <span className={cn('mx-auto mb-3 grid size-12 place-items-center rounded-full border', s.created ? 'border-success text-success' : 'border-warning text-warning')}>{s.created ? <Check aria-hidden /> : <TriangleAlert aria-hidden />}</span>
      <h2 className="text-lg font-semibold" aria-live="polite">{tn('{0} order imported', '{0} orders imported', s.created)}</h2>
      {s.waiting > 0 && <p className="mt-1">{tn('{0} order waits for approval in ERPNext and is not listed in Orders yet.', '{0} orders wait for approval in ERPNext and are not listed in Orders yet.', s.waiting)}</p>}
      {s.stopped && <p className="mt-1">{t('You stopped the import. What was saved stays saved.')}</p>}
      {left > 0 && <p className="mt-1 text-muted">{tn('{0} order was left out.', '{0} orders were left out.', left)}</p>}
      {s.failed.length > 0 && <ul className="mt-3 max-h-40 overflow-y-auto rounded-md border p-3 text-start text-sm">{s.failed.map((f) => <li key={f.name}><span className="font-mono">{f.name}</span>: {t(f.message)}</li>)}</ul>}
      <div className="mt-5 flex flex-wrap justify-center gap-2">
        {left > 0 && <Button variant="primary" onClick={continueFixing}>{t('Continue with the rest')}</Button>}
        {left > 0 && left > (s.result?.readyOrders ?? 0) && <Button onClick={downloadRejected}><Download /> {t('Download rejected rows')}</Button>}
        <Link to="/orders" className="inline-flex h-9 items-center rounded-md border border-line-strong px-3 font-medium hover:bg-hover">{t('Open Orders')}</Link>
        <Button onClick={resetImport}>{t('Import another file')}</Button>
      </div>
    </div>
  )
}
