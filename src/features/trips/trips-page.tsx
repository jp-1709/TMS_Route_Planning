import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Link, useNavigate } from '@tanstack/react-router'
import { ChevronRight, Truck } from 'lucide-react'
import { useCallback, useEffect, useMemo, useRef } from 'react'
import { DataTable, type TableColumn } from '@/components/data/data-table'
import { EmptyState, ErrorState, Skeleton } from '@/components/data/states'
import { MultiFilter, Pagination } from '@/components/data/table-tools'
import { useSession } from '@/components/shell/app-shell'
import { ViewSwitch } from '@/components/shell/map-screen'
import { Page } from '@/components/shell/page'
import { Button } from '@/components/ui/button'
import { SearchInput } from '@/components/ui/form'
import { TRIP_STATUSES, type TripStatus } from '@/domain/status'
import { isLate } from '@/domain/trip'
import { settingsQuery } from '@/features/masters/queries'
import { t, tn } from '@/i18n'
import { cn } from '@/lib/cn'
import { fmtDate, fmtPct } from '@/lib/format'
import { useSearchText } from '@/lib/hooks'
import type { TripQuery } from '@/services/api'
import type { TripRow } from '@/services/models'
import { DateStep } from '../day/day-map'
import { tripQuery, tripsQuery } from './queries'
import { Late, TripBadge } from './trip-status'
import { TripsMap } from './trips-map'

export interface TripsSearch {
  q?: string
  date?: string
  view?: 'board' | 'table'
  status?: TripStatus[]
  sort?: string
  page?: number
}
const SHOWN = TRIP_STATUSES.filter((s) => s !== 'Draft')
const COLUMNS = ['Planned', 'Loading', 'Dispatched', 'Completed'] as const
const NEXT: Partial<Record<TripStatus, string>> = { Planned: 'Start loading', Loading: 'Continue loading', Dispatched: 'Record stops' }
const nextStep = (x: TripRow) => (x.status === 'Loading' && x.loadedLines >= x.loadLines ? 'Dispatch' : x.status === 'Dispatched' && x.stopsDone === x.stops ? 'Close trip' : NEXT[x.status])
const clock = (wall?: string) => wall?.slice(11, 16) ?? '–'
const rowId = (x: TripRow) => x.name
const NO_CHOICE = {}

