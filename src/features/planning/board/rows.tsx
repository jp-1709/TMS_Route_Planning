import { useQuery } from '@tanstack/react-query'
import { useDraggable, useDroppable } from '@dnd-kit/core'
import { ArrowDown, ArrowUp, Lock, LockOpen, MoreHorizontal, MoveRight, Undo2 } from 'lucide-react'
import { memo, type ReactNode } from 'react'
import { CargoChips } from '@/components/data/chips'
import { Skeleton } from '@/components/data/states'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/form'
import { Menu, MenuItem } from '@/components/ui/overlay'
import { clockText, moveJobs, moveStop, toggleLock, type Job, type RouteStop } from '@/domain/planning'
import { orderQuery } from '@/features/orders/queries'
import { t, tn } from '@/i18n'
import { cn } from '@/lib/cn'
import { fmtCbm, fmtInt, fmtKg } from '@/lib/format'
import { errorMessage } from '@/services/errors'
import { useBoard, useBoardSession, type Drag } from './session'

/** Where something can be dropped. `vehicle` null is the list of unassigned jobs. */
export interface DropTarget {
  vehicle: string | null
  index?: number
}
const isDraft = (s: { board: { status: string } }) => s.board.status === 'Draft'

/** One line that can be dragged, marked, opened and reached with J and K. */
function Row({ id, drag, jobs, openKey, label, children, menu, className, drop, end }: {
  id: string
  drag: Drag
  jobs: string[]
  openKey: string
  label: string
  children: ReactNode
  end?: ReactNode
  menu: ReactNode
  className?: string
  drop?: DropTarget
}) {
  const session = useBoardSession()
  const draft = useBoard(isDraft)
  const open = useBoard((s) => s.open.has(openKey))
  const marked = useBoard((s) => jobs.every((j) => s.marked.has(j)))
  const { setNodeRef, listeners, isDragging } = useDraggable({ id, data: drag, disabled: !draft })
  const target = useDroppable({ id: `on ${id}`, data: drop, disabled: !drop || !draft })
  return (
    <div
      ref={(el) => { setNodeRef(el); target.setNodeRef(el) }}
      {...listeners}
      className={cn('relative flex items-center gap-1.5 pe-1 hover:bg-hover', draft && 'cursor-grab', marked && 'bg-selected hover:bg-selected', isDragging && 'opacity-40', target.isOver && 'shadow-[inset_0_2px_0_var(--accent)]', className)}
    >
      {draft && <label className="grid h-9 w-7 shrink-0 place-items-center pointer-coarse:h-11"><Checkbox aria-label={t('Mark {0}', label)} checked={marked} onChange={() => session.mark(jobs)} /></label>}
      <button type="button" data-row data-jobs={jobs.join()} data-stop={drop?.vehicle ? `${drop.vehicle} ${drop.index}` : undefined} aria-expanded={open} onClick={() => session.toggle(openKey)} className="flex min-h-9 min-w-0 flex-1 items-center gap-2 rounded-sm py-1 text-start text-sm pointer-coarse:min-h-11">{children}</button>
      {end}
      {draft && <Menu trigger={<Button variant="ghost" size="icon" className="size-7" aria-label={t('More for {0}', label)}><MoreHorizontal /></Button>}>{menu}</Menu>}
    </div>
  )
}

export const JobRow = memo(function JobRow({ job, onTrip, note }: { job: Job; onTrip: boolean; note?: ReactNode }) {
  const session = useBoardSession()
  const open = useBoard((s) => s.open.has(job.id))
  return (
    <div>
      <Row
        id={job.id} jobs={[job.id]} openKey={job.id} label={job.id} drag={{ jobs: [job.id], label: job.id }}
        menu={
          <>
            <MenuItem onSelect={() => session.show({ kind: 'move', jobs: [job.id] })}><MoveRight className="rtl:rotate-180" /> {t('Move to trip…')}</MenuItem>
            {onTrip && <MenuItem onSelect={() => session.edit((l, ctx) => moveJobs(ctx, l, [job.id], null))}><Undo2 /> {t('Take off the trip')}</MenuItem>}
          </>
        }
      >
        <span className="min-w-0 flex-1">
          {note}
          <span className="flex items-baseline gap-2"><span className="font-mono text-xs font-medium">{job.id}</span><span className="truncate text-xs text-muted">{fmtCbm(job.cbm)} m³, {fmtKg(job.kg)} kg</span></span>
        </span>
      </Row>
      {open && <JobItems id={job.id} />}
    </div>
  )
})

