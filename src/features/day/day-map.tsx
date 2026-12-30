import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { Link } from '@tanstack/react-router'
import { ChevronLeft, ChevronRight, Map as MapIcon, Plus, Truck } from 'lucide-react'
import { lazy, useMemo, useState } from 'react'
import { EmptyState, Skeleton } from '@/components/data/states'
import { UtilizationBar } from '@/components/data/utilization-bar'
import { routeColor } from '@/components/map/route-colors'
import type { MapRoute, MapVehicle, RouteMapProps } from '@/components/map/route-map'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/form'
import { t, tn } from '@/i18n'
import { cn } from '@/lib/cn'
import { fmtDate } from '@/lib/format'
import { addDays } from '@/lib/time'
import { api } from '@/services/api'
import type { DayModel, DayTrip } from '@/services/models'
import { keys, STALE } from '@/services/queryKeys'
import { TripBadge } from '../trips/trip-status'

const RouteMap = lazy(() => import('@/components/map/route-map'))
const LIVE = 5_000
const CALM = 60_000

/** A day stays current by itself, quickly while trucks are on the road. Hidden tabs do not ask. */
export const useDay = (date: string) =>
  useQuery({
    queryKey: keys.day(date), queryFn: ({ signal }) => api.reports.day(date, signal), enabled: !!date, staleTime: STALE.board, placeholderData: keepPreviousData,
    refetchInterval: ({ state }) => (state.data?.trips.some((x) => x.position) ? LIVE : CALM),
  })

export function useDayFocus() {
  const [hovered, hover] = useState<string | null>(null)
  const [picked, pick] = useState<string | null>(null)
  return { hovered, hover, picked, pick }
}
export type DayFocus = ReturnType<typeof useDayFocus>

export function DayMap({ data, focus, insets }: { data: DayModel; focus: DayFocus; insets: RouteMapProps['insets'] }) {
  const { trips, warehouse } = data
  // Asked again every few seconds: lines and stops are only drawn again when they have changed.
  const shape = trips.map((x) => `${x.name} ${x.stops.map((s) => s.outlet).join()}`).join()
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const routes = useMemo<MapRoute[]>(() => trips.map((x, i) => ({ id: x.name, color: routeColor(i), stops: x.stops.map((s) => ({ name: s.outletName, lat: s.latitude, lng: s.longitude })) })), [shape])
  const vehicles = useMemo<MapVehicle[]>(() => trips.flatMap((x, i) => (x.position ? [{ route: x.name, name: x.vehicle, color: routeColor(i), lat: x.position.latitude, lng: x.position.longitude, heading: x.position.heading ?? 0, title: t('{0}, {1}, {2}', x.vehicle, x.driverName, nextStop(x)) }] : [])), [trips])
  const origin = useMemo(() => ({ name: warehouse.warehouse_name, lat: warehouse.latitude, lng: warehouse.longitude }), [warehouse.warehouse_name, warehouse.latitude, warehouse.longitude])
  const chosen = trips.find((x) => x.name === focus.picked)
  const track = useQuery({ queryKey: ['trips', 'track', chosen?.name], queryFn: ({ signal }) => api.trips.track(chosen!.name, signal), enabled: !!chosen, staleTime: STALE.board, refetchInterval: chosen?.status === 'Dispatched' ? CALM : false }).data
  return <RouteMap view={data.kpi.fromDate} origin={origin} routes={routes} vehicles={vehicles} track={chosen ? track : undefined} focus={focus.hovered ?? focus.picked} picked={focus.picked} onHover={focus.hover} onPick={focus.pick} insets={insets} />
}

const nextStop = (x: DayTrip) => {
  const next = x.stops[x.stops.findLastIndex((s) => s.outcome) + 1]
  return next ? t('next stop {0}', next.outletName) : t('on the way back')
}

export function OnTheRoad({ data, busy }: { data?: DayModel; busy: boolean }) {
  const n = data?.trips.filter((x) => x.status === 'Dispatched').length ?? 0
  if (!n) return null
  return <span className="flex items-center gap-1.5 rounded-sm bg-selected px-1.5 text-text"><span aria-hidden className={cn('size-1.5 rounded-full bg-success transition-opacity', busy && 'opacity-40')} />{tn('{0} truck on the road', '{0} trucks on the road', n)}</span>
}

