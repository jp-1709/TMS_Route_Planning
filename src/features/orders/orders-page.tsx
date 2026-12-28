import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useNavigate } from '@tanstack/react-router'
import { ClipboardList, Download, Plus, X } from 'lucide-react'
import { lazy, Suspense, useCallback, useEffect, useMemo, useState } from 'react'
import { DataTable } from '@/components/data/data-table'
import { runExport } from '@/components/data/run-export'
import { useSelection, useSelectionMap, type Selection } from '@/components/data/selection'
import { EmptyState, ErrorState } from '@/components/data/states'
import { ColumnChooser, Pagination } from '@/components/data/table-tools'
import { Page } from '@/components/shell/page'
import { Button } from '@/components/ui/button'
import { SearchInput } from '@/components/ui/form'
import { canTransition, isOrderEditable, type OrderTab } from '@/domain/status'
import { t, tn } from '@/i18n'
import { cn } from '@/lib/cn'
import { fmtCbm, fmtInt, fmtKg } from '@/lib/format'
import { useSearchText, useWidth } from '@/lib/hooks'
import { getPref, setPrefs, usePref } from '@/lib/prefs'
import type { SheetExport } from '@/lib/spreadsheet'
import { api } from '@/services/api'
import { ConflictError } from '@/services/errors'
import type { OrderRow } from '@/services/models'
import { SavedViews } from '../saved-views'
import { orderColumns } from './columns'
import { OrderFilters } from './order-filters'
import type { OrderActions, OrderDialog } from './order-menu'
import { orderCountsQuery, orderQuery, ordersQuery, refreshOrders, useOrderChange } from './queries'
import { clearedFilters, effectiveSort, hasOrderFilters, toOrderQuery, type OrdersSearch } from './search'

const OrderDrawer = lazy(() => import('./order-drawer'))
const OrderForm = lazy(() => import('./order-form'))
const dialogs = () => import('./order-dialogs')
const CancelDialog = lazy(() => dialogs().then((m) => ({ default: m.CancelDialog })))
const MoveDialog = lazy(() => dialogs().then((m) => ({ default: m.MoveDialog })))
const SplitDialog = lazy(() => dialogs().then((m) => ({ default: m.SplitDialog })))
const ConflictDialog = lazy(() => dialogs().then((m) => ({ default: m.ConflictDialog })))
const DocumentDialog = lazy(() => import('./delivery-document').then((m) => ({ default: m.DocumentDialog })))

const TABS: [OrderTab, string][] = [['pending', 'Pending'], ['scheduled', 'Scheduled'], ['completed', 'Completed'], ['all', 'All']]
const NO_CHOICE: Record<string, boolean> = {}
const rowId = (o: OrderRow) => o.id
const rowLabel = (o: OrderRow) => t('order {0}', o.id)

const EXPORT: SheetExport<OrderRow> = {
  sheet: 'Distribution Order',
  filename: 'distribution-orders.xlsx',
  columns: [
    { header: 'Order No.', type: 'text', value: (o) => o.id },
    { header: 'Reference No.', type: 'text', value: (o) => o.reference },
    { header: 'Outlet Code', type: 'text', value: (o) => o.outletCode },
    { header: 'Outlet', type: 'text', width: 28, value: (o) => o.outletName },
    { header: 'Brand', type: 'text', value: (o) => o.brand },
    { header: 'Region', type: 'text', value: (o) => o.region },
    { header: 'Source', type: 'text', value: (o) => o.source },
    { header: 'Destination', type: 'text', value: (o) => o.destination },
    { header: 'Shipment Date', type: 'date', value: (o) => o.shipmentDate },
    { header: 'Category', type: 'text', value: (o) => o.category },
    { header: 'Cargo Types', type: 'text', width: 26, value: (o) => o.cargoTypes.join(', ') },
    { header: 'Lines', type: 'number', value: (o) => o.lines },
    { header: 'Qty', type: 'number', value: (o) => o.qty },
    { header: 'CBM', type: 'number', format: '0.000', value: (o) => o.cbm },
    { header: 'Weight (kg)', type: 'number', format: '0.0', value: (o) => o.weightKg },
    { header: 'Status', type: 'text', width: 18, value: (o) => o.status },
  ],
}

