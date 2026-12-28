import { useMutation } from '@tanstack/react-query'
import { Ban, Check, TriangleAlert, X } from 'lucide-react'
import { useMemo, useState, type ReactNode } from 'react'
import { Button } from '@/components/ui/button'
import { Field, Textarea } from '@/components/ui/form'
import { Dialog } from '@/components/ui/overlay'
import { moveJobs, tripJobs, type Layout } from '@/domain/planning'
import { t, tn } from '@/i18n'
import { cn } from '@/lib/cn'
import { fmtDateTime, fmtPct } from '@/lib/format'
import { toast } from '@/lib/toast'
import { api, type PlanRef } from '@/services/api'
import { errorMessage } from '@/services/errors'
import type { BoardModel } from '@/services/models'
import { colorOf, project, routeOf, truckOf, useBoard, useBoardSession } from './session'
import { totalsOf, type Problem, type Totals } from './totals'
import { issueText } from './trip-card'

/** Sends one plan step after all edits are saved, then shows the server's reply. */
export function usePlanStep(run: (ref: PlanRef) => Promise<BoardModel>, done: string, after: (b: BoardModel) => void, undoable = false) {
  const session = useBoardSession()
  return useMutation({
    mutationFn: async () => {
      await session.settled()
      return run(session.store.get().board)
    },
    onSuccess(b) {
      session.adopt(b, undoable)
      after(b)
      toast.success(done)
    },
  })
}
const Failure = ({ error }: { error: unknown }) => (error ? <p role="alert" className="mt-3 rounded-md bg-danger-bg px-3 py-2 text-sm text-danger">{errorMessage(error)}</p> : null)

export function MoveDialog({ jobs, onClose }: { jobs: string[]; onClose: () => void }) {
  const session = useBoardSession()
  const board = useBoard((s) => s.board)
  const layout = useBoard((s) => s.layout)
  const [to, setTo] = useState<string | null>(null)
  const options = useMemo(() => board.trucks.map((truck) => {
    const trip = layout.trips.find((x) => x.vehicle === truck.id)
    return { truck, trip, p: project(board.ctx, truck, trip?.stops, jobs) }
  }), [board, layout, jobs])
  const canDrop = jobs.some((j) => !layout.unassigned.some((u) => u.job === j))
  const outlets = new Set(jobs.map((j) => board.ctx.jobs.get(j)?.outlet))
  const only = outlets.size === 1 ? board.ctx.places.get([...outlets][0]!)?.name : undefined
  const save = () => {
    if (!to) return
    session.edit((l, ctx) => moveJobs(ctx, l, jobs, to === '-' ? null : to))
    onClose()
  }
  const option = (value: string, disabled: boolean, body: ReactNode) => (
    <label key={value} className={cn('flex items-center gap-3 rounded-md border px-3 py-2', disabled ? 'text-muted' : 'cursor-pointer hover:bg-hover', to === value && 'border-primary-text bg-selected')}>
      <input type="radio" name="to" value={value} checked={to === value} disabled={disabled} onChange={() => setTo(value)} className="size-4 accent-(--primary)" />{body}
    </label>
  )
  return (
    <Dialog open onOpenChange={onClose} title={t('Move to trip')} description={`${tn('{0} job', '{0} jobs', jobs.length)}${only ? `, ${only}` : ''}`}>
      <form onSubmit={(e) => { e.preventDefault(); save() }}>
        <fieldset className="grid gap-2">
          <legend className="sr-only">{t('Trip')}</legend>
          {options.map(({ truck, trip, p }) => option(truck.id, !!p.block || !p.changes, (
            <span className="min-w-0 flex-1 text-sm">
              <span className="flex items-center gap-2">
                {trip && <span aria-hidden className="size-2.5 rounded-full" style={{ background: colorOf(board.trucks, truck.id) }} />}
                <span className="font-mono font-medium">{trip ? (trip.name ?? truck.id) : truck.id}</span><span className="truncate text-muted">{trip ? truck.id : t('New trip')}, {truck.driverName}</span>
              </span>
              {p.block ? <span className="flex items-center gap-1 text-xs"><Ban aria-hidden className="size-3.5" />{issueText(p.block)}</span>
                : !p.changes ? <span className="block text-xs">{t('Already on this trip')}</span>
                  : <span className={cn('flex items-center gap-1 text-xs', p.over ? 'text-warning' : 'text-muted')}>{p.over && <TriangleAlert aria-hidden className="size-3.5" />}{t('Volume {0}, weight {1}', fmtPct(p.cbm / truck.cbm), fmtPct(p.kg / truck.kg))}{p.over && `. ${t('Over capacity')}`}</span>}
            </span>
          )))}
          {canDrop && option('-', false, <span className="text-sm">{t('No trip, keep as unassigned')}</span>)}
        </fieldset>
        <div className="mt-4 flex justify-end gap-2"><Button onClick={onClose}>{t('Cancel')}</Button><Button type="submit" variant="primary" disabled={!to}>{t('Move')}</Button></div>
      </form>
    </Dialog>
  )
}

