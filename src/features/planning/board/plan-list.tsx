import { Box, ChevronDown, Truck as TruckIcon, User, X } from 'lucide-react'
import { lazy, Suspense, useEffect, useState, type ReactNode } from 'react'
import { CargoChips } from '@/components/data/chips'
import { Button } from '@/components/ui/button'
import { SearchInput } from '@/components/ui/form'
import { clockText, moveJobs, type LayoutTrip } from '@/domain/planning'
import { t } from '@/i18n'
import { cn } from '@/lib/cn'
import { fmtCbm, fmtDate, fmtInt } from '@/lib/format'
import { useTotals } from './dialogs'
import { colorOf, routeOf, truckOf, useBoard, useBoardSession } from './session'

const Load3D = lazy(() => import('./load-3d'))
const hours = (min: number) => `${Math.floor(min / 60)}h ${String(Math.round(min % 60)).padStart(2, '0')}m`
const Fact = ({ label, children }: { label: string; children: ReactNode }) => <div className="min-w-0"><dt className="text-xs whitespace-nowrap text-muted">{label}</dt><dd className="font-semibold">{children}</dd></div>

/** The plan as a list: its figures, then each trip with the truck, how full it is, its jobs and its stops. */
export function PlanList() {
  const board = useBoard((s) => s.board)
  const layout = useBoard((s) => s.layout)
  const x = useTotals()
  const [text, setText] = useState('')
  const needle = text.trim().toLowerCase()
  const match = (trip: LayoutTrip) => !needle || `${trip.name ?? ''} ${trip.vehicle} ${truckOf(board, trip.vehicle).driverName}`.toLowerCase().includes(needle)
    || trip.stops.some((s) => `${board.ctx.places.get(s.outlet)?.name} ${s.jobs.map((j) => `${j} ${board.ctx.jobs.get(j)?.reference}`).join(' ')}`.toLowerCase().includes(needle))
  const trips = layout.trips.filter(match)
  const of = (a: number, b: number) => `${fmtInt(a)} / ${fmtInt(b)}`
  return (
    <div data-scroller="trips" className="min-h-0 flex-1 overflow-y-auto p-2.5">
      <SearchInput data-page-search label={t('Search planned trips')} value={text} onValueChange={setText} />
      <dl className="mt-2.5 grid grid-cols-[repeat(auto-fill,minmax(8.5rem,1fr))] gap-3 rounded-lg border bg-surface p-3">
        <Fact label={t('Plan name')}><span className="font-mono">{board.name}</span></Fact>
        <Fact label={t('Movement date')}>{fmtDate(board.date)}</Fact>
        <Fact label={t('Estimated start')}>{x.start === null ? '–' : clockText(x.start)}</Fact>
        <Fact label={t('Trips')}>{fmtInt(x.trips)}</Fact>
        <Fact label={t('Jobs')}>{of(x.assigned.jobs, x.all.jobs)}</Fact>
        <Fact label={t('Items')}>{of(x.assigned.lines, x.all.lines)}</Fact>
        <Fact label={t('Item quantities')}>{of(x.assigned.qty, x.all.qty)}</Fact>
        <Fact label={t('Vehicles')}>{of(x.trips, board.trucks.length)}</Fact>
        <Fact label={t('Stops')}>{fmtInt(x.stops)}</Fact>
        <Fact label={t('Distance')}>{fmtInt(Math.round(x.km))} km</Fact>
        <Fact label={t('Travelling time')}>{hours(x.driving)}</Fact>
        <Fact label={t('Customers')}>{fmtInt(x.assigned.outlets)}</Fact>
      </dl>
      <ul className="mt-2.5 grid gap-2.5">
        {trips.map((trip, i) => <TripBlock key={trip.vehicle} trip={trip} number={layout.trips.indexOf(trip) + 1} initiallyOpen={i === 0} />)}
      </ul>
      {!trips.length && <p className="p-2 text-sm text-muted">{needle ? t('Not in this plan') : t('No trips yet.')}</p>}
    </div>
  )
}