export function OrdersPage({ search }: { search: OrdersSearch }) {
  const navigate = useNavigate({ from: '/orders' })
  const client = useQueryClient()
  const query = useMemo(() => toOrderQuery(search), [search])
  const list = useQuery(ordersQuery(query))
  const counts = useQuery(orderCountsQuery(query))
  const selection = useSelection<OrderRow>()
  const [dialog, setDialog] = useState<{ kind: OrderDialog; orders: OrderRow[] } | null>(null)
  const [conflict, setConflict] = useState<{ error: ConflictError; before: OrderRow | undefined } | null>(null)
  const choice = usePref('columns').orders ?? NO_CHOICE
  const setChoice = (orders: Record<string, boolean>) => setPrefs({ columns: { ...getPref('columns'), orders } })
  const [areaRef, areaWidth] = useWidth<HTMLDivElement>()

  /** Any filter or sort change starts again at page one. */
  const update = useCallback(
    (patch: Partial<OrdersSearch>, keepPage = false) =>
      void navigate({ search: (s) => ({ ...s, ...(keepPage ? {} : { page: undefined }), ...patch }), replace: true }),
    [navigate],
  )
  const view = useCallback((o: OrderRow) => update({ open: o.id }, true), [update])
  const closeDrawer = useCallback(() => update({ open: undefined }, true), [update])
  const start = useCallback((kind: OrderDialog, orders: OrderRow[]) => setDialog({ kind, orders }), [])
  const actions = useMemo<OrderActions>(() => ({ view, start }), [view, start])
  const columns = useMemo(() => orderColumns(actions), [actions])
  const closeDialog = () => setDialog(null)

  const change = useOrderChange((error) => setConflict({ error, before: dialog?.orders[0] }))
  const apply = (c: Parameters<typeof change.mutate>[0]) => {
    change.mutate(c, { onSettled: closeDialog })
    selection.set(new Map())
    if (c.orders.length > 1) closeDialog()
  }

  const page = list.data
  const size = query.size
  // A bulk change can empty the last page.
  useEffect(() => {
    if (page && !page.rows.length && page.total > 0 && query.page > 1 && !list.isPlaceholderData) update({ page: undefined })
  }, [page, query.page, list.isPlaceholderData, update])

  const exportRows = (selected?: OrderRow[]) => void runExport(EXPORT, () => selected ?? api.orders.all(query))

  return (
    <Page
      title={t('Distribution Orders')}
      actions={
        <>
          <Button onClick={() => exportRows()} disabled={!page?.total}><Download /> {t('Export')}</Button>
          <Button variant="primary" onClick={() => update({ create: true }, true)}><Plus /> {t('Order')}</Button>
        </>
      }
    >
      <div role="tablist" aria-label={t('Order status')} className="flex gap-1 overflow-x-auto border-b px-4">
        {TABS.map(([tab, label], i) => {
          const on = query.tab === tab
          return (
            <button
              key={tab}
              type="button"
              role="tab"
              aria-selected={on}
              aria-controls="orders-panel"
              tabIndex={on ? 0 : -1}
              onKeyDown={(e) => {
                const step = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0
                if (!step) return
                const next = (i + step + TABS.length) % TABS.length
                update({ tab: TABS[next]![0], status: undefined })
                ;(e.currentTarget.parentElement?.children[next] as HTMLElement | undefined)?.focus()
              }}
              onClick={() => update({ tab, status: undefined })}
              className={cn('-mb-px flex h-10 shrink-0 items-center gap-2 border-b-2 border-transparent px-3 text-sm font-medium text-muted hover:text-text', on && 'border-primary-text text-text')}
            >
              {t(label)}
              <span className="text-xs font-normal text-muted">{counts.data ? fmtInt(counts.data[tab]) : '…'}</span>
            </button>
          )
        })}
      </div>
      <div className="flex flex-wrap items-center gap-2 px-4 py-3">
        <OrderSearch value={search.q ?? ''} onChange={(q) => update({ q })} />
        <OrderFilters search={search} onChange={update} />
        <div className="ms-auto flex gap-2">
          <SavedViews
            screen="orders"
            current={() => ({ search: { ...search, open: undefined, create: undefined, page: undefined }, columns: choice })}
            onApply={(v: { search: OrdersSearch; columns: Record<string, boolean> }) => {
              setChoice(v.columns)
              void navigate({ search: v.search })
            }}
          />
          <ColumnChooser columns={columns} choice={choice} onChange={setChoice} width={areaWidth - 40} />
        </div>
      </div>
      <div ref={areaRef} id="orders-panel" role="tabpanel" aria-label={t(TABS.find(([x]) => x === query.tab)![1])} className="relative flex min-h-0 flex-1 flex-col border-t bg-surface">
        {list.error && !page ? (
          <ErrorState error={list.error} onRetry={() => void list.refetch()} />
        ) : (
          <DataTable
            label={t('Distribution Orders')}
            columns={columns}
            rows={page?.rows}
            rowId={rowId}
            rowLabel={rowLabel}
            columnChoice={choice}
            sort={effectiveSort(search)}
            onSort={(sort) => update({ sort })}
            selection={selection}
            onOpen={view}
            openId={search.open}
            total={page?.total}
            offset={(query.page - 1) * size}
            refreshing={list.isFetching && !!page}
            stale={list.isPlaceholderData}
            rowKeys={{
              m: (o) => {
                const picked = [...selection.get().values()].filter((x) => isOrderEditable(x.status))
                const orders = picked.length ? picked : isOrderEditable(o.status) ? [o] : []
                if (orders.length) start('move', orders)
              },
            }}
            empty={
              hasOrderFilters(search) ? (
                <EmptyState icon={ClipboardList} title={t('No orders match')} text={t('Try fewer filters or another tab.')} action={<Button onClick={() => update(clearedFilters)}>{t('Clear all filters')}</Button>} />
              ) : (
                <EmptyState icon={ClipboardList} title={t('No orders here')} text={t('Orders arrive from the warehouse system. You can also add one by hand.')} action={<Button variant="primary" onClick={() => update({ create: true }, true)}><Plus /> {t('Order')}</Button>} />
              )
            }
          />
        )}
        {list.error && page && <p role="alert" className="border-t bg-danger-bg px-4 py-2 text-sm text-danger">{t('The list could not be refreshed and may be out of date.')} <button type="button" className="underline" onClick={() => void list.refetch()}>{t('Try again')}</button></p>}
        <BulkBar selection={selection} onStart={start} onExport={exportRows} />
        <Pagination page={query.page} size={size} total={page?.total ?? 0} onPage={(p) => update({ page: p === 1 ? undefined : p }, true)} onSize={(n) => update({ size: n === 50 ? undefined : n })} />
      </div>
      <Suspense>
        {search.open && <OrderDrawer id={search.open} onClose={closeDrawer} actions={actions} />}
        {search.create && <OrderForm onClose={() => update({ create: undefined }, true)} onCreated={(id) => update({ create: undefined, tab: undefined, open: id })} />}
        {dialog?.kind === 'cancel' && <CancelDialog orders={dialog.orders} onClose={closeDialog} onChange={apply} />}
        {dialog?.kind === 'move' && <MoveDialog orders={dialog.orders} onClose={closeDialog} onChange={apply} />}
        {dialog?.kind === 'print' && <DocumentDialog orders={dialog.orders} onClose={closeDialog} />}
        {dialog?.kind === 'duplicate' && <DuplicateForm id={dialog.orders[0]!.id} onClose={closeDialog} onCreated={(id) => { closeDialog(); update({ tab: undefined, open: id }) }} />}
        {dialog?.kind === 'split' && (
          <SplitDialog
            order={dialog.orders[0]!}
            onClose={closeDialog}
            onConflict={(error) => { setConflict({ error, before: dialog.orders[0] }); closeDialog() }}
            onDone={(id) => { closeDialog(); update({ open: id }, true) }}
          />
        )}
        {conflict && (
          <ConflictDialog
            {...conflict}
            onClose={() => setConflict(null)}
            onReload={() => {
              if (conflict.before) update({ open: conflict.before.id }, true)
              setConflict(null)
              void refreshOrders(client)
            }}
          />
        )}
      </Suspense>
    </Page>
  )
}

