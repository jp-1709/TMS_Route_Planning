import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { RefreshCw, Warehouse } from 'lucide-react'
import { useMemo, useState } from 'react'
import { DataTable, type TableColumn } from '@/components/data/data-table'
import { useSelection, useSelectionMap } from '@/components/data/selection'
import { EmptyState, ErrorState } from '@/components/data/states'
import { MultiFilter } from '@/components/data/table-tools'
import { Button } from '@/components/ui/button'
import { Input, SearchInput } from '@/components/ui/form'
import { Dialog } from '@/components/ui/overlay'
import { t, tn } from '@/i18n'
import { fmtCbm, fmtDate, fmtInt, fmtKg } from '@/lib/format'
import { toast } from '@/lib/toast'
import { api } from '@/services/api'
import { errorMessage } from '@/services/errors'
import type { WmsReadyDoc, WmsSent } from '@/services/types/wms-ready'
import { refreshOrders, wmsReadyQuery } from './queries'

const NO_CHOICE = {}
const text = (v: string) => <span className="truncate" title={v}>{v}</span>
const rowId = (o: WmsReadyDoc) => o.order

/** What the person should know before adding the order, most important first. */
function Remarks({ o }: { o: WmsReadyDoc }) {
  const remarks = [...(o.problem ? [t('Cannot be added: {0}', o.problem)] : []), ...o.notes].join(' · ')
  return <span className={`truncate ${o.problem ? 'text-danger' : 'text-muted'}`} title={remarks}>{remarks}</span>
}

const COLUMNS = (): TableColumn<WmsReadyDoc>[] => [
  { id: 'order', header: t('Shipment Order'), width: 186, pin: 'start', cell: (o) => <span className="truncate font-mono font-medium">{o.order}</span> },
  { id: 'reference', header: t('Reference No.'), width: 140, priority: 5, cell: (o) => text(o.reference) },
  { id: 'customer', header: t('Consignee'), width: 170, priority: 6, cell: (o) => text(o.customer) },
  { id: 'location', header: t('Deliver to'), width: 170, narrowWidth: 120, cell: (o) => text(o.location_name) },
  { id: 'date', header: t('Expected Date'), width: 130, priority: 1, cell: (o) => <span className="whitespace-nowrap">{o.expected_date ? fmtDate(o.expected_date) : ''}</span> },
  { id: 'facility', header: t('Warehouse'), width: 120, priority: 8, cell: (o) => text(o.facility) },
  { id: 'qty', header: t('Picked / Ordered'), width: 130, priority: 3, align: 'end', cell: (o) => `${fmtInt(o.picked_qty)} / ${fmtInt(o.ordered_qty)}` },
  { id: 'cbm', header: t('CBM'), width: 80, priority: 9, align: 'end', cell: (o) => fmtCbm(o.cbm) },
  { id: 'weight', header: t('Weight, kg'), width: 100, priority: 7, align: 'end', cell: (o) => fmtKg(o.weight_kg) },
  { id: 'bins', header: t('Storage area'), width: 150, priority: 4, cell: (o) => text(o.stage_bins.join(', ')) },
  { id: 'status', header: t('Status'), width: 160, priority: 10, cell: (o) => text(t(o.status)) },
  { id: 'remarks', header: t('Remarks'), width: 220, priority: 2, grow: true, cell: (o) => <Remarks o={o} /> },
]

const options = (values: string[]) => [...new Set(values.filter(Boolean))].sort().map((value) => ({ value, label: value }))

