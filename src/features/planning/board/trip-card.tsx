import { useDroppable } from '@dnd-kit/core'
import { Ban, ChevronDown, FileSignature, MoreHorizontal, MoveRight, Route as RouteIcon, TriangleAlert } from 'lucide-react'
import { memo, useMemo } from 'react'
import { UtilizationBar } from '@/components/data/utilization-bar'
import { Button } from '@/components/ui/button'
import { Menu, MenuItem } from '@/components/ui/overlay'
import { clockText, optimizeTrip, tripJobs, type LayoutStop, type RouteIssue, type Truck } from '@/domain/planning'
import { t, tn } from '@/i18n'
import { cn } from '@/lib/cn'
import { fmtInt } from '@/lib/format'
import { toast } from '@/lib/toast'
import { StopRow, type DropTarget } from './rows'
import { colorOf, project, routeOf, truckOf, useBoard, useBoardSession } from './session'

const cbmText = (n: number) => `${n.toFixed(1)} m³`
const kgText = (n: number) => `${fmtInt(Math.ceil(n))} kg`
export const issueText = (i: Pick<RouteIssue, 'text' | 'params'>) => t(i.text, ...i.params)

/** Both bars. While something is dragged they show what the truck would carry with it. */
export function LoadBars({ truck, stops, cbm, kg }: { truck: Truck; stops?: LayoutStop[]; cbm: number; kg: number }) {
  const drag = useBoard((s) => s.drag)
  const ctx = useBoard((s) => s.board.ctx)
  const p = useMemo(() => (drag ? project(ctx, truck, stops, drag.jobs) : null), [drag, ctx, truck, stops])
  const shown = p?.changes && !p.block ? p : null
  return (
    <>
      <div className="grid grid-cols-2 gap-3">
        <UtilizationBar label={shown ? t('Volume if dropped') : t('Volume')} load={shown?.cbm ?? cbm} capacity={truck.cbm} format={cbmText} />
        <UtilizationBar label={shown ? t('Weight if dropped') : t('Weight')} load={shown?.kg ?? kg} capacity={truck.kg} format={kgText} />
      </div>
      {p?.block && <p className="mt-1.5 flex gap-1.5 text-xs text-danger"><Ban aria-hidden className="size-3.5 shrink-0" />{issueText(p.block)}</p>}
      {shown?.over && <p className="mt-1.5 flex gap-1.5 text-xs text-warning"><TriangleAlert aria-hidden className="size-3.5 shrink-0" />{t('Dropping here overloads this truck.')}</p>}
    </>
  )
}

