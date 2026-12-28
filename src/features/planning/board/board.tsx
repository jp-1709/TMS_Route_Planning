import { DndContext, DragOverlay, MeasuringStrategy, MouseSensor, pointerWithin, TouchSensor, useSensor, useSensors, type CollisionDetection } from '@dnd-kit/core'
import { useQueryClient } from '@tanstack/react-query'
import { Link } from '@tanstack/react-router'
import { History, ListChecks, MoreHorizontal, Package, Redo2, RotateCw, Sparkles, TriangleAlert, Undo2, Unlock, X } from 'lucide-react'
import { lazy, useEffect, useRef, useState } from 'react'
import { FloatingPanel as Panel } from '@/components/shell/floating-panel'
import { MapScreen, useMapPanels, ViewSwitch } from '@/components/shell/map-screen'
import { Button } from '@/components/ui/button'
import { SearchInput } from '@/components/ui/form'
import { Dialog, Menu, MenuItem, MenuSeparator } from '@/components/ui/overlay'
import { clockText, moveJobs, moveStop } from '@/domain/planning'
import { t, tn } from '@/i18n'
import { cn } from '@/lib/cn'
import { fmtDate, fmtInt } from '@/lib/format'
import { useHotkeys } from '@/lib/hooks'
import { toast } from '@/lib/toast'
import { api } from '@/services/api'
import { errorMessage, isAbort } from '@/services/errors'
import type { BoardModel } from '@/services/models'
import { keys } from '@/services/queryKeys'
import { PlanBadge } from '../plan-status'
import { refreshPlans } from '../queries'
import { ConflictDialog, FinalizeDialog, GenerateDialog, LogDialog, MoveDialog, ReasonDialog, usePlanStep, useTotals } from './dialogs'
import type { DropTarget } from './rows'
import { createSession, project, SessionContext, truckOf, useBoard, useBoardSession, type Drag } from './session'
import { UnassignedPanel, UnusedVehicles } from './side-panel'
import { Timeline } from './timeline'
import type { Totals } from './totals'
import { issueText, TripCard } from './trip-card'

const BoardMap = lazy(() => import('./map'))
export const VIEWS = ['split', 'map', 'list', 'timeline'] as const
export type View = (typeof VIEWS)[number]
const VIEW_LABEL: Record<View, string> = { split: 'Split', map: 'Map', list: 'List', timeline: 'Timeline' }
const PANELS: Record<'map' | 'other', Record<'left' | 'right', boolean>> = { map: { left: false, right: false }, other: { left: true, right: true } }

export default function Board({ data, view, onView }: { data: BoardModel; view: View; onView: (v: View) => void }) {
  const client = useQueryClient()
  const [session] = useState(() =>
    createSession(data, {
      saved(b) {
        client.setQueryData(keys.board(b.id), b)
        void client.invalidateQueries({ queryKey: ['plans', 'list'] })
      },
      failed: (e) => toast.error(t('The change was taken back: {0}', errorMessage(e)), { description: t('Use Redo to try it again.') }),
    }),
  )
  useEffect(() => session.receive(data), [session, data])
  return <SessionContext value={session}><Workspace view={view} onView={onView} /></SessionContext>
}

/** Cards grow by a line while something is dragged, so their places are measured again during the drag. */
const MEASURE = { droppable: { strategy: MeasuringStrategy.WhileDragging, frequency: 150 } }

/** Only the trips scroll during a drag. Scrolling the virtual job list would remove the row that is being dragged, and the drop with it. */
const AUTOSCROLL = { canScroll: (e: Element) => e instanceof HTMLElement && e.dataset.scroller === 'trips' }

/** The innermost target under the pointer, ignoring what is scrolled out of its panel. */
const collide: CollisionDetection = (args) => {
  const at = args.pointerCoordinates
  const hits = pointerWithin(args).filter(({ id }) => {
    const pane = args.droppableContainers.find((c) => c.id === id)?.node.current?.closest('[data-scroller]')?.getBoundingClientRect()
    return !pane || !at || (at.y >= pane.top && at.y <= pane.bottom)
  })
  const stop = hits.find((h) => String(h.id).startsWith('on '))
  return stop ? [stop] : hits.slice(0, 1)
}