const REASON_TEXT = {
  override: ['Override capacity', 'The reason is logged and shown on the trip and in reports.', 'Allow overload', 'Overload allowed'],
  reopen: ['Reopen plan', 'The plan can be changed again. Its orders go back to Pending until you finalize.', 'Reopen plan', 'Plan reopened'],
  cancel: ['Cancel plan', 'All trips are removed and the orders become free for another plan. This cannot be undone.', 'Cancel plan', 'Plan cancelled'],
} as const
export function ReasonDialog({ kind, vehicle, onClose, onDone }: { kind: keyof typeof REASON_TEXT; vehicle?: string; onClose: () => void; onDone: (b: BoardModel) => void }) {
  const [reason, setReason] = useState('')
  const [tried, setTried] = useState(false)
  const [title, text, action, done] = REASON_TEXT[kind]
  const board = useBoard((s) => s.board)
  const trip = useBoard((s) => s.layout.trips.find((x) => x.vehicle === vehicle))
  const step = usePlanStep((ref) => (kind === 'override' ? api.planning.override(ref, vehicle!, reason) : api.planning[kind](ref, reason)), t(done), onDone)
  const route = trip && routeOf(board.ctx, truckOf(board, trip.vehicle), trip)
  return (
    <Dialog open onOpenChange={onClose} title={t(title)} description={t(text)}>
      <form onSubmit={(e) => { e.preventDefault(); setTried(true); if (reason.trim()) step.mutate() }}>
        {route && <p className="mb-3 text-sm">{t('{0} is planned at {1} volume and {2} weight.', trip.name ?? vehicle!, fmtPct(route.volume), fmtPct(route.weight))}</p>}
        <Field label={t('Reason')} required error={tried && !reason.trim() ? t('Enter a reason.') : undefined}>{(p) => <Textarea {...p} autoFocus value={reason} onChange={(e) => setReason(e.target.value)} />}</Field>
        <Failure error={step.error} />
        <div className="mt-4 flex justify-end gap-2"><Button onClick={onClose}>{t('Close')}</Button><Button type="submit" variant={kind === 'cancel' ? 'danger' : 'primary'} disabled={step.isPending}>{t(action)}</Button></div>
      </form>
    </Dialog>
  )
}

export function FinalizeDialog({ totals: x, onClose, onDone }: { totals: Totals; onClose: () => void; onDone: (b: BoardModel) => void }) {
  const session = useBoardSession()
  const canOverride = useBoard((s) => s.board.canOverride)
  const step = usePlanStep(api.planning.finalize, t('Plan finalized. Orders are scheduled.'), onDone)
  const blocked = !x.trips || x.lost > 0 || x.blocks.length > 0 || x.over.length > 0
  const byTrip = (list: Problem[]) => <ul className="mt-1 grid gap-0.5 text-sm text-muted">{list.map((p) => <li key={p.trip + issueText(p.issue)}><span className="font-mono">{p.trip}</span>: {issueText(p.issue)}</li>)}</ul>
  const line = (state: 'ok' | 'warn' | 'stop', title: string, body?: ReactNode) => (
    <li className="flex gap-3 py-3">
      {state === 'ok' ? <Check aria-label={t('Fine')} className="mt-0.5 size-4 shrink-0 text-success" /> : state === 'warn' ? <TriangleAlert aria-label={t('Warning')} className="mt-0.5 size-4 shrink-0 text-warning" /> : <X aria-label={t('Must be fixed')} className="mt-0.5 size-4 shrink-0 text-danger" />}
      <div className="min-w-0 flex-1"><p className="font-medium">{title}</p>{body}</div>
    </li>
  )
  return (
    <Dialog
      open onOpenChange={onClose} title={t('Finalize plan')} description={t('The plan is locked and its orders become Scheduled.')}
      footer={<><Button onClick={onClose}>{t('Back to the plan')}</Button><Button variant="accent" disabled={blocked || step.isPending} onClick={() => step.mutate()}>{t('Finalize plan')}</Button></>}
    >
      <ul className="divide-y">
        {!x.trips && line('stop', t('The plan has no trips yet'))}
        {x.lost > 0 && line('stop', tn('{0} job is missing or appears twice', '{0} jobs are missing or appear twice', x.lost))}
        {x.over.length
          ? line('stop', tn('{0} trip is over capacity', '{0} trips are over capacity', x.over.length), (
              <ul className="mt-1 grid gap-1.5 text-sm">
                {x.over.map(({ trip, route }) => (
                  <li key={trip.vehicle} className="flex flex-wrap items-center gap-2 text-muted"><span className="me-auto"><span className="font-mono">{trip.name ?? trip.vehicle}</span>: {t('{0} volume, {1} weight', fmtPct(route.volume), fmtPct(route.weight))}</span><Button size="sm" disabled={!canOverride} onClick={() => session.show({ kind: 'override', vehicle: trip.vehicle })}>{t('Override…')}</Button></li>
                ))}
                {!canOverride && <li className="text-muted">{t('Your role may not override capacity. Move jobs to another trip.')}</li>}
              </ul>
            ))
          : line(x.signed.length ? 'warn' : 'ok', x.signed.length ? tn('{0} trip is over capacity with a reason', '{0} trips are over capacity with a reason', x.signed.length) : t('No trip is over capacity'), x.signed.length > 0 && <ul className="mt-1 grid gap-0.5 text-sm text-muted">{x.signed.map(({ trip }) => <li key={trip.vehicle}><span className="font-mono">{trip.name}</span>: {trip.override!.reason}</li>)}</ul>)}
        {x.blocks.length ? line('stop', t('Permit, cargo or vehicle rules are broken'), byTrip(x.blocks)) : line('ok', t('Permits, cargo and vehicles fit'))}
        {x.warnings.length ? line('warn', t('Shift or delivery times are missed'), byTrip(x.warnings)) : line('ok', t('Shifts and delivery times are kept'))}
        {x.unassigned ? line('warn', tn('{0} job stays unassigned', '{0} jobs stay unassigned', x.unassigned), <p className="text-sm text-muted">{t('They stay Pending and can go on another plan.')}</p>) : line('ok', t('Every job is on a trip'))}
      </ul>
      <Failure error={step.error} />
    </Dialog>
  )
}

