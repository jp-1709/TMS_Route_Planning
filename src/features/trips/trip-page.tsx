import { useQuery } from '@tanstack/react-query'
import { Link } from '@tanstack/react-router'
import { Ban, Check, ChevronDown, FileSignature, MoreHorizontal, Printer, RotateCcw, TriangleAlert, X } from 'lucide-react'
import { lazy, Suspense, useState, type ReactNode } from 'react'
import { CargoChip } from '@/components/data/chips'
import { ErrorState, Skeleton } from '@/components/data/states'
import { UtilizationBar } from '@/components/data/utilization-bar'
import { Page } from '@/components/shell/page'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/form'
import { Menu, MenuItem, MenuSeparator } from '@/components/ui/overlay'
import type { LoadStop } from '@/domain/trip'
import { durationText, isLate, overrun } from '@/domain/trip'
import { settingsQuery } from '@/features/masters/queries'
import { t, tn } from '@/i18n'
import { cn } from '@/lib/cn'
import { fmtCbm, fmtDate, fmtDateTime, fmtInt } from '@/lib/format'
import { toast } from '@/lib/toast'
import { minutesBetween } from '@/lib/time'
import { api } from '@/services/api'
import { errorMessage } from '@/services/errors'
import type { TripModel, TripStopModel } from '@/services/models'
import ChangeForm from './change-form'
import { CancelForm, CloseForm, DispatchForm, StopForm } from './forms'
import { tripQuery, useLoadCheck, useTripStep } from './queries'
import { Late, TripBadge } from './trip-status'

const TripSheet = lazy(() => import('./trip-sheet'))
export type TripTab = 'loading' | 'stops' | 'history'
const TABS: [TripTab, string][] = [['loading', 'Load list'], ['stops', 'Stops'], ['history', 'History']]
const time = (wall?: string) => wall?.slice(11, 16) ?? '–'

export function TripPage({ id, tab, onTab }: { id: string; tab?: TripTab; onTab: (t?: TripTab) => void }) {
  const { data, error, refetch } = useQuery(tripQuery(id))
  if (error && !data) return <Page title={t('Trip')}><ErrorState error={error} onRetry={() => void refetch()} /></Page>
  if (!data) return <Page title={id}><div className="grid gap-3 px-4"><Skeleton className="h-24 rounded-lg!" /><Skeleton className="h-80 rounded-lg!" /></div></Page>
  return <Trip trip={data} tab={tab ?? (data.status === 'Planned' || data.status === 'Loading' ? 'loading' : 'stops')} onTab={onTab} />
}