function Workspace({ view, onView }: { view: View; onView: (v: View) => void }) {
  const session = useBoardSession()
  const client = useQueryClient()
  const board = useBoard((s) => s.board)
  const drag = useBoard((s) => s.drag)
  const dialog = useBoard((s) => s.dialog)
  const conflict = useBoard((s) => s.conflict)
  const totals = useTotals()
  const panels = useMapPanels(64, PANELS[view === 'map' ? 'map' : 'other'])
  const { root, floating: wide, open } = panels
  const [pane, setPane] = useState<'trips' | 'jobs'>('trips')
  const stop = useRef(new AbortController())
  const draft = board.status === 'Draft'

  const after = (b: BoardModel) => {
    client.setQueryData(keys.board(b.id), b)
    void refreshPlans(client)
  }
  const generate = usePlanStep((ref) => api.planning.generate(ref, (stop.current = new AbortController()).signal), t('Plan generated'), after, true)
  const show = (v: View) => {
    panels.reset()
    onView(v)
  }
  const close = () => session.show(null)

  const rowJobs = () => (document.activeElement as HTMLElement | null)?.closest<HTMLElement>('[data-row]')?.dataset.jobs?.split(',').filter(Boolean) ?? []
  const step = (by: number) => {
    const rows = [...(root.current?.querySelectorAll<HTMLElement>('[data-row]') ?? [])]
    const i = rows.indexOf(document.activeElement as HTMLElement)
    rows[i < 0 ? 0 : Math.max(0, Math.min(rows.length - 1, i + by))]?.focus()
  }
  const shift = (by: number) => {
    const [vehicle, index] = (document.activeElement as HTMLElement | null)?.dataset.stop?.split(' ') ?? []
    if (!vehicle) return
    session.edit((l) => moveStop(l, vehicle, Number(index), Number(index) + by))
    requestAnimationFrame(() => root.current?.querySelector<HTMLElement>(`[data-stop="${vehicle} ${Number(index) + by}"]`)?.focus())
  }
  useHotkeys({
    j: () => step(1),
    k: () => step(-1),
    escape: () => session.clearMarks(),
    x: () => draft && rowJobs().length && session.mark(rowJobs()),
    m: () => {
      const marked = [...session.store.get().marked]
      const jobs = marked.length ? marked : rowJobs()
      if (draft && jobs.length) session.show({ kind: 'move', jobs })
    },
    '[': () => draft && shift(-1),
    ']': () => draft && shift(1),
    'mod+z': (e) => {
      if (session.store.get().dialog || (document.activeElement as HTMLElement | null)?.matches('input:not([type=checkbox]), textarea')) return
      e.preventDefault()
      if (e.shiftKey) session.redo()
      else session.undo()
    },
    'mod+y': (e) => {
      e.preventDefault()
      session.redo()
    },
  })

  const sensors = useSensors(useSensor(MouseSensor, { activationConstraint: { distance: 6 } }), useSensor(TouchSensor, { activationConstraint: { delay: 220, tolerance: 8 } }))
  const start = (d: Drag) => {
    const { marked } = session.store.get()
    // Dragging one marked row takes all marked rows along.
    session.drag(marked.size > d.jobs.length && d.jobs.every((j) => marked.has(j)) ? { jobs: [...marked], label: tn('{0} marked job', '{0} marked jobs', marked.size) } : d)
  }
  const drop = (to: DropTarget | undefined) => {
    const d = session.store.get().drag
    session.drag(null)
    if (!d || !to) return
    if (d.vehicle && d.vehicle === to.vehicle) {
      if (to.index !== undefined && d.index !== undefined) session.edit((l) => moveStop(l, d.vehicle!, d.index!, to.index!))
      return
    }
    // A refused drop says why on the card while dragging. It must not go through here either.
    const target = to.vehicle && board.trucks.find((x) => x.id === to.vehicle)
    if (target) {
      const p = projectDrop(d.jobs, target.id)
      if (p) return toast.warning(p)
    }
    session.edit((l, ctx) => moveJobs(ctx, l, d.jobs, to.vehicle, to.index))
  }
  const projectDrop = (ids: string[], vehicle: string) => {
    const s = session.store.get()
    const { block } = project(s.board.ctx, truckOf(s.board, vehicle), s.layout.trips.find((x) => x.vehicle === vehicle)?.stops, ids)
    return block && issueText(block)
  }

  const onMap = view === 'split' || view === 'map'
  const showTrips = wide ? view !== 'timeline' : view === 'list' || view === 'split'
  const showMap = onMap && (wide || view === 'map')
  const left = showTrips && (wide || pane === 'trips')
  const right = wide ? view !== 'timeline' : showTrips && pane === 'jobs'
  const empty = draft && !totals.trips && totals.all.jobs > 0

  return (
    <DndContext sensors={sensors} measuring={MEASURE} autoScroll={AUTOSCROLL} collisionDetection={collide} onDragStart={(e) => start(e.active.data.current as Drag)} onDragEnd={(e) => drop(e.over?.data.current as DropTarget | undefined)} onDragCancel={() => session.drag(null)}>
      <MapScreen
        panels={panels} oneRowAt={1400} resetKey={board.id} phoneMap="full"
        title={<PlanTitle totals={totals} />}
        actions={<PlanActions view={view} onView={show} totals={totals} wide={wide} />}
        map={showMap && <BoardMap insets={panels.insets} />}
        dock={<><Marked /><Dock x={totals} /></>}
      >
        {(totals.lost > 0 || empty || board.cancelReason) && (
          <div role={totals.lost ? 'alert' : 'status'} className={cn('pointer-events-auto flex flex-wrap items-center gap-3 rounded-lg border px-4 py-2.5', totals.lost ? 'border-danger bg-danger-bg font-medium text-danger' : 'bg-surface')}>
            {totals.lost > 0 ? <><TriangleAlert aria-hidden className="size-4 shrink-0" />{t('Assigned and unassigned jobs do not add up to the selected jobs. {0} jobs are missing or appear twice.', totals.lost)}</>
              : empty ? <><span className="me-auto">{t('This plan has no trips yet.')}</span><Button variant="accent" disabled={generate.isPending} onClick={() => generate.mutate()}><Sparkles /> {t('Generate plan')}</Button></>
                : <>{t('Cancelled: {0}', board.cancelReason!)}</>}
          </div>
        )}
        {generate.error && !isAbort(generate.error) && <p role="alert" className="pointer-events-auto rounded-lg bg-danger-bg px-4 py-2 text-danger">{errorMessage(generate.error)}</p>}
        {!wide && showTrips && (
          <div role="group" aria-label={t('Show')} className="pointer-events-auto flex gap-2">
            <Button aria-pressed={pane === 'trips'} className={cn(pane === 'trips' && 'bg-selected')} onClick={() => setPane('trips')}>{t('Trips ({0})', totals.trips)}</Button>
            <Button aria-pressed={pane === 'jobs'} className={cn(pane === 'jobs' && 'bg-selected')} onClick={() => setPane('jobs')}>{t('Unassigned ({0})', totals.unassigned)}</Button>
          </div>
        )}
        <div className="flex min-h-0 flex-1 gap-2">
          {left && (
            <Panel title={t('Trips ({0})', totals.trips)} side="left" closed={wide && !open.left} onToggle={wide && view !== 'list' ? () => panels.toggle('left') : undefined} className={cn(wide && view !== 'list' ? 'w-85 self-start max-h-full' : 'flex-1')}>
              <Trips grid={view === 'list' && wide} />
            </Panel>
          )}
          {view === 'timeline' && <Panel title={t('Timeline')} className="flex-1"><div data-scroller role="region" aria-label={t('Trips by time')} tabIndex={0} className="min-h-0 flex-1 overflow-auto -outline-offset-2"><Timeline /></div></Panel>}
          {wide && onMap && <div className="flex-1" />}
          {right && (
            <Panel title={t('Unassigned ({0})', totals.unassigned)} side="right" closed={wide && !open.right} onToggle={wide ? () => panels.toggle('right') : undefined} className={cn(wide ? 'w-85' : 'flex-1')}>
              <UnassignedPanel />
              {board.trucks.length > 0 && <UnusedVehicles />}
            </Panel>
          )}
        </div>
      </MapScreen>
      <DragOverlay dropAnimation={null}>
        {drag && <div className="flex w-max max-w-72 items-center gap-2 rounded-md border border-accent bg-raised px-3 py-2 text-sm shadow-xl"><Package aria-hidden className="size-4 shrink-0" /><span className="truncate font-medium">{drag.label}</span>{drag.jobs.length > 1 && <span className="shrink-0 text-muted">{tn('{0} job', '{0} jobs', drag.jobs.length)}</span>}</div>}
      </DragOverlay>
      {dialog?.kind === 'move' && <MoveDialog jobs={dialog.jobs} onClose={close} />}
      {dialog?.kind === 'finalize' && <FinalizeDialog totals={totals} onClose={close} onDone={after} />}
      {dialog?.kind === 'log' && <LogDialog onClose={close} />}
      {dialog?.kind === 'generate' && <GenerateDialog onClose={close} onRun={() => generate.mutate()} />}
      {(dialog?.kind === 'override' || dialog?.kind === 'reopen' || dialog?.kind === 'cancel') && <ReasonDialog key={dialog.kind} kind={dialog.kind} vehicle={dialog.kind === 'override' ? dialog.vehicle : undefined} onClose={close} onDone={after} />}
      {conflict && <ConflictDialog theirs={conflict} />}
      <Dialog open={generate.isPending} onOpenChange={() => stop.current.abort()} title={t('Generating the plan')} footer={<Button onClick={() => stop.current.abort()}>{t('Stop')}</Button>}>
        <div className="h-2 overflow-hidden rounded-full bg-track"><div className="h-full w-1/4 animate-[indeterminate_1.1s_ease-in-out_infinite] bg-primary" /></div>
      </Dialog>
    </DndContext>
  )
}