export const TripCard = memo(function TripCard({ vehicle, needle }: { vehicle: string; needle: string }) {
  const session = useBoardSession()
  const board = useBoard((s) => s.board)
  const trip = useBoard((s) => s.layout.trips.find((x) => x.vehicle === vehicle))
  const open = useBoard((s) => s.open.has(vehicle))
  const picked = useBoard((s) => s.picked === vehicle)
  const lit = useBoard((s) => s.hovered === vehicle)
  const { setNodeRef, isOver } = useDroppable({ id: `trip ${vehicle}`, data: { vehicle } satisfies DropTarget, disabled: board.status !== 'Draft' })
  if (!trip) return null
  const truck = truckOf(board, vehicle)
  const route = routeOf(board.ctx, truck, trip)
  const color = colorOf(board.trucks, vehicle)
  const draft = board.status === 'Draft'
  const over = route.issues.some((i) => i.level === 'over')
  const found = needle ? route.stops.filter((s) => s.name.toLowerCase().includes(needle) || s.jobs.some((j) => j.toLowerCase().includes(needle) || board.ctx.jobs.get(j)?.reference.includes(needle))) : []
  const press = () => {
    session.pick(picked ? null : vehicle)
    session.toggle(vehicle, !picked)
  }
  const optimize = () => {
    session.edit((l, ctx) => optimizeTrip(ctx, l, vehicle))
    const after = session.store.get().layout.trips.find((x) => x.vehicle === vehicle)
    const saved = after ? route.km - routeOf(board.ctx, truck, after).km : 0
    toast.success(saved > 0.05 ? t('Route is {0} km shorter', saved.toFixed(1)) : t('This stop order is already the shortest found'))
  }
  return (
    <li
      ref={setNodeRef} id={`trip-${vehicle}`} aria-label={t('Trip {0}', trip.name ?? vehicle)} onPointerEnter={() => session.hover(vehicle)} onPointerLeave={() => session.hover(null)}
      className={cn('overflow-hidden rounded-md border bg-surface transition-[border-color,box-shadow] duration-150', (picked || lit || found.length > 0) && 'border-line-strong', (picked || found.length > 0) && 'ring-1 ring-primary-text', isOver && 'ring-2 ring-accent')}
    >
      <div className="border-s-4 p-2.5" style={{ borderColor: color }}>
        <div className="mb-2 flex items-start gap-1">
          <button type="button" data-row data-jobs={tripJobs(trip).join()} aria-expanded={open} onClick={press} className="min-w-0 flex-1 rounded-sm text-start">
            <span className="flex items-center gap-1.5"><ChevronDown aria-hidden className={cn('size-4 shrink-0 text-muted transition-transform', !open && '-rotate-90 rtl:rotate-90')} /><span className="font-mono text-sm font-semibold">{trip.name ?? t('New trip')}</span><span className="truncate text-sm"><span className="font-mono">{vehicle}</span> <span className="text-muted">{truck.type}</span></span></span>
            <span className="ms-5.5 block truncate text-xs text-muted">{truck.driverName}, {clockText(route.start)} – {clockText(route.end)}</span>
          </button>
          {draft && (
            <Menu trigger={<Button variant="ghost" size="icon" className="size-7" aria-label={t('More for {0}', trip.name ?? vehicle)}><MoreHorizontal /></Button>}>
              <MenuItem disabled={route.stops.length < 2} onSelect={optimize}><RouteIcon /> {t('Re-optimize this trip')}</MenuItem>
              <MenuItem onSelect={() => session.show({ kind: 'move', jobs: tripJobs(trip) })}><MoveRight className="rtl:rotate-180" /> {t('Move all jobs…')}</MenuItem>
              {over && !trip.override && <MenuItem onSelect={() => session.show({ kind: 'override', vehicle })}><FileSignature /> {t('Override capacity…')}</MenuItem>}
            </Menu>
          )}
        </div>
        <LoadBars truck={truck} stops={trip.stops} cbm={route.cbm} kg={route.kg} />
        <p className="mt-1.5 text-xs text-muted">{tn('{0} job', '{0} jobs', route.jobs)}, {tn('{0} stop', '{0} stops', route.stops.length)}, {fmtInt(Math.round(route.km))} km</p>
        {trip.override && <p className="mt-1.5 flex gap-1.5 text-xs"><FileSignature aria-hidden className="size-3.5 shrink-0 text-warning" /><span>{t('Overload allowed by {0}: {1}', trip.override.by, trip.override.reason)}</span></p>}
        {route.issues.filter((i) => i.level !== 'over').slice(0, open ? 99 : 2).map((i) => (
          <p key={issueText(i)} className={cn('mt-1.5 flex gap-1.5 text-xs', i.level === 'block' ? 'text-danger' : 'text-warning')}>{i.level === 'block' ? <Ban aria-hidden className="size-3.5 shrink-0" /> : <TriangleAlert aria-hidden className="size-3.5 shrink-0" />}{issueText(i)}</p>
        ))}
        {draft && over && !trip.override && <Button size="sm" className="mt-2" onClick={() => session.show({ kind: 'override', vehicle })}><FileSignature /> {t('Override capacity…')}</Button>}
      </div>
      {(open || found.length > 0) && (
        <ol aria-label={t('Stops of {0}', trip.name ?? vehicle)} className="divide-y border-t">
          {route.stops.map((s, i) => (open || found.includes(s)) && <StopRow key={s.outlet} stop={s} index={i} count={route.stops.length} vehicle={vehicle} color={color} found={found.includes(s)} />)}
        </ol>
      )}
    </li>
  )
})