type FormName = 'dispatch' | 'close' | 'cancel' | 'sheet' | 'change'
function Trip({ trip, tab, onTab }: { trip: TripModel; tab: TripTab; onTab: (t?: TripTab) => void }) {
  const [form, setForm] = useState<FormName | null>(null)
  const [stop, setStop] = useState<string | null>(null)
  const threshold = useQuery(settingsQuery).data?.lateThresholdMinutes ?? Infinity
  const begin = useTripStep(trip.name, (ref) => api.trips.startLoading(ref), () => onTab('loading'))
  const halt = useTripStep(trip.name, (ref) => api.trips.stopLoading(ref), () => toast.success(t('Loading stopped')))
  const { status } = trip
  const lines = trip.load.reduce((n, s) => n + s.keys.length, 0)
  const done = trip.stops.filter((s) => s.outcome).length
  const late = trip.actualStart && trip.actualEnd ? overrun({ planned_start: trip.plannedStart, planned_end: trip.plannedEnd }, trip.actualStart, trip.actualEnd) : null
  const failure = begin.error ?? halt.error
  const main =
    status === 'Planned' ? <Button variant="primary" disabled={begin.isPending} onClick={() => begin.mutate(undefined)}>{t('Start loading')}</Button>
      : status === 'Loading' ? <Button variant="accent" onClick={() => setForm('dispatch')}>{t('Dispatch')}</Button>
        : status === 'Dispatched' ? <Button variant={done === trip.stops.length ? 'accent' : 'primary'} onClick={() => (done === trip.stops.length ? setForm('close') : setStop(trip.stops.find((s) => !s.outcome)!.outlet))}>{done === trip.stops.length ? t('Close trip') : t('Record next stop')}</Button>
          : null
  const closeForm = () => setForm(null)
  const chosen = trip.stops.find((s) => s.outlet === stop)
  const fact = (label: string, value: ReactNode) => <div className="min-w-0"><dt className="text-xs text-muted">{label}</dt><dd className="font-medium">{value}</dd></div>
  const progress = tab === 'loading' && status !== 'Planned' ? [trip.loaded.length, lines, t('{0} of {1} lines loaded', trip.loaded.length, lines)] as const : [done, trip.stops.length, t('{0} of {1} stops done', done, trip.stops.length)] as const
  return (
    <main id="main" className="flex min-h-0 min-w-0 flex-1 flex-col">
      <div className="min-h-0 flex-1 overflow-y-auto">
        <header className="flex flex-wrap items-start gap-x-4 gap-y-2 px-4 pt-3 pb-3">
          <div className="me-auto min-w-0">
            <p className="text-sm text-muted"><Link to="/trips" search={{ date: trip.movementDate }} className="hover:underline">{t('Trips')}</Link> / {trip.plan.name ? <Link to="/planning/$planId" params={{ planId: trip.plan.name }} className="font-mono hover:underline">{trip.plan.planName}</Link> : t('No route plan')}</p>
            <h1 className="flex flex-wrap items-center gap-3 text-xl font-semibold"><span className="font-mono">{trip.name}</span><TripBadge status={status} />{late !== null && isLate(late, threshold) && <Late minutes={late} />}</h1>
          </div>
          <Button onClick={() => setForm('sheet')}><Printer /> {t('Trip sheet')}</Button>
          {(status === 'Planned' || status === 'Loading') && (
            <Menu trigger={<Button>{t('More')} <MoreHorizontal /></Button>}>
              {status === 'Loading' && <><MenuItem onSelect={() => halt.mutate(undefined)}><RotateCcw /> {t('Stop loading, back to Planned')}</MenuItem><MenuSeparator /></>}
              <MenuItem danger onSelect={() => setForm('cancel')}><Ban /> {t('Cancel trip…')}</MenuItem>
            </Menu>
          )}
          {status === 'Dispatched' && import.meta.env.VITE_API_MODE === 'live' && <Button onClick={() => setForm('change')}>{t('Change trip')}</Button>}
          <span className="max-sm:hidden">{main}</span>
        </header>
        {failure && <p role="alert" className="mx-4 mb-3 rounded-md bg-danger-bg px-3 py-2 text-danger">{errorMessage(failure)}</p>}
        {trip.cancelReason && <p role="status" className="mx-4 mb-3 rounded-md border px-3 py-2">{t('Cancelled: {0}', trip.cancelReason)}</p>}
        <section aria-label={t('Trip details')} className="mx-4 grid gap-4 rounded-lg border bg-surface p-4 lg:grid-cols-[1fr_22rem]">
          <dl className="grid grid-cols-2 gap-x-6 gap-y-3 text-sm sm:grid-cols-4">
            {fact(t('Movement date'), fmtDate(trip.movementDate))}
            {fact(t('Vehicle'), <><span className="font-mono">{trip.vehicle}</span> <span className="font-normal text-muted">{trip.truck.vehicleType}</span></>)}
            {fact(t('Driver'), <>{trip.driver.driverName} {trip.driver.employeeId ? <span className="font-mono font-normal text-muted">{trip.driver.employeeId}</span> : <span className="font-normal text-warning">{t('No employee ID')}</span>}</>)}
            {fact(t('Phone'), trip.driver.phone ? <a href={`tel:${trip.driver.phone.replace(/\s/g, '')}`} className="hover:underline">{trip.driver.phone}</a> : '–')}
            {fact(t('Start'), <Pair actual={trip.actualStart} planned={trip.plannedStart} />)}
            {fact(t('End'), <Pair actual={trip.actualEnd} planned={trip.plannedEnd} />)}
            {fact(t('Duration'), <Pair actual={trip.actualStart && trip.actualEnd ? durationText(minutesBetween(trip.actualStart, trip.actualEnd)) : undefined} planned={durationText(minutesBetween(trip.plannedStart, trip.plannedEnd))} />)}
            {fact(t('Distance'), <Pair actual={trip.actualDistanceKm === undefined ? undefined : `${fmtInt(trip.actualDistanceKm)} km`} planned={`${fmtInt(Math.round(trip.plannedDistanceKm))} km`} />)}
            {trip.startOdometer !== undefined && fact(t('Odometer'), `${fmtInt(trip.startOdometer)} – ${trip.endOdometer === undefined ? '…' : fmtInt(trip.endOdometer)}`)}
            {trip.delayReason && fact(t('Delay reason'), <>{t(trip.delayReason)}{trip.delayNote && <span className="font-normal text-muted">, {trip.delayNote}</span>}</>)}
          </dl>
          <div className="grid gap-3">
            <UtilizationBar label={t('Volume')} load={trip.totalCbm} capacity={trip.truck.cbm} format={(n) => `${fmtCbm(n)} m³`} />
            <UtilizationBar label={t('Weight')} load={trip.totalWeightKg} capacity={trip.truck.payloadT * 1000} format={(n) => `${fmtInt(Math.ceil(n))} kg`} />
            {trip.overrideReason && <p className="flex gap-1.5 text-sm"><FileSignature aria-hidden className="mt-0.5 size-4 shrink-0 text-warning" />{t('Overload allowed by {0}: {1}', trip.overrideBy ?? '', trip.overrideReason)}</p>}
          </div>
        </section>
        <div role="tablist" aria-label={t('Trip')} className="mx-4 mt-4 flex gap-1 border-b">
          {TABS.map(([key, label]) => (
            <button key={key} id={`tab-${key}`} type="button" role="tab" aria-selected={tab === key} aria-controls="trip-panel" tabIndex={tab === key ? 0 : -1} onClick={() => onTab(key)}
              onKeyDown={(e) => {
                const by = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0
                if (!by) return
                const next = TABS[(TABS.findIndex(([k]) => k === key) + by + TABS.length) % TABS.length]![0]
                onTab(next)
                document.getElementById(`tab-${next}`)?.focus()
              }}
              className="-mb-px h-10 border-b-2 border-transparent px-3 text-sm font-medium text-muted hover:text-text aria-selected:border-primary-text aria-selected:text-text pointer-coarse:h-11">{t(label)}</button>
          ))}
        </div>
        <div id="trip-panel" role="tabpanel" aria-labelledby={`tab-${tab}`} className="p-4">
          {tab !== 'history' && <div className="mb-3 max-w-3xl"><p aria-live="polite" className="mb-1 text-sm">{progress[2]}</p><div aria-hidden className="h-2 overflow-hidden rounded-full bg-track"><div className="h-full bg-(--util-good) transition-[width]" style={{ width: `${progress[1] ? (progress[0] / progress[1]) * 100 : 0}%` }} /></div></div>}
          {tab === 'loading' ? <LoadTab trip={trip} /> : tab === 'stops' ? <StopsTab trip={trip} onRecord={setStop} /> : <HistoryTab trip={trip} />}
        </div>
      </div>
      {main && <footer className="grid border-t bg-surface p-3 sm:hidden [&_button]:h-12">{main}</footer>}
      {form === 'change' && <ChangeForm trip={trip} onClose={closeForm} />}
      {form === 'dispatch' && <DispatchForm trip={trip} onClose={closeForm} />}
      {form === 'close' && <CloseForm trip={trip} onClose={closeForm} />}
      {form === 'cancel' && <CancelForm trip={trip} onClose={closeForm} />}
      {form === 'sheet' && <Suspense><TripSheet trip={trip} onClose={closeForm} /></Suspense>}
      {chosen && <StopForm key={chosen.outlet} trip={trip} stop={chosen} onClose={() => setStop(null)} />}
    </main>
  )
}