export const DateStep = ({ date, onDate }: { date: string; onDate: (d: string) => void }) => (
  <div className="flex shrink-0 items-center gap-1">
    <Button size="icon" aria-label={t('Day before')} disabled={!date} onClick={() => onDate(addDays(date, -1))}><ChevronLeft className="rtl:rotate-180" /></Button>
    <Input type="date" aria-label={t('Movement date')} className="w-36" value={date} onChange={(e) => e.target.value && onDate(e.target.value)} />
    <Button size="icon" aria-label={t('Day after')} disabled={!date} onClick={() => onDate(addDays(date, 1))}><ChevronRight className="rtl:rotate-180" /></Button>
  </div>
)

export function TripList({ data, date, focus, stale, scrolls }: { data?: DayModel; date: string; focus: DayFocus; stale: boolean; scrolls: boolean }) {
  return (
    <div role="region" aria-label={t('Trips of the day')} tabIndex={0} className={cn('min-h-0 -outline-offset-2', scrolls && 'overflow-y-auto', stale && 'opacity-60')}>
      {!data ? <div className="grid gap-2.5 p-2.5">{[0, 1, 2].map((i) => <Skeleton key={i} className="h-28 rounded-md!" />)}</div>
        : !data.trips.length ? <EmptyState icon={Truck} title={t('No trips on {0}', fmtDate(date))} text={data.kpi.pendingOrders ? tn('{0} order is waiting for a plan.', '{0} orders are waiting for a plan.', data.kpi.pendingOrders) : t('There are no orders for this day either.')} action={<Button asChild><Link to="/planning/new"><Plus /> {t('New plan')}</Link></Button>} />
          : <ul className="grid gap-2.5 p-2.5">{data.trips.map((x, i) => <li key={x.name}><TripCard x={x} color={routeColor(i)} focus={focus} /></li>)}</ul>}
    </div>
  )
}

function TripCard({ x, color, focus: { hovered, hover, picked, pick } }: { x: DayTrip; color: string; focus: DayFocus }) {
  const done = x.stops.filter((s) => s.outcome).length
  const on = picked === x.name
  return (
    <article aria-label={x.name} onPointerEnter={() => hover(x.name)} onPointerLeave={() => hover(null)} className={cn('rounded-md border bg-bg p-3 transition-opacity duration-150', on && 'border-primary-text bg-selected', hovered && hovered !== x.name && 'opacity-50')}>
      <div className="flex items-center gap-2">
        <span aria-hidden className="size-3 shrink-0 rounded-full" style={{ background: color }} />
        <Link to={x.status === 'Draft' ? '/planning/$planId' : '/trips/$tripId'} params={{ planId: x.plan, tripId: x.name }} className="font-mono font-semibold hover:underline">{x.name}</Link>
        <span className="ms-auto"><TripBadge status={x.status} /></span>
        <Button variant="ghost" size="icon" className="size-8" aria-pressed={on} aria-label={t('Show {0} on the map', x.name)} onClick={() => pick(on ? null : x.name)}><MapIcon /></Button>
      </div>
      <p className="mt-0.5 truncate text-sm text-muted">{x.vehicle}, {x.driverName}</p>
      <p className="text-sm">{x.plannedStart.slice(11, 16)} – {x.plannedEnd.slice(11, 16)}, {done ? t('{0} of {1} stops done', done, x.stops.length) : tn('{0} stop', '{0} stops', x.stops.length)}, {tn('{0} job', '{0} jobs', x.jobs)}</p>
      {x.status === 'Dispatched' && <p className="truncate text-sm text-primary-text">{nextStop(x)}</p>}
      <div className="mt-2 grid grid-cols-2 gap-3">
        <UtilizationBar label={t('Volume')} load={x.totalCbm} capacity={x.capacityCbm} format={(n) => `${n.toFixed(1)} m³`} />
        <UtilizationBar label={t('Weight')} load={x.totalWeightKg} capacity={x.payloadKg} format={(n) => `${(n / 1000).toFixed(1)} t`} />
      </div>
    </article>
  )
}