/** The form copies its starting values once, so it waits for the source order. */
function DuplicateForm({ id, ...rest }: { id: string; onClose: () => void; onCreated: (id: string) => void }) {
  const { data } = useQuery(orderQuery(id))
  return data ? <OrderForm source={data} {...rest} /> : null
}

function OrderSearch({ value, onChange }: { value: string; onChange: (q: string | undefined) => void }) {
  const [text, setText] = useSearchText(value, onChange)
  return <SearchInput data-page-search value={text} onValueChange={setText} label={t('Search order, reference or outlet')} className="w-full sm:w-72" />
}

function BulkBar({ selection, onStart, onExport }: { selection: Selection<OrderRow>; onStart: (k: OrderDialog, o: OrderRow[]) => void; onExport: (o: OrderRow[]) => void }) {
  const map = useSelectionMap(selection)
  if (!map.size) return null
  const orders = [...map.values()]
  const editable = orders.filter((o) => isOrderEditable(o.status))
  const cancellable = orders.filter((o) => canTransition('order', o.status, 'Cancelled'))
  const cbm = orders.reduce((n, o) => n + o.cbm, 0)
  const kg = orders.reduce((n, o) => n + o.weightKg, 0)
  return (
    <div role="region" aria-label={t('Selected orders')} className="flex flex-wrap items-center gap-2 border-t border-line-strong bg-selected px-4 py-2">
      <p className="me-auto text-sm">
        <strong>{tn('{0} order selected', '{0} orders selected', orders.length)}</strong>
        <span className="text-muted">, {fmtCbm(cbm)} m³, {fmtKg(kg)} kg</span>
      </p>
      <Button size="sm" disabled={!editable.length} onClick={() => onStart('move', editable)}>{t('Move to date or plan')}</Button>
      <Button size="sm" onClick={() => onExport(orders)}>{t('Export')}</Button>
      <Button size="sm" variant="danger" disabled={!cancellable.length} onClick={() => onStart('cancel', cancellable)}>{t('Cancel orders')}</Button>
      <Button size="sm" variant="ghost" aria-label={t('Clear selection')} onClick={() => selection.set(new Map())}><X /></Button>
    </div>
  )
}
