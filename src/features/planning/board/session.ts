import { routeColor } from '@/components/map/route-colors'
import { createContext, useContext } from 'react'
import { carryBlock, evaluateRoute, loadOf, tripJobs, type Layout, type LayoutTrip, type PlanContext, type Route, type RouteIssue, type Truck } from '@/domain/planning'
import { utilization, utilizationBand } from '@/domain/utilization'
import { createStore, useStore } from '@/lib/store'
import { api } from '@/services/api'
import { ConflictError } from '@/services/errors'
import type { BoardModel } from '@/services/models'

const HISTORY = 100
/** What is being dragged. `vehicle` and `index` are set for a whole stop. */
export interface Drag {
  jobs: string[]
  label: string
  vehicle?: string
  index?: number
}
export type BoardDialog =
  | { kind: 'move'; jobs: string[] }
  | { kind: 'override'; vehicle: string }
  | { kind: 'finalize' | 'reopen' | 'cancel' | 'generate' | 'log' }
export interface BoardState {
  /** The plan as last confirmed by the server. Its `layout` is only the starting point of `layout` below. */
  board: BoardModel
  layout: Layout
  past: Layout[]
  future: Layout[]
  saving: boolean
  /** Another person's version, waiting for the planner's decision. */
  conflict: BoardModel | null
  /** Trip whose route stands out. Hovering wins over clicking. */
  picked: string | null
  hovered: string | null
  marked: ReadonlySet<string>
  open: ReadonlySet<string>
  drag: Drag | null
  dialog: BoardDialog | null
}

const same = (a: LayoutTrip | undefined, b: LayoutTrip) => !!a && [...tripJobs(a)].sort().join() === [...tripJobs(b)].sort().join()
/** History holds loads and orders only. Trip numbers and overrides always come from the present. */
function withPresent(layout: Layout, now: Layout): Layout {
  return {
    ...layout,
    trips: layout.trips.map((x) => {
      const cur = now.trips.find((c) => c.vehicle === x.vehicle)
      const override = same(cur, x) ? cur!.override : undefined
      const name = cur?.name ?? x.name
      return x.name === name && x.override === override ? x : { ...x, name, override }
    }),
  }
}
const withNames = (layout: Layout, from: Layout): Layout =>
  layout.trips.every((x) => x.name) ? layout : { ...layout, trips: layout.trips.map((x) => (x.name ? x : { ...x, name: from.trips.find((f) => f.vehicle === x.vehicle)?.name })) }

const fresh = (board: BoardModel): BoardState => ({ board, layout: board.layout, past: [], future: [], saving: false, conflict: null, picked: null, hovered: null, marked: new Set(), open: new Set(), drag: null, dialog: null })

/**
 * The open plan. Edits show at once and are saved one after the other in the background.
 * A refused edit is taken back and stays available under Redo.
 */