function JobItems({ id }: { id: string }) {
  const { data, error } = useQuery(orderQuery(id))
  if (error) return <p role="alert" className="px-9 py-2 text-xs text-danger">{errorMessage(error)}</p>
  if (!data) return <div className="space-y-1.5 px-9 py-2"><Skeleton className="h-4 w-full" /><Skeleton className="h-4 w-2/3" /></div>
  return (
    <div className="bg-bg px-9 py-2 text-xs">
      <CargoChips types={data.cargoTypes} max={5} />
      <ul className="mt-1.5 grid gap-1">
        {data.items.map((l, i) => <li key={i} className="flex gap-2"><span className="font-mono">{l.itemCode}</span><span className="min-w-0 flex-1 truncate text-muted">{l.description}</span><span>× {fmtInt(l.qty)}</span></li>)}
      </ul>
    </div>
  )
}

export const StopRow = memo(function StopRow({ stop, index, count, vehicle, color, found }: { stop: RouteStop; index: number; count: number; vehicle: string; color: string; found: boolean }) {
  const session = useBoardSession()
  const key = `${vehicle} ${stop.outlet}`
  const open = useBoard((s) => s.open.has(key))
  const jobs = useBoard((s) => s.board.ctx.jobs)
  const move = (to: number) => session.edit((l) => moveStop(l, vehicle, index, to))
  return (
    <li>
      <Row
        id={key} jobs={stop.jobs} openKey={key} label={stop.name} drag={{ jobs: stop.jobs, label: stop.name, vehicle, index }} drop={{ vehicle, index }}
        className={found ? 'bg-selected' : undefined}
        end={stop.locked && <Lock aria-label={t('Position locked')} className="size-3.5 shrink-0 text-muted" />}
        menu={
          <>
            <MenuItem onSelect={() => session.show({ kind: 'move', jobs: stop.jobs })}><MoveRight className="rtl:rotate-180" /> {t('Move to trip…')}</MenuItem>
            <MenuItem disabled={index === 0} onSelect={() => move(index - 1)}><ArrowUp /> {t('Move up')}</MenuItem>
            <MenuItem disabled={index === count - 1} onSelect={() => move(index + 1)}><ArrowDown /> {t('Move down')}</MenuItem>
            <MenuItem onSelect={() => session.edit((l) => toggleLock(l, vehicle, index))}>{stop.locked ? <LockOpen /> : <Lock />} {stop.locked ? t('Unlock position') : t('Lock position')}</MenuItem>
            <MenuItem onSelect={() => session.edit((l, ctx) => moveJobs(ctx, l, stop.jobs, null))}><Undo2 /> {t('Take off the trip')}</MenuItem>
          </>
        }
      >
        <span style={{ background: color }} className="grid size-5.5 shrink-0 place-items-center rounded-full text-xs font-semibold text-[#0a111f]">{index + 1}</span>
        <span className="min-w-0 flex-1 truncate">{stop.name}</span>
        <span className="shrink-0 text-xs text-muted">{tn('{0} job', '{0} jobs', stop.jobs.length)}</span>
        <span className={cn('w-10 shrink-0 text-end text-xs', stop.late ? 'font-medium text-warning' : 'text-muted')}>{clockText(stop.arrival)}</span>
      </Row>
      {open && <div className="border-s-2 ps-3" style={{ borderColor: color }}>{stop.jobs.map((id) => jobs.get(id) && <JobRow key={id} job={jobs.get(id)!} onTrip />)}</div>}
    </li>
  )
})
