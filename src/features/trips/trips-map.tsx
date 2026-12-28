import { Link } from '@tanstack/react-router'
import { useVirtualizer } from '@tanstack/react-virtual'
import { useMemo, useRef, useState, type ReactNode } from 'react'
import { ErrorState, Skeleton } from '@/components/data/states'
import { routeColor } from '@/components/map/route-colors'
import { FloatingPanel } from '@/components/shell/floating-panel'
import { MapScreen, useMapPanels } from '@/components/shell/map-screen'
import { Button } from '@/components/ui/button'
import { SearchInput } from '@/components/ui/form'
import { t, tn } from '@/i18n'
import { cn } from '@/lib/cn'
import { fmtDate, fmtInt, fmtPct } from '@/lib/format'
import { minutesBetween } from '@/lib/time'
import type { DayModel } from '@/services/models'
import { DateStep, DayMap, OnTheRoad, TripList, useDay, useDayFocus, type DayFocus } from '../day/day-map'

type Kind = 'late' | 'open' | 'done' | 'problem'
const KINDS: Record<Kind, [label: string, stripe: string]> = {
  late: ['Late', 'var(--util-near)'], open: ['To deliver', 'var(--series-1)'], done: ['Delivered', 'var(--util-good)'], problem: ['Partial or failed', 'var(--util-over)'],
}

/** The day on the map: trips on the left, every delivery with its state on the right. */
export function TripsMap({ date, threshold, views, onDate }: { date: string; threshold: number; views: ReactNode; onDate: (d: string) => void }) {
  const { data, error, refetch, isFetching, isPlaceholderData } = useDay(date)
  const panels = useMapPanels(64)
  const wide = panels.floating
  const focus = useDayFocus()
  const stops = useMemo(() => (data ? deliveries(data, threshold) : []), [data, threshold])
  const k = data?.kpi
  const facts: [string, string][] = k ? [
    [t('Trips'), fmtInt(k.trips)], [t('Stops done'), t('{0} of {1}', stops.filter((s) => s.kind === 'done' || s.kind === 'problem').length, stops.length)], [t('Late stops'), fmtInt(stops.filter((s) => s.kind === 'late').length)],
    [t('Avg volume'), k.trips ? fmtPct(k.avgVolumeUtilization) : '–'], [t('Avg weight'), k.trips ? fmtPct(k.avgWeightUtilization) : '–'], [t('Distance (est.)'), `${fmtInt(Math.round(k.distanceKm))} km`],
  ] : []
  return (
    <MapScreen
      panels={panels} resetKey={date}
      title={<div className="min-w-0"><h1 className="truncate font-semibold">{t('Trips')}</h1><p className="flex items-center gap-2 truncate text-xs text-muted">{date && fmtDate(date)} <OnTheRoad data={data} busy={isFetching} /></p></div>}
      actions={<>{views}<DateStep date={date} onDate={(d) => { focus.pick(null); onDate(d) }} /></>}
      map={data && <DayMap data={data} focus={focus} insets={panels.insets} />}
      dock={
        <dl aria-label={t('Key figures of the day')} tabIndex={0} className={cn('pointer-events-auto flex shrink-0 justify-between gap-6 overflow-x-auto px-4 py-2', wide ? 'map-panel' : 'rounded-lg border bg-surface')}>
          {k ? facts.map(([label, value]) => <div key={label} className="shrink-0"><dt className="text-xs whitespace-nowrap text-muted">{label}</dt><dd className="font-semibold whitespace-nowrap">{value}</dd></div>) : <div className="w-full"><dt className="sr-only">{t('Loading')}</dt><dd><Skeleton className="h-9 w-full" /></dd></div>}
        </dl>
      }
    >
      {error && !data ? <div className="map-panel pointer-events-auto"><ErrorState error={error} onRetry={() => void refetch()} /></div> : (
        <div className={cn('flex min-h-0 gap-2', wide ? 'flex-1 justify-between' : 'flex-col')}>
          <FloatingPanel title={t('Trips ({0})', data?.trips.length ?? 0)} side="left" closed={wide && !panels.open.left} onToggle={wide ? () => panels.toggle('left') : undefined} className={cn(wide && 'max-h-full w-85 self-start')}>
            <TripList data={data} date={date} focus={focus} stale={isPlaceholderData} scrolls={wide} />
          </FloatingPanel>
          <FloatingPanel title={t('Deliveries ({0})', stops.length)} side="right" closed={wide && !panels.open.right} onToggle={wide ? () => panels.toggle('right') : undefined} className={cn(wide && 'max-h-full w-85 self-start')}>
            <Deliveries stops={stops} focus={focus} scrolls={wide} />
          </FloatingPanel>
        </div>
      )}
    </MapScreen>
  )
}