export function TripsPage({ search }: { search: TripsSearch }) {
  const navigate = useNavigate()
  const client = useQueryClient()
  const { data: session } = useSession()
  const threshold = useQuery(settingsQuery).data?.lateThresholdMinutes ?? Infinity
  const date = search.date ?? session?.today ?? ''
  const table = search.view === 'table'
  // The board shows a whole day. Only the table is read in pages.
  const q: TripQuery = { date, search: search.q, status: table ? search.status : undefined, sort: table ? search.sort : 'start', page: table ? (search.page ?? 1) : 1, size: table ? 50 : 200 }
  const { data, error, refetch, isFetching, isPlaceholderData } = useQuery({ ...tripsQuery(q), enabled: !!date && !!search.view })
  const latest = useRef(search)
  useEffect(() => {
    latest.current = search
  })
  const update = useCallback((patch: TripsSearch) => void navigate({ to: '/trips', search: { ...latest.current, page: undefined, ...patch }, replace: true }), [navigate])
  const [text, setText] = useSearchText(search.q ?? '', useCallback((v: string | undefined) => update({ q: v }), [update]))
  const open = useCallback((x: TripRow) => void navigate({ to: '/trips/$tripId', params: { tripId: x.name } }), [navigate])
  const go = (d: string) => update({ date: d === session?.today ? undefined : d })

  const columns = useMemo<TableColumn<TripRow>[]>(() => [
    { id: 'id', header: t('Trip'), width: 104, pin: 'start', sortable: true, cell: (x, { tabIndex }) => <Link to="/trips/$tripId" params={{ tripId: x.name }} tabIndex={tabIndex} onMouseEnter={() => void client.prefetchQuery(tripQuery(x.name))} className="font-mono font-medium hover:underline">{x.name}</Link> },
    { id: 'status', header: t('Status'), width: 126, sortable: true, cell: (x) => <TripBadge status={x.status} /> },
    { id: 'vehicle', header: t('Vehicle'), width: 100, priority: 1, sortable: true, cell: (x) => <span className="font-mono">{x.vehicle}</span> },
    { id: 'driver', header: t('Driver'), width: 140, priority: 2, sortable: true, grow: true, cell: (x) => <span className="truncate">{x.driverName}</span> },
    { id: 'stops', header: t('Stops done'), width: 104, priority: 3, sortable: true, cell: (x) => t('{0} of {1}', x.stopsDone, x.stops) },
    { id: 'start', header: t('Start'), width: 112, priority: 4, sortable: true, cell: (x) => <Pair planned={x.plannedStart} actual={x.actualStart} /> },
    { id: 'end', header: t('End'), width: 112, priority: 5, sortable: true, cell: (x) => <Pair planned={x.plannedEnd} actual={x.actualEnd} /> },
    { id: 'late', header: t('Late'), width: 116, priority: 6, sortable: true, cell: (x) => (x.lateMinutes !== null && isLate(x.lateMinutes, threshold) ? <Late minutes={x.lateMinutes} /> : null) },
    { id: 'volume', header: t('Volume'), width: 90, priority: 7, align: 'end', sortable: true, cell: (x) => <span className={cn(x.volumeUtilization > 1 && 'text-danger')}>{fmtPct(x.volumeUtilization)}</span> },
    { id: 'weight', header: t('Weight'), width: 90, priority: 8, align: 'end', sortable: true, cell: (x) => <span className={cn(x.weightUtilization > 1 && 'text-danger')}>{fmtPct(x.weightUtilization)}</span> },
    { id: 'plan', header: t('Plan'), width: 170, priority: 9, sortable: true, cell: (x) => !x.plan ? <span className="text-muted">{t('No route plan')}</span> : <Link to="/planning/$planId" params={{ planId: x.plan }} tabIndex={-1} className="truncate font-mono hover:underline">{x.planName}</Link> },
  ], [client, threshold])

  const empty = (
    <EmptyState icon={Truck} title={search.q ? t('Nothing matches') : t('No trips on {0}', date ? fmtDate(date) : '')} text={search.q ? t('Try another trip, vehicle or driver.') : t('Trips appear here when their plan is finalized.')}
      action={search.q ? <Button onClick={() => update({ q: undefined })}>{t('Clear search')}</Button> : <Button asChild><Link to="/planning">{t('Open Planning')}</Link></Button>} />
  )
  const views = <ViewSwitch views={[['map', t('Map')], ['board', t('Board')], ['table', t('Table')]]} value={search.view ?? 'map'} onChange={(v) => update({ view: v === 'map' ? undefined : v })} />
  if (!search.view) return <TripsMap date={date} threshold={threshold} views={views} onDate={go} />
  return (
    <Page
      title={t('Trips')}
      actions={views}
    >
      <div className="flex flex-wrap items-center gap-2 px-4 pb-3">
        <DateStep date={date} onDate={go} />
        <span className="text-sm font-medium">{date && fmtDate(date)}</span>
        <SearchInput data-page-search value={text} onValueChange={setText} label={t('Search trip, vehicle or driver')} className="w-full sm:ms-auto sm:w-72" />
        {table && <MultiFilter label={t('Status')} options={SHOWN.map((s) => ({ value: s, label: t(s) }))} value={search.status ?? []} onChange={(v) => update({ status: v.length ? v : undefined })} />}
      </div>
      {error && !data ? <ErrorState error={error} onRetry={() => void refetch()} /> : table ? (
        <div className="relative flex min-h-0 flex-1 flex-col border-t bg-surface">
          <DataTable label={t('Trips')} columns={columns} rows={data?.rows} rowId={rowId} rowLabel={rowId} columnChoice={NO_CHOICE} sort={search.sort ?? 'id'} onSort={(sort) => update({ sort })} onOpen={open} total={data?.total} refreshing={isFetching && !!data} stale={isPlaceholderData} empty={empty} />
          {data && data.total > 50 && <Pagination page={search.page ?? 1} size={50} total={data.total} onPage={(page) => update({ page })} onSize={() => {}} />}
        </div>
      ) : !data ? (
        <div className="grid gap-3 px-4 md:grid-cols-4">{COLUMNS.map((c) => <Skeleton key={c} className="h-48 rounded-lg!" />)}</div>
      ) : !data.total ? empty : (
        <div className={cn('grid min-h-0 flex-1 content-start gap-3 overflow-y-auto px-4 pb-4 md:auto-rows-fr md:grid-cols-2 xl:grid-cols-4', isPlaceholderData && 'opacity-60')}>
          {COLUMNS.map((status) => {
            const list = data.rows.filter((x) => x.status === status)
            return (
              <section key={status} aria-labelledby={`col-${status}`} className="min-w-0 rounded-lg border bg-surface p-2.5">
                <h2 id={`col-${status}`} className="mb-2 flex items-center justify-between px-1"><TripBadge status={status} /><span className="text-sm text-muted">{list.length}</span></h2>
                <ul className="grid gap-2.5">{list.map((x) => <li key={x.name}><Card x={x} threshold={threshold} /></li>)}</ul>
                {!list.length && <p className="px-1 py-2 text-sm text-muted">{t('None')}</p>}
              </section>
            )
          })}
          {data.rows.some((x) => x.status === 'Cancelled') && <p className="text-sm text-muted md:col-span-full">{tn('{0} cancelled trip is listed in the table.', '{0} cancelled trips are listed in the table.', data.rows.filter((x) => x.status === 'Cancelled').length)}</p>}
        </div>
      )}
    </Page>
  )
}