const Pair = ({ actual, planned }: { actual?: string; planned: string }) => {
  const show = (v: string) => (/^\d{4}-/.test(v) ? time(v) : v)
  return actual ? <>{show(actual)} <span className="font-normal text-muted">{t('(plan {0})', show(planned))}</span></> : <>{show(planned)} <span className="font-normal text-muted">{t('planned')}</span></>
}

function LoadTab({ trip }: { trip: TripModel }) {
  const send = useLoadCheck(trip.name)
  // Kept here as well, because a checkbox has to change in the same moment as the tap.
  const [server, setServer] = useState(trip.loaded)
  const [marks, setMarks] = useState(trip.loaded)
  if (server !== trip.loaded) {
    setServer(trip.loaded)
    setMarks(trip.loaded)
  }
  const loaded = new Set(marks)
  const mark = (keys: string[], on: boolean) => {
    setMarks((l) => (on ? [...new Set([...l, ...keys])] : l.filter((k) => !keys.includes(k))))
    send(keys, on)
  }
  const isDone = (s: LoadStop) => s.keys.every((k) => loaded.has(k))
  const active = trip.status === 'Loading'
  // One stop is open at a time. By default it is the next one to load.
  const [picked, setPicked] = useState<string | null>()
  const open = picked === undefined ? (active ? trip.load.find((s) => !isDone(s))?.outlet : trip.load[0]?.outlet) : picked
  return (
    <div className="max-w-3xl">
      <p className="mb-3 text-sm text-muted">{trip.status === 'Planned' ? t('Press Start loading to check off the lines. The last stop is loaded first.') : t('The last stop is loaded first, so that the first stop is at the door.')}</p>
      <ol className="grid gap-2.5">
        {trip.load.map((s) => {
          const left = s.keys.filter((k) => !loaded.has(k)).length
          const expanded = open === s.outlet
          return (
            <li key={s.outlet} className="overflow-hidden rounded-lg border bg-surface">
              <h2>
                <button type="button" aria-expanded={expanded} onClick={() => setPicked(expanded ? null : s.outlet)} className="flex min-h-12 w-full items-center gap-3 px-3 py-2 text-start">
                  <span className={cn('grid size-7 shrink-0 place-items-center rounded-full border text-sm font-semibold', !left && 'border-success text-success')}>{left ? s.stop : <Check aria-hidden className="size-4" />}</span>
                  <span className="min-w-0 flex-1"><span className="block truncate font-medium">{s.name}</span><span className="block text-xs text-muted">{t('Stop {0}', s.stop)}, {left ? tn('{0} line to load', '{0} lines to load', left) : t('all loaded')}</span></span>
                  <ChevronDown aria-hidden className={cn('size-4 text-muted transition-transform', expanded && 'rotate-180')} />
                </button>
              </h2>
              {expanded && (
                <div className="border-t">
                  {active && <div className="flex justify-end px-3 pt-2.5"><Button size="sm" onClick={() => { mark(left ? s.keys.filter((k) => !loaded.has(k)) : s.keys, left > 0); if (left) setPicked(undefined) }}>{left ? t('Check all of this stop') : t('Clear this stop')}</Button></div>}
                  {s.groups.map((g) => (
                    <section key={g.cargo} aria-label={t(g.cargo)} className="px-3 py-2.5">
                      <CargoChip type={g.cargo} />
                      <ul className="mt-1.5 divide-y">
                        {g.lines.map((l) => (
                          <li key={l.key}>
                            <label className={cn('flex min-h-11 items-center gap-3 py-1.5 text-sm', loaded.has(l.key) && 'text-muted')}>
                              <Checkbox className="size-5 bg-[length:15px]" disabled={!active} checked={loaded.has(l.key)} onChange={(e) => { if (picked === undefined) setPicked(s.outlet); mark([l.key], e.target.checked) }} />
                              <span className="min-w-0 flex-1"><span className="font-mono text-xs">{l.code}</span><span className="block truncate">{l.description}</span></span>
                              <span className="font-semibold">{fmtInt(l.qty)}</span>
                            </label>
                          </li>
                        ))}
                      </ul>
                    </section>
                  ))}
                </div>
              )}
            </li>
          )
        })}
      </ol>
    </div>
  )
}