const ROW = 56
interface Delivery { id: string; trip: string; draft: boolean; color: string; vehicle: string; driver: string; outlet: string; at: string; kind: Kind }
function deliveries(data: DayModel, threshold: number): Delivery[] {
  const list = data.trips.flatMap((x, i) => x.stops.map((s, n): Delivery => ({
    id: `${x.name} ${n}`, trip: x.name, draft: x.status === 'Draft', color: routeColor(i), vehicle: x.vehicle, driver: x.driverName, outlet: s.outletName, at: s.actualArrival ?? s.plannedArrival,
    kind: s.outcome ? (s.outcome === 'Delivered' ? 'done' : 'problem') : minutesBetween(s.plannedArrival, data.now) > threshold ? 'late' : 'open',
  })))
  return list.sort((a, b) => (a.at < b.at ? -1 : 1))
}

function Deliveries({ stops, focus, scrolls }: { stops: Delivery[]; focus: DayFocus; scrolls: boolean }) {
  const [text, setText] = useState('')
  const [only, setOnly] = useState<Kind | null>(null)
  const counts = Map.groupBy(stops, (s) => s.kind)
  const kind = only && counts.has(only) ? only : null
  const needle = text.trim().toLowerCase()
  const rows = stops.filter((s) => (!kind || s.kind === kind) && (!focus.picked || s.trip === focus.picked) && (!needle || `${s.outlet} ${s.trip} ${s.vehicle} ${s.driver}`.toLowerCase().includes(needle)))
  const scroll = useRef<HTMLDivElement>(null)
  const virtual = useVirtualizer({ count: rows.length, getScrollElement: () => scroll.current, estimateSize: () => ROW, overscan: 8, getItemKey: (i) => rows[i]!.id })
  if (!stops.length) return <p className="p-4 text-sm text-muted">{t('No deliveries on this day.')}</p>
  const chip = (value: Kind | null, label: string, n: number) => <Button key={label} size="sm" aria-pressed={kind === value} className={cn(kind === value && 'border-primary-text bg-selected hover:bg-selected')} onClick={() => setOnly(value)}>{label} {n}</Button>
  return (
    <>
      <div className="grid gap-2 border-b p-2.5">
        <SearchInput data-page-search label={t('Search outlet, trip or driver')} value={text} onValueChange={setText} />
        <div role="group" aria-label={t('State')} className="flex flex-wrap gap-1.5">
          {chip(null, t('All'), stops.length)}
          {(Object.keys(KINDS) as Kind[]).flatMap((k) => (counts.has(k) ? [chip(k, t(KINDS[k][0]), counts.get(k)!.length)] : []))}
        </div>
        {focus.picked && <p className="flex items-center justify-between text-xs"><span>{t('Only {0}', focus.picked)}</span><button type="button" className="underline" onClick={() => focus.pick(null)}>{t('Show all trips')}</button></p>}
      </div>
      <div role="region" aria-label={t('Deliveries of the day')} tabIndex={0} ref={scroll} className={cn('min-h-0 overflow-y-auto -outline-offset-2', !scrolls && 'max-h-96')}>
        <ul className="relative" style={{ height: virtual.getTotalSize() }}>
          {virtual.getVirtualItems().flatMap(({ key, index, start }) => (rows[index] ? [{ s: rows[index], key, start }] : [])).map(({ s, key, start }) => (
            <li key={key} style={{ borderInlineStartColor: KINDS[s.kind][1], transform: `translateY(${start}px)`, height: ROW }} className="absolute inset-x-0 top-0 border-s-4 border-b px-3 py-2 hover:bg-hover" onPointerEnter={() => focus.hover(s.trip)} onPointerLeave={() => focus.hover(null)}>
              <span className="flex items-baseline justify-between gap-2"><span className="truncate font-medium">{s.outlet}</span><span className="shrink-0 text-sm">{s.at.slice(11, 16)}</span></span>
              <span className="flex items-center gap-1.5 text-xs text-muted"><span aria-hidden className="size-2 shrink-0 rounded-full" style={{ background: s.color }} />{s.draft ? <span className="font-mono">{s.trip}</span> : <Link to="/trips/$tripId" params={{ tripId: s.trip }} search={{ tab: 'stops' }} className="font-mono hover:underline">{s.trip}</Link>}<span className="truncate">{s.vehicle}, {s.driver}</span><span className="ms-auto shrink-0 text-text">{t(KINDS[s.kind][0])}</span></span>
            </li>
          ))}
        </ul>
        <p role="status" className={cn('p-3 text-sm text-muted', rows.length && 'sr-only')}>{rows.length ? tn('{0} delivery', '{0} deliveries', rows.length) : t('Nothing matches.')}</p>
      </div>
    </>
  )
}