/** A truck whose body fills up to the volume it carries. */
function TruckGauge({ share, color }: { share: number; color: string }) {
  const [width, setWidth] = useState(0)
  // Set after the first paint, so that the fill is seen to rise.
  useEffect(() => {
    const frame = requestAnimationFrame(() => setWidth(Math.min(1, share) * 118))
    return () => cancelAnimationFrame(frame)
  }, [share])
  return (
    <svg viewBox="0 0 170 80" className="h-20 w-42 shrink-0" role="img" aria-label={t('{0}% of the volume used', Math.round(share * 100))}>
      <rect x="4" y="8" width="122" height="48" rx="3" fill="none" stroke="currentColor" strokeWidth="2" />
      <rect x="6" y="10" height="44" fill={share > 1 ? '#dc2626' : color} style={{ width, transition: 'width 900ms cubic-bezier(.2,.7,.3,1)' }} />
      <path d="M130 24h20l14 17v19h-34z" fill="none" stroke="currentColor" strokeWidth="2" />
      <path d="M135 29h13l9 11h-22z" fill="currentColor" opacity=".25" />
      <path d="M4 60h160" stroke="currentColor" strokeWidth="2" />
      {[24, 46, 146].map((cx) => <g key={cx}><circle cx={cx} cy="67" r="9" fill="currentColor" /><circle cx={cx} cy="67" r="3.5" className="fill-surface" /></g>)}
      <text x="65" y="37" textAnchor="middle" fontSize="15" fontWeight="700" fill="currentColor" style={{ paintOrder: 'stroke' }} strokeWidth="4" className="stroke-surface">{(share * 100).toFixed(1)} %</text>
    </svg>
  )
}