const RESULT = { Delivered: [Check, 'text-success'], Partial: [TriangleAlert, 'text-warning'], Failed: [X, 'text-danger'] } as const
function StopsTab({ trip, onRecord }: { trip: TripModel; onRecord: (outlet: string) => void }) {
  const active = trip.status === 'Dispatched'
  return (
    <ol className="grid max-w-3xl gap-2.5">
      {trip.stops.map((s) => <Stop key={s.outlet} s={s} active={active} onRecord={onRecord} />)}
      {trip.status !== 'Completed' && !active && <p className="text-sm text-muted">{t('Results can be recorded after the trip is dispatched.')}</p>}
    </ol>
  )
}
function Stop({ s, active, onRecord }: { s: TripStopModel; active: boolean; onRecord: (outlet: string) => void }) {
  const [Icon, tone] = s.outcome ? RESULT[s.outcome] : [null, '']
  return (
    <li className="flex flex-wrap items-center gap-x-4 gap-y-2 rounded-lg border bg-surface p-3">
      <span className="grid size-7 shrink-0 place-items-center rounded-full border text-sm font-semibold">{s.idx}</span>
      <div className="min-w-44 flex-1">
        <p className="font-medium">{s.outletName}</p>
        <p className="text-sm text-muted">{tn('{0} order', '{0} orders', s.orders.length)}, {t('planned {0} – {1}', time(s.plannedArrival), time(s.plannedDeparture))}{s.actualArrival && <span className="text-text">, {t('actual {0} – {1}', time(s.actualArrival), time(s.actualDeparture))}</span>}</p>
        {s.note && <p className="text-sm">{s.note}</p>}
      </div>
      {Icon && <span className={cn('inline-flex items-center gap-1.5 text-sm font-medium', tone)}><Icon aria-hidden className="size-4" />{t(s.outcome!)}, {t('{0} of {1}', fmtInt(s.deliveredQty ?? 0), fmtInt(s.qty))}</span>}
      {active && <Button aria-label={s.outcome ? t('Correct {0}', s.outletName) : t('Record {0}', s.outletName)} onClick={() => onRecord(s.outlet)}>{s.outcome ? t('Correct') : t('Record')}</Button>}
    </li>
  )
}

function HistoryTab({ trip }: { trip: TripModel }) {
  if (!trip.activity.length) return <p className="text-muted">{t('Nothing was recorded yet.')}</p>
  return <ol className="grid max-w-3xl gap-3">{trip.activity.map((a, i) => <li key={i} className="border-s-2 border-line-strong ps-3"><p>{t(a.text, ...(a.params ?? []))}</p><p className="text-xs text-muted">{fmtDateTime(a.at)}, {a.by}</p></li>)}</ol>
}