/** Warehouse orders that are not in Distribution yet. Picked ones can be added; those still being picked are only shown. */
export function WmsReady() {
  const client = useQueryClient()
  const list = useQuery({ ...wmsReadyQuery, refetchInterval: 60_000 })
  const selection = useSelection<WmsReadyDoc>()
  const chosen = useSelectionMap(selection)
  const [picking, setPicking] = useState(false)
  const [search, setSearch] = useState('')
  const [facility, setFacility] = useState<string[]>([])
  const [customer, setCustomer] = useState<string[]>([])
  const [place, setPlace] = useState<string[]>([])
  const [from, setFrom] = useState('')
  const [to, setTo] = useState('')
  const [open, setOpen] = useState<WmsReadyDoc | null>(null)
  const [result, setResult] = useState<WmsSent[] | null>(null)
  const columns = useMemo(COLUMNS, [])

  const all = picking ? list.data?.picking : list.data?.ready
  const rows = useMemo(() => {
    const words = search.trim().toLowerCase()
    return all?.filter((o) =>
      (!words || [o.order, o.reference, o.location_name, o.location].some((x) => x.toLowerCase().includes(words))) &&
      (!facility.length || facility.includes(o.facility)) && (!customer.length || customer.includes(o.customer)) && (!place.length || place.includes(o.location_name)) &&
      (!from || (o.expected_date ?? '') >= from) && (!to || (!!o.expected_date && o.expected_date <= to)))
  }, [all, search, facility, customer, place, from, to])
  // Only rows that are still on the server's list and can be added count, whatever was ticked earlier.
  const addable = (list.data?.ready ?? []).filter((o) => chosen.has(o.order) && !o.problem)

  const add = useMutation({
    mutationFn: (orders: string[]) => api.orders.addFromWms(orders),
    onSuccess(done) {
      selection.set(new Map())
      const sent = done.filter((r) => r.state === 'Sent' || r.state === 'Already Sent').length
      if (sent) toast.success(tn('{0} order added to Distribution', '{0} orders added to Distribution', sent))
      const rest = done.filter((r) => r.state !== 'Sent' && r.state !== 'Already Sent')
      if (rest.length) setResult(rest)
    },
    onError: (e) => toast.error(errorMessage(e)),
    onSettled: () => refreshOrders(client),
  })
  const show = (on: boolean) => {
    setPicking(on)
    selection.set(new Map())
  }

  return (
    <>
      <div className="flex flex-wrap items-center gap-2 px-4 py-3">
        <div role="group" aria-label={t('Picking')} className="flex gap-1">
          <Button aria-pressed={!picking} className={picking ? '' : 'border-primary-text bg-selected'} onClick={() => show(false)}>{t('Picked')} ({fmtInt(list.data?.ready.length ?? 0)})</Button>
          <Button aria-pressed={picking} className={picking ? 'border-primary-text bg-selected' : ''} onClick={() => show(true)}>{t('Still being picked')} ({fmtInt(list.data?.picking.length ?? 0)})</Button>
        </div>
        <SearchInput data-page-search value={search} onValueChange={setSearch} label={t('Search order, reference or location')} className="w-full sm:w-64" />
        <Input type="date" aria-label={t('Expected from')} className="w-auto" value={from} max={to || undefined} onChange={(e) => setFrom(e.target.value)} />
        <Input type="date" aria-label={t('Expected until')} className="w-auto" value={to} min={from || undefined} onChange={(e) => setTo(e.target.value)} />
        <MultiFilter label={t('Warehouse')} options={options((all ?? []).map((o) => o.facility))} value={facility} onChange={setFacility} />
        <MultiFilter label={t('Consignee')} options={options((all ?? []).map((o) => o.customer))} value={customer} onChange={setCustomer} />
        <MultiFilter label={t('Deliver to')} options={options((all ?? []).map((o) => o.location_name))} value={place} onChange={setPlace} />
        <Button className="ms-auto" disabled={list.isFetching} onClick={() => void list.refetch()}><RefreshCw /> {t('Refresh')}</Button>
      </div>
      <div id="orders-panel" role="tabpanel" aria-label={t('Ready from WMS')} className="relative flex min-h-0 flex-1 flex-col border-t bg-surface">
        {list.error && !list.data ? (
          <ErrorState error={list.error} onRetry={() => void list.refetch()} />
        ) : (
          <DataTable
            key={String(picking)}
            label={t('Ready from WMS')}
            columns={columns}
            rows={rows}
            rowId={rowId}
            rowLabel={(o) => t('order {0}', o.order)}
            columnChoice={NO_CHOICE}
            onSort={() => undefined}
            selection={picking ? undefined : selection}
            onOpen={setOpen}
            total={rows?.length}
            refreshing={list.isFetching && !!list.data}
            stale={false}
            empty={all?.length
              ? <EmptyState icon={Warehouse} title={t('No orders match')} text={t('Try fewer filters.')} />
              : <EmptyState icon={Warehouse} title={picking ? t('Nothing is being picked') : t('No picked orders are waiting')} text={t('Orders appear here by themselves once the warehouse has completed the pick.')} />}
          />
        )}
        {list.error && list.data && <p role="alert" className="border-t bg-danger-bg px-4 py-2 text-sm text-danger">{t('The list could not be refreshed and may be out of date.')}</p>}
        {!picking && chosen.size > 0 && (
          <div role="region" aria-label={t('Selected orders')} className="flex flex-wrap items-center gap-2 border-t border-line-strong bg-selected px-4 py-2">
            <p className="me-auto text-sm">
              <strong>{tn('{0} order can be added', '{0} orders can be added', addable.length)}</strong>
              <span className="text-muted">, {fmtCbm(addable.reduce((n, o) => n + o.cbm, 0))} m³, {fmtKg(addable.reduce((n, o) => n + o.weight_kg, 0))} kg</span>
              {chosen.size > addable.length && <span className="text-danger"> {tn('{0} selected order cannot be added.', '{0} selected orders cannot be added.', chosen.size - addable.length)}</span>}
            </p>
            <Button size="sm" onClick={() => selection.set(new Map())}>{t('Clear selection')}</Button>
            <Button size="sm" variant="primary" disabled={!addable.length || add.isPending} onClick={() => add.mutate(addable.map((o) => o.order))}>{add.isPending ? t('Adding…') : t('Add to Distribution')}</Button>
          </div>
        )}
      </div>
      {open && (
        <Dialog open onOpenChange={() => setOpen(null)} title={open.order} description={[open.customer, open.location_name, open.expected_date && fmtDate(open.expected_date)].filter(Boolean).join(' · ')} className="max-w-2xl">
          {(open.problem || open.notes.length > 0) && <div className="mb-3 text-sm"><Remarks o={open} /></div>}
          {open.items.length ? (
            <table className="w-full text-sm">
              <thead><tr className="border-b text-start text-muted">{[t('Item'), t('Picked'), t('Storage area'), t('Pick list')].map((h) => <th key={h} className="py-1.5 pe-3 text-start font-medium">{h}</th>)}</tr></thead>
              <tbody>
                {open.items.map((i, n) => (
                  <tr key={n} className="border-b align-top">
                    <td className="py-1.5 pe-3"><span className="font-mono">{i.item}</span>{i.description && <span className="block text-muted">{i.description}</span>}</td>
                    <td className="py-1.5 pe-3 whitespace-nowrap">{i.qty} {i.uom}</td>
                    <td className="py-1.5 pe-3">{i.stage_bin}</td>
                    <td className="py-1.5">{i.pick_list}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : <p className="text-sm text-muted">{t('Nothing has been picked yet.')}</p>}
        </Dialog>
      )}
      {result && (
        <Dialog open onOpenChange={() => setResult(null)} title={t('Orders that are not ready to plan')} footer={<Button variant="primary" onClick={() => setResult(null)}>{t('Close')}</Button>}>
          <ul className="space-y-2 text-sm">
            {result.map((r) => <li key={r.order}><span className="font-mono font-medium">{r.order}</span>: <strong>{t(r.state === 'Failed' ? 'Not added' : r.state)}</strong>{r.message && <span className="block text-muted">{r.message}</span>}</li>)}
          </ul>
        </Dialog>
      )}
    </>
  )
}