function PlanTitle({ totals }: { totals: Totals }) {
  const board = useBoard((s) => s.board)
  const saving = useBoard((s) => s.saving)
  return (
    <div className="min-w-0">
      <h1 className="flex items-baseline gap-x-1.5 truncate font-semibold"><Link to="/planning" className="text-sm font-normal text-muted hover:underline">{t('Planning')}</Link><span aria-hidden className="text-sm text-muted">/</span><span className="truncate font-mono">{board.name}</span></h1>
      <p className="flex items-center gap-x-3 truncate text-xs whitespace-nowrap text-muted"><PlanBadge status={board.status} /><span>{fmtDate(board.date)}</span>{totals.start !== null && <span className="truncate">{t('Estimated start {0}', clockText(totals.start))}</span>}<span role="status">{saving ? t('Saving…') : ''}</span></p>
    </div>
  )
}

function PlanActions({ view, onView, totals, wide }: { view: View; onView: (v: View) => void; totals: Totals; wide: boolean }) {
  const session = useBoardSession()
  const board = useBoard((s) => s.board)
  const undo = useBoard((s) => s.past.length > 0)
  const redo = useBoard((s) => s.future.length > 0)
  const draft = board.status === 'Draft'
  const stops = totals.over.length + totals.blocks.length + totals.lost
  return (
    <>
      <ViewSwitch views={VIEWS.filter((v) => wide || v !== 'split').map((v) => [v, t(VIEW_LABEL[v])] as const)} value={!wide && view === 'split' ? 'list' : view} onChange={onView} />
      <div className="flex items-center gap-2 max-md:flex-wrap">
        {draft && <Button variant="ghost" size="icon" aria-label={t('Undo')} disabled={!undo} onClick={session.undo}><Undo2 /></Button>}
        {draft && <Button variant="ghost" size="icon" aria-label={t('Redo')} disabled={!redo} onClick={session.redo}><Redo2 /></Button>}
        <Menu trigger={<Button>{t('More')} <MoreHorizontal /></Button>}>
          {draft && <MenuItem disabled={!totals.all.jobs} onSelect={() => session.show({ kind: 'generate' })}><RotateCw /> {t('Generate again…')}</MenuItem>}
          {board.status === 'Finalized' && <MenuItem onSelect={() => session.show({ kind: 'reopen' })}><Unlock /> {t('Reopen plan…')}</MenuItem>}
          <MenuItem asChild><Link to="/orders" search={{ plan: board.id }}><Package /> {t('Show the orders')}</Link></MenuItem>
          <MenuItem onSelect={() => session.show({ kind: 'log' })}><History /> {t('Plan history')}</MenuItem>
          {(draft || board.status === 'Finalized') && <><MenuSeparator /><MenuItem danger onSelect={() => session.show({ kind: 'cancel' })}><X /> {t('Cancel plan…')}</MenuItem></>}
        </Menu>
        {draft && <Button onClick={() => session.show({ kind: 'finalize' })} className={cn(stops > 0 && 'border-danger text-danger')}><ListChecks /> {stops ? tn('{0} problem to fix', '{0} problems to fix', stops) : t('Checklist')}</Button>}
        {(board.status === 'Finalized' || board.status === 'Dispatched' || board.status === 'Completed') && <Button asChild variant="primary"><Link to="/trips" search={{ date: board.date }}>{t('Open the trips')}</Link></Button>}
        {draft && <Button variant="accent" disabled={stops > 0 || !totals.trips} onClick={() => session.show({ kind: 'finalize' })}>{t('Finalize')}</Button>}
      </div>
    </>
  )
}

