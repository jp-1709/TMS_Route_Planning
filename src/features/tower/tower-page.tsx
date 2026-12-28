import { Link, useNavigate, type LinkProps } from '@tanstack/react-router'
import { useQuery } from '@tanstack/react-query'
import { ChevronRight, CircleCheck, Plus } from 'lucide-react'
import { ErrorState, Skeleton } from '@/components/data/states'
import { useSession } from '@/components/shell/app-shell'
import { AttentionLink } from '@/components/shell/attention'
import { FloatingPanel } from '@/components/shell/floating-panel'
import { MapScreen, useMapPanels, ViewSwitch } from '@/components/shell/map-screen'
import { Button } from '@/components/ui/button'
import { t, tn } from '@/i18n'
import { cn } from '@/lib/cn'
import { fmtDate, fmtInt, fmtPct } from '@/lib/format'
import { addDays } from '@/lib/time'
import { api } from '@/services/api'
import type { DayModel } from '@/services/models'
import { keys } from '@/services/queryKeys'
import { DateStep, DayMap, OnTheRoad, TripList, useDay, useDayFocus } from '../day/day-map'

export function TowerPage({ date: chosen }: { date?: string }) {
  const navigate = useNavigate()
  const { data: session } = useSession()
  const tomorrow = session ? addDays(session.today, 1) : ''
  const date = chosen ?? tomorrow
  const { data, error, refetch, isFetching, isPlaceholderData: stale } = useDay(date)
  const panels = useMapPanels(108)
  const wide = panels.floating
  const focus = useDayFocus()
  const go = (d: string) => {
    focus.pick(null)
    void navigate({ to: '/', search: d === tomorrow ? {} : { date: d }, replace: true })
  }
  const day = date === session?.today ? 'today' : date === tomorrow ? 'tomorrow' : 'other'
  return (
    <MapScreen
      panels={panels} resetKey={date}
      title={
        <div className="min-w-0">
          <h1 className="truncate font-semibold">{t('Control Tower')}</h1>
          <p className="flex items-center gap-2 truncate text-xs text-muted">{date && fmtDate(date)} <OnTheRoad data={data} busy={isFetching} /></p>
        </div>
      }
      actions={
        <>
          <ViewSwitch views={[['today', t('Today, live')], ['tomorrow', t('Tomorrow')]]} value={day} onChange={(v) => session && go(v === 'today' ? session.today : tomorrow)} />
          <DateStep date={date} onDate={go} />
          <Button asChild variant="primary"><Link to="/planning/new"><Plus /> {t('New plan')}</Link></Button>
        </>
      }
      map={data && <DayMap data={data} focus={focus} insets={panels.insets} />}
      dock={
        <div className={cn('pointer-events-auto shrink-0 overflow-hidden', wide ? 'map-panel' : 'rounded-lg border bg-surface')}>
          <Workflow data={data} date={date} stale={stale} />
          <Figures data={data} stale={stale} date={date} />
        </div>
      }
    >
      {error && !data ? <div className="map-panel pointer-events-auto"><ErrorState error={error} onRetry={() => void refetch()} /></div> : (
        <div className={cn('flex min-h-0 gap-2', wide ? 'flex-1 justify-between' : 'flex-col')}>
          <FloatingPanel title={t('Trips ({0})', data?.trips.length ?? 0)} side="left" closed={wide && !panels.open.left} onToggle={wide ? () => panels.toggle('left') : undefined} className={cn(wide && 'max-h-full w-85 self-start')}>
            <TripList data={data} date={date} focus={focus} stale={stale} scrolls={wide} />
          </FloatingPanel>
          <Attention wide={wide} closed={!panels.open.right} onToggle={wide ? () => panels.toggle('right') : undefined} />
        </div>
      )}
    </MapScreen>
  )
}

