import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { useNavigate } from '@tanstack/react-router'
import { Columns3, Download, FileBarChart, Printer, TriangleAlert } from 'lucide-react'
import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { DataTable, fitColumns, type TableColumn } from '@/components/data/data-table'
import { runWorkbook } from '@/components/data/run-export'
import { EmptyState, ErrorState, RefreshBar, Skeleton } from '@/components/data/states'
import { MultiFilter } from '@/components/data/table-tools'
import { useSession } from '@/components/shell/app-shell'
import { Page } from '@/components/shell/page'
import { Button } from '@/components/ui/button'
import { Checkbox, Input, Select } from '@/components/ui/form'
import { kpiPack } from '@/domain/report'
import { masterQuery, settingsQuery } from '@/features/masters/queries'
import { t, tn } from '@/i18n'
import { cn } from '@/lib/cn'
import { fmtDate, fmtInt } from '@/lib/format'
import { useWidth } from '@/lib/hooks'
import { addDays, minutesBetween } from '@/lib/time'
import { api, type ReportQuery } from '@/services/api'
import type { ReportTrip } from '@/services/models'
import { keys, STALE } from '@/services/queryKeys'
import { SavedViews } from '../saved-views'
import { isLateTrip, pickColumns, sortTrips, tripListSheet } from './columns'

const KpiPack = lazy(() => import('./kpi-pack'))
const ColumnDialog = lazy(() => import('./column-dialog'))
const ReportPrint = lazy(() => import('./report-print'))

export interface ReportsSearch {
  tab?: 'kpi'
  from?: string
  to?: string
  customer?: string
  brand?: string[]
  vehicle?: string[]
  driver?: string[]
  sort?: string
  /** Columns of the Trip List, in order. Without it the standard set is used. */
  cols?: string[]
}
const MAX_DAYS = 366
const TABS = [[undefined, 'Trip list'], ['kpi', 'Customer KPI pack']] as const
const orNone = <V,>(v: V[]) => (v.length ? v : undefined)
const rowId = (x: ReportTrip) => x.name
const monthStart = (d: string) => `${d.slice(0, 8)}01`

export function ReportsPage({ search }: { search: ReportsSearch }) {
  const navigate = useNavigate()
  const today = useSession().data?.today
  const settings = useQuery(settingsQuery)
  const threshold = settings.data?.lateThresholdMinutes
  const latest = useRef(search)
  useEffect(() => {
    latest.current = search
  })
  const update = useCallback((patch: Partial<ReportsSearch>) => void navigate({ to: '/reports', search: { ...latest.current, ...patch }, replace: true }), [navigate])

  // The month so far, unless the link says otherwise.
  const from = search.from ?? (today ? monthStart(today) : '')
  const to = search.to ?? today ?? ''
  const wrong = !from || !to ? '' : from > to ? t('The first day is after the last day.') : minutesBetween(from, to) / 1440 > MAX_DAYS ? t('Choose a period of up to one year.') : ''
  const query: ReportQuery = { from, to, customer: search.customer, brand: search.brand, vehicle: search.vehicle, driver: search.driver }
  const { data, error, refetch, isFetching, isPlaceholderData } = useQuery({
    queryKey: keys.tripReport(query), queryFn: ({ signal }) => api.reports.trips(query, signal), enabled: !!from && !wrong, staleTime: STALE.orders, placeholderData: keepPreviousData,
  })
  const failure = error ?? settings.error
  const columns = useMemo(() => pickColumns(search.cols), [search.cols])
  const rows = useMemo(() => data && sortTrips(data, search.sort), [data, search.sort])
  const pack = useMemo(() => (data && threshold !== undefined ? kpiPack(data, threshold) : undefined), [data, threshold])
  const [dialog, setDialog] = useState<'columns' | 'print' | null>(null)
  const kpi = search.tab === 'kpi'
  const period = from && to ? `${fmtDate(from)} – ${fmtDate(to)}` : ''
  const ready = !!rows?.length && !!pack && !isPlaceholderData && !wrong

  const save = () => {
    if (!rows || !pack) return
    const name = `${kpi ? 'kpi-pack' : 'trip-list'}_${from}_${to}.xlsx`
    void runWorkbook(name, async () => (kpi ? (await import('./pack-sheets')).packSheets(pack, rows, threshold!, period) : [(await import('@/lib/spreadsheet')).toSheet(tripListSheet(columns), rows)]))
  }

  return (
    <Page
      title={t('Reports')}
      actions={<><Button disabled={!ready} onClick={() => setDialog('print')}><Printer /> {t('Print or PDF')}</Button><Button variant="primary" disabled={!ready} onClick={save}><Download /> {t('Excel')}</Button><Button disabled={!ready} onClick={() => void runWorkbook(`client-report ${period}`, async () => (await import('./client-sheets')).clientSheets(rows!))}><Download /> {t('Client format')}</Button></>}
    >
      <nav aria-label={t('Report')} className="flex gap-1 overflow-x-auto border-b px-4">
        {TABS.map(([tab, label]) => (
          <button key={label} type="button" aria-current={search.tab === tab ? 'page' : undefined} onClick={() => update({ tab })} className={cn('-mb-px flex h-10 shrink-0 items-center border-b-2 border-transparent px-3 text-sm font-medium text-muted hover:text-text', search.tab === tab && 'border-primary-text text-text')}>{t(label)}</button>
        ))}
      </nav>
      <Filters search={search} from={from} to={to} today={today} onChange={update} />
      {wrong ? <p role="alert" className="px-4 pb-3 text-danger">{wrong}</p>
        : failure && (!data || threshold === undefined) ? <ErrorState error={failure} onRetry={() => void (error ? refetch() : settings.refetch())} />
          : kpi ? (
            <div className="relative min-h-0 flex-1 overflow-y-auto border-t">
              <RefreshBar active={isFetching && !!data} />
              {!pack ? <PackSkeleton /> : !data?.length ? <Nothing period={period} /> : <Suspense fallback={<PackSkeleton />}><div className={cn(isPlaceholderData && 'opacity-60')}><KpiPack pack={pack} threshold={threshold!} brand={!!search.brand} /></div></Suspense>}
            </div>
          ) : (
            <TripList rows={rows} columns={columns} threshold={threshold ?? Infinity} sort={search.sort} onSort={(sort) => update({ sort })} refreshing={isFetching && !!data} stale={isPlaceholderData} empty={<Nothing period={period} />} brand={!!search.brand}
              tools={<><SavedViews screen="reports" current={() => ({ ...search, from: undefined, to: undefined })} onApply={(v: ReportsSearch) => void navigate({ to: '/reports', search: { ...v, from: search.from, to: search.to } })} /><Button onClick={() => setDialog('columns')}><Columns3 /> {t('Report columns')}</Button></>} />
          )}
      <Suspense>
        {dialog === 'columns' && <ColumnDialog value={columns.map((c) => c.id)} onClose={() => setDialog(null)} onSave={(cols) => { update({ cols }); setDialog(null) }} />}
        {dialog === 'print' && rows && pack && <ReportPrint kind={kpi ? 'kpi' : 'trips'} rows={rows} pack={pack} columns={columns} period={period} threshold={threshold!} filename={`${kpi ? 'kpi-pack' : 'trip-list'}_${from}_${to}`} onClose={() => setDialog(null)} />}
      </Suspense>
    </Page>
  )
}