function Trips({ grid }: { grid: boolean }) {
  const layout = useBoard((s) => s.layout)
  const board = useBoard((s) => s.board)
  const picked = useBoard((s) => s.picked)
  const [text, setText] = useState('')
  const needle = text.trim().toLowerCase()
  const has = (ids: string[]) => ids.some((id) => {
    const j = board.ctx.jobs.get(id)
    return !!j && `${id} ${j.reference} ${board.ctx.places.get(j.outlet)?.name}`.toLowerCase().includes(needle)
  })
  const hits = needle ? layout.trips.filter((x) => x.stops.some((s) => has(s.jobs))) : []
  const loose = needle ? has(layout.unassigned.map((u) => u.job)) : false
  const first = hits[0]?.vehicle ?? picked
  useEffect(() => {
    if (first) document.getElementById(`trip-${first}`)?.scrollIntoView({ block: 'nearest' })
  }, [first])
  return (
    <>
      <div className="border-b p-2.5">
        <SearchInput data-page-search label={t('Find an outlet or order')} value={text} onValueChange={setText} />
        {needle && <p role="status" className="mt-1.5 text-xs">{hits.length ? t('On {0}', hits.map((x) => x.name ?? x.vehicle).join(', ')) : loose ? t('Only among the unassigned jobs') : t('Not in this plan')}</p>}
      </div>
      <div data-scroller="trips" role="region" aria-label={t('Trip cards')} tabIndex={0} className="min-h-0 flex-1 overflow-y-auto p-2.5 -outline-offset-2">
        {layout.trips.length ? <ul className={cn('grid items-start gap-2.5', grid && 'grid-cols-[repeat(auto-fill,minmax(19rem,1fr))]')}>{layout.trips.map((x) => <TripCard key={x.vehicle} vehicle={x.vehicle} needle={needle} />)}</ul> : <p className="p-2 text-sm text-muted">{t('No trips yet.')}</p>}
      </div>
    </>
  )
}