const Pair = ({ planned, actual }: { planned: string; actual?: string }) => <span>{actual ? clock(actual) : <span className="text-muted">{clock(planned)}</span>}{actual && <span className="ms-1.5 text-xs text-muted">({clock(planned)})</span>}</span>

function Card({ x, threshold }: { x: TripRow; threshold: number }) {
  const loading = x.status === 'Loading' || x.status === 'Planned'
  const [done, all] = loading ? [x.loadedLines, x.loadLines] : [x.stopsDone, x.stops]
  const step = nextStep(x)
  return (
    <Link to="/trips/$tripId" params={{ tripId: x.name }} preload="intent" className="block rounded-md border bg-bg p-3 hover:border-line-strong">
      <span className="flex items-baseline justify-between gap-2"><span className="font-mono font-semibold">{x.name}</span><span className="font-mono text-sm">{x.vehicle}</span></span>
      <span className="block truncate text-sm text-muted">{x.driverName}, {x.vehicleType}</span>
      <span className="mt-1.5 flex flex-wrap items-center gap-x-3 text-sm"><span>{clock(x.actualStart ?? x.plannedStart)} – {clock(x.actualEnd ?? x.plannedEnd)}</span>{x.lateMinutes !== null && isLate(x.lateMinutes, threshold) && <Late minutes={x.lateMinutes} />}</span>
      {x.lateMinutes !== null && isLate(x.lateMinutes, threshold) && x.delayReason && <span className="block text-sm text-muted">{t(x.delayReason)}</span>}
      <span className="mt-2 block text-xs text-muted">{loading ? t('{0} of {1} lines loaded', done, all) : t('{0} of {1} stops done', done, all)}</span>
      <span aria-hidden className="mt-1 block h-1.5 overflow-hidden rounded-full bg-track"><span className="block h-full bg-(--util-good)" style={{ width: `${all ? (done / all) * 100 : 0}%` }} /></span>
      {x.overridden && <span className="mt-1.5 block text-xs text-warning">{t('Overload allowed: {0} volume, {1} weight', fmtPct(x.volumeUtilization), fmtPct(x.weightUtilization))}</span>}
      {step && <span className="mt-2 flex items-center gap-1 text-sm font-medium text-primary-text">{t(step)} <ChevronRight aria-hidden className="size-4 rtl:rotate-180" /></span>}
    </Link>
  )
}