function TripBlock({ trip, number, initiallyOpen }: { trip: LayoutTrip; number: number; initiallyOpen: boolean }) {
  const session = useBoardSession()
  const board = useBoard((s) => s.board)
  const [open, setOpen] = useState(initiallyOpen)
  const [tab, setTab] = useState<'jobs' | 'stops'>('jobs')
  const [load, setLoad] = useState(false)
  const truck = truckOf(board, trip.vehicle)
  const route = routeOf(board.ctx, truck, trip)
  const color = colorOf(board.trucks, trip.vehicle)
  const draft = board.status === 'Draft'
  const jobs = route.stops.flatMap((s) => s.jobs.map((id) => board.ctx.jobs.get(id)!).filter(Boolean))
  const cargo = [...new Set(jobs.flatMap((j) => j.cargo))]
  const regions = [...new Set(route.stops.map((s) => board.ctx.places.get(s.outlet)?.region).filter(Boolean))]
  const percent = (n: number) => `${(n * 100).toFixed(1)} %`
  const name = trip.name ?? t('Trip {0}', number)
  const th = 'px-2 py-1.5 text-start font-medium whitespace-nowrap'
  const td = 'px-2 py-1.5 align-top'
  return (
    <li id={`trip-${trip.vehicle}`} className="overflow-hidden rounded-lg border bg-surface">
      <h2>
        <button type="button" aria-expanded={open} onClick={() => setOpen(!open)} className="flex w-full flex-wrap items-center gap-x-5 gap-y-1 border-s-8 px-3 py-2 text-start text-sm" style={{ borderColor: color, background: `color-mix(in srgb, ${color} 14%, transparent)` }}>
          <span className="grid size-7 shrink-0 place-items-center rounded-full text-sm font-bold text-white" style={{ background: color }}>{number}</span>
          <span className="font-mono font-semibold">{name}</span>
          <span>{truck.type}</span>
          <span className="inline-flex items-center gap-1 font-mono"><TruckIcon aria-hidden className="size-4" />{trip.vehicle}</span>
          <span className="inline-flex items-center gap-1"><User aria-hidden className="size-4" />{truck.driverName}</span>
          <span className="text-muted">{t('Volume {0}', percent(route.volume))}</span>
          <span className="text-muted">{t('Weight {0}', percent(route.weight))}</span>
          <span className="text-muted">{t('Jobs')} {route.jobs}</span>
          <span className="text-muted">{t('Stops')} {route.stops.length}</span>
          <ChevronDown aria-hidden className={cn('ms-auto size-4 transition-transform', open && 'rotate-180')} />
        </button>
      </h2>
      {open && (
        <div className="p-3">
          <div className="flex flex-wrap items-center gap-x-8 gap-y-3">
            <TruckGauge share={route.volume} color={color} />
            <dl className="contents text-sm">
              <Fact label={t('Volume utilization')}>{fmtCbm(route.cbm)} / {fmtCbm(truck.cbm)} m³</Fact>
              <Fact label={t('Weight utilization')}>{(route.kg / 1000).toFixed(2)} / {truck.kg / 1000} t</Fact>
              <Fact label={t('Distance')}>{route.km.toFixed(2)} km</Fact>
              <Fact label={t('Travelling time')}>{hours(route.end - route.start)}</Fact>
            </dl>
            <Button variant="accent" className="ms-auto" disabled={!route.stops.length} onClick={() => setLoad(true)}><Box aria-hidden className="size-4" /> {t('3D load plan')}</Button>
          </div>
          <dl className="mt-3 grid grid-cols-[repeat(auto-fill,minmax(11rem,1fr))] gap-3 rounded-md bg-track p-3 text-sm">
            <Fact label={t('Estimated start')}>{fmtDate(board.date)} {clockText(route.start)}</Fact>
            <Fact label={t('Estimated end')}>{clockText(route.end)}</Fact>
            <Fact label={t('Permits')}>{truck.permits.join(', ') || '–'}</Fact>
            <Fact label={t('Regions')}>{regions.join(', ') || '–'}</Fact>
            <Fact label={t('Cargo type')}>{cargo.length ? <CargoChips types={cargo} max={4} /> : '–'}</Fact>
          </dl>
          <div role="group" aria-label={t('Show')} className="mt-3 flex gap-1 border-b">
            {([['jobs', t('Plan jobs ({0})', jobs.length)], ['stops', t('Plan stops ({0})', route.stops.length)]] as const).map(([key, label]) => (
              <button key={key} type="button" aria-pressed={tab === key} onClick={() => setTab(key)} className="-mb-px border-b-2 border-transparent px-3 py-2 text-sm font-medium text-muted aria-pressed:border-primary-text aria-pressed:text-text">{label}</button>
            ))}
            <span className="ms-auto self-center text-sm text-muted">{t('Items ({0})', fmtInt(route.lines))}</span>
          </div>
          <div className="overflow-x-auto" tabIndex={0} role="region" aria-label={t('Stops of {0}', name)}>
            <table className="w-full text-sm">
              {tab === 'jobs' ? (
                <>
                  <thead className="bg-track text-xs"><tr>{[t('Job no'), t('Reference'), t('Status'), t('Customer'), t('Cargo types'), t('Items'), t('Qty'), t('Volume'), t('Weight'), t('Source'), ''].map((h, i) => <th key={i} className={th}>{h}</th>)}</tr></thead>
                  <tbody className="divide-y">
                    {jobs.map((j) => (
                      <tr key={j.id}>
                        <td className={cn(td, 'font-mono text-xs whitespace-nowrap')}>{j.id}</td>
                        <td className={td}>{j.reference}</td>
                        <td className={cn(td, 'whitespace-nowrap')}>{draft ? t('Planned') : t('Trip created')}</td>
                        <td className={td}>{board.ctx.places.get(j.outlet)?.name ?? j.outlet}</td>
                        <td className={td}><CargoChips types={j.cargo} max={3} /></td>
                        <td className={td}>{j.lines}</td>
                        <td className={td}>{fmtInt(j.qty)}</td>
                        <td className={cn(td, 'whitespace-nowrap')}>{fmtCbm(j.cbm)} m³</td>
                        <td className={cn(td, 'whitespace-nowrap')}>{(j.kg / 1000).toFixed(3)} t</td>
                        <td className={td}>{board.warehouse}</td>
                        <td className={td}>{draft && <Button size="icon" variant="ghost" className="size-7" aria-label={t('Take {0} off the trip', j.id)} onClick={() => session.edit((l, ctx) => moveJobs(ctx, l, [j.id], null))}><X aria-hidden className="size-4" /></Button>}</td>
                      </tr>
                    ))}
                  </tbody>
                </>
              ) : (
                <>
                  <thead className="bg-track text-xs"><tr>{[t('Seq'), t('Type'), t('Address'), t('Jobs'), t('Weight'), t('Processing time'), t('Arrival'), t('Departure')].map((h) => <th key={h} className={th}>{h}</th>)}</tr></thead>
                  <tbody className="divide-y">
                    {route.stops.map((s, i) => (
                      <tr key={s.outlet}>
                        <td className={td}>{i + 1}</td>
                        <td className={td}>{t('Delivery')}</td>
                        <td className={td}>{s.name}</td>
                        <td className={td}>{s.jobs.length}</td>
                        <td className={cn(td, 'whitespace-nowrap')}>{fmtInt(Math.ceil(s.jobs.reduce((n, id) => n + (board.ctx.jobs.get(id)?.kg ?? 0), 0)))} kg</td>
                        <td className={td}>{t('{0} min', Math.round(s.departure - s.arrival))}</td>
                        <td className={cn(td, s.late && 'text-warning')}>{clockText(s.arrival)}</td>
                        <td className={td}>{clockText(s.departure)}</td>
                      </tr>
                    ))}
                  </tbody>
                </>
              )}
            </table>
          </div>
        </div>
      )}
      {load && <Suspense><Load3D truck={truck} stops={route.stops} title={`${name}, ${trip.vehicle}`} onClose={() => setLoad(false)} /></Suspense>}
    </li>
  )
}