const Nothing = ({ period }: { period: string }) => <EmptyState icon={FileBarChart} title={t('No trips in this period')} text={t('{0}. Choose other dates or remove a filter. Draft and cancelled trips are not part of the reports.', period)} />
const PackSkeleton = () => (
  <div aria-hidden className="grid gap-3 p-4">
    <Skeleton className="h-20 rounded-lg!" />
    <div className="grid gap-3 lg:grid-cols-2">{[0, 1, 2, 3].map((i) => <Skeleton key={i} className="h-72 rounded-lg!" />)}</div>
  </div>
)

function Filters({ search, from, to, today, onChange }: { search: ReportsSearch; from: string; to: string; today?: string; onChange: (p: Partial<ReportsSearch>) => void }) {
  const customers = useQuery(masterQuery(api.resources.customers)).data ?? []
  const brands = useQuery(masterQuery(api.resources.brands)).data ?? []
  const vehicles = useQuery(masterQuery(api.resources.vehicles)).data ?? []
  const drivers = useQuery(masterQuery(api.resources.drivers)).data ?? []
  const lastMonth = today ? addDays(monthStart(today), -1) : ''
  const presets: [string, string, string][] = today ? [
    [t('This month'), monthStart(today), today], [t('Last month'), monthStart(lastMonth), lastMonth], [t('Last 7 days'), addDays(today, -7), addDays(today, -1)], [t('This year'), `${today.slice(0, 4)}-01-01`, today],
  ] : []
  const current = presets.findIndex(([, a, b]) => a === from && b === to)
  const filtered = search.customer ?? search.brand ?? search.vehicle ?? search.driver
  return (
    <div role="group" aria-label={t('Filters')} className="flex flex-wrap items-center gap-2 px-4 py-3">
      <span className="w-36">
        <Select aria-label={t('Period')} value={current} onChange={(e) => {
          const p = presets[Number(e.target.value)]
          if (p) onChange({ from: p[1], to: p[2] })
        }}>
          {current < 0 && <option value={-1}>{t('Own dates')}</option>}
          {presets.map(([label], i) => <option key={label} value={i}>{label}</option>)}
        </Select>
      </span>
      <Input type="date" aria-label={t('First day')} className="w-38" value={from} onChange={(e) => e.target.value && onChange({ from: e.target.value, to })} />
      <span className="text-muted">{t('to')}</span>
      <Input type="date" aria-label={t('Last day')} className="w-38" value={to} onChange={(e) => e.target.value && onChange({ from, to: e.target.value })} />
      <span className="w-44">
        <Select aria-label={t('Customer')} value={search.customer ?? ''} onChange={(e) => onChange({ customer: e.target.value || undefined })}>
          <option value="">{t('All customers')}</option>
          {customers.map((c) => <option key={c.name} value={c.name}>{c.customerName}</option>)}
        </Select>
      </span>
      <MultiFilter label={t('Brand')} options={brands.map((b) => ({ value: b.name, label: b.brandName }))} value={search.brand ?? []} onChange={(v) => onChange({ brand: orNone(v) })} />
      <MultiFilter label={t('Vehicle')} options={vehicles.map((v) => ({ value: v.name, label: v.name, note: v.vehicleType }))} value={search.vehicle ?? []} onChange={(v) => onChange({ vehicle: orNone(v) })} />
      <MultiFilter label={t('Driver')} options={drivers.map((d) => ({ value: d.name, label: d.driverName }))} value={search.driver ?? []} onChange={(v) => onChange({ driver: orNone(v) })} />
      {filtered && <Button variant="ghost" onClick={() => onChange({ customer: undefined, brand: undefined, vehicle: undefined, driver: undefined })}>{t('Clear all')}</Button>}
    </div>
  )
}