function Marked() {
  const session = useBoardSession()
  const marked = useBoard((s) => s.marked)
  if (!marked.size) return null
  return (
    <div role="status" className="pointer-events-auto mx-auto flex items-center gap-2 rounded-lg border border-line-strong bg-raised px-3 py-2">
      <span className="me-2 text-sm font-medium">{tn('{0} job marked', '{0} jobs marked', marked.size)}</span>
      <Button size="sm" variant="primary" onClick={() => session.show({ kind: 'move', jobs: [...marked] })}>{t('Move to trip…')}</Button>
      <Button size="sm" onClick={session.clearMarks}>{t('Clear')}</Button>
    </div>
  )
}

function Dock({ x }: { x: Totals }) {
  const trucks = useBoard((s) => s.board.trucks.length)
  const of = (a: number, b: number) => t('{0} of {1}', fmtInt(a), fmtInt(b))
  const facts: [string, string][] = [
    [t('Trips'), fmtInt(x.trips)], [t('Jobs assigned'), of(x.assigned.jobs, x.all.jobs)], [t('Lines assigned'), of(x.assigned.lines, x.all.lines)], [t('Qty assigned'), of(x.assigned.qty, x.all.qty)], [t('Vehicles used'), of(x.trips, trucks)],
    [t('Stops'), fmtInt(x.stops)], [t('Customers'), of(x.assigned.outlets, x.all.outlets)], [t('Distance (est.)'), `${fmtInt(Math.round(x.km))} km`], [t('Travel time (est.)'), `${Math.floor(x.driving / 60)}h ${String(Math.round(x.driving % 60)).padStart(2, '0')}m`],
  ]
  return (
    <dl aria-label={t('Plan figures')} tabIndex={0} className="pointer-events-auto flex shrink-0 justify-between gap-5 overflow-x-auto rounded-lg border bg-surface px-4 py-2 md:map-panel">
      {facts.map(([k, v]) => <div key={k} className="shrink-0"><dt className="text-xs whitespace-nowrap text-muted">{k}</dt><dd className="font-semibold whitespace-nowrap">{v}</dd></div>)}
    </dl>
  )
}