export function GenerateDialog({ onClose, onRun }: { onClose: () => void; onRun: () => void }) {
  return (
    <Dialog open onOpenChange={onClose} title={t('Generate again')} footer={<><Button onClick={onClose}>{t('Keep the current trips')}</Button><Button variant="primary" onClick={() => { onClose(); onRun() }}>{t('Generate again')}</Button></>}>
      <p>{t('All trips are planned from the start. Your moves, locked stops and overrides are replaced. You can go back with Undo.')}</p>
    </Dialog>
  )
}

export function LogDialog({ onClose }: { onClose: () => void }) {
  const log = useBoard((s) => s.board.activity)
  return (
    <Dialog open onOpenChange={onClose} title={t('Plan history')}>
      {log.length ? <ol className="grid gap-3">{log.map((a, i) => <li key={i} className="border-s-2 border-line-strong ps-3"><p>{t(a.text, ...(a.params ?? []))}</p><p className="text-xs text-muted">{fmtDateTime(a.at)}, {a.by}</p></li>)}</ol> : <p className="text-muted">{t('Nothing was recorded yet.')}</p>}
    </Dialog>
  )
}

/** What differs between two versions of a plan, trip by trip. */
function differences(base: Layout, other: Layout): string[] {
  const out: string[] = []
  for (const vehicle of new Set([...base.trips, ...other.trips].map((x) => x.vehicle))) {
    const a = base.trips.find((x) => x.vehicle === vehicle)
    const b = other.trips.find((x) => x.vehicle === vehicle)
    const name = (b ?? a)!.name ?? vehicle
    if (!a) out.push(t('{0} was added with {1} jobs', name, tripJobs(b!).length))
    else if (!b) out.push(t('{0} was removed', name))
    else {
      const [had, has] = [new Set(tripJobs(a)), new Set(tripJobs(b))]
      const [plus, minus] = [[...has].filter((j) => !had.has(j)).length, [...had].filter((j) => !has.has(j)).length]
      if (plus || minus) out.push(t('{0}: {1} jobs added, {2} removed', name, plus, minus))
      else if (a.stops.map((s) => s.outlet).join() !== b.stops.map((s) => s.outlet).join()) out.push(t('{0}: stops in another order', name))
    }
  }
  return out
}
export function ConflictDialog({ theirs }: { theirs: BoardModel }) {
  const session = useBoardSession()
  const mine = useBoard((s) => s.board)
  const list = [...(mine.status !== theirs.status ? [t('The plan is now {0}', t(theirs.status))] : []), ...differences(mine.layout, theirs.layout)]
  // The own version only fits when both plans hold the same jobs and vehicles.
  const fits = theirs.status === 'Draft' && mine.selected.length === theirs.selected.length && mine.selected.every((id) => theirs.ctx.jobs.has(id))
  return (
    <Dialog
      open onOpenChange={() => session.adopt(theirs)} title={t('Someone else changed this plan')} description={t('Your last change is not saved yet.')}
      footer={<>{fits && <Button onClick={session.keepMine}>{t('Replace it with my version')}</Button>}<Button variant="primary" onClick={() => session.adopt(theirs)}>{t('Load the newer version')}</Button></>}
    >
      {list.length ? <ul className="list-disc space-y-1 ps-5 text-sm">{list.map((x) => <li key={x}>{x}</li>)}</ul> : <p className="text-sm">{t('The trips are the same in the newer version.')}</p>}
    </Dialog>
  )
}

/** The numbers in the finalize list and the header come from the same place. */
export const useTotals = () => {
  const board = useBoard((s) => s.board)
  const layout = useBoard((s) => s.layout)
  return useMemo(() => totalsOf(board, layout), [board, layout])
}