export function createSession(initial: BoardModel, on: { saved: (b: BoardModel) => void; failed: (e: unknown) => void }) {
  const store = createStore<BoardState>(fresh(initial))
  const patch = (p: Partial<BoardState>) => store.set((s) => ({ ...s, ...p }))
  let confirmed = initial.layout
  let running: Promise<void> | null = null

  async function drain() {
    patch({ saving: true })
    while (store.get().layout !== confirmed && !store.get().conflict) {
      const { board, layout } = store.get()
      try {
        const reply = await api.planning.save(board, layout)
        const named = withNames(store.get().layout, reply.layout)
        // Nothing changed meanwhile: what is on screen is what the server has.
        const idle = store.get().layout === layout
        confirmed = idle ? named : layout
        patch({ board: { ...board, modified: reply.modified, activity: reply.activity }, layout: named })
        on.saved(reply)
      } catch (e) {
        if (e instanceof ConflictError) {
          const conflict = await api.planning.board(board.id).catch(() => null)
          if (conflict) {
            patch({ conflict })
            break
          }
        }
        const s = store.get()
        patch({ layout: confirmed, past: s.past.slice(0, -1), future: [s.layout, ...s.future] })
        on.failed(e)
        break
      }
    }
    patch({ saving: false })
    running = null
  }
  const save = () => void (running ??= drain())

  return {
    store,
    /** `confirmed` can be behind the screen while a save runs. This waits until both agree. */
    async settled() {
      while (running) await running
      if (store.get().conflict) throw new Error('This plan was changed by someone else.')
    },
    edit(change: (l: Layout, ctx: PlanContext) => Layout) {
      const s = store.get()
      if (s.board.status !== 'Draft' || s.conflict) return
      const next = change(s.layout, s.board.ctx)
      if (next === s.layout) return
      patch({ layout: next, past: [...s.past, s.layout].slice(-HISTORY), future: [], marked: new Set() })
      save()
    },
    undo() {
      const s = store.get()
      const last = s.past.at(-1)
      if (!last || s.conflict) return
      patch({ layout: withPresent(last, s.layout), past: s.past.slice(0, -1), future: [s.layout, ...s.future] })
      save()
    },
    redo() {
      const s = store.get()
      const next = s.future[0]
      if (!next || s.conflict) return
      patch({ layout: withPresent(next, s.layout), past: [...s.past, s.layout], future: s.future.slice(1) })
      save()
    },
    /** Shows the server's version. `undoable` keeps the version before it in the history, for "Generate again". */
    adopt(board: BoardModel, undoable = false) {
      const s = store.get()
      confirmed = board.layout
      patch({ ...fresh(board), picked: s.picked, open: s.open, ...(undoable && { past: [...s.past, s.layout].slice(-HISTORY) }) })
    },
    /** A background refresh. Ignored while own changes are on the way. */
    receive(board: BoardModel) {
      const s = store.get()
      if (!running && !s.conflict && !s.drag && !s.dialog && board.modified > s.board.modified) this.adopt(board)
    },
    /** After a conflict: puts the own version on top of the newer one. */
    keepMine() {
      const s = store.get()
      if (!s.conflict) return
      confirmed = s.conflict.layout
      patch({ board: s.conflict, layout: { ...withPresent(s.layout, s.conflict.layout) }, conflict: null })
      save()
    },
    pick: (picked: string | null) => patch({ picked }),
    hover: (hovered: string | null) => store.get().hovered !== hovered && patch({ hovered }),
    drag: (drag: Drag | null) => patch({ drag }),
    mark(ids: readonly string[]) {
      const next = new Set(store.get().marked)
      const all = ids.every((id) => next.has(id))
      for (const id of ids) if (all) next.delete(id)
      else next.add(id)
      patch({ marked: next })
    },
    show: (dialog: BoardDialog | null) => patch({ dialog }),
    clearMarks: () => store.get().marked.size && patch({ marked: new Set() }),
    toggle(key: string, on?: boolean) {
      const next = new Set(store.get().open)
      if (on ?? !next.has(key)) next.add(key)
      else next.delete(key)
      patch({ open: next })
    },
  }
}
export type Session = ReturnType<typeof createSession>

export const SessionContext = createContext<Session | null>(null)
export const useBoardSession = () => useContext(SessionContext)!
export function useBoard<S>(select: (s: BoardState) => S): S {
  return useStore(useBoardSession().store, select)
}

const NO_STOPS: LayoutTrip['stops'] = []
const routes = new WeakMap<LayoutTrip['stops'], Map<string, { ctx: PlanContext; route: Route }>>()
/** Figures of a trip. Remembered per stop list, because the card, map, totals and timeline all ask for them. */
export function routeOf(ctx: PlanContext, truck: Truck, trip: LayoutTrip): Route {
  let byTruck = routes.get(trip.stops)
  if (!byTruck) routes.set(trip.stops, (byTruck = new Map()))
  const hit = byTruck.get(truck.id)
  if (hit?.ctx === ctx) return hit.route
  const route = evaluateRoute(ctx, truck, trip.stops)
  byTruck.set(truck.id, { ctx, route })
  return route
}

export interface Projection {
  cbm: number
  kg: number
  over: boolean
  block: Omit<RouteIssue, 'level'> | null
  /** False when all jobs are on this truck already. */
  changes: boolean
}
/** What a truck would carry if these jobs moved to it. */
export function project(ctx: PlanContext, truck: Truck, stops: LayoutTrip['stops'] = NO_STOPS, ids: readonly string[]): Projection {
  const here = stops.flatMap((s) => s.jobs)
  const had = new Set(here)
  const added = ids.filter((id) => !had.has(id))
  const { cbm, kg } = loadOf([...here, ...added], ctx.jobs)
  let block: Projection['block'] = null
  for (const id of added) {
    const job = ctx.jobs.get(id)
    block ??= job ? carryBlock(truck, job, ctx.places.get(job.outlet)) : null
  }
  const limit = ctx.rules.signAbove ?? 1
  return { cbm, kg, block, changes: added.length > 0, over: utilizationBand(utilization(cbm, truck.cbm * limit)) === 'over' || utilizationBand(utilization(kg, truck.kg * limit)) === 'over' }
}

/** Route colours. Trips are also numbered and named, so colour is never the only sign. */
export const colorOf = (trucks: readonly Truck[], vehicle: string) => routeColor(trucks.findIndex((x) => x.id === vehicle))
export const truckOf = (b: BoardModel, vehicle: string) => b.trucks.find((x) => x.id === vehicle)!