function TripList({ rows, columns, threshold, sort, onSort, refreshing, stale, empty, tools, brand }: {
  rows?: ReportTrip[]; columns: ReturnType<typeof pickColumns>; threshold: number; sort?: string; onSort: (s: string | undefined) => void; refreshing: boolean; stale: boolean; empty: React.ReactNode; tools: React.ReactNode; brand: boolean
}) {
  const navigate = useNavigate()
  const [area, width] = useWidth<HTMLDivElement>()
  const [all, setAll] = useState(false)
  const table = useMemo<TableColumn<ReportTrip>[]>(() => columns.map((c, i) => ({
    id: c.id, header: t(c.short ?? c.header), width: c.width, sortable: true, ...(i === 0 ? { pin: 'start' as const } : { priority: c.priority || 0.5 }), align: c.type === 'number' || c.type === 'duration' ? ('end' as const) : undefined, grow: c.id === 'locations',
    cell: (x) => <span title={c.id === 'locations' ? c.text(x) : undefined} className={cn('truncate', (c.id === 'trip' || c.id === 'vehicle') && 'font-mono', ((c.id === 'weightUse' && x.weight_utilization > 1) || (c.id === 'volumeUse' && x.volume_utilization > 1)) && 'font-semibold text-danger', c.id === 'variance' && isLateTrip(x, threshold) && 'font-semibold text-warning')}>{c.id === 'employee' && !x.employee_id ? <span className="text-warning">{t('Missing')}</span> : c.text(x)}</span>,
  })), [columns, threshold])
  const choice = useMemo(() => (all ? Object.fromEntries(columns.map((c) => [c.id, true])) : {}), [all, columns])
  const shown = fitColumns(table, {}, width).size
  const open = rows?.filter((x) => x.status !== 'Completed').length ?? 0
  const nameless = new Set(rows?.filter((x) => !x.employee_id).map((x) => x.driver)).size
  return (
    <div ref={area} className="flex min-h-0 flex-1 flex-col">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2 px-4 pb-3 text-sm">
        <p role="status" className="text-muted">
          {rows ? tn('{0} trip', '{0} trips', rows.length) : t('Loading')}
          {open > 0 && `, ${tn('{0} still open', '{0} still open', open)}`}
          {brand && `. ${t('A trip is listed when it carries the brand. Its figures cover the whole truck.')}`}
        </p>
        {nameless > 0 && <p className="flex items-center gap-1.5 text-warning"><TriangleAlert aria-hidden className="size-4 shrink-0" />{tn('{0} driver has no employee ID', '{0} drivers have no employee ID', nameless)}</p>}
        <div className="ms-auto flex flex-wrap items-center gap-2">
          {(all || shown < columns.length) && (
            <label className="flex items-center gap-2 text-muted"><Checkbox checked={all} onChange={(e) => setAll(e.target.checked)} />{all ? t('All {0} columns', fmtInt(columns.length)) : t('All columns ({0} of {1} fit)', shown, columns.length)}</label>
          )}
          {tools}
        </div>
      </div>
      <div className="relative flex min-h-0 flex-1 flex-col border-t bg-surface">
        <DataTable label={t('Trip list')} columns={table} rows={rows} rowId={rowId} rowLabel={rowId} columnChoice={choice} sort={sort} onSort={onSort} onOpen={(x) => void navigate({ to: '/trips/$tripId', params: { tripId: x.name } })} total={rows?.length} refreshing={refreshing} stale={stale} empty={empty} />
      </div>
    </div>
  )
}