/** How far the orders of the day have come. Every step opens the screen where the next one is done. */
function Workflow({ data, date, stale }: { data?: DayModel; date: string; stale: boolean }) {
  const f = data?.flow
  const day = { from: date, to: date }
  const steps: [string, number | undefined, LinkProps][] = [
    [t('Orders received'), f?.received, { to: '/orders', search: { tab: 'all', ...day } }],
    [t('Validated'), f?.validated, { to: '/orders', search: { tab: 'all', ...day } }],
    [t('Planned'), f?.planned, { to: '/planning' }],
    [t('Finalized'), f?.finalized, { to: '/planning' }],
    [t('Dispatched'), f?.dispatched, { to: '/trips', search: { date } }],
    [t('Closed'), f?.closed, { to: '/trips', search: { date } }],
  ]
  return (
    <nav aria-label={t('Orders of the day by step')} className={cn('shrink-0 overflow-x-auto border-b', stale && 'opacity-60')}>
      <ol className="flex min-w-max">
        {steps.map(([label, n, link], i) => {
          const share = f?.received ? (n ?? 0) / f.received : 0
          return (
            <li key={label} className="flex min-w-32 flex-1 items-center">
              <Link {...link} className="block flex-1 rounded-md px-3 py-1.5 -outline-offset-2 hover:bg-hover">
                <span className="flex items-baseline justify-between gap-2"><span className="text-xs whitespace-nowrap text-muted">{label}</span><span className="font-semibold">{n === undefined ? '…' : fmtInt(n)}</span></span>
                <span aria-hidden className="mt-0.5 block h-1 overflow-hidden rounded-full bg-track"><span className="block h-full bg-(--series-1)" style={{ width: `${share * 100}%` }} /></span>
              </Link>
              {i < steps.length - 1 && <ChevronRight aria-hidden className="size-4 shrink-0 text-muted rtl:rotate-180" />}
            </li>
          )
        })}
      </ol>
    </nav>
  )
}

function Attention({ wide, closed, onToggle }: { wide: boolean; closed: boolean; onToggle?: () => void }) {
  const { data, error, refetch } = useQuery({ queryKey: keys.attention, queryFn: api.workspace.attention })
  return (
    <FloatingPanel title={t('Needs attention ({0})', data?.length ?? 0)} side="right" closed={wide && closed} onToggle={onToggle} className={cn(wide && 'max-h-full w-85 self-start')}>
      <div role="region" aria-label={t('Topics on all dates')} tabIndex={0} className={cn('min-h-0 p-1.5 -outline-offset-2', wide && 'overflow-y-auto')}>
        {error && !data ? <ErrorState error={error} onRetry={() => void refetch()} /> : !data ? <div className="grid gap-2 p-1">{[0, 1, 2, 3].map((i) => <Skeleton key={i} className="h-9" />)}</div>
          : data.length ? <ul className="grid gap-0.5">{data.map((a) => <li key={a.kind + (a.ref ?? '')}><AttentionLink item={a} /></li>)}</ul>
            : <p className="flex items-center gap-2 p-2 text-muted"><CircleCheck aria-hidden className="size-4 text-success" /> {t('Nothing is waiting for you.')}</p>}
      </div>
    </FloatingPanel>
  )
}

function Figures({ data, date, stale }: { data?: DayModel; date: string; stale: boolean }) {
  const k = data?.kpi
  const facts: [string, string, string?][] = k ? [
    [t('Pending orders'), fmtInt(k.pendingOrders)], [t('Orders planned'), fmtInt(k.plannedOrders)], [t('Trips'), fmtInt(k.trips)],
    [t('Avg volume'), k.trips ? fmtPct(k.avgVolumeUtilization) : '–'], [t('Avg weight'), k.trips ? fmtPct(k.avgWeightUtilization) : '–'], [t('Stops'), fmtInt(k.stops)], [t('Distance (est.)'), `${fmtInt(Math.round(k.distanceKm))} km`],
    [t('On time'), k.onTimeRate === null ? '–' : fmtPct(k.onTimeRate), k.onTimeRate === null ? t('No trip closed yet') : tn('of {0} closed trip', 'of {0} closed trips', k.closedTrips)],
  ] : []
  return (
    <dl key={date} aria-label={t('Key figures of the day')} tabIndex={0} className={cn('grid shrink-0 grid-cols-2 gap-x-6 gap-y-2 px-3 py-2 md:flex md:justify-between md:overflow-x-auto', stale && 'opacity-60')}>
      {k ? facts.map(([label, value, note]) => (
        <div key={label} className="shrink-0"><dt className="text-xs whitespace-nowrap text-muted">{label}</dt><dd><span className="text-lg font-semibold whitespace-nowrap">{value}</span>{note && <span className="ms-1.5 text-xs whitespace-nowrap text-muted">{note}</span>}</dd></div>
      )) : <div className="col-span-full w-full"><dt className="sr-only">{t('Loading')}</dt><dd><Skeleton className="h-11 w-full" /></dd></div>}
    </dl>
  )
}
