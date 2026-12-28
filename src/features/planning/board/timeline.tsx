import { clockText, shiftOf } from '@/domain/planning'
import { t } from '@/i18n'
import { cn } from '@/lib/cn'
import { colorOf, routeOf, truckOf, useBoard, useBoardSession } from './session'

/** Each trip on one time axis: a line for driving, a block for each stop. */
export function Timeline() {
  const session = useBoardSession()
  const board = useBoard((s) => s.board)
  const layout = useBoard((s) => s.layout)
  const picked = useBoard((s) => s.picked)
  const rows = layout.trips.map((trip) => {
    const truck = truckOf(board, trip.vehicle)
    return { trip, truck, route: routeOf(board.ctx, truck, trip), shift: shiftOf(truck, board.ctx.rules) }
  })
  if (!rows.length) return <p className="p-4 text-sm text-muted">{t('No trips yet.')}</p>
  const from = Math.floor(Math.min(...rows.map((r) => r.route.start)) / 60) * 60
  const to = Math.ceil(Math.max(...rows.map((r) => Math.max(r.route.end, r.shift.end))) / 60) * 60
  const pos = (m: number) => `${((m - from) / (to - from)) * 100}%`
  const step = to - from > 960 ? 180 : 120
  const hours = Array.from({ length: Math.floor((to - from) / step) + 1 }, (_, i) => from + i * step)
  return (
    <div className="min-w-160 p-3">
      <div aria-hidden className="relative ms-44 h-6 text-xs text-muted">{hours.map((h) => <span key={h} className="absolute -translate-x-1/2 rtl:translate-x-1/2" style={{ insetInlineStart: pos(h) }}>{clockText(h)}</span>)}</div>
      <ul className="divide-y">
        {rows.map(({ trip, truck, route, shift }) => {
          const color = colorOf(board.trucks, trip.vehicle)
          return (
            <li key={trip.vehicle} className={cn('flex items-center', picked === trip.vehicle && 'bg-selected')}>
              <button type="button" data-row aria-pressed={picked === trip.vehicle} onClick={() => session.pick(picked === trip.vehicle ? null : trip.vehicle)} className="w-44 shrink-0 px-2 py-2.5 text-start text-sm">
                <span className="font-mono font-semibold">{trip.name ?? trip.vehicle}</span><span className="block truncate text-xs text-muted">{truck.id}, {truck.driverName}</span>
              </button>
              <div className="relative h-14 flex-1">
                {hours.map((h) => <span key={h} aria-hidden className="absolute inset-y-0 w-px bg-line" style={{ insetInlineStart: pos(h) }} />)}
                <span title={t('Shift ends at {0}', clockText(shift.end))} className="absolute inset-y-1 w-0.5 bg-(--util-over)" style={{ insetInlineStart: pos(shift.end) }} />
                <span aria-hidden className="absolute top-1/2 h-1 -translate-y-1/2 rounded-full opacity-60" style={{ insetInlineStart: pos(route.start), width: `calc(${pos(route.end)} - ${pos(route.start)})`, background: color }} />
                <ol aria-label={t('Stops of {0}', trip.name ?? trip.vehicle)}>
                  {route.stops.map((s, i) => (
                    <li key={s.outlet} title={`${s.name}, ${clockText(s.arrival)} – ${clockText(s.departure)}`} className={cn('absolute top-1/2 grid h-7 min-w-5 -translate-y-1/2 place-items-center overflow-hidden rounded-sm border border-[#0a111f] text-xs font-semibold text-[#0a111f]', s.late && 'outline-2 outline-(--util-near)')} style={{ insetInlineStart: pos(s.arrival), width: `calc(${pos(s.departure)} - ${pos(s.arrival)})`, background: color }}>
                      <span aria-hidden>{i + 1}</span><span className="sr-only">{s.name}, {clockText(s.arrival)}</span>
                    </li>
                  ))}
                </ol>
              </div>
            </li>
          )
        })}
      </ul>
      <p className="mt-3 text-xs text-muted">{t('Blocks are stops, lines are driving, the red mark is the end of the shift. All times are estimates.')}</p>
    </div>
  )
}
